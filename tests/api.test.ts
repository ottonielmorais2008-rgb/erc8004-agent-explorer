import { afterEach, describe, expect, it } from "vitest";
import { executeSummarize, handleSummarizeHttp, SUMMARIZE_LIMIT } from "../src/lib/api.js";
import { resetRateLimit } from "../src/lib/rate-limit.js";
import { FakeResponse, post, queueClient, sampleRequest } from "./helpers.js";

afterEach(() => {
  resetRateLimit();
});

describe("handleSummarizeHttp", () => {
  it("answers OPTIONS and rejects methods other than POST", async () => {
    const options = new FakeResponse();
    await handleSummarizeHttp({ method: "OPTIONS", headers: {} }, options);
    expect(options.statusCode).toBe(204);

    const get = new FakeResponse();
    await handleSummarizeHttp({ method: "GET", headers: {} }, get);
    expect(get.statusCode).toBe(405);
  });

  it("rejects invalid JSON and oversized bodies", async () => {
    const bad = new FakeResponse();
    await handleSummarizeHttp(post("{"), bad);
    expect(bad.statusCode).toBe(400);

    const huge = new FakeResponse();
    await handleSummarizeHttp(post("{}", { headers: { "content-length": "90000" } }), huge);
    expect(huge.statusCode).toBe(413);
  });

  it("rate-limits repeated requests from the same client", async () => {
    for (let i = 0; i < SUMMARIZE_LIMIT; i += 1) {
      const res = new FakeResponse();
      await handleSummarizeHttp(post(sampleRequest), res, { env: {}, now: 1_000 });
      expect(res.statusCode).toBe(200);
    }
    const blocked = new FakeResponse();
    await handleSummarizeHttp(post(sampleRequest), blocked, { env: {}, now: 1_000 });
    expect(blocked.statusCode).toBe(429);
  });
});

describe("executeSummarize", () => {
  it("uses a local fallback when no key is configured", async () => {
    const result = await executeSummarize(sampleRequest, { env: {} });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.result.mode).toBe("fallback");
    expect(result.result.summary).toMatch(/Test Agent 004/);
    expect(result.result.summary).toMatch(/Base Sepolia/);
    expect(result.result.notice).toMatch(/no api key/i);
  });

  it("uses a mocked live model and retries once after a bad shape", async () => {
    const result = await executeSummarize(sampleRequest, {
      env: { GEMINI_API_KEY: "test-key" },
      client: queueClient(["not-json", '{"summary":"A concise live summary of the agent."}']),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.result.mode).toBe("live");
    expect(result.result.summary).toMatch(/concise live summary/);
  });

  it("falls back locally when the live model fails twice", async () => {
    const result = await executeSummarize(sampleRequest, {
      env: { GEMINI_API_KEY: "test-key" },
      client: queueClient([new Error("down"), new Error("down")]),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.result.mode).toBe("fallback");
    expect(result.result.summary).toMatch(/Agent #1|Test Agent 004/);
    expect(result.result.notice).toMatch(/live model failed/i);
  });

  it("rejects an invalid request body", async () => {
    const result = await executeSummarize({ network: "mainnet", agentId: "1", owner: "0x1" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(400);
  });
});
