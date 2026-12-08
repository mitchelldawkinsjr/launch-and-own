// Adapters hash the approved fields from actual provider read-back. A
// receipt's output hash by itself does not prove the approved effect.
import { digestOf } from '../../src/ws2-provisioning/index.mjs';

export const isCommitSha = value => typeof value === 'string' && /^[0-9a-f]{40}$/.test(value);

export function expectedOutputDigest(operationId, params, repositoryId) {
  if (operationId === 'github.files.commit') return digestOf({ files: params.files });
  if (operationId === 'cloudflare.pages.project.create') {
    return repositoryId ? digestOf({ repositoryId, params }) : null;
  }
  return digestOf(params);
}
