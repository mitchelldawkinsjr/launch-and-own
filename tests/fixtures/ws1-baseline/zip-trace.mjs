// Reproducible ZIP-on owner trace for the WS1 baseline.
//
// This is test evidence, not product code. It drives the real onboarding Worker
// with simulated GitHub/Cloudflare providers, performs the owner actions that the
// mock can perform, and records which actions the mock bypasses. It proves:
//   - the approved hosted ZIP path uses one atomic createCommitOnBranch mutation;
//   - approval reaches pending_deployment without a "Continue launch" click;
//   - a scheduled run reaches live without a "Check if it is live" click;
//   - the required owner counts and the conditional controls are separate.
//
// No network, credentials, browser or real provider is used.

import { createHash } from 'node:crypto';
import { crc32, deflateRawSync } from 'node:zlib';

import worker from '../../../onboarding/worker.mjs';
import previewWorker from '../../../onboarding/zip-preview-worker.mjs';
import { runScheduledLaunches } from '../../../onboarding/run-launch-jobs.mjs';
import {
  accountId,
  bootstrap,
  connectCloudflare,
  csrfFrom,
  harness,
  jobRow,
  launchId,
  makeDue,
  origin,
  originalFetch,
  post,
  reviewDigest
} from '../../../onboarding/worker-test-support.mjs';

const repoRoot = 'https://api.github.com/repos/tester/esp-willow-studio';
const liveRoot = 'https://esp-willow-studio-site.pages.dev/';
const starterSha = 'b'.repeat(40);
const starterTree = 'c'.repeat(40);
const approvedSha = 'd'.repeat(40);
const approvedTree = 'e'.repeat(40);

function zip(entries) {
  const locals = [], directory = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.path);
    const data = Buffer.from(entry.data ?? '');
    const packed = entry.deflate ? Buffer.concat([deflateRawSync(data), Buffer.from(entry.trailing ?? [])]) : data;
    const size = entry.size ?? data.byteLength;
    const crc = crc32(data);
    const flags = 0x800 | (entry.descriptor ? 8 : 0) | (entry.flags ?? 0);
    const method = entry.deflate ? 8 : 0;
    const local = Buffer.alloc(30), central = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(name.length, 26);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(0x314, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(size, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(entry.attrs ?? 0, 38);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, packed);
    offset += local.length + name.length + packed.length;
    if (entry.descriptor) {
      const descriptor = Buffer.alloc(16);
      descriptor.writeUInt32LE(0x08074b50);
      descriptor.writeUInt32LE(crc, 4);
      descriptor.writeUInt32LE(packed.length, 8);
      descriptor.writeUInt32LE(size, 12);
      locals.push(descriptor);
      offset += descriptor.length;
    } else {
      local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(packed.length, 18);
      local.writeUInt32LE(size, 22);
    }
    directory.push(central, name);
  }
  const records = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(records.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, records, end]);
}

function memoryBucket() {
  const data = new Map();
  return {
    data,
    async put(key, bytes) { data.set(key, Buffer.from(bytes)); },
    async head(key) { return data.has(key) ? { size: data.get(key).length } : null; },
    async get(key, options) {
      const object = data.get(key);
      if (!object) return null;
      const { offset, length } = options?.range ?? { offset: 0, length: object.length };
      const bytes = object.subarray(offset, offset + length);
      return { size: object.length, arrayBuffer: () => new Response(bytes).arrayBuffer(), json: () => JSON.parse(bytes) };
    }
  };
}

const home = '<!doctype html><title>Willow</title><link rel="stylesheet" href="/assets/site.css">'
  + '<script type="module" src="/assets/main.js"></script><a href="/about/">About</a>';
const bundle = [
  { path: 'index.html', data: home, deflate: true, descriptor: true },
  { path: 'about/index.html', data: '<h1>About Willow</h1>' },
  { path: 'assets/site.css', data: 'body { color: green }' },
  { path: 'assets/main.js', data: 'export const title = "Willow";' },
  { path: 'assets/Willow Photo.png', data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0xff, 0xa5, 13]) }
];

function parsePrivatePreviewForms(html) {
  return Array.from(html.matchAll(
    /action="(https:[^"]+)\/_open" method="POST"><input name="ticket" type="hidden" value="([A-Za-z0-9_-]+)"/g
  ), ([, host, ticket]) => ({ host, ticket }));
}

function countActions(actions) {
  const count = predicate => actions.filter(predicate).length;
  const requiredClicks = count(action => action.kind === 'click' && action.required === true);
  const optionalClicks = count(action => action.kind === 'click' && action.required === false && action.conditional !== true);
  const conditionalClicks = count(action => action.kind === 'click' && action.conditional === true);
  const providerApprovals = count(action => action.kind === 'provider-approval' && action.required === true);
  const manualInputs = count(action => action.kind === 'manual-input' && action.required === true);
  return Object.freeze({
    requiredClicks,
    optionalClicks,
    conditionalClicks,
    providerApprovals,
    manualInputs,
    effort: requiredClicks + providerApprovals + manualInputs
  });
}

/**
 * Run the ZIP-on trace. The caller must not have another global fetch override
 * active; this function restores `globalThis.fetch` in a finally block.
 */
export async function runZipOwnerTrace() {
  const h = harness();
  const action = (id, kind, required, provenance, extra = {}) =>
    ({ id, kind, required, provenance, ...extra });
  const actions = [];
  const providerCalls = { repoCreates: 0, fileCommitMutations: 0, fileAdditions: 0, rumCreates: 0, pagesCreates: 0 };
  const imported = {
    files: null,
    commits: 0,
    publicBytes: null,
    currentCommit: approvedSha
  };
  Object.assign(h.env, {
    ZIP_ARTIFACTS: memoryBucket(),
    ZIP_PREVIEW_DOMAIN: 'preview.example.test',
    ZIP_PREVIEW_KEY: 'cd'.repeat(32)
  });

  const fetchFn = async (url, options = {}) => {
    if (url === 'https://api.github.com/graphql') {
      const { query, variables } = JSON.parse(options.body);
      if (query.includes('query WebsiteImportBranch')) {
        return Response.json({
          data: {
            node: {
              name: h.resourceState.repo.name,
              isPrivate: h.resourceState.repo.private,
              owner: h.resourceState.repo.owner,
              ref: {
                id: 'github-ref-node-id',
                target: {
                  oid: imported.files ? approvedSha : starterSha,
                  tree: { oid: imported.files ? approvedTree : starterTree }
                }
              }
            }
          }
        });
      }
      if (!query.includes('mutation CommitWebsiteImport'))
        throw new Error('unexpected GraphQL operation');
      if (imported.files)
        throw new Error('the branch already contains a committed website');
      providerCalls.fileCommitMutations++;
      providerCalls.fileAdditions += variables.input.fileChanges.additions.length;
      if (variables.input.expectedHeadOid !== starterSha)
        throw new Error('the atomic commit is not guarded by the inspected head');
      imported.files = new Map(variables.input.fileChanges.additions.map(
        file => [file.path, Buffer.from(file.contents, 'base64')]
      ));
      imported.commits++;
      return Response.json({
        data: { createCommitOnBranch: { commit: { oid: approvedSha, tree: { oid: approvedTree } } } }
      });
    }
    if (url.startsWith(repoRoot + '/git/trees/')) {
      const tree = [{ path: 'README.md', mode: '100644', type: 'blob' }];
      if (url.includes(approvedTree)) {
        const dirs = new Set();
        for (const [path, bytes] of imported.files) {
          for (let at = path.indexOf('/'); at !== -1; at = path.indexOf('/', at + 1))
            dirs.add(path.slice(0, at));
          const sha = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
          tree.push({ path, sha, mode: '100644', type: 'blob' });
        }
        for (const path of dirs) tree.push({ path, mode: '040000', type: 'tree' });
      }
      return Response.json({ truncated: false, tree });
    }
    if (url === repoRoot + '/branches/main')
      return Response.json({ commit: { sha: imported.files ? approvedSha : starterSha } });
    if (url.startsWith(repoRoot + '/contents/public/index.html')) {
      const bytes = imported.files?.get('public/index.html');
      if (!bytes) return new Response('{}', { status: 404 });
      const sha = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
      return Response.json({
        type: 'file', encoding: 'base64', size: bytes.length, sha,
        content: bytes.toString('base64')
      });
    }
    if (url === liveRoot)
      return new Response(imported.publicBytes ?? imported.files.get('public/index.html'), {
        headers: { 'content-type': 'text/html' }
      });
    const response = await h.fetchFn(url, options);
    if (response.ok && options.method === 'POST' && url === 'https://api.github.com/user/repos') {
      providerCalls.repoCreates++;
      h.resourceState.repo.node_id = 'github-repository-node-id';
      return Response.json(h.resourceState.repo, { status: 201 });
    }
    if (response.ok && options.method === 'POST' && url.endsWith('/rum/site_info'))
      providerCalls.rumCreates++;
    if (response.ok && options.method === 'POST' && url.endsWith('/pages/projects')) {
      providerCalls.pagesCreates++;
      h.resourceState.pages.canonical_deployment.deployment_trigger.metadata.commit_hash = approvedSha;
    }
    return response;
  };

  const previousFetch = globalThis.fetch;
  globalThis.fetch = fetchFn;
  try {
    // 1. GitHub connection. The mock completes consent without a provider screen.
    const { sessionCookie } = await bootstrap(h);
    actions.push(action('zip.connect-github', 'click', true, 'recorded'));
    actions.push(action('zip.github-oauth', 'provider-approval', true, 'source-derived', { provider: 'github' }));

    // 2. GitHub App installation. The harness reports the app as already installed.
    actions.push(action('zip.install-github-app', 'click', true, 'source-derived'));
    actions.push(action('zip.github-app-install', 'provider-approval', true, 'source-derived', { provider: 'github' }));
    actions.push(action('zip.refresh-after-install', 'manual-input', true, 'source-derived'));
    actions.push(action('zip.select-repositories', 'manual-input', true, 'source-derived'));

    // 3. Cloudflare connection and account selection.
    await connectCloudflare(h, sessionCookie);
    actions.push(action('zip.connect-cloudflare', 'click', true, 'recorded'));
    actions.push(action('zip.cloudflare-oauth', 'provider-approval', true, 'source-derived', { provider: 'cloudflare' }));
    const csrf = csrfFrom(await (await h.request('/', { cookie: sessionCookie })).text());
    actions.push(action('zip.select-account', 'manual-input', true, 'recorded'));
    const selected = await post(h, '/account', sessionCookie, { csrf, accountId });
    if (selected.status !== 303) throw new Error('account selection failed');
    actions.push(action('zip.use-account', 'click', true, 'recorded'));

    // 4. Upload the ZIP.
    actions.push(action('zip.enter-name', 'manual-input', true, 'recorded'));
    actions.push(action('zip.choose-file', 'manual-input', true, 'recorded'));
    const form = new FormData();
    form.append('csrf', csrf);
    form.append('name', 'Willow Studio');
    form.append('zip', new Blob([zip(bundle)], { type: 'application/zip' }), 'willow.zip');
    const uploaded = await worker.fetch(new Request(origin + '/upload', {
      method: 'POST', body: form, headers: { origin, cookie: sessionCookie }
    }), h.env);
    if (uploaded.status !== 303) throw new Error('ZIP upload failed: ' + uploaded.status);
    actions.push(action('zip.upload-preview', 'click', true, 'recorded'));
    const id = launchId(uploaded);

    // 5. Review and optional private preview.
    const review = await h.request('/review?id=' + id, { cookie: sessionCookie });
    if (review.status !== 200) throw new Error('review page failed');
    if (!(await review.text()).includes('Uploaded website · 5 files'))
      throw new Error('review did not show five uploaded files');
    const interstitial = await h.request('/site-preview?id=' + id, { cookie: sessionCookie });
    const choices = parsePrivatePreviewForms(await interstitial.text());
    if (choices.length !== 2) throw new Error('expected two private preview choices');
    actions.push(action('zip.open-exact-preview', 'click', false, 'recorded'));
    const opened = await previewWorker.fetch(new Request(choices[0].host + '/_open', {
      method: 'POST', headers: { origin }, body: new URLSearchParams({ ticket: choices[0].ticket })
    }), h.env);
    if (opened.status !== 303) throw new Error('private preview did not open');
    const previewCookie = opened.headers.getSetCookie().find(cookie => cookie.startsWith('__Host-'));
    const previewPage = await previewWorker.fetch(new Request(choices[0].host + '/', {
      headers: { cookie: previewCookie?.split(';')[0] ?? '' }
    }), h.env);
    if (previewPage.status !== 200 || await previewPage.text() !== home)
      throw new Error('private preview did not serve the uploaded homepage');
    actions.push(action('zip.open-private-preview', 'click', false, 'recorded'));
    actions.push(action('zip.trust-interactive-preview', 'manual-input', false, 'source-derived'));

    // 6. Approval. Background provisioning must reach pending_deployment with no click.
    const digest = await reviewDigest(h, sessionCookie, id);
    const approved = await post(h, '/approve', sessionCookie, { csrf, id, digest });
    if (approved.status !== 303) throw new Error('approval failed: ' + approved.status);
    actions.push(action('zip.approve', 'click', true, 'recorded'));
    const pendingWithoutProgression = jobRow(h).status === 'pending_deployment';
    actions.push(action('zip.provision', 'system', false, 'recorded'));

    // 7. A scheduled run must reach live with no "Check if it is live" click.
    makeDue(h);
    await runScheduledLaunches(h.env);
    const liveWithoutProgression = jobRow(h).status === 'live';
    actions.push(action('zip.verify', 'system', false, 'recorded'));

    // 8. Conditional controls exist in the review UI but are not required.
    actions.push(action('zip.continue-launch', 'click', false, 'source-derived', { conditional: true }));
    actions.push(action('zip.check-live', 'click', false, 'source-derived', { conditional: true }));

    const counts = countActions(actions);
    return Object.freeze({
      zipEnabled: true,
      actions: Object.freeze(actions.map(item => Object.freeze(item))),
      provenance: Object.freeze({
        recorded: actions.filter(item => item.provenance === 'recorded').length,
        sourceDerived: actions.filter(item => item.provenance === 'source-derived').length
      }),
      counts,
      background: Object.freeze({
        statusAfterApprove: pendingWithoutProgression ? 'pending_deployment' : jobRow(h).status,
        statusAfterScheduledRun: liveWithoutProgression ? 'live' : jobRow(h).status,
        pendingWithoutProgression,
        liveWithoutProgression
      }),
      providerCalls: Object.freeze({ ...providerCalls }),
      files: Object.freeze(imported.files ? [...imported.files.keys()] : []),
      unobserved: Object.freeze([
        'Real GitHub and Cloudflare consent screens',
        'Real Pages build and deployment timing',
        'Real Workers CPU and memory at upload and approval'
      ])
    });
  } finally {
    globalThis.fetch = previousFetch;
    h.sqlite.close();
    if (previousFetch === originalFetch) globalThis.fetch = originalFetch;
  }
}

export const ZIP_TRACE_BUNDLE_SIZE = bundle.length;
