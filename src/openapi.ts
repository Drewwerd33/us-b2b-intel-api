export function buildOpenApiSpec(baseUrl: string) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'US Corporate & Gov Intel API',
      version: '1.4.0',
      description:
        'Unified REST and MCP API delivering structured US corporate filings (SEC Form D, 8-K, 13F), USASpending federal contracts & grants, openFDA recalls, Federal Register rules, and normalized Greenhouse/Lever/Ashby job board listings.',
      contact: {
        name: 'US B2B Intel API',
        email: 'contact@usb2bintel.dev',
      },
    },
    servers: [
      {
        url: baseUrl,
        description: 'Active deployment',
      },
    ],
    security: [{ RapidAPIProxySecret: [] }, { ApiKeyAuth: [] }, { BearerAuth: [] }],
    paths: {
      '/health': {
        get: {
          operationId: 'getHealth',
          summary: 'Health check',
          security: [],
          responses: {
            '200': {
              description: 'Service is healthy',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      ok: { type: 'boolean', const: true },
                      status: { type: 'string', example: 'healthy' },
                      service: { type: 'string', example: 'us-b2b-intel-api' },
                      version: { type: 'string', example: '1.0.0' },
                      timestamp: { type: 'string', format: 'date-time' },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/v1/sec/form-d': {
        get: {
          operationId: 'searchSecFormD',
          summary: 'Search SEC Form D private placement filings',
          description:
            'Queries SEC EDGAR EFTS for Form D / D/A filings and parses primary_doc.xml to return structured fundraising amounts, issuer address, industry group, and related persons.',
          parameters: [
            {
              name: 'q',
              in: 'query',
              description: 'Full-text search query (company name, keyword, or industry)',
              schema: { type: 'string' },
            },
            {
              name: 'startDate',
              in: 'query',
              description: 'Start filing date (YYYY-MM-DD). Defaults to 7 days ago UTC.',
              schema: { type: 'string', format: 'date' },
            },
            {
              name: 'endDate',
              in: 'query',
              description: 'End filing date (YYYY-MM-DD). Defaults to today UTC.',
              schema: { type: 'string', format: 'date' },
            },
            {
              name: 'state',
              in: 'query',
              description: 'Two-letter US state code filter (e.g. CA, NY, TX)',
              schema: { type: 'string' },
            },
            {
              name: 'minAmount',
              in: 'query',
              description: 'Minimum offering or amount sold in USD',
              schema: { type: 'number', minimum: 0 },
            },
            {
              name: 'limit',
              in: 'query',
              description: 'Maximum filings to return (default 5, max 25)',
              schema: { type: 'integer', minimum: 1, maximum: 25, default: 5 },
            },
          ],
          responses: {
            '200': {
              description: 'Normalized Form D filings',
              content: {
                'application/json': {
                  schema: successEnvelopeSchema('#/components/schemas/FormDRecord'),
                },
              },
            },
            '401': { $ref: '#/components/responses/Unauthorized' },
            '402': { $ref: '#/components/responses/PaymentRequired' },
            '429': { $ref: '#/components/responses/RateLimited' },
            '502': { $ref: '#/components/responses/UpstreamError' },
          },
        },
      },
      '/v1/sec/8k': {
        get: {
          operationId: 'searchSec8K',
          summary: 'Search SEC Form 8-K material event filings',
          description:
            'Queries SEC EDGAR EFTS for Form 8-K / 8-K/A current reports with normalized tickers, item codes, and human-readable item descriptions.',
          parameters: [
            {
              name: 'q',
              in: 'query',
              description: 'Full-text search query (e.g. acquisition, CEO, cybersecurity)',
              schema: { type: 'string' },
            },
            {
              name: 'startDate',
              in: 'query',
              description: 'Start filing date (YYYY-MM-DD)',
              schema: { type: 'string', format: 'date' },
            },
            {
              name: 'endDate',
              in: 'query',
              description: 'End filing date (YYYY-MM-DD)',
              schema: { type: 'string', format: 'date' },
            },
            {
              name: 'items',
              in: 'query',
              description: 'Comma-separated 8-K item codes (e.g. 1.01,5.02,1.05)',
              schema: { type: 'string' },
            },
            {
              name: 'cik',
              in: 'query',
              description: 'Optional SEC CIK number filter',
              schema: { type: 'string' },
            },
            {
              name: 'limit',
              in: 'query',
              description: 'Maximum filings to return (default 10, max 50)',
              schema: { type: 'integer', minimum: 1, maximum: 50, default: 10 },
            },
          ],
          responses: {
            '200': {
              description: 'Normalized Form 8-K filings',
              content: {
                'application/json': {
                  schema: successEnvelopeSchema('#/components/schemas/Sec8KRecord'),
                },
              },
            },
            '401': { $ref: '#/components/responses/Unauthorized' },
            '402': { $ref: '#/components/responses/PaymentRequired' },
            '429': { $ref: '#/components/responses/RateLimited' },
            '502': { $ref: '#/components/responses/UpstreamError' },
          },
        },
      },
      '/v1/sec/13f': {
        get: {
          operationId: 'getSec13FHoldings',
          summary: 'Fetch SEC Form 13F institutional holdings',
          description:
            'Resolves the latest 13F-HR filing by CIK or manager name and parses the information table XML into normalized equity holdings.',
          parameters: [
            {
              name: 'cik',
              in: 'query',
              description: 'Manager SEC CIK (e.g. 0001067983 for Berkshire Hathaway)',
              schema: { type: 'string' },
            },
            {
              name: 'manager',
              in: 'query',
              description: 'Manager name search when CIK is omitted',
              schema: { type: 'string' },
            },
            {
              name: 'minValueUsd',
              in: 'query',
              description: 'Minimum position value in USD',
              schema: { type: 'number', minimum: 0 },
            },
            {
              name: 'limit',
              in: 'query',
              description: 'Maximum holdings rows to return (default 15, max 100)',
              schema: { type: 'integer', minimum: 1, maximum: 100, default: 15 },
            },
          ],
          responses: {
            '200': {
              description: 'Normalized 13F holdings rows',
              content: {
                'application/json': {
                  schema: successEnvelopeSchema('#/components/schemas/Sec13FHoldingRecord'),
                },
              },
            },
            '400': { $ref: '#/components/responses/BadRequest' },
            '401': { $ref: '#/components/responses/Unauthorized' },
            '402': { $ref: '#/components/responses/PaymentRequired' },
            '404': { $ref: '#/components/responses/NotFound' },
            '429': { $ref: '#/components/responses/RateLimited' },
            '502': { $ref: '#/components/responses/UpstreamError' },
          },
        },
      },
      '/v1/usaspending/contracts': {
        get: {
          operationId: 'searchUsaSpendingContracts',
          summary: 'Search USASpending federal awards',
          description:
            'Queries the USASpending.gov v2 spending_by_award API for federal contracts, grants, IDVs, or loans sorted by award amount descending.',
          parameters: [
            {
              name: 'q',
              in: 'query',
              description: 'Comma-separated keyword search terms',
              schema: { type: 'string' },
            },
            {
              name: 'agency',
              in: 'query',
              description: 'Top-tier awarding agency name (e.g. Department of Defense)',
              schema: { type: 'string' },
            },
            {
              name: 'state',
              in: 'query',
              description: 'Two-letter US place-of-performance state code (e.g. VA, TX)',
              schema: { type: 'string' },
            },
            {
              name: 'minAmount',
              in: 'query',
              description: 'Minimum award amount in USD',
              schema: { type: 'number', minimum: 0 },
            },
            {
              name: 'startDate',
              in: 'query',
              description: 'Award start date lower bound (YYYY-MM-DD)',
              schema: { type: 'string', format: 'date' },
            },
            {
              name: 'endDate',
              in: 'query',
              description: 'Award end date upper bound (YYYY-MM-DD)',
              schema: { type: 'string', format: 'date' },
            },
            {
              name: 'awardType',
              in: 'query',
              description: 'Award group to query',
              schema: {
                type: 'string',
                enum: ['contracts', 'grants', 'idvs', 'loans'],
                default: 'contracts',
              },
            },
            {
              name: 'limit',
              in: 'query',
              description: 'Maximum awards to return (default 10, max 50)',
              schema: { type: 'integer', minimum: 1, maximum: 50, default: 10 },
            },
          ],
          responses: {
            '200': {
              description: 'Normalized federal award records',
              content: {
                'application/json': {
                  schema: successEnvelopeSchema('#/components/schemas/UsaSpendingAwardRecord'),
                },
              },
            },
            '400': { $ref: '#/components/responses/BadRequest' },
            '401': { $ref: '#/components/responses/Unauthorized' },
            '402': { $ref: '#/components/responses/PaymentRequired' },
            '429': { $ref: '#/components/responses/RateLimited' },
            '502': { $ref: '#/components/responses/UpstreamError' },
          },
        },
      },
      '/v1/ats/jobs': {
        get: {
          operationId: 'searchAtsJobs',
          summary: 'Search live company job boards (Greenhouse, Lever, Ashby)',
          description:
            'Fetches normalized job listings from Greenhouse, Lever, or Ashby public ATS APIs. If provider is omitted and company is supplied, tries greenhouse, lever, then ashby. Defaults to greenhouse/stripe when neither is provided.',
          parameters: [
            {
              name: 'provider',
              in: 'query',
              description: 'ATS provider name',
              schema: { type: 'string', enum: ['greenhouse', 'lever', 'ashby'] },
            },
            {
              name: 'company',
              in: 'query',
              description: 'ATS board slug (e.g. stripe, palantir, openai). Defaults to stripe.',
              schema: { type: 'string', default: 'stripe' },
            },
            {
              name: 'q',
              in: 'query',
              description: 'Filter keyword matched against title, department, team, location, and excerpt',
              schema: { type: 'string' },
            },
            {
              name: 'remoteOnly',
              in: 'query',
              description: 'When true, return only remote jobs',
              schema: { type: 'boolean', default: false },
            },
            {
              name: 'limit',
              in: 'query',
              description: 'Maximum jobs to return (default 20, max 100)',
              schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
            },
          ],
          responses: {
            '200': {
              description: 'Normalized ATS job postings',
              content: {
                'application/json': {
                  schema: successEnvelopeSchema('#/components/schemas/AtsJobRecord'),
                },
              },
            },
            '400': { $ref: '#/components/responses/BadRequest' },
            '401': { $ref: '#/components/responses/Unauthorized' },
            '402': { $ref: '#/components/responses/PaymentRequired' },
            '404': { $ref: '#/components/responses/NotFound' },
            '429': { $ref: '#/components/responses/RateLimited' },
            '502': { $ref: '#/components/responses/UpstreamError' },
          },
        },
      },
      '/v1/fda/recalls': {
        get: {
          operationId: 'searchFdaRecalls',
          summary: 'Search openFDA drug, medical device, and food recalls',
          description: 'Queries openFDA enforcement reports sorted by report date descending.',
          tags: ['Regulatory'],
          parameters: [
            { name: 'category', in: 'query', schema: { type: 'string', enum: ['drug', 'device', 'food'], default: 'drug' } },
            { name: 'q', in: 'query', schema: { type: 'string' }, description: 'Keyword search across reason, product, and recalling firm' },
            { name: 'classification', in: 'query', schema: { type: 'string', enum: ['Class I', 'Class II', 'Class III'] } },
            { name: 'status', in: 'query', schema: { type: 'string', enum: ['Ongoing', 'Completed', 'Terminated'] } },
            { name: 'state', in: 'query', schema: { type: 'string' }, description: '2-letter US state code' },
            { name: 'startDate', in: 'query', schema: { type: 'string', format: 'date' } },
            { name: 'endDate', in: 'query', schema: { type: 'string', format: 'date' } },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 10 } },
          ],
          responses: {
            '200': { description: 'FDA enforcement recalls', content: { 'application/json': { schema: { type: 'object' } } } },
            '400': { $ref: '#/components/responses/BadRequest' },
            '429': { $ref: '#/components/responses/RateLimited' },
            '502': { $ref: '#/components/responses/UpstreamError' },
          },
        },
      },
      '/v1/federal-register/documents': {
        get: {
          operationId: 'searchFederalRegister',
          summary: 'Search US Federal Register rules, proposed rules, and notices',
          description: 'Queries federalregister.gov for recent final rules, proposed rules, notices, and presidential documents.',
          tags: ['Regulatory'],
          parameters: [
            { name: 'q', in: 'query', schema: { type: 'string' }, description: 'Keyword search query' },
            { name: 'type', in: 'query', schema: { type: 'string', enum: ['RULE', 'PRORULE', 'NOTICE', 'PRESDOCU'] } },
            { name: 'agency', in: 'query', schema: { type: 'string' }, description: 'Comma-separated agency slugs' },
            { name: 'significant', in: 'query', schema: { type: 'boolean' } },
            { name: 'startDate', in: 'query', schema: { type: 'string', format: 'date' } },
            { name: 'endDate', in: 'query', schema: { type: 'string', format: 'date' } },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 10 } },
          ],
          responses: {
            '200': { description: 'Federal Register documents', content: { 'application/json': { schema: { type: 'object' } } } },
            '400': { $ref: '#/components/responses/BadRequest' },
            '429': { $ref: '#/components/responses/RateLimited' },
            '502': { $ref: '#/components/responses/UpstreamError' },
          },
        },
      },
      '/v1/clinical-trials': {
        get: {
          operationId: 'searchClinicalTrials',
          summary: 'Search ClinicalTrials.gov studies',
          description: 'Queries the ClinicalTrials.gov v2 API for studies by keyword, condition, sponsor, recruitment status, and phase, sorted by most recently updated.',
          tags: ['Healthcare'],
          parameters: [
            { name: 'q', in: 'query', schema: { type: 'string' }, description: 'General keyword search' },
            { name: 'condition', in: 'query', schema: { type: 'string' }, description: 'Condition or disease' },
            { name: 'sponsor', in: 'query', schema: { type: 'string' }, description: 'Sponsor or collaborator name' },
            { name: 'status', in: 'query', schema: { type: 'string' }, description: 'Comma-separated status values, e.g. RECRUITING,COMPLETED' },
            { name: 'phase', in: 'query', schema: { type: 'string' }, description: 'Comma-separated phases: EARLY_PHASE1, PHASE1, PHASE2, PHASE3, PHASE4, NA' },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 10 } },
          ],
          responses: {
            '200': { description: 'Normalized clinical trial records', content: { 'application/json': { schema: { type: 'object' } } } },
            '400': { $ref: '#/components/responses/BadRequest' },
            '429': { $ref: '#/components/responses/RateLimited' },
            '502': { $ref: '#/components/responses/UpstreamError' },
          },
        },
      },
      '/v1/sec/form4-transactions': {
        get: {
          operationId: 'getSecForm4Transactions',
          summary: 'Parse structured SEC Form 4 XML insider buy/sell transactions',
          description:
            'Fetches and parses the raw SEC EDGAR Form 4 XML document for a given CIK and accession number into structured insider transactions (owner name, officer title, director/10% owner flags, transaction code P/S/A/M, shares, price per share, total USD value, post-transaction shares, 10b5-1 flag).',
          tags: ['SEC Filings'],
          parameters: [
            { name: 'cik', in: 'query', required: true, schema: { type: 'string' }, description: 'Issuer SEC CIK (e.g., 0001847367)' },
            { name: 'accession', in: 'query', required: true, schema: { type: 'string' }, description: 'SEC accession number (e.g., 0002169876-26-000004)' },
            { name: 'xmlUrl', in: 'query', required: false, schema: { type: 'string' }, description: 'Optional direct Form 4 XML URL' },
          ],
          responses: {
            '200': { description: 'Parsed Form 4 insider transactions' },
            '400': { description: 'Missing or invalid cik/accession' },
          },
        },
      },
      '/v1/sec/insider-trades': {
        get: {
          operationId: 'searchSecInsiderTrades',
          summary: 'Search SEC Form 4 insider filings',
          description: 'Queries SEC EDGAR full-text search for Form 4 insider filings, defaulting to the last 30 days (UTC) and sorted by filing date descending.',
          tags: ['SEC'],
          parameters: [
            { name: 'q', in: 'query', schema: { type: 'string' }, description: 'Full-text keyword (issuer, ticker, insider)' },
            { name: 'cik', in: 'query', schema: { type: 'string' }, description: 'Issuer or reporting owner CIK' },
            { name: 'startDate', in: 'query', schema: { type: 'string', format: 'date' } },
            { name: 'endDate', in: 'query', schema: { type: 'string', format: 'date' } },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 10 } },
          ],
          responses: {
            '200': { description: 'Normalized Form 4 filing records', content: { 'application/json': { schema: { type: 'object' } } } },
            '400': { $ref: '#/components/responses/BadRequest' },
            '429': { $ref: '#/components/responses/RateLimited' },
            '502': { $ref: '#/components/responses/UpstreamError' },
          },
        },
      },
    },
    components: {
      securitySchemes: {
        RapidAPIProxySecret: {
          type: 'apiKey',
          in: 'header',
          name: 'X-RapidAPI-Proxy-Secret',
          description: 'Shared secret forwarded by RapidAPI proxy.',
        },
        ApiKeyAuth: {
          type: 'apiKey',
          in: 'header',
          name: 'X-API-Key',
          description: 'Direct API key configured via API_KEYS secret.',
        },
        BearerAuth: {
          type: 'http',
          scheme: 'bearer',
          description: 'Bearer API key configured via API_KEYS secret.',
        },
      },
      responses: {
        BadRequest: errorResponse('Invalid query parameter'),
        Unauthorized: errorResponse('Missing or invalid API key'),
        PaymentRequired: errorResponse('Payment required (x402)'),
        NotFound: errorResponse('Resource not found'),
        RateLimited: errorResponse('Rate limit exceeded'),
        UpstreamError: errorResponse('Upstream provider error'),
      },
      schemas: {
        ApiError: {
          type: 'object',
          required: ['ok', 'error', 'status'],
          properties: {
            ok: { type: 'boolean', const: false },
            error: { type: 'string' },
            status: { type: 'integer' },
          },
        },
        RelatedPerson: {
          type: 'object',
          properties: {
            firstName: { type: 'string' },
            middleName: { type: ['string', 'null'] },
            lastName: { type: 'string' },
            fullName: { type: 'string' },
            relationships: { type: 'array', items: { type: 'string' } },
            city: { type: ['string', 'null'] },
            state: { type: ['string', 'null'] },
          },
        },
        IssuerAddress: {
          type: 'object',
          properties: {
            street1: { type: ['string', 'null'] },
            street2: { type: ['string', 'null'] },
            city: { type: ['string', 'null'] },
            state: { type: ['string', 'null'] },
            stateDescription: { type: ['string', 'null'] },
            zipCode: { type: ['string', 'null'] },
          },
        },
        FormDRecord: {
          type: 'object',
          properties: {
            entityName: { type: 'string' },
            cik: { type: 'string' },
            accessionNumber: { type: 'string' },
            formType: { type: 'string' },
            isAmendment: { type: 'boolean' },
            filingDate: { type: 'string' },
            dateOfFirstSale: { type: ['string', 'null'] },
            entityType: { type: ['string', 'null'] },
            yearOfIncorporation: { type: ['string', 'null'] },
            jurisdictionOfInc: { type: ['string', 'null'] },
            industryGroupType: { type: ['string', 'null'] },
            revenueRange: { type: ['string', 'null'] },
            totalOfferingAmountRaw: { type: ['string', 'null'] },
            totalOfferingAmountUsd: { type: ['number', 'null'] },
            totalAmountSoldUsd: { type: ['number', 'null'] },
            totalRemainingUsd: { type: ['number', 'null'] },
            minimumInvestmentUsd: { type: ['number', 'null'] },
            totalInvestors: { type: ['number', 'null'] },
            hasNonAccreditedInvestors: { type: ['boolean', 'null'] },
            federalExemptions: { type: 'array', items: { type: 'string' } },
            issuerAddress: { $ref: '#/components/schemas/IssuerAddress' },
            issuerCity: { type: ['string', 'null'] },
            issuerState: { type: ['string', 'null'] },
            issuerPhone: { type: ['string', 'null'] },
            relatedPersons: {
              type: 'array',
              items: { $ref: '#/components/schemas/RelatedPerson' },
            },
            signerName: { type: ['string', 'null'] },
            signerTitle: { type: ['string', 'null'] },
            filingUrl: { type: 'string', format: 'uri' },
            xmlUrl: { type: 'string', format: 'uri' },
          },
        },
        Sec8KRecord: {
          type: 'object',
          properties: {
            companyName: { type: 'string' },
            tickers: { type: 'array', items: { type: 'string' } },
            cik: { type: 'string' },
            accessionNumber: { type: 'string' },
            formType: { type: 'string' },
            filingDate: { type: 'string' },
            periodOfReport: { type: ['string', 'null'] },
            items: { type: 'array', items: { type: 'string' } },
            itemDescriptions: { type: 'array', items: { type: 'string' } },
            sic: { type: ['string', 'null'] },
            stateOfIncorp: { type: ['string', 'null'] },
            filingUrl: { type: 'string', format: 'uri' },
          },
        },
        Sec13FHoldingRecord: {
          type: 'object',
          properties: {
            nameOfIssuer: { type: 'string' },
            titleOfClass: { type: ['string', 'null'] },
            cusip: { type: 'string' },
            valueUsd: { type: 'number' },
            valueUsdThousands: { type: 'number' },
            shares: { type: 'number' },
            shareType: { type: ['string', 'null'] },
            putCall: { type: ['string', 'null'] },
            investmentDiscretion: { type: ['string', 'null'] },
            votingSole: { type: 'number' },
            votingShared: { type: 'number' },
            votingNone: { type: 'number' },
            filingDate: { type: 'string' },
            periodOfReport: { type: ['string', 'null'] },
            managerName: { type: 'string' },
            cik: { type: 'string' },
            accessionNumber: { type: 'string' },
            filingUrl: { type: 'string', format: 'uri' },
          },
        },
        UsaSpendingAwardRecord: {
          type: 'object',
          properties: {
            awardId: { type: 'string' },
            generatedInternalId: { type: 'string' },
            recipientName: { type: 'string' },
            recipientUei: { type: ['string', 'null'] },
            awardAmount: { type: 'number' },
            totalOutlays: { type: 'number' },
            awardingAgency: { type: 'string' },
            awardingSubAgency: { type: ['string', 'null'] },
            awardType: { type: 'string' },
            description: { type: 'string' },
            startDate: { type: ['string', 'null'] },
            endDate: { type: ['string', 'null'] },
            placeOfPerformanceState: { type: ['string', 'null'] },
            placeOfPerformanceCountry: { type: ['string', 'null'] },
            naicsCode: { type: ['string', 'null'] },
            pscCode: { type: ['string', 'null'] },
            awardUrl: { type: 'string', format: 'uri' },
          },
        },
        AtsJobRecord: {
          type: 'object',
          properties: {
            jobId: { type: 'string' },
            ats: { type: 'string', enum: ['greenhouse', 'lever', 'ashby'] },
            company: { type: 'string' },
            title: { type: 'string' },
            department: { type: ['string', 'null'] },
            team: { type: ['string', 'null'] },
            location: { type: ['string', 'null'] },
            workplaceType: { type: 'string', enum: ['remote', 'hybrid', 'onsite', 'unspecified'] },
            employmentType: { type: ['string', 'null'] },
            salaryMin: { type: ['number', 'null'] },
            salaryMax: { type: ['number', 'null'] },
            salaryCurrency: { type: ['string', 'null'] },
            compensationSummary: { type: ['string', 'null'] },
            applyUrl: { type: 'string', format: 'uri' },
            postedAt: { type: ['string', 'null'] },
            descriptionExcerpt: { type: 'string' },
          },
        },
      },
    },
  };
}

function successEnvelopeSchema(itemRef: string) {
  return {
    type: 'object',
    required: ['ok', 'source', 'count', 'latencyMs', 'data'],
    properties: {
      ok: { type: 'boolean', const: true },
      source: { type: 'string' },
      count: { type: 'integer' },
      latencyMs: { type: 'number' },
      data: {
        type: 'array',
        items: { $ref: itemRef },
      },
    },
  };
}

function errorResponse(description: string) {
  return {
    description,
    content: {
      'application/json': {
        schema: { $ref: '#/components/schemas/ApiError' },
      },
    },
  };
}
