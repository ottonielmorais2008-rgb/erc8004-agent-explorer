// src/lib/chains.ts
var IDENTITY_REGISTRY = "0x8004A818BFB912233c491871b3d84c89A494BD9e";
var REPUTATION_REGISTRY = "0x8004B663056A597Dffe9eCcC1965A193B7388713";
var NETWORKS = {
  sepolia: {
    id: "sepolia",
    label: "Ethereum Sepolia",
    chainId: 11155111,
    identityRegistry: IDENTITY_REGISTRY,
    reputationRegistry: REPUTATION_REGISTRY,
    rpcUrls: [
      "https://ethereum-sepolia-rpc.publicnode.com",
      "https://rpc.sepolia.org",
      "https://1rpc.io/sepolia",
      "https://sepolia.drpc.org"
    ],
    explorerToken: (address, tokenId) => `https://sepolia.etherscan.io/token/${address}?a=${tokenId}`,
    explorerAddress: (address) => `https://sepolia.etherscan.io/address/${address}`
  },
  "base-sepolia": {
    id: "base-sepolia",
    label: "Base Sepolia",
    chainId: 84532,
    identityRegistry: IDENTITY_REGISTRY,
    reputationRegistry: REPUTATION_REGISTRY,
    rpcUrls: [
      "https://sepolia.base.org",
      "https://base-sepolia-rpc.publicnode.com",
      "https://base-sepolia.drpc.org"
    ],
    explorerToken: (address, tokenId) => `https://sepolia.basescan.org/token/${address}?a=${tokenId}`,
    explorerAddress: (address) => `https://sepolia.basescan.org/address/${address}`
  }
};
var NETWORK_LIST = [NETWORKS.sepolia, NETWORKS["base-sepolia"]];
function isNetworkId(value) {
  return value === "sepolia" || value === "base-sepolia";
}

// src/lib/gemini.ts
var DEFAULT_MODEL = "gemini-3.5-flash-lite";
function getGeminiApiKey(env = process.env) {
  const key = env.GEMINI_API_KEY ?? env.GOOGLE_GENERATIVE_AI_API_KEY ?? env.GOOGLE_API_KEY;
  if (!key || !key.trim()) return void 0;
  return key.trim();
}
function getModelId(env = process.env) {
  return env.GOOGLE_MODEL?.trim() || DEFAULT_MODEL;
}
function createGeminiClient(apiKey, model, fetchFn = fetch) {
  return {
    async complete({ system, user }) {
      return callGemini({ system, user, model, apiKey, fetchFn });
    }
  };
}
async function callGemini(options) {
  const fetchFn = options.fetchFn ?? fetch;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(options.model)}:generateContent`;
  const response = await fetchFn(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": options.apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: options.system }] },
      contents: [{ role: "user", parts: [{ text: options.user }] }],
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: 512,
        responseMimeType: "application/json"
      }
    })
  });
  if (!response.ok) throw new Error("The model service is unavailable right now.");
  const payload = await response.json();
  const text = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("").trim();
  if (!text) throw new Error("The model returned an empty response.");
  return text;
}

// src/lib/http.ts
var MAX_BODY_BYTES = 4e4;
function methodOf(req) {
  return (req.method ?? "GET").toUpperCase();
}
function header(req, name) {
  const value = req.headers?.[name] ?? req.headers?.[name.toLowerCase()];
  if (Array.isArray(value)) return value[0];
  return value;
}
function byteLength(value) {
  return new TextEncoder().encode(value).length;
}
function tooLarge(req, max = MAX_BODY_BYTES) {
  const length = header(req, "content-length");
  if (length && Number(length) > max) return true;
  if (typeof req.body === "string" && byteLength(req.body) > max) return true;
  return false;
}
function readJsonBody(req) {
  if (req.body == null || req.body === "") {
    return { ok: false, error: "Invalid JSON body." };
  }
  if (typeof req.body === "string") {
    try {
      return { ok: true, value: JSON.parse(req.body) };
    } catch {
      return { ok: false, error: "Invalid JSON body." };
    }
  }
  return { ok: true, value: req.body };
}
function cors(res) {
  res.setHeader?.("Access-Control-Allow-Origin", "*");
  res.setHeader?.("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader?.("Access-Control-Allow-Headers", "Content-Type");
}

// src/lib/json.ts
function parseJsonPayload(text) {
  if (typeof text !== "string" || !text.trim()) {
    throw new Error("The model returned an empty response.");
  }
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const raw = (fenced ? fenced[1] : trimmed).trim();
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("The model response did not contain a JSON object.");
  }
  try {
    return JSON.parse(raw.slice(start, end + 1));
  } catch {
    throw new Error("The model response was not valid JSON.");
  }
}

// src/lib/rate-limit.ts
var hits = /* @__PURE__ */ new Map();
function allow(key, limit = 20, windowMs = 6e4, now = Date.now()) {
  const recent = (hits.get(key) ?? []).filter((time) => now - time < windowMs);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5e3) hits.clear();
  return true;
}
function clientIp(headers, fallback2 = "unknown") {
  const forwarded = headers["x-forwarded-for"];
  const value = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  if (value && value.trim()) return value.split(",")[0].trim();
  const real = headers["x-real-ip"];
  const realValue = Array.isArray(real) ? real[0] : real;
  if (realValue && realValue.trim()) return realValue.trim();
  return fallback2;
}

// src/lib/registry.ts
import { createPublicClient, fallback, http } from "viem";
import { baseSepolia, sepolia } from "viem/chains";

// src/lib/schemas.ts
import { z } from "zod";
var optionalText = z.string().optional();
var serviceSchema = z.object({
  name: optionalText,
  endpoint: optionalText,
  version: optionalText,
  skills: z.array(z.unknown()).optional(),
  domains: z.array(z.unknown()).optional()
}).passthrough();
var registrationEntrySchema = z.object({
  agentId: z.union([z.number(), z.string()]).optional(),
  agentRegistry: optionalText
}).passthrough();
var registrationFileSchema = z.object({
  type: optionalText,
  name: optionalText,
  description: optionalText,
  image: optionalText,
  services: z.array(serviceSchema).optional(),
  endpoints: z.array(serviceSchema).optional(),
  x402Support: z.boolean().optional(),
  active: z.boolean().optional(),
  registrations: z.array(registrationEntrySchema).optional(),
  supportedTrust: z.array(z.string()).optional()
}).passthrough();
var summarizeRequestSchema = z.object({
  network: z.string().refine(isNetworkId, "Unknown network."),
  agentId: z.string().regex(/^[0-9]+$/, "Agent ID must be a positive integer."),
  owner: z.string().min(1).max(128),
  agentURI: z.string().max(8e3).optional().default(""),
  name: z.string().max(200).optional().default(""),
  description: z.string().max(4e3).optional().default(""),
  services: z.array(
    z.object({
      name: z.string().max(120).optional().default(""),
      endpoint: z.string().max(500).optional().default("")
    })
  ).max(20).optional().default([]),
  feedbackCount: z.number().int().nonnegative().max(1e9).optional().default(0),
  summaryValue: z.string().max(80).optional().default("")
});
var summarizeResponseSchema = z.object({
  summary: z.string().min(1).max(2e3)
});
function parseSummarizeRequest(value) {
  const parsed = summarizeRequestSchema.safeParse(value);
  if (!parsed.success) return { ok: false, error: "Invalid summary request." };
  return { ok: true, value: parsed.data };
}

// src/lib/registry.ts
function localSummary(input) {
  const name = input.name?.trim();
  const who = name ? `${name} (agent #${input.agentId})` : `Agent #${input.agentId}`;
  const desc = input.description?.trim();
  const descBit = desc ? ` ${desc.replace(/\s+/g, " ").slice(0, 220)}` : "";
  const feedback = input.feedbackCount && input.feedbackCount > 0 ? ` On-chain feedback count: ${input.feedbackCount}${input.summaryValue ? ` (summary ${input.summaryValue})` : ""}.` : " No on-chain feedback was found.";
  return `${who} is registered on ${input.networkLabel}. Owner: ${input.owner}.${descBit}${feedback} This is a read-only view of public registry data.`;
}

// src/lib/api.ts
var SUMMARIZE_LIMIT = 10;
var SUMMARIZE_WINDOW_MS = 6e4;
var SYSTEM = `You summarize ERC-8004 agent registry records for a read-only explorer.
Use only the provided JSON. Do not invent endpoints, owners, scores, or capabilities.
Write 2-4 short sentences in English. Return JSON: {"summary": string}.`;
function fallbackSummary(input) {
  return localSummary({
    networkLabel: NETWORKS[input.network].label,
    agentId: input.agentId,
    owner: input.owner,
    name: input.name,
    description: input.description,
    feedbackCount: input.feedbackCount,
    summaryValue: input.summaryValue
  });
}
async function executeSummarize(input, deps = {}) {
  const parsed = parseSummarizeRequest(input);
  if (!parsed.ok) return { ok: false, status: 400, error: parsed.error };
  const env = deps.env ?? process.env;
  const apiKey = getGeminiApiKey(env);
  const fallback2 = (notice) => ({
    mode: "fallback",
    summary: fallbackSummary(parsed.value),
    notice
  });
  if (!apiKey) {
    return { ok: true, result: fallback2("No API key is configured, so this used a local summary.") };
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
    summaryValue: parsed.value.summaryValue
  });
  const once = async () => {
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
    return { ok: true, result: fallback2("The live model failed, so this used a local summary instead.") };
  }
}
async function handleSummarizeHttp(req, res, deps = {}) {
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

// server/summarize.ts
var maxDuration = 20;
async function handler(req, res) {
  await handleSummarizeHttp(req, res);
}
export {
  handler as default,
  maxDuration
};
