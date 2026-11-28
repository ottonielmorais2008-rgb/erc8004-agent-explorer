const DEFAULT_TIMEOUT_MS = 8_000;
const DEFAULT_MAX_BYTES = 256_000;

export const IPFS_GATEWAYS = [
  "https://ipfs.io/ipfs/",
  "https://dweb.link/ipfs/",
  "https://w3s.link/ipfs/",
  "https://gateway.pinata.cloud/ipfs/",
  "https://nftstorage.link/ipfs/",
] as const;

const PRIVATE_HOSTS = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|::1|\[::1\])$/i;
const PRIVATE_IPV4 =
  /^(10\.|127\.|169\.254\.|192\.168\.|0\.)|^(172\.(1[6-9]|2\d|3[0-1])\.)/;

export interface ResolveOptions {
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
  gateways?: readonly string[];
}

export interface ResolvedUri {
  uri: string;
  source: "data" | "https" | "ipfs";
  text: string;
  json: unknown;
  gatewayUrl?: string;
}

export class UriError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UriError";
  }
}

export function isBlockedHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.+$/, "");
  if (!host) return true;
  if (PRIVATE_HOSTS.test(host)) return true;
  if (host.endsWith(".local") || host.endsWith(".internal")) return true;
  if (host.includes(":")) {
    const compact = host.replace(/^\[|\]$/g, "");
    if (compact === "::1" || compact.startsWith("fc") || compact.startsWith("fd") || compact.startsWith("fe80")) {
      return true;
    }
  }
  return PRIVATE_IPV4.test(host);
}

export function parseIpfsPath(uri: string): string | null {
  const trimmed = uri.trim();
  const ipfsDirect = trimmed.match(/^ipfs:\/\/(?:ipfs\/)?(.+)$/i);
  if (ipfsDirect?.[1]) return ipfsDirect[1].replace(/^\/+/, "");
  const gateway = trimmed.match(/^https?:\/\/[^/]+\/ipfs\/(.+)$/i);
  if (gateway?.[1]) return gateway[1].replace(/^\/+/, "");
  return null;
}

function decodeDataUri(uri: string): string {
  const match = uri.match(/^data:([^,]*),(.*)$/s);
  if (!match) throw new UriError("The data URI is malformed.");
  const [, meta, payload] = match;
  const mime = (meta ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (mime && mime !== "application/json" && mime !== "text/json" && mime !== "application/ld+json" && mime !== "text/plain") {
    throw new UriError("Only JSON data URIs are accepted for the registration file.");
  }
  const isBase64 = /;base64/i.test(meta ?? "");
  const raw = payload ?? "";
  if (!isBase64) {
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  const padded = raw.replace(/\s/g, "") + "=".repeat((4 - (raw.length % 4)) % 4);
  // Some on-chain URIs label the payload as base64 but store raw JSON.
  const looksLikeJson = raw.trimStart().startsWith("{") || raw.trimStart().startsWith("[");
  if (looksLikeJson) return raw;
  try {
    if (typeof atob === "function") {
      const binary = atob(padded);
      const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
      return new TextDecoder().decode(bytes);
    }
  } catch {
    if (looksLikeJson) return raw;
    throw new UriError("The data URI could not be decoded.");
  }
  try {
    return Buffer.from(padded, "base64").toString("utf8");
  } catch {
    throw new UriError("The data URI could not be decoded.");
  }
}

export function parseJsonText(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new UriError("The registration file is not valid JSON.");
  }
}

async function fetchText(
  url: string,
  fetchFn: typeof fetch,
  timeoutMs: number,
  maxBytes: number,
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchFn(url, { signal: controller.signal, redirect: "follow" });
    if (!response.ok) throw new UriError(`The registration file could not be fetched (${response.status}).`);
    const length = response.headers.get("content-length");
    if (length && Number(length) > maxBytes) {
      throw new UriError("The registration file is larger than the size limit.");
    }
    const buffer = new Uint8Array(await response.arrayBuffer());
    if (buffer.byteLength > maxBytes) {
      throw new UriError("The registration file is larger than the size limit.");
    }
    return new TextDecoder().decode(buffer);
  } catch (error) {
    if (error instanceof UriError) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw new UriError("Fetching the registration file timed out.");
    }
    throw new UriError("The registration file could not be fetched.");
  } finally {
    clearTimeout(timer);
  }
}

function assertHttpUrl(url: URL): void {
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new UriError("Only https, ipfs and data URIs are supported.");
  }
  if (isBlockedHost(url.hostname)) {
    throw new UriError("Local and private URLs are blocked.");
  }
}

export async function resolveRegistrationUri(
  uri: string,
  options: ResolveOptions = {},
): Promise<ResolvedUri> {
  const trimmed = uri.trim();
  if (!trimmed) throw new UriError("This agent has no registration URI.");

  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const gateways = options.gateways ?? IPFS_GATEWAYS;

  if (trimmed.startsWith("data:")) {
    const text = decodeDataUri(trimmed);
    return { uri: trimmed, source: "data", text, json: parseJsonText(text) };
  }

  if (/^(javascript|file|vbscript):/i.test(trimmed)) {
    throw new UriError("This URI scheme is not allowed.");
  }

  const ipfsPath = parseIpfsPath(trimmed);
  if (ipfsPath) {
    if (ipfsPath.includes("..")) throw new UriError("The IPFS path is invalid.");
    const errors: string[] = [];
    for (const gateway of gateways) {
      const gatewayUrl = `${gateway}${ipfsPath}`;
      try {
        const parsed = new URL(gatewayUrl);
        assertHttpUrl(parsed);
        const text = await fetchText(gatewayUrl, fetchFn, timeoutMs, maxBytes);
        return { uri: trimmed, source: "ipfs", text, json: parseJsonText(text), gatewayUrl };
      } catch (error) {
        errors.push(error instanceof Error ? error.message : "failed");
      }
    }
    throw new UriError(
      "The IPFS registration file could not be fetched from public gateways. You can still open the CID in an IPFS gateway.",
    );
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new UriError("The registration URI is not valid.");
  }
  assertHttpUrl(url);
  const text = await fetchText(url.toString(), fetchFn, timeoutMs, maxBytes);
  return { uri: trimmed, source: "https", text, json: parseJsonText(text), gatewayUrl: url.toString() };
}
