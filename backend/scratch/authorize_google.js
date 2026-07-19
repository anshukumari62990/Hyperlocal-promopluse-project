const readline = require('readline');
const { google } = require('googleapis');
const fs = require('fs').promises;
const path = require('path');
const dotenv = require('dotenv');

// Load env
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const config = require('../config/config');

const SCOPES = ['https://www.googleapis.com/auth/spreadsheets'];

async function authorize() {
  const credentialsPath = config.google.credentialsPath;
  const tokenPath = config.google.tokenPath;

  if (!credentialsPath) {
    console.error('Error: GOOGLE_CREDENTIALS_PATH is not configured in .env file.');
    process.exit(1);
  }

  // Load client secrets from local file
  let credentials;
  try {
    const content = await fs.readFile(credentialsPath, 'utf8');
    credentials = JSON.parse(content);
  } catch (err) {
    console.error(`Error loading client secret file at ${credentialsPath}:`, err.message);
    process.exit(1);
  }

  const { client_secret, client_id, redirect_uris } = credentials.installed || credentials.web;
  const oAuth2Client = new google.auth.OAuth2(
    client_id,
    client_secret,
    redirect_uris[0]
  );

  // Check if we have previously stored a token.
  try {
    const token = await fs.readFile(tokenPath, 'utf8');
    oAuth2Client.setCredentials(JSON.parse(token));
    console.log(`Already authorized! Stored token found at: ${tokenPath}`);
    console.log('You can run the application or tests. If you need to re-authorize, delete that token file.');
    return oAuth2Client;
  } catch (err) {
    return getNewToken(oAuth2Client, tokenPath);
  }
}

function getNewToken(oAuth2Client, tokenPath) {
  const authUrl = oAuth2Client.generateAuthUrl({
    access_type: 'offline',
    scope: SCOPES,
    prompt: 'consent'
  });
  console.log('Authorize this app by visiting this url:');
  console.log(authUrl);
  console.log('\nAfter authorizing, you will be redirected to localhost (which might fail to load - that is fine).');
  console.log('Copy the "code" query parameter from the URL bar.');

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve, reject) => {
    rl.question('Enter the code here: ', (code) => {
      rl.close();
      oAuth2Client.getToken(code.trim(), async (err, token) => {
        if (err) {
          console.error('Error retrieving access token:', err.message);
          return reject(err);
        }
        oAuth2Client.setCredentials(token);
        // Store the token to disk for later program executions
        try {
          // Ensure directory exists
          await fs.mkdir(path.dirname(tokenPath), { recursive: true });
          await fs.writeFile(tokenPath, JSON.stringify(token, null, 2));
          console.log('Token stored to:', tokenPath);
          resolve(oAuth2Client);
        } catch (fsErr) {
          console.error('Error storing the token file:', fsErr.message);
          reject(fsErr);
        }
      });
    });
  });
}

if (require.main === module) {
  authorize().then(() => {
    console.log('Authorization complete!');
  }).catch((err) => {
    console.error('Authorization failed:', err);
  });
}

module.exports = authorize;
