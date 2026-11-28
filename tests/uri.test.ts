import { describe, expect, it } from "vitest";
import { isBlockedHost, parseIpfsPath, resolveRegistrationUri, UriError } from "../src/lib/uri.js";

const FILE = { type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1", name: "Dave" };

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

describe("URI safety", () => {
  it("blocks localhost and private hosts", () => {
    expect(isBlockedHost("localhost")).toBe(true);
    expect(isBlockedHost("127.0.0.1")).toBe(true);
    expect(isBlockedHost("192.168.1.10")).toBe(true);
    expect(isBlockedHost("10.0.0.2")).toBe(true);
    expect(isBlockedHost("169.254.169.254")).toBe(true);
    expect(isBlockedHost("metadata.google.internal")).toBe(true);
    expect(isBlockedHost("example.com")).toBe(false);
  });

  it("extracts an IPFS path from ipfs and gateway URLs", () => {
    expect(parseIpfsPath("ipfs://QmAbc")).toBe("QmAbc");
    expect(parseIpfsPath("ipfs://ipfs/bafkxxx/file.json")).toBe("bafkxxx/file.json");
    expect(parseIpfsPath("https://ipfs.io/ipfs/QmAbc")).toBe("QmAbc");
  });
});

describe("resolveRegistrationUri", () => {
  it("decodes a standard base64 data URI", async () => {
    const payload = btoa(JSON.stringify(FILE));
    const resolved = await resolveRegistrationUri(`data:application/json;base64,${payload}`);
    expect(resolved.source).toBe("data");
    expect(resolved.json).toEqual(FILE);
  });

  it("accepts a data URI that is labelled base64 but contains raw JSON", async () => {
    const uri = `data:application/json;base64,${JSON.stringify(FILE)}`;
    const resolved = await resolveRegistrationUri(uri);
    expect(resolved.json).toEqual(FILE);
  });

  it("decodes a plain JSON data URI", async () => {
    const resolved = await resolveRegistrationUri(`data:application/json,${JSON.stringify(FILE)}`);
    expect(resolved.json).toEqual(FILE);
  });

  it("fetches an https URI with a timeout and size limit", async () => {
    const fetchFn: typeof fetch = async () => jsonResponse(FILE);
    const resolved = await resolveRegistrationUri("https://example.com/agent.json", { fetchFn });
    expect(resolved.source).toBe("https");
    expect(resolved.json).toEqual(FILE);
  });

  it("rejects local http URLs and dangerous schemes", async () => {
    await expect(resolveRegistrationUri("http://127.0.0.1/secret.json")).rejects.toBeInstanceOf(UriError);
    await expect(resolveRegistrationUri("javascript:alert(1)")).rejects.toBeInstanceOf(UriError);
    await expect(resolveRegistrationUri("file:///etc/passwd")).rejects.toBeInstanceOf(UriError);
  });

  it("tries the next IPFS gateway after the first fails", async () => {
    let calls = 0;
    const fetchFn: typeof fetch = async (input) => {
      calls += 1;
      const url = String(input);
      if (url.includes("ipfs.io")) return new Response("nope", { status: 403 });
      return jsonResponse(FILE);
    };
    const resolved = await resolveRegistrationUri("ipfs://QmXFE7C3FJb7QmaHxeNPrQ9FYAiRqJwGjCMTLiewroZVko", {
      fetchFn,
      timeoutMs: 200,
    });
    expect(resolved.source).toBe("ipfs");
    expect(resolved.json).toEqual(FILE);
    expect(calls).toBeGreaterThanOrEqual(2);
  });

  it("times out a hung request", async () => {
    const fetchFn: typeof fetch = async (_input, init) => {
      return new Promise((_, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const error = new Error("aborted");
          error.name = "AbortError";
          reject(error);
        });
      });
    };
    await expect(
      resolveRegistrationUri("https://example.com/slow.json", { fetchFn, timeoutMs: 20 }),
    ).rejects.toThrow(/timed out/i);
  });

  it("rejects a file that is over the size limit", async () => {
    const fetchFn: typeof fetch = async () => jsonResponse(FILE, 200, { "content-length": "999999" });
    await expect(resolveRegistrationUri("https://example.com/big.json", { fetchFn, maxBytes: 100 })).rejects.toThrow(
      /size limit/i,
    );
  });
});
