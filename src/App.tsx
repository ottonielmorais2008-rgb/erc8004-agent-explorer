import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { NETWORKS, NETWORK_LIST, shortAddress, type NetworkId } from "./lib/chains";
import { examplesFor } from "./lib/examples";
import type { AgentProfile, RecentAgent } from "./lib/registry";
import { servicesOf, type RegistrationFile } from "./lib/schemas";
import { formatFixedPoint } from "./lib/reputation";

const REPO_URL = "https://github.com/ottonielmorais2008-rgb/erc8004-agent-explorer";
const SPEC_URL = "https://github.com/erc-8004/erc-8004-contracts";
const CACHE_PREFIX = "erc8004-max-id:";

type Status = "idle" | "loading" | "ready" | "error";

function cachedHint(network: NetworkId): bigint | undefined {
  try {
    const raw = sessionStorage.getItem(`${CACHE_PREFIX}${network}`);
    if (raw && /^[0-9]+$/.test(raw)) return BigInt(raw);
  } catch {
    // ignore
  }
  return undefined;
}

function storeHint(network: NetworkId, maxId: bigint): void {
  try {
    sessionStorage.setItem(`${CACHE_PREFIX}${network}`, maxId.toString());
  } catch {
    // ignore
  }
}

async function loadRegistry() {
  return import("./lib/registry");
}

async function readerFor(network: NetworkId) {
  const { publicClientFor, viemReader } = await loadRegistry();
  const config = NETWORKS[network];
  return viemReader(config, publicClientFor(config));
}

function imageSrc(file: RegistrationFile | null): string | null {
  const image = file?.image?.trim();
  if (!image) return null;
  if (image.startsWith("https://")) return image;
  if (image.startsWith("ipfs://")) {
    const path = image.replace(/^ipfs:\/\/(?:ipfs\/)?/i, "");
    return `https://dweb.link/ipfs/${path}`;
  }
  return null;
}

export function App() {
  const [network, setNetwork] = useState<NetworkId>("base-sepolia");
  const [agentInput, setAgentInput] = useState("1");
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<AgentProfile | null>(null);
  const [recent, setRecent] = useState<RecentAgent[] | null>(null);
  const [recentError, setRecentError] = useState<string | null>(null);
  const [recentLoading, setRecentLoading] = useState(false);
  const [summary, setSummary] = useState<{ text: string; notice?: string } | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);

  const config = NETWORKS[network];
  const examples = useMemo(() => examplesFor(network), [network]);

  const loadRecent = useCallback(
    async (nextNetwork: NetworkId) => {
      setRecentLoading(true);
      setRecentError(null);
      try {
        const { listRecentAgents } = await loadRegistry();
        const result = await listRecentAgents(await readerFor(nextNetwork), 8, cachedHint(nextNetwork));
        setRecent(result.agents);
        if (result.maxId > 0n) storeHint(nextNetwork, result.maxId);
      } catch {
        setRecent(null);
        setRecentError("Recent agents could not be loaded from the public RPC.");
      } finally {
        setRecentLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void loadRecent(network);
  }, [network, loadRecent]);

  const lookup = useCallback(
    async (rawId: string, nextNetwork: NetworkId = network) => {
      const trimmed = rawId.trim();
      if (!/^[0-9]+$/.test(trimmed) || BigInt(trimmed) < 1n) {
        setStatus("error");
        setError("Enter a whole number for the agent ID, starting at 1.");
        setProfile(null);
        return;
      }
      setAgentInput(trimmed);
      setStatus("loading");
      setError(null);
      setSummary(null);
      try {
        const { loadAgentProfile } = await loadRegistry();
        const result = await loadAgentProfile(await readerFor(nextNetwork), nextNetwork, BigInt(trimmed));
        setProfile(result);
        setStatus("ready");
      } catch (err) {
        setProfile(null);
        setStatus("error");
        setError(err instanceof Error ? err.message : "The lookup failed.");
      }
    },
    [network],
  );

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void lookup(agentInput);
  }

  function switchNetwork(next: NetworkId) {
    setNetwork(next);
    setProfile(null);
    setSummary(null);
    setStatus("idle");
    setError(null);
    const first = examplesFor(next)[0];
    if (first) setAgentInput(first.agentId);
  }

  async function requestSummary() {
    if (!profile) return;
    setSummaryLoading(true);
    setSummary(null);
    try {
      const response = await fetch("/api/summarize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          network: profile.identity.network,
          agentId: profile.identity.agentId.toString(),
          owner: profile.identity.owner,
          agentURI: profile.identity.agentURI,
          name: profile.registration?.name ?? "",
          description: profile.registration?.description ?? "",
          services: servicesOf(profile.registration ?? {}).slice(0, 12).map((service) => ({
            name: service.name ?? "",
            endpoint: service.endpoint ?? "",
          })),
          feedbackCount: Number(profile.reputation.count),
          summaryValue: profile.reputation.formattedSummary,
        }),
      });
      const payload = (await response.json()) as { summary?: string; notice?: string; error?: string };
      if (!response.ok || !payload.summary) {
        throw new Error(payload.error ?? "The summary could not be created.");
      }
      setSummary({ text: payload.summary, notice: payload.notice });
    } catch (err) {
      setSummary({
        text:
          err instanceof Error
            ? err.message
            : "The summary could not be created.",
        notice: "The summary request failed.",
      });
    } finally {
      setSummaryLoading(false);
    }
  }

  const file = profile?.registration ?? null;
  const services = file ? servicesOf(file) : [];
  const portrait = imageSrc(file);

  return (
    <div className="page">
      <header className="hero">
        <div className="brand">
          <div className="logo" aria-hidden="true">
            80
          </div>
          <div>
            <h1>ERC-8004 Agent Explorer</h1>
            <p className="tagline">
              Look up a registered agent on Ethereum Sepolia or Base Sepolia. The app reads the official
              identity and reputation registries over a public RPC. It is read-only: no wallet, no signing,
              and no keys in the browser.
            </p>
          </div>
        </div>
        <div className="badges">
          <span className="badge">Read-only</span>
          <span className="badge">Public RPC</span>
          <a className="badge link" href={SPEC_URL} target="_blank" rel="noreferrer">
            Official contracts
          </a>
          <a className="badge link" href={REPO_URL} target="_blank" rel="noreferrer">
            Source
          </a>
        </div>
      </header>

      <p className="notice">
        Registries sit at <code>{config.identityRegistry}</code> (identity) and{" "}
        <code>{config.reputationRegistry}</code> (reputation) on both testnets, as published in the official
        ERC-8004 contracts repository.
      </p>

      <div className="grid">
        <section className="panel">
          <h2>Lookup</h2>
          <div className="network-switch" role="tablist" aria-label="Network">
            {NETWORK_LIST.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={item.id === network}
                className={item.id === network ? "on" : ""}
                onClick={() => switchNetwork(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>

          <form className="lookup" onSubmit={onSubmit}>
            <label htmlFor="agent-id">Agent ID</label>
            <div className="row">
              <input
                id="agent-id"
                inputMode="numeric"
                autoComplete="off"
                value={agentInput}
                onChange={(event) => setAgentInput(event.target.value)}
                placeholder="e.g. 1"
              />
              <button type="submit" className="primary" disabled={status === "loading"}>
                {status === "loading" ? "Looking up…" : "Look up"}
              </button>
            </div>
          </form>

          <h3>Quick start</h3>
          <p className="muted small">These IDs were checked on-chain and exist on the selected network.</p>
          <div className="chips">
            {examples.map((example) => (
              <button
                key={`${example.network}-${example.agentId}`}
                type="button"
                onClick={() => void lookup(example.agentId)}
              >
                #{example.agentId} · {example.label}
              </button>
            ))}
          </div>

          <h3>Recent agents</h3>
          {recentLoading && <p className="muted small">Loading the latest registered IDs…</p>}
          {recentError && (
            <p className="muted small">
              {recentError}{" "}
              <button type="button" className="text-btn" onClick={() => void loadRecent(network)}>
                Retry
              </button>
            </p>
          )}
          {recent && recent.length > 0 && (
            <ul className="recent">
              {recent.map((agent) => (
                <li key={agent.agentId.toString()}>
                  <button type="button" onClick={() => void lookup(agent.agentId.toString())}>
                    <strong>#{agent.agentId.toString()}</strong>
                    <span className="mono">{shortAddress(agent.owner)}</span>
                    <span className="muted small">{agent.agentURI ? trimUri(agent.agentURI) : "No URI"}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel">
          <h2>Agent</h2>
          {status === "idle" && (
            <p className="muted">Enter an agent ID or pick an example to read the registries.</p>
          )}
          {status === "loading" && <p className="muted">Reading the identity registry…</p>}
          {status === "error" && <p className="error">{error}</p>}
          {status === "ready" && profile && (
            <div className="result">
              <div className="identity">
                {portrait && (
                  <img className="portrait" src={portrait} alt="" width={72} height={72} />
                )}
                <div>
                  <h3>{file?.name?.trim() || `Agent #${profile.identity.agentId.toString()}`}</h3>
                  <p className="muted small">
                    {config.label} · ID {profile.identity.agentId.toString()}
                    {file?.active === false ? " · marked inactive" : ""}
                  </p>
                </div>
              </div>

              {file?.description && <p>{file.description}</p>}
              {profile.registrationError && <p className="warn">{profile.registrationError}</p>}

              <dl className="meta">
                <div>
                  <dt>Owner</dt>
                  <dd>
                    <a href={config.explorerAddress(profile.identity.owner)} target="_blank" rel="noreferrer">
                      {shortAddress(profile.identity.owner)}
                    </a>
                  </dd>
                </div>
                {profile.identity.agentWallet && (
                  <div>
                    <dt>Agent wallet</dt>
                    <dd>
                      <a
                        href={config.explorerAddress(profile.identity.agentWallet)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {shortAddress(profile.identity.agentWallet)}
                      </a>
                    </dd>
                  </div>
                )}
                <div>
                  <dt>Token</dt>
                  <dd>
                    <a
                      href={config.explorerToken(
                        config.identityRegistry,
                        profile.identity.agentId.toString(),
                      )}
                      target="_blank"
                      rel="noreferrer"
                    >
                      View on explorer
                    </a>
                  </dd>
                </div>
                <div className="wide">
                  <dt>agentURI</dt>
                  <dd className="mono break">{profile.identity.agentURI || "—"}</dd>
                </div>
              </dl>

              {services.length > 0 && (
                <>
                  <h3>Endpoints</h3>
                  <ul className="services">
                    {services.map((service, index) => (
                      <li key={`${service.name ?? "svc"}-${index}`}>
                        <strong>{service.name || "endpoint"}</strong>
                        {service.version && <span className="muted small"> v{service.version}</span>}
                        <div className="mono break small">{service.endpoint || "—"}</div>
                      </li>
                    ))}
                  </ul>
                </>
              )}

              {(file?.supportedTrust?.length ?? 0) > 0 && (
                <p className="muted small">Supported trust: {file!.supportedTrust!.join(", ")}</p>
              )}

              <h3>Reputation</h3>
              {profile.reputationError && <p className="warn">{profile.reputationError}</p>}
              {!profile.reputationError && profile.reputation.count === 0n && (
                <p className="muted">No on-chain feedback yet for this agent.</p>
              )}
              {profile.reputation.count > 0n && (
                <>
                  <p>
                    <strong>{profile.reputation.count.toString()}</strong> feedback entries
                    {profile.reputation.clients.length > 0 && (
                      <> from {profile.reputation.clients.length} client{profile.reputation.clients.length === 1 ? "" : "s"}</>
                    )}
                    . On-chain summary: <strong>{profile.reputation.formattedSummary}</strong>
                  </p>
                  {profile.reputation.entries.length > 0 && (
                    <table className="feedback">
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>Client</th>
                          <th>Value</th>
                          <th>Tags</th>
                        </tr>
                      </thead>
                      <tbody>
                        {profile.reputation.entries.map((entry) => (
                          <tr key={`${entry.client}-${entry.index.toString()}`}>
                            <td>{entry.index.toString()}</td>
                            <td className="mono">{shortAddress(entry.client)}</td>
                            <td>
                              {formatFixedPoint(entry.value, entry.valueDecimals)}
                              {entry.revoked ? " (revoked)" : ""}
                            </td>
                            <td>{[entry.tag1, entry.tag2].filter(Boolean).join(" · ") || "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </>
              )}

              <div className="summary-box">
                <button type="button" onClick={() => void requestSummary()} disabled={summaryLoading}>
                  {summaryLoading ? "Summarizing…" : "Summarize with Gemini"}
                </button>
                <p className="muted small">
                  Optional. Sends a compact copy of the data already on screen. If the model is unavailable,
                  a local summary is used instead.
                </p>
                {summary && (
                  <div className="summary">
                    <p>{summary.text}</p>
                    {summary.notice && <p className="muted small">{summary.notice}</p>}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      <footer className="footer">
        <p>
          Contract addresses and ABIs come from the{" "}
          <a href={SPEC_URL} target="_blank" rel="noreferrer">
            official ERC-8004 contracts repository
          </a>
          . Public RPCs can rate-limit; the app falls back to another endpoint when one fails.
        </p>
        <p>
          <a href={REPO_URL} target="_blank" rel="noreferrer">
            Source on GitHub
          </a>
        </p>
      </footer>
    </div>
  );
}

function trimUri(uri: string): string {
  if (uri.length <= 48) return uri;
  return `${uri.slice(0, 22)}…${uri.slice(-16)}`;
}
