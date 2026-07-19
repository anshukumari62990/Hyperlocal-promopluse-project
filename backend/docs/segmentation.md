# Audience Segmentation System

This document outlines the segments and rules used to classify the target audience for hyperlocal marketing campaigns in Hyperlocal-promopluse.

## Overview
The audience segmentation engine dynamically categorizes customers based on their purchase recency, purchase frequency, monetary value (spend), and join dates. It processes datasets fetched from Airtable and assigns each record a primary segment.

---

## Segment Definitions & Rules

### 1. High-Value
* **Description**: Extremely valuable, active customers who purchase frequently or spend significantly.
* **Target Strategy**: Loyalty programs, exclusive sneak peeks, premium/bulk offers.
* **Rules**:
  * **Recency**: Must have purchased in the last 60 days.
  * **Monetary / Frequency**: Total spend is $\ge$ 5,000 INR **OR** total purchase count is $\ge$ 5.

### 2. Lapsed
* **Description**: Customers who previously purchased but have not returned recently, posing a high churn risk.
* **Target Strategy**: Win-back offers, reactivation discounts, "we miss you" localized campaigns.
* **Rules**:
  * **Recency**: Last purchase date was $>$ 90 days ago.

### 3. New
* **Description**: Customers who registered or made their first purchase recently.
* **Target Strategy**: Welcome offers, onboarding tips, follow-up feedback surveys.
* **Rules**:
  * **Recency**: Joined/registered in the last 30 days.
  * **Frequency**: Purchase count is $\le$ 1.

### 4. Active / Regular
* **Description**: Normal, steady customers who buy regularly but do not exceed the high-value spending thresholds.
* **Target Strategy**: Mid-tier coupons, cross-selling related categories, replenishment reminders.
* **Rules**:
  * **Recency**: Purchased within the last 90 days.
  * **Monetary / Frequency**: Total spend is $<$ 5,000 INR and purchase count is $<$ 5.

### 5. Cold / Uncategorized
* **Description**: Records that do not fit any of the above criteria (e.g., missing purchase dates, newly imported leads with no purchase history).
* **Target Strategy**: Introductory offers, brand awareness material.

---

## Technical Configuration
The segmentation logic is implemented as a pure, configurable function in `backend/services/segmentationService.js`. 

### Field Mappings
The segmenter operates on any dataset by allowing custom mappings for standard fields:
* `TotalSpend` (numeric)
* `PurchaseCount` (numeric)
* `LastPurchaseDate` (ISO Date string)
* `JoinDate` (ISO Date string)

### Configurable Thresholds
All key numeric constants (e.g. 5,000 INR spend, 90-day lapsed period) can be customized at runtime by passing an options object to the segmenter.
