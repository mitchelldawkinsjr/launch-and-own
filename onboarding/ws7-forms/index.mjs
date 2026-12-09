// WS7 — Forms adapter entry point.
//
// Reuses the existing customer-owned Worker, D1, Turnstile widget, #89
// cost/privacy consent, connect-form review and owner inbox. It adds no route,
// no second publishing path and no advanced intake builder.
export {
  FormsAdapterError,
  isFormsAdapterError
} from './errors.mjs';

export {
  STANDARD_FORM_HTML,
  STANDARD_FORM_FIELDS,
  canAddStandardForm,
  insertStandardContactForm
} from './standard-form.mjs';

export {
  describeFormConnection,
  planFormConnection
} from './site-connection.mjs';

export {
  FORMS_ADAPTER_REVIEW_VERSION,
  FORMS_WORKER_COMPATIBILITY_DATE,
  FORMS_WORKER_CRON,
  buildFormsAdapterReview,
  assertFormsReviewUnchanged,
  formsReviewDigest,
  formsExecutionGrantId
} from './review.mjs';

export {
  FORMS_STEP_KEYS,
  describeFormsMutation,
  formsMutationRequest
} from './mutations.mjs';

export { createFormsAdapter } from './adapter.mjs';

export {
  FORMS_REMOVAL_VERSION,
  FORMS_REMOVAL_KIND,
  FORMS_REMOVAL_RESOURCES,
  buildFormsRemovalAuthorization,
  formsReceiptDigest,
  verifyFormsRemovalAuthorization
} from './removal.mjs';

export { createFormsRevocationProvider } from './revocation-provider.mjs';

export {
  createCustomerFormDatabase,
  loadDeployableFormWorker,
  proveFormsSubmissionAndReadback,
  verifyFormsLiveEvidence
} from './proof.mjs';
