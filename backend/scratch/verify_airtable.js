const airtableService = require('../services/airtableService');
const config = require('../config/config');
const https = require('https');

// Mock data generator for simulation mode
const MOCK_RECORDS_PAGE_1 = {
  records: [
    {
      id: 'recMock1',
      createdTime: '2026-07-15T00:00:00.000Z',
      fields: {
        Name: 'Anil Kumar',
        Phone: '+919876543210',
        Location: 'Patna',
        Language: 'Hindi',
        Segment: 'Retailer'
      }
    },
    {
      id: 'recMock2',
      createdTime: '2026-07-15T01:00:00.000Z',
      fields: {
        Name: 'Sita Devi',
        Phone: '+919876543211',
        Location: 'Guntur',
        Language: 'Telugu',
        Segment: 'Consumer'
      }
    }
  ],
  offset: 'mockOffset2'
};

const MOCK_RECORDS_PAGE_2 = {
  records: [
    {
      id: 'recMock3',
      createdTime: '2026-07-15T02:00:00.000Z',
      fields: {
        Name: 'M. Rajesh',
        Phone: '+919876543212',
        Location: 'Salem',
        Language: 'Tamil',
        Segment: 'Retailer'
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

async function run() {
  console.log('=== Airtable Verification Runner ===');

  if (isConfigured) {
    console.log('Status: Configured. Fetching live data from Airtable...');
    try {
      const records = await airtableService.fetchAudienceRecords();
      console.log(`Successfully fetched ${records.length} records from live Airtable base!`);
      console.log('\nSample Structured Records:');
      console.log(JSON.stringify(records.slice(0, 5), null, 2));
    } catch (error) {
      console.error('Error fetching live data:', error.message);
    }
  } else {
    console.log('Status: Using placeholder credentials. Running in Simulation (Mock) Mode...');
    console.log('Intercepting API calls to simulate a 2-page paginated response...\n');

    // Intercept https.request to return mock data
    const originalRequest = https.request;
    let callCount = 0;

    https.request = (url, options, callback) => {
      callCount++;
      const currentCall = callCount;
      
      const mockRes = {
        statusCode: 200,
        statusMessage: 'OK',
        on: (event, handler) => {
          if (event === 'data') {
            const body = currentCall === 1 ? MOCK_RECORDS_PAGE_1 : MOCK_RECORDS_PAGE_2;
            handler(JSON.stringify(body));
          }
          if (event === 'end') {
            handler();
          }
        }
      };

      return {
        on: () => {},
        write: () => {},
        end: () => callback(mockRes)
      };
    };

    try {
      const records = await airtableService.fetchAudienceRecords({
        apiKey: 'dummy-verify-key',
        baseId: 'dummy-verify-base',
        tableName: 'Audience'
      });

      console.log('✓ Successfully fetched and parsed all mock records across pages!');
      console.log(`Total records retrieved: ${records.length}`);
      console.log('\nParsed Structured Output Format:');
      console.log(JSON.stringify(records, null, 2));

      console.log('\nVerification of structure correctness:');
      records.forEach((rec, idx) => {
        console.log(`Record ${idx + 1}:`);
        console.log(`  - ID: ${rec.id} (type: ${typeof rec.id})`);
        console.log(`  - Name: ${rec.Name} (type: ${typeof rec.Name})`);
        console.log(`  - Phone: ${rec.Phone} (type: ${typeof rec.Phone})`);
        console.log(`  - Location: ${rec.Location} (type: ${typeof rec.Location})`);
        console.log(`  - Language: ${rec.Language} (type: ${typeof rec.Language})`);
        console.log(`  - fields: [Raw Fields Object Present] (${typeof rec.fields === 'object'})`);
      });
      
    } catch (error) {
      console.error('Simulation error:', error.message);
    } finally {
      https.request = originalRequest;
    }
  }
}

run();
