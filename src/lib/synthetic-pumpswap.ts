// Synthetic normalized replay from tests/fixtures/pumpswap.ts. No live observations.
import type { Report } from '../shared/contract.ts';

export const pumpSwapReport: Report = {
  "id": "synth-pumpswap",
  "contractVersion": "1",
  "mint": "1111111111111111111111111111111R",
  "symbol": "POOLTEST",
  "state": "completed",
  "holders": {
    "snapshot": {
      "count": null,
      "updatedAt": null,
      "distribution": {
        "top_10": null,
        "11_20": null,
        "21_40": null,
        "rest": null
      },
      "reportedTotal": null,
      "evidenceIds": [
        "synth-pumpswap:2"
      ]
    },
    "top": null,
    "topStatus": "skipped",
    "topEvidenceIds": []
  },
  "transactions": [],
  "liquidity": {
    "network": "solana",
    "dex": "pumpswap",
    "pool": "1111111111111111111111111111111P",
    "window": {
      "from": "2026-05-12T00:00:00.000Z",
      "to": "2026-05-13T00:00:00.000Z"
    },
    "historyFrom": "2026-05-01T00:00:00.000Z",
    "coverage": {
      "status": "complete",
      "issues": [],
      "pagesRead": 1,
      "attemptedPages": 1,
      "terminalCursor": true,
      "returnedRows": 1,
      "excludedRows": 0
    },
    "observedRemovalVolumeUsd": null,
    "evidenceIds": [
      "synth-pumpswap:tool-9:2"
    ],
    "events": [
      {
        "id": "synthetic-withdrawal",
        "kind": "remove",
        "pool": "1111111111111111111111111111111P",
        "at": "2026-05-12T00:02:00.000Z",
        "signature": "111111111111111111111111111111111111111111111111111111111111111L",
        "blockNumber": 123,
        "reportedSender": "1111111111111111111111111111111Q",
        "baseMint": "1111111111111111111111111111111R",
        "quoteMint": "So11111111111111111111111111111111111111112",
        "baseAmount": "9007199254.740993",
        "quoteAmount": "1.25",
        "basePriceUsd": null,
        "quotePriceUsd": null,
        "volumeUsd": null,
        "page": 1,
        "verification": "provider_reported",
        "transactionConfirmation": "finalized_success",
        "dexOperationVerification": "pumpswap_withdraw",
        "evidenceIds": [
          "synth-pumpswap:tool-9:1",
          "synth-pumpswap:tool-11:1"
        ]
      }
    ]
  },
  "capital": {
    "creator": "1111111111111111111111111111111C",
    "window": {
      "from": "2026-05-12T00:00:00.000Z",
      "to": "2026-05-13T00:00:00.000Z"
    },
    "inboundCoverage": "complete_indexed_candidates",
    "outboundCoverage": "unknown",
    "conflictsExcluded": 0,
    "assets": [],
    "transfers": [],
    "transactions": [],
    "counts": {
      "verifiedSenders": 0,
      "transactions": 0,
      "transferInstructions": 0,
      "multiSignerTransactions": 0
    },
    "overlap": {
      "rankedTraders": {
        "verifiedSenderCount": 0,
        "returnedWalletCount": null,
        "matched": null,
        "evidenceIds": []
      },
      "currentHolders": {
        "verifiedSenderCount": 0,
        "returnedWalletCount": null,
        "matched": null,
        "evidenceIds": []
      }
    },
    "evidenceIds": [
      "synth-pumpswap:tool-6:1"
    ]
  },
  "pool": {
    "address": "1111111111111111111111111111111P",
    "dex": "pumpswap",
    "liveness": "unknown",
    "evidenceIds": [
      "synth-pumpswap:tool-3:1"
    ]
  },
  "creator": {
    "address": "1111111111111111111111111111111C",
    "evidenceIds": [
      "synth-pumpswap:tool-1:1",
      "synth-pumpswap:tool-4:1"
    ]
  },
  "verdict": {
    "result": "pattern_observed",
    "pattern": "H2_liquidity_withdrawal",
    "summary": "A finalized PumpSwap withdrawal matches the selected CoinGecko event, including its LP burn and both vault transfers. Creator responsibility remains unverified.",
    "evidenceIds": [
      "synth-pumpswap:tool-9:2",
      "synth-pumpswap:tool-9:1",
      "synth-pumpswap:tool-11:1"
    ]
  },
  "hypotheses": [
    {
      "pattern": "H1_freeze_authority",
      "result": "not_observed",
      "reason": "Finalized Solana state at slot 125 shows no freeze authority. Historical account freezes remain outside scope.",
      "evidenceIds": [
        "synth-pumpswap:tool-2:1",
        "synth-pumpswap:tool-2:2"
      ],
      "availability": "supported"
    },
    {
      "pattern": "H2_liquidity_withdrawal",
      "result": "pattern_observed",
      "availability": "supported",
      "evidenceIds": [
        "synth-pumpswap:tool-9:2",
        "synth-pumpswap:tool-9:1",
        "synth-pumpswap:tool-11:1"
      ],
      "reason": "A finalized PumpSwap withdrawal matches the selected CoinGecko event, including its LP burn and both vault transfers. Creator responsibility remains unverified."
    },
    {
      "pattern": "H3_coordinated_deposits",
      "result": "not_observed",
      "reason": "Verified transfers in the declared scope did not meet the sender and creator signer conditions.",
      "evidenceIds": [
        "synth-pumpswap:tool-1:1",
        "synth-pumpswap:tool-6:1",
        "synth-pumpswap:1"
      ],
      "availability": "supported"
    }
  ],
  "findings": [
    {
      "id": "mint-account",
      "kind": "token_verification",
      "title": "Token-2022 mint verified",
      "verification": "rpc_verified",
      "explanation": "Finalized slot 125 shows 36028797018963972 base units with 6 decimals. Mint authority: none. Freeze authority: none.",
      "scope": "Finalized mint account at the observed slot",
      "limitations": [
        "Minted supply does not establish circulating supply."
      ],
      "evidenceIds": [
        "synth-pumpswap:tool-2:1"
      ],
      "action": {
        "kind": "evidence",
        "id": "synth-pumpswap:tool-2:1"
      },
      "window": null,
      "sources": [
        "solana_rpc"
      ]
    },
    {
      "id": "liquidity-removal",
      "kind": "liquidity_removal",
      "title": "Selected PumpSwap withdrawal verified",
      "verification": "cross_referenced",
      "explanation": "A finalized PumpSwap withdrawal matches the selected CoinGecko event, including its LP burn and both vault transfers. Creator responsibility remains unverified.",
      "scope": "Selected pool’s indexed liquidity feed",
      "limitations": [
        "CoinGecko indexed this event. This does not establish creator responsibility, intent, price causation or independently verified DEX semantics.",
        "Fractions refer to each vault immediately before this transaction. They do not measure a share of pool value or LP supply.",
        "A signer is a transaction participant. Ownership, motive and price causation remain unknown."
      ],
      "evidenceIds": [
        "synth-pumpswap:tool-9:1",
        "synth-pumpswap:tool-9:2",
        "synth-pumpswap:tool-11:1"
      ],
      "action": {
        "kind": "evidence",
        "id": "synth-pumpswap:tool-11:1"
      },
      "window": {
        "from": "2026-05-12T00:00:00.000Z",
        "to": "2026-05-13T00:00:00.000Z"
      },
      "sources": [
        "coingecko",
        "solana_rpc"
      ]
    }
  ],
  "evidence": [
    {
      "entity": {
        "mint": "1111111111111111111111111111111R"
      },
      "observationWindow": null,
      "scope": "Provider token identity and current metadata for the submitted mint",
      "scopeComplete": true,
      "coverage": "Sufficient",
      "factStatus": "FOUND",
      "method": "Validate returned mint; extract provider creator and authority flags",
      "fields": {
        "creatorAddress": "1111111111111111111111111111111C",
        "freezeAuthority": "no",
        "mintAuthority": "no",
        "creatorHoldingPercentage": null,
        "holderCount": null,
        "top10SupplyPercentage": null,
        "holderSnapshotUpdatedAt": null,
        "migrationCompleted": null,
        "migrationDestinationPool": null
      },
      "limitations": [
        "Creator identity is a provider attribution. Authority and holdings describe the retrieval snapshot."
      ],
      "sources": [
        {
          "provider": "coingecko",
          "endpoint": "/onchain/networks/solana/tokens/1111111111111111111111111111111R/info",
          "params": {},
          "retrievedAt": "2026-05-15T00:00:00.000Z",
          "cached": false,
          "digest": "fb059c94dd323faf969c05ffd8e491a8d21683571947b96b0cdf9031080f63d8"
        }
      ],
      "id": "synth-pumpswap:tool-1:1"
    },
    {
      "entity": {
        "mint": "1111111111111111111111111111111R"
      },
      "observationWindow": null,
      "scope": "Finalized Solana mint account state",
      "scopeComplete": true,
      "coverage": "Sufficient",
      "factStatus": "FOUND",
      "method": "getAccountInfo at finalized commitment; verify program owner, account layout, initialization, optional-authority encodings and extension bounds",
      "fields": {
        "verificationOutcome": "verified_mint",
        "rpcSlot": 125,
        "commitment": "finalized",
        "ownerProgram": "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
        "tokenProgram": "token_2022",
        "accountLayout": "base_82",
        "mintInitialized": true,
        "supplyRaw": "36028797018963972",
        "decimals": 6,
        "mintAuthorityState": "none",
        "mintAuthority": null,
        "freezeAuthorityState": "none",
        "freezeAuthority": null,
        "extensionStatus": "none",
        "extensionTypes": [],
        "extensionsInterpreted": [],
        "extensionsNotInterpreted": [],
        "extensionsUnknown": [],
        "activeCapabilities": []
      },
      "limitations": [
        "Finalized account state at the reported slot. Authority and capability values describe configuration then, not historical use or intent.",
        "Supply is minted supply in base units. It does not establish circulating supply."
      ],
      "sources": [
        {
          "provider": "solana_rpc",
          "origin": "https://api.mainnet-beta.solana.com",
          "endpoint": "getAccountInfo",
          "params": {
            "address": "1111111111111111111111111111111R",
            "encoding": "base64",
            "commitment": "finalized"
          },
          "retrievedAt": "2026-05-15T00:00:00.000Z",
          "cached": false,
          "digest": "22cde82deb79936b0e8339afe4025a136f464b57aed699a2583bc11191752b51"
        }
      ],
      "id": "synth-pumpswap:tool-2:1"
    },
    {
      "entity": {
        "mint": "1111111111111111111111111111111R"
      },
      "observationWindow": null,
      "scope": "Provider-reported versus RPC-verified token controls",
      "scopeComplete": true,
      "coverage": "Sufficient",
      "factStatus": "FOUND",
      "method": "Compare provider authority flags with decoded finalized RPC authority fields; keep both observation contexts",
      "fields": {
        "providerMintAuthority": "no",
        "providerFreezeAuthority": "no",
        "providerRetrievedAt": "2026-05-15T00:00:00.000Z",
        "providerCached": false,
        "providerObservationSlot": null,
        "observationOrder": "unknown",
        "rpcRetrievedAt": "2026-05-15T00:00:00.000Z",
        "rpcSlot": 125,
        "rpcMintAuthorityState": "none",
        "rpcFreezeAuthorityState": "none",
        "mintAuthorityComparison": "agree",
        "freezeAuthorityComparison": "agree",
        "mintRevocationRequiresOrder": null,
        "freezeRevocationRequiresOrder": null
      },
      "limitations": [
        "CoinGecko does not report a chain slot for these flags. Retrieval timestamps do not establish observation order.",
        "For a continuous mint account, an authority can go from active to revoked. The reverse transition is unavailable through SetAuthority.",
        "The comparison does not verify historical mint-account continuity, revocation, or use of an authority."
      ],
      "sources": [
        {
          "provider": "coingecko",
          "endpoint": "/onchain/networks/solana/tokens/1111111111111111111111111111111R/info",
          "params": {},
          "retrievedAt": "2026-05-15T00:00:00.000Z",
          "cached": false,
          "digest": "fb059c94dd323faf969c05ffd8e491a8d21683571947b96b0cdf9031080f63d8"
        },
        {
          "provider": "solana_rpc",
          "origin": "https://api.mainnet-beta.solana.com",
          "endpoint": "getAccountInfo",
          "params": {
            "address": "1111111111111111111111111111111R",
            "encoding": "base64",
            "commitment": "finalized"
          },
          "retrievedAt": "2026-05-15T00:00:00.000Z",
          "cached": false,
          "digest": "22cde82deb79936b0e8339afe4025a136f464b57aed699a2583bc11191752b51"
        }
      ],
      "id": "synth-pumpswap:tool-2:2"
    },
    {
      "entity": {
        "mint": "1111111111111111111111111111111R",
        "pool": "1111111111111111111111111111111P"
      },
      "observationWindow": null,
      "scope": "Dated base-mint match for the investigation venue",
      "scopeComplete": false,
      "coverage": "Partial",
      "factStatus": "FOUND",
      "method": "Verify the base mint and optional audit pool. Prefer an indexed migration destination, then earliest dated match.",
      "fields": {
        "poolsReturned": 1,
        "eligiblePools": 1,
        "baselineEarliestPool": "1111111111111111111111111111111P",
        "defaultPool": "1111111111111111111111111111111P",
        "requestedAuditPool": null,
        "windowSelection": "earliest_indexed",
        "indexedPoolCreatedAt": "2026-05-12T00:00:00.000Z",
        "indexedQuoteMint": "So11111111111111111111111111111111111111112",
        "liveness": "unknown",
        "volumeUsd24h": null,
        "buys24h": null,
        "sells24h": null,
        "reserveSnapshotUsd": null
      },
      "limitations": [
        "The returned pools page is a sample. Pool creation anchors the window and may postdate the token launch."
      ],
      "sources": [
        {
          "provider": "coingecko",
          "endpoint": "/onchain/networks/solana/tokens/1111111111111111111111111111111R/pools",
          "params": {
            "include_inactive_source": true,
            "page": 1
          },
          "retrievedAt": "2026-05-15T00:00:00.000Z",
          "cached": false,
          "digest": "3d1147f2500ad4e007d8cfa7d632cbc09f3bbbc298b2783decb94ff03d2b7f2c"
        }
      ],
      "id": "synth-pumpswap:tool-3:1"
    },
    {
      "entity": {
        "mint": "1111111111111111111111111111111R",
        "wallet": "1111111111111111111111111111111C"
      },
      "observationWindow": null,
      "scope": "Provider-reported realized and unrealized PnL for the submitted mint",
      "scopeComplete": true,
      "coverage": "Sufficient",
      "factStatus": "FOUND",
      "method": "Match token_stats by exact network and mint; exclude wallet-wide totals",
      "fields": {
        "walletTokenRows": 1,
        "matchingMintRows": 1,
        "providerRealizedPnlUsd": "0",
        "providerUnrealizedPnlUsd": null
      },
      "limitations": [
        "The wallet PnL response is ranked and paginated. The provider PnL window is unspecified. An unreturned token has unknown PnL."
      ],
      "sources": [
        {
          "provider": "coingecko",
          "endpoint": "/onchain/wallets/1111111111111111111111111111111C/pnl",
          "params": {
            "networks": "solana",
            "per_page": 50
          },
          "retrievedAt": "2026-05-15T00:00:00.000Z",
          "cached": false,
          "digest": "6b12734b521dd59642cf3a1e0322558d48bc9151883144b8067ff2633a84bb25"
        }
      ],
      "id": "synth-pumpswap:tool-4:1"
    },
    {
      "entity": {
        "mint": "1111111111111111111111111111111R",
        "wallet": "1111111111111111111111111111111C"
      },
      "observationWindow": {
        "from": "2026-05-12T00:00:00.000Z",
        "to": "2026-05-13T00:00:00.000Z"
      },
      "scope": "Provider-indexed inbound transfer candidates to the creator on the UTC day of the selected pool",
      "scopeComplete": true,
      "coverage": "Sufficient",
      "factStatus": "ABSENT",
      "method": "Filter by recipient, direction and half-open UTC day. Deduplicate provider row IDs.",
      "fields": {
        "attemptedPages": 1,
        "returnedPages": 1,
        "providerRows": 0,
        "invalidRows": 0,
        "terminalCursor": true,
        "distinctDecodedTransferIds": 0,
        "candidateRows": 0,
        "candidateSenders": 0,
        "candidateTransactions": 0
      },
      "limitations": [
        "Provider rows are candidates until an independent parsed instruction verifies the payment."
      ],
      "sources": [
        {
          "provider": "coingecko",
          "endpoint": "/onchain/networks/solana/wallets/1111111111111111111111111111111C/transfers",
          "params": {
            "direction": "in",
            "from": "1778544000",
            "per_page": 300,
            "to": "1778630400"
          },
          "page": 1,
          "retrievedAt": "2026-05-15T00:00:00.000Z",
          "cached": false,
          "digest": "c45ee966f365c7408bf3f70279fdae6ff373f33cce55a9f73bb2b0555b3eb521"
        }
      ],
      "id": "synth-pumpswap:tool-6:1"
    },
    {
      "entity": {
        "mint": "1111111111111111111111111111111R",
        "pool": "1111111111111111111111111111111P",
        "wallet": "1111111111111111111111111111111C"
      },
      "observationWindow": {
        "from": "2026-05-12T00:00:00.000Z",
        "to": "2026-05-13T00:00:00.000Z"
      },
      "scope": "Indexed token trade fills for the selected pool and observation window",
      "scopeComplete": true,
      "coverage": "Sufficient",
      "factStatus": "ABSENT",
      "method": "Deduplicate by provider fill ID; filter by pool and mint; compare observed mint prices at distinct times",
      "fields": {
        "attemptedPages": 1,
        "returnedPages": 1,
        "providerRows": 0,
        "invalidRows": 0,
        "terminalCursor": true,
        "distinctDecodedFillIds": 0,
        "observedFills": 0,
        "observedTransactions": 0,
        "firstObservedBuyAt": null,
        "firstObservedSellAt": null,
        "walletObservedFillCount": 0,
        "walletObservedBuyFillCount": 0,
        "walletObservedSellFillCount": 0
      },
      "limitations": [
        "Indexed fills cover only the queried venue and window. Cash flow uses available USD fill notional and excludes fees, cost basis and other venues."
      ],
      "sources": [
        {
          "provider": "coingecko",
          "endpoint": "/onchain/networks/solana/pools/1111111111111111111111111111111P/trades/range",
          "params": {
            "from": "1778544000",
            "per_page": 300,
            "to": "1778630400",
            "token": "base"
          },
          "page": 1,
          "retrievedAt": "2026-05-15T00:00:00.000Z",
          "cached": false,
          "digest": "c45ee966f365c7408bf3f70279fdae6ff373f33cce55a9f73bb2b0555b3eb521"
        }
      ],
      "id": "synth-pumpswap:tool-5:1"
    },
    {
      "entity": {
        "mint": "1111111111111111111111111111111R",
        "pool": "1111111111111111111111111111111P"
      },
      "observationWindow": {
        "from": "2026-05-12T00:00:00.000Z",
        "to": "2026-05-13T00:00:00.000Z"
      },
      "scope": "Removal events within the window in the provider-indexed pool liquidity feed",
      "scopeComplete": true,
      "coverage": "Sufficient",
      "factStatus": "FOUND",
      "method": "Page the filtered removal feed within budget and validate event identities, history, pool and window scope",
      "fields": {
        "attemptedPages": 1,
        "returnedPages": 1,
        "providerRows": 1,
        "invalidRows": 0,
        "terminalCursor": true,
        "coverageIssues": [],
        "historyFrom": "2026-05-01T00:00:00.000Z",
        "excludedRows": 0,
        "observedRemovalCount": 1,
        "firstObservedRemovalAt": "2026-05-12T00:02:00.000Z",
        "observedRemovalVolumeUsd": null
      },
      "limitations": [
        "CoinGecko indexed this event. This does not establish creator responsibility, intent, price causation or independently verified DEX semantics."
      ],
      "sources": [
        {
          "provider": "coingecko",
          "endpoint": "/onchain/networks/solana/pools/1111111111111111111111111111111P/liquidity_events",
          "params": {
            "kind": "remove",
            "per_page": 50
          },
          "page": 1,
          "retrievedAt": "2026-05-15T00:00:00.000Z",
          "cached": false,
          "digest": "4379775d188715c322969682db759ff00902ca461e64c65827c335ca1e2d9e54"
        }
      ],
      "id": "synth-pumpswap:tool-9:2"
    },
    {
      "entity": {
        "mint": "1111111111111111111111111111111R",
        "pool": "1111111111111111111111111111111P",
        "tx": "111111111111111111111111111111111111111111111111111111111111111L"
      },
      "observationWindow": {
        "from": "2026-05-12T00:00:00.000Z",
        "to": "2026-05-13T00:00:00.000Z"
      },
      "scope": "Provider-indexed pool liquidity removal event",
      "scopeComplete": true,
      "coverage": "Sufficient",
      "factStatus": "FOUND",
      "method": "Validate the event resource, signature, pool request and observation window",
      "fields": {
        "eventId": "synthetic-withdrawal",
        "kind": "remove",
        "blockNumber": 123,
        "blockTime": "2026-05-12T00:02:00.000Z",
        "reportedSender": "1111111111111111111111111111111Q",
        "baseMint": "1111111111111111111111111111111R",
        "quoteMint": "So11111111111111111111111111111111111111112",
        "baseAmount": "9007199254.740993",
        "quoteAmount": "1.25",
        "basePriceUsd": null,
        "quotePriceUsd": null,
        "volumeUsd": null
      },
      "limitations": [
        "CoinGecko indexed this event. This does not establish creator responsibility, intent, price causation or independently verified DEX semantics."
      ],
      "sources": [
        {
          "provider": "coingecko",
          "endpoint": "/onchain/networks/solana/pools/1111111111111111111111111111111P/liquidity_events",
          "params": {
            "kind": "remove",
            "per_page": 50
          },
          "page": 1,
          "retrievedAt": "2026-05-15T00:00:00.000Z",
          "cached": false,
          "digest": "4379775d188715c322969682db759ff00902ca461e64c65827c335ca1e2d9e54"
        }
      ],
      "id": "synth-pumpswap:tool-9:1"
    },
    {
      "entity": {
        "mint": "1111111111111111111111111111111R",
        "pool": "1111111111111111111111111111111P",
        "tx": "111111111111111111111111111111111111111111111111111111111111111L"
      },
      "observationWindow": {
        "from": "2026-05-12T00:00:00.000Z",
        "to": "2026-05-13T00:00:00.000Z"
      },
      "scope": "Finalized PumpSwap withdrawal for one indexed removal",
      "scopeComplete": true,
      "coverage": "Sufficient",
      "factStatus": "FOUND",
      "method": "Match slot, time, signer, withdraw instruction, LP burn, vault and recipient balances, and both indexed amounts in raw units.",
      "fields": {
        "eventId": "synthetic-withdrawal",
        "executionSucceeded": true,
        "slot": 123,
        "blockTime": "2026-05-12T00:02:00.000Z",
        "operation": "pumpswap_withdraw",
        "programId": "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA",
        "outerInstruction": 1,
        "userSigner": "1111111111111111111111111111111Q",
        "feePayerAddress": "1111111111111111111111111111111Q",
        "signerAddresses": [
          "1111111111111111111111111111111Q"
        ],
        "lpMint": "1111111111111111111111111111111E",
        "lpAccount": "1111111111111111111111111111111H",
        "lpBurnedRaw": "250000",
        "lpDecimals": 6,
        "lpBeforeRaw": "500000",
        "lpAfterRaw": "250000",
        "burnInstruction": "1.0",
        "baseMint": "1111111111111111111111111111111R",
        "baseTokenProgram": "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
        "baseVault": "1111111111111111111111111111111J",
        "baseRecipientAccount": "1111111111111111111111111111111F",
        "baseDecimals": 6,
        "baseInstruction": "1.1",
        "baseBeforeRaw": "36028797018963972",
        "baseAfterRaw": "27021597764222979",
        "baseWithdrawnRaw": "9007199254740993",
        "baseVaultFraction": "9007199254740993 / 36028797018963972",
        "quoteMint": "So11111111111111111111111111111111111111112",
        "quoteTokenProgram": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
        "quoteVault": "1111111111111111111111111111111K",
        "quoteRecipientAccount": "1111111111111111111111111111111G",
        "quoteDecimals": 9,
        "quoteInstruction": "1.2",
        "quoteBeforeRaw": "5000000000",
        "quoteAfterRaw": "3750000000",
        "quoteWithdrawnRaw": "1250000000",
        "quoteVaultFraction": "1250000000 / 5000000000"
      },
      "limitations": [
        "Fractions refer to each vault immediately before this transaction. They do not measure a share of pool value or LP supply.",
        "A signer is a transaction participant. Ownership, motive and price causation remain unknown."
      ],
      "sources": [
        {
          "provider": "solana_rpc",
          "origin": "https://api.mainnet-beta.solana.com",
          "endpoint": "getTransaction",
          "params": {
            "signature": "111111111111111111111111111111111111111111111111111111111111111L",
            "encoding": "jsonParsed",
            "commitment": "finalized",
            "maxSupportedTransactionVersion": 0
          },
          "retrievedAt": "2026-05-15T00:00:00.000Z",
          "cached": false,
          "digest": "25b0d713aaa8b8cd2f0d01304071410233670de9350a89fc86b754c413be4e90"
        }
      ],
      "id": "synth-pumpswap:tool-11:1"
    },
    {
      "entity": {
        "mint": "1111111111111111111111111111111R",
        "wallet": "1111111111111111111111111111111C"
      },
      "observationWindow": {
        "from": "2026-05-12T00:00:00.000Z",
        "to": "2026-05-13T00:00:00.000Z"
      },
      "scope": "Verified deposit senders and matched ranked-trader slice",
      "scopeComplete": true,
      "coverage": "Sufficient",
      "factStatus": "ABSENT",
      "fields": {
        "candidateSenders": 0,
        "verifiedSenders": 0,
        "qualifyingTransactions": 0,
        "requiredVerifiedSenders": 3,
        "requiredQualifyingTransactions": 1,
        "returnedRankedWallets": null,
        "providerCandidateRankedWallets": null,
        "unverifiedCandidateProviderRealizedPnlUsd": null,
        "matchedRankedWallets": null,
        "matchedRankedWalletsWithRealizedPnl": null,
        "linkedProviderRealizedPnlUsd": null
      },
      "method": "Count verified addresses and qualifying transactions, then sum exact-decimal realized PnL of matched provider rows",
      "limitations": [
        "The reported PnL is for the provider-ranked slice and has an unspecified time window. It does not measure transfer proceeds.",
        "The provider-only candidate overlap is an unverified comparison. The H3 decision uses the independently verified overlap."
      ],
      "sources": [
        {
          "provider": "coingecko",
          "endpoint": "/onchain/networks/solana/wallets/1111111111111111111111111111111C/transfers",
          "params": {
            "direction": "in",
            "from": "1778544000",
            "per_page": 300,
            "to": "1778630400"
          },
          "page": 1,
          "retrievedAt": "2026-05-15T00:00:00.000Z",
          "cached": false,
          "digest": "c45ee966f365c7408bf3f70279fdae6ff373f33cce55a9f73bb2b0555b3eb521"
        }
      ],
      "id": "synth-pumpswap:1"
    },
    {
      "entity": {
        "mint": "1111111111111111111111111111111R"
      },
      "observationWindow": null,
      "scope": "Current provider-reported holder count and supply distribution",
      "method": "Read the Solana holder buckets from Token Info. Add all available bucket percentages using exact decimal arithmetic only when all four exist.",
      "fields": {
        "holderCount": null,
        "snapshotUpdatedAt": null,
        "top10SupplyPercentage": null,
        "ranks11To20SupplyPercentage": null,
        "ranks21To40SupplyPercentage": null,
        "restSupplyPercentage": null,
        "reportedBucketSum": null
      },
      "sources": [
        {
          "provider": "coingecko",
          "endpoint": "/onchain/networks/solana/tokens/1111111111111111111111111111111R/info",
          "params": {},
          "retrievedAt": "2026-05-15T00:00:00.000Z",
          "cached": false,
          "digest": "fb059c94dd323faf969c05ffd8e491a8d21683571947b96b0cdf9031080f63d8"
        }
      ],
      "scopeComplete": false,
      "coverage": "Partial",
      "factStatus": "UNKNOWN",
      "limitations": [
        "Denominator is provider-reported total supply. All provider wallet types are included.",
        "This beta snapshot describes current distribution. Bucket percentages may be rounded. Concentration does not establish common control."
      ],
      "id": "synth-pumpswap:2"
    }
  ],
  "graph": {
    "nodes": [
      {
        "address": "1111111111111111111111111111111C",
        "roles": [
          "creator_address"
        ],
        "evidenceIds": [
          "synth-pumpswap:tool-1:1"
        ]
      }
    ],
    "edges": []
  },
  "timeline": [
    {
      "at": "2026-05-12T00:00:00.000Z",
      "kind": "indexed_pool_created",
      "evidenceIds": [
        "synth-pumpswap:tool-3:1"
      ]
    },
    {
      "at": "2026-05-12T00:02:00.000Z",
      "kind": "observed_liquidity_removal",
      "reference": {
        "kind": "liquidity_event",
        "id": "synthetic-withdrawal"
      },
      "evidenceIds": [
        "synth-pumpswap:tool-9:1",
        "synth-pumpswap:tool-11:1"
      ]
    }
  ],
  "trace": [
    {
      "step": 1,
      "tool": "token_metadata",
      "gap": "mint identity",
      "reason": "Resolve the provider creator attribution and current authority flags.",
      "basisEvidenceIds": [],
      "outcome": "new_evidence",
      "evidenceIds": [
        "synth-pumpswap:tool-1:1"
      ],
      "revisions": [
        {
          "pattern": "H1_freeze_authority",
          "result": "not_observed",
          "reason": "CoinGecko reports no current freeze authority. Historical authority changes remain outside scope.",
          "evidenceIds": [
            "synth-pumpswap:tool-1:1"
          ],
          "availability": "supported"
        },
        {
          "pattern": "H3_coordinated_deposits",
          "result": "insufficient_evidence",
          "reason": "Deposit coverage, transaction proof or realized PnL is incomplete for this scope.",
          "evidenceIds": [
            "synth-pumpswap:tool-1:1"
          ],
          "availability": "unknown"
        }
      ]
    },
    {
      "step": 2,
      "tool": "mint_verification",
      "gap": "independent token controls",
      "reason": "Verify the mint account, authorities and supported extensions against finalized Solana state.",
      "basisEvidenceIds": [
        "synth-pumpswap:tool-1:1"
      ],
      "outcome": "new_evidence",
      "evidenceIds": [
        "synth-pumpswap:tool-2:1"
      ],
      "revisions": [
        {
          "pattern": "H1_freeze_authority",
          "result": "not_observed",
          "reason": "Finalized Solana state at slot 125 shows no freeze authority. Historical account freezes remain outside scope.",
          "evidenceIds": [
            "synth-pumpswap:tool-2:1",
            "synth-pumpswap:tool-2:2"
          ],
          "availability": "supported"
        }
      ]
    },
    {
      "step": 3,
      "tool": "indexed_pools",
      "gap": "observation window",
      "reason": "Find a dated, indexed pool whose base mint matches the submitted mint.",
      "basisEvidenceIds": [
        "synth-pumpswap:tool-1:1"
      ],
      "outcome": "new_evidence",
      "evidenceIds": [
        "synth-pumpswap:tool-3:1"
      ],
      "revisions": []
    },
    {
      "step": 4,
      "tool": "creator_pnl",
      "gap": "mint-specific creator profit",
      "reason": "Check whether the provider reports realized PnL for the creator in this mint.",
      "basisEvidenceIds": [
        "synth-pumpswap:tool-1:1"
      ],
      "outcome": "new_evidence",
      "evidenceIds": [
        "synth-pumpswap:tool-4:1"
      ],
      "revisions": []
    },
    {
      "step": 5,
      "tool": "creator_deposits",
      "gap": "inbound transfer candidates",
      "reason": "Mint-specific realized PnL is small or nonpositive. Prioritize independent transfer candidates.",
      "basisEvidenceIds": [
        "synth-pumpswap:tool-1:1",
        "synth-pumpswap:tool-3:1",
        "synth-pumpswap:tool-4:1"
      ],
      "outcome": "new_evidence",
      "evidenceIds": [
        "synth-pumpswap:tool-6:1"
      ],
      "revisions": [
        {
          "pattern": "H3_coordinated_deposits",
          "result": "not_observed",
          "reason": "Verified transfers in the declared scope did not meet the sender and creator signer conditions.",
          "evidenceIds": [
            "synth-pumpswap:tool-1:1",
            "synth-pumpswap:tool-6:1"
          ],
          "availability": "supported"
        }
      ]
    },
    {
      "step": 6,
      "tool": "launch_tape",
      "gap": "indexed trading timeline",
      "reason": "Extract observed trading events in the declared pool window.",
      "basisEvidenceIds": [
        "synth-pumpswap:tool-3:1",
        "synth-pumpswap:tool-4:1"
      ],
      "outcome": "new_evidence",
      "evidenceIds": [
        "synth-pumpswap:tool-5:1"
      ],
      "revisions": []
    },
    {
      "step": 7,
      "tool": "liquidity_events",
      "gap": "liquidity removals",
      "reason": "Check the indexed liquidity feed for removal events in the window.",
      "basisEvidenceIds": [
        "synth-pumpswap:tool-3:1",
        "synth-pumpswap:tool-5:1"
      ],
      "outcome": "new_evidence",
      "evidenceIds": [
        "synth-pumpswap:tool-9:2",
        "synth-pumpswap:tool-9:1"
      ],
      "revisions": [
        {
          "pattern": "H2_liquidity_withdrawal",
          "result": "pattern_observed",
          "availability": "supported",
          "evidenceIds": [
            "synth-pumpswap:tool-9:2",
            "synth-pumpswap:tool-9:1"
          ],
          "reason": "CoinGecko indexed liquidity removals for the selected pool in the observed window. Creator responsibility and DEX operation semantics are unverified."
        }
      ]
    },
    {
      "step": 8,
      "tool": "withdrawal_verification",
      "gap": "independent withdrawal proof",
      "reason": "Check the earliest eligible PumpSwap removal against its finalized LP burn and both vault transfers.",
      "basisEvidenceIds": [
        "synth-pumpswap:tool-3:1",
        "synth-pumpswap:tool-9:2",
        "synth-pumpswap:tool-9:1"
      ],
      "outcome": "new_evidence",
      "evidenceIds": [
        "synth-pumpswap:tool-11:1"
      ],
      "revisions": [
        {
          "pattern": "H2_liquidity_withdrawal",
          "result": "pattern_observed",
          "availability": "supported",
          "evidenceIds": [
            "synth-pumpswap:tool-9:2",
            "synth-pumpswap:tool-9:1",
            "synth-pumpswap:tool-11:1"
          ],
          "reason": "A finalized PumpSwap withdrawal matches the selected CoinGecko event, including its LP burn and both vault transfers. Creator responsibility remains unverified."
        }
      ]
    }
  ],
  "limitations": [
    "SYNTHETIC DEMONSTRATION FIXTURE. All observations, signatures and participants are invented. No provider calls were made.",
    "Findings describe the observed provider and RPC scope. Addresses do not establish real-world identity or wallet ownership.",
    "Deep checks at most one unambiguous PumpSwap removal within the shared time and RPC limits. Other operations remain unverified."
  ],
  "attribution": {
    "label": "Data provided by CoinGecko",
    "href": "https://www.coingecko.com/en/api"
  },
  "meta": {
    "generatedAt": "2026-05-15T00:00:00.000Z",
    "methodVersion": "1.5.0",
    "stopReason": "converged",
    "coingeckoRequests": 0,
    "rpcRequests": 0,
    "profile": "deep",
    "objectives": [
      {
        "tool": "token_metadata",
        "status": "resolved",
        "reason": "scoped_result",
        "evidenceIds": [
          "synth-pumpswap:tool-1:1"
        ]
      },
      {
        "tool": "mint_verification",
        "status": "resolved",
        "reason": "scoped_result",
        "evidenceIds": [
          "synth-pumpswap:tool-2:1"
        ]
      },
      {
        "tool": "indexed_pools",
        "status": "unresolved",
        "reason": "incomplete_evidence",
        "evidenceIds": [
          "synth-pumpswap:tool-3:1"
        ]
      },
      {
        "tool": "creator_pnl",
        "status": "resolved",
        "reason": "scoped_result",
        "evidenceIds": [
          "synth-pumpswap:tool-4:1"
        ]
      },
      {
        "tool": "launch_tape",
        "status": "resolved",
        "reason": "scoped_result",
        "evidenceIds": [
          "synth-pumpswap:tool-5:1"
        ]
      },
      {
        "tool": "creator_deposits",
        "status": "resolved",
        "reason": "scoped_result",
        "evidenceIds": [
          "synth-pumpswap:tool-6:1"
        ]
      },
      {
        "tool": "ranked_traders",
        "status": "unresolved",
        "reason": "evidence_gate",
        "evidenceIds": [
          "synth-pumpswap:tool-4:1",
          "synth-pumpswap:tool-6:1"
        ]
      },
      {
        "tool": "transaction_verification",
        "status": "unresolved",
        "reason": "evidence_gate",
        "evidenceIds": [
          "synth-pumpswap:tool-6:1"
        ]
      },
      {
        "tool": "liquidity_events",
        "status": "resolved",
        "reason": "scoped_result",
        "evidenceIds": [
          "synth-pumpswap:tool-9:2"
        ]
      },
      {
        "tool": "withdrawal_verification",
        "status": "resolved",
        "reason": "scoped_result",
        "evidenceIds": [
          "synth-pumpswap:tool-11:1"
        ]
      }
    ]
  }
};
