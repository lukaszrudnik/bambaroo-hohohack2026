// The only place that talks to the Claude API. Everything else depends on the small
// LlmClient interface, so unit tests inject a fake and never need a key.

import Anthropic from "@anthropic-ai/sdk";

export interface LlmClient {
  create(
    params: Anthropic.MessageCreateParamsNonStreaming,
    options?: { signal?: AbortSignal },
  ): Promise<Anthropic.Message>;
}

let override: LlmClient | undefined;
let real: LlmClient | undefined;

/** Unit tests: replace the client (pass undefined to restore the real one). */
export function setLlmClient(client: LlmClient | undefined): void {
  override = client;
}

export function getLlmClient(): LlmClient {
  if (override) return override;
  if (!real) {
    // Credentials resolve from the environment (ANTHROPIC_API_KEY or an `ant auth login`
    // profile). One SDK retry, as in the plan; the agent loops add an overall deadline.
    const sdk = new Anthropic({ maxRetries: 1 });
    real = { create: (params, options) => sdk.messages.create(params, options) };
  }
  return real;
}
