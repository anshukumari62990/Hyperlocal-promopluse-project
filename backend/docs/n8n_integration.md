# n8n Workflow Integration for Campaign Sync

This document details the configuration and design of the n8n workflow trigger that initiates a Google Sheets synchronization once a campaign workflow completes successfully.

## System Architecture

```mermaid
sequenceDiagram
    participant App as Backend Service
    participant n8n as n8n Workflow
    participant AT as Airtable API
    participant GS as Google Sheets API

    App->>n8n: POST /campaign-completed (Webhook)
    Note over n8n: Verify Campaign Status & Lock Sync
    n8n->>AT: GET /records (Check SyncStatus)
    alt Already Synced or Syncing
        n8n-->>App: Halt (Prevent duplicate sync)
    else Status is Ready
        n8n->>AT: PATCH /records (Set SyncStatus = 'Syncing')
        Note over n8n: Perform Sheets Synchronization
        n8n->>GS: POST /sync (Write records)
        n8n->>AT: PATCH /records (Set SyncStatus = 'Synced')
        n8n-->>App: Sync Completed Successfully
    end
```

---

## Prevent Partial and Duplicate Syncs
To satisfy the strict requirement of **no duplicate or partial syncs**, the workflow implements a **Status Lock Pattern**:
1. **Idempotency Key**: Each completion trigger must include a unique `campaignId`.
2. **Pre-Sync check**: The workflow queries Airtable/database using `campaignId` to verify if the campaign has already been synced or is currently syncing.
3. **Optimistic Lock**: The workflow immediately changes the status to `Syncing` before starting the Google Sheets write. Any concurrent trigger requests for the same `campaignId` will fail the pre-sync check and abort.
4. **Post-Sync mark**: Only when all records are successfully written to Google Sheets is the status marked as `Synced`.

---

## n8n Workflow Configuration
You can find the JSON workflow template at `backend/n8n/campaign_completion_workflow.json`.

### How to Import the Workflow:
1. Open your **n8n instance**.
2. Click **Workflows** $\rightarrow$ **Add Workflow** (or select an existing one).
3. Open the top-right menu (three dots) and select **Import from File**.
4. Upload `campaign_completion_workflow.json`.

### Workflow Variables & Customization:
To make the trigger configurable for different workflows:
* The **Webhook Node** is configured with a dynamic parameter `/:workflowName/campaign-completed` or reads the `workflowName` header from the payload.
* The Google Sheets and Airtable nodes use expressions like `{{$json["body"]["campaignId"]}}` to dynamically bind data.
* Webhook trigger path can be changed to match different campaign environments (development vs production).
