export interface FeedbackEntry {
  client: string;
  index: bigint;
  value: bigint;
  valueDecimals: number;
  tag1: string;
  tag2: string;
  revoked: boolean;
}

export interface ReputationSummary {
  count: bigint;
  summaryValue: bigint;
  summaryValueDecimals: number;
  formattedSummary: string;
  clients: string[];
  entries: FeedbackEntry[];
}

export function formatFixedPoint(value: bigint, decimals: number): string {
  const places = Math.max(0, Math.min(18, Number(decimals) || 0));
  const sign = value < 0n ? "-" : "";
  const abs = value < 0n ? -value : value;
  if (places === 0) return `${sign}${abs.toString()}`;
  const scale = 10n ** BigInt(places);
  const whole = abs / scale;
  const frac = (abs % scale).toString().padStart(places, "0").replace(/0+$/, "");
  return frac ? `${sign}${whole.toString()}.${frac}` : `${sign}${whole.toString()}`;
}

export function parseReputation(input: {
  count: bigint;
  summaryValue: bigint;
  summaryValueDecimals: number;
  clients: readonly string[];
  entries: readonly {
    client: string;
    index: bigint;
    value: bigint;
    valueDecimals: number | bigint;
    tag1: string;
    tag2: string;
    revoked: boolean;
  }[];
  includeRevoked?: boolean;
}): ReputationSummary {
  const includeRevoked = input.includeRevoked ?? false;
  const entries: FeedbackEntry[] = input.entries
    .map((entry) => ({
      client: entry.client,
      index: entry.index,
      value: entry.value,
      valueDecimals: Number(entry.valueDecimals),
      tag1: entry.tag1,
      tag2: entry.tag2,
      revoked: entry.revoked,
    }))
    .filter((entry) => includeRevoked || !entry.revoked)
    .sort((a, b) => {
      if (a.index === b.index) return a.client.localeCompare(b.client);
      return a.index > b.index ? -1 : 1;
    });

  return {
    count: input.count,
    summaryValue: input.summaryValue,
    summaryValueDecimals: Number(input.summaryValueDecimals),
    formattedSummary: formatFixedPoint(input.summaryValue, Number(input.summaryValueDecimals)),
    clients: [...input.clients],
    entries,
  };
}

export const RECENT_FEEDBACK_LIMIT = 8;
export const CLIENT_CAP = 20;

export function capClients(clients: readonly string[], cap = CLIENT_CAP): string[] {
  if (clients.length <= cap) return [...clients];
  return [...clients].slice(-cap);
}
