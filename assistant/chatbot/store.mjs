// D1 access for the chatbot Worker.
//
// Every counter is a single guarded statement, so two concurrent requests
// cannot both pass a limit. Only a hash of the client address is stored. The
// transcript table is the only place a visitor's words are kept, bounded by the
// owner's retention window.

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

export const utcDay = nowMs => new Date(nowMs).toISOString().slice(0, 10);
export const minuteBucket = nowMs => Math.floor(nowMs / MINUTE_MS);

export async function usedQuestions(db, { now = () => Date.now() } = {}) {
  const row = await db.prepare('SELECT questions FROM chatbot_usage WHERE day = ?')
    .bind(utcDay(now()))
    .first();
  return row?.questions ?? 0;
}

export async function usedNeurons(db, { now = () => Date.now() } = {}) {
  const row = await db.prepare('SELECT neurons FROM chatbot_usage WHERE day = ?')
    .bind(utcDay(now()))
    .first();
  return row?.neurons ?? 0;
}

/** Reserve one question for today. Returns false when the cap is reached. */
export async function reserveQuestion(db, { limit, now = () => Date.now() } = {}) {
  if (!Number.isSafeInteger(limit) || limit < 1) return false;
  const row = await db.prepare(
    'INSERT INTO chatbot_usage(day, questions, neurons) VALUES (?, 1, 0) ' +
    'ON CONFLICT(day) DO UPDATE SET questions = questions + 1 ' +
    'WHERE chatbot_usage.questions + 1 <= ? ' +
    'RETURNING questions'
  ).bind(utcDay(now()), limit).first();
  return Boolean(row);
}

/** Reserve Neurons for today. Returns false when the reservation would exceed the budget. */
export async function reserveNeurons(db, neurons, { limit, now = () => Date.now() } = {}) {
  if (!Number.isSafeInteger(neurons) || neurons < 1 || neurons > limit) return false;
  const row = await db.prepare(
    'INSERT INTO chatbot_usage(day, questions, neurons) VALUES (?, 0, ?) ' +
    'ON CONFLICT(day) DO UPDATE SET neurons = neurons + excluded.neurons ' +
    'WHERE chatbot_usage.neurons + excluded.neurons <= ? ' +
    'RETURNING neurons'
  ).bind(utcDay(now()), neurons, limit).first();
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
  ).bind(minuteBucket(now()), keyHash, perMinute).first();
  return Boolean(row);
}

export async function saveTranscript(db, {
  question, answer, citations = [], grounded = false, model = null, now = () => Date.now()
} = {}) {
  await db.prepare(
    'INSERT INTO chatbot_transcripts(created_at, grounded, question, answer, citations, model) ' +
    'VALUES (?, ?, ?, ?, ?, ?)'
  ).bind(now(), grounded ? 1 : 0, question, answer, JSON.stringify(citations), model).run();
}

/** Delete transcripts outside the retention window and old rate buckets. */
export async function purgeExpired(db, { retentionDays, now = () => Date.now() } = {}) {
  const nowMs = now();
  const cutoff = nowMs - retentionDays * DAY_MS;
  const transcripts = await db.prepare('DELETE FROM chatbot_transcripts WHERE created_at < ?')
    .bind(cutoff).run();
  const buckets = await db.prepare('DELETE FROM chatbot_rate WHERE bucket < ?')
    .bind(minuteBucket(nowMs) - 60).run();
  return {
    transcriptsDeleted: transcripts?.meta?.changes ?? null,
    rateBucketsDeleted: buckets?.meta?.changes ?? null,
    cutoff
  };
}
