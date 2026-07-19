const dotenv = require('dotenv');
const path = require('path');

// Load environment variables from the .env file in the backend directory
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const config = {
  openai: {
    apiKey: process.env.OPENAI_API_KEY || '',
  },
  airtable: {
    apiKey: process.env.AIRTABLE_API_KEY || '',
    baseId: process.env.AIRTABLE_BASE_ID || '',
    tableName: process.env.AIRTABLE_TABLE_NAME || 'Audience',
  },
  n8n: {
    webhookUrl: process.env.N8N_WEBHOOK_URL || '',
  },
  google: {
    credentialsPath: process.env.GOOGLE_CREDENTIALS_PATH || '',
    tokenPath: process.env.GOOGLE_TOKEN_PATH || '',
    spreadsheetId: process.env.GOOGLE_SPREADSHEET_ID || '',
  },
  port: parseInt(process.env.PORT, 10) || 5000,
};

// Config validation helper
function validateConfig() {
  const missingVars = [];

  if (!config.openai.apiKey || config.openai.apiKey.startsWith('your_openai_api_key')) {
    missingVars.push('OPENAI_API_KEY');
  }
  if (!config.airtable.apiKey || config.airtable.apiKey.startsWith('your_airtable_api_key')) {
    missingVars.push('AIRTABLE_API_KEY');
  }
  if (!config.airtable.baseId || config.airtable.baseId.startsWith('your_airtable_base_id')) {
    missingVars.push('AIRTABLE_BASE_ID');
  }
  if (!config.google.credentialsPath) {
    missingVars.push('GOOGLE_CREDENTIALS_PATH');
  }
  if (!config.google.tokenPath) {
    missingVars.push('GOOGLE_TOKEN_PATH');
  }

  if (missingVars.length > 0) {
    console.warn(`[CONFIG WARNING]: The following configurations are using default/placeholder values or are missing: ${missingVars.join(', ')}.`);
    console.warn('Please update the backend/.env file with valid API keys, paths and IDs for full functionality.\n');
  }
}

// Perform validation on startup
validateConfig();

module.exports = config;
