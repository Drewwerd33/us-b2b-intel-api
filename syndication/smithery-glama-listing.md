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
Give AI agents structured access to SEC Form D raises, 8-K events, 13F holdings, USASpending federal awards, and live ATS job postings.

## Long description
US Corporate & Gov Intel MCP connects AI agents directly to primary US public data sources and returns normalized JSON, with no scraping setup required.

- **SEC Form D** private placement and startup fundraising filings, parsed from EDGAR XML.
- **SEC Form 8-K** material events with tickers and plain-English item descriptions.
- **SEC Form 13F** institutional holdings by manager CIK or manager name.
- **USASpending.gov** federal contracts, grants, IDVs, and loans.
- **Greenhouse, Lever, and Ashby** live job postings with workplace type and compensation.

Useful for deal sourcing, sales enrichment, government-contract tracking, investment research, and hiring-signal analysis.

## Tags
finance, sec, edgar, government-data, b2b, sales-intelligence, venture-capital, private-equity, govcon, jobs, hiring-signals, research, remote, streamable-http

## Tools (5)
| Tool | Description | Main arguments |
|---|---|---|
| `search_sec_form_d` | Search recent SEC Form D private fundraising filings | `q`, `startDate`, `endDate`, `state`, `minAmount`, `limit` (1-25) |
| `search_sec_8k` | Search SEC Form 8-K material events | `q`, `startDate`, `endDate`, `items`, `cik`, `limit` (1-50) |
| `get_sec_13f_holdings` | Latest 13F-HR holdings by manager CIK or name | `cik`, `manager`, `minValueUsd`, `limit` (1-100) |
| `search_usaspending_contracts` | Federal contracts, grants, IDVs, loans | `q`, `agency`, `state`, `minAmount`, `startDate`, `endDate`, `awardType`, `limit` (1-50) |
| `search_ats_jobs` | Live Greenhouse, Lever, Ashby job postings | `provider`, `company`, `q`, `remoteOnly`, `limit` (1-100) |

## Where to submit
- **Official MCP Registry:** publish `syndication/mcp-registry-server.json` with `mcp-publisher` after replacing the GitHub username and Worker subdomain. The registry name must be under a namespace you can prove you own (GitHub login gives `io.github.<username>/*`).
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
