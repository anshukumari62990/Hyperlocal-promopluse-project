const { google } = require('googleapis');
const fs = require('fs').promises;
const authorize = require('../scratch/authorize_google');
const config = require('../config/config');

/**
 * Gets an authenticated Google Sheets API client.
 * Supports both Google Service Account credentials and OAuth2 desktop client secrets.
 * @returns {Promise<object>} Google Sheets client
 */
async function getSheetsClient() {
  const credentialsPath = config.google.credentialsPath;

  if (credentialsPath) {
    try {
      const content = await fs.readFile(credentialsPath, 'utf8');
      const credentials = JSON.parse(content);

      if (credentials.type === 'service_account') {
        // Use Google Service Account JWT authentication
        const auth = new google.auth.GoogleAuth({
          credentials,
          scopes: ['https://www.googleapis.com/auth/spreadsheets'],
        });
        console.log('[SHEETS AUTH]: Successfully authenticated using Google Service Account credentials.');
        return google.sheets({ version: 'v4', auth });
      }
    } catch (err) {
      console.warn(`[SHEETS AUTH WARNING]: Failed to read or parse credentials as Service Account: ${err.message}. Falling back to OAuth2 flow.`);
    }
  }

  // Fallback: standard desktop OAuth2 client flow
  const auth = await authorize();
  return google.sheets({ version: 'v4', auth });
}

/**
 * Initializes a new sheet/tab for workflow status tracking and formats the columns.
 * Columns created: Run ID, Status, Timestamp, Error Message
 * 
 * @param {string} spreadsheetId - The target spreadsheet ID
 * @param {string} [sheetTitle] - Title of the sheet (default: 'Workflow Status')
 * @returns {Promise<object>} Response containing details of the sheet initialization
 */
async function initializeSheet(spreadsheetId, sheetTitle = 'Workflow Status') {
  const targetId = spreadsheetId || config.google.spreadsheetId;
  if (!targetId) {
    throw new Error('Spreadsheet ID is required but not configured or provided.');
  }

  const sheets = await getSheetsClient();

  // 1. Get spreadsheet metadata to check if the sheet already exists
  let spreadsheet;
  try {
    spreadsheet = await sheets.spreadsheets.get({
      spreadsheetId: targetId,
    });
  } catch (err) {
    throw new Error(`Failed to fetch spreadsheet metadata: ${err.message}`);
  }

  const existingSheets = spreadsheet.data.sheets || [];
  let targetSheet = existingSheets.find(
    (s) => s.properties && s.properties.title === sheetTitle
  );

  let sheetId;
  let isCreated = false;

  if (targetSheet) {
    sheetId = targetSheet.properties.sheetId;
    console.log(`Sheet "${sheetTitle}" already exists (ID: ${sheetId}). Formatting will be updated.`);
  } else {
    // 2. Add the sheet since it does not exist
    console.log(`Sheet "${sheetTitle}" does not exist. Creating it...`);
    try {
      const addResponse = await sheets.spreadsheets.batchUpdate({
        spreadsheetId: targetId,
        requestBody: {
          requests: [
            {
              addSheet: {
                properties: {
                  title: sheetTitle,
                  gridProperties: {
                    rowCount: 1000,
                    columnCount: 10,
                  },
                },
              },
            },
          ],
        },
      });

      const addSheetResult = addResponse.data.replies[0].addSheet;
      sheetId = addSheetResult.properties.sheetId;
      isCreated = true;
      console.log(`Successfully created sheet "${sheetTitle}" (ID: ${sheetId})`);
    } catch (err) {
      throw new Error(`Failed to create sheet "${sheetTitle}": ${err.message}`);
    }
  }

  // 3. Write Headers: Run ID, Status, Timestamp, Error Message
  const headers = ['Run ID', 'Status', 'Timestamp', 'Error Message'];
  try {
    await sheets.spreadsheets.values.update({
      spreadsheetId: targetId,
      range: `${sheetTitle}!A1:D1`,
      valueInputOption: 'RAW',
      requestBody: {
        values: [headers],
      },
    });
    console.log(`Header columns written to "${sheetTitle}!A1:D1"`);
  } catch (err) {
    throw new Error(`Failed to write headers to sheet: ${err.message}`);
  }

  // 4. Format Headers, Auto-size Columns, and Add Conditional Formatting for Statuses
  // We want a premium look: Slate-gray header background, bold white text, center-aligned, and auto-resized column widths.
  // We also configure red/green cell fills for visual status distinction.
  const requests = [
    {
      repeatCell: {
        range: {
          sheetId: sheetId,
          startRowIndex: 0,
          endRowIndex: 1,
          startColumnIndex: 0,
          endColumnIndex: headers.length,
        },
        cell: {
          userEnteredFormat: {
            backgroundColor: {
              red: 0.23, // Slate/charcoal theme
              green: 0.28,
              blue: 0.36,
            },
            textFormat: {
              bold: true,
              fontSize: 11,
              foregroundColor: {
                red: 1.0,
                green: 1.0,
                blue: 1.0,
              },
            },
            horizontalAlignment: 'CENTER',
            verticalAlignment: 'MIDDLE',
          },
        },
        fields: 'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)',
      },
    },
    {
      autoResizeDimensions: {
        dimensions: {
          sheetId: sheetId,
          dimension: 'COLUMNS',
          startIndex: 0,
          endIndex: headers.length,
        },
      },
    },
  ];

  if (isCreated) {
    requests.push(
      {
        addConditionalFormatRule: {
          rule: {
            ranges: [
              {
                sheetId: sheetId,
                startRowIndex: 1,
                startColumnIndex: 1,
                endColumnIndex: 2,
              },
            ],
            booleanRule: {
              condition: {
                type: 'TEXT_CONTAINS',
                values: [{ userEnteredValue: 'SUCCESS' }],
              },
              format: {
                backgroundColor: { red: 0.85, green: 0.95, blue: 0.85 },
                textFormat: { foregroundColor: { red: 0.1, green: 0.5, blue: 0.1 }, bold: true },
              },
            },
          },
          index: 0,
        },
      },
      {
        addConditionalFormatRule: {
          rule: {
            ranges: [
              {
                sheetId: sheetId,
                startRowIndex: 1,
                startColumnIndex: 1,
                endColumnIndex: 2,
              },
            ],
            booleanRule: {
              condition: {
                type: 'TEXT_CONTAINS',
                values: [{ userEnteredValue: 'FAILURE' }],
              },
              format: {
                backgroundColor: { red: 0.98, green: 0.85, blue: 0.85 },
                textFormat: { foregroundColor: { red: 0.7, green: 0.1, blue: 0.1 }, bold: true },
              },
            },
          },
          index: 1,
        },
      }
    );
  }

  try {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId: targetId,
      requestBody: {
        requests,
      },
    });
    console.log(`Formatting and column auto-resizing applied to "${sheetTitle}"`);
  } catch (err) {
    console.warn(`Warning: Failed to format sheet columns: ${err.message}`);
  }

  return {
    success: true,
    sheetTitle,
    sheetId,
    isCreated,
    spreadsheetId: targetId,
  };
}

/**
 * Appends a workflow run status log row to the status sheet.
 * 
 * @param {string} spreadsheetId - The target spreadsheet ID
 * @param {object} logData - The status payload data
 * @param {string} logData.runId - Unique ID of the run/campaign
 * @param {string} logData.status - Status (e.g. 'SUCCESS' or 'FAILURE')
 * @param {string} [logData.timestamp] - ISO timestamp string (defaults to current time)
 * @param {string} [logData.errorMessage] - Detailed error message if failed
 * @param {string} [sheetTitle] - Title of the sheet (default: 'Workflow Status')
 * @returns {Promise<object>} Result of the append operation
 */
async function appendWorkflowStatus(spreadsheetId, logData, sheetTitle = 'Workflow Status') {
  const targetId = spreadsheetId || config.google.spreadsheetId;
  if (!targetId) {
    throw new Error('Spreadsheet ID is required but not configured or provided.');
  }

  // Handle missing required fields
  if (!logData || !logData.runId) {
    throw new Error('Missing required log field: runId');
  }
  if (!logData.status) {
    throw new Error('Missing required log field: status');
  }

  const sheets = await getSheetsClient();

  // Data Transformation 1: Normalize status string (adds visual status emoji indicators)
  const rawStatus = logData.status.toString().trim().toUpperCase();
  const formattedStatus = rawStatus.includes('SUCCESS') 
    ? '🟢 SUCCESS' 
    : '🔴 FAILURE';

  // Data Transformation 2: Robust timestamp parsing (ISO 8601, Unix timestamps, or fallback)
  let parsedTimestamp = new Date().toISOString();
  if (logData.timestamp) {
    try {
      let dateVal = new Date(logData.timestamp);
      // Support Unix numerical timestamps passed as string or number
      if (isNaN(dateVal.getTime()) && !isNaN(Number(logData.timestamp))) {
        dateVal = new Date(Number(logData.timestamp));
      }
      if (!isNaN(dateVal.getTime())) {
        parsedTimestamp = dateVal.toISOString();
      }
    } catch (e) {
      console.warn(`[SHEETS SYNC WARNING]: Failed to parse timestamp "${logData.timestamp}". Falling back to current ISO time.`);
    }
  }

  // Handle missing optional fields & ignore extra fields (by explicitly mapping only the correct columns)
  const errorMessage = logData.errorMessage ? logData.errorMessage.toString().trim() : '';

  const values = [[
    logData.runId.toString().trim(),
    formattedStatus,
    parsedTimestamp,
    errorMessage
  ]];

  try {
    const appendResponse = await sheets.spreadsheets.values.append({
      spreadsheetId: targetId,
      range: `${sheetTitle}!A:D`,
      valueInputOption: 'USER_ENTERED',
      insertDataOption: 'INSERT_ROWS',
      requestBody: {
        values,
      },
    });

    console.log(`Successfully logged status to sheets: ${formattedStatus} for Run ID ${logData.runId}`);
    return {
      success: true,
      updatedRange: appendResponse.data.updates.updatedRange,
      values: values[0]
    };
  } catch (err) {
    throw new Error(`Failed to append status to sheet: ${err.message}`);
  }
}

/**
 * Exports segmented audience list records into separate formatted tabs in the Google Sheet.
 * Clears old data in each tab before writing the new list to ensure no stale data remains.
 * 
 * @param {string} spreadsheetId - The target spreadsheet ID
 * @param {Array<object>} records - Array of audience records
 * @returns {Promise<object>} Export results summary
 */
async function exportAudienceSegments(spreadsheetId, records) {
  const targetId = spreadsheetId || config.google.spreadsheetId;
  if (!targetId) {
    throw new Error('Spreadsheet ID is required but not configured or provided.');
  }

  if (!records || !Array.isArray(records)) {
    throw new Error('Records must be a valid array of audience objects.');
  }

  // 1. Group records by Segment
  const groups = {};
  records.forEach(rec => {
    let segmentName = rec.Segment || (rec.fields && rec.fields.Segment) || 'Unsegmented';
    segmentName = segmentName.toString().trim();
    // Sanitize sheet tab title: max 30 chars, no special characters [*?:/\\\[\]]
    segmentName = segmentName.replace(/[*?:/\\\[\]]/g, '').substring(0, 30);
    if (!groups[segmentName]) {
      groups[segmentName] = [];
    }
    groups[segmentName].push(rec);
  });

  const sheets = await getSheetsClient();

  // 2. Fetch spreadsheet metadata to check which tabs already exist
  let spreadsheet;
  try {
    spreadsheet = await sheets.spreadsheets.get({
      spreadsheetId: targetId,
    });
  } catch (err) {
    throw new Error(`Failed to fetch spreadsheet metadata during export: ${err.message}`);
  }

  const existingSheets = spreadsheet.data.sheets || [];
  const results = [];

  // 3. For each segment group, write to its respective tab
  for (const [segmentName, groupRecords] of Object.entries(groups)) {
    let targetSheet = existingSheets.find(
      (s) => s.properties && s.properties.title === segmentName
    );

    let sheetId;
    let isCreated = false;

    if (targetSheet) {
      sheetId = targetSheet.properties.sheetId;
    } else {
      // Create new sheet tab
      try {
        const addResponse = await sheets.spreadsheets.batchUpdate({
          spreadsheetId: targetId,
          requestBody: {
            requests: [
              {
                addSheet: {
                  properties: {
                    title: segmentName,
                    gridProperties: {
                      rowCount: 1000,
                      columnCount: 10,
                    },
                  },
                },
              },
            ],
          },
        });
        const addSheetResult = addResponse.data.replies[0].addSheet;
        sheetId = addSheetResult.properties.sheetId;
        isCreated = true;
        // Track the newly created tab in local metadata list so we don't recreate it
        existingSheets.push(addSheetResult);
      } catch (err) {
        throw new Error(`Failed to create segment tab "${segmentName}": ${err.message}`);
      }
    }

    // Write Headers
    const headers = ['Name', 'Phone', 'Language', 'Status', 'Last Interaction'];
    try {
      await sheets.spreadsheets.values.update({
        spreadsheetId: targetId,
        range: `${segmentName}!A1:E1`,
        valueInputOption: 'RAW',
        requestBody: {
          values: [headers],
        },
      });
    } catch (err) {
      throw new Error(`Failed to write headers to tab "${segmentName}": ${err.message}`);
    }

    // Clear old data rows from previous exports (A2:E1000)
    try {
      await sheets.spreadsheets.values.clear({
        spreadsheetId: targetId,
        range: `${segmentName}!A2:E1000`,
      });
    } catch (err) {
      console.warn(`Warning: Failed to clear old values in tab "${segmentName}": ${err.message}`);
    }

    // Map records to rows
    const rows = groupRecords.map(rec => {
      const fields = rec.fields || rec;
      return [
        fields.Name || 'Unknown Customer',
        fields.Phone || '',
        fields.Language || 'Hindi',
        fields.Status || 'Active',
        fields.LastInteraction || rec.createdTime || new Date().toISOString()
      ];
    });

    // Write new data rows
    if (rows.length > 0) {
      try {
        await sheets.spreadsheets.values.update({
          spreadsheetId: targetId,
          range: `${segmentName}!A2`,
          valueInputOption: 'USER_ENTERED',
          requestBody: {
            values: rows,
          },
        });
      } catch (err) {
        throw new Error(`Failed to write audience data rows to tab "${segmentName}": ${err.message}`);
      }
    }

    // Apply Premium Formatting (Slate-gray headers, auto-resize columns)
    try {
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: targetId,
        requestBody: {
          requests: [
            {
              repeatCell: {
                range: {
                  sheetId: sheetId,
                  startRowIndex: 0,
                  endRowIndex: 1,
                  startColumnIndex: 0,
                  endColumnIndex: headers.length,
                },
                cell: {
                  userEnteredFormat: {
                    backgroundColor: { red: 0.23, green: 0.28, blue: 0.36 },
                    textFormat: {
                      bold: true,
                      fontSize: 11,
                      foregroundColor: { red: 1.0, green: 1.0, blue: 1.0 },
                    },
                    horizontalAlignment: 'CENTER',
                    verticalAlignment: 'MIDDLE',
                  },
                },
                fields: 'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)',
              },
            },
            {
              autoResizeDimensions: {
                dimensions: {
                  sheetId: sheetId,
                  dimension: 'COLUMNS',
                  startIndex: 0,
                  endIndex: headers.length,
                },
              },
            },
          ],
        },
      });
    } catch (err) {
      console.warn(`Warning: Failed to apply styling on tab "${segmentName}": ${err.message}`);
    }

    results.push({
      segment: segmentName,
      recordsCount: rows.length,
      isCreated,
    });
  }

  return {
    success: true,
    spreadsheetId: targetId,
    exportedSegments: results,
  };
}

module.exports = {
  getSheetsClient,
  initializeSheet,
  appendWorkflowStatus,
  exportAudienceSegments,
};
