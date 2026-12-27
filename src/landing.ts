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
  {
    path: '/v1/clinical-trials',
    desc: 'ClinicalTrials.gov studies by keyword, condition, sponsor, status and phase (NCT ID, sponsor, phase, enrollment, dates).',
    example: '/v1/clinical-trials?condition=diabetes&status=RECRUITING&phase=PHASE3&limit=5',
  },
  {
    path: '/v1/sec/insider-trades',
    desc: 'SEC EDGAR Form 4 insider filings from the last 30 days by keyword or CIK (issuer, reporting owners, accession, EDGAR link).',
    example: '/v1/sec/insider-trades?q=Apple&limit=5',
  },
];

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function renderLandingPage(baseUrl: string): string {
  const rows = ENDPOINTS.map(
    (e) =>
      '<tr><td><a href="' + esc(e.example) + '"><code>GET ' + esc(e.path) + '</code></a></td><td>' + esc(e.desc) +
      '</td><td><button type="button" class="mini" data-try="' + esc(e.example) + '">Try</button></td></tr>',
  ).join('\n');
  const options = ENDPOINTS.map(
    (e) => '<option value="' + esc(e.example) + '">GET ' + esc(e.path) + '</option>',
  ).join('\n');
  const base = esc(baseUrl);
  const mcpUrl = base + '/mcp';

  const claudeCfg = JSON.stringify(
    { mcpServers: { 'us-b2b-intel': { command: 'npx', args: ['-y', 'mcp-remote', baseUrl + '/mcp'] } } },
    null,
    2,
  );
  const cursorCfg = JSON.stringify({ mcpServers: { 'us-b2b-intel': { url: baseUrl + '/mcp' } } }, null, 2);
  const genericCfg = JSON.stringify(
    { mcpServers: { 'us-b2b-intel': { type: 'streamable-http', url: baseUrl + '/mcp' } } },
    null,
    2,
  );

  // Inline vanilla JS, kept free of template literals and backslash escapes so it survives embedding.
  const script = [
    '(function () {',
    '  var sel = document.getElementById("tryEndpoint");',
    '  var q = document.getElementById("tryQuery");',
    '  var btn = document.getElementById("tryRun");',
    '  var meta = document.getElementById("tryMeta");',
    '  var out = document.getElementById("tryOut");',
    '  function syncFromSelect() { q.value = sel.value; }',
    '  sel.addEventListener("change", syncFromSelect);',
    '  syncFromSelect();',
    '  Array.prototype.forEach.call(document.querySelectorAll("[data-try]"), function (b) {',
    '    b.addEventListener("click", function () {',
    '      var ex = b.getAttribute("data-try");',
    '      sel.value = ex; q.value = ex;',
    '      document.getElementById("try").scrollIntoView({ behavior: "smooth" });',
    '      run();',
    '    });',
    '  });',
    '  function badge(label, value, cls) {',
    '    var s = document.createElement("span");',
    '    s.className = "badge " + (cls || "");',
    '    s.textContent = label + ": " + value;',
    '    return s;',
    '  }',
    '  function run() {',
    '    var path = (q.value || sel.value || "").trim();',
    '    if (path.charAt(0) !== "/") path = "/" + path;',
    '    if (path.indexOf("/v1/") !== 0) { meta.textContent = "Only /v1/ endpoints can be tried here."; return; }',
    '    btn.disabled = true; meta.textContent = "Loading..."; out.textContent = "";',
    '    var t0 = performance.now();',
    '    fetch(path, { headers: { Accept: "application/json" } }).then(function (res) {',
    '      return res.text().then(function (text) {',
    '        var ms = Math.round(performance.now() - t0);',
    '        var pretty = text;',
    '        var count = null;',
    '        try { var j = JSON.parse(text); pretty = JSON.stringify(j, null, 2); if (j && typeof j.count === "number") count = j.count; } catch (e) {}',
    '        meta.textContent = "";',
    '        meta.appendChild(badge("HTTP", res.status, res.ok ? "ok" : "bad"));',
    '        meta.appendChild(badge("Round trip", ms + " ms"));',
    '        var xc = res.headers.get("X-Cache");',
    '        meta.appendChild(badge("X-Cache", xc || "n/a", xc === "HIT" ? "ok" : ""));',
    '        if (count !== null) meta.appendChild(badge("Records", count));',
    '        var cc = res.headers.get("Cache-Control");',
    '        if (cc) meta.appendChild(badge("Cache-Control", cc));',
    '        out.textContent = pretty;',
    '      });',
    '    }).catch(function (err) {',
    '      meta.textContent = "Request failed: " + err;',
    '    }).then(function () { btn.disabled = false; });',
    '  }',
    '  btn.addEventListener("click", run);',
    '  q.addEventListener("keydown", function (e) { if (e.key === "Enter") run(); });',
    '  function fallbackCopy(text) {',
    '    var ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select();',
    '    try { document.execCommand("copy"); } catch (e) {}',
    '    document.body.removeChild(ta);',
    '  }',
    '  Array.prototype.forEach.call(document.querySelectorAll("[data-copy]"), function (b) {',
    '    b.addEventListener("click", function () {',
    '      var el = document.getElementById(b.getAttribute("data-copy"));',
    '      var text = el ? el.textContent : "";',
    '      var done = function () { var old = b.textContent; b.textContent = "Copied!"; setTimeout(function () { b.textContent = old; }, 1500); };',
    '      if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); }); }',
    '      else { fallbackCopy(text); done(); }',
    '    });',
    '  });',
    '})();',
  ].join('\n');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>US Corporate &amp; Gov Intel API</title>
<meta name="description" content="REST and MCP API for SEC Form D, 8-K and 13F filings, USASpending federal awards, openFDA recalls, Federal Register documents, ClinicalTrials.gov studies, SEC Form 4 insider filings, and Greenhouse/Lever/Ashby job boards.">
<style>
  :root { color-scheme: light dark; }
  body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; margin: 0; line-height: 1.55; }
  main { max-width: 960px; margin: 0 auto; padding: 40px 20px 64px; }
  h1 { margin: 0 0 8px; font-size: 2rem; }
  .lead { font-size: 1.1rem; opacity: .85; }
  .links a { display: inline-block; margin: 6px 10px 6px 0; padding: 8px 14px; border: 1px solid #8884; border-radius: 8px; text-decoration: none; }
  table { border-collapse: collapse; width: 100%; margin-top: 12px; }
  td, th { border-bottom: 1px solid #8883; padding: 10px 8px; text-align: left; vertical-align: top; }
  code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .92em; }
  pre { background: #8881; padding: 12px; border-radius: 8px; overflow-x: auto; margin: 0; }
  footer { margin-top: 40px; font-size: .9rem; opacity: .7; }
  button { font: inherit; cursor: pointer; border: 1px solid #8886; background: transparent; color: inherit; border-radius: 8px; padding: 6px 12px; }
  button.primary { background: #2563eb; border-color: #2563eb; color: #fff; font-weight: 600; }
  button.mini { padding: 2px 10px; font-size: .85em; }
  button:disabled { opacity: .6; cursor: progress; }
  .panel { border: 1px solid #8884; border-radius: 12px; padding: 16px; margin-top: 12px; }
  .try-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  .try-row select, .try-row input { font: inherit; padding: 7px 10px; border: 1px solid #8886; border-radius: 8px; background: transparent; color: inherit; }
  .try-row input { flex: 1 1 320px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .92em; }
  #tryMeta { display: flex; gap: 8px; flex-wrap: wrap; margin: 12px 0 8px; font-size: .9em; min-height: 1.4em; }
  .badge { border: 1px solid #8885; border-radius: 999px; padding: 2px 10px; }
  .badge.ok { border-color: #16a34a; color: #16a34a; }
  .badge.bad { border-color: #dc2626; color: #dc2626; }
  #tryOut { max-height: 460px; overflow: auto; white-space: pre; }
  .cfg-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin: 14px 0 6px; }
  .cfg-head h3 { margin: 0; font-size: 1rem; }
  .hint { font-size: .9em; opacity: .75; margin: 4px 0 0; }
</style>
</head>
<body>
<main>
  <h1>US Corporate &amp; Gov Intel API</h1>
  <p class="lead">Structured US corporate filings (SEC Form D, 8-K, 13F), USASpending federal awards, openFDA recalls, Federal Register rules and notices, ClinicalTrials.gov studies, SEC Form 4 insider filings, and live Greenhouse, Lever and Ashby job boards — as normalized JSON over REST, plus a Streamable HTTP MCP server for AI agents. Responses are cached at Cloudflare's edge for 5 minutes.</p>
  <p class="links">
    <a href="#try">Try it live</a>
    <a href="#mcp-config">MCP setup</a>
    <a href="/openapi.json">OpenAPI 3.1 spec</a>
    <a href="/health">Health</a>
    <a href="/mcp">MCP server info</a>
    <a href="/.well-known/mcp/server-card.json">MCP server card</a>
    <a href="/?format=json">JSON index</a>
  </p>

  <h2>Endpoints</h2>
  <table>
    <thead><tr><th>Endpoint</th><th>Description</th><th></th></tr></thead>
    <tbody>
${rows}
    </tbody>
  </table>

  <h2 id="try">Try It Live</h2>
  <p>Pick any of the 7 endpoints, edit the sample query, and run it against this live Worker. You'll see the formatted JSON, HTTP status, round-trip latency, and the <code>X-Cache</code> header (<code>MISS</code> on the first call, <code>HIT</code> when served from the edge cache).</p>
  <div class="panel">
    <div class="try-row">
      <select id="tryEndpoint" aria-label="Endpoint">
${options}
      </select>
      <input id="tryQuery" type="text" spellcheck="false" aria-label="Request path and query">
      <button type="button" id="tryRun" class="primary">Send request</button>
    </div>
    <div id="tryMeta" aria-live="polite"></div>
    <pre id="tryOut">Response JSON will appear here.</pre>
  </div>

  <h2>MCP (AI agents)</h2>
  <p>Connect any Streamable HTTP MCP client to <code>${mcpUrl}</code>. Tools: <code>search_sec_form_d</code>, <code>search_sec_8k</code>, <code>get_sec_13f_holdings</code>, <code>search_usaspending_contracts</code>, <code>search_ats_jobs</code>, <code>search_fda_recalls</code>, <code>search_federal_register</code>, <code>search_clinical_trials</code>, <code>search_sec_insider_trades</code>.</p>
  <pre>curl -X POST ${mcpUrl} \\
  -H 'Content-Type: application/json' \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'</pre>

  <h3 id="mcp-config">Copy-paste MCP setup</h3>

  <div class="cfg">
    <div class="cfg-head"><h3>Claude Desktop</h3><button type="button" data-copy="cfgClaude">Copy</button></div>
    <pre id="cfgClaude">${esc(claudeCfg)}</pre>
    <p class="hint">Add to <code>claude_desktop_config.json</code> (Settings &rarr; Developer &rarr; Edit Config). Uses the <code>mcp-remote</code> bridge, which needs Node.js installed. Restart Claude Desktop afterwards.</p>
  </div>

  <div class="cfg">
    <div class="cfg-head"><h3>Cursor</h3><button type="button" data-copy="cfgCursor">Copy</button></div>
    <pre id="cfgCursor">${esc(cursorCfg)}</pre>
    <p class="hint">Add to <code>~/.cursor/mcp.json</code> (global) or <code>.cursor/mcp.json</code> (project).</p>
  </div>

  <div class="cfg">
    <div class="cfg-head"><h3>Generic Streamable HTTP MCP client</h3><button type="button" data-copy="cfgGeneric">Copy</button></div>
    <pre id="cfgGeneric">${esc(genericCfg)}</pre>
    <p class="hint">For clients that accept a remote URL directly, use <code>${mcpUrl}</code> with transport <code>streamable-http</code>. No API key required.</p>
  </div>

  <h2>Example</h2>
  <pre>curl '${base}/v1/sec/form-d?state=NY&amp;limit=3'</pre>

  <footer>Data sources: SEC EDGAR, USASpending.gov, openFDA, Federal Register, ClinicalTrials.gov, and public Greenhouse/Lever/Ashby job boards. Not affiliated with the SEC or any ATS provider. v1.4.0</footer>
</main>
<script>
${script}
</script>
</body>
</html>
`;
}
