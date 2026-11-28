import { NETWORKS } from "./chains.js";
import { createGeminiClient, getGeminiApiKey, getModelId, type EnvMap, type LlmClient } from "./gemini.js";
import { cors, methodOf, readJsonBody, tooLarge, type HttpRequest, type HttpResponse } from "./http.js";
import { parseJsonPayload } from "./json.js";
import { allow, clientIp } from "./rate-limit.js";
import { localSummary } from "./registry.js";
import { parseSummarizeRequest, summarizeResponseSchema, type SummarizeRequest } from "./schemas.js";

export const SUMMARIZE_LIMIT = 10;
export const SUMMARIZE_WINDOW_MS = 60_000;

export interface SummarizeDeps {
  env?: EnvMap;
  client?: LlmClient;
  now?: number;
}

export interface SummarizeSuccess {
  mode: "live" | "fallback";
  summary: string;
  notice?: string;
}

const SYSTEM = `You summarize ERC-8004 agent registry records for a read-only explorer.
Use only the provided JSON. Do not invent endpoints, owners, scores, or capabilities.
Write 2-4 short sentences in English. Return JSON: {"summary": string}.`;

export function fallbackSummary(input: SummarizeRequest): string {
  return localSummary({
    networkLabel: NETWORKS[input.network].label,
    agentId: input.agentId,
    owner: input.owner,
    name: input.name,
    description: input.description,
    feedbackCount: input.feedbackCount,
    summaryValue: input.summaryValue,
  });
}

export async function executeSummarize(
  input: unknown,
  deps: SummarizeDeps = {},
): Promise<{ ok: true; result: SummarizeSuccess } | { ok: false; status: number; error: string }> {
  const parsed = parseSummarizeRequest(input);
  if (!parsed.ok) return { ok: false, status: 400, error: parsed.error };

  const env = deps.env ?? process.env;
  const apiKey = getGeminiApiKey(env);
  const fallback = (notice: string): SummarizeSuccess => ({
    mode: "fallback",
    summary: fallbackSummary(parsed.value),
    notice,
  });

  if (!apiKey) {
    return { ok: true, result: fallback("No API key is configured, so this used a local summary.") };
  }

  const client = deps.client ?? createGeminiClient(apiKey, getModelId(env));
  const user = JSON.stringify({
    network: NETWORKS[parsed.value.network].label,
    agentId: parsed.value.agentId,
    owner: parsed.value.owner,
    agentURI: parsed.value.agentURI,
    name: parsed.value.name,
    description: parsed.value.description,
    services: parsed.value.services,
    feedbackCount: parsed.value.feedbackCount,
    summaryValue: parsed.value.summaryValue,
  });

  const once = async (): Promise<string> => {
    const text = await client.complete({ system: SYSTEM, user });
    const json = parseJsonPayload(text);
    const out = summarizeResponseSchema.safeParse(json);
    if (!out.success) throw new Error("bad shape");
    return out.data.summary.trim();
  };

  try {
    try {
      const summary = await once();
      return { ok: true, result: { mode: "live", summary } };
    } catch {
      const summary = await once();
      return { ok: true, result: { mode: "live", summary } };
    }
  } catch {
    return { ok: true, result: fallback("The live model failed, so this used a local summary instead.") };
  }
}

export async function handleSummarizeHttp(
  req: HttpRequest,
  res: HttpResponse,
  deps: SummarizeDeps = {},
): Promise<void> {
  cors(res);
  if (methodOf(req) === "OPTIONS") {
    res.status(204).json(null);
    return;
  }
  if (methodOf(req) !== "POST") {
    res.status(405).json({ error: "Use POST." });
    return;
  }
  if (tooLarge(req)) {
    res.status(413).json({ error: "The request is too large." });
    return;
  }
  const body = readJsonBody(req);
  if (!body.ok) {
    res.status(400).json({ error: body.error });
    return;
  }
  const ip = clientIp(req.headers ?? {}, req.socket?.remoteAddress ?? "unknown");
  if (!allow(`summarize:${ip}`, SUMMARIZE_LIMIT, SUMMARIZE_WINDOW_MS, deps.now ?? Date.now())) {
    res.status(429).json({ error: "Too many summary requests. Please wait a moment and try again." });
    return;
  }
  const result = await executeSummarize(body.value, deps);
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.status(200).json(result.result);
}
