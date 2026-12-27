# RapidAPI Listing — US Corporate & Gov Intel API

**Portal:** https://rapidapi.com/studio → Add New API → Import from OpenAPI
**Category:** Finance (secondary: Business / Data)

## Title
US B2B & Gov Intelligence API (SEC Form D, 8-K, 13F, USASpending, FDA Recalls, Federal Register, Clinical Trials, Insider Trades, ATS Jobs)

## Tagline (short description)
Real-time SEC Form D raises, 8-K material events, 13F hedge-fund holdings, USASpending federal awards, openFDA recalls, Federal Register rules, ClinicalTrials.gov studies, SEC Form 4 insider filings, and live Greenhouse/Lever/Ashby job boards in one normalized JSON API, cached at Cloudflare's edge.

## Long description
Query nine high-value US B2B, financial, and public-sector intelligence feeds through a single clean REST API served from Cloudflare's edge:

- **SEC Form D** (`/v1/sec/form-d`): private placement and startup fundraising filings parsed directly from EDGAR XML (offering size, amount sold, state, industry, executives).
- **SEC Form 8-K** (`/v1/sec/8k`): public-company material events with parsed tickers and human-readable SEC item descriptions (M&A, leadership changes, earnings, restructurings).
- **SEC Form 13F** (`/v1/sec/13f`): institutional and hedge-fund equity holdings parsed from EDGAR infotable XML, by manager CIK or manager name (CUSIP, USD value, share counts).
- **USASpending** (`/v1/usaspending/contracts`): federal contract, grant, IDV, and loan awards filtered by keyword, agency, state, and dollar floor.
- **openFDA Recalls** (`/v1/fda/recalls`): live drug, medical device, and food enforcement recall reports with severity classification (Class I/II/III), recalling firm, and reason.
- **Federal Register** (`/v1/federal-register/documents`): live US final rules, proposed rules, agency notices, and executive orders.
- **Clinical Trials** (`/v1/clinical-trials`): ClinicalTrials.gov studies by condition, sponsor, recruitment status, and phase (NCT ID, sponsor, enrollment, dates).
- **SEC Form 4 Insider Filings** (`/v1/sec/insider-trades`): insider filings by officers, directors, and 10% owners from the last 30 days, by keyword or CIK.
- **Multi-ATS Jobs** (`/v1/ats/jobs`): live open roles from Greenhouse, Lever, and Ashby career boards with workplace type and compensation extraction.

Successful GET responses are cached at Cloudflare's edge for 300 seconds (`X-Cache: HIT` / `MISS` header), so repeated queries return in milliseconds.

Also available as a Streamable HTTP MCP server for AI agents at `/mcp` (9 tools, one per data endpoint). Interactive "Try It Live" explorer and copy-paste MCP setup: https://us-b2b-intel-api.usb2bintel.workers.dev/docs

Built for B2B sales enrichment, PE/VC deal sourcing, GovCon tracking, quant research, and AI agents. Data comes from public SEC EDGAR, USASpending.gov, openFDA, the Federal Register, ClinicalTrials.gov, and public ATS job boards.

## Pricing tiers
| Plan | Price | Requests / month | Rate limit | Hard limit |
|---|---|---|---|---|
| **Basic** | $0 / month | 100 | 10 requests / minute | Yes |
| **Pro** | $9 / month | 2,500 | 60 requests / minute | No — $0.005 per extra request |
| **Ultra** | $29 / month | 15,000 | 120 requests / minute | No — $0.003 per extra request |

## OpenAPI upload
- **Spec file to upload:** `syndication/openapi.rapidapi.json` is not generated ahead of deploy because the spec's `servers[0].url` is filled from the live host. After deploy, download the live spec and upload that file:
  ```bash
  curl -s https://us-b2b-intel-api.usb2bintel.workers.dev/openapi.json -o openapi.live.json
  ```
- In RapidAPI Studio: **Add New API → Import OpenAPI → Upload file** and select `openapi.live.json` (or paste the URL `https://us-b2b-intel-api.usb2bintel.workers.dev/openapi.json`).
- The spec is OpenAPI 3.1.0 and validated cleanly (Redocly lint: valid).

## Base URL / upstream
Set the RapidAPI upstream base URL to `https://us-b2b-intel-api.usb2bintel.workers.dev`.

## Security (required before charging)
1. RapidAPI Studio → your API → **Security** → copy the **Proxy Secret** (`X-RapidAPI-Proxy-Secret`).
2. On the Worker:
   ```bash
   cd /workspace/us-b2b-intel-api
   npx wrangler secret put RAPIDAPI_PROXY_SECRET
   ```
3. In `wrangler.toml`, set `AUTH_ENABLED = "true"`, then `npx wrangler deploy`. After this, only RapidAPI-proxied requests (or configured `X-API-Key`s) reach the data endpoints; direct anonymous calls get 401.

## Endpoints
| Method | Path | Key query params | Returns |
|---|---|---|---|
| GET | `/health` | — | Service health |
| GET | `/v1/sec/form-d` | `q`, `startDate`, `endDate`, `state`, `minAmount`, `limit` | Form D filings |
| GET | `/v1/sec/8k` | `q`, `startDate`, `endDate`, `items`, `cik`, `limit` | 8-K events |
| GET | `/v1/sec/13f` | `cik`, `manager`, `minValueUsd`, `limit` | 13F holdings |
| GET | `/v1/usaspending/contracts` | `q`, `agency`, `state`, `minAmount`, `startDate`, `endDate`, `awardType`, `limit` | Federal awards |
| GET | `/v1/fda/recalls` | `category` (drug/device/food), `classification`, `q`, `state`, `startDate`, `endDate`, `limit` | Recall reports |
| GET | `/v1/federal-register/documents` | `q`, `type` (RULE/PRORULE/NOTICE/PRESDOCU), `agency`, `startDate`, `endDate`, `limit` | Federal Register documents |
| GET | `/v1/clinical-trials` | `q`, `condition`, `sponsor`, `status`, `phase`, `limit` | Clinical trials |
| GET | `/v1/sec/insider-trades` | `q`, `cik`, `startDate`, `endDate`, `limit` | Form 4 insider filings |
| GET | `/v1/ats/jobs` | `provider` (greenhouse/lever/ashby), `company`, `q`, `remoteOnly`, `limit` | Job postings |

Dates are `YYYY-MM-DD`. Successful responses: `{ ok, source, count, latencyMs, data[] }`. Errors: `{ ok: false, error, status }`.

## Example requests
```
GET /v1/sec/form-d?state=CA&minAmount=1000000&limit=5
GET /v1/sec/8k?items=5.02&limit=5
GET /v1/sec/13f?manager=berkshire&limit=10
GET /v1/usaspending/contracts?agency=Department%20of%20Defense&limit=5
GET /v1/fda/recalls?category=drug&classification=Class%20I&limit=5
GET /v1/federal-register/documents?type=RULE&limit=5
GET /v1/ats/jobs?provider=greenhouse&company=stripe&limit=5
```

- `GET /v1/sec/form4-transactions?cik=&accession=` — Structured SEC Form 4 XML parser (owner title, director/10% flags, transaction code P/S/A/M, shares, price per share, total USD value, post-tx shares, 10b5-1 plan flag).
