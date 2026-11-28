import { describe, expect, it } from "vitest";
import { findMaxAgentId, listRecentAgents, loadAgentProfile } from "../src/lib/registry.js";
import { memoryReader } from "./helpers.js";

const OWNER = "0x21fded74c901129977b8e28c2588595163e1e235";
const FILE = {
  type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
  name: "Test Agent 004",
  description: "A demo agent",
  services: [{ name: "web", endpoint: "https://example.com" }],
};

describe("mocked registry reads", () => {
  it("loads identity, a data-URI registration file, and reputation", async () => {
    const reader = memoryReader({
      owners: { "1": OWNER },
      uris: { "1": `data:application/json,${JSON.stringify(FILE)}` },
      wallets: { "1": "0x1111111111111111111111111111111111111111" },
      clients: { "1": ["0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"] },
      summaries: { "1": [2n, 4n, 0] },
      feedback: {
        "1": {
          clients: ["0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"],
          indexes: [2n],
          values: [4n],
          decimals: [0],
          tag1s: ["starred"],
          tag2s: [""],
          revoked: [false],
        },
      },
    });
    const profile = await loadAgentProfile(reader, "base-sepolia", 1n);
    expect(profile.identity.owner).toBe(OWNER);
    expect(profile.identity.agentWallet).toMatch(/^0x1111/);
    expect(profile.registration?.name).toBe("Test Agent 004");
    expect(profile.reputation.count).toBe(2n);
    expect(profile.reputation.entries[0]?.tag1).toBe("starred");
    expect(profile.registrationError).toBeNull();
  });

  it("explains a missing agent and an empty URI", async () => {
    const reader = memoryReader({ owners: { "5": OWNER }, uris: { "5": "" } });
    await expect(loadAgentProfile(reader, "sepolia", 99n)).rejects.toThrow(/no agent/i);
    const profile = await loadAgentProfile(reader, "sepolia", 5n);
    expect(profile.registration).toBeNull();
    expect(profile.registrationError).toMatch(/no registration URI/i);
  });

  it("finds the highest agent id and lists recent agents", async () => {
    const owners: Record<string, string> = {};
    const uris: Record<string, string> = {};
    for (let i = 1; i <= 12; i += 1) {
      owners[String(i)] = OWNER;
      uris[String(i)] = i === 12 ? "https://example.com/12.json" : "";
    }
    const reader = memoryReader({ owners, uris });
    expect(await findMaxAgentId(reader)).toBe(12n);
    expect(await findMaxAgentId(reader, 12n)).toBe(12n);
    const listed = await listRecentAgents(reader, 3);
    expect(listed.maxId).toBe(12n);
    expect(listed.agents.map((agent) => agent.agentId)).toEqual([12n, 11n, 10n]);
    expect(listed.agents[0]?.agentURI).toContain("12.json");
  });
});
