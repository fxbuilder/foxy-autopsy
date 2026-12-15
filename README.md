# FOXY AUTOPSY

**An autonomous, evidence-driven forensic research agent for Solana.**

A price chart can tell you when a token moved. FOXY investigates what the available evidence can establish about the move. Give it one Solana mint and it selects investigative tools, checks independent sources, and produces a report that links its findings to evidence.

[Live application](https://foxyautopsy.duckdns.org) · [Judge Portal](https://foxyautopsy.duckdns.org/judges) · [Methodology](https://foxyautopsy.duckdns.org/methodology) · [Long Tail Hackathon — AI Agents track](https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data/)

## Follow a withdrawal from feed to proof

Deep can check one eligible PumpSwap removal against a finalized Solana transaction. The report shows what left each vault in raw units, the corresponding share of that vault and the evidence behind each number. A verified operation can sit inside a partial report. Creator responsibility, intent and the recipient’s net SOL proceeds can all remain unknown.

### Try the V2.1 examples locally

After [local setup](#run-locally-with-no-provider-credentials), both examples work without credentials.

1. Open the [synthetic PumpSwap stream](http://127.0.0.1:3000/?demo=synth-pumpswap&mode=stream). In **Liquidity**, compare the indexed event with the finalized LP burn and both vault transfers. Follow the citations, then inspect the **Decision Trace** and the corresponding lifecycle marker.
2. Open [Agent Activity](http://127.0.0.1:3000/activity). Step through nine invented hourly slots to see how a gap, a cooldown or a qualifying event changes the next decision. Live watch is disabled. The replay contains no operational history and makes no provider requests.

### Supplemental V2.1 walkthrough video

**[Watch: FOXY AUTOPSY V2.1 — From Suspicion to On-chain Proof (73s, 1080p 60 FPS)](https://www.youtube.com/watch?v=CQ_PvlLxFVc)**

This short supplemental walkthrough highlights the V2.1.0 PumpSwap verification upgrade alongside the original hackathon submission demo:

- **From feed to proof (`00:11`):** Opening the bundled synthetic PumpSwap demonstration and cross-referencing CoinGecko’s indexed removal against finalized Solana transaction evidence.
- **Withdrawal verification (`00:22`):** The synthetic LP burn is **250,000 raw units**, equivalent to **0.25 LP token** at six decimals. Follow both vault-to-recipient transfers and inspect the exact raw debits. The base vault and the Wrapped SOL vault each sent **25% of their own pre-transaction balance**.
- **Evidence Inspector & boundaries (`00:33`):** Drilling into raw integer balances and finalized RPC provenance while keeping creator responsibility, wallet ownership, and intent explicitly unknown.
- **Adaptive Decision Trace (`00:45`):** Reviewing how Step 7’s indexed removal gates Step 8’s withdrawal verification while preserving three unresolved objectives.
- **Synthetic Agent Activity (`00:56`):** Stepping through the nine-slot offline replay (including Slot 08’s simulated threshold trigger and cooldown) with live watch explicitly disabled.

*Recorded exclusively from bundled offline synthetic fixtures (`synth-pumpswap` and `/activity`) with zero live provider requests. Data provided by [CoinGecko](https://www.coingecko.com/en/api). Independent finalized Solana RPC verification.*

## Judge walkthrough

1. Open the [Judge Portal](https://foxyautopsy.duckdns.org/judges) and select **Open V2 Deep Report Instantly**. Its invented case works without provider access or agreement acceptance.
2. Read the executive summary. Select a liquidity removal or inbound transfer and open its evidence. Inspect the capital flow and wallet graph to trace the relationship back to its source.
3. Open the lifecycle chart to align indexed candles with evidence-linked events. Open the decision trace to see why the agent ran each check and what remains unresolved.

The hosted live workspace accepts a mint and offers Quick, Standard and Deep profiles. Live availability depends on provider entitlement, the grant cutoff and service capacity.

![Synthetic V2 Deep report showing the executive summary, evidence references and verification labels](docs/media/synthetic-deep-report.png)

*Synthetic illustration captured locally using invented evidence. No live provider data was used.*

![Synthetic capital reconstruction showing verified native SOL inflow with outflow and net marked unknown](docs/media/06-CAPITAL-FLOW.png)

*Synthetic capital flow. The workspace links inbound transfers to transaction evidence and leaves outflow and net movement unknown.*

![STRESS61 synthetic wallet network showing verified deposit relationships and graph filters](docs/media/08-WALLET-NETWORK.png)

*Synthetic Wallet Network. Filters and evidence links help inspect relationships within the sample.*

![Synthetic lifecycle chart showing pool candles, evidence-linked incident markers and missing intervals](docs/media/13-LIFECYCLE-CHART.png)

*Synthetic lifecycle chart. Incident markers are aligned with sampled pool candles, and missing intervals remain visible.*

## What the agent does

| Capability | Evidence and output |
| --- | --- |
| Autonomous research | A deterministic planner chooses from a bounded tool registry based on observed facts, missing evidence, profile and budget. Quick and Deep can run a bounded wave across both providers. Standard runs serially. The decision trace shows what ran, why, and which observations changed a finding. |
| Token controls | Quick and Deep read finalized SPL Token and Token-2022 mint state. The report distinguishes active authorities, a verified lack of authority, and unknown or conflicting state. |
| Indexed liquidity changes | CoinGecko Onchain data establishes indexed pool identity and supplies supported liquidity events. Qualifying removal events retain individual evidence references and coverage bounds. |
| PumpSwap withdrawal proof | Deep selects the earliest unambiguous eligible removal. It checks the direct instruction, LP burn, both vault debits, recipient accounts and lifecycle. Unsupported layouts stay unknown. |
| Capital reconstruction | Finalized Solana RPC transactions independently verify candidate deposits at instruction level. FOXY groups proof by signature, keeps native SOL, wrapped SOL and other mints separate, and reports provider PnL separately from cash flow. |
| Wallet relationships | The graph connects relationships supported by the sample to source evidence and transaction proof. A relationship does not establish a common real-world owner. |
| Lifecycle analysis | On-demand OHLCV for the selected pool is aligned with incident markers. Missing intervals and limited coverage remain visible. Timing alone cannot establish cause. |

Tool selection and conclusions are deterministic and evidence-gated. FOXY can run an autonomous investigation without asking an LLM to invent conclusions or using an external inference service.

## Architecture

```mermaid
flowchart LR
    Browser["Browser workspace"] --> Edge["Trusted HTTPS ingress"]
    Edge --> API["Loopback Next.js origin<br/>Agreement and admission"]
    API --> Agent["Adaptive TypeScript engine"]
    Agent --> CG["CoinGecko Onchain API<br/>Indexed market observations"]
    Agent --> RPC["Solana RPC<br/>Finalized chain verification"]
    Agent --> Quota["SQLite<br/>Durable provider attempt counts"]
    Agent --> Report["Evidence and findings<br/>JSON or NDJSON"]
    Report --> Browser
    Demo["Bundled synthetic fixtures"] --> Browser
```

```mermaid
flowchart TD
    Mint["Validate mint and select profile"] --> Identity["Identify token and candidate pools"]
    Identity --> Gap["Rank eligible checks for evidence gaps"]
    Gap --> Read["Query bounded sources and validate responses"]
    Read --> Review["Reduce evidence and revise findings"]
    Review --> More{"Eligible work remains?"}
    More -->|Yes| Gap
    More -->|Converged or limited| Done["Return report, trace and coverage boundaries"]
    Done --> Chart["Optional lifecycle chart for report pool"]
```

**Stack** — Next.js App Router, React, TypeScript, Node.js 24, Zod, decimal.js, and Node's bundled SQLite. [HTTP and streaming contract](docs/API-CONTRACT.md)

A negative conclusion requires adequate identity, capability, time-window, pagination and completeness evidence for its scope. Missing or unsupported observations can leave a question unresolved. A wallet sample or indexed pool history cannot establish ownership, intent, or causation.

## How CoinGecko API Is Used

FOXY uses CoinGecko Onchain Pro REST on the server to identify the mint, discover indexed pools, and scope follow-up checks. Pool trades and liquidity events supply market context and individually cited removals. Wallet transfers suggest deposits for independent verification, while reported PnL helps prioritize checks and stays separate from cash flow. CoinGecko also supplies ranked trader and holder samples and on-demand OHLCV for the selected pool. [Operation registry](src/providers/coingecko-operations.ts) · [Data provided by CoinGecko](https://www.coingecko.com/en/api) · [On-chain data powered by CoinGecko API](https://www.coingecko.com/en/api)

For a PumpSwap check, FOXY keeps the feed’s pool, mint identities, timestamp, sender, signature and amounts linked to the original indexed evidence. The independently verified result gets its own citation. Other removals retain their own evidence and verification status.

## How Solana Is Used

FOXY uses read-only Solana RPC at finalized commitment. `getTransaction` checks transaction identity, execution status, and parsed instructions before a candidate is counted as a verified deposit. Capital totals preserve exact base units and separate native SOL, wrapped SOL, and other SPL mints. Quick and Deep use `getAccountInfo` to verify SPL Token and Token-2022 mint controls, with `getTokenSupply` checks where applicable. [RPC adapter](src/providers/solana-rpc.ts) · [Solana transaction reference](https://solana.com/docs/rpc/http/gettransaction) · [Solana account reference](https://solana.com/docs/rpc/http/getaccountinfo)

The [PumpSwap decoder](src/providers/pumpswap.ts) checks the program, inner instructions, event and integer balances. It matches each transfer by mint even when the provider lists the assets in reverse order. A temporary wrapped SOL account can open and close between balance snapshots. FOXY requires evidence of its creation, initialization, transfer and closure before accepting that path. Wallet balance changes can include fees and rent, so they cannot establish withdrawal proceeds.

See the [withdrawal evidence contract](docs/API-CONTRACT.md#pumpswap-withdrawal-proof) for exact limits. Run `node --test tests/pumpswap.test.ts tests/recipient.test.ts` to reproduce the proof and rejection cases offline.

## Run locally with no provider credentials

Install Node.js 24 and npm. In a fresh shell, from the repository root:

```sh
npm ci --ignore-scripts
cp .env.example .env
npm run dev -- --port 3000
```

Windows PowerShell:

```powershell
npm.cmd ci --ignore-scripts
Copy-Item .env.example .env
npm.cmd run dev -- --port 3000
```

Open the [local Judge Portal](http://127.0.0.1:3000/judges). The dev launcher binds to loopback. The example environment has empty credentials, blank legal adoption settings and a past cutoff. Leave these values in place for a synthetic run. The terminal example also needs no credentials.

For separately authorized live work, use your own credentials and entitlement in an ignored local environment. Live browser investigations also require adoption of the matching legal version and factual operator disclosures. A public deployment requires trusted HTTPS ingress, a private origin, and persistent quota storage. The [deployment templates](deploy/) contain generic placeholders.

| Command | Purpose |
| --- | --- |
| `npm run investigate:example` | Run a deterministic terminal example using fixtures. |
| `npm run check` | Run ESLint, strict TypeScript, and automated tests. |
| `npm run build -- --webpack` | Build the application. |
| `npm run test:production` | Exercise the built app with mocked providers. The TLS fixture uses OpenSSL. |
| `npm run security` | Check source, fixtures, and any built client bundles. |
| `npm run security -- --history` | Include Git history in the security scan. |

The optional mocked production suite also needs a local test certificate. Run the production build first, then use these environment variables in a POSIX shell. PowerShell users can set the same variables with `$env:NAME`.

```sh
fixture_dir=$(mktemp -d)
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=127.0.0.1' \
  -addext 'subjectAltName=IP:127.0.0.1' \
  -keyout "$fixture_dir/key.pem" -out "$fixture_dir/cert.pem"
FOXY_TEST_TLS_CERT="$fixture_dir/cert.pem" FOXY_TEST_TLS_KEY="$fixture_dir/key.pem" npm run test:production
```

## Security, privacy and responsible use

Provider adapters run server-side with fixed HTTPS origins and validated inputs. Public live routes enforce versioned agreement acceptance, verified ingress identity, admission limits and persistent provider quotas. Provider data stays transient. Report references expire, and the grant cutoff closes live retrieval. Watchlists stay in browser storage. [Terms of Use](https://foxyautopsy.duckdns.org/terms) · [Privacy Policy](https://foxyautopsy.duckdns.org/privacy)

FOXY is a read-only research tool. It submits no blockchain transactions and offers no financial advice. Cryptocurrency markets are volatile. Independently verify material findings before relying on them.

## Hackathon, attribution and license

Built for the [CoinGecko × Superteam Long Tail Solana Hackathon, AI Agents track](https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data/) using CoinGecko REST.

### Build period

The first recorded FOXY AUTOPSY implementation is dated December 2, 2026, within the hackathon build period. Work from December 1 onward delivered the investigation engine and analyst workspace, including adaptive provider lanes, finalized Token-2022 checks, per-asset capital reconstruction, and the evidence-linked lifecycle chart. The original public V2 release packages that submission. [Official track requirements](https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data/) · [Original V2 release](https://github.com/fxbuilder/foxy-autopsy/releases/tag/v2.0.0)

[Data provided by CoinGecko](https://www.coingecko.com/en/api) · [On-chain data powered by CoinGecko API](https://www.coingecko.com/en/api)

Original project source and documentation are covered by the [MIT License](LICENSE). See [third-party notices](docs/THIRD-PARTY-NOTICES.md) for font, dependency and branding terms. CoinGecko data and API access remain subject to the [CoinGecko API Terms](https://www.coingecko.com/en/api_terms). The source license grants no right to redistribute provider data.
