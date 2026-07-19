const assert = require('assert');
const webhookService = require('./webhookService');
const http = require('http');
const https = require('https');

// Simple test framework
const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

// Mocking https.request and http.request
let mockResponses = [];
let requestHistory = [];
const originalHttpsRequest = https.request;
const originalHttpRequest = http.request;

function setupMock(responses) {
  mockResponses = [...responses];
  requestHistory = [];
  
  const mockReqFn = (arg1, arg2, arg3) => {
    let options = {};
    let callback;
    let urlStr = '';

    if (typeof arg1 === 'string' || arg1 instanceof URL) {
      urlStr = arg1.toString();
      options = arg2 || {};
      callback = arg3;
    } else {
      options = arg1 || {};
      callback = arg2;
      const portStr = options.port && String(options.port) !== '80' && String(options.port) !== '443' ? `:${options.port}` : '';
      urlStr = `${options.protocol || 'http:'}//${options.hostname || 'localhost'}${portStr}${options.path || '/'}`;
    }

    requestHistory.push({ url: urlStr, options });
    
    const nextResponse = mockResponses.shift();
    if (!nextResponse) {
      throw new Error('No mock response configured for this request');
    }

    const mockRes = {
      statusCode: nextResponse.statusCode || 200,
      statusMessage: nextResponse.statusMessage || 'OK',
      on: (event, handler) => {
        if (event === 'data') {
          handler(typeof nextResponse.body === 'string' ? nextResponse.body : JSON.stringify(nextResponse.body || {}));
        }
        if (event === 'end') {
          handler();
        }
      }
    };

    let sentData = '';
    return {
      on: (event, handler) => {},
      write: (data) => {
        sentData += data;
      },
      end: () => {
        requestHistory[requestHistory.length - 1].body = sentData;
        if (callback) {
          callback(mockRes);
        }
      }
    };
  };

  https.request = mockReqFn;
  http.request = mockReqFn;
}

function restoreMock() {
  https.request = originalHttpsRequest;
  http.request = originalHttpRequest;
}

// ----------------------------------------------------
// TEST CASES
// ----------------------------------------------------

test('should reject if webhook URL is not configured', async () => {
  try {
    await webhookService.triggerCampaignCompletionWebhook(
      { campaignId: 'c123', status: 'completed' },
      { webhookUrl: '' }
    );
    assert.fail('Should have failed due to missing webhook URL');
  } catch (error) {
    assert.ok(error.message.includes('Webhook URL is not configured'));
  }
});

test('should reject if campaignId is missing', async () => {
  try {
    await webhookService.triggerCampaignCompletionWebhook(
      { status: 'completed' },
      { webhookUrl: 'http://localhost/webhook' }
    );
    assert.fail('Should have failed due to missing campaignId');
  } catch (error) {
    assert.ok(error.message.includes('Missing required field: campaignId'));
  }
});

test('should reject if status is missing', async () => {
  try {
    await webhookService.triggerCampaignCompletionWebhook(
      { campaignId: 'c123' },
      { webhookUrl: 'http://localhost/webhook' }
    );
    assert.fail('Should have failed due to missing status');
  } catch (error) {
    assert.ok(error.message.includes('Missing required field: status'));
  }
});

test('should successfully trigger webhook with JSON body', async () => {
  setupMock([{ statusCode: 200, body: 'Workflow started' }]);

  const payload = {
    campaignId: 'campaign-101',
    status: 'completed',
    workflowName: 'promo-blast'
  };

  const response = await webhookService.triggerCampaignCompletionWebhook(
    payload,
    { webhookUrl: 'http://localhost/webhook/campaign-completed' }
  );

  assert.strictEqual(response.statusCode, 200);
  assert.strictEqual(response.body.response, 'Workflow started');
  
  assert.strictEqual(requestHistory.length, 1);
  assert.strictEqual(requestHistory[0].url, 'http://localhost/webhook/campaign-completed');
  assert.strictEqual(requestHistory[0].options.method, 'POST');
  
  const parsedBody = JSON.parse(requestHistory[0].body);
  assert.strictEqual(parsedBody.campaignId, 'campaign-101');
  assert.strictEqual(parsedBody.status, 'completed');
  assert.strictEqual(parsedBody.workflowName, 'promo-blast');

  restoreMock();
});

test('should replace :workflowName in webhook URL', async () => {
  setupMock([{ statusCode: 200, body: { success: true } }]);

  const payload = {
    campaignId: 'campaign-202',
    status: 'completed',
    workflowName: 'retargeting-sms'
  };

  const response = await webhookService.triggerCampaignCompletionWebhook(
    payload,
    { webhookUrl: 'http://localhost/webhook/:workflowName/campaign-completed' }
  );

  assert.strictEqual(response.statusCode, 200);
  assert.strictEqual(requestHistory.length, 1);
  assert.strictEqual(requestHistory[0].url, 'http://localhost/webhook/retargeting-sms/campaign-completed');

  restoreMock();
});

// Run all tests
async function runTests() {
  console.log('Running Webhook Service Unit Tests...');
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
