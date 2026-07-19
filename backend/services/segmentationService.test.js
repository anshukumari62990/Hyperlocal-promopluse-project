const assert = require('assert');
const { segmentAudience } = require('./segmentationService');

// Simple test framework
const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

// Fixed reference date: 2026-07-15
const REF_DATE = '2026-07-15T12:00:00.000Z';

test('Should assign "High-Value" to high spends within recency window', () => {
  const records = [
    {
      id: 'rec1',
      TotalSpend: 6000,
      PurchaseCount: 2,
      LastPurchaseDate: '2026-06-15T00:00:00.000Z', // 30 days ago
      JoinDate: '2025-01-01T00:00:00.000Z'
    }
  ];

  const results = segmentAudience(records, { currentDate: REF_DATE });
  assert.strictEqual(results[0].segment, 'High-Value');
});

test('Should assign "High-Value" to high purchase frequency within recency window', () => {
  const records = [
    {
      id: 'rec2',
      TotalSpend: 1500,
      PurchaseCount: 6,
      LastPurchaseDate: '2026-07-10T00:00:00.000Z', // 5 days ago
      JoinDate: '2025-01-01T00:00:00.000Z'
    }
  ];

  const results = segmentAudience(records, { currentDate: REF_DATE });
  assert.strictEqual(results[0].segment, 'High-Value');
});

test('Should assign "Lapsed" when purchase is past lapsed threshold, regardless of spend', () => {
  const records = [
    {
      id: 'rec3',
      TotalSpend: 10000, // High spend
      PurchaseCount: 12, // High frequency
      LastPurchaseDate: '2026-04-10T00:00:00.000Z', // 96 days ago (>90 days threshold)
      JoinDate: '2025-01-01T00:00:00.000Z'
    }
  ];

  const results = segmentAudience(records, { currentDate: REF_DATE });
  assert.strictEqual(results[0].segment, 'Lapsed');
});

test('Should assign "New" to recently joined customers with 0 or 1 purchases', () => {
  const records = [
    {
      id: 'rec4',
      TotalSpend: 0,
      PurchaseCount: 0,
      LastPurchaseDate: null,
      JoinDate: '2026-07-01T00:00:00.000Z' // 14 days ago (<30 days threshold)
    },
    {
      id: 'rec5',
      TotalSpend: 400,
      PurchaseCount: 1,
      LastPurchaseDate: '2026-07-02T00:00:00.000Z',
      JoinDate: '2026-07-01T00:00:00.000Z'
    }
  ];

  const results = segmentAudience(records, { currentDate: REF_DATE });
  assert.strictEqual(results[0].segment, 'New');
  assert.strictEqual(results[1].segment, 'New');
});

test('Should assign "Active" to recent purchases that do not meet High-Value requirements', () => {
  const records = [
    {
      id: 'rec6',
      TotalSpend: 1200, // < 5000 threshold
      PurchaseCount: 2, // < 5 threshold
      LastPurchaseDate: '2026-07-01T00:00:00.000Z', // 14 days ago (<60 and <90)
      JoinDate: '2025-01-01T00:00:00.000Z' // Joined long ago (not New)
    }
  ];

  const results = segmentAudience(records, { currentDate: REF_DATE });
  assert.strictEqual(results[0].segment, 'Active');
});

test('Should assign "Cold" when customer joined long ago and has no purchases', () => {
  const records = [
    {
      id: 'rec7',
      TotalSpend: 0,
      PurchaseCount: 0,
      LastPurchaseDate: null,
      JoinDate: '2025-01-01T00:00:00.000Z' // Joined long ago
    }
  ];

  const results = segmentAudience(records, { currentDate: REF_DATE });
  assert.strictEqual(results[0].segment, 'Cold');
});

test('Should respect custom field mapping options', () => {
  const records = [
    {
      id: 'custom1',
      total_spend_amount: 8000,
      order_qty: 1,
      last_order_at: '2026-06-15T00:00:00.000Z',
      registered_date: '2025-01-01T00:00:00.000Z'
    }
  ];

  const customFieldMap = {
    totalSpend: 'total_spend_amount',
    purchaseCount: 'order_qty',
    lastPurchaseDate: 'last_order_at',
    joinDate: 'registered_date'
  };

  const results = segmentAudience(records, {
    currentDate: REF_DATE,
    fieldMap: customFieldMap
  });
  
  assert.strictEqual(results[0].segment, 'High-Value');
});

test('Should respect custom thresholds', () => {
  const records = [
    {
      id: 'rec8',
      TotalSpend: 1500, // normally not high value
      PurchaseCount: 1,
      LastPurchaseDate: '2026-07-10T00:00:00.000Z',
      JoinDate: '2025-01-01T00:00:00.000Z'
    }
  ];

  // Custom threshold sets High Value Spend limit to 1000
  const results = segmentAudience(records, {
    currentDate: REF_DATE,
    thresholds: {
      highValueSpend: 1000
    }
  });

  assert.strictEqual(results[0].segment, 'High-Value');
});

// Run all tests
async function runTests() {
  console.log('Running Audience Segmentation Service Unit Tests...');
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
