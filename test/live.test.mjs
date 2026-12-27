import assert from 'node:assert/strict';

const BASE_URL = (process.env.BASE_URL ?? 'http://127.0.0.1:8787').replace(/\/+$/, '');

async function testEndpoint(name, path, check) {
  const res = await fetch(`${BASE_URL}${path}`);
  const body = await res.json();
  assert.equal(res.status, 200, `${name} returned HTTP ${res.status}: ${JSON.stringify(body)}`);
  check(body, res);
  console.log(`PASS: ${name} (${body.count ?? 'ok'})`);
  return body;
}

async function run() {
  console.log(`Testing ${BASE_URL}`);

  await testEndpoint('Health', '/health', (b) => {
    assert.equal(b.ok, true);
    assert.equal(b.status, 'healthy');
  });

  const docsRes = await fetch(`${BASE_URL}/docs`);
  const docsHtml = await docsRes.text();
  assert.equal(docsRes.status, 200, `/docs returned HTTP ${docsRes.status}`);
  for (const needle of ['Try It Live', 'id="tryEndpoint"', 'data-copy="cfgClaude"', 'data-copy="cfgCursor"', 'data-copy="cfgGeneric"', 'mcp-remote']) {
    assert.ok(docsHtml.includes(needle), `/docs missing ${needle}`);
  }
  assert.ok(!/<script[^>]+src=/.test(docsHtml), '/docs must not load external scripts');
  console.log('PASS: /docs Try It Live explorer + MCP copy snippets');

  await testEndpoint('OpenAPI', '/openapi.json', (b) => {
    assert.equal(b.openapi, '3.1.0');
    assert.ok(b.paths['/v1/sec/form-d']);
    assert.ok(b.paths['/v1/sec/8k']);
    assert.ok(b.paths['/v1/sec/13f']);
    assert.ok(b.paths['/v1/usaspending/contracts']);
    assert.ok(b.paths['/v1/ats/jobs']);
    for (const p of ['/v1/fda/recalls', '/v1/federal-register/documents', '/v1/clinical-trials', '/v1/sec/insider-trades']) assert.ok(b.paths[p], `OpenAPI missing ${p}`);
    assert.equal(b.info.version, '1.4.0');
  });

  const mcpInitRes = await fetch(`${BASE_URL}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-03-26' },
    }),
  });
  assert.equal(mcpInitRes.status, 200);
  const mcpInit = await mcpInitRes.json();
  assert.equal(mcpInit.result.serverInfo.name, 'US Corporate & Gov Intel MCP');
  console.log('PASS: MCP initialize');

  const mcpToolsRes = await fetch(`${BASE_URL}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
  });
  assert.equal(mcpToolsRes.status, 200);
  const mcpTools = await mcpToolsRes.json();
  const toolNames = mcpTools.result.tools.map((t) => t.name);
  assert.equal(toolNames.length, 10);
  for (const n of ['search_fda_recalls', 'search_federal_register', 'search_clinical_trials', 'search_sec_insider_trades']) assert.ok(toolNames.includes(n), `Missing MCP tool ${n}`);
  console.log('PASS: MCP tools/list (10 tools:', mcpTools.result.tools.map((t) => t.name).join(', '), ')');

  const mcpCallRes = await fetch(`${BASE_URL}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'search_sec_8k', arguments: { limit: 2 } },
    }),
  });
  assert.equal(mcpCallRes.status, 200);
  const mcpCall = await mcpCallRes.json();
  assert.ok(!mcpCall.error, `MCP tools/call error: ${JSON.stringify(mcpCall.error)}`);
  assert.ok(Array.isArray(mcpCall.result?.content) && mcpCall.result.content.length > 0);
  const parsedMcp = JSON.parse(mcpCall.result.content[0].text);
  assert.ok(Array.isArray(parsedMcp.data) && parsedMcp.data.length > 0, 'MCP tools/call returned empty data');
  console.log('PASS: MCP tools/call search_sec_8k ->', parsedMcp.data.length, 'records, sample:', parsedMcp.data[0].companyName);

  const formD = await testEndpoint('SEC Form D', '/v1/sec/form-d?limit=2', (b, res) => {
    assert.equal(b.ok, true);
    assert.ok(Array.isArray(b.data) && b.data.length > 0, 'Expected non-empty Form D records');
    assert.ok(res.headers.get('x-ratelimit-limit'));
  });
  console.log('  Sample Form D:', formD.data[0].entityName, '| filed:', formD.data[0].filingDate, '| state:', formD.data[0].issuerState);

  const sec8k = await testEndpoint('SEC 8-K', '/v1/sec/8k?limit=3', (b) => {
    assert.equal(b.ok, true);
    assert.ok(Array.isArray(b.data) && b.data.length > 0, 'Expected non-empty 8-K records');
  });
  console.log('  Sample 8-K:', sec8k.data[0].companyName, '| filed:', sec8k.data[0].filingDate, '| items:', (sec8k.data[0].items || []).join(','));

  const sec13f = await testEndpoint('SEC 13F', '/v1/sec/13f?cik=0001067983&limit=3', (b) => {
    assert.equal(b.ok, true);
    assert.ok(Array.isArray(b.data) && b.data.length > 0, 'Expected non-empty 13F holdings');
  });
  console.log('  Sample 13F:', sec13f.data[0].managerName, '| holding:', sec13f.data[0].nameOfIssuer, '| valueUsd:', sec13f.data[0].valueUsd);

  const usa = await testEndpoint('USASpending', '/v1/usaspending/contracts?limit=3', (b) => {
    assert.equal(b.ok, true);
    assert.ok(Array.isArray(b.data) && b.data.length > 0, 'Expected non-empty USASpending awards');
  });
  console.log('  Sample USASpending:', usa.data[0].recipientName, '| amount:', usa.data[0].awardAmount, '| agency:', usa.data[0].awardingAgency);

  const ats = await testEndpoint('ATS Jobs', '/v1/ats/jobs?provider=greenhouse&company=stripe&limit=3', (b) => {
    assert.equal(b.ok, true);
    assert.ok(Array.isArray(b.data) && b.data.length > 0, 'Expected non-empty ATS jobs');
  });
  console.log('  Sample ATS Job:', ats.data[0].title, '| loc:', ats.data[0].location, '| provider:', ats.data[0].provider);

  for (const [name, path] of [['openFDA Recalls', '/v1/fda/recalls?category=drug&limit=3'], ['Federal Register', '/v1/federal-register/documents?type=RULE&limit=3']]) {
    await testEndpoint(name, path, (b, res) => {
      assert.equal(b.ok, true);
      assert.ok(Array.isArray(b.data) && b.data.length > 0, `Expected non-empty ${name} records`);
      assert.ok(['HIT', 'MISS'].includes(res.headers.get('x-cache')), `${name} missing X-Cache header`);
    });
  }

  const ct = await testEndpoint('Clinical Trials', '/v1/clinical-trials?condition=diabetes&status=RECRUITING&phase=PHASE3&limit=3', (b) => {
    assert.equal(b.ok, true);
    assert.ok(Array.isArray(b.data) && b.data.length > 0, 'Expected non-empty clinical trials');
    for (const r of b.data) {
      assert.match(r.nctId, /^NCT\d{8}$/);
      assert.equal(r.status, 'RECRUITING');
      assert.ok(r.phases.includes('PHASE3'), `phase filter leaked: ${r.phases}`);
    }
  });
  console.log('  Sample trial:', ct.data[0].nctId, '|', ct.data[0].title, '| sponsor:', ct.data[0].sponsor, '| phase:', ct.data[0].phase);

  const insider = await testEndpoint('SEC Form 4 Insider Trades', '/v1/sec/insider-trades?limit=5', (b) => {
    assert.equal(b.ok, true);
    assert.ok(Array.isArray(b.data) && b.data.length > 0, 'Expected non-empty Form 4 filings');
    for (const r of b.data) {
      assert.ok(r.filingDate && r.entityName && r.cik && r.accessionNumber && r.edgarUrl, 'Form 4 record missing fields');
      assert.ok(['4', '4/A'].includes(r.formType), `unexpected form ${r.formType}`);
    }
    const dates = b.data.map((r) => r.filingDate);
    assert.deepEqual(dates, [...dates].sort().reverse(), 'Form 4 results not sorted by filingDate desc');
  });
  console.log('  Sample Form 4:', insider.data[0].filingDate, '|', insider.data[0].entityName, '| owners:', insider.data[0].reportingOwners.map((o) => o.name).join('; '), '|', insider.data[0].edgarUrl);

  for (const [name, tool, args] of [['MCP clinical trials', 'search_clinical_trials', { condition: 'asthma', limit: 2 }], ['MCP insider trades', 'search_sec_insider_trades', { limit: 2 }]]) {
    const res = await fetch(`${BASE_URL}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: tool, arguments: args } }) });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(!body.error, `${name} error: ${JSON.stringify(body.error)}`);
    const parsed = JSON.parse(body.result.content[0].text);
    assert.ok(Array.isArray(parsed.data) && parsed.data.length > 0, `${name} returned empty data`);
    console.log(`PASS: ${name} ->`, parsed.data.length, 'records');
  }

  const badPhase = await fetch(`${BASE_URL}/v1/clinical-trials?phase=PHASE9`);
  assert.equal(badPhase.status, 400, 'invalid phase should be 400');
  console.log('PASS: invalid phase rejected with 400');


  const form4TxRes = await fetch(`${BASE_URL}/v1/sec/form4-transactions?cik=0001847367&accession=0002169876-26-000004`);
  assert.equal(form4TxRes.status, 200);
  const form4Tx = await form4TxRes.json();
  assert.equal(form4Tx.ok, true);
  assert.equal(form4Tx.source, 'sec-edgar-form-4-xml');
  assert.ok(form4Tx.count >= 1, 'Expected at least 1 Form 4 transaction');
  assert.ok(form4Tx.data[0].reportingOwnerName, 'Expected reportingOwnerName');
  assert.ok(form4Tx.data[0].transactionCode, 'Expected transactionCode');
  console.log(`PASS: SEC Form 4 XML Transactions (${form4Tx.count}) | owner: ${form4Tx.data[0].reportingOwnerName} | code: ${form4Tx.data[0].transactionCode} | shares: ${form4Tx.data[0].shares}`);

  const insEnrichedRes = await fetch(`${BASE_URL}/v1/sec/insider-trades?limit=2&includeTransactions=true`);
  assert.equal(insEnrichedRes.status, 200);
  const insEnriched = await insEnrichedRes.json();
  assert.equal(insEnriched.ok, true);
  assert.ok(Array.isArray(insEnriched.data[0].transactions), 'Expected inline transactions array');
  console.log(`PASS: SEC Insider Trades inline XML enrichment (${insEnriched.data[0].transactions.length} txs on first filing)`);

  const mcpForm4Res = await fetch(`${BASE_URL}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 99,
      method: 'tools/call',
      params: { name: 'get_sec_form4_transactions', arguments: { cik: '0001847367', accession: '0002169876-26-000004' } },
    }),
  });
  assert.equal(mcpForm4Res.status, 200);
  const mcpForm4 = await mcpForm4Res.json();
  const mcpForm4Data = JSON.parse(mcpForm4.result.content[0].text);
  assert.equal(mcpForm4Data.source, 'sec-edgar-form-4-xml');
  assert.ok(mcpForm4Data.data.length >= 1);
  console.log(`PASS: MCP get_sec_form4_transactions -> ${mcpForm4Data.data.length} parsed transactions`);

  console.log('All live checks passed.');
}

run().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});

