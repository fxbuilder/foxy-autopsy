// Operation paths and query types from the official CoinGecko Pro OpenAPI snapshot.
// https://docs.coingecko.com/openapi-specs/pro-api.json
export const operations = {
  "ping": {
    "path": "/ping",
    "query": {}
  },
  "tokenInfo": {
    "path": "/onchain/networks/{network}/tokens/{address}/info",
    "query": {}
  },
  "tokenPools": {
    "path": "/onchain/networks/{network}/tokens/{token_address}/pools",
    "query": {
      "include": "string",
      "include_inactive_source": "boolean",
      "page": "integer",
      "sort": "string",
      "include_gt_community_data": "boolean"
    }
  },
  "poolInfo": {
    "path": "/onchain/networks/{network}/pools/{pool_address}/info",
    "query": {
      "include": "string"
    }
  },
  "poolByAddress": {
    "path": "/onchain/networks/{network}/pools/{address}",
    "query": {
      "include": "string",
      "include_volume_breakdown": "boolean",
      "include_composition": "boolean"
    }
  },
  "walletPnl": {
    "path": "/onchain/wallets/{address}/pnl",
    "query": {
      "networks": "string",
      "sort": "string",
      "page": "integer",
      "per_page": "integer"
    }
  },
  "topTraders": {
    "path": "/onchain/networks/{network_id}/tokens/{token_address}/top_traders",
    "query": {
      "traders": "string",
      "sort": "string",
      "include_address_label": "boolean"
    }
  },
  "topHolders": {
    "path": "/onchain/networks/{network}/tokens/{address}/top_holders",
    "query": {
      "holders": "string",
      "include_pnl_details": "boolean"
    }
  },
  "tradeRange": {
    "path": "/onchain/networks/{network}/tokens/{token_address}/trades/range",
    "query": {
      "trade_volume_in_usd_greater_than": "number",
      "from": "string",
      "to": "string",
      "include_anomalous": "boolean",
      "cursor": "string",
      "per_page": "integer"
    }
  },
  "poolTradeRange": {
    "path": "/onchain/networks/{network}/pools/{pool_address}/trades/range",
    "query": {
      "trade_volume_in_usd_greater_than": "number",
      "token": "string",
      "from": "string",
      "to": "string",
      "include_anomalous": "boolean",
      "cursor": "string",
      "per_page": "integer"
    }
  },
  "transfers": {
    "path": "/onchain/networks/{network}/wallets/{address}/transfers",
    "query": {
      "token": "string",
      "from": "string",
      "to": "string",
      "direction": "string",
      "cursor": "string",
      "per_page": "integer"
    }
  },
  "liquidity": {
    "path": "/onchain/networks/{network}/pools/{pool_address}/liquidity_events",
    "query": {
      "kind": "string",
      "volume_in_usd_greater_than": "number",
      "cursor": "string",
      "per_page": "integer"
    }
  },
  "recentTrades": {
    "path": "/onchain/networks/{network}/tokens/{token_address}/trades",
    "query": {
      "trade_volume_in_usd_greater_than": "number",
      "trading_period": "string",
      "include_anomalous": "boolean",
      "cursor": "string",
      "per_page": "integer"
    }
  },
  "candles": {
    "path": "/onchain/networks/{network}/pools/{pool_address}/ohlcv/{timeframe}",
    "query": {
      "aggregate": "string",
      "before_timestamp": "integer",
      "limit": "integer",
      "currency": "string",
      "token": "string",
      "include_empty_intervals": "boolean"
    }
  }
} as const;
