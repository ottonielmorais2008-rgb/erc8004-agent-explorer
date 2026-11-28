# ERC-8004 Agent Explorer

**Live demo:** https://erc8004-agent-explorer.vercel.app

A read-only explorer for [ERC-8004](https://github.com/erc-8004/erc-8004-contracts) agents on Ethereum Sepolia and Base Sepolia. Enter an agent ID to read the official Identity Registry over a public RPC, render the registration file, and show reputation feedback from the Reputation Registry. There is no wallet connection and no signing.

## How it works

1. **Lookup** — choose Ethereum Sepolia or Base Sepolia and enter an `agentId`. The app calls `ownerOf`, `tokenURI` and `getAgentWallet` on the Identity Registry. Contract addresses and ABIs come from the [official ERC-8004 contracts repository](https://github.com/erc-8004/erc-8004-contracts). Both testnets share the same CREATE2 addresses.
2. **Registration file** — `agentURI` is resolved from `ipfs://`, `https://` or `data:` URIs. JSON is validated with Zod. Local and private URLs are blocked, fetches time out, and oversize files are rejected. Some on-chain URIs label a payload as base64 but store raw JSON; those are still parsed.
3. **Reputation** — `getClients`, `getSummary` and `readAllFeedback` load a count, the on-chain summary value and recent feedback (value, decimals and tags). If the bulk read fails, the app falls back to the latest entry per client.
4. **Examples and recent IDs** — quick-start buttons use agent IDs that were checked on-chain. "Recent agents" finds the highest registered ID and lists the latest few.
5. **Optional summary** — `POST /api/summarize` can ask Gemini (`gemini-3.5-flash-lite`) to write a short summary of the data already on screen. The API key lives only in a Vercel environment variable and is never sent to the browser. Requests are rate-limited and validated with Zod. If the key is missing or the model fails, a local fallback summary is used instead.

Public RPCs can rate-limit. The app uses viem's fallback transport so a second public endpoint is tried when the first one fails.

## Tech

- React 19, TypeScript, Vite, viem
- Zod schemas for the registration file and the summary API
- Vercel serverless function for the optional Gemini path
- Vitest unit tests for schemas, URI resolution, reputation parsing, mocked registry reads and the API handler
- GitHub Actions: lint, typecheck, test and build on every push and pull request

```
src/lib/chains.ts       Networks, official registry addresses, public RPCs
src/lib/abi.ts          View-function ABIs from the official contracts repo
src/lib/schemas.ts      Zod contracts for registration files and /api/summarize
src/lib/uri.ts          ipfs / https / data URI resolution and safety checks
src/lib/registry.ts     Identity and reputation reads over viem
src/lib/reputation.ts   Feedback value formatting and parsing
src/lib/api.ts          /api/summarize handler, rate limit and fallback
```

## Limits

- This is a read-only explorer of public testnet data, not a reputation scoring product.
- Public RPCs and IPFS gateways can be slow or fail; identity data still shows if the registration file cannot be fetched.
- `getSummary` is called with the agent’s known clients. The summary value is whatever the registry returns, not a custom score.
- Only a recent slice of feedback is shown. Off-chain feedback files are not fetched.
- Gemini summaries use only the compact payload from the page and must not be treated as an audit.

## Running it yourself

Requires Node.js 20.9+.

```bash
npm install
npm test
npm run dev
```

The Vite dev server also serves `/api/summarize`. To try the live model locally, copy `.env.example` to `.env` and set `GEMINI_API_KEY`. Lookups and the local summary work without it.

## License

[MIT](LICENSE)
