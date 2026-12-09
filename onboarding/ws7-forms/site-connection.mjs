// The site half of the forms adapter: exactly one reviewed pull-request change
// that makes the site's own form post to the customer-owned Worker.
//
// It reuses `detectContactForm` and `connectContactForm` unchanged. The only
// addition is the fixed standard form for a site that has no contact form, which
// is inserted as plain markup and then connected through the same function.
// Nothing here opens a pull request or merges anything: the returned change is
// the same `{changed, proposalDigest}` vocabulary the imported-edit approval and
// pull-request path already consumes.
import { detectContactForm } from '../form-detection.mjs';
import { connectContactForm, formConnectSummary, TURNSTILE_ORIGIN } from '../form-connect.mjs';
import { gitBlobSha, sha256Bytes, sha256Text, jcs } from '../../imported/bytes.mjs';
import { canAddStandardForm, insertStandardContactForm, STANDARD_FORM_FIELDS } from './standard-form.mjs';
import { FormsAdapterError } from './errors.mjs';

const SHA = /^[a-f0-9]{40}$/i;
const WORKER = /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/;
const SITEKEY = /^[A-Za-z0-9_-]{8,64}$/;
const CONTACT_PAGE = /(?:^|\/)(?:contact|contact-us|get-in-touch|enquiry)(?:\/index)?\.html?$/i;

function refuse(code) {
  throw new FormsAdapterError(code);
}

const encoder = new TextEncoder();
const PAGE = path => '/' + path.replace(/(?:^|\/)index\.html?$/i, '').replace(/\.html?$/i, '');

function decodeUtf8(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

function choosePage(files) {
  const html = files.filter(file => canAddStandardForm(file));
  return html.find(file => CONTACT_PAGE.test(file.path)) ||
    html.find(file => /(?:^|\/)index\.html?$/i.test(file.path)) ||
    html.find(file => /(?:^|\/)(?:about|home)\.html?$/i.test(file.path)) ||
    html[0] || null;
}

/**
 * Read-only connection plan for the review page: which page and fields the
 * owner will see changed, and whether the standard form has to be added.
 */
export function describeFormConnection(files) {
  if (!Array.isArray(files) || files.some(file => !file || typeof file.path !== 'string' ||
      !(file.bytes instanceof Uint8Array))) refuse('file_set_invalid');
  const found = detectContactForm(files);
  if (found) {
    return Object.freeze({
      mode: 'existing',
      path: found.path,
      where: PAGE(found.path).replace(/\/$/, '') || '/',
      fields: Object.freeze([...found.fields]),
      formIndex: found.formIndex,
      standardForm: false,
      note: 'Your existing contact form is connected with its own fields; no second form is added.'
    });
  }
  const page = choosePage(files);
  if (!page) refuse('page_body_missing');
  return Object.freeze({
    mode: 'standard',
    path: page.path,
    where: PAGE(page.path).replace(/\/$/, '') || '/',
    fields: Object.freeze([...STANDARD_FORM_FIELDS]),
    formIndex: null,
    standardForm: true,
    note: 'Your site has no contact form, so one standard form (name, email, message) is added to ' +
      (PAGE(page.path).replace(/\/$/, '') || '/') + '.'
  });
}

/**
 * Build the exact site change for one form connection.
 *
 * @param {object} input
 * @param {Array<{path: string, bytes: Uint8Array}>} input.files files relative to the published folder
 * @param {string} input.workerUrl deployed customer Worker address
 * @param {string} input.sitekey Turnstile site key
 * @param {string} input.baseCommitSha the exact base commit the review is bound to
 * @returns the next files, one changed path, its proposal digest and owner copy
 */
export async function planFormConnection({ files, workerUrl, sitekey, baseCommitSha } = {}) {
  if (!Array.isArray(files) || files.some(file => !file || typeof file.path !== 'string' ||
      !(file.bytes instanceof Uint8Array)) || new Set(files.map(file => file.path)).size !== files.length)
    refuse('file_set_invalid');
  if (!WORKER.test(workerUrl || '') || !SITEKEY.test(sitekey || '')) refuse('form_service_not_ready');
  if (typeof baseCommitSha !== 'string' || !SHA.test(baseCommitSha)) refuse('base_commit_required');
  const base = baseCommitSha.toLowerCase();

  let form = detectContactForm(files);
  let nextFiles = files;
  let added = false;
  let target;

  if (form) {
    target = { path: form.path, formIndex: form.formIndex };
  } else {
    const page = choosePage(files);
    if (!page) refuse('page_body_missing');
    const html = decodeUtf8(page.bytes);
    if (html === null) refuse('page_not_utf8');
    let inserted;
    try {
      inserted = insertStandardContactForm(html, { path: page.path });
    } catch (error) {
      refuse(error instanceof FormsAdapterError ? error.code : 'page_body_missing');
    }
    nextFiles = files.map(file => file === page
      ? { path: file.path, bytes: encoder.encode(inserted.html) }
      : file);
    added = true;
    form = {
      path: page.path,
      formIndex: inserted.formIndex,
      id: 'contact-form',
      fields: [...STANDARD_FORM_FIELDS],
      destination: 'none',
      submitDisabled: false,
      added: true
    };
    target = { path: page.path, formIndex: inserted.formIndex };
  }

  const source = nextFiles.find(file => file.path === target.path);
  if (!source) refuse('form_not_found');
  const html = decodeUtf8(source.bytes);
  if (html === null) refuse('page_not_utf8');

  let connected;
  try {
    connected = connectContactForm(html, { formIndex: target.formIndex, workerUrl, sitekey });
  } catch (error) {
    refuse(error?.code || 'form_connect_refused');
  }

  const afterBytes = encoder.encode(connected);
  const afterFiles = nextFiles.map(file => file === source
    ? { path: file.path, bytes: afterBytes }
    : file);
  // The base blob is the file as published, before any intermediate insertion.
  // The approval's after hash is the final connected file.
  const original = files.find(file => file.path === target.path);
  if (!original) refuse('form_not_found');
  const changed = [{
    path: 'public/' + target.path,
    beforeBlobSha: await gitBlobSha(original.bytes),
    afterSha256: await sha256Bytes(afterBytes)
  }];
  const proposal = { v: 1, kind: 'form_connect', baseCommitSha: base, ...target, workerUrl, sitekey };
  const proposalDigest = await sha256Text(jcs(proposal));
  const where = PAGE(target.path).replace(/\/$/, '') || '/';
  const hasPolicy = /http-equiv\s*=\s*["']?content-security-policy/i.test(html);
  const summary = [
    ...(added
      ? ['Your site had no contact form, so one standard form (name, email, message) is added to ' + where + '.']
      : ['Your existing contact form on ' + where + ' is the one connected, with its own fields.']),
    ...formConnectSummary({ path: where, workerUrl, hasPolicy })
  ];
  const inlineScript = /<script\b(?![^>]*\bsrc\s*=)[^>]*>\s*\S[\s\S]*?<\/script>/i.test(html);

  return Object.freeze({
    added,
    form: Object.freeze({ ...form, fields: Object.freeze([...form.fields]) }),
    target: Object.freeze({ ...target, workerUrl, sitekey }),
    files: Object.freeze(afterFiles),
    changed: Object.freeze(changed.map(Object.freeze)),
    proposal: Object.freeze(proposal),
    proposalDigest,
    where,
    hasPolicy,
    inlineScript,
    summary: Object.freeze(summary),
    turnstileOrigin: TURNSTILE_ORIGIN,
    html: connected
  });
}
