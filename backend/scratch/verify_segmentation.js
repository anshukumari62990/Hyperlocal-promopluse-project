const { fetchAudienceRecords } = require('../services/airtableService');
const { segmentAudience } = require('../services/segmentationService');
const config = require('../config/config');
const https = require('https');

// Mock response for Airtable integration
const MOCK_AIRTABLE_RESPONSE = {
  records: [
    {
      id: 'rec001',
      createdTime: '2026-06-01T00:00:00.000Z', // Joined 46 days ago
      fields: {
        Name: 'Rajesh Kumar',
        Phone: '+919988776655',
        TotalSpend: 6200,
        PurchaseCount: 6,
        LastPurchaseDate: '2026-07-10T00:00:00.000Z' // 7 days ago
      }
    },
    {
      id: 'rec002',
      createdTime: '2026-07-10T00:00:00.000Z', // Joined 7 days ago
      fields: {
        Name: 'Priya Sharma',
        Phone: '+918877665544',
        TotalSpend: 450,
        PurchaseCount: 1,
        LastPurchaseDate: '2026-07-11T00:00:00.000Z' // 6 days ago
      }
    },
    {
      id: 'rec003',
      createdTime: '2025-01-01T00:00:00.000Z', // Joined long ago
      fields: {
        Name: 'Amit Patel',
        Phone: '+917766554433',
        TotalSpend: 3200,
        PurchaseCount: 3,
        LastPurchaseDate: '2026-03-15T00:00:00.000Z' // 124 days ago
      }
    },
    {
      id: 'rec004',
      createdTime: '2025-06-15T00:00:00.000Z',
      fields: {
        Name: 'Sanjay Gupta',
        Phone: '+916655443322',
        TotalSpend: 1500,
        PurchaseCount: 2,
        LastPurchaseDate: '2026-06-30T00:00:00.000Z' // 17 days ago
      }
    },
    {
      id: 'rec005',
      createdTime: '2025-10-10T00:00:00.000Z',
      fields: {
        Name: 'Vikram Singh',
        Phone: '+915544332211',
        TotalSpend: 0,
        PurchaseCount: 0,
        LastPurchaseDate: null
      }
    }
  ]
};

// Check if credentials are valid and not placeholders
const isConfigured = 
  config.airtable.apiKey && 
  !config.airtable.apiKey.startsWith('your_airtable_api_key') &&
  config.airtable.baseId && 
  !config.airtable.baseId.startsWith('your_airtable_base_id');

// Reference date for deterministic time differences: 2026-07-17
const REF_DATE = '2026-07-17T12:00:00.000Z';

async function run() {
  console.log('=== Audience Segmentation Verification Runner ===');
  let records;

  if (isConfigured) {
    console.log('Status: Configured. Fetching live records from Airtable...');
    try {
      records = await fetchAudienceRecords();
    } catch (error) {
      console.error('Failed to fetch live records:', error.message);
      return;
    }
  } else {
    console.log('Status: Using placeholder credentials. Simulating API fetch...');
    // Setup mock interceptor
    const originalRequest = https.request;
    https.request = (url, options, callback) => {
      const mockRes = {
        statusCode: 200,
        statusMessage: 'OK',
        on: (event, handler) => {
          if (event === 'data') handler(JSON.stringify(MOCK_AIRTABLE_RESPONSE));
          if (event === 'end') handler();
        }
      };
      return { on: () => {}, write: () => {}, end: () => callback(mockRes) };
    };

    records = await fetchAudienceRecords({
      apiKey: 'dummy-verify-key',
      baseId: 'dummy-verify-base',
      tableName: 'Audience'
    });
    https.request = originalRequest; // restore
  }

  console.log(`\nSuccessfully fetched ${records.length} records.`);
  console.log('Running segmentation engine with standard rules (Reference Date: 2026-07-17)...');

  // Segment the fetched audience
  const segmentedAudience = segmentAudience(records, {
    currentDate: REF_DATE
  });

  console.log('\nSegmented Audience Output:');
  console.table(
    segmentedAudience.map(rec => ({
      ID: rec.id,
      Name: rec.Name,
      Spend: rec.TotalSpend !== undefined ? `${rec.TotalSpend} INR` : '0 INR',
      Orders: rec.PurchaseCount || 0,
      'Last Order': rec.LastPurchaseDate || 'N/A',
      Segment: rec.segment
    }))
  );

  // Demonstrate running on a different custom dataset to verify acceptance criterion 3
  console.log('\n--------------------------------------------------------------');
  console.log('Demonstrating segmentation on a custom/different dataset format:');
  
  const customDataset = [
    {
      cust_id: 'C99',
      revenue: 9000,
      orders: 8,
      last_active: '2026-07-14T00:00:00.000Z',
      join_date: '2024-01-01T00:00:00.000Z'
    },
    {
      cust_id: 'C100',
      revenue: 100,
      orders: 1,
      last_active: '2026-01-10T00:00:00.000Z',
      join_date: '2023-05-15T00:00:00.000Z'
    }
  ];

  console.log('\nCustom Dataset (Input):');
  console.log(JSON.stringify(customDataset, null, 2));

  // Running segmentation using custom mappings
  const customSegmented = segmentAudience(customDataset, {
    currentDate: REF_DATE,
    fieldMap: {
      totalSpend: 'revenue',
      purchaseCount: 'orders',
      lastPurchaseDate: 'last_active',
      joinDate: 'join_date'
    }
  });

  console.log('\nSegmented Custom Dataset (Output):');
  console.log(JSON.stringify(customSegmented.map(rec => ({
    CustomerID: rec.cust_id,
    Revenue: rec.revenue,
    Orders: rec.orders,
    Segment: rec.segment
  })), null, 2));
}

run();
