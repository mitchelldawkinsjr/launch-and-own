// Opt-in live Siteverify check.
//
// Run: node tests/ws7-forms/live-siteverify.mjs
//
// This uses Cloudflare's documented Turnstile testing keys against the real
// Siteverify endpoint. It proves the deployable Worker's server-side call
// returns a genuine acceptance; it still uses a local SQLite D1, so it is not
// customer-account evidence and cannot promote the service on its own.
import {
  createCustomerFormDatabase,
  proveFormsSubmissionAndReadback,
  verifyFormsLiveEvidence
} from '../../onboarding/ws7-forms/proof.mjs';

export const TURNSTILE_TEST_SECRET = '1x0000000000000000000000000000000AA';
export const TURNSTILE_TEST_TOKEN = 'XXXX.DUMMY.TOKEN.XXXX';

const database = createCustomerFormDatabase();
try {
  const evidence = await proveFormsSubmissionAndReadback({
    database,
    hostname: 'example.com',
    gateApprovalId: 'live_siteverify_gate_1',
    limits: { retentionDays: 30, maxSubmissionsPerDay: 20, maxBodyBytes: 8192 },
    turnstileSecret: TURNSTILE_TEST_SECRET,
    token: TURNSTILE_TEST_TOKEN,
    useRealSiteverify: true,
    siteverifyFetch: undefined,
    accountId: 'abcdef0123456789abcdef0123456789',
    databaseId: '11111111-2222-3333-4444-555555555555'
  });
  const promotion = verifyFormsLiveEvidence({ evidence, review: null });
  console.log(JSON.stringify({
    kind: evidence.kind,
    liveProvider: evidence.liveProvider,
    serverSiteverify: evidence.serverSiteverify,
    siteverifyCalls: evidence.siteverifyCalls,
    replayRejected: evidence.replayRejected,
    storedSubmissions: evidence.storedSubmissions,
    ownerReadbackCount: evidence.ownerReadback.count,
    acceptedLocation: evidence.acceptedLocation,
    promotionEligible: evidence.promotionEligible,
    promotionGate: promotion.ok ? 'eligible' : promotion.code
  }, null, 2));
} finally {
  database.close();
}
