// WS14 — assertions shared by the per-category test suites.

import assert from 'node:assert/strict';

import { PROBES } from './probes.mjs';
import { runProbes } from './runner.mjs';

let cached = null;

export async function scan() {
  if (!cached) {
    cached = runProbes({ only: [] }).then(({ independence }) => independence);
  }
  return cached;
}

export async function runProbe(id) {
  const probe = PROBES.find(candidate => candidate.id === id);
  assert.ok(probe, 'unknown probe ' + id);
  const independence = await scan();
  try {
    return await probe.run({ independence });
  } catch (error) {
    return { thrown: error, id };
  }
}

export async function runCategory(category) {
  const independence = await scan();
  const selected = PROBES.filter(probe => probe.category === category);
  assert.ok(selected.length > 0, 'category has no probes: ' + category);
  const results = [];
  for (const probe of selected) {
    try {
      results.push(await probe.run({ independence }));
    } catch (error) {
      assert.fail(probe.id + ' threw: ' + (error?.message ?? error));
    }
  }
  return results;
}

export function evidence(result) {
  assert.ok(result && !result.thrown, result?.thrown?.stack ?? 'probe did not run');
  return result.evidence;
}

export function refusalCodes(result) {
  return evidence(result).filter(entry => entry.kind === 'refusal').map(entry => entry.code);
}

export function statusValue(result, name) {
  const found = evidence(result).find(entry => entry.kind === 'status' && entry.name === name);
  assert.ok(found, 'no status evidence named ' + name);
  return found.value;
}

export function countValue(result, name) {
  const found = evidence(result).find(entry => entry.kind === 'count' && entry.name === name);
  assert.ok(found, 'no count evidence named ' + name);
  return found.value;
}

export function checkValue(result, name) {
  const found = evidence(result).find(entry => entry.kind === 'check' && entry.name === name);
  assert.ok(found, 'no check evidence named ' + name);
  return found.ok;
}

export function assertAllPassed(results) {
  for (const result of results) {
    assert.equal(result.status, 'pass', result.id + ': ' +
      JSON.stringify(result.evidence));
  }
}
