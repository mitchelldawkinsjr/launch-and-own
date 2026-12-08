// Judges the Domain/OAuth signoff against GitHub itself.
//
//   node src/ws3-security/verify-signoff.mjs          print the line the owner posts
//   node src/ws3-security/verify-signoff.mjs <url>    fetch that review/comment (gh) and judge M0
//
// Run it on a checkout of the revision being approved. Exit 0 means M0 is ready.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { CONTRACT_ARTIFACT_PATHS, approvalLine, reviewSummary, signoffApiPath } from './review.mjs';

const root = new URL('../../', import.meta.url);
const files = Object.fromEntries(
  CONTRACT_ARTIFACT_PATHS.map(path => [path, readFileSync(new URL(path, root), 'utf8')]));
const url = process.argv[2];

if (!url) {
  console.log(approvalLine(files));
} else {
  const path = signoffApiPath(url);
  const record = path
    ? JSON.parse(execFileSync('gh', ['api', path], { encoding: 'utf8' }))
    : { html_url: url };
  const summary = reviewSummary({ record, files });
  console.log(JSON.stringify({ status: summary.status, signoff: summary.signoff }, null, 2));
  process.exitCode = summary.readyForM0 ? 0 : 1;
}
