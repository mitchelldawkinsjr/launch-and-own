import { matchesApprovedPagesProject } from '../../pipeline/approved-pages-project.mjs';
import { refuse } from './errors.mjs';
import { ACCOUNT, HOST, PROJECT_ID, SHA40 } from './site.mjs';

export function pagesOrigin(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.port && HOST.test(url.hostname) &&
      (value === url.origin || value === url.origin + '/') ? url.origin : null;
  } catch {
    return null;
  }
}

function publishedRevision(receipt) {
  return receipt.merged === true ? receipt.mergeCommitSha : receipt.headSha;
}

// request is the authenticated Cloudflare reader for this account. The
// project response establishes identity and the production pointer. Aliases
// come from the exact deployment endpoint, never from the project's domain list.
export function createPagesDeploymentReader({ accountId, request, readSourceFiles } = {}) {
  if (!ACCOUNT.test(accountId || '') || typeof request !== 'function')
    refuse('deployment_reader_required');
  const account = accountId.toLowerCase();

  async function read(path) {
    const data = await request({ method: 'GET', path });
    if (data?.success !== true || !data.result) refuse('deployment_readback_required');
    return data.result;
  }

  return async ({ review, receipt, branch }) => {
    const { site, owner } = review;
    const revision = publishedRevision(receipt);
    if (owner.cloudflareAccountId !== account || !SHA40.test(revision || ''))
      refuse('deployment_readback_required');
    const project = '/accounts/' + account + '/pages/projects/' + encodeURIComponent(site.pagesProjectName);
    const identity = {
      name: site.pagesProjectName, owner: owner.githubLogin, ownerId: owner.githubUserId,
      repositoryName: site.repositoryName, repositoryId: site.repositoryId,
      branch: site.productionBranch, projectId: site.pagesProjectId
    };
    const current = await read(project);
    if (!matchesApprovedPagesProject(current, identity)) refuse('deployment_readback_required');
    const candidate = receipt.merged === true ? current.canonical_deployment
      : current.latest_deployment;
    const deploymentId = candidate?.id;
    if (!PROJECT_ID.test(deploymentId || '')) refuse('deployment_readback_required');
    const deployment = await read(project + '/deployments/' + encodeURIComponent(deploymentId));
    const metadata = deployment.deployment_trigger?.metadata;
    if (deployment.id !== deploymentId || deployment.project_id !== site.pagesProjectId ||
        deployment.project_name !== site.pagesProjectName || deployment.is_skipped === true ||
        deployment.latest_stage?.name !== 'deploy' || deployment.latest_stage.status !== 'success' ||
        deployment.deployment_trigger?.type !== 'github:push' || metadata?.commit_dirty === true ||
        metadata?.branch !== (receipt.merged === true ? site.productionBranch : branch) ||
        deployment.environment !== (receipt.merged === true ? 'production' : 'preview'))
      refuse('deployment_readback_required');
    if (!SHA40.test(metadata?.commit_hash || '') ||
        metadata.commit_hash.toLowerCase() !== revision.toLowerCase())
      refuse('deployment_commit_mismatch');

    const immutableOrigin = pagesOrigin(deployment.url);
    if (!immutableOrigin || !/^[a-z0-9]+$/.test(deployment.short_id || '') ||
        immutableOrigin !== 'https://' + deployment.short_id + '.' + site.pagesProjectName + '.pages.dev')
      refuse('deployment_readback_required');
    const aliases = new Set([immutableOrigin]);
    for (const alias of Array.isArray(deployment.aliases) ? deployment.aliases : []) {
      const origin = pagesOrigin(HOST.test(alias || '') ? 'https://' + alias : alias);
      if (origin) aliases.add(origin);
    }
    const projectOrigin = 'https://' + current.subdomain;
    if (receipt.merged === true) aliases.add(projectOrigin);
    else aliases.delete(projectOrigin);
    const origin = review.publication.kind === 'seo' ? review.publication.origin
      : receipt.merged === true ? projectOrigin : immutableOrigin;
    if (!aliases.has(origin)) refuse('deployment_origin_mismatch');
    const sourceFiles = typeof readSourceFiles === 'function'
      ? await readSourceFiles({ review, commitSha: revision }) : undefined;
    return Object.freeze({
      verifiedAt: Math.floor(Date.now() / 1000),
      status: 'success',
      deploymentId,
      cloudflareAccountId: account,
      pagesProjectId: deployment.project_id,
      pagesProjectName: deployment.project_name,
      commitSha: revision.toLowerCase(),
      origin,
      servedAlias: Object.freeze({ origin, deploymentId }),
      sourceFiles
    });
  };
}
