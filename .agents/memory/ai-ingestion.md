---
name: AI knowledge-base ingestion (kappasig.net)
description: Durable quirks for server/aiIngest.ts — how to run/test ingestion, OCR tooling limits, and undownloadable Salesforce file URLs.
---

# Running / testing ingestion
- Ingestion uses puppeteer (chromium). **Standalone/detached `tsx` scripts kill chromium** (dies in detached/setsid context; foreground bash gets killed ~45s, code 137). The only reliable way to trigger a real ingest is **through the persistent dev server** (POST `/api/ai/sources/:id/refresh`, admin auth), so the browser runs inside the long-lived server process.
- **Why:** chromium needs the long-lived parent process; one-off scripts and detached shells get reaped before/while it runs.
- Don't edit server code while an ingest is running — the workflow auto-restart kills the in-memory job and the source is left mid-clear.
- Completion signal: `ai_sources.last_status` is set NULL at ingest start, then `'ok'`/`'error'` at finish. Per-link failures do NOT fail the source; it still ends `ok`.

# Scanned-PDF OCR
- pdf-parse only reads a PDF's embedded text layer, so image-only ("scanned") PDFs yield near-nothing. OCR fallback rasterizes pages with **poppler `pdftoppm`** then reads each page image with OpenAI vision.
- **Environment:** only **poppler** is available. **tesseract and ghostscript are NOT installed** — don't reach for them. `ffmpeg`/`yt-dlp` exist (for video transcription).

# Undownloadable Salesforce file URLs (`#`-fragment)
- Some kappasig.net resource links point at Salesforce content-viewer URLs of the form `https://<host>.my.salesforce.com/sfc/p/#<id>/a/<...>/<...>` — the file identity lives in the `#fragment`.
- These **cannot be downloaded programmatically.** `fetch` drops the fragment; the Lightning viewer can't bootstrap from it; the postback path returns the distribution interstitial ("postback did not resolve").
- **De-hashing was tried and tested (convert `/sfc/p/#id/...` → `/sfc/p/id/...`) and it STILL fails** — the de-hashed path doesn't serve the file. Do not re-attempt this; it's an intractable edge case. Affected docs (e.g. "Branding & Style Guide", "Virtual Pledging Ceremony") need manual upload.
