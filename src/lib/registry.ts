import { createPublicClient, fallback, http, type Chain, type PublicClient } from "viem";
import { baseSepolia, sepolia } from "viem/chains";
import { identityRegistryAbi, reputationRegistryAbi } from "./abi.js";
import { type NetworkConfig, type NetworkId } from "./chains.js";
import { capClients, parseReputation, RECENT_FEEDBACK_LIMIT, type ReputationSummary } from "./reputation.js";
import { parseRegistrationFile, type RegistrationFile } from "./schemas.js";
import { resolveRegistrationUri, UriError } from "./uri.js";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

export interface ContractReader {
  readIdentity<T>(functionName: "ownerOf" | "tokenURI" | "getAgentWallet" | "getVersion", args?: readonly unknown[]): Promise<T>;
  readReputation<T>(
    functionName: "getClients" | "getSummary" | "getLastIndex" | "readFeedback" | "readAllFeedback" | "getVersion",
    args?: readonly unknown[],
  ): Promise<T>;
}

export interface AgentIdentity {
  agentId: bigint;
  network: NetworkId;
  owner: string;
  agentURI: string;
  agentWallet: string | null;
}

export interface RecentAgent {
  agentId: bigint;
  owner: string;
  agentURI: string;
}

export interface AgentProfile {
  identity: AgentIdentity;
  registration: RegistrationFile | null;
  registrationError: string | null;
  registrationRaw: string | null;
  reputation: ReputationSummary;
  reputationError: string | null;
}

const clientCache = new Map<NetworkId, PublicClient>();

function viemChain(network: NetworkId): Chain {
  return network === "sepolia" ? sepolia : baseSepolia;
}

export function publicClientFor(network: NetworkConfig, fetchFn?: typeof fetch): PublicClient {
  const cached = !fetchFn ? clientCache.get(network.id) : undefined;
  if (cached) return cached;
  const client = createPublicClient({
    chain: viemChain(network.id),
    transport: fallback(
      network.rpcUrls.map((url) => http(url, { timeout: 12_000, fetchFn, retryCount: 1 })),
    ),
  });
  if (!fetchFn) clientCache.set(network.id, client);
  return client;
}

export function viemReader(network: NetworkConfig, client?: PublicClient): ContractReader {
  const publicClient = client ?? publicClientFor(network);
  return {
    async readIdentity(functionName, args) {
      return publicClient.readContract({
        address: network.identityRegistry,
        abi: identityRegistryAbi,
        functionName,
        args: args as never,
      }) as Promise<never>;
    },
    async readReputation(functionName, args) {
      return publicClient.readContract({
        address: network.reputationRegistry,
        abi: reputationRegistryAbi,
        functionName,
        args: args as never,
      }) as Promise<never>;
    },
  };
}

function isMissingToken(error: unknown): boolean {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /nonexistent|invalid token|owner query for nonexistent|execution reverted|ERC721/i.test(text);
}

export async function tokenExists(reader: ContractReader, agentId: bigint): Promise<boolean> {
  try {
    const owner = await reader.readIdentity<string>("ownerOf", [agentId]);
    return Boolean(owner) && owner.toLowerCase() !== ZERO_ADDRESS;
  } catch (error) {
    if (isMissingToken(error)) return false;
    throw error;
  }
}

export async function findMaxAgentId(
  reader: ContractReader,
  hint?: bigint,
): Promise<bigint> {
  const exists = (id: bigint) => tokenExists(reader, id);

  let start = 1n;
  if (hint && hint > 0n && (await exists(hint))) start = hint;
  else if (!(await exists(1n))) return 0n;

  let lastFound = start;
  let probe = start * 2n;
  while (probe > lastFound && (await exists(probe))) {
    lastFound = probe;
    const next = probe * 2n;
    if (next > 10_000_000n) break;
    probe = next;
  }
  let lo = lastFound;
  let hi = probe <= lastFound ? lastFound + 1n : probe;
  if (await exists(hi)) {
    while (await exists(hi)) {
      lo = hi;
      hi += 64n;
      if (hi > lo + 10_000n) break;
    }
  }
  while (lo + 1n < hi) {
    const mid = (lo + hi) / 2n;
    if (await exists(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

export async function readIdentity(reader: ContractReader, network: NetworkId, agentId: bigint): Promise<AgentIdentity> {
  const owner = await reader.readIdentity<string>("ownerOf", [agentId]).catch((error: unknown) => {
    if (isMissingToken(error)) {
      throw new Error("No agent with this ID is registered on the selected network.");
    }
    throw new Error("The identity registry could not be reached. The public RPC may be rate-limited.");
  });

  let agentURI = "";
  try {
    agentURI = await reader.readIdentity<string>("tokenURI", [agentId]);
  } catch {
    agentURI = "";
  }

  let agentWallet: string | null = null;
  try {
    const wallet = await reader.readIdentity<string>("getAgentWallet", [agentId]);
    if (wallet && wallet.toLowerCase() !== ZERO_ADDRESS) agentWallet = wallet;
  } catch {
    agentWallet = null;
  }

  return { agentId, network, owner, agentURI, agentWallet };
}

function zipFeedback(
  clients: readonly string[],
  indexes: readonly bigint[],
  values: readonly bigint[],
  decimals: readonly number[] | readonly bigint[],
  tag1s: readonly string[],
  tag2s: readonly string[],
  revoked: readonly boolean[],
) {
  const length = Math.min(
    clients.length,
    indexes.length,
    values.length,
    decimals.length,
    tag1s.length,
    tag2s.length,
    revoked.length,
  );
  return Array.from({ length }, (_, i) => ({
    client: clients[i]!,
    index: indexes[i]!,
    value: values[i]!,
    valueDecimals: decimals[i]!,
    tag1: tag1s[i] ?? "",
    tag2: tag2s[i] ?? "",
    revoked: Boolean(revoked[i]),
  }));
}

export async function readReputation(reader: ContractReader, agentId: bigint): Promise<ReputationSummary> {
  const clients = capClients((await reader.readReputation<readonly `0x${string}`[]>("getClients", [agentId])) ?? []);
  if (clients.length === 0) {
    return parseReputation({
      count: 0n,
      summaryValue: 0n,
      summaryValueDecimals: 0,
      clients: [],
      entries: [],
    });
  }

  let count = 0n;
  let summaryValue = 0n;
  let summaryValueDecimals = 0;
  try {
    const summary = await reader.readReputation<readonly [bigint, bigint, number]>("getSummary", [
      agentId,
      clients,
      "",
      "",
    ]);
    count = summary[0];
    summaryValue = summary[1];
    summaryValueDecimals = Number(summary[2]);
  } catch {
    count = 0n;
  }

  let entries: ReturnType<typeof zipFeedback> = [];
  try {
    const all = await reader.readReputation<
      readonly [
        readonly `0x${string}`[],
        readonly bigint[],
        readonly bigint[],
        readonly number[],
        readonly string[],
        readonly string[],
        readonly boolean[],
      ]
    >("readAllFeedback", [agentId, clients, "", "", false]);
    entries = zipFeedback(all[0], all[1], all[2], all[3], all[4], all[5], all[6]);
  } catch {
    const fallback: ReturnType<typeof zipFeedback> = [];
    for (const client of clients.slice(-5)) {
      try {
        const last = await reader.readReputation<bigint>("getLastIndex", [agentId, client]);
        if (!last || last === 0n) continue;
        const row = await reader.readReputation<readonly [bigint, number, string, string, boolean]>("readFeedback", [
          agentId,
          client,
          last,
        ]);
        fallback.push({
          client,
          index: last,
          value: row[0],
          valueDecimals: row[1],
          tag1: row[2] ?? "",
          tag2: row[3] ?? "",
          revoked: Boolean(row[4]),
        });
      } catch {
        // skip this client
      }
    }
    entries = fallback;
  }

  const parsed = parseReputation({ count, summaryValue, summaryValueDecimals, clients, entries });
  return { ...parsed, entries: parsed.entries.slice(0, RECENT_FEEDBACK_LIMIT) };
}

export async function loadAgentProfile(
  reader: ContractReader,
  network: NetworkId,
  agentId: bigint,
  resolve = resolveRegistrationUri,
): Promise<AgentProfile> {
  const identity = await readIdentity(reader, network, agentId);
  let registration: RegistrationFile | null = null;
  let registrationError: string | null = null;
  let registrationRaw: string | null = null;

  if (!identity.agentURI.trim()) {
    registrationError = "This agent has no registration URI set on-chain.";
  } else {
    try {
      const resolved = await resolve(identity.agentURI);
      registrationRaw = resolved.text;
      const parsed = parseRegistrationFile(resolved.json);
      if (parsed.ok) registration = parsed.value;
      else registrationError = parsed.error;
    } catch (error) {
      registrationError = error instanceof UriError || error instanceof Error ? error.message : "The registration file could not be loaded.";
    }
  }

  let reputation: ReputationSummary = parseReputation({
    count: 0n,
    summaryValue: 0n,
    summaryValueDecimals: 0,
    clients: [],
    entries: [],
  });
  let reputationError: string | null = null;
  try {
    reputation = await readReputation(reader, agentId);
  } catch {
    reputationError = "Reputation data could not be loaded from the public RPC.";
  }

  return { identity, registration, registrationError, registrationRaw, reputation, reputationError };
}

export const RECENT_AGENT_COUNT = 8;

export async function listRecentAgents(
  reader: ContractReader,
  limit = RECENT_AGENT_COUNT,
  hint?: bigint,
): Promise<{ maxId: bigint; agents: RecentAgent[] }> {
  const maxId = await findMaxAgentId(reader, hint);
  if (maxId === 0n) return { maxId, agents: [] };
  const agents: RecentAgent[] = [];
  for (let id = maxId; id >= 1n && agents.length < limit; id--) {
    try {
      const owner = await reader.readIdentity<string>("ownerOf", [id]);
      let agentURI = "";
      try {
        agentURI = await reader.readIdentity<string>("tokenURI", [id]);
      } catch {
        agentURI = "";
      }
      agents.push({ agentId: id, owner, agentURI });
    } catch {
      // gap or RPC issue; skip
    }
  }
  return { maxId, agents };
}

export function localSummary(input: {
  networkLabel: string;
  agentId: string;
  owner: string;
  name?: string;
  description?: string;
  feedbackCount?: number;
  summaryValue?: string;
}): string {
  const name = input.name?.trim();
  const who = name ? `${name} (agent #${input.agentId})` : `Agent #${input.agentId}`;
  const desc = input.description?.trim();
  const descBit = desc ? ` ${desc.replace(/\s+/g, " ").slice(0, 220)}` : "";
  const feedback =
    input.feedbackCount && input.feedbackCount > 0
      ? ` On-chain feedback count: ${input.feedbackCount}${input.summaryValue ? ` (summary ${input.summaryValue})` : ""}.`
      : " No on-chain feedback was found.";
  return `${who} is registered on ${input.networkLabel}. Owner: ${input.owner}.${descBit}${feedback} This is a read-only view of public registry data.`;
}
