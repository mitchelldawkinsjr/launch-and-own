import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chatbotBuildPin } from '../../assistant/chatbot/build.mjs';
import { chatbotPlan } from '../../assistant/chatbot/plan.mjs';
import { assertOwnerScopeDecision } from '../../assistant/chatbot/scope.mjs';
import {
  buildSelection,
  main,
  parseSelectionArgs,
  readSelection,
  writeSelection
} from '../../assistant/chatbot/select-scope.mjs';
import { FENCE, SITE_PROFILE, TODAY } from './support.mjs';

const SCRIPT = fileURLToPath(new URL('../../assistant/chatbot/select-scope.mjs', import.meta.url));
const ACKS = 'public-content-reviewed,transcript-retention,model-cost-approved';

function withTempDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'lo-chatbot-selection-'));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function args(overrides = {}) {
  const base = {
    '--option': 'grounded_chat_worker',
    '--selected-by': 'owner@willow.example',
    '--monthly-questions': '1000',
    '--ceiling': '5',
    '--ack': ACKS,
    '--date': TODAY
  };
  const merged = { ...base, ...overrides };
  return Object.entries(merged).flatMap(([flag, value]) => value === null ? [] : [flag, value]);
}

test('the owner selection CLI lists every scope without writing a decision', () => {
  const output = execFileSync(process.execPath, [SCRIPT, '--list'], { encoding: 'utf8' });
  for (const scope of ['search_widget', 'grounded_chat_worker', 'managed_chat_endpoint']) {
    assert.match(output, new RegExp(scope));
  }
  assert.match(output, /recommended/);
  assert.match(output, /Owner acknowledgements/);

  const selection = parseSelectionArgs(['--list']);
  assert.equal(selection.list, true);
});

test('the owner selection writes one digest-bound decision that the adapter accepts', () => {
  withTempDir(dir => {
    const out = join(dir, 'nested', 'chatbot-decision.json');
    const written = writeSelection(parseSelectionArgs([...args(), '--note', 'owner reviewed']), { out, today: TODAY });

    assert.equal(written.file, out);
    assert.match(written.decision.digest, /^[a-f0-9]{64}$/);
    assert.equal(statSync(out).mode & 0o777, 0o600);

    const saved = JSON.parse(readFileSync(out, 'utf8'));
    assert.equal(saved.option, 'grounded_chat_worker');
    assert.equal(saved.selectedBy, 'owner@willow.example');
    assert.equal(saved.monthlyQuestions, 1000);
    assert.equal(saved.monthlyCeilingUsd, 5);
    assert.equal(saved.note, 'owner reviewed');
    assertOwnerScopeDecision(saved, { option: 'grounded_chat_worker', today: TODAY });
    assert.equal(readSelection(out, { today: TODAY }).digest, saved.digest);

    // A tampered file is refused rather than trusted because it is on disk.
    writeFileSync(out, JSON.stringify({ ...saved, monthlyQuestions: 2000 }));
    assert.throws(() => readSelection(out, { today: TODAY }), error => error.code === 'scope_decision_tampered');
    assert.throws(() => readSelection(join(dir, 'missing.json'), { today: TODAY }),
      error => error.code === 'selection_file_unreadable');

    // The written decision is enough to build the canonical plan; no default
    // and no guessed scope is involved.
    const pin = chatbotBuildPin();
    const plan = chatbotPlan({
      site: SITE_PROFILE,
      fence: FENCE,
      decision: saved,
      today: TODAY,
      sourceSha256: pin.sourceSha256,
      schemaSha256: pin.schemaSha256
    });
    assert.equal(plan.option, 'grounded_chat_worker');
    assert.equal(plan.monthlyQuestions, 1000);
  });
});

test('the owner selection refuses a missing scope, missing acknowledgements and unknown flags', () => {
  assert.throws(() => parseSelectionArgs(args({ '--option': null })), error => error.code === 'selection_argument_missing');
  assert.throws(() => parseSelectionArgs(args({ '--ack': null })), error => error.code === 'selection_acknowledgement_missing');
  assert.throws(() => parseSelectionArgs([...args(), '--unexpected', 'x']), error => error.code === 'selection_flag_unknown');
  assert.throws(() => parseSelectionArgs(['--option', 'grounded_chat_worker', '--list']),
    error => error.code === 'selection_list_conflict');

  // No default scope and no silently accepted partial acknowledgement set.
  assert.throws(() => buildSelection(parseSelectionArgs(args({ '--ack': 'public-content-reviewed' })), { today: TODAY }),
    error => error.code === 'scope_decision_acknowledgement_missing');
  assert.throws(() => buildSelection(parseSelectionArgs(args({ '--monthly-questions': '9000' })), { today: TODAY }),
    error => error.code === 'scope_decision_monthly_questions_invalid');
});

test('the owner selection CLI runs end to end and prints the recorded digest', () => {
  withTempDir(dir => {
    const out = join(dir, 'decision.json');
    const output = [];
    const code = main([...args(), '--out', out], {
      stdout: { write: chunk => { output.push(String(chunk)); return true; } },
      today: TODAY
    });
    assert.equal(code, 0);
    const text = output.join('');
    assert.match(text, /Recorded the owner scope selection/);
    assert.match(text, /grounded_chat_worker/);
    assert.match(text, /not a deployment approval/);
    const saved = JSON.parse(readFileSync(out, 'utf8'));
    assert.equal(saved.kind, 'launch-and-own-chatbot-scope-decision');
  });
});
