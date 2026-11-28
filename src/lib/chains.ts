/**
 * Registry addresses from the official ERC-8004 contracts README:
 * https://github.com/erc-8004/erc-8004-contracts/blob/master/README.md
 *
 * Ethereum Sepolia and Base Sepolia share the same CREATE2 addresses.
 */
export const IDENTITY_REGISTRY = "0x8004A818BFB912233c491871b3d84c89A494BD9e" as const;
export const REPUTATION_REGISTRY = "0x8004B663056A597Dffe9eCcC1965A193B7388713" as const;

export type NetworkId = "sepolia" | "base-sepolia";

export interface NetworkConfig {
  id: NetworkId;
  label: string;
  chainId: number;
  identityRegistry: typeof IDENTITY_REGISTRY;
  reputationRegistry: typeof REPUTATION_REGISTRY;
  rpcUrls: string[];
  explorerToken: (address: string, tokenId: string) => string;
  explorerAddress: (address: string) => string;
}

export const NETWORKS: Record<NetworkId, NetworkConfig> = {
  sepolia: {
    id: "sepolia",
    label: "Ethereum Sepolia",
    chainId: 11_155_111,
    identityRegistry: IDENTITY_REGISTRY,
    reputationRegistry: REPUTATION_REGISTRY,
    rpcUrls: [
      "https://ethereum-sepolia-rpc.publicnode.com",
      "https://rpc.sepolia.org",
      "https://1rpc.io/sepolia",
      "https://sepolia.drpc.org",
    ],
    explorerToken: (address, tokenId) =>
      `https://sepolia.etherscan.io/token/${address}?a=${tokenId}`,
    explorerAddress: (address) => `https://sepolia.etherscan.io/address/${address}`,
  },
  "base-sepolia": {
    id: "base-sepolia",
    label: "Base Sepolia",
    chainId: 84_532,
    identityRegistry: IDENTITY_REGISTRY,
    reputationRegistry: REPUTATION_REGISTRY,
    rpcUrls: [
      "https://sepolia.base.org",
      "https://base-sepolia-rpc.publicnode.com",
      "https://base-sepolia.drpc.org",
    ],
    explorerToken: (address, tokenId) =>
      `https://sepolia.basescan.org/token/${address}?a=${tokenId}`,
    explorerAddress: (address) => `https://sepolia.basescan.org/address/${address}`,
  },
};

export const NETWORK_LIST: NetworkConfig[] = [NETWORKS.sepolia, NETWORKS["base-sepolia"]];

export function isNetworkId(value: unknown): value is NetworkId {
  return value === "sepolia" || value === "base-sepolia";
}

export function shortAddress(address: string): string {
  if (address.length < 12) return address;
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}
