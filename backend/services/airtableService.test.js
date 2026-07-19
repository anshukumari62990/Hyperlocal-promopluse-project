const assert = require('assert');
const airtableService = require('./airtableService');
const https = require('https');

// Simple test framework
const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

// Mocking https.request
let mockResponses = [];
let requestHistory = [];
const originalRequest = https.request;

function setupMock(responses) {
  mockResponses = [...responses];
  requestHistory = [];
  
  https.request = (url, options, callback) => {
    requestHistory.push({ url, options });
    
    const nextResponse = mockResponses.shift();
    if (!nextResponse) {
      throw new Error('No mock response configured for this request');
    }

    const mockRes = {
      statusCode: nextResponse.statusCode || 200,
      statusMessage: nextResponse.statusMessage || 'OK',
      on: (event, handler) => {
        if (event === 'data') {
          handler(JSON.stringify(nextResponse.body || {}));
        }
        if (event === 'end') {
          handler();
        }
      }
    };

    // Return a mock request object
    return {
      on: (event, handler) => {},
      write: (data) => {},
      end: () => {
        // Trigger the callback with mock response
        callback(mockRes);
      }
    };
  };
}

function restoreMock() {
  https.request = originalRequest;
}

// ----------------------------------------------------
// TEST CASES
// ----------------------------------------------------

test('fetchAudienceRecords should throw error when configuration is missing', async () => {
  try {
    await airtableService.fetchAudienceRecords({ apiKey: null });
    assert.fail('Should have failed due to missing API key');
  } catch (error) {
    assert.ok(error.message.includes('API key (or Personal Access Token) is not configured'));
  }
});

test('fetchAudienceRecords fetches all records in a single page', async () => {
  const mockApiResponse = {
    records: [
      { id: 'rec1', createdTime: '2026-01-01', fields: { Name: 'Alice', Phone: '123' } },
      { id: 'rec2', createdTime: '2026-01-02', fields: { Name: 'Bob', Phone: '456' } }
    ]
  };

  setupMock([{ statusCode: 200, body: mockApiResponse }]);

  const records = await airtableService.fetchAudienceRecords({
    apiKey: 'test-api-key',
    baseId: 'test-base-id',
    tableName: 'AudienceTable'
  });

  // Verification
  assert.strictEqual(records.length, 2);
  assert.strictEqual(records[0].id, 'rec1');
  assert.strictEqual(records[0].Name, 'Alice');
  assert.strictEqual(records[0].Phone, '123');
  assert.strictEqual(records[0].fields.Name, 'Alice'); // Nested fields still exist
  assert.strictEqual(records[1].id, 'rec2');
  assert.strictEqual(records[1].Name, 'Bob');

  // Verify request URL
  assert.strictEqual(requestHistory.length, 1);
  assert.ok(requestHistory[0].url.includes('https://api.airtable.com/v0/test-base-id/AudienceTable'));
  assert.ok(requestHistory[0].url.includes('pageSize=100'));
  
  // Verify authorization header
  assert.strictEqual(requestHistory[0].options.headers['Authorization'], 'Bearer test-api-key');

  restoreMock();
});

test('fetchAudienceRecords handles pagination when offset is returned', async () => {
  const page1Response = {
    records: [
      { id: 'rec1', createdTime: '2026-01-01', fields: { Name: 'Alice' } }
    ],
    offset: 'offset-page-2'
  };

  const page2Response = {
    records: [
      { id: 'rec2', createdTime: '2026-01-02', fields: { Name: 'Bob' } }
    ]
    // No offset on last page
  };

  setupMock([
    { statusCode: 200, body: page1Response },
    { statusCode: 200, body: page2Response }
  ]);

  const records = await airtableService.fetchAudienceRecords({
    apiKey: 'test-api-key',
    baseId: 'test-base-id',
    tableName: 'AudienceTable',
    pageSize: 1
  });

  // Verification
  assert.strictEqual(records.length, 2);
  assert.strictEqual(records[0].id, 'rec1');
  assert.strictEqual(records[1].id, 'rec2');
  
  // Verify two requests were made
  assert.strictEqual(requestHistory.length, 2);
  assert.ok(requestHistory[0].url.includes('pageSize=1'));
  assert.ok(!requestHistory[0].url.includes('offset=')); // First page has no offset parameter
  
  assert.ok(requestHistory[1].url.includes('pageSize=1'));
  assert.ok(requestHistory[1].url.includes('offset=offset-page-2')); // Second page request includes offset

  restoreMock();
});

test('fetchAudienceRecords handles HTTP errors gracefully', async () => {
  setupMock([
    { statusCode: 404, statusMessage: 'Not Found', body: { error: 'TABLE_NOT_FOUND' } }
  ]);

  try {
    await airtableService.fetchAudienceRecords({
      apiKey: 'test-api-key',
      baseId: 'test-base-id',
      tableName: 'NonExistentTable'
    });
    assert.fail('Should have failed due to HTTP 404');
  } catch (error) {
    assert.ok(error.message.includes('Airtable API request failed with status 404'));
  }

  restoreMock();
});

test('fetchAudienceRecords supports view option in query parameters', async () => {
  const mockApiResponse = {
    records: [
      { id: 'recView1', createdTime: '2026-01-01', fields: { Name: 'Alice' } }
    ]
  };

  setupMock([{ statusCode: 200, body: mockApiResponse }]);

  await airtableService.fetchAudienceRecords({
    apiKey: 'test-api-key',
    baseId: 'test-base-id',
    tableName: 'AudienceTable',
    view: 'Feedback Dashboard'
  });

  // Verify the view parameter is in the request URL
  assert.strictEqual(requestHistory.length, 1);
  assert.ok(requestHistory[0].url.includes('view=Feedback+Dashboard') || requestHistory[0].url.includes('view=Feedback%20Dashboard'));

  restoreMock();
});

test('mapFormDataToAirtable should correctly map and sanitize raw inputs', () => {
  const rawInput = {
    name: '  Anshu Kumari  ',
    phone: ' +91-987-654-3210 ',
    language: ' Tamil ',
    neighborhood: ' Coimbatore South ',
    status: ' VIP ',
    feedback: 'Amazing products'
  };

  const mapped = airtableService.mapFormDataToAirtable(rawInput);

  assert.strictEqual(mapped.Name, 'Anshu Kumari');
  assert.strictEqual(mapped.Phone, '+919876543210'); // digits and plus only
  assert.strictEqual(mapped.Language, 'Tamil');
  assert.strictEqual(mapped.Neighborhood, 'Coimbatore South');
  assert.strictEqual(mapped.Status, 'VIP');
  assert.strictEqual(mapped.Notes, 'Amazing products');
  assert.ok(mapped.LastInteraction);
});

test('upsertAudienceRecord should perform PATCH update if searchField duplicate exists', async () => {
  const fields = { Name: 'Alice', Phone: '12345' };
  
  // 1st request: GET search lookup returning existing record
  // 2nd request: PATCH update request
  setupMock([
    {
      statusCode: 200,
      body: {
        records: [
          { id: 'recDup123', fields: { Name: 'Old Name', Phone: '12345' } }
        ]
      }
    },
    {
      statusCode: 200,
      body: { id: 'recDup123', fields: { Name: 'Alice', Phone: '12345' } }
    }
  ]);

  const result = await airtableService.upsertAudienceRecord(fields, {
    apiKey: 'test-key',
    baseId: 'test-base',
    tableName: 'TestTable',
    searchField: 'Phone'
  });

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.action, 'UPDATE');
  assert.strictEqual(result.recordId, 'recDup123');

  // Verify API requests
  assert.strictEqual(requestHistory.length, 2);
  assert.ok(decodeURIComponent(requestHistory[0].url).includes("filterByFormula={Phone} = '12345'"));
  assert.strictEqual(requestHistory[1].options.method, 'PATCH');
  assert.ok(requestHistory[1].url.includes('/recDup123'));

  restoreMock();
});

test('upsertAudienceRecord should perform POST insert if no duplicate exists', async () => {
  const fields = { Name: 'Bob', Phone: '67890' };

  // 1st request: GET search lookup returning empty array
  // 2nd request: POST insert request
  setupMock([
    {
      statusCode: 200,
      body: { records: [] }
    },
    {
      statusCode: 200,
      body: {
        records: [
          { id: 'recNew456', fields: { Name: 'Bob', Phone: '67890' } }
        ]
      }
    }
  ]);

  const result = await airtableService.upsertAudienceRecord(fields, {
    apiKey: 'test-key',
    baseId: 'test-base',
    tableName: 'TestTable',
    searchField: 'Phone'
  });

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.action, 'INSERT');
  assert.strictEqual(result.recordId, 'recNew456');

  // Verify API requests
  assert.strictEqual(requestHistory.length, 2);
  assert.strictEqual(requestHistory[1].options.method, 'POST');

  restoreMock();
});

// Run all tests
async function runTests() {
  console.log('Running Airtable Service Unit Tests...');
  let passed = 0;
  let failed = 0;

  for (const t of tests) {
    try {
      await t.fn();
      console.log(`✓ ${t.name}`);
      passed++;
    } catch (err) {
      console.error(`✗ ${t.name}`);
      console.error(err);
      failed++;
    }
  }

  console.log(`\nTest results: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    process.exit(1);
  }
}

runTests();
