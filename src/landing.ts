const ENDPOINTS: Array<{ path: string; desc: string; example: string }> = [
  {
    path: '/v1/sec/form-d',
    desc: 'SEC Form D private placement & startup fundraising filings (offering size, amount sold, state, industry, executives).',
    example: '/v1/sec/form-d?state=CA&limit=5',
  },
  {
    path: '/v1/sec/8k',
    desc: 'SEC Form 8-K material events with tickers and human-readable item descriptions (M&A, leadership changes, earnings).',
    example: '/v1/sec/8k?items=5.02&limit=5',
  },
  {
    path: '/v1/sec/13f',
    desc: 'SEC Form 13F institutional holdings by manager CIK or manager name (CUSIP, USD value, shares).',
    example: '/v1/sec/13f?manager=berkshire&limit=10',
  },
  {
    path: '/v1/usaspending/contracts',
    desc: 'USASpending.gov federal contracts, grants, IDVs and loans by keyword, agency, state and dollar floor.',
    example: '/v1/usaspending/contracts?agency=Department%20of%20Defense&limit=5',
  },
  {
    path: '/v1/ats/jobs',
    desc: 'Live job postings from Greenhouse, Lever and Ashby boards with workplace type and compensation.',
    example: '/v1/ats/jobs?provider=greenhouse&company=stripe&limit=5',
  },
  {
    path: '/v1/fda/recalls',
    desc: 'Live openFDA drug, medical device, and food enforcement recall reports with severity classification and reason.',
    example: '/v1/fda/recalls?category=drug&classification=Class%20I&limit=5',
  },
  {
    path: '/v1/federal-register/documents',
    desc: 'Live US Federal Register final rules, proposed rules, agency notices, and executive orders.',
    example: '/v1/federal-register/documents?type=RULE&limit=5',
  },
];

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function renderLandingPage(baseUrl: string): string {
  const rows = ENDPOINTS.map(
    (e) => `<tr><td><a href="${esc(e.example)}"><code>GET ${esc(e.path)}</code></a></td><td>${esc(e.desc)}</td></tr>`,
  ).join('\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>US Corporate &amp; Gov Intel API</title>
<meta name="description" content="REST and MCP API for SEC Form D, 8-K and 13F filings, USASpending federal awards, and Greenhouse/Lever/Ashby job boards.">
<style>
  :root { color-scheme: light dark; }
  body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; margin: 0; line-height: 1.55; }
  main { max-width: 920px; margin: 0 auto; padding: 40px 20px 64px; }
  h1 { margin: 0 0 8px; font-size: 2rem; }
  .lead { font-size: 1.1rem; opacity: .85; }
  .links a { display: inline-block; margin: 6px 10px 6px 0; padding: 8px 14px; border: 1px solid #8884; border-radius: 8px; text-decoration: none; }
  table { border-collapse: collapse; width: 100%; margin-top: 12px; }
  td, th { border-bottom: 1px solid #8883; padding: 10px 8px; text-align: left; vertical-align: top; }
  code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .92em; }
  pre { background: #8881; padding: 12px; border-radius: 8px; overflow-x: auto; }
  footer { margin-top: 40px; font-size: .9rem; opacity: .7; }
</style>
</head>
<body>
<main>
  <h1>US Corporate &amp; Gov Intel API</h1>
  <p class="lead">Structured US corporate filings (SEC Form D, 8-K, 13F), USASpending federal awards, and live Greenhouse, Lever and Ashby job boards — as normalized JSON over REST, plus a Streamable HTTP MCP server for AI agents.</p>
  <p class="links">
    <a href="/openapi.json">OpenAPI 3.1 spec</a>
    <a href="/health">Health</a>
    <a href="/mcp">MCP server info</a>
    <a href="/.well-known/mcp/server-card.json">MCP server card</a>
    <a href="/?format=json">JSON index</a>
  </p>

  <h2>Endpoints</h2>
  <table>
    <thead><tr><th>Endpoint</th><th>Description</th></tr></thead>
    <tbody>
${rows}
    </tbody>
  </table>

  <h2>MCP (AI agents)</h2>
  <p>Connect any Streamable HTTP MCP client to <code>${esc(baseUrl)}/mcp</code>. Tools: <code>search_sec_form_d</code>, <code>search_sec_8k</code>, <code>get_sec_13f_holdings</code>, <code>search_usaspending_contracts</code>, <code>search_ats_jobs</code>, <code>search_fda_recalls</code>, <code>search_federal_register</code>.</p>
  <pre>curl -X POST ${esc(baseUrl)}/mcp \\
  -H 'Content-Type: application/json' \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'</pre>

  <h2>Example</h2>
  <pre>curl '${esc(baseUrl)}/v1/sec/form-d?state=NY&amp;limit=3'</pre>

  <footer>Data sources: SEC EDGAR, USASpending.gov, openFDA, Federal Register, and public Greenhouse/Lever/Ashby job boards. Not affiliated with the SEC or any ATS provider.</footer>
</main>
</body>
</html>
`;
}
