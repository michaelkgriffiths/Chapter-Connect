---
name: docx-to-pdf / combined-PDF generation on Replit
description: How to convert .docx and assemble multi-document combined PDFs server-side in this repo (no LibreOffice).
---

# Building PDFs (and combining .docx + uploaded PDFs) server-side

**There is NO LibreOffice / soffice on Replit.** The working approach in this repo:

- `mammoth` converts a `.docx` Buffer → HTML fragment (`mammoth.convertToHtml({ buffer })`).
- Render HTML → PDF with the shared puppeteer browser (`launchBrowser()` from
  `server/kappaSigScraper.ts`), `page.setJavaScriptEnabled(false)`.
- **When everything is HTML/.docx, render ONE combined HTML doc once** (CSS
  `page-break` rules between sections) — no merge lib needed.
- **When the bundle must also include already-PDF uploads** (e.g. recommendation
  letters that can be .docx OR .pdf), you CANNOT do it in one HTML pass. Build the
  document as ordered "parts": render each HTML part to its own PDF, pass uploaded
  PDFs through as-is, then concatenate all parts **in array order** with `pdf-lib`
  (`PDFDocument.create()` + `copyPages`). `pdf-lib` is the merge lib in this repo.

Reference implementation: `server/colonyPetition.ts` (`generateFinalPetitionPdf`
builds an ordered `parts` array → `renderHtmlDocsToPdfs` for HTML parts in one
browser pass → `mergePdfBuffers` via pdf-lib). Helpers are generic for reuse.

**Why:** Replit has mammoth + puppeteer-core + pdf-lib but not LibreOffice. HTML-only
bundles render once; mixed HTML+PDF bundles need pdf-lib to merge binary PDFs because
puppeteer can't embed an existing PDF into rendered HTML.

**How to apply:**
- Download uploaded files via `ObjectStorageService.getObjectEntityFile(objectPath)`
  then `.download()` (objectPath must start with `/objects/`).
- Validate/passthrough PDFs with `PDFDocument.load(buf)` (catch corrupt/encrypted →
  substitute an explanatory placeholder page so one bad upload can't abort the build).
- Ordering: `storage.getColonyFiles()` returns **newest-first**; if you need stable
  document order, sort explicitly (e.g. `uploadedAt ASC, id ASC`) before merging.
