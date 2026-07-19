const path = require('path');
const dotenv = require('dotenv');

// Load environment variables
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const config = require('../config/config');
const { initializeSheet } = require('../services/googleSheetsService');

async function runVerification() {
  console.log('--- Google Sheets Initialization Verification ---');
  
  const args = process.argv.slice(2);
  const spreadsheetId = args[0] || config.google.spreadsheetId;
  const sheetTitle = args[1] || 'Workflow Status';

  if (!spreadsheetId) {
    console.error('Error: Spreadsheet ID is required.');
    console.log('Usage: node scratch/verify_google_sheets.js <SPREADSHEET_ID> [SHEET_TITLE]');
    console.log('Or configure GOOGLE_SPREADSHEET_ID in backend/.env');
    process.exit(1);
  }

  console.log(`Target Spreadsheet ID: ${spreadsheetId}`);
  console.log(`Target Sheet Title   : ${sheetTitle}`);
  console.log('Attempting sheet initialization and column formatting...');

  try {
    const result = await initializeSheet(spreadsheetId, sheetTitle);
    console.log('\n--- SUCCESS ---');
    console.log('Result Detail:');
    console.log(JSON.stringify(result, null, 2));
    console.log('\nPlease check your Google Spreadsheet to verify that the sheet was created and formatted!');
  } catch (err) {
    console.error('\n--- FAILURE ---');
    console.error('Error occurred:', err.message);
    if (err.message.includes('auth') || err.message.includes('token') || err.message.includes('ENOENT')) {
      console.log('\nTip: Please run the authorization script first to generate your token:');
      console.log('  node scratch/authorize_google.js');
    }
    process.exit(1);
  }
}

runVerification();
