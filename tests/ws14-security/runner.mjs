// WS14 — probe runner shared by the Node tests and the report command.

import { scanIndependence } from '../../onboarding/ws14-security/index.mjs';
import { PROBES, failedProbe } from './probes.mjs';
import { repoFiles } from './repo.mjs';

export async function independenceScan() {
  const files = await repoFiles();
  return scanIndependence({ files });
}

export async function runProbes({
  only = null, independence = null, onProgress = null
} = {}) {
  const scan = independence ?? await independenceScan();
  const selected = only
    ? PROBES.filter(probe => only.includes(probe.category) || only.includes(probe.id))
    : PROBES;
  const results = [];
  for (const probe of selected) {
    if (typeof onProgress === 'function') onProgress(probe);
    try {
      results.push(await probe.run({ independence: scan }));
    } catch (error) {
      if (!error || typeof error.code !== 'string' &&
          error?.name !== 'ProbeMismatch') {
        // Preserve the stack for the terminal, keep the record redacted.
        if (process.env.WS14_DEBUG) console.error(error);
      }
      results.push(failedProbe(probe, error));
    }
  }
  return { results, independence: scan, selected };
}

export { PROBES };
