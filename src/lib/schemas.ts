import { z } from "zod";
import { isNetworkId, type NetworkId } from "./chains.js";

const optionalText = z.string().optional();

export const serviceSchema = z
  .object({
    name: optionalText,
    endpoint: optionalText,
    version: optionalText,
    skills: z.array(z.unknown()).optional(),
    domains: z.array(z.unknown()).optional(),
  })
  .passthrough();

export const registrationEntrySchema = z
  .object({
    agentId: z.union([z.number(), z.string()]).optional(),
    agentRegistry: optionalText,
  })
  .passthrough();

export const registrationFileSchema = z
  .object({
    type: optionalText,
    name: optionalText,
    description: optionalText,
    image: optionalText,
    services: z.array(serviceSchema).optional(),
    endpoints: z.array(serviceSchema).optional(),
    x402Support: z.boolean().optional(),
    active: z.boolean().optional(),
    registrations: z.array(registrationEntrySchema).optional(),
    supportedTrust: z.array(z.string()).optional(),
  })
  .passthrough();

export type RegistrationFile = z.infer<typeof registrationFileSchema>;
export type AgentService = z.infer<typeof serviceSchema>;

export function parseRegistrationFile(value: unknown):
  | { ok: true; value: RegistrationFile }
  | { ok: false; error: string } {
  const parsed = registrationFileSchema.safeParse(value);
  if (!parsed.success) {
    return { ok: false, error: "The registration file is not valid JSON for an ERC-8004 agent." };
  }
  return { ok: true, value: parsed.data };
}

export function servicesOf(file: RegistrationFile): AgentService[] {
  return file.services ?? file.endpoints ?? [];
}

export const summarizeRequestSchema = z.object({
  network: z.string().refine(isNetworkId, "Unknown network."),
  agentId: z.string().regex(/^[0-9]+$/, "Agent ID must be a positive integer."),
  owner: z.string().min(1).max(128),
  agentURI: z.string().max(8_000).optional().default(""),
  name: z.string().max(200).optional().default(""),
  description: z.string().max(4_000).optional().default(""),
  services: z
    .array(
      z.object({
        name: z.string().max(120).optional().default(""),
        endpoint: z.string().max(500).optional().default(""),
      }),
    )
    .max(20)
    .optional()
    .default([]),
  feedbackCount: z.number().int().nonnegative().max(1_000_000_000).optional().default(0),
  summaryValue: z.string().max(80).optional().default(""),
});

export type SummarizeRequest = z.infer<typeof summarizeRequestSchema> & { network: NetworkId };

export const summarizeResponseSchema = z.object({
  summary: z.string().min(1).max(2_000),
});

export function parseSummarizeRequest(value: unknown):
  | { ok: true; value: SummarizeRequest }
  | { ok: false; error: string } {
  const parsed = summarizeRequestSchema.safeParse(value);
  if (!parsed.success) return { ok: false, error: "Invalid summary request." };
  return { ok: true, value: parsed.data as SummarizeRequest };
}

export function parseAgentId(raw: string): { ok: true; value: bigint } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!/^[0-9]+$/.test(trimmed)) {
    return { ok: false, error: "Enter a whole number for the agent ID." };
  }
  const value = BigInt(trimmed);
  if (value < 1n) return { ok: false, error: "Agent IDs start at 1." };
  return { ok: true, value };
}
