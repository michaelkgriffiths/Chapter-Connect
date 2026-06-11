---
name: kappasig.net record-page extractor reuse
description: scrapeFaceDetailUrls works on ANY kappasig.net record page, and what its extractor silently drops
---

`scrapeFaceDetailUrls(username, password, urls[])` (server/kappaSigScraper.ts)
is **not FACE-specific**. It logs in to kappasig.net and network-intercepts the
Salesforce Aura/UI-API JSON for whatever Experience Cloud record page each URL
points at, returning `FaceDashboardDetail[]` with `.fields: {label,value}[]`.
Reuse it for any record page — FACE detail (`/s/detail/`), account
(`/s/account/`), etc. — instead of writing a new scraper.

**What its extractor silently drops (matters when reusing):**
- The Account/object `Name` field is SKIP-filtered, so "Organization Name" on an
  account page never comes through — source it from your own DB (e.g. `chapter.name`).
- Object-typed **compound** address values (BillingAddress/ShippingAddress) are
  skipped, BUT the individual component sub-fields (Billing Street/City/State/
  Postal/Country) ARE captured as separate string fields — reassemble the address
  from those.

**Why:** avoided duplicating the puppeteer login + interception logic for the
Chapter Summary feature; the only real work was URL building + field matching.

**How to apply:** when adding a feature that needs labeled fields off any
kappasig.net record page, build the URL, call `scrapeFaceDetailUrls` with a
single-element array, take `details[0].fields`, and match labels with tolerant
regexes (custom Salesforce labels can't be verified without live creds — keep an
"all fields" fallback in the UI).

## Record-type / Colony detection (account page)
The on-screen label for the Salesforce record type is **not stable** — it can
render as "Record Type", "Record Type Name", or "Account Record Type" depending
on layout. Match record type with a tolerant `label.includes("record type")`,
NOT strict equality, and skip values that look like a raw 15/18-char Salesforce
ID (the RecordTypeId lookup) so you keep the human-readable name ("Colony"/"Chapter").
**Why:** strict `=== "record type name"` silently failed to flag a real colony,
so the Colony Road Map tab never appeared. **How to apply:** colony status flows
from `chapters.record_type` containing "colony"; it's only set when an admin runs
the account-summary scrape, so a chapter must be re-fetched after this fix.
