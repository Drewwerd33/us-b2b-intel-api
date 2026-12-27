# US Corporate & Gov Intel API + MCP

Cloudflare Workers REST API and Streamable HTTP MCP server for US corporate, financial, and public-sector data.

**Live API:** https://us-b2b-intel-api.usb2bintel.workers.dev/
**MCP endpoint (Streamable HTTP):** https://us-b2b-intel-api.usb2bintel.workers.dev/mcp
**OpenAPI 3.1 spec:** https://us-b2b-intel-api.usb2bintel.workers.dev/openapi.json
**Health:** https://us-b2b-intel-api.usb2bintel.workers.dev/health

## What it does

| Endpoint | MCP tool | Data |
|---|---|---|
| `GET /v1/sec/form-d` | `search_sec_form_d` | SEC Form D private placement / fundraising filings |
| `GET /v1/sec/8k` | `search_sec_8k` | SEC Form 8-K material events with tickers and item descriptions |
| `GET /v1/sec/13f` | `get_sec_13f_holdings` | SEC Form 13F institutional holdings by manager CIK or name |
| `GET /v1/usaspending/contracts` | `search_usaspending_contracts` | USASpending.gov federal contracts, grants, IDVs, loans |
| `GET /v1/ats/jobs` | `search_ats_jobs` | Live Greenhouse, Lever, and Ashby job postings |

Data comes from public SEC EDGAR, USASpending.gov, and public ATS job boards.

## MCP client config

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

Protocol versions `2025-03-26` and `2024-11-05`. Server metadata: `/.well-known/mcp.json`.

The registry manifest is in [`server.json`](server.json) (`io.github.drewwerd33/us-b2b-intel`).

## Develop

```bash
npm install
npm run typecheck
npx wrangler dev --local
npm test
```

## Deploy

```bash
npx wrangler deploy
```

Optional secrets (not stored in this repo): `RAPIDAPI_PROXY_SECRET`, `API_KEYS`, set with `npx wrangler secret put <NAME>`.

## License

MIT

### v1.1.0 Regulatory Intelligence Endpoints
- `GET /v1/fda/recalls` (MCP: `search_fda_recalls`): Live openFDA drug, medical device, and food enforcement recall reports.
- `GET /v1/federal-register/documents` (MCP: `search_federal_register`): Live US Federal Register final rules, proposed rules, agency notices, and executive orders.
- Edge caching (`Cache-Control: public, max-age=300`, `X-Cache: HIT|MISS`) and 30-day recency default on `/v1/sec/8k`.

### v1.2.0 Interactive Docs & MCP Setup
- `/docs` now includes a "Try It Live" explorer (vanilla JS, no external dependencies) for all 7 endpoints, showing formatted JSON, HTTP status, round-trip latency, and the `X-Cache` header.
- One-click copy-paste MCP configs for Claude Desktop (via `mcp-remote`), Cursor, and generic Streamable HTTP clients.
- Syndication copy (RapidAPI, Smithery/Glama, MCP Registry) refreshed for all 7 REST endpoints / 7 MCP tools and edge caching.
