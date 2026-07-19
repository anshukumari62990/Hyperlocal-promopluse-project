const http = require('http');
const https = require('https');
const { URL } = require('url');
const config = require('../config/config');

// Default webhook URL from config
const DEFAULT_WEBHOOK_URL = config.n8n.webhookUrl;

/**
 * Triggers the n8n campaign completion webhook.
 * Makes a POST request with the campaign details.
 * 
 * @param {object} payload - Webhook payload
 * @param {string} payload.campaignId - Unique ID of the campaign
 * @param {string} payload.status - Status of the campaign (e.g. 'completed')
 * @param {string} [payload.workflowName] - Name/ID of the current workflow (makes trigger configurable)
 * @param {string} [payload.baseId] - Airtable Base ID
 * @param {string} [payload.tableName] - Airtable Table Name
 * @param {string} [payload.googleSpreadsheetId] - Target Google Spreadsheet ID
 * @param {object} [options] - Additional request options
 * @param {string} [options.webhookUrl] - Override target webhook URL
 * @returns {Promise<object>} Response from n8n
 */
function triggerCampaignCompletionWebhook(payload, options = {}) {
  return new Promise((resolve, reject) => {
    let rawUrl = options.webhookUrl || DEFAULT_WEBHOOK_URL;

    // Validate webhook configuration
    if (!rawUrl || rawUrl === 'your_n8n_webhook_url_here') {
      return reject(new Error('n8n Webhook URL is not configured.'));
    }

    if (!payload.campaignId) {
      return reject(new Error('Missing required field: campaignId'));
    }
    if (!payload.status) {
      return reject(new Error('Missing required field: status'));
    }

    // Support dynamic workflowName parameter replacement in the webhook URL
    if (payload.workflowName) {
      rawUrl = rawUrl.replace(':workflowName', encodeURIComponent(payload.workflowName));
    }

    let urlObj;
    try {
      urlObj = new URL(rawUrl);
    } catch (err) {
      return reject(new Error(`Invalid Webhook URL format: ${err.message}`));
    }

    const postData = JSON.stringify(payload);

    const requestOptions = {
      hostname: urlObj.hostname,
      port: urlObj.port || (urlObj.protocol === 'https:' ? 443 : 80),
      path: urlObj.pathname + urlObj.search,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData)
      }
    };

    // Choose the appropriate module based on protocol
    const client = urlObj.protocol === 'https:' ? https : http;

    const req = client.request(requestOptions, (res) => {
      let data = '';

      res.on('data', (chunk) => {
        data += chunk;
      });

      res.on('end', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          return reject(
            new Error(`n8n Webhook failed with status ${res.statusCode}: ${data || res.statusMessage}`)
          );
        }

        try {
          // n8n webhooks might return plain text (e.g. "Workflow started") or JSON
          let responsePayload;
          try {
            responsePayload = JSON.parse(data);
          } catch (e) {
            responsePayload = { response: data };
          }
          resolve({
            statusCode: res.statusCode,
            body: responsePayload
          });
        } catch (error) {
          reject(new Error(`Failed to process webhook response: ${error.message}`));
        }
      });
    });

    req.on('error', (error) => {
      reject(new Error(`Webhook connection failed: ${error.message}`));
    });

    // Write body data and close request
    req.write(postData);
    req.end();
  });
}

module.exports = {
  triggerCampaignCompletionWebhook
};
