import type { NetworkId } from "./chains.js";

export interface ExampleAgent {
  network: NetworkId;
  agentId: string;
  label: string;
}

/**
 * Agent IDs verified on-chain with ownerOf on the official Identity Registry.
 * Labels for data-URI and working https registrations were read from those files.
 */
export const EXAMPLE_AGENTS: ExampleAgent[] = [
  { network: "sepolia", agentId: "1", label: "Agent 1" },
  { network: "sepolia", agentId: "20", label: "Agent 20" },
  { network: "sepolia", agentId: "100", label: "Dave" },
  { network: "base-sepolia", agentId: "1", label: "Test Agent 004" },
  { network: "base-sepolia", agentId: "20", label: "Bardiel" },
  { network: "base-sepolia", agentId: "100", label: "AlphaSentinel AI" },
  { network: "base-sepolia", agentId: "10955", label: "Kodi Weather Co" },
];

export function examplesFor(network: NetworkId): ExampleAgent[] {
  return EXAMPLE_AGENTS.filter((example) => example.network === network);
}
