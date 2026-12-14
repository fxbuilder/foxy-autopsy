# Investigation API v1

`POST /api/investigations` accepts `Content-Type: application/json`, a `mint` that decodes to a 32-byte Solana public key, and an optional `profile` of `standard`, `quick` or `deep`. Mint-only and explicit `standard` requests use the existing default. Quick omits creator profit and deposit forensics. Quick and Deep independently verify SPL Token and Token-2022 mint controls. For these profiles, NDJSON `started.profile` and terminal `meta.profile` identify the run.

```json
{"mint":"<Solana mint address>"}
```

`Accept: application/json` returns one `Report` after the run. `Accept: application/x-ndjson` returns a stream of UTF-8 JSON records ending with a newline, each conforming to `InvestigationEvent`. Chunk boundaries can split lines. The CLI shares this contract, including `--events`.

| Event | Fields | Meaning |
| --- | --- | --- |
| `started` | `id`, `mint`, `state` | A run is `running`. |
| `tool_started` | `id`, `step`, `tool`, `gap`, `reason` | A decision was made and the tool is in flight. |
| `step` | `id`, `trace` | A tool finished. The trace includes its outcome, evidence IDs and hypothesis revisions. |
| `findings` | `id`, `phase: "provisional"`, `update: { findings, evidence }` | Replacement snapshot of material findings and their cited evidence. A liquidity finding cites every qualifying removal and the feed, with each evidence item appearing once per snapshot. An empty snapshot withdraws earlier findings. |
| `report` | `id`, `report` | Terminal `completed`, `partial` or `unavailable` result. |
| `error` | `error` | Terminal internal failure after the stream opened. |

Concurrent requests for the same mint, profile and server-selected venue hint share one process-local run. New stream subscribers receive its event prefix in order. Disconnecting detaches the subscriber and cancellation propagates when the final subscriber leaves. A stream is bounded by the investigation deadline and ends with an error or report when the connection stays open. The response is `no-store`. Report IDs are ephemeral.

`token_verification`, `token_capability` and `source_discrepancy` findings link to evidence with program, exact base-unit supply, decimals, commitment, RPC slots and retrieval times where available. An authority state of `none` comes from a validated mint account. Missing or unusable state stays `UNKNOWN`. CoinGecko authority flags carry no chain slot, so retrieval order cannot establish chain observation order. Each mismatch records the order that would be required for revocation to explain it in a continuous mint account. The legacy `contradiction` comparison value denotes an inactive provider flag against active RPC state. It does not establish that the inactive observation preceded the active one. [Solana authority semantics](https://solana.com/developers/docs/tokens/basics/set-authority) · [RPC account context](https://solana.com/developers/docs/rpc/http/getaccountinfo) · [Token-2022 mint closure](https://solana.com/developers/docs/tokens/extensions/close-mint)

Quick and Deep can start two tools in a wave, one per provider. The planner uses observed creator attribution, venue windows, realized PnL and transfer candidates to rank eligible work. `tool_started` may precede more than one pending `step`. Results are reduced in registry order within each wave. A step's `basisEvidenceIds` identifies the observations available to its decision. Terminal `meta.objectives` keeps unresolved scopes visible, with a reason and evidence links. A skipped tool cannot establish scoped absence. Retry attempts consume the same profile, tool and production quota as first attempts. Standard keeps its serial execution and existing report shape.

| HTTP status | Body |
| --- | --- |
| `200` | `Report` or NDJSON stream, including degraded reports. |
| `400` | `{ "error": { "code": "invalid_request" \| "invalid_mint", "message": "…" } }` |
| `403` | `client_unverified` if public ingress identity cannot be authenticated. |
| `429` | `busy` for concurrent-run or subscriber capacity. `rate_limited` after five local submissions in a rolling minute, with `Retry-After`. |
| `500` | Sanitized `internal_error` before a stream opens. |
| `503` | `public_unavailable` if the public admission profile is unavailable. |

The canonical types are in [src/shared/contract.ts](../src/shared/contract.ts). A report provides `contractVersion`, `state`, `mint`, `symbol`, `pool`, `creator`, `verdict`, `hypotheses`, `evidence`, `timeline`, `graph`, `trace`, `limitations`, `attribution` and `meta`. Addresses and signatures are strings. Monetary values are decimal strings. All times are UTC ISO timestamps. `null` means the corresponding nullable value could not be established. `meta.stopReason` distinguishes provider loss, budget, deadline, lack of progress and convergence. Request counts are attempted network calls, including retries and excluding cache hits.

The local service switches to cache-only once 80% of `FOXY_DAILY_CG_LIMIT` has been spent. A denied lookup carries `daily_budget` and the UTC `retryAt` time in source evidence. Render the report as incomplete. The daily cap and HTTP rate limit apply per process.

In public-single mode, SQLite reserves physical provider attempts against separate restart-safe limits. Quota denial within a run is `quota_exhausted` with a UTC `retryAt`. The report uses `request_budget` and keeps the available evidence. An in-flight storage failure yields `quota_unavailable` and `provider_unavailable`. Missing or unreadable quota storage at admission returns 503 `public_unavailable`. `GET /api/health` exposes only `status` as `ok` or `unavailable`. It checks local application infrastructure and production ingress configuration and quota storage. Provider authorization, available quota and connectivity require separate verification. The v1 request and event shapes are unchanged.

M2.1 preserves v1 event types and the `{ mint }` request. New evidence fields disclose page, signature and matched-ranked-wallet denominators. `Source.coalesced` can mark an in-flight shared lookup and `Source.error.retryAt` can show provider cooldown. `access_expired` is an additional source error code and produces the existing `unavailable` report state. Method version is `1.1.0`. Pool hints are server-only and are absent from the HTTP input schema.

M4 preserves the v1 request, event and report shapes. The attribution label is `Data provided by CoinGecko`.

M5.1 keeps v1 and adds optional `holders` and `transactions` fields, with report method version `1.2.0`. `holders.snapshot` describes the current provider distribution over total supply. `holders.top` is the optional returned slice and includes address overlaps against sampled evidence. `transactions` groups independently matched deposit instructions by finalized signature. Its `rawAmount` is an integer string in asset base units, paired with verified `decimals` when available. `null` remains unknown. The provider-grant cutoff blocks new work and any queued or replayed restricted events. JSON and NDJSON emit a sanitized `unavailable` result with `access_expired` at the cutoff.

M5.2 retains the v1 request and verdict values. Method `1.3.0` adds final report `findings` and hypothesis `availability`. `supported` can accompany any factual verdict. `unknown` means availability was not established. `unsupported` requires an explicit provider coverage denial for the query. `not_applicable` requires positive scope evidence, such as a launchpad snapshot that confirms no migration destination. The last two use `insufficient_evidence` at check level and are disclosed outside scoped-negative aggregation. Overall `partial` coverage still applies. A `findings` event has the same run ID as `started`. It replaces the prior provisional snapshot until `report`, cancellation, or a terminal error. The stream gate applies the same grant cutoff to findings as to other restricted evidence. Each finding includes its scope, provenance status, limitations and an evidence or inspection action.

## PumpSwap withdrawal proof

The **Deep** planner can schedule `withdrawal_verification` once, inside the existing time and attempt limits. It selects the earliest eligible removal from the ordered, deduplicated feed for the selected PumpSwap pool. A unique signature, sender, block, both mints and positive amounts are required. Conflicting IDs, malformed entries and filtered rows prevent selection.

| Field | Interpretation |
| --- | --- |
| `verification` | The feed event remains `provider_reported`. |
| `transactionConfirmation` | `finalized_success` establishes successful execution. It does not establish the DEX operation. |
| `dexOperationVerification` | `pumpswap_withdraw` requires a scoped, finalized match. Otherwise it stays `unverified`. |
| `evidenceIds` | The event and its timeline marker link the feed evidence and the operation check. A successful finding uses `cross_referenced`. |

The [verifier](../src/providers/pumpswap.ts) checks the direct withdrawal, signer, pool, exact LP burn and both executed transfers. Each vault fraction is its integer debit divided by its own pre-transaction balance. The provider amounts must reconcile by mint and decimal scale. These fractions cannot be added to estimate a share of total pool value.

Method `1.5.0` covers paired accounts. Method `1.6.0` handles a unique reversed correspondence or a supported account lifecycle. An absent balance never implies zero. Temporary wrapped SOL requires the matching setup, token initialization, transfer and authorized close. Net proceeds and native SOL receipt remain unknown.

The event decoder checks [Anchor’s CPI tag](https://github.com/solana-foundation/anchor/blob/v0.32.1/lang/src/event.rs) and the [PumpSwap withdrawal event](https://github.com/pump-fun/pump-public-docs/blob/e244b35ba70864c029411e81ed1bbd4dee4d2926/idl/pump_amm.json). It accepts the 264-byte form or the [SDK 2.2.0](https://www.npmjs.com/package/@pump-fun/pump-swap-sdk/v/2.2.0) 272-byte form with an explicit zero quote transfer fee. The latter is covered by synthetic tests only. Unrecognized calls, unsupported fees, ambiguous mapping and conflicting balances leave the operation unverified.

The `/activity` page plays authored synthetic frames. It has no operator controls, scheduling endpoint or live job history.

## Live agreement

`POST /api/legal/acceptance` accepts JSON `{"accepted":true,"version":"2026-12-09.1"}` following an affirmative clickwrap. A verified same-origin request receives the version and a signed HTTP-only, SameSite Strict cookie scoped to `/api`. In public mode it is Secure. A token expires after eight hours and is scoped to the current legal version, the operator disclosures, the origin and the verified connection identity. The ingress forwards only this cookie to the live API routes.

`POST /api/investigations` and `POST /api/lifecycle` now require an adopted legal version and valid agreement cookie before entering investigation or lifecycle handling. Missing, expired or invalid acceptance returns HTTP 403 `agreement_required`. Missing adoption with a verified origin returns HTTP 503 `legal_not_adopted`. Unverified or cross-origin requests cannot issue or redeem an agreement. Rate limits, quota checks, report references and the existing NDJSON and lifecycle JSON schemas remain in effect. The homepage, legal pages and synthetic demonstrations require no acceptance.

## Lifecycle and analyst workspace

Call `POST /api/lifecycle` with `{ "mint": "…", "reportId": "…" }` using the `id` from a delivered JSON or terminal NDJSON `Report`. Send it from the same admitted client. Optional controls are `timeframe` (`minute`, `hour`, `day`), `aggregate` (minute 1/5/15, hour 1/4/12, day 1), `limit` (1–500) and `currency` (`usd`, `quote`). Defaults are hourly, aggregate 1, 168 intervals and USD. The request shares investigation admission and quota. It can fetch one series for the report's verified indexed pool with at most two charged attempts including retry.

Render `restart_required` when the reference is missing, expired or unavailable to the caller. A report with no verified pool yields `unavailable`. Grant cutoff and cancellation withhold candles and marker data. Process-local lifecycle references last up to five minutes from report completion, bounded by the grant cutoff. Capacity is 128 client/report references. The projection contains pool identity, creation time and evidence-linked markers. Candle responses and full investigation reports are request-scoped and are never persisted.

`completed` or `partial` may include exact-decimal `candles`, a verified `pool`, pair and price denomination, and explicit missing interval coverage. A gap can mean no trades or missing provider coverage. Markers carry evidence IDs from the originating report and a candle placement. Display them as temporal associations. The feed supports claims only in its declared indexed scope. A selected PumpSwap marker can link the individual feed record and the independent operation check. Missing evidence and unsupported feeds leave the operation unknown.

Successful lifecycle responses carry optional `meta.reuse` with `remainingMs` and `scheduledExpiry` (`report_unavailable` or `grant_expired`). The integrated browser bounds in-memory reuse from the local dispatch time using that server lifetime. It clears series on expiry, report change or unmount. A generic liquidity HTTP 400 remains `http_error`. A response with a specific cause can identify a rejected parameter, bad cursor or untracked venue.
