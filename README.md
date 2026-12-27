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
| `GET /v1/fda/recalls` | `search_fda_recalls` | openFDA drug, device, and food recall enforcement reports |
| `GET /v1/federal-register/documents` | `search_federal_register` | Federal Register rules, proposed rules, notices, executive orders |
| `GET /v1/clinical-trials` | `search_clinical_trials` | ClinicalTrials.gov studies by condition, sponsor, status, and phase |
| `GET /v1/sec/insider-trades` | `search_sec_insider_trades` | SEC Form 4 insider filings from the last 30 days |

Data comes from public SEC EDGAR, USASpending.gov, openFDA, the Federal Register, ClinicalTrials.gov, and public ATS job boards.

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

### v1.4.0 Clinical Trials & Insider Filings
- `GET /v1/clinical-trials` (MCP: `search_clinical_trials`): ClinicalTrials.gov v2 studies filtered by `q`, `condition`, `sponsor`, `status`, `phase`, `limit`. Returns NCT ID, title, sponsor, phase, status, enrollment, start/completion dates, conditions, and study URL.
- `GET /v1/sec/insider-trades` (MCP: `search_sec_insider_trades`): SEC EDGAR Form 4 insider filings via full-text search, defaulting to the last 30 days (UTC), newest first. Filter by `q`, `cik`, `startDate`, `endDate`, `limit`. Returns filing date, issuer, CIK, tickers, reporting owners, form type, accession number, and EDGAR URL.
- `/docs` Try It Live explorer and endpoint table now cover all 10 REST endpoints; MCP `tools/list` returns 9 tools.

### v1.4.0 Update
- Added `GET /v1/sec/form4-transactions?cik=&accession=` and MCP tool `get_sec_form4_transactions` to parse raw SEC EDGAR Form 4 XML into structured insider buy/sell transactions (owner title, transaction code `P`/`S`/`A`/`M`, shares, price per share, USD value, post-transaction shares, and 10b5-1 plan flag).
- Added optional `includeTransactions=true` on `GET /v1/sec/insider-trades` to enrich up to 5 filings inline with parsed buy/sell totals.

---

## US Intel API Suite (6 Live Workers · 34 REST Endpoints & MCP Tools)

Explore the full zero-API-key portfolio at the **[US Public Data Intel Hub](https://intel-hub.usb2bintel.workers.dev)** (live status: [`/status`](https://intel-hub.usb2bintel.workers.dev/status)):

| API | Domain | Live Docs | MCP Tools | GitHub |
|---|---|---|---|---|
| **US B2B Intel** | SEC 8-K/Form D/Form 4, USASpending, SAM.gov, FDA, ClinicalTrials | [Docs](https://us-b2b-intel-api.usb2bintel.workers.dev/docs) | 9 | [Repo](https://github.com/Drewwerd33/us-b2b-intel-api) |
| **US Legal Intel** | DOJ Press Releases, CFPB, CPSC Recalls, Federal Register, openFDA | [Docs](https://us-legal-intel-api.usb2bintel.workers.dev/docs) | 5 | [Repo](https://github.com/Drewwerd33/us-legal-intel-api) |
| **US Macro Intel** | US Treasury Debt & Rates, FDIC Banks/Failures, SEC XBRL, World Bank | [Docs](https://us-macro-intel-api.usb2bintel.workers.dev/docs) | 5 | [Repo](https://github.com/Drewwerd33/us-macro-intel-api) |
| **US Science & Health Intel** | PubMed, OpenAlex/Crossref, ClinicalTrials v2, CMS NPI, bioRxiv/medRxiv | [Docs](https://us-science-health-intel-api.usb2bintel.workers.dev/docs) | 5 | [Repo](https://github.com/Drewwerd33/us-science-health-intel-api) |
| **US Dev & OSS Intel** | NIST NVD CVEs, npm, PyPI, Crates.io, Docker Hub | [Docs](https://us-dev-oss-intel-api.usb2bintel.workers.dev/docs) | 5 | [Repo](https://github.com/Drewwerd33/us-dev-oss-intel-api) |
| **US Geo & Climate Intel** | NOAA/NWS Alerts, USGS Earthquakes, OpenFEMA, Weather, Census Geocode | [Docs](https://us-geo-climate-intel-api.usb2bintel.workers.dev/docs) | 5 | [Repo](https://github.com/Drewwerd33/us-geo-climate-intel-api) |
