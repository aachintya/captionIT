// gpt-oss-120b on Groq (OpenAI-compatible chat completions with tools).
// Picked in model-compare/: 16/17 edit commands, 4/4 clarifications, ~0.8 s, ~₹0.62 per reel.
import { GROQ_MODEL, requireKey } from "../env";

const URL = "https://api.groq.com/openai/v1/chat/completions";
const RETRY_STATUSES = [429, 500, 503]; // rate limited or overloaded: usually clears after a short wait
const MAX_RETRIES = 3;

// ---------- Types ----------

export type ChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export interface Tool {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export interface ChatResult {
  content: string | null;
  toolCalls: ToolCall[];
  tokens: number;
}

// ---------- Helpers ----------

/** Declares a tool the model can call. */
export function fn(name: string, description: string, properties: Record<string, unknown>, required: string[]): Tool {
  return {
    type: "function",
    function: {
      name,
      description,
      parameters: { type: "object", properties, required, additionalProperties: false },
    },
  };
}

/** The tool call's arguments as an object ({} if the model sent invalid JSON). */
export function parseArgs(call: ToolCall): Record<string, any> {
  try {
    return JSON.parse(call.function.arguments || "{}");
  } catch {
    return {};
  }
}

// ---------- The call ----------

export async function chat(
  messages: ChatMessage[],
  tools: Tool[],
  options: { toolChoice?: "auto" | "required" } = {},
): Promise<ChatResult> {
  const body = JSON.stringify({
    model: GROQ_MODEL,
    messages,
    tools,
    tool_choice: options.toolChoice ?? "auto",
    reasoning_effort: "low",
    temperature: 0.2,
  });

  for (let attempt = 1; ; attempt++) {
    let resp: Response;
    try {
      resp = await fetch(URL, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${requireKey("GROQ_API_KEY")}` },
        signal: AbortSignal.timeout(30_000),
        body,
      });
    } catch (e) {
      // Connection dropped or timed out before a reply: try again like an overloaded server.
      if (attempt > MAX_RETRIES) throw new Error(`Groq unreachable: ${(e as Error).message}`);
      console.warn(`groq request failed (${(e as Error).message}), retrying in ${2 * attempt}s`);
      await sleep(2 * attempt);
      continue;
    }

    if (RETRY_STATUSES.includes(resp.status) && attempt <= MAX_RETRIES) {
      await waitBeforeRetry(resp, attempt);
      continue;
    }
    if (resp.status === 429) {
      // Still rate limited after the retries.
      throw new RateLimitError(Number(resp.headers.get("retry-after")) || undefined, await errorMessage(resp));
    }
    if (!resp.ok) {
      throw new Error(`Groq HTTP ${resp.status}: ${(await resp.text()).slice(0, 300)}`);
    }

    const data = (await resp.json()) as any;
    const message = data.choices?.[0]?.message ?? {};
    return {
      content: message.content ?? null,
      toolCalls: message.tool_calls ?? [],
      tokens: data.usage?.total_tokens ?? 0,
    };
  }
}

/**
 * Groq's rate limit was hit and waiting it out isn't worth it. The message is what the creator
 * sees (the error handler sends it with status 429); Groq's own text, which names the
 * organisation and token counts, only goes to the server log.
 */
export class RateLimitError extends Error {
  status = 429;
  constructor(retryAfterSeconds: number | undefined, detail: string) {
    super(retryAfterSeconds ? `API rate limit reached. Try again in ${retryAfterSeconds}s.` : "API rate limit reached. Try again in a minute.");
    console.warn(`groq rate limited (retry after ${retryAfterSeconds ?? "?"}s): ${detail}`);
  }
}

/** Longest wait worth retrying for. Longer ones (e.g. the free plan's daily token limit) fail now. */
const MAX_WAIT_SECONDS = 20;

async function waitBeforeRetry(resp: Response, attempt: number) {
  const seconds = Number(resp.headers.get("retry-after")) || 2 * attempt;
  const reason = await errorMessage(resp);
  if (seconds > MAX_WAIT_SECONDS) {
    if (resp.status === 429) throw new RateLimitError(seconds, reason);
    throw new Error(`Groq HTTP ${resp.status}, busy for ${seconds}s: ${reason}`);
  }
  console.warn(`groq HTTP ${resp.status}, retrying in ${seconds}s: ${reason}`);
  await sleep(seconds);
}

async function errorMessage(resp: Response): Promise<string> {
  const text = await resp.text().catch(() => "");
  try {
    return String(JSON.parse(text).error?.message ?? text).slice(0, 200);
  } catch {
    return text.slice(0, 200);
  }
}

function sleep(seconds: number) {
  return new Promise((resolve) => setTimeout(resolve, seconds * 1000));
}
