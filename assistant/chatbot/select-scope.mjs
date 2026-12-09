// Record the owner's exact chatbot scope selection (WS11).
//
// The requirement is that the *owner* selects the scope before any resource is
// planned. This is the small, explicit step between the proposal and the
// adapter: it prints the options, validates the acknowledgements, monthly
// question cap and optional cost ceiling, and writes one digest-bound decision
// file that `createChatbotAdapter({ scopeDecision })` accepts.
//
// It creates nothing, calls no provider and stores no credential. The output is
// the owner's reviewable decision, not an approval to deploy: the shared WS4
// lifecycle still stops at review and asks for the exact mutation plan.
//
//   node assistant/chatbot/select-scope.mjs --list
//   node assistant/chatbot/select-scope.mjs \
//     --option grounded_chat_worker \
//     --selected-by owner@example.com \
//     --monthly-questions 1000 \
//     --ceiling 5 \
//     --ack public-content-reviewed,transcript-retention,model-cost-approved \
//     --out "$HOME/.config/launch-and-own/chatbot-scope-decision.json"
//
// Keep the decision file outside the repository: it names the owner.
//
// Node-only.

import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SCOPE_OPTION_IDS,
  assertOwnerScopeDecision,
  createOwnerScopeDecision,
  formatScopeOptions,
  getScopeOption
} from './scope.mjs';

export const SELECTION_USAGE = [
  'Record the owner-selected chatbot scope.',
  '',
  'Usage:',
  '  node assistant/chatbot/select-scope.mjs --list',
  '  node assistant/chatbot/select-scope.mjs --option <scope> --selected-by <name>',
  '    --monthly-questions <n> --ack <ack,ack> [--ceiling <usd>] [--note <text>]',
  '    [--date <YYYY-MM-DD>] [--out <file>]',
  '',
  'Scopes: ' + SCOPE_OPTION_IDS.join(', ')
].join('\n');

function failure(code, message, details = null) {
  const error = new Error(message);
  error.code = code;
  if (details !== null) error.details = details;
  return error;
}

/**
 * Parse `argv` (without node/script) into a selection request. Throws a coded
 * error for every unknown or missing value instead of guessing a default.
 */
export function parseSelectionArgs(argv = []) {
  const values = { list: false, acknowledgements: [], note: '', out: null };
  const seen = new Set();
  let sawSelectionFlag = false;
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === '--list') {
      values.list = true;
      continue;
    }
    sawSelectionFlag = true;
    if (!flag.startsWith('--')) {
      throw failure('selection_argument_invalid', 'Unexpected argument: ' + String(flag));
    }
    const next = argv[index + 1];
    if (next === undefined || next.startsWith('--')) {
      throw failure('selection_argument_missing', 'Missing value for ' + flag);
    }
    index += 1;
    if (flag === '--ack') {
      values.acknowledgements.push(...String(next).split(',').map(item => item.trim()).filter(Boolean));
      seen.add('ack');
      continue;
    }
    const field = {
      '--option': 'option',
      '--selected-by': 'selectedBy',
      '--monthly-questions': 'monthlyQuestions',
      '--ceiling': 'monthlyCeilingUsd',
      '--note': 'note',
      '--date': 'selectedAt',
      '--out': 'out'
    }[flag];
    if (!field) throw failure('selection_flag_unknown', 'Unknown flag: ' + flag);
    if (seen.has(field)) throw failure('selection_flag_duplicate', 'Flag repeated: ' + flag);
    seen.add(field);
    values[field] = flag === '--monthly-questions' || flag === '--ceiling' ? Number(next) : next;
  }
  if (values.list) {
    if (sawSelectionFlag) {
      throw failure('selection_list_conflict', 'Use --list by itself, or pass a selection without --list');
    }
    return Object.freeze({ list: true });
  }
  for (const field of ['option', 'selectedBy', 'monthlyQuestions']) {
    if (values[field] === undefined || values[field] === '') {
      throw failure('selection_argument_missing', 'The --' + field.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase()) + ' value is required');
    }
  }
  if (values.acknowledgements.length === 0) {
    throw failure('selection_acknowledgement_missing', 'At least one --ack is required; list them with --list');
  }
  return Object.freeze({
    ...values,
    acknowledgements: Object.freeze([...values.acknowledgements])
  });
}

/** Build the decision for one parsed selection (pure; no file is written). */
export function buildSelection(selection, { today = null } = {}) {
  if (!selection || selection.list) {
    throw failure('selection_required', 'Pass a scope selection, not --list');
  }
  const selectedAt = selection.selectedAt ?? today;
  if (!selectedAt) throw failure('selection_date_required', 'Pass --date or provide today');
  return createOwnerScopeDecision({
    option: selection.option,
    selectedBy: selection.selectedBy,
    selectedAt,
    acknowledgements: selection.acknowledgements,
    monthlyQuestions: selection.monthlyQuestions,
    monthlyCeilingUsd: selection.monthlyCeilingUsd ?? null,
    note: selection.note ?? ''
  });
}

/**
 * Write the decision as JSON. No secret is written; the file is owner-readable
 * only (0600) because it can name the person who selected the scope.
 */
export function writeSelection(selection, {
  out,
  today = new Date().toISOString().slice(0, 10)
} = {}) {
  const decision = buildSelection(selection, { today });
  const target = resolve(out ?? '');
  if (!out) throw failure('selection_out_required', 'Pass --out <file> so the decision is reviewable');
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, JSON.stringify(decision, null, 2) + '\n', { mode: 0o600 });
  chmodSync(target, 0o600);
  return Object.freeze({ file: target, decision });
}

/**
 * Read a saved decision and re-validate its digest, scope binding and freshness.
 * The adapter consumes the returned object as `scopeDecision`.
 */
export function readSelection(file, {
  today = new Date().toISOString().slice(0, 10)
} = {}) {
  if (typeof file !== 'string' || file.length === 0) {
    throw failure('selection_file_required', 'Pass the saved decision file');
  }
  let decision;
  try {
    decision = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw failure('selection_file_unreadable', 'The saved decision is not readable JSON', { file });
  }
  return assertOwnerScopeDecision(decision, { today });
}

export function main(argv = process.argv.slice(2), {
  stdout = process.stdout,
  today = new Date().toISOString().slice(0, 10)
} = {}) {
  const selection = parseSelectionArgs(argv);
  if (selection.list) {
    stdout.write(formatScopeOptions() + '\n');
    stdout.write('Record one with --option, --selected-by, --monthly-questions and --ack.\n');
    return 0;
  }
  const written = writeSelection(selection, { out: selection.out, today });
  const option = getScopeOption(written.decision.option);
  stdout.write('Recorded the owner scope selection.\n');
  stdout.write('  scope: ' + option.id + (option.recommended ? ' (recommended)' : '') + '\n');
  stdout.write('  monthly questions: ' + written.decision.monthlyQuestions + '\n');
  stdout.write('  monthly ceiling: ' + (written.decision.monthlyCeilingUsd === null ? 'none' : '$' + written.decision.monthlyCeilingUsd) + '\n');
  stdout.write('  digest: ' + written.decision.digest + '\n');
  stdout.write('  file: ' + written.file + '\n');
  stdout.write('This decision is not a deployment approval; the shared lifecycle still asks for the exact plan.\n');
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (error) {
    process.stderr.write((error.code ?? 'selection_failed') + ': ' + error.message + '\n');
    process.exitCode = 1;
  }
}
