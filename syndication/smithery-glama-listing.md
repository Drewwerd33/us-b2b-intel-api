# Smithery + Glama Listing — US Corporate & Gov Intel MCP

## Remote MCP URL
```
https://us-b2b-intel-api.usb2bintel.workers.dev/mcp
```
Transport: **Streamable HTTP** (JSON-RPC 2.0 over `POST /mcp`; protocol versions `2025-03-26` and `2024-11-05`).
Discovery: `GET /.well-known/mcp/server-card.json` and `GET /.well-known/mcp.json`.

## Name
US Corporate & Gov Intel MCP

## Short description
Give AI agents structured access to SEC Form D raises, 8-K events, 13F holdings, USASpending federal awards, openFDA recalls, Federal Register documents, ClinicalTrials.gov studies, SEC Form 4 insider filings, and live ATS job postings.

## Long description
US Corporate & Gov Intel MCP connects AI agents directly to primary US public data sources and returns normalized JSON, with no scraping setup required.

- **SEC Form D** private placement and startup fundraising filings, parsed from EDGAR XML.
- **SEC Form 8-K** material events with tickers and plain-English item descriptions.
- **SEC Form 13F** institutional holdings by manager CIK or manager name.
- **USASpending.gov** federal contracts, grants, IDVs, and loans.
- **openFDA** drug, device, and food recall enforcement reports with severity classification.
- **Federal Register** final rules, proposed rules, agency notices, and executive orders.
- **ClinicalTrials.gov** studies by condition, sponsor, recruitment status, and phase.
- **SEC Form 4** insider filings from the last 30 days by keyword or CIK.
- **Greenhouse, Lever, and Ashby** live job postings with workplace type and compensation.

Responses are cached at Cloudflare's edge for 300 seconds. Interactive docs and copy-paste client configs: https://us-b2b-intel-api.usb2bintel.workers.dev/docs

Useful for deal sourcing, sales enrichment, government-contract tracking, investment research, and hiring-signal analysis.

## Tags
finance, sec, edgar, government-data, b2b, sales-intelligence, venture-capital, private-equity, govcon, jobs, hiring-signals, fda, recalls, federal-register, regulation, clinical-trials, insider-trading, research, remote, streamable-http

## Tools (9)
| Tool | Description | Main arguments |
|---|---|---|
| `search_sec_form_d` | Search recent SEC Form D private fundraising filings | `q`, `startDate`, `endDate`, `state`, `minAmount`, `limit` (1-25) |
| `search_sec_8k` | Search SEC Form 8-K material events | `q`, `startDate`, `endDate`, `items`, `cik`, `limit` (1-50) |
| `get_sec_13f_holdings` | Latest 13F-HR holdings by manager CIK or name | `cik`, `manager`, `minValueUsd`, `limit` (1-100) |
| `search_usaspending_contracts` | Federal contracts, grants, IDVs, loans | `q`, `agency`, `state`, `minAmount`, `startDate`, `endDate`, `awardType`, `limit` (1-50) |
| `search_fda_recalls` | openFDA drug, device, and food recall reports | `category`, `classification`, `q`, `state`, `startDate`, `endDate`, `limit` |
| `search_federal_register` | Federal Register rules, proposed rules, notices, executive orders | `q`, `type`, `agency`, `startDate`, `endDate`, `limit` |
| `search_clinical_trials` | ClinicalTrials.gov studies | `q`, `condition`, `sponsor`, `status`, `phase`, `limit` (1-50) |
| `search_sec_insider_trades` | SEC Form 4 insider filings, last 30 days by default | `q`, `cik`, `startDate`, `endDate`, `limit` (1-50) |
| `search_ats_jobs` | Live Greenhouse, Lever, Ashby job postings | `provider`, `company`, `q`, `remoteOnly`, `limit` (1-100) |

## Where to submit
- **Official MCP Registry:** publish `server.json` (repo root; `syndication/mcp-registry-server.json` is the same file) with `mcp-publisher` after replacing the GitHub username and Worker subdomain. The registry name must be under a namespace you can prove you own (GitHub login gives `io.github.<username>/*`).
- **Glama:** https://glama.ai/mcp/servers → Add Server. Glama indexes public GitHub repos and hosted remote servers; submit the remote `/mcp` URL (or a public repo containing this server).
- **Smithery:** As of Oct 31, 2026 Smithery shut down its MCP proxy, CLI, and accounts, and says it remains a public directory of MCP servers showing vendors' direct MCP URLs. There is no longer a self-serve publish flow or CLI, so a Smithery listing depends on Smithery/Arcade adding the server. The direct remote URL above is what any listing should point to.

## Client config example
```json
{
  "mcpServers": {
    "us-b2b-intel": {
      "type": "streamable-http",
      "url": "https://us-b2b-intel-api.usb2bintel.workers.dev/mcp"
    }
  }
}
```

## Claude Desktop config
```json
{
  "mcpServers": {
    "us-b2b-intel": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://us-b2b-intel-api.usb2bintel.workers.dev/mcp"]
    }
  }
}
```

## Cursor config (`~/.cursor/mcp.json`)
```json
{
  "mcpServers": {
    "us-b2b-intel": {
      "url": "https://us-b2b-intel-api.usb2bintel.workers.dev/mcp"
    }
  }
}
```

- `get_sec_form4_transactions` — Fetch and parse raw SEC EDGAR Form 4 XML into structured insider buy/sell transactions.
