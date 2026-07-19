/**
 * Audience Segmentation Service
 * Processes audience records fetched from Airtable and assigns them to segments based on configurable rules.
 */

// Default configuration thresholds and mappings
const DEFAULT_THRESHOLDS = {
  highValueSpend: 5000,
  highValuePurchaseCount: 5,
  highValueRecencyDays: 60,
  lapsedDays: 90,
  newJoinDays: 30
};

const DEFAULT_FIELD_MAP = {
  totalSpend: 'TotalSpend',
  purchaseCount: 'PurchaseCount',
  lastPurchaseDate: 'LastPurchaseDate',
  joinDate: 'JoinDate'
};

/**
 * Calculates the number of days elapsed between a date string and a reference date.
 * 
 * @param {string} dateString - ISO date string
 * @param {Date} refDate - The reference Date object
 * @returns {number} Number of days elapsed (Infinity if invalid or empty date)
 */
function getDaysElapsed(dateString, refDate) {
  if (!dateString) return Infinity;
  const date = new Date(dateString);
  if (isNaN(date.getTime())) return Infinity;
  
  // Calculate difference in milliseconds
  const diffTime = refDate.getTime() - date.getTime();
  // Convert to days (rounded up)
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
}

/**
 * Segments a single audience record based on rules.
 * 
 * @param {object} record - Flat audience record
 * @param {object} thresholds - Segmentation thresholds
 * @param {object} fieldMap - Mapping of fields to access record properties
 * @param {Date} refDate - Date to use for recency calculations
 * @returns {string} The assigned segment name
 */
function determineSegment(record, thresholds, fieldMap, refDate) {
  // Extract and normalize values using the field mappings (supporting both direct and nested fields if available)
  const getVal = (key, defaultVal) => {
    const fieldName = fieldMap[key];
    // Try root-level property first, then fall back to nested record.fields
    if (record[fieldName] !== undefined) return record[fieldName];
    if (record.fields && record.fields[fieldName] !== undefined) return record.fields[fieldName];
    return defaultVal;
  };

  const totalSpend = parseFloat(getVal('totalSpend', 0)) || 0;
  const purchaseCount = parseInt(getVal('purchaseCount', 0), 10) || 0;
  const lastPurchaseDate = getVal('lastPurchaseDate', null);
  const joinDate = getVal('joinDate', record.createdTime || null);

  const daysSinceLastPurchase = getDaysElapsed(lastPurchaseDate, refDate);
  const daysSinceJoin = getDaysElapsed(joinDate, refDate);

  // Apply Segmentation Rules in strict precedence order:
  
  // 1. Lapsed Customer
  // Has purchased before, but not in the last 90 days
  if (lastPurchaseDate && daysSinceLastPurchase > thresholds.lapsedDays) {
    return 'Lapsed';
  }

  // 2. High-Value Customer
  // Purchased recently (within 60 days) and meets spend or frequency thresholds
  if (
    daysSinceLastPurchase <= thresholds.highValueRecencyDays &&
    (totalSpend >= thresholds.highValueSpend || purchaseCount >= thresholds.highValuePurchaseCount)
  ) {
    return 'High-Value';
  }

  // 3. New Customer
  // Joined in the last 30 days and has done at most 1 purchase (so they aren't already high-value or lapsed)
  if (daysSinceJoin <= thresholds.newJoinDays && purchaseCount <= 1) {
    return 'New';
  }

  // 4. Regular / Active Customer
  // Has purchased within the last 90 days, but doesn't meet the High-Value or New criteria
  if (lastPurchaseDate && daysSinceLastPurchase <= thresholds.lapsedDays) {
    return 'Active';
  }

  // 5. Cold / Uncategorized
  // No purchases, or joined a long time ago without purchasing
  return 'Cold';
}

/**
 * Segments an array of audience records.
 * Can be run on any dataset fetched from Airtable.
 * 
 * @param {Array<object>} records - Array of audience records
 * @param {object} [options] - Configuration options
 * @param {object} [options.thresholds] - Custom segmentation thresholds
 * @param {object} [options.fieldMap] - Custom field mappings for Airtable record keys
 * @param {string|Date} [options.currentDate] - Reference date to calculate recency (defaults to now)
 * @returns {Array<object>} The records with an added 'segment' property
 */
function segmentAudience(records, options = {}) {
  if (!Array.isArray(records)) {
    throw new Error('Input records must be an array.');
  }

  // Merge default and custom options
  const thresholds = { ...DEFAULT_THRESHOLDS, ...options.thresholds };
  const fieldMap = { ...DEFAULT_FIELD_MAP, ...options.fieldMap };
  const refDate = options.currentDate ? new Date(options.currentDate) : new Date();

  if (isNaN(refDate.getTime())) {
    throw new Error('Invalid currentDate option provided.');
  }

  return records.map(record => {
    const segment = determineSegment(record, thresholds, fieldMap, refDate);
    
    // Return a shallow copy with the assigned segment
    return {
      ...record,
      segment
    };
  });
}

module.exports = {
  segmentAudience,
  determineSegment,
  DEFAULT_THRESHOLDS,
  DEFAULT_FIELD_MAP
};
