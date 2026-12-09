// Workers AI Neuron arithmetic for the chatbot Worker.
//
// The Worker cannot import the shared canonicalizer (node:crypto), so the
// published per-model Neuron rates live here. `tests/ws11-first/provider-evidence.test.mjs`
// cross-checks them against the US-dollar rates recorded in provider-evidence.mjs,
// which is what stops this table from drifting from the provider price list.
//
// Numbers are Neurons per million tokens, from
// https://developers.cloudflare.com/workers-ai/platform/pricing/ (checked 2026-12-09).

export const USD_PER_THOUSAND_NEURONS = 0.011;
export const FREE_NEURONS_PER_DAY = 10000;

export const MODEL_NEURONS = Object.freeze({
  '@cf/openai/gpt-oss-120b': Object.freeze({ inputPerMillion: 31818, outputPerMillion: 68182 }),
  '@cf/google/gemma-4-26b-a4b-it': Object.freeze({ inputPerMillion: 9091, outputPerMillion: 27273 }),
  '@cf/baai/bge-small-en-v1.5': Object.freeze({ inputPerMillion: 1841, outputPerMillion: 1841 })
});

// Rough token count for English site copy and visitor questions. Deliberately
// conservative: over-estimating reserves a little budget the call may not use,
// which is safer than a call that exceeds the daily Neuron grant.
export const CHARS_PER_TOKEN = 4;

export function approximateTokens(text) {
  return Math.ceil(String(text ?? '').length / CHARS_PER_TOKEN);
}

export function estimateNeurons({ model, inputTokens, outputTokens = 0 }) {
  const rates = MODEL_NEURONS[model];
  if (!rates) {
    const error = new Error('Unknown Workers AI model: ' + String(model));
    error.code = 'model_unknown';
    throw error;
  }
  if (!Number.isSafeInteger(inputTokens) || inputTokens < 0) {
    const error = new Error('inputTokens must be a non-negative integer');
    error.code = 'usage_input_invalid';
    throw error;
  }
  if (!Number.isSafeInteger(outputTokens) || outputTokens < 0) {
    const error = new Error('outputTokens must be a non-negative integer');
    error.code = 'usage_input_invalid';
    throw error;
  }
  const neurons = Math.ceil(inputTokens * (rates.inputPerMillion / 1e6)) +
    Math.ceil(outputTokens * (rates.outputPerMillion / 1e6));
  return Math.max(1, neurons);
}

export function neuronsToUsd(neurons) {
  return Math.round((neurons / 1000) * USD_PER_THOUSAND_NEURONS * 1e6) / 1e6;
}
