// Manual agentic loop (Messages API + client tools). We own the loop on purpose: every tool
// call goes through our handlers, which is where the code-level safeguards live.

import type Anthropic from "@anthropic-ai/sdk";
import { getLlmClient } from "./client";

export type ToolOutcome = {
  /** Text returned to the model as the tool_result. */
  content: string;
  isError?: boolean;
  /** End the loop after this tool (e.g. the router's `decide`). */
  stop?: boolean;
};

export type ToolHandler = (name: string, input: unknown) => Promise<ToolOutcome> | ToolOutcome;

export type LoopOptions = {
  model: string;
  system: string;
  messages: Anthropic.MessageParam[];
  tools: Anthropic.Tool[];
  maxSteps: number;
  effort: "low" | "medium" | "high";
  timeoutMs: number;
  maxTokens?: number;
  onTool: ToolHandler;
};

export type LoopResult = {
  /** Final assistant text (may be empty). */
  text: string;
  stoppedByTool: boolean;
  steps: number;
};

export class LlmLoopError extends Error {
  constructor(
    message: string,
    readonly kind: "refusal" | "max_steps" | "timeout" | "api" | "max_tokens",
  ) {
    super(message);
  }
}

function textOf(content: Anthropic.ContentBlock[]): string {
  return content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
}

export async function runToolLoop(opts: LoopOptions): Promise<LoopResult> {
  const client = getLlmClient();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
  const messages: Anthropic.MessageParam[] = [...opts.messages];

  try {
    for (let step = 1; step <= opts.maxSteps; step++) {
      let response: Anthropic.Message;
      try {
        response = await client.create(
          {
            model: opts.model,
            // Thinking is adaptive and on by default on Claude Haiku 5.5; it counts against
            // max_tokens, so leave room. Sampling params (temperature) are rejected: not sent.
            max_tokens: opts.maxTokens ?? 4096,
            output_config: { effort: opts.effort },
            system: opts.system,
            tools: opts.tools,
            messages,
          },
          { signal: controller.signal },
        );
      } catch (err) {
        if (controller.signal.aborted) throw new LlmLoopError("Przekroczono czas odpowiedzi modelu", "timeout");
        throw new LlmLoopError(err instanceof Error ? err.message : String(err), "api");
      }

      if (response.stop_reason === "refusal") throw new LlmLoopError("Model odmówił odpowiedzi", "refusal");

      const toolUses = response.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
      if (toolUses.length === 0) {
        if (response.stop_reason === "max_tokens") throw new LlmLoopError("Odpowiedź modelu ucięta", "max_tokens");
        return { text: textOf(response.content), stoppedByTool: false, steps: step };
      }

      // Keep the full content (thinking blocks included) when replaying the turn.
      messages.push({ role: "assistant", content: response.content });

      const results: Anthropic.ToolResultBlockParam[] = [];
      let stop = false;
      for (const use of toolUses) {
        let outcome: ToolOutcome;
        try {
          outcome = await opts.onTool(use.name, use.input);
        } catch (err) {
          outcome = { content: `Błąd narzędzia: ${err instanceof Error ? err.message : String(err)}`, isError: true };
        }
        results.push({
          type: "tool_result",
          tool_use_id: use.id,
          content: outcome.content,
          ...(outcome.isError ? { is_error: true } : {}),
        });
        if (outcome.stop) stop = true;
      }
      if (stop) return { text: textOf(response.content), stoppedByTool: true, steps: step };
      // All tool results of one turn go back in a single user message.
      messages.push({ role: "user", content: results });
    }
    throw new LlmLoopError("Przekroczono limit kroków agenta", "max_steps");
  } finally {
    clearTimeout(timer);
  }
}
