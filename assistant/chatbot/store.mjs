// D1 access for the chatbot Worker.
//
// Every counter is a single guarded statement, so two concurrent requests
// cannot both pass a limit. Only a hash of the client address is stored. The
// transcript table is the only place a visitor's words are kept, bounded by the
// owner's retention window, and it is emptied by the scheduled job even when no
// visitor ever asks another question.

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

export const utcDay = nowMs => new Date(nowMs).toISOString().slice(0, 10);
export const utcMonth = nowMs => new Date(nowMs).toISOString().slice(0, 7);
export const minuteBucket = nowMs => Math.floor(nowMs / MINUTE_MS);

function clockMs(now) {
  return typeof now === 'function' ? now() : now;
}

export async function usedQuestions(db, { now = () => Date.now() } = {}) {
  const row = await db.prepare('SELECT questions FROM chatbot_usage WHERE day = ?')
    .bind(utcDay(clockMs(now)))
    .first();
  return row?.questions ?? 0;
}

export async function usedMonthQuestions(db, { now = () => Date.now() } = {}) {
  const row = await db.prepare('SELECT questions FROM chatbot_usage_month WHERE month = ?')
    .bind(utcMonth(clockMs(now)))
    .first();
  return row?.questions ?? 0;
}

export async function usedNeurons(db, { now = () => Date.now() } = {}) {
  const row = await db.prepare('SELECT neurons FROM chatbot_usage WHERE day = ?')
    .bind(utcDay(clockMs(now)))
    .first();
  return row?.neurons ?? 0;
}

/** Reserve one question for today and this month. Returns a named refusal, never a silent pass. */
export async function reserveQuestion(db, {
  limit, monthlyLimit = null, now = () => Date.now()
} = {}) {
  if (!Number.isSafeInteger(limit) || limit < 1) return { ok: false, reason: 'daily_limit' };
  // One clock read so midnight cannot split the day increment from a monthly rollback.
  const nowMs = clockMs(now);
  const dayKey = utcDay(nowMs);
  const monthKey = utcMonth(nowMs);

  const day = await db.prepare(
    'INSERT INTO chatbot_usage(day, questions, neurons) VALUES (?, 1, 0) ' +
    'ON CONFLICT(day) DO UPDATE SET questions = questions + 1 ' +
    'WHERE chatbot_usage.questions + 1 <= ? ' +
    'RETURNING questions'
  ).bind(dayKey, limit).first();
  if (!day) return { ok: false, reason: 'daily_limit' };

  if (monthlyLimit === null) return { ok: true, reason: null };
  if (!Number.isSafeInteger(monthlyLimit) || monthlyLimit < 1) {
    await db.prepare('UPDATE chatbot_usage SET questions = MAX(0, questions - 1) WHERE day = ?')
      .bind(dayKey).run();
    return { ok: false, reason: 'monthly_limit' };
  }
  const month = await db.prepare(
    'INSERT INTO chatbot_usage_month(month, questions) VALUES (?, 1) ' +
    'ON CONFLICT(month) DO UPDATE SET questions = questions + 1 ' +
    'WHERE chatbot_usage_month.questions + 1 <= ? ' +
    'RETURNING questions'
  ).bind(monthKey, monthlyLimit).first();
  if (month) return { ok: true, reason: null };
  // Give the daily slot back with the same day key. Do not swallow D1 errors:
  // a failed rollback must surface so the request is not treated as a clean refusal.
  await db.prepare('UPDATE chatbot_usage SET questions = MAX(0, questions - 1) WHERE day = ?')
    .bind(dayKey).run();
  return { ok: false, reason: 'monthly_limit' };
}

/** Reserve Neurons for today. Returns false when the reservation would exceed the budget. */
export async function reserveNeurons(db, neurons, { limit, now = () => Date.now() } = {}) {
  if (!Number.isSafeInteger(neurons) || neurons < 1 || neurons > limit) return false;
  const row = await db.prepare(
    'INSERT INTO chatbot_usage(day, questions, neurons) VALUES (?, 0, ?) ' +
    'ON CONFLICT(day) DO UPDATE SET neurons = neurons + excluded.neurons ' +
    'WHERE chatbot_usage.neurons + excluded.neurons <= ? ' +
    'RETURNING neurons'
  ).bind(utcDay(clockMs(now)), neurons, limit).first();
  return Boolean(row);
}

/** Fixed-window per-client limit. `keyHash` is a digest, never an address. */
export async function consumeRate(db, keyHash, { perMinute, now = () => Date.now() } = {}) {
  if (!Number.isSafeInteger(perMinute) || perMinute < 1) return false;
  const row = await db.prepare(
    'INSERT INTO chatbot_rate(bucket, key_hash, count) VALUES (?, ?, 1) ' +
    'ON CONFLICT(bucket, key_hash) DO UPDATE SET count = count + 1 ' +
    'WHERE chatbot_rate.count + 1 <= ? ' +
    'RETURNING count'
  ).bind(minuteBucket(clockMs(now)), keyHash, perMinute).first();
  return Boolean(row);
}

/**
 * Store one transcript. Callers must skip this entirely when retention is
 * disabled: a zero-day configuration writes no visitor text at all.
 */
export async function saveTranscript(db, {
  question, answer, citations = [], grounded = false, model = null, now = () => Date.now()
} = {}) {
  await db.prepare(
    'INSERT INTO chatbot_transcripts(created_at, grounded, question, answer, citations, model) ' +
    'VALUES (?, ?, ?, ?, ?, ?)'
  ).bind(clockMs(now), grounded ? 1 : 0, question, answer, JSON.stringify(citations), model).run();
}

/**
 * Delete transcripts outside the retention window and old rate buckets. The
 * scheduled handler calls this and lets a failure surface, so a broken
 * deployment cannot quietly keep visitor data forever.
 */
export async function purgeExpired(db, { retentionDays, now = () => Date.now() } = {}) {
  const nowMs = clockMs(now);
  let transcriptsDeleted = 0;
  if (Number.isSafeInteger(retentionDays) && retentionDays > 0) {
    const cutoff = nowMs - retentionDays * DAY_MS;
    const transcripts = await db.prepare('DELETE FROM chatbot_transcripts WHERE created_at < ?')
      .bind(cutoff).run();
    transcriptsDeleted = transcripts?.meta?.changes ?? 0;
  } else {
    // Retention disabled means nothing may be stored at all; clear any rows a
    // previous configuration left behind rather than leaving them indefinitely.
    const transcripts = await db.prepare('DELETE FROM chatbot_transcripts').run();
    transcriptsDeleted = transcripts?.meta?.changes ?? 0;
  }
  const monthly = await db.prepare('DELETE FROM chatbot_usage_month WHERE month < ?')
    .bind(utcMonth(nowMs - 62 * DAY_MS)).run();
  const buckets = await db.prepare('DELETE FROM chatbot_rate WHERE bucket < ?')
    .bind(minuteBucket(nowMs) - 60).run();
  return {
    transcriptsDeleted,
    monthlyRowsDeleted: monthly?.meta?.changes ?? 0,
    rateBucketsDeleted: buckets?.meta?.changes ?? 0,
    cutoff: nowMs - Math.max(0, Number(retentionDays) || 0) * DAY_MS
  };
}
