import type { HttpRequest, HttpResponse } from "../src/lib/http.js";
import type { LlmClient } from "../src/lib/gemini.js";
import type { ContractReader } from "../src/lib/registry.js";

export class FakeResponse implements HttpResponse {
  statusCode = 200;
  body: unknown = undefined;
  headers: Record<string, string> = {};

  status(code: number) {
    this.statusCode = code;
    return this;
  }

  json(body: unknown) {
    this.body = body;
  }

  setHeader(name: string, value: string) {
    this.headers[name] = value;
  }
}

export function post(body: unknown, extra: Partial<HttpRequest> = {}): HttpRequest {
  return {
    method: "POST",
    headers: { "content-type": "application/json", ...(extra.headers ?? {}) },
    body: typeof body === "string" ? body : JSON.stringify(body),
    socket: { remoteAddress: "127.0.0.1" },
    ...extra,
  };
}

export function queueClient(replies: Array<string | Error>): LlmClient {
  const queue = [...replies];
  return {
    async complete() {
      const next = queue.shift();
      if (next == null) throw new Error("no more replies");
      if (next instanceof Error) throw next;
      return next;
    },
  };
}

export const sampleRequest = {
  network: "base-sepolia" as const,
  agentId: "1",
  owner: "0x21fded74c901129977b8e28c2588595163e1e235",
  agentURI: "data:application/json,{\"name\":\"Test Agent\"}",
  name: "Test Agent 004",
  description: "Testing that NFT image displays correctly.",
  services: [{ name: "web", endpoint: "https://example.com" }],
  feedbackCount: 2,
  summaryValue: "4",
};

export function memoryReader(store: {
  owners?: Record<string, string>;
  uris?: Record<string, string>;
  wallets?: Record<string, string>;
  clients?: Record<string, string[]>;
  summaries?: Record<string, readonly [bigint, bigint, number]>;
  feedback?: Record<
    string,
    {
      clients: string[];
      indexes: bigint[];
      values: bigint[];
      decimals: number[];
      tag1s: string[];
      tag2s: string[];
      revoked: boolean[];
    }
  >;
}): ContractReader {
  const owners = store.owners ?? {};
  const uris = store.uris ?? {};
  return {
    async readIdentity(functionName, args) {
      const id = String(args?.[0] ?? "");
      if (functionName === "ownerOf") {
        if (!(id in owners)) throw new Error("ERC721NonexistentToken");
        return owners[id] as never;
      }
      if (functionName === "tokenURI") return (uris[id] ?? "") as never;
      if (functionName === "getAgentWallet") return (store.wallets?.[id] ?? "0x0000000000000000000000000000000000000000") as never;
      if (functionName === "getVersion") return "1" as never;
      throw new Error(functionName);
    },
    async readReputation(functionName, args) {
      const id = String(args?.[0] ?? "");
      if (functionName === "getClients") return (store.clients?.[id] ?? []) as never;
      if (functionName === "getSummary") return (store.summaries?.[id] ?? [0n, 0n, 0]) as never;
      if (functionName === "readAllFeedback") {
        const row = store.feedback?.[id];
        if (!row) return [[], [], [], [], [], [], []] as never;
        return [row.clients, row.indexes, row.values, row.decimals, row.tag1s, row.tag2s, row.revoked] as never;
      }
      if (functionName === "getLastIndex") return 0n as never;
      if (functionName === "readFeedback") throw new Error("missing");
      if (functionName === "getVersion") return "1" as never;
      throw new Error(functionName);
    },
  };
}
