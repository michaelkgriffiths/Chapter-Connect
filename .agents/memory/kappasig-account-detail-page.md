---
name: kappasig.net account detail page DOM
description: Why scraping the chapter "account page" needs a classic-detail-table pattern, not just Lightning patterns
---

The chapter account page (`/s/account/<sfId>/<slug>?isdtp=p1`) renders as the
**classic Salesforce detail table**, NOT a Lightning record layout: fields are
`<td class="labelCol">Label</td><td class="dataCol">Value</td>` pairs, often two
field-pairs per `<tr>`. Reading the table in DOM order gives a clean
label,value,label,value sequence (two-column visual order).

**Why it matters:** the shared `extractFaceDetailFromPage` DOM patterns were all
Lightning-oriented (`.slds-form-element`, `dl/dt/dd`, `th+td`). None matched
`labelCol/dataCol`, so lookup fields (University, Parent Organization) — rendered
as `<a>` links inside `dataCol` — were never captured. Network UI-API for this
page returns those as raw Salesforce IDs (or nothing), so the card showed blanks
(frontend hides 15–18 char IDs).

**How to apply:** keep a `labelCol → next dataCol sibling` extraction pattern.
For lookups in true Lightning pages use `force-lookup`/`records-hoverable-link`
(never a generic `a[href]` — it grabs help/hover links and can poison FACE data,
which shares this same extractor). When letting a DOM value override a network
Salesforce-ID value, gate it behind a plausible-name check (has letters, not a
URL, not a bare number, 2–120 chars). Addresses come as one multi-line `dataCol`;
read with `innerText` (not textContent) to preserve line breaks for stacked
display.
