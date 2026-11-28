import { describe, expect, it } from "vitest";
import { capClients, formatFixedPoint, parseReputation } from "../src/lib/reputation.js";

describe("formatFixedPoint", () => {
  it("formats integer and decimal signed values", () => {
    expect(formatFixedPoint(87n, 0)).toBe("87");
    expect(formatFixedPoint(9977n, 2)).toBe("99.77");
    expect(formatFixedPoint(-32n, 1)).toBe("-3.2");
    expect(formatFixedPoint(560n, 0)).toBe("560");
  });
});

describe("parseReputation", () => {
  it("drops revoked entries by default and sorts recent first", () => {
    const parsed = parseReputation({
      count: 3n,
      summaryValue: 9n,
      summaryValueDecimals: 0,
      clients: ["0xaaa", "0xbbb"],
      entries: [
        { client: "0xaaa", index: 1n, value: 1n, valueDecimals: 0, tag1: "starred", tag2: "", revoked: false },
        { client: "0xbbb", index: 4n, value: 2n, valueDecimals: 0, tag1: "uptime", tag2: "", revoked: false },
        { client: "0xaaa", index: 2n, value: 3n, valueDecimals: 0, tag1: "old", tag2: "", revoked: true },
      ],
    });
    expect(parsed.formattedSummary).toBe("9");
    expect(parsed.entries.map((entry) => entry.index)).toEqual([4n, 1n]);
    expect(parsed.entries.some((entry) => entry.revoked)).toBe(false);
  });

  it("keeps revoked entries when asked and caps the client list", () => {
    const parsed = parseReputation({
      count: 1n,
      summaryValue: 1n,
      summaryValueDecimals: 0,
      clients: ["0x1"],
      entries: [{ client: "0x1", index: 1n, value: 1n, valueDecimals: 0, tag1: "", tag2: "", revoked: true }],
      includeRevoked: true,
    });
    expect(parsed.entries).toHaveLength(1);
    expect(capClients(Array.from({ length: 25 }, (_, i) => `0x${i}`), 20)).toHaveLength(20);
  });
});
