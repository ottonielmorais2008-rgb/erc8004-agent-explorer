import type { VercelRequest, VercelResponse } from "@vercel/node";
import { handleSummarizeHttp } from "../src/lib/api.js";

export const maxDuration = 20;

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  await handleSummarizeHttp(req, res);
}
