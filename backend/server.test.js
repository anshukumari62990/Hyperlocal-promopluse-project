const assert = require('assert');
const http = require('http');
const config = require('./config/config');

// Mock googleSheetsService in require cache before requiring server
require.cache[require.resolve('./services/googleSheetsService')] = {
  exports: {
    initializeSheet: async (spreadsheetId, sheetTitle) => {
      return { success: true, sheetId: 12345, isMocked: true };
    },
    appendWorkflowStatus: async (spreadsheetId, logData, sheetTitle) => {
      return {
        success: true,
        values: [logData.runId, logData.status, logData.timestamp, logData.errorMessage],
        isMocked: true
      };
    },
    exportAudienceSegments: async (spreadsheetId, records) => {
      return {
        success: true,
        spreadsheetId,
        exportedSegments: [
          { segment: 'Ghee Enthusiasts', recordsCount: records.length, isCreated: true }
        ],
        isMocked: true
      };
    }
  }
};

// Mock airtableService in require cache before requiring server
require.cache[require.resolve('./services/airtableService')] = {
  exports: {
    fetchAudienceRecords: async (options) => {
      return [
        { Name: 'Alice', Phone: '111', Language: 'Hindi', Status: 'Active', Segment: 'Ghee Enthusiasts' }
      ];
    },
    mapFormDataToAirtable: (rawData) => {
      return {
        Name: rawData.name ? rawData.name.toString().trim() : 'Unknown Customer',
        Phone: rawData.phone ? rawData.phone.toString().trim().replace(/[^0-9+]/g, '') : '',
        Language: rawData.language ? rawData.language.toString().trim() : 'Hindi',
        Neighborhood: rawData.neighborhood ? rawData.neighborhood.toString().trim() : 'General',
        Status: rawData.status ? rawData.status.toString().trim() : 'Active',
        Notes: rawData.feedback || rawData.notes || rawData.Notes || '',
        LastInteraction: new Date().toISOString()
      };
    },
    upsertAudienceRecord: async (fields, options) => {
      return {
        success: true,
        action: 'UPDATE',
        recordId: 'recTest123',
        fields: fields
      };
    }
  }
};

// Mock languageService in require cache before requiring server
require.cache[require.resolve('./services/languageService')] = {
  exports: {
    detectLanguage: async (text) => {
      if (text.includes("வணக்கம்")) return "Tamil";
      if (text.includes("नमस्ते")) return "Hindi";
      return "English";
    }
  }
};

const { app } = require('./server');

const TEST_PORT = 5001;
let serverInstance;

// Simple test framework
const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

// Helper to make POST requests in tests
function postRequest(path, payload) {
  return new Promise((resolve, reject) => {
    const postData = JSON.stringify(payload);
    const options = {
      hostname: 'localhost',
      port: TEST_PORT,
      path: path,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData)
      }
    };

    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => {
        data += chunk;
      });
      res.on('end', () => {
        try {
          resolve({
            statusCode: res.statusCode,
            body: JSON.parse(data)
          });
        } catch (e) {
          resolve({
            statusCode: res.statusCode,
            body: data
          });
        }
      });
    });

    req.on('error', (err) => {
      reject(err);
    });

    req.write(postData);
    req.end();
  });
}

// ----------------------------------------------------
// TEST SETUP & TEARDOWN
// ----------------------------------------------------
function setup() {
  return new Promise((resolve) => {
    serverInstance = app.listen(TEST_PORT, () => {
      resolve();
    });
  });
}

function teardown() {
  return new Promise((resolve) => {
    if (serverInstance) {
      serverInstance.close(() => {
        resolve();
      });
    } else {
      resolve();
    }
  });
}

// ----------------------------------------------------
// TEST CASES
// ----------------------------------------------------

test('POST /api/generate should fail if required fields are missing', async () => {
  const res = await postRequest('/api/generate', {
    brief: 'Test brief'
    // missing language and campaignType
  });
  
  assert.strictEqual(res.statusCode, 400);
  assert.ok(res.body.error.includes('Missing required parameters'));
});

test('POST /api/generate should successfully generate mock variants when OpenAI key is dummy', async () => {
  const res = await postRequest('/api/generate', {
    brief: 'Get 10% off on Fresh Milk from Krishna Dairy this weekend!',
    language: 'Hindi',
    campaignType: 'offer',
    count: 3
  });

  assert.strictEqual(res.statusCode, 200);
  assert.ok(res.body.variants);
  assert.strictEqual(res.body.variants.length, 3);
  assert.strictEqual(res.body.source, 'mock_fallback');
  
  // Verify contents
  const variant = res.body.variants[0];
  assert.ok(variant.variantId);
  assert.ok(variant.text);
  assert.ok(variant.text.includes('10%'));
  assert.ok(variant.text.includes('ताज़ा दूध'));
});

test('POST /api/approve should successfully approve the selected variant', async () => {
  const payload = {
    variantId: 2,
    text: 'Approved Hindi text for Ghee',
    language: 'Hindi',
    campaignType: 'offer',
    brief: 'Get 20% off Ghee'
  };

  const res = await postRequest('/api/approve', payload);

  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.success, true);
  assert.strictEqual(res.body.message, 'Campaign message approved successfully!');
  assert.strictEqual(res.body.approvedData.variantId, 2);
  assert.strictEqual(res.body.approvedData.text, 'Approved Hindi text for Ghee');
});

test('POST /api/status should successfully log sync status to Google Sheets', async () => {
  const payload = {
    runId: 'run-12345',
    status: 'SUCCESS',
    timestamp: '2026-07-18T19:00:00Z',
    errorMessage: '',
    spreadsheetId: 'test-spreadsheet-id'
  };

  const res = await postRequest('/api/status', payload);

  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.success, true);
  assert.strictEqual(res.body.message, 'Status logged successfully to Google Sheets');
  assert.ok(res.body.data.isMocked);
  assert.strictEqual(res.body.data.values[0], 'run-12345');
  assert.strictEqual(res.body.data.values[1], 'SUCCESS');
});

test('POST /api/status should fail if required parameters are missing', async () => {
  const payload = {
    runId: 'run-12345'
    // status is missing
  };

  const res = await postRequest('/api/status', payload);

  assert.strictEqual(res.statusCode, 400);
  assert.ok(res.body.error.includes('Missing required parameters'));
});

test('POST /api/export should successfully trigger manual export of Airtable segments', async () => {
  const payload = {
    spreadsheetId: 'test-spreadsheet-id'
  };

  const res = await postRequest('/api/export', payload);

  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.success, true);
  assert.strictEqual(res.body.message, 'Audience segments exported successfully to Google Sheets!');
  assert.ok(res.body.data.isMocked);
  assert.strictEqual(res.body.data.exportedSegments.length, 1);
  assert.strictEqual(res.body.data.exportedSegments[0].segment, 'Ghee Enthusiasts');
  assert.strictEqual(res.body.data.exportedSegments[0].recordsCount, 1);
});

test('POST /api/export should fail if spreadsheetId is missing', async () => {
  // Clear the env default spreadsheetId to force failure
  const originalSpreadsheetId = config.google.spreadsheetId;
  config.google.spreadsheetId = '';

  try {
    const res = await postRequest('/api/export', {});
    assert.strictEqual(res.statusCode, 400);
    assert.ok(res.body.error.includes('Spreadsheet ID is required'));
  } finally {
    config.google.spreadsheetId = originalSpreadsheetId;
  }
});

test('POST /api/ingest-feedback should successfully ingest feedback and detect language', async () => {
  const payload = {
    name: 'Anshu Kumari',
    phone: '+91-987-654-3210',
    feedback: 'வணக்கம், மிகவும் நன்றாக உள்ளது!' // Contains Tamil greeting "வணக்கம்"
  };

  const res = await postRequest('/api/ingest-feedback', payload);

  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.success, true);
  assert.strictEqual(res.body.detectedLanguage, 'Tamil');
  assert.strictEqual(res.body.data.fields.Name, 'Anshu Kumari');
  assert.strictEqual(res.body.data.fields.Phone, '+919876543210');
  assert.strictEqual(res.body.data.fields.Language, 'Tamil');
});

test('POST /api/ingest-feedback should fail if phone is missing', async () => {
  const payload = {
    name: 'No Phone Customer',
    feedback: 'No phone number provided'
  };

  const res = await postRequest('/api/ingest-feedback', payload);

  assert.strictEqual(res.statusCode, 400);
  assert.ok(res.body.error.includes('Phone number is required'));
});

// Run all tests
async function runTests() {
  console.log('Running Server Integration Tests...');
  let passed = 0;
  let failed = 0;

  try {
    await setup();
  } catch (err) {
    console.error('Failed to setup test server:', err);
    process.exit(1);
  }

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

  await teardown();

  console.log(`\nTest results: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    process.exit(1);
  }
}

runTests();
