// AI Knowledge Base ingestion engine.
//
// One entry point: ingestSource(sourceId, kappaSigUsername, kappaSigPassword).
// It launches puppeteer, logs into kappasig.net, walks the source page,
// downloads every linked PDF/DOCX/page (or transcribes every video),
// extracts text, chunks it, embeds it with OpenAI text-embedding-3-small,
// and writes ai_documents + ai_chunks rows. Progress flows through aiJobs.ts.

import { spawn } from "child_process";
import { createHash } from "crypto";
import { mkdtempSync, writeFileSync, readFileSync, unlinkSync, statSync, rmSync, readdirSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import OpenAI from "openai";
import { type Browser, type Page } from "puppeteer-core";
import { sql, eq, count as drizzleCount } from "drizzle-orm";
import { db } from "./db";
import { aiSources, aiDocuments } from "@shared/schema";
import { launchBrowser, loginToKappaSig, scrapeKappaSigTrainingVideos } from "./kappaSigScraper";
import { appendLog, updateJob, type AiJobState } from "./aiJobs";

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// ---------------------------------------------------------------------
// Chunking + embedding
// ---------------------------------------------------------------------

// Roughly 1000 tokens ≈ 4000 chars. 200-char overlap keeps context across
// boundaries so a sentence cut in half is still retrievable.
const CHUNK_SIZE = 3500;
const CHUNK_OVERLAP = 200;
const EMBED_MODEL = "text-embedding-3-small";
const EMBED_BATCH = 96;

function chunkText(text: string): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  if (clean.length <= CHUNK_SIZE) return [clean];
  const out: string[] = [];
  let i = 0;
  while (i < clean.length) {
    const end = Math.min(i + CHUNK_SIZE, clean.length);
    out.push(clean.slice(i, end));
    if (end === clean.length) break;
    i = end - CHUNK_OVERLAP;
  }
  return out;
}

async function embedBatch(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const res = await openai.embeddings.create({
    model: EMBED_MODEL,
    input: texts,
  });
  return res.data.map((d) => d.embedding);
}

// Approx token count for the token_count column (chars/4 is a fine estimate).
const approxTokens = (s: string) => Math.ceil(s.length / 4);

async function persistDocumentClean(args: {
  sourceId: number;
  title: string;
  url: string | null;
  kind: string;
  content: string;
  metadata: Record<string, unknown>;
}): Promise<{ docId: number; chunkCount: number }> {
  // Embed before any DB writes. If embedding fails we throw and write
  // nothing — no orphan doc rows. If it succeeds we insert the doc + all
  // its chunks inside a single transaction so partial state isn't possible.
  const chunks = chunkText(args.content);
  const embeddings: number[][] = [];
  for (let i = 0; i < chunks.length; i += EMBED_BATCH) {
    const slice = chunks.slice(i, i + EMBED_BATCH);
    const batch = await embedBatch(slice);
    embeddings.push(...batch);
  }

  let docId = -1;
  await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(aiDocuments)
      .values({
        sourceId: args.sourceId,
        title: args.title,
        url: args.url,
        kind: args.kind,
        content: args.content,
        objectKey: null,
        metadata: args.metadata,
      })
      .returning({ id: aiDocuments.id });
    docId = row.id;

    for (let i = 0; i < chunks.length; i++) {
      const vecLiteral = "[" + embeddings[i].join(",") + "]";
      await tx.execute(sql`
        INSERT INTO ai_chunks (document_id, chunk_index, content, token_count, embedding)
        VALUES (${docId}, ${i}, ${chunks[i]}, ${approxTokens(chunks[i])}, ${vecLiteral}::vector)
      `);
    }
  });
  return { docId, chunkCount: chunks.length };
}

// ---------------------------------------------------------------------
// OCR fallback for image-based ("scanned") PDFs
// ---------------------------------------------------------------------

// Cap how many pages we OCR per PDF so a giant scan can't run away on cost.
const OCR_MAX_PAGES = 60;

/**
 * Transcribe an image-based ("scanned") PDF. `pdf-parse` only reads a PDF's
 * embedded text layer, so a document that is really just scanned page images
 * yields almost nothing. Here we rasterize each page to a PNG with poppler's
 * `pdftoppm`, then ask OpenAI's vision model to read the text off each page.
 * Returns the concatenated transcription, or "" if nothing could be read.
 */
async function ocrPdfBuffer(buf: Buffer): Promise<string> {
  const tmp = mkdtempSync(join(tmpdir(), "aiocr-"));
  const pdfPath = join(tmp, "in.pdf");
  try {
    writeFileSync(pdfPath, buf);
    // Rasterize to page-1.png, page-2.png, ... at 150 DPI (good text legibility
    // without huge images). Cap pages at the source (`-f 1 -l N`) so a giant scan
    // can't run away on CPU/disk before we slice. 5-minute hard cap on top.
    await runProcess(
      "pdftoppm",
      ["-png", "-r", "150", "-f", "1", "-l", String(OCR_MAX_PAGES), pdfPath, join(tmp, "page")],
      5 * 60_000,
    );
    const pngs = readdirSync(tmp)
      .filter((f) => f.startsWith("page") && f.endsWith(".png"))
      .sort((a, b) => {
        const na = parseInt(a.match(/(\d+)\.png$/)?.[1] || "0", 10);
        const nb = parseInt(b.match(/(\d+)\.png$/)?.[1] || "0", 10);
        return na - nb;
      })
      .slice(0, OCR_MAX_PAGES);
    if (pngs.length === 0) return "";
    const parts: string[] = [];
    for (let i = 0; i < pngs.length; i++) {
      const b64 = readFileSync(join(tmp, pngs[i])).toString("base64");
      try {
        const res = await openai.chat.completions.create({
          model: "gpt-4o-mini",
          temperature: 0,
          max_tokens: 4096,
          messages: [
            {
              role: "user",
              content: [
                {
                  type: "text",
                  text:
                    "Transcribe ALL text visible on this document page exactly as written. " +
                    "Preserve headings, lists, and table structure as readable plain text. " +
                    "Output only the transcribed text with no commentary or preamble. " +
                    "If the page contains no readable text, output nothing.",
                },
                {
                  type: "image_url",
                  image_url: { url: `data:image/png;base64,${b64}`, detail: "high" },
                },
              ],
            },
          ],
        }, { timeout: 90_000 });
        const pageText = (res.choices[0]?.message?.content || "").trim();
        if (pageText) parts.push(pageText);
      } catch (err: any) {
        console.error(`[ai-ocr] page ${i + 1}/${pngs.length} failed: ${err?.message || err}`);
      }
    }
    return parts.join("\n\n");
  } finally {
    try { rmSync(tmp, { recursive: true, force: true }); } catch {}
  }
}

// ---------------------------------------------------------------------
// File text extraction
// ---------------------------------------------------------------------

async function extractTextFromBuffer(buf: Buffer, mime: string, filename: string): Promise<{ text: string; pages?: number }> {
  const lower = filename.toLowerCase();
  if (mime.includes("pdf") || lower.endsWith(".pdf")) {
    // pdf-parse v2 exposes a `PDFParse` class (no default callable export).
    const { PDFParse } = await import("pdf-parse");
    const parser = new PDFParse({ data: new Uint8Array(buf) });
    let text = "";
    let pages: number | undefined;
    try {
      const data = await parser.getText();
      text = data.text || "";
      pages = data.total;
    } finally {
      await parser.destroy().catch(() => {});
    }
    // Image-based ("scanned") PDFs expose little or no text layer, so pdf-parse
    // returns almost nothing even though the file is large. Detect that and fall
    // back to OCR so the real content still lands in the knowledge base.
    const trimmedLen = text.trim().length;
    const perPage = trimmedLen / Math.max(pages || 1, 1);
    const bytesPerChar = buf.length / Math.max(trimmedLen, 1);
    // Only consider OCR for files big enough to plausibly hold page images
    // (born-digital stubs/forms stay small), then require a genuine text deficit:
    // little text per page OR a high bytes-per-char ratio (lots of bytes, almost
    // no text layer = scanned images).
    const looksScanned = buf.length > 100_000 && (perPage < 200 || bytesPerChar > 2000);
    if (looksScanned) {
      console.log(
        `[ai-ocr] "${filename}" looks scanned (${trimmedLen} chars, ${pages || "?"} pages, ` +
        `${Math.round(bytesPerChar)} bytes/char) — running OCR`,
      );
      try {
        const ocrText = await ocrPdfBuffer(buf);
        if (ocrText.trim().length > trimmedLen) {
          console.log(`[ai-ocr] "${filename}" OCR produced ${ocrText.trim().length} chars`);
          return { text: ocrText, pages };
        }
        console.log(`[ai-ocr] "${filename}" OCR added nothing usable — keeping original text`);
      } catch (err: any) {
        console.error(`[ai-ocr] "${filename}" OCR failed: ${err?.message || err}`);
      }
    }
    return { text, pages };
  }
  if (
    mime.includes("officedocument.wordprocessingml") ||
    mime.includes("msword") ||
    lower.endsWith(".docx") ||
    lower.endsWith(".doc")
  ) {
    const mammoth = await import("mammoth");
    const { value } = await mammoth.extractRawText({ buffer: buf });
    return { text: value || "" };
  }
  if (mime.includes("presentationml") || lower.endsWith(".pptx")) {
    return { text: await extractPptxText(buf) };
  }
  if (mime.includes("text/") || lower.endsWith(".txt") || lower.endsWith(".md") || lower.endsWith(".csv")) {
    return { text: buf.toString("utf8") };
  }
  // Unknown — return empty so we skip it.
  return { text: "" };
}

// Extract slide text from a .pptx (Office Open XML). A pptx is itself a zip;
// each slide's text lives in <a:t> runs inside ppt/slides/slideN.xml. We read
// the slides in numeric order and concatenate their text.
async function extractPptxText(buf: Buffer): Promise<string> {
  try {
    const AdmZip = (await import("adm-zip")).default;
    const zip = new AdmZip(buf);
    const slides = zip
      .getEntries()
      .filter((e) => /^ppt\/slides\/slide\d+\.xml$/.test(e.entryName))
      .sort((a, b) => {
        const na = parseInt(a.entryName.match(/slide(\d+)\.xml$/)![1], 10);
        const nb = parseInt(b.entryName.match(/slide(\d+)\.xml$/)![1], 10);
        return na - nb;
      });
    const parts: string[] = [];
    for (const slide of slides) {
      const xml = slide.getData().toString("utf8");
      const runs = xml.match(/<a:t>[\s\S]*?<\/a:t>/g) || [];
      const text = runs
        .map((r) => r.replace(/<\/?a:t>/g, ""))
        .join(" ")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'");
      if (text.trim()) parts.push(text.trim());
    }
    return parts.join("\n\n");
  } catch {
    return "";
  }
}

// ---------------------------------------------------------------------
// Authenticated fetch from a puppeteer session
// ---------------------------------------------------------------------

/**
 * Use the puppeteer session's cookies to fetch a URL via Node's native
 * fetch — this dodges browser CORS (Salesforce file URLs are cross-origin
 * relative to kappasig.net) and avoids marshalling large binary payloads
 * across the Puppeteer boundary as base64. Follows redirects.
 */
const AUTH_FETCH_UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36";

/**
 * Download a Salesforce content-distribution file (`/sfc/p/...` link) by
 * driving the Lightning "content viewer" in the real browser.
 *
 * Why this is necessary: a `/sfc/p/` link does NOT serve the binary. It serves
 * a tiny auto-submitting interstitial whose postback lands on a Lightning-Out
 * JavaScript viewer. The viewer — only once its JS runs — requests the file's
 * page renditions from:
 *   /sfc/dist/version/renditionDownload?rendition=JPGZ&versionId=068...&contentId=05T...&oid=00D...&d=/a/.../...&operationContext=DELIVERY
 * The `versionId`/`contentId`/`oid`/`d` params are not derivable without
 * executing that JS, so we navigate the page, capture the JPGZ rendition
 * request the viewer fires, then re-request the SAME url with
 * `rendition=ORIGINAL_Pdf` to get the actual document as a PDF (Salesforce
 * renders office docs to PDF too, which is ideal for text extraction).
 *
 * Returns null when this isn't a previewable SF doc (no rendition request
 * fired) so the caller can fall back to the generic postback path.
 */
async function fetchSalesforceRendition(
  page: Page,
  url: string,
): Promise<{ buffer: Buffer; contentType: string; filename: string } | { error: string } | null> {
  try {
    const rendWait = page
      .waitForResponse(
        (resp) => /\/sfc\/dist\/version\/renditionDownload\?.*versionId=/i.test(resp.url()),
        { timeout: 30000 },
      )
      .catch(() => null);
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => null);
    const rendResp = await rendWait;
    if (!rendResp) return null; // not a previewable SF doc — let caller fall back

    const cookies = await page.cookies(rendResp.url());
    const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join("; ");

    // Fetch the same rendition endpoint with a given `rendition` value. Returns
    // the raw bytes + response headers, or null on a non-OK response.
    const fetchRendition = async (
      renditionValue: string,
    ): Promise<{ buffer: Buffer; contentType: string; disposition: string } | null> => {
      let target: string;
      try {
        const u = new URL(rendResp.url());
        u.searchParams.set("rendition", renditionValue);
        target = u.toString();
      } catch {
        return null;
      }
      const r = await fetch(target, {
        headers: { Cookie: cookieHeader, "User-Agent": AUTH_FETCH_UA, Accept: "*/*" },
        redirect: "follow",
      });
      if (!r.ok) return null;
      return {
        buffer: Buffer.from(await r.arrayBuffer()),
        contentType: r.headers.get("content-type") || "",
        disposition: r.headers.get("content-disposition") || "",
      };
    };

    const isPdf = (b: Buffer) => b.subarray(0, 5).toString("latin1") === "%PDF-";
    const isZip = (b: Buffer) => b.subarray(0, 4).toString("latin1") === "PK\x03\x04";

    // Filename from the URL tail (the `d` param is opaque), used as a base.
    let baseName = "";
    try {
      baseName = (new URL(url).pathname.split("/").pop() || "").trim();
    } catch {
      /* ignore */
    }
    if (!baseName) baseName = "document";

    // Pull a filename out of a Content-Disposition header if present, so we get
    // the original extension (.docx/.pptx/.xlsx) for the extractor.
    const nameFromDisposition = (disp: string): string => {
      const star = disp.match(/filename\*=(?:UTF-8'')?["']?([^;"']+)/i);
      if (star?.[1]) {
        try { return decodeURIComponent(star[1]); } catch { return star[1]; }
      }
      const plain = disp.match(/filename=["']?([^;"']+)/i);
      return plain?.[1] || "";
    };

    // Detect an Office Open XML type by peeking inside the zip container.
    const sniffOoxml = async (b: Buffer): Promise<{ ext: string; contentType: string } | null> => {
      try {
        const AdmZip = (await import("adm-zip")).default;
        const names = new AdmZip(b).getEntries().map((e: any) => e.entryName as string);
        if (names.some((n: string) => n.startsWith("word/")))
          return { ext: ".docx", contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
        if (names.some((n: string) => n.startsWith("ppt/slides/")))
          return { ext: ".pptx", contentType: "application/vnd.openxmlformats-officedocument.presentationml.presentation" };
        if (names.some((n: string) => n.startsWith("xl/")))
          return { ext: ".xlsx", contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
      } catch {
        /* not a readable zip */
      }
      return null;
    };

    const finalize = (
      buffer: Buffer,
      contentType: string,
      ext: string,
      disposition: string,
    ): { buffer: Buffer; contentType: string; filename: string } => {
      let filename = nameFromDisposition(disposition) || baseName;
      if (!new RegExp(`\\${ext}$`, "i").test(filename)) {
        filename = filename.replace(/\.[a-z0-9]+$/i, "") + ext;
      }
      return { buffer, contentType, filename };
    };

    // Route a downloaded rendition to a usable document by sniffing the actual
    // bytes (Salesforce mislabels the content-type — e.g. it serves a Word doc's
    // .docx ZIP under `rendition=ORIGINAL_Pdf` with content-type application/pdf,
    // so we must trust the magic bytes, not the header).
    const route = async (
      resp: { buffer: Buffer; contentType: string; disposition: string } | null,
    ): Promise<{ buffer: Buffer; contentType: string; filename: string } | null> => {
      if (!resp || resp.buffer.length === 0) return null;
      if (isPdf(resp.buffer)) {
        return finalize(resp.buffer, "application/pdf", ".pdf", resp.disposition);
      }
      if (isZip(resp.buffer)) {
        const sniffed = await sniffOoxml(resp.buffer);
        if (sniffed) {
          return finalize(resp.buffer, sniffed.contentType, sniffed.ext, resp.disposition);
        }
      }
      return null;
    };

    // 1) `ORIGINAL_Pdf` serves native PDFs as real PDFs and office docs as their
    //    original OOXML container — both are usable once routed by magic bytes.
    const viaPdf = await route(await fetchRendition("ORIGINAL_Pdf"));
    if (viaPdf) return viaPdf;

    // 2) Fall back to the plain `ORIGINAL` rendition for any doc where the PDF
    //    rendition came back empty/unusable.
    const viaOriginal = await route(await fetchRendition("ORIGINAL"));
    if (viaOriginal) return viaOriginal;

    // Neither rendition yielded a usable document — fall back to postback path.
    return null;
  } catch (err: any) {
    return { error: err?.message || "rendition fetch failed" };
  }
}

async function authenticatedFetch(
  page: Page,
  url: string,
): Promise<{ buffer: Buffer; contentType: string; filename: string } | { error: string }> {
  try {
    // Salesforce content-distribution viewer links (`/sfc/p/`) never serve the
    // binary directly — drive the Lightning viewer to grab the real document.
    // If it's not a previewable doc (rendResult === null) fall through to the
    // generic postback path below.
    if (/\/sfc\/p\//i.test(url)) {
      const rendResult = await fetchSalesforceRendition(page, url);
      if (rendResult) return rendResult;
    }

    const cookieHeaderFor = async (u: string) => {
      // page.cookies(url) returns the cookies that the browser would send
      // for that URL — handles domain matching automatically.
      const cookies = await page.cookies(u);
      return cookies.map((c) => `${c.name}=${c.value}`).join("; ");
    };

    const UA = AUTH_FETCH_UA;

    let currentUrl = url;
    let r = await fetch(currentUrl, {
      headers: { Cookie: await cookieHeaderFor(currentUrl), "User-Agent": UA, Accept: "*/*" },
      redirect: "follow",
    });
    if (!r.ok) return { error: `HTTP ${r.status} ${r.statusText}` };

    let contentType = r.headers.get("content-type") || "application/octet-stream";
    let cd = r.headers.get("content-disposition") || "";
    let buffer = Buffer.from(await r.arrayBuffer());

    // Salesforce file links don't return the binary directly — they return a
    // tiny HTML "content distribution" page with an auto-submitting
    // <form id="postBack"> that JavaScript POSTs to the real file URL. Node's
    // fetch doesn't run that script, so we replicate the postback by hand:
    // parse the form action + hidden inputs and POST. Loop in case more than
    // one hop is required. Without this, the junk interstitial HTML gets
    // stored as the "document" and no PDF is ever transcribed.
    for (let hop = 0; hop < 3; hop++) {
      if (!contentType.includes("text/html") || buffer.length > 200_000) break;
      const html = buffer.toString("utf8");
      const post = parseSalesforcePostback(html, r.url || currentUrl);
      if (!post) break;
      currentUrl = post.action;
      r = await fetch(currentUrl, {
        method: "POST",
        headers: {
          Cookie: await cookieHeaderFor(currentUrl),
          "User-Agent": UA,
          Accept: "*/*",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: post.body,
        redirect: "follow",
      });
      if (!r.ok) return { error: `HTTP ${r.status} ${r.statusText} (postback)` };
      contentType = r.headers.get("content-type") || "application/octet-stream";
      cd = r.headers.get("content-disposition") || "";
      buffer = Buffer.from(await r.arrayBuffer());
    }

    // If we still have an HTML page, the download didn't resolve to a file.
    // Surface it explicitly rather than silently embedding HTML as a document.
    if (contentType.includes("text/html") && buffer.length < 200_000) {
      const head = buffer.toString("utf8", 0, 4000).toLowerCase();
      if (head.includes("<form") && (head.includes("password") || head.includes("login"))) {
        return { error: "Got login page instead of file — session cookies did not apply" };
      }
      if (head.includes("distributionpage") || head.includes('name="postback"') || head.includes("name='postback'")) {
        return { error: "Got Salesforce content-distribution page instead of file — postback did not resolve" };
      }
      return { error: "Got HTML instead of a downloadable file" };
    }

    const filenameMatch = cd.match(/filename\*?=(?:UTF-8'')?["']?([^"';]+)["']?/i);
    let filename = filenameMatch ? decodeURIComponent(filenameMatch[1]) : "";
    if (!filename) {
      try {
        filename = new URL(r.url || currentUrl).pathname.split("/").pop() || "file";
      } catch {
        filename = "file";
      }
    }
    return { buffer, contentType, filename };
  } catch (err: any) {
    return { error: err?.message || "fetch failed" };
  }
}

/**
 * Parse a Salesforce content-distribution interstitial. These pages contain
 * an auto-submitting `<form id="postBack" action="..." method="POST">` with
 * hidden inputs (notably `compositePageName`) that identify the file. Returns
 * the absolute POST URL and the url-encoded body, or null if this HTML isn't
 * a postback page.
 */
function parseSalesforcePostback(
  html: string,
  baseUrl: string,
): { action: string; body: string } | null {
  // Only act on the recognizable SF postback template.
  if (!/document\.postBack\.submit\(\)|name=["']postBack["']/i.test(html)) return null;

  const formMatch = html.match(/<form\b[^>]*\bname=["']postBack["'][^>]*>([\s\S]*?)<\/form>/i);
  if (!formMatch) return null;
  const formOpenTag = formMatch[0].slice(0, formMatch[0].indexOf(">") + 1);
  const formInner = formMatch[1];

  const actionMatch = formOpenTag.match(/\baction=["']([^"']+)["']/i);
  if (!actionMatch) return null;
  let absoluteAction: string;
  try {
    // new URL() drops any `#fragment` in the action automatically — the file
    // identity travels in the compositePageName hidden input, not the URL.
    absoluteAction = new URL(actionMatch[1], baseUrl).toString();
  } catch {
    return null;
  }

  const params = new URLSearchParams();
  const inputRe = /<input\b[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = inputRe.exec(formInner)) !== null) {
    const tag = m[0];
    const nameMatch = tag.match(/\bname=["']([^"']+)["']/i);
    if (!nameMatch) continue;
    const valueMatch = tag.match(/\bvalue=["']([^"']*)["']/i);
    params.append(nameMatch[1], valueMatch ? valueMatch[1] : "");
  }

  return { action: absoluteAction, body: params.toString() };
}

// ---------------------------------------------------------------------
// Page crawling
// ---------------------------------------------------------------------

interface DiscoveredLink {
  href: string;
  text: string;
}

async function discoverFileLinks(page: Page): Promise<DiscoveredLink[]> {
  // SF Lightning renders the resource list client-side. Poll the DOM for
  // file-shaped links (Salesforce file viewers or direct extensions) to
  // appear instead of guessing with a fixed sleep. Bail out as soon as we
  // find any, or after ~25s of no matches.
  await page.waitForSelector("a", { timeout: 30000 }).catch(() => {});
  await page
    .waitForFunction(
      () => {
        const anchors = Array.from(document.querySelectorAll("a[href]"));
        return anchors.some((a) => {
          const h = ((a as HTMLAnchorElement).href || "").toLowerCase();
          return (
            /\.(pdf|docx?|pptx?|xlsx?|txt|csv)(\?|$)/.test(h) ||
            h.includes("/sfc/p/") ||
            h.includes("/sfc/servlet.shepherd/") ||
            h.includes("/servlet/servlet.filedownload")
          );
        });
      },
      { timeout: 25000, polling: 500 },
    )
    .catch(() => {});
  // Small settle pause after the first file link appears, so additional
  // links rendered in the same tick are also captured.
  await new Promise((r) => setTimeout(r, 1500));

  const links: DiscoveredLink[] = await page.evaluate(() => {
    const anchors = Array.from(document.querySelectorAll("a[href]"));
    const out: { href: string; text: string }[] = [];
    for (const a of anchors) {
      const href = (a as HTMLAnchorElement).href;
      const text = ((a as HTMLAnchorElement).innerText || (a as HTMLAnchorElement).title || "").trim();
      if (!href) continue;
      out.push({ href, text });
    }
    return out;
  });

  // Keep only file-ish links: Salesforce file viewers (sfc/p), direct
  // file extensions, content downloads, etc. Drop nav, mailto, anchors.
  const seen = new Set<string>();
  const fileLike: DiscoveredLink[] = [];
  for (const l of links) {
    if (!l.href) continue;
    if (seen.has(l.href)) continue;
    if (l.href.startsWith("mailto:") || l.href.startsWith("tel:") || l.href.startsWith("javascript:")) continue;
    if (l.href.includes("#") && l.href.split("#")[0] === page.url().split("#")[0]) continue;

    const lower = l.href.toLowerCase();
    const isFileExt = /\.(pdf|docx?|pptx?|xlsx?|txt|csv)(\?|$)/.test(lower);
    const isSalesforceFile =
      lower.includes("/sfc/p/") ||
      lower.includes("/sfc/servlet.shepherd/") ||
      lower.includes("/servlet/servlet.filedownload");
    if (!isFileExt && !isSalesforceFile) continue;

    seen.add(l.href);
    fileLike.push(l);
  }
  return fileLike;
}

// ---------------------------------------------------------------------
// Video transcription
// ---------------------------------------------------------------------

interface DiscoveredVideo {
  src: string;
  title: string;
  pageUrl: string;
}

/**
 * Walk the training-videos list page and extract every video item's
 * src URL. We try a few strategies because the page may render videos
 * as <video> tags, as <iframe> embeds, or as click-to-play tiles.
 */
async function discoverVideos(browser: Browser, listPage: Page): Promise<DiscoveredVideo[]> {
  // First pass: anchor links pointing at individual video pages.
  // Poll for the SF Lightning content to render video/detail links instead
  // of guessing with a fixed sleep — production renders much slower than dev.
  await listPage.waitForSelector("a, video, iframe", { timeout: 30000 }).catch(() => {});
  await listPage
    .waitForFunction(
      () => {
        if (document.querySelector("video[src], video source[src]")) return true;
        return Array.from(document.querySelectorAll("a[href]")).some((a) => {
          const h = (a as HTMLAnchorElement).href || "";
          return h.includes("/s/detail/") || h.includes("/s/training-video");
        });
      },
      { timeout: 25000, polling: 500 },
    )
    .catch(() => {});
  await new Promise((r) => setTimeout(r, 1500));

  const videoLinks: { href: string; text: string }[] = await listPage.evaluate(() => {
    const out: { href: string; text: string }[] = [];
    // Strategy A: native <video> on the list page
    document.querySelectorAll("video[src], video source[src]").forEach((v) => {
      const src = (v as HTMLVideoElement | HTMLSourceElement).src;
      if (src) out.push({ href: src, text: (v as HTMLElement).getAttribute("aria-label") || "" });
    });
    // Strategy B: Salesforce CMS detail links — typically /s/detail/<id> or category cards
    document.querySelectorAll("a[href*='/s/detail/'], a[href*='/s/training-video']").forEach((a) => {
      const href = (a as HTMLAnchorElement).href;
      const text = ((a as HTMLAnchorElement).innerText || "").trim();
      if (href) out.push({ href, text });
    });
    return out;
  });

  const found: DiscoveredVideo[] = [];
  const seen = new Set<string>();

  // If the list page already had inline <video> tags, capture them directly.
  for (const v of videoLinks) {
    if (v.href.match(/\.(mp4|webm|m4v|mov)(\?|$)/i) && !seen.has(v.href)) {
      seen.add(v.href);
      found.push({ src: v.href, title: v.text || "Video", pageUrl: listPage.url() });
    }
  }

  // Visit each detail link and try to pull a <video> src.
  const detailLinks = videoLinks.filter((v) => !v.href.match(/\.(mp4|webm|m4v|mov)(\?|$)/i));
  for (const link of detailLinks.slice(0, 100)) {
    if (seen.has(link.href)) continue;
    seen.add(link.href);
    let detail: Page | null = null;
    try {
      detail = await browser.newPage();
      await detail.goto(link.href, { waitUntil: "networkidle2", timeout: 45000 });
      await new Promise((r) => setTimeout(r, 3000));
      const vid: { src: string; title: string } | null = await detail.evaluate(() => {
        const v = document.querySelector("video[src], video source[src]") as HTMLVideoElement | HTMLSourceElement | null;
        const src = v?.src || "";
        const title = document.title || "";
        if (!src) return null;
        return { src, title };
      });
      if (vid?.src && !seen.has(vid.src)) {
        seen.add(vid.src);
        found.push({ src: vid.src, title: vid.title || link.text || "Video", pageUrl: link.href });
      }
    } catch {
      // ignore one bad detail page
    } finally {
      if (detail) await detail.close().catch(() => {});
    }
  }
  return found;
}

/**
 * Download a video via authenticated fetch, extract audio to a small
 * mp3 (mono, 22kHz, 32 kbps — Whisper handles this fine), send to
 * Whisper, return the transcript text. Returns null on any failure.
 */
async function transcribeVideo(page: Page, video: DiscoveredVideo): Promise<{ text: string; durationSec?: number } | null> {
  const fetched = await authenticatedFetch(page, video.src);
  if ("error" in fetched || fetched.buffer.length === 0) return null;

  const tmp = mkdtempSync(join(tmpdir(), "aivideo-"));
  const videoPath = join(tmp, `in-${createHash("sha1").update(video.src).digest("hex").slice(0, 8)}.bin`);
  const audioPath = join(tmp, "out.mp3");
  writeFileSync(videoPath, fetched.buffer);

  try {
    await new Promise<void>((resolve, reject) => {
      const ff = spawn("ffmpeg", [
        "-y",
        "-i", videoPath,
        "-vn",
        "-ac", "1",
        "-ar", "22050",
        "-b:a", "32k",
        "-f", "mp3",
        audioPath,
      ]);
      let stderr = "";
      ff.stderr.on("data", (d) => { stderr += d.toString(); });
      ff.on("error", reject);
      ff.on("close", (code) => {
        if (code === 0) resolve();
        else reject(new Error(`ffmpeg exited ${code}: ${stderr.slice(-500)}`));
      });
    });

    const size = statSync(audioPath).size;
    if (size > 24 * 1024 * 1024) {
      // Whisper hard cap is 25 MB. Skip very long videos for now —
      // user can split + re-upload manually if needed.
      return { text: `[Video too long to transcribe in one chunk (${(size / 1024 / 1024).toFixed(1)} MB audio). Skipped.]` };
    }

    const fileBuf = readFileSync(audioPath);
    const blob = new Blob([fileBuf], { type: "audio/mpeg" });
    const file = new File([blob], "audio.mp3", { type: "audio/mpeg" });
    const result = await openai.audio.transcriptions.create({
      file,
      model: "whisper-1",
      response_format: "verbose_json",
    });
    return {
      text: (result as any).text || "",
      durationSec: (result as any).duration,
    };
  } finally {
    try { rmSync(tmp, { recursive: true, force: true }); } catch {}
  }
}

// ---------------------------------------------------------------------
// Source-kind dispatchers
// ---------------------------------------------------------------------

async function ingestResourceListSource(args: {
  sourceId: number;
  url: string;
  title: string;
  browser: Browser;
  page: Page;
  log: (s: string) => void;
  progress: (p: Partial<AiJobState>) => void;
}): Promise<number> {
  const { sourceId, url, title, page, log, progress } = args;
  log(`Loading ${url}`);
  // networkidle2 never settles on SF Lightning pages in production.
  // Use domcontentloaded + short settle; discoverFileLinks polls for content.
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await new Promise((r) => setTimeout(r, 2000));

  // Capture the page text itself as a document so chat can cite the
  // landing page directly.
  const pageText: string = await page.evaluate(() => (document.body as HTMLElement).innerText || "");
  if (pageText.trim().length > 200) {
    log(`Indexing page text (${pageText.length} chars)`);
    const { chunkCount } = await persistDocumentClean({
      sourceId,
      title: `${title} — overview`,
      url,
      kind: "page",
      content: pageText,
      metadata: { length: pageText.length },
    });
    log(`  → ${chunkCount} chunks`);
    progress({ documentsProcessed: 1 });
  }

  const links = await discoverFileLinks(page);
  log(`Found ${links.length} file link(s)`);
  progress({ documentsFound: links.length + 1 });

  let processed = pageText.trim().length > 200 ? 1 : 0;
  for (const link of links) {
    try {
      log(`Fetching: ${link.text || link.href}`);
      const fetched = await authenticatedFetch(page, link.href);
      if ("error" in fetched) {
        log(`  ✗ download failed: ${fetched.error}`);
        processed++;
        progress({ documentsProcessed: processed });
        continue;
      }
      if (fetched.buffer.length === 0) {
        log(`  ✗ empty response`);
        processed++;
        progress({ documentsProcessed: processed });
        continue;
      }
      const { text, pages } = await extractTextFromBuffer(fetched.buffer, fetched.contentType, fetched.filename);
      if (!text || text.trim().length < 30) {
        log(`  ✗ no extractable text (${fetched.filename}, ${fetched.contentType})`);
        processed++;
        progress({ documentsProcessed: processed });
        continue;
      }
      const kind = fetched.filename.toLowerCase().endsWith(".pdf") ? "pdf"
        : fetched.filename.toLowerCase().match(/\.docx?$/) ? "docx"
        : "file";
      const { chunkCount } = await persistDocumentClean({
        sourceId,
        title: link.text || fetched.filename,
        url: link.href,
        kind,
        content: text,
        metadata: {
          bytes: fetched.buffer.length,
          mimeType: fetched.contentType,
          filename: fetched.filename,
          ...(pages ? { pages } : {}),
        },
      });
      log(`  ✓ ${fetched.filename} (${fetched.buffer.length} bytes, ${chunkCount} chunks)`);
    } catch (err: any) {
      log(`  ✗ error: ${err?.message || err}`);
    }
    processed++;
    progress({ documentsProcessed: processed });
  }
  return processed;
}

/**
 * Fetch an XML sitemap (or sitemap index) and return every `<loc>` URL it
 * lists. If a loc points at another `.xml` sitemap, recurse one level so a
 * sitemap index resolves to its child entries. Fetches the raw XML over plain
 * HTTP (not via the browser) so XSL-styled sitemaps still parse — see below.
 */
async function collectSitemapUrls(
  sitemapUrl: string,
  log: (s: string) => void,
  depth = 0,
): Promise<string[]> {
  if (depth > 2) return [];
  // Fetch the sitemap as RAW text via Node's native fetch rather than routing
  // it through Puppeteer. WordPress/Yoast sitemaps ship an `<?xml-stylesheet?>`
  // XSL directive, so a headless browser transforms the XML into an HTML table
  // for display and `response.text()` then returns that rendered HTML — with no
  // `<loc>` tags left to parse (yielding zero URLs and tripping the fail-closed
  // guards). A plain fetch returns the real XML. These sitemaps are public, so
  // no browser session / auth cookies are needed.
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    let xml: string;
    try {
      const resp = await fetch(sitemapUrl, {
        redirect: "follow",
        signal: controller.signal,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
          Accept: "application/xml,text/xml,*/*",
        },
      });
      if (!resp.ok) {
        log(`  ⚠ sitemap ${sitemapUrl} → HTTP ${resp.status}`);
        return [];
      }
      xml = await resp.text();
    } finally {
      clearTimeout(timer);
    }
    const locs = Array.from(xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)).map((m) => m[1].trim());
    const out: string[] = [];
    for (const loc of locs) {
      if (/\.xml(\?.*)?$/i.test(loc)) {
        out.push(...await collectSitemapUrls(loc, log, depth + 1));
      } else {
        out.push(loc);
      }
    }
    return out;
  } catch (e: any) {
    log(`  ⚠ sitemap ${sitemapUrl} failed: ${e?.message || e}`);
    return [];
  }
}

/**
 * Recursive same-domain crawler. BFS from the root URL, following only
 * internal links, deduping by normalized URL, skipping any path that
 * starts with one of `excludePaths` or any URL listed in `excludeSitemaps`.
 * Page text only — no file downloads, no auth (used for public marketing sites).
 */
async function ingestSiteCrawl(args: {
  sourceId: number;
  url: string;
  title: string;
  page: Page;
  config: any;
  log: (s: string) => void;
  progress: (p: Partial<AiJobState>) => void;
}): Promise<number> {
  const { sourceId, url: rootUrl, title, page, config, log, progress } = args;
  const root = new URL(rootUrl);
  const host = root.host;
  const excludePaths: string[] = Array.isArray(config?.excludePaths) ? config.excludePaths : [];
  const excludeSitemaps: string[] = Array.isArray(config?.excludeSitemaps) ? config.excludeSitemaps : [];
  const includeSitemaps: string[] = Array.isArray(config?.includeSitemaps) ? config.includeSitemaps : [];
  const seedSitemaps: string[] = Array.isArray(config?.seedSitemaps) ? config.seedSitemaps : [];
  const maxPages: number = typeof config?.maxPages === "number" ? config.maxPages : 1000;

  // Canonical form of an internal URL: same-host, strip hash + trailing slash.
  // Returns null for off-host, non-http, or obvious non-html asset URLs.
  const canonical = (u: string): string | null => {
    try {
      const x = new URL(u, rootUrl);
      if (x.host !== host) return null;
      if (!/^https?:$/.test(x.protocol)) return null;
      if (/\.(pdf|docx?|pptx?|xlsx?|zip|jpg|jpeg|png|gif|svg|webp|mp4|mp3|webm|ico|css|js|woff2?)(\?.*)?$/i.test(x.pathname)) return null;
      x.hash = "";
      const path = x.pathname.replace(/\/+$/, "") || "/";
      return `${x.protocol}//${x.host}${path}${x.search}`;
    } catch {
      return null;
    }
  };

  // URLs pulled from `excludeSitemaps` (e.g. a WordPress post-sitemap.xml) are
  // skipped entirely. This is how we exclude a "blog" whose posts live at
  // root-level slugs and so can't be matched by an `excludePaths` prefix.
  const excludedUrls = new Set<string>();
  for (const sm of excludeSitemaps) {
    const locs = await collectSitemapUrls(sm, log);
    let added = 0;
    for (const loc of locs) {
      const c = canonical(loc);
      if (c) { excludedUrls.add(c); added++; }
    }
    log(`Excluding ${added} URL(s) listed in sitemap ${sm}`);
    // Fail closed: a configured exclude-sitemap that yields nothing almost
    // certainly means the fetch/parse broke. Abort rather than silently
    // crawling (and indexing) the very content we were told to skip.
    if (added === 0) {
      throw new Error(
        `excludeSitemaps was configured (${sm}) but no URLs were collected — ` +
        `aborting so excluded pages aren't crawled. Check that the sitemap is reachable.`,
      );
    }
  }

  // URLs pulled from `includeSitemaps` restrict the crawl to *only* those URLs
  // (plus exclude filters). This makes a focused source — e.g. a blog whose
  // posts live at root-level slugs — that indexes exactly the sitemap's pages
  // and never wanders into the rest of the site by following links.
  const includedUrls = new Set<string>();
  for (const sm of includeSitemaps) {
    const locs = await collectSitemapUrls(sm, log);
    let added = 0;
    for (const loc of locs) {
      const c = canonical(loc);
      if (!c) continue;
      let pathname: string;
      try { pathname = new URL(c).pathname; } catch { continue; }
      if (excludePaths.some((p) => pathname.startsWith(p))) continue;
      if (excludedUrls.has(c)) continue;
      includedUrls.add(c);
      added++;
    }
    log(`Including ${added} URL(s) from sitemap ${sm}`);
  }
  // Fail closed: configured include-sitemaps that collectively yield nothing
  // means the fetch/parse broke — abort rather than indexing an empty source.
  if (includeSitemaps.length > 0 && includedUrls.size === 0) {
    throw new Error(
      `includeSitemaps was configured (${includeSitemaps.join(", ")}) but no URLs ` +
      `were collected — aborting. Check that the sitemap(s) are reachable.`,
    );
  }
  const restrictToInclude = includedUrls.size > 0;

  // URLs from `seedSitemaps` are added to the initial crawl queue but do NOT
  // restrict link-following (unlike includeSitemaps). This guarantees every
  // page listed in e.g. page-sitemap.xml gets crawled even if it isn't linked
  // from the nav, while the BFS still discovers anything else. Best-effort:
  // not fail-closed, since the link crawl already covers the site on its own.
  const seedSitemapUrls: string[] = [];
  if (!restrictToInclude) {
    for (const sm of seedSitemaps) {
      const locs = await collectSitemapUrls(sm, log);
      for (const loc of locs) seedSitemapUrls.push(loc);
      log(`Seeding ${locs.length} URL(s) from sitemap ${sm}`);
    }
  }

  // Normalize a URL for dedup, applying exclude-path prefixes, the
  // sitemap-derived exclusion set, and (when restricted) the include set.
  const normalize = (u: string): string | null => {
    const c = canonical(u);
    if (!c) return null;
    let pathname: string;
    try { pathname = new URL(c).pathname; } catch { return null; }
    for (const p of excludePaths) {
      if (pathname.startsWith(p)) return null;
    }
    if (excludedUrls.has(c)) return null;
    if (restrictToInclude && !includedUrls.has(c)) return null;
    return c;
  };

  const visited = new Set<string>();
  const queue: string[] = [];
  if (restrictToInclude) {
    // Seed directly from the include set — the root URL itself (e.g. /blog/)
    // is usually a listing page that isn't in the post sitemap.
    for (const u of Array.from(includedUrls)) queue.push(u);
  } else {
    const seedNorm = normalize(rootUrl);
    if (seedNorm) queue.push(seedNorm);
    for (const u of seedSitemapUrls) {
      const n = normalize(u);
      if (n && !queue.includes(n)) queue.push(n);
    }
  }

  // Text-only crawl: we only need each page's innerText + links, never its
  // imagery. Abort image/media/font/stylesheet requests so the browser doesn't
  // download or hold page pictures in memory. This makes every page load far
  // lighter AND faster, so heavy image-laden pages stop timing out — previously
  // a timeout dropped the page's text *and* the links leading off it, leaving
  // parts of the site uncrawled.
  await page.setRequestInterception(true);
  page.on("request", (req) => {
    const type = req.resourceType();
    try {
      if (type === "image" || type === "media" || type === "font" || type === "stylesheet") {
        req.abort();
      } else {
        req.continue();
      }
    } catch {
      // Request may already be handled/aborted — ignore.
    }
  });

  let processed = 0;
  let indexed = 0;
  progress({ documentsFound: 1 });

  while (queue.length > 0 && visited.size < maxPages) {
    const current = queue.shift()!;
    if (visited.has(current)) continue;
    visited.add(current);

    try {
      log(`[${visited.size}/${maxPages}] ${current}`);
      // Wait for network idle so JS-injected nav/footer links fully render
      // before we harvest them (domcontentloaded misses those and undercounts
      // pages). With images/media/fonts/CSS already blocked above, there's very
      // little network traffic, so idle is reached quickly and cheaply.
      const resp = await page.goto(current, { waitUntil: "networkidle2", timeout: 45000 });
      if (!resp || !resp.ok()) {
        log(`  ✗ HTTP ${resp?.status() || "?"}`);
        processed++;
        progress({ documentsProcessed: processed });
        continue;
      }
      // Bail out early on non-HTML responses.
      const ct = resp.headers()["content-type"] || "";
      if (!ct.includes("text/html")) {
        processed++;
        progress({ documentsProcessed: processed });
        continue;
      }

      // Extract page text + every same-origin link.
      const { text, pageTitle, links } = await page.evaluate(() => {
        // Strip noise before reading innerText.
        document.querySelectorAll("script,style,nav,footer,header,noscript").forEach((el) => el.remove());
        const t = (document.body as HTMLElement)?.innerText || "";
        const titleEl = document.querySelector("title");
        const hrefs: string[] = [];
        document.querySelectorAll("a[href]").forEach((a) => {
          const h = (a as HTMLAnchorElement).href;
          if (h) hrefs.push(h);
        });
        return { text: t, pageTitle: titleEl?.textContent || "", links: hrefs };
      });

      if (text && text.trim().length >= 200) {
        const docTitle = (pageTitle || current).trim().slice(0, 200) || current;
        const { chunkCount } = await persistDocumentClean({
          sourceId,
          title: docTitle,
          url: current,
          kind: "page",
          content: text,
          metadata: { length: text.length },
        });
        indexed++;
        log(`  ✓ ${docTitle} (${chunkCount} chunks)`);
      } else {
        log(`  · too short, skipped`);
      }

      // Enqueue new internal links.
      for (const href of links) {
        const n = normalize(href);
        if (n && !visited.has(n) && !queue.includes(n)) queue.push(n);
      }
      progress({ documentsFound: visited.size + queue.length });
    } catch (err: any) {
      log(`  ✗ error: ${err?.message || err}`);
    }
    processed++;
    progress({ documentsProcessed: processed });
    // Be polite — small delay between pages.
    await new Promise((r) => setTimeout(r, 250));
  }

  log(`Crawl complete: visited ${visited.size}, indexed ${indexed}`);
  return indexed;
}

// Safety limits for in-memory zip handling (zip-bomb / OOM defense).
const MAX_ZIP_BYTES = 250 * 1024 * 1024;     // reject archives over 250 MB
const MAX_ZIP_ENTRIES = 500;                  // cap number of files imported
const MAX_ENTRY_BYTES = 75 * 1024 * 1024;     // skip any single file over 75 MB
const MAX_TOTAL_BYTES = 750 * 1024 * 1024;    // cap total decompressed bytes

// Navigate a headless browser to a URL that triggers a file download and
// return the downloaded bytes. Used for hosts (like Dropbox folder links)
// that serve an HTML interstitial to plain HTTP clients and only deliver the
// real file through their in-page JavaScript download flow.
async function downloadViaBrowser(args: {
  page: Page;
  dlUrl: string;
  downloadDir: string;
  log: (s: string) => void;
  timeoutMs?: number;
}): Promise<Buffer> {
  const { page, dlUrl, downloadDir, log, timeoutMs = 180_000 } = args;
  const client = await page.createCDPSession();
  try {
    await client.send("Page.setDownloadBehavior", { behavior: "allow", downloadPath: downloadDir });

    // Navigating straight to a download URL aborts the navigation once the
    // download starts — that ERR_ABORTED is expected, not a failure.
    try {
      await page.goto(dlUrl, { waitUntil: "domcontentloaded", timeout: 60_000 });
    } catch (err: any) {
      if (!String(err?.message || err).includes("ERR_ABORTED")) {
        log(`  · navigation note: ${err?.message || err}`);
      }
    }

    // Poll the download dir until a fully-written file appears (Chromium uses a
    // .crdownload suffix while the transfer is still in flight). If more than
    // one completed file shows up, pick the most recently modified one.
    const start = Date.now();
    let lastSize = -1;
    let stableTicks = 0;
    while (Date.now() - start < timeoutMs) {
      const done = readdirSync(downloadDir).filter((f) => !f.endsWith(".crdownload"));
      if (done.length > 0) {
        const newest = done
          .map((f) => ({ fp: join(downloadDir, f), st: statSync(join(downloadDir, f)) }))
          .sort((a, b) => b.st.mtimeMs - a.st.mtimeMs)[0];
        const size = newest.st.size;
        // Require two consecutive equal sizes so we never read a half-flushed file.
        if (size > 0 && size === lastSize) {
          stableTicks++;
          if (stableTicks >= 2) {
            return readFileSync(newest.fp);
          }
        } else {
          stableTicks = 0;
        }
        lastSize = size;
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error(`Download timed out after ${Math.round(timeoutMs / 1000)}s`);
  } finally {
    try { rmSync(downloadDir, { recursive: true, force: true }); } catch {}
    try { await client.detach(); } catch {}
  }
}

// Import every file inside a public Dropbox shared folder. Dropbox serves
// the whole folder as a single zip when the share URL carries dl=1; we
// download it, unzip in-memory, and extract text from each supported file.
// No auth needed — these are public share links.
async function ingestDropboxFolderSource(args: {
  sourceId: number;
  url: string;
  title: string;
  page: Page;
  log: (s: string) => void;
  progress: (p: Partial<AiJobState>) => void;
}): Promise<number> {
  const { sourceId, url, title, page, log, progress } = args;

  // Force the folder-zip download form (dl=1).
  let dlUrl = url;
  try {
    const u = new URL(url);
    u.searchParams.set("dl", "1");
    dlUrl = u.toString();
  } catch {
    /* keep original */
  }

  // Dropbox no longer serves the folder zip via a plain HTTP GET — hitting the
  // share URL with dl=1 returns an HTML interstitial whose JavaScript performs
  // the real download. So we drive a headless browser to the download URL and
  // capture the file Chromium writes to disk (CDP Page.setDownloadBehavior).
  log(`Downloading Dropbox folder zip…`);
  const downloadDir = mkdtempSync(join(tmpdir(), "dbx-"));
  const zipBuf = await downloadViaBrowser({ page, dlUrl, downloadDir, log });
  if (zipBuf.length === 0) throw new Error("Dropbox download was empty");
  // Reject if Chromium handed us an HTML page instead of a real zip (PK header).
  if (!(zipBuf[0] === 0x50 && zipBuf[1] === 0x4b)) {
    throw new Error("Dropbox did not return a zip file (got non-zip content)");
  }
  // Guard against an unexpectedly huge archive exhausting memory.
  if (zipBuf.length > MAX_ZIP_BYTES) {
    throw new Error(`Dropbox zip too large (${zipBuf.length} bytes > ${MAX_ZIP_BYTES})`);
  }
  log(`Downloaded ${zipBuf.length} bytes`);

  const AdmZip = (await import("adm-zip")).default;
  let entries: any[];
  try {
    entries = new AdmZip(zipBuf).getEntries().filter((e: any) => !e.isDirectory);
  } catch (err: any) {
    throw new Error(`Could not open Dropbox zip: ${err?.message || err}`);
  }
  if (entries.length > MAX_ZIP_ENTRIES) {
    log(`Folder has ${entries.length} files — only the first ${MAX_ZIP_ENTRIES} will be imported`);
    entries = entries.slice(0, MAX_ZIP_ENTRIES);
  }
  log(`Folder contains ${entries.length} file(s)`);
  progress({ documentsFound: entries.length });

  let processed = 0;
  let totalBytes = 0;
  for (const entry of entries) {
    const name = entry.entryName.split("/").pop() || entry.entryName;
    try {
      const lower = name.toLowerCase();
      if (!/\.(pdf|docx?|pptx|txt|md|csv)$/.test(lower)) {
        log(`  · skipping unsupported file: ${name}`);
        processed++;
        progress({ documentsProcessed: processed });
        continue;
      }
      // Per-entry and cumulative decompression budgets (zip-bomb defense).
      const entrySize = entry.header?.size ?? 0;
      if (entrySize > MAX_ENTRY_BYTES) {
        log(`  · skipping oversized file: ${name} (${entrySize} bytes)`);
        processed++;
        progress({ documentsProcessed: processed });
        continue;
      }
      if (totalBytes + entrySize > MAX_TOTAL_BYTES) {
        log(`  · decompression budget reached — stopping at ${name}`);
        break;
      }
      const data: Buffer = entry.getData();
      totalBytes += data.length;
      const { text, pages } = await extractTextFromBuffer(data, "", name);
      if (!text || text.trim().length < 30) {
        log(`  ✗ no extractable text: ${name}`);
        processed++;
        progress({ documentsProcessed: processed });
        continue;
      }
      const kind = lower.endsWith(".pdf") ? "pdf"
        : lower.match(/\.docx?$/) ? "docx"
        : lower.match(/\.pptx?$/) ? "pptx"
        : "file";
      const { chunkCount } = await persistDocumentClean({
        sourceId,
        title: `${title} — ${name}`,
        url,
        kind,
        content: text,
        metadata: { filename: name, bytes: data.length, source: "dropbox-folder", ...(pages ? { pages } : {}) },
      });
      log(`  ✓ ${name} (${data.length} bytes, ${chunkCount} chunks)`);
    } catch (err: any) {
      log(`  ✗ error on ${name}: ${err?.message || err}`);
    }
    processed++;
    progress({ documentsProcessed: processed });
  }
  return processed;
}

async function ingestSingleFileSource(args: {
  sourceId: number;
  url: string;
  title: string;
  page: Page;
  log: (s: string) => void;
  progress: (p: Partial<AiJobState>) => void;
}): Promise<number> {
  const { sourceId, url, title, page, log, progress } = args;
  progress({ documentsFound: 1 });
  log(`Fetching single file: ${url}`);
  const fetched = await authenticatedFetch(page, url);
  if ("error" in fetched) throw new Error(`Download failed: ${fetched.error}`);
  if (fetched.buffer.length === 0) throw new Error("Download failed (empty response)");
  const { text, pages } = await extractTextFromBuffer(fetched.buffer, fetched.contentType, fetched.filename);
  if (!text || text.trim().length < 30) {
    throw new Error(`No extractable text from ${fetched.filename} (${fetched.contentType})`);
  }
  const kind = fetched.filename.toLowerCase().endsWith(".pdf") ? "pdf"
    : fetched.filename.toLowerCase().match(/\.docx?$/) ? "docx"
    : "file";
  const { chunkCount } = await persistDocumentClean({
    sourceId,
    title,
    url,
    kind,
    content: text,
    metadata: { bytes: fetched.buffer.length, mimeType: fetched.contentType, filename: fetched.filename, ...(pages ? { pages } : {}) },
  });
  log(`✓ ${fetched.filename} (${fetched.buffer.length} bytes, ${chunkCount} chunks)`);
  progress({ documentsProcessed: 1 });
  return 1;
}

// kappasig.net training videos are domain-restricted unlisted Vimeo embeds.
// They aren't downloadable via the kappasig session cookie, so we use yt-dlp
// (with a kappasig.net referer to satisfy Vimeo's domain restriction) to pull
// the audio, re-encode it to small mono 32 kbps mp3 segments, and run each
// segment through Whisper. Segmenting keeps every piece well under Whisper's
// 25 MB cap so even long webinars transcribe in full.
const VIMEO_REFERER = "https://www.kappasig.net/";

// Spawn an external process and reject if it doesn't finish within timeoutMs
// (the process is hard-killed). Ingestion is globally mutexed, so a hung
// yt-dlp/ffmpeg must never be allowed to block all future refreshes.
function runProcess(cmd: string, args: string[], timeoutMs: number): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(cmd, args);
    let stderr = "";
    const timer = setTimeout(() => {
      try { child.kill("SIGKILL"); } catch {}
      reject(new Error(`${cmd} timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
    // Drain stdout so the OS pipe buffer can't fill and block the child (which
    // otherwise stalls long yt-dlp downloads until the timeout fires). We don't
    // need stdout content, so discard it.
    child.stdout.on("data", () => {});
    // Keep only the tail of stderr so a chatty child can't grow this unbounded.
    child.stderr.on("data", (d) => {
      stderr += d.toString();
      if (stderr.length > 8192) stderr = stderr.slice(-8192);
    });
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`${cmd} exited ${code}: ${stderr.slice(-400)}`));
    });
  });
}

async function transcribeVimeoEmbed(
  embedUrl: string,
  log: (s: string) => void,
): Promise<string | null> {
  const tmp = mkdtempSync(join(tmpdir(), "aivimeo-"));
  const rawAudio = join(tmp, "raw.audio");
  try {
    // 1) Download best audio. Referer is required — these embeds are locked to
    //    kappasig.net. 10-minute cap.
    await runProcess("yt-dlp", [
      "--no-warnings",
      "--no-progress",
      "--no-playlist",
      // Prefer an audio-only stream so we never download the full video; only
      // fall back to a muxed format if no audio-only rendition exists.
      "-f", "bestaudio/best",
      // One fragment at a time keeps peak memory low on DASH/HLS sources.
      "--concurrent-fragments", "1",
      "--referer", VIMEO_REFERER,
      "-o", rawAudio,
      embedUrl,
    ], 10 * 60 * 1000);

    // 2) Re-encode to mono 22 kHz 32 kbps mp3, split into 20-minute segments.
    //    At 32 kbps a 20-minute chunk is ~4.5 MB — safely under the cap.
    //    15-minute cap (re-encoding a long webinar is CPU-bound).
    const pattern = join(tmp, "chunk-%03d.mp3");
    await runProcess("ffmpeg", [
      "-y", "-threads", "1", "-i", rawAudio,
      "-vn", "-ac", "1", "-ar", "22050", "-b:a", "32k",
      "-f", "segment", "-segment_time", "1200",
      pattern,
    ], 15 * 60 * 1000);

    const chunks = readdirSync(tmp)
      .filter((f) => f.startsWith("chunk-") && f.endsWith(".mp3"))
      .sort();
    if (chunks.length === 0) return null;

    // 3) Transcribe each segment in order and concatenate.
    let full = "";
    for (let i = 0; i < chunks.length; i++) {
      const p = join(tmp, chunks[i]);
      const size = statSync(p).size;
      if (size > 24 * 1024 * 1024) {
        log(`    chunk ${i + 1}/${chunks.length} too large (${(size / 1048576).toFixed(1)} MB), skipping`);
        continue;
      }
      const buf = readFileSync(p);
      const file = new File([new Blob([buf], { type: "audio/mpeg" })], `audio-${i}.mp3`, { type: "audio/mpeg" });
      const result = await openai.audio.transcriptions.create({
        file,
        model: "whisper-1",
        response_format: "text",
      }, { timeout: 5 * 60 * 1000 });
      const text = typeof result === "string" ? result : ((result as any).text || "");
      if (text.trim()) full += (full ? "\n" : "") + text.trim();
      if (chunks.length > 1) log(`    transcribed chunk ${i + 1}/${chunks.length}`);
    }
    return full.trim() || null;
  } finally {
    try { rmSync(tmp, { recursive: true, force: true }); } catch {}
  }
}

async function ingestVideoListSource(args: {
  sourceId: number;
  url: string;
  title: string;
  username: string;
  password: string;
  log: (s: string) => void;
  progress: (p: Partial<AiJobState>) => void;
}): Promise<number> {
  const { sourceId, url, title, username, password, log, progress } = args;

  // kappasig.net training videos render inside the apex iframe
  // (/apex/VolunteerTrainingDetails) as JSF/RichFaces postback links whose
  // player is a Vimeo/YouTube embed — NOT a native <video src> we can
  // download. Reuse the same proven scraper the Learning Material page uses
  // (scrapeKappaSigTrainingVideos) to pull each video's title + embed URL.
  const category = (() => {
    try {
      const u = new URL(url);
      return u.searchParams.get("Category") || u.searchParams.get("category") || "Volunteer_Video";
    } catch {
      return "Volunteer_Video";
    }
  })();

  log(`Loading training videos (Category=${category})…`);
  const { videos, error } = await scrapeKappaSigTrainingVideos(username, password, category);
  if (error) {
    throw new Error(`Could not load training videos: ${error}`);
  }
  log(`Found ${videos.length} video(s)`);
  progress({ documentsFound: videos.length });

  // Transcribe each video by downloading + transcribing its audio (Whisper).
  // If the transcription fails we still index the title + embed link so the AI
  // can at least surface and cite the right training video.
  let processed = 0;
  for (const video of videos) {
    try {
      log(`Transcribing: ${video.title}`);
      let transcript: string | null = null;
      try {
        transcript = await transcribeVimeoEmbed(video.embedUrl, log);
      } catch (e: any) {
        log(`  ⚠ transcription failed: ${e?.message || e}`);
      }
      const hasTranscript = !!(transcript && transcript.length > 30);
      const content = hasTranscript
        ? `Training video: ${video.title}\nCategory: ${category}\nWatch: ${video.embedUrl}\n\nTranscript:\n${transcript}`
        : `Training video: ${video.title}\nCategory: ${category}\nWatch: ${video.embedUrl}`;
      const { chunkCount } = await persistDocumentClean({
        sourceId,
        title: video.title,
        url: video.embedUrl,
        kind: hasTranscript ? "video-transcript" : "video",
        content,
        metadata: { category, embedUrl: video.embedUrl, transcribed: hasTranscript },
      });
      if (hasTranscript) {
        log(`  ✓ transcribed "${video.title}" (${chunkCount} chunk${chunkCount === 1 ? "" : "s"})`);
      } else {
        log(`  ⚠ indexed "${video.title}" without transcript (title + link only)`);
      }
    } catch (err: any) {
      log(`  ✗ error: ${err?.message || err}`);
    }
    processed++;
    progress({ documentsProcessed: processed });
  }
  return processed;
}

// ---------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------

/**
 * Run one source end-to-end. Caller has already verified the source
 * exists, marked the job as queued in aiJobs, and is responsible for
 * surfacing the result. This function never throws — errors land in the
 * job state instead.
 */
// Process-wide mutex. Only one ingestion run (single source OR refresh-all)
// may be in flight at a time so we don't fork multiple Chromium pipelines
// and overwhelm OpenAI rate limits.
let ingestionInFlight = false;

export function isIngestionInFlight(): boolean {
  return ingestionInFlight;
}

export async function ingestSource(
  sourceId: number,
  kappaSigUsername: string,
  kappaSigPassword: string,
): Promise<void> {
  const log = (line: string) => appendLog(sourceId, line);
  const progress = (patch: Partial<AiJobState>) => updateJob(sourceId, patch);

  updateJob(sourceId, { status: "running", step: "starting" });

  let browser: Browser | null = null;
  try {
    const [source] = await db.select().from(aiSources).where(eq(aiSources.id, sourceId));
    if (!source) throw new Error(`Source ${sourceId} not found`);
    if (!source.enabled) throw new Error(`Source ${sourceId} is disabled`);

    log(`Starting refresh: ${source.title} (${source.kind})`);

    // Clear any stale error/status from a previous run so the UI doesn't
    // show a red error while this run is in progress.
    await db
      .update(aiSources)
      .set({ lastStatus: null, lastError: null })
      .where(eq(aiSources.id, sourceId));

    // Wipe existing documents for this source so the refresh is clean.
    log(`Clearing previous documents…`);
    await db.delete(aiDocuments).where(eq(aiDocuments.sourceId, sourceId));

    updateJob(sourceId, { step: "launching browser" });
    browser = await launchBrowser();
    const page = await browser.newPage();
    await page.evaluateOnNewDocument(() => {
      (globalThis as any).__name = (fn: any) => fn;
    });
    await page.setDefaultNavigationTimeout(60000);

    updateJob(sourceId, { step: "logging in" });
    const requiresAuth = (source as any).config?.requiresAuth !== false;
    if (requiresAuth) {
      log(`Logging into kappasig.net…`);
      await loginToKappaSig(page, kappaSigUsername, kappaSigPassword);
    } else {
      log(`Public source — skipping kappasig.net login`);
    }

    updateJob(sourceId, { step: "crawling" });
    let count = 0;
    if (source.kind === "resource-list" || source.kind === "page") {
      count = await ingestResourceListSource({
        sourceId, url: source.url, title: source.title, browser, page, log, progress,
      });
    } else if (source.kind === "file") {
      count = await ingestSingleFileSource({
        sourceId, url: source.url, title: source.title, page, log, progress,
      });
    } else if (source.kind === "video-list") {
      // The video pipeline (the scraper opens its OWN browser, plus yt-dlp +
      // ffmpeg + Whisper) is memory-heavy. The browser/page launched above are
      // unused for video-list, so close them first to avoid running two
      // chromium instances at once, which OOM-kills the process. Only drop the
      // reference once close() succeeds, so the finally block can still retry
      // the cleanup if close() throws (avoids leaking a Chromium handle).
      try {
        await browser.close();
        browser = null;
      } catch {}
      count = await ingestVideoListSource({
        sourceId, url: source.url, title: source.title,
        username: kappaSigUsername, password: kappaSigPassword, log, progress,
      });
    } else if (source.kind === "dropbox-folder") {
      count = await ingestDropboxFolderSource({
        sourceId, url: source.url, title: source.title, page, log, progress,
      });
    } else if (source.kind === "site-crawl") {
      count = await ingestSiteCrawl({
        sourceId, url: source.url, title: source.title, page,
        config: (source as any).config || {},
        log, progress,
      });
    } else {
      throw new Error(`Unknown source kind: ${source.kind}`);
    }

    // Recount actual rows persisted (some may have been skipped for empty text).
    const [{ value: documentCount }] = await db
      .select({ value: drizzleCount() })
      .from(aiDocuments)
      .where(eq(aiDocuments.sourceId, sourceId));

    await db
      .update(aiSources)
      .set({
        lastScrapedAt: new Date(),
        lastStatus: "ok",
        lastError: null,
        documentCount,
      })
      .where(eq(aiSources.id, sourceId));

    log(`Done — ${documentCount} document(s) indexed`);
    updateJob(sourceId, {
      status: "done",
      step: "done",
      finishedAt: Date.now(),
    });
  } catch (err: any) {
    const message = err?.message || String(err);
    console.error(`[aiIngest] source ${sourceId} failed:`, err);
    log(`ERROR: ${message}`);
    try {
      await db
        .update(aiSources)
        .set({ lastScrapedAt: new Date(), lastStatus: "error", lastError: message })
        .where(eq(aiSources.id, sourceId));
    } catch {}
    updateJob(sourceId, {
      status: "error",
      step: "error",
      finishedAt: Date.now(),
      error: message,
    });
  } finally {
    if (browser) {
      try { await browser.close(); } catch {}
    }
  }
}

/**
 * Sequentially run ingestSource for every enabled source. Safe to call
 * without awaiting — caller can fire-and-forget and poll job state.
 */
export async function ingestAllSources(
  sourceIds: number[],
  kappaSigUsername: string,
  kappaSigPassword: string,
): Promise<void> {
  if (ingestionInFlight) {
    console.warn("[aiIngest] ingestAllSources called while another run is in flight — refusing");
    return;
  }
  ingestionInFlight = true;
  try {
    for (const id of sourceIds) {
      await ingestSource(id, kappaSigUsername, kappaSigPassword);
    }
  } finally {
    ingestionInFlight = false;
  }
}
