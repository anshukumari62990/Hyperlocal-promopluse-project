const assert = require('assert');
const path = require('path');

// Intercept authorize module in require cache to bypass file reading and OAuth flow
const mockOAuth2Client = {
  setCredentials: () => {},
  generateAuthUrl: () => 'http://mock-auth-url',
  getToken: () => {}
};

require.cache[require.resolve('../scratch/authorize_google')] = {
  exports: async () => mockOAuth2Client
};

// Set up Google Sheets API mocks
let getCallCount = 0;
let batchUpdateCalls = [];
let valuesUpdateCalls = [];

const mockSpreadsheetsMetadata = {
  data: {
    sheets: [
      {
        properties: {
          title: 'Existing Sheet',
          sheetId: 111
        }
      }
    ]
  }
};

const mockAddSheetReply = {
  data: {
    replies: [
      {
        addSheet: {
          properties: {
            title: 'Workflow Status',
            sheetId: 222
          }
        }
      }
    ]
  }
};

const mockSheets = {
  spreadsheets: {
    get: async (params) => {
      getCallCount++;
      return mockSpreadsheetsMetadata;
    },
    batchUpdate: async (params) => {
      batchUpdateCalls.push(params);
      return mockAddSheetReply;
    },
    values: {
      update: async (params) => {
        valuesUpdateCalls.push(params);
        return { data: { updatedCells: 4 } };
      },
      append: async (params) => {
        valuesUpdateCalls.push(params);
        return { data: { updates: { updatedRange: 'Workflow Status!A2:D2' } } };
      },
      clear: async (params) => {
        return { data: {} };
      }
    }
  }
};

// Overwrite googleapis sheets implementation
const { google } = require('googleapis');
google.sheets = (options) => {
  return mockSheets;
};

// Import the service under test
const googleSheetsService = require('./googleSheetsService');

// Simple test framework
const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

// Helper to reset mocks between test runs
function resetMocks() {
  getCallCount = 0;
  batchUpdateCalls = [];
  valuesUpdateCalls = [];
  mockSpreadsheetsMetadata.data.sheets = [
    {
      properties: {
        title: 'Existing Sheet',
        sheetId: 111
      }
    }
  ];
}

// ----------------------------------------------------
// TEST CASES
// ----------------------------------------------------

test('initializeSheet should format and reuse the sheet if it already exists', async () => {
  resetMocks();
  
  // Add target sheet to list of existing sheets
  mockSpreadsheetsMetadata.data.sheets.push({
    properties: {
      title: 'Workflow Status',
      sheetId: 999
    }
  });

  const result = await googleSheetsService.initializeSheet('dummy-spreadsheet-id', 'Workflow Status');

  // Verify function result
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.sheetTitle, 'Workflow Status');
  assert.strictEqual(result.sheetId, 999);
  assert.strictEqual(result.isCreated, false);
  assert.strictEqual(result.spreadsheetId, 'dummy-spreadsheet-id');

  // Verify Sheets API calls
  assert.strictEqual(getCallCount, 1);
  // batchUpdate was called only once (for formatting), not twice (no addSheet request)
  assert.strictEqual(batchUpdateCalls.length, 1);
  assert.strictEqual(batchUpdateCalls[0].requestBody.requests.length, 2); // format + autoResize
  
  // Verify header values were written
  assert.strictEqual(valuesUpdateCalls.length, 1);
  assert.strictEqual(valuesUpdateCalls[0].range, 'Workflow Status!A1:D1');
  assert.deepStrictEqual(valuesUpdateCalls[0].requestBody.values, [['Run ID', 'Status', 'Timestamp', 'Error Message']]);
});

test('initializeSheet should create, write headers, and format if sheet does not exist', async () => {
  resetMocks();

  const result = await googleSheetsService.initializeSheet('dummy-spreadsheet-id', 'Workflow Status');

  // Verify function result
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.sheetTitle, 'Workflow Status');
  assert.strictEqual(result.sheetId, 222); // From mocked addSheet reply
  assert.strictEqual(result.isCreated, true);

  // Verify Sheets API calls
  assert.strictEqual(getCallCount, 1);
  
  // batchUpdate called twice: 1st for creating (addSheet), 2nd for formatting & resizing
  assert.strictEqual(batchUpdateCalls.length, 2);
  
  // First call should contain addSheet
  const addSheetRequest = batchUpdateCalls[0].requestBody.requests[0].addSheet;
  assert.strictEqual(addSheetRequest.properties.title, 'Workflow Status');

  // Second call should contain formatting for headers
  const formatRequest = batchUpdateCalls[1].requestBody.requests[0].repeatCell;
  assert.strictEqual(formatRequest.range.sheetId, 222);
  assert.strictEqual(formatRequest.cell.userEnteredFormat.textFormat.bold, true);
  
  // Verify header values update
  assert.strictEqual(valuesUpdateCalls.length, 1);
  assert.strictEqual(valuesUpdateCalls[0].range, 'Workflow Status!A1:D1');
});

test('initializeSheet should throw error when spreadsheetId is missing', async () => {
  resetMocks();
  try {
    await googleSheetsService.initializeSheet(null, 'Workflow Status');
    assert.fail('Should have thrown an error');
  } catch (err) {
    assert.ok(err.message.includes('Spreadsheet ID is required'));
  }
});

test('appendWorkflowStatus should successfully append a success row', async () => {
  resetMocks();
  const logData = {
    runId: 'run-111',
    status: 'SUCCESS',
    timestamp: '2026-07-18T19:00:00Z',
    errorMessage: ''
  };

  const result = await googleSheetsService.appendWorkflowStatus('dummy-spreadsheet-id', logData, 'Workflow Status');

  assert.strictEqual(result.success, true);
  assert.strictEqual(valuesUpdateCalls.length, 1);
  assert.strictEqual(valuesUpdateCalls[0].range, 'Workflow Status!A:D');
  assert.deepStrictEqual(valuesUpdateCalls[0].requestBody.values, [
    ['run-111', '🟢 SUCCESS', '2026-07-18T19:00:00.000Z', '']
  ]);
});

test('appendWorkflowStatus should successfully append a failure row with error message', async () => {
  resetMocks();
  const logData = {
    runId: 'run-222',
    status: 'FAILURE',
    timestamp: '2026-07-18T19:05:00Z',
    errorMessage: 'Airtable Timeout Error'
  };

  const result = await googleSheetsService.appendWorkflowStatus('dummy-spreadsheet-id', logData, 'Workflow Status');

  assert.strictEqual(result.success, true);
  assert.strictEqual(valuesUpdateCalls.length, 1);
  assert.strictEqual(valuesUpdateCalls[0].range, 'Workflow Status!A:D');
  assert.deepStrictEqual(valuesUpdateCalls[0].requestBody.values, [
    ['run-222', '🔴 FAILURE', '2026-07-18T19:05:00.000Z', 'Airtable Timeout Error']
  ]);
});

test('appendWorkflowStatus should throw error when required fields are missing', async () => {
  resetMocks();
  try {
    await googleSheetsService.appendWorkflowStatus('dummy-spreadsheet-id', { status: 'SUCCESS' });
    assert.fail('Should have failed due to missing runId');
  } catch (err) {
    assert.ok(err.message.includes('Missing required log field: runId'));
  }

  try {
    await googleSheetsService.appendWorkflowStatus('dummy-spreadsheet-id', { runId: 'run-123' });
    assert.fail('Should have failed due to missing status');
  } catch (err) {
    assert.ok(err.message.includes('Missing required log field: status'));
  }
});

test('appendWorkflowStatus should normalize lowercase and untrimmed status and ignore extra fields', async () => {
  resetMocks();
  const logData = {
    runId: '  run-333  ',
    status: '  success  ',
    timestamp: '2026-07-18T19:10:00Z',
    errorMessage: '  none  ',
    extraFieldOne: 'should be ignored',
    extraFieldTwo: 42
  };

  const result = await googleSheetsService.appendWorkflowStatus('dummy-spreadsheet-id', logData, 'Workflow Status');

  assert.strictEqual(result.success, true);
  assert.strictEqual(valuesUpdateCalls.length, 1);
  assert.deepStrictEqual(valuesUpdateCalls[0].requestBody.values, [
    ['run-333', '🟢 SUCCESS', '2026-07-18T19:10:00.000Z', 'none']
  ]);
});

test('appendWorkflowStatus should transform Unix numerical timestamps correctly', async () => {
  resetMocks();
  const logData = {
    runId: 'run-444',
    status: 'failure',
    timestamp: 1783000000000 // A future Unix timestamp
  };

  const result = await googleSheetsService.appendWorkflowStatus('dummy-spreadsheet-id', logData, 'Workflow Status');

  assert.strictEqual(result.success, true);
  assert.strictEqual(valuesUpdateCalls.length, 1);
  assert.strictEqual(valuesUpdateCalls[0].requestBody.values[0][0], 'run-444');
  assert.strictEqual(valuesUpdateCalls[0].requestBody.values[0][1], '🔴 FAILURE');
  assert.strictEqual(valuesUpdateCalls[0].requestBody.values[0][2], new Date(1783000000000).toISOString());
});

test('appendWorkflowStatus should fall back to current time on invalid or missing timestamp', async () => {
  resetMocks();
  const logData = {
    runId: 'run-555',
    status: 'SUCCESS',
    timestamp: 'invalid-date-string'
  };

  const result = await googleSheetsService.appendWorkflowStatus('dummy-spreadsheet-id', logData, 'Workflow Status');

  assert.strictEqual(result.success, true);
  assert.strictEqual(valuesUpdateCalls.length, 1);
  // Timestamp should be valid ISO string representing current time (or close to it)
  const parsedTime = new Date(valuesUpdateCalls[0].requestBody.values[0][2]);
  assert.ok(!isNaN(parsedTime.getTime()));
});

test('getSheetsClient should use Service Account flow when credentials match service_account type', async () => {
  const fs = require('fs');
  const originalReadFile = fs.promises.readFile;

  // Mock fs.promises.readFile to return service_account json
  fs.promises.readFile = async (filePath) => {
    return JSON.stringify({
      type: 'service_account',
      project_id: 'mock-project',
      client_email: 'mock-service-account@project.iam.gserviceaccount.com',
      private_key: '-----BEGIN PRIVATE KEY-----\nMOCK\n-----END PRIVATE KEY-----\n'
    });
  };

  let googleAuthCalled = false;
  const originalGoogleAuth = google.auth.GoogleAuth;
  google.auth.GoogleAuth = class {
    constructor(config) {
      googleAuthCalled = true;
      assert.strictEqual(config.credentials.type, 'service_account');
    }
  };

  try {
    const client = await googleSheetsService.getSheetsClient();
    assert.ok(client);
    assert.strictEqual(googleAuthCalled, true);
  } finally {
    // Restore
    fs.promises.readFile = originalReadFile;
    google.auth.GoogleAuth = originalGoogleAuth;
  }
});

test('exportAudienceSegments should group records by segment, create tabs, and write values', async () => {
  resetMocks();
  const mockRecords = [
    { Name: 'Alice', Phone: '111', Language: 'Hindi', Status: 'Active', Segment: 'Ghee Enthusiasts' },
    { Name: 'Bob', Phone: '222', Language: 'Tamil', Status: 'Active', Segment: 'Milk Consumers' },
    { Name: 'Charlie', Phone: '333', Language: 'Hindi', Status: 'Active', Segment: 'Ghee Enthusiasts' },
    { Name: 'David', Phone: '444', Language: 'Bengali', Status: 'Active', Segment: 'Unsegmented' }
  ];

  const result = await googleSheetsService.exportAudienceSegments('dummy-spreadsheet-id', mockRecords);

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.exportedSegments.length, 3); // Ghee Enthusiasts, Milk Consumers, Unsegmented
  
  // Verify segment names
  const segments = result.exportedSegments.map(s => s.segment);
  assert.ok(segments.includes('Ghee Enthusiasts'));
  assert.ok(segments.includes('Milk Consumers'));
  assert.ok(segments.includes('Unsegmented'));

  // Verify records counts per segment
  const gheeSegment = result.exportedSegments.find(s => s.segment === 'Ghee Enthusiasts');
  assert.strictEqual(gheeSegment.recordsCount, 2);

  const milkSegment = result.exportedSegments.find(s => s.segment === 'Milk Consumers');
  assert.strictEqual(milkSegment.recordsCount, 1);

  // Verify API calls
  assert.strictEqual(getCallCount, 1);
  // batchUpdate was called 3 times (1 for creating Milk Consumers, 1 for Unsegmented, and 3 formatting updates)
  assert.ok(batchUpdateCalls.length >= 3);
  
  // Verify data write updates
  // 3 updates for headers (A1:E1 for 3 segments) + 3 updates for data rows (A2) = 6 values updates total
  assert.strictEqual(valuesUpdateCalls.length, 6);
});

// Run all tests
async function runTests() {
  console.log('Running Google Sheets Service Unit Tests...');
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
