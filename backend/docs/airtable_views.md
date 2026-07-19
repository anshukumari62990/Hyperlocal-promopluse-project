# Configuring the Airtable Feedback Dashboard View

To allow campaign managers and stakeholders to review and filter ingested audience feedback, you must create a dedicated Grid View in your Airtable base. Since Airtable views cannot be created programmatically via the API, follow this step-by-step guide to set it up manually.

---

## Step 1: Add the Required Fields
Ensure your Airtable table (e.g., `Feedback` or `Audience`) contains the following fields with their appropriate types:

| Field Name | Airtable Field Type | Description |
| :--- | :--- | :--- |
| `message` | Long text | The raw incoming audience message. |
| `language` | Single select or Single line text | Detected language (e.g., Hindi, Tamil, Telugu). |
| `sentiment` | Single select | Calculated sentiment (e.g., Positive, Neutral, Negative). |
| `intent` | Single select | Detected customer intent (e.g., Buy, Query, Complaint, Unsubscribe). |
| `error_status` | Checkbox or Single select | Indication of processing/API errors (e.g., `true` or Checked if an error occurred). |

---

## Step 2: Create the "Feedback Dashboard" View
1. Open your base in **Airtable**.
2. In the left-hand sidebar, click the **+** icon next to **Grid** under the **Create...** section.
3. Name the new view `Feedback Dashboard` and click **Create new view**.
4. Hide any unnecessary system columns by clicking **Hide fields** in the toolbar, keeping only: `message`, `language`, `sentiment`, `intent`, and `error_status`.

---

## Step 3: Configure Filters (Acceptance Criteria)
Campaign managers can filter responses directly in this view:
* **Filter by Sentiment**: Click **Filter** $\rightarrow$ **Add condition** $\rightarrow$ `Where sentiment is [Positive / Neutral / Negative]`.
* **Filter by Intent**: Click **Filter** $\rightarrow$ **Add condition** $\rightarrow$ `Where intent is [Buy / Complaint / etc.]`.
* **Filter by Error Status**: Click **Filter** $\rightarrow$ **Add condition** $\rightarrow$ `Where error_status is checked`.

---

## Step 4: Share the View with Stakeholders
1. Click the **Share view** button in the toolbar of the `Feedback Dashboard` view (it has a link icon).
2. Click **Create a shareable grid view link**.
3. Copy the generated URL (e.g., `https://airtable.com/shrXXXXXXXXXXXXXX`).
4. You can send this link to campaign managers and stakeholders. They will be able to view, search, and apply filters in real-time without needing full edit permissions to the base.

---

## Developer Integration
The backend is configured to fetch records specifically from this view. When querying the Airtable API, pass the view parameter:
```javascript
const records = await fetchAudienceRecords({
  tableName: 'Feedback',
  view: 'Feedback Dashboard'
});
```
This restricts the returned records to only those currently visible in the dashboard view, inheriting any filters configured inside Airtable.
