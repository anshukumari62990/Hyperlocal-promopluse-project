const https = require('https');
const config = require('../config/config');

// Default configuration from config module
const AIRTABLE_API_KEY = config.airtable.apiKey;
const AIRTABLE_BASE_ID = config.airtable.baseId;
const AIRTABLE_TABLE_NAME = config.airtable.tableName;

/**
 * Helper utility to perform HTTPS requests to the Airtable API.
 * Uses native Node.js 'https' module to prevent external dependencies.
 * 
 * @param {string} url - The target URL
 * @param {object} options - Request options (headers, method, etc.)
 * @returns {Promise<object>} The parsed JSON response
 */
function makeRequest(url, options = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, options, (res) => {
      let data = '';

      res.on('data', (chunk) => {
        data += chunk;
      });

      res.on('end', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          return reject(
            new Error(`Airtable API request failed with status ${res.statusCode}: ${data || res.statusMessage}`)
          );
        }

        try {
          const parsed = JSON.parse(data);
          resolve(parsed);
        } catch (error) {
          reject(new Error(`Failed to parse Airtable API response as JSON: ${error.message}. Response data: ${data}`));
        }
      });
    });

    req.on('error', (error) => {
      reject(new Error(`Network error during Airtable API request: ${error.message}`));
    });

    if (options.body) {
      req.write(typeof options.body === 'string' ? options.body : JSON.stringify(options.body));
    }
    req.end();
  });
}

/**
 * Fetches all audience records from Airtable.
 * Handles pagination automatically using the 'offset' parameter until all records are retrieved.
 * 
 * @param {object} [options] - Optional parameter overrides
 * @param {string} [options.apiKey] - Override Airtable API Key / Personal Access Token
 * @param {string} [options.baseId] - Override Airtable Base ID
 * @param {string} [options.tableName] - Override Airtable Table Name
 * @param {string} [options.view] - Airtable view name to filter/sort results by
 * @param {number} [options.pageSize=100] - Number of records per page (max 100)
 * @returns {Promise<Array<object>>} List of all structured audience records
 */
async function fetchAudienceRecords(options = {}) {
  const apiKey = options.apiKey || AIRTABLE_API_KEY;
  const baseId = options.baseId || AIRTABLE_BASE_ID;
  const tableName = options.tableName || AIRTABLE_TABLE_NAME;
  const view = options.view;
  const pageSize = options.pageSize || 100;

  // Validation
  if (!apiKey || apiKey === 'your_airtable_api_key_or_pat_here') {
    throw new Error('Airtable API key (or Personal Access Token) is not configured.');
  }
  if (!baseId || baseId === 'your_airtable_base_id_here') {
    throw new Error('Airtable Base ID is not configured.');
  }
  if (!tableName) {
    throw new Error('Airtable Table Name is not configured.');
  }

  const allRecords = [];
  let offset = null;
  let pageCount = 1;

  // Build base URL
  // Airtable requires URL encoding for the table name because it can contain spaces or special characters.
  const encodedTableName = encodeURIComponent(tableName);
  const baseUrl = `https://api.airtable.com/v0/${baseId}/${encodedTableName}`;

  const headers = {
    'Authorization': `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  };

  try {
    do {
      // Build query parameters
      const params = new URLSearchParams();
      params.append('pageSize', pageSize.toString());
      if (view) {
        params.append('view', view);
      }
      if (offset) {
        params.append('offset', offset);
      }

      const requestUrl = `${baseUrl}?${params.toString()}`;
      
      const response = await makeRequest(requestUrl, {
        method: 'GET',
        headers: headers
      });

      if (!response.records || !Array.isArray(response.records)) {
        throw new Error('Invalid response structure: missing "records" array.');
      }

      // Format and push records from current page
      response.records.forEach(record => {
        allRecords.push({
          id: record.id,
          createdTime: record.createdTime,
          // Flatten standard fields but also keep the structured representation
          fields: record.fields || {},
          // Dynamically expose fields at root-level for cleaner client code
          ...record.fields
        });
      });

      // Update offset for the next iteration (pagination)
      offset = response.offset;
      if (offset) {
        pageCount++;
      }
    } while (offset);

    return allRecords;
  } catch (error) {
    console.error('Error fetching records from Airtable:', error.message);
    throw error;
  }
}

/**
 * Maps raw form/message inputs to standardized Airtable fields.
 * Sanitizes and assigns defaults for missing fields.
 * 
 * @param {object} rawData - Incoming raw payload data
 * @returns {object} Formatted Airtable fields object
 */
function mapFormDataToAirtable(rawData) {
  if (!rawData) return {};
  
  return {
    Name: rawData.name ? rawData.name.toString().trim() : 'Unknown Customer',
    Phone: rawData.phone ? rawData.phone.toString().trim().replace(/[^0-9+]/g, '') : '',
    Language: rawData.language ? rawData.language.toString().trim() : 'Hindi',
    Neighborhood: rawData.neighborhood ? rawData.neighborhood.toString().trim() : 'General',
    Status: rawData.status ? rawData.status.toString().trim() : 'Active',
    Notes: rawData.feedback || rawData.notes || rawData.Notes || '',
    LastInteraction: new Date().toISOString()
  };
}

/**
 * Upserts a customer record in Airtable.
 * Deduplicates based on the unique identifier (default: "Phone").
 * If a record with the same phone number exists, it updates it. Otherwise, it inserts a new record.
 * 
 * @param {object} fields - Fields to map and write
 * @param {object} [options] - Options (apiKey, baseId, tableName, searchField)
 * @returns {Promise<object>} The upserted record details
 */
async function upsertAudienceRecord(fields, options = {}) {
  const apiKey = options.apiKey || AIRTABLE_API_KEY;
  const baseId = options.baseId || AIRTABLE_BASE_ID;
  const tableName = options.tableName || AIRTABLE_TABLE_NAME;
  const searchField = options.searchField || 'Phone';

  if (!apiKey || apiKey === 'your_airtable_api_key_or_pat_here') {
    throw new Error('Airtable API key (or Personal Access Token) is not configured.');
  }
  if (!baseId || baseId === 'your_airtable_base_id_here') {
    throw new Error('Airtable Base ID is not configured.');
  }
  if (!tableName) {
    throw new Error('Airtable Table Name is not configured.');
  }

  const searchVal = fields[searchField];
  if (!searchVal) {
    throw new Error(`Deduplication field "${searchField}" is missing in the payload.`);
  }

  // 1. Search for existing record by phone number (or searchField)
  // Airtable formula format: {Phone} = '9876543210'
  const filterFormula = `{${searchField}} = '${searchVal.toString().trim()}'`;
  const encodedTableName = encodeURIComponent(tableName);
  const searchUrl = `https://api.airtable.com/v0/${baseId}/${encodedTableName}?filterByFormula=${encodeURIComponent(filterFormula)}`;

  const headers = {
    'Authorization': `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  };

  let existingRecords;
  try {
    const searchResponse = await makeRequest(searchUrl, {
      method: 'GET',
      headers
    });
    existingRecords = searchResponse.records || [];
  } catch (err) {
    throw new Error(`Airtable lookup failed for deduplication: ${err.message}`);
  }

  // 2. Perform Insert or Update
  if (existingRecords.length > 0) {
    // Record exists -> UPDATE (PATCH)
    const existingRecord = existingRecords[0];
    const recordId = existingRecord.id;
    console.log(`[AIRTABLE SYNC]: Duplicate record found for ${searchField}: ${searchVal} (Record ID: ${recordId}). Updating...`);

    const updateUrl = `https://api.airtable.com/v0/${baseId}/${encodedTableName}/${recordId}`;
    const updateBody = {
      fields: {
        ...fields
      }
    };

    try {
      const response = await makeRequest(updateUrl, {
        method: 'PATCH',
        headers,
        body: updateBody
      });
      return {
        success: true,
        action: 'UPDATE',
        recordId,
        data: response
      };
    } catch (err) {
      throw new Error(`Failed to update duplicate record in Airtable: ${err.message}`);
    }
  } else {
    // Record does not exist -> INSERT (POST)
    console.log(`[AIRTABLE SYNC]: No duplicate found for ${searchField}: ${searchVal}. Inserting new record...`);

    const insertUrl = `https://api.airtable.com/v0/${baseId}/${encodedTableName}`;
    const insertBody = {
      records: [
        {
          fields
        }
      ]
    };

    try {
      const response = await makeRequest(insertUrl, {
        method: 'POST',
        headers,
        body: insertBody
      });
      return {
        success: true,
        action: 'INSERT',
        recordId: response.records[0].id,
        data: response.records[0]
      };
    } catch (err) {
      throw new Error(`Failed to insert new record into Airtable: ${err.message}`);
    }
  }
}

module.exports = {
  fetchAudienceRecords,
  makeRequest,
  mapFormDataToAirtable,
  upsertAudienceRecord
};
