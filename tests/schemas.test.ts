import { describe, expect, it } from "vitest";
import { parseAgentId, parseRegistrationFile, servicesOf } from "../src/lib/schemas.js";

const sample = {
  type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
  name: "myAgentName",
  description: "A helpful agent",
  image: "https://example.com/agent.png",
  services: [{ name: "web", endpoint: "https://web.example.com/", version: "1" }],
  x402Support: false,
  active: true,
  registrations: [{ agentId: 22, agentRegistry: "eip155:11155111:0x8004A818BFB912233c491871b3d84c89A494BD9e" }],
  supportedTrust: ["reputation"],
};

describe("registration file schema", () => {
  it("accepts a full registration file and keeps extra fields", () => {
    const parsed = parseRegistrationFile({ ...sample, extra: "ok" });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.name).toBe("myAgentName");
    expect(servicesOf(parsed.value)).toHaveLength(1);
    expect((parsed.value as { extra?: string }).extra).toBe("ok");
  });

  it("accepts a sparse file and uses endpoints when services are missing", () => {
    const parsed = parseRegistrationFile({
      name: "Dave",
      endpoints: [{ name: "agentWallet", endpoint: "eip155:11155111:0xabc" }],
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(servicesOf(parsed.value)[0]?.name).toBe("agentWallet");
  });

  it("rejects a non-object payload", () => {
    expect(parseRegistrationFile("nope").ok).toBe(false);
    expect(parseRegistrationFile(null).ok).toBe(false);
  });
});

describe("parseAgentId", () => {
  it("accepts positive integers and rejects the rest", () => {
    expect(parseAgentId("100")).toEqual({ ok: true, value: 100n });
    expect(parseAgentId("0").ok).toBe(false);
    expect(parseAgentId("1.5").ok).toBe(false);
    expect(parseAgentId("abc").ok).toBe(false);
  });
});
