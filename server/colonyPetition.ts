// Builds a colony's combined "Final Petition" as a single PDF.
//
// Pipeline (no LibreOffice / no PDF-merge step required):
//   1. Gather the chapter, its roster, its uploaded Operational Program files,
//      and the editable petition settings (cover letter + additional pages).
//   2. Convert each uploaded .docx to HTML with `mammoth`.
//   3. Assemble ONE combined HTML document (title page, cover letter, workshop
//      completion dates, member roster, then each Operational Program) with CSS
//      page breaks between sections.
//   4. Render that HTML to a single PDF with the shared puppeteer browser.
//
// The structure mirrors the LSU of Alexandria Pi-Alpha "Petition to Charter"
// reference document. The assembly helpers below are intentionally generic so
// other document bundles can reuse the same HTML->PDF approach later.

import mammoth from "mammoth";
import { PDFDocument } from "pdf-lib";
import { launchBrowser } from "./kappaSigScraper";
import { ObjectStorageService } from "./replit_integrations/object_storage/objectStorage";
import { storage } from "./storage";
import { OPERATIONAL_PROGRAMS, LETTERS_OF_RECOMMENDATION } from "@shared/colonyRoadmap";
import type { Chapter, ChapterMember, ColonyFile, ColonyPetition } from "@shared/schema";

const objectStorage = new ObjectStorageService();

/** Escape a string for safe inclusion in HTML text/attributes. */
function esc(s: string | null | undefined): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Turn plain multi-line text into paragraphs / line breaks for HTML. */
function textToHtml(text: string | null | undefined): string {
  const raw = (text ?? "").replace(/\r\n/g, "\n").trim();
  if (!raw) return "";
  return raw
    .split(/\n{2,}/)
    .map((para) => `<p>${esc(para).replace(/\n/g, "<br/>")}</p>`)
    .join("\n");
}

/** Convert a .docx buffer to a sanitized HTML fragment. */
async function docxBufferToHtml(buffer: Buffer): Promise<string> {
  const { value } = await mammoth.convertToHtml({ buffer });
  // mammoth never emits <script>, but strip defensively since this HTML is
  // rendered in a headless browser.
  return (value || "").replace(/<script[\s\S]*?<\/script>/gi, "");
}

/** Download an object-storage file (e.g. /objects/uploads/<uuid>) to a Buffer. */
async function downloadObjectBuffer(objectPath: string): Promise<Buffer> {
  // Defensive: only ever read normal uploaded objects from the private object
  // store. getObjectEntityFile already confines paths to the private dir, but we
  // reject anything that isn't an /objects/ entity path up front so a malformed
  // stored path can never be coerced into something unexpected.
  if (!objectPath || !objectPath.startsWith("/objects/")) {
    throw new Error(`Refusing to read unexpected object path: ${objectPath}`);
  }
  const file = await objectStorage.getObjectEntityFile(objectPath);
  const [buf] = await file.download();
  return buf;
}

function isDocx(file: ColonyFile): boolean {
  const name = (file.name || "").toLowerCase();
  const mime = (file.mimeType || "").toLowerCase();
  return (
    name.endsWith(".docx") ||
    mime ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  );
}

function isPdf(file: ColonyFile): boolean {
  const name = (file.name || "").toLowerCase();
  const mime = (file.mimeType || "").toLowerCase();
  return name.endsWith(".pdf") || mime === "application/pdf";
}

/**
 * Compute sensible default petition settings for a colony when no row has been
 * saved yet (or to fill blanks). Used by both the GET endpoint and the builder
 * so the editable form and the generated PDF always agree on defaults.
 */
/**
 * Pull the school/university name out of a chapter's cached account-summary
 * snapshot (the "Chapter Summary" shown on the chapter page). The summary is
 * `{ fields: [{label, value}] }`; the University field is a Salesforce lookup
 * whose value is sometimes a raw record ID — skip those so we never put an ID
 * on the petition. Returns "" when no human-readable university value exists.
 */
function cleanLookupValue(raw: string): string {
  let v = (raw || "").replace(/\s+/g, " ").trim();
  // Strip Salesforce Lightning lookup assistive text ("Open <name> Preview")
  // and any resulting duplicated name (e.g. "McNeese McNeese" -> "McNeese").
  // Without this the university comes through as "...Open <Name> Preview".
  v = v.replace(/\bOpen\b.*?\bPreview\b/gi, " ").replace(/\s+/g, " ").trim();
  const half = v.length / 2;
  if (v.length > 0 && Number.isInteger(half)) {
    const a = v.slice(0, half).trim();
    const b = v.slice(half).trim();
    if (a && a.toLowerCase() === b.toLowerCase()) v = a;
  }
  return v;
}

function extractUniversityFromSummary(accountSummary: unknown): string {
  if (!accountSummary || typeof accountSummary !== "object") return "";
  const fields = (accountSummary as { fields?: unknown }).fields;
  if (!Array.isArray(fields)) return "";
  const looksLikeSfId = (v: string) => /^[A-Za-z0-9]{15,18}$/.test(v.trim());
  const isUniversityLabel = (label: string) => /^university$/i.test(label.trim());
  for (const f of fields) {
    if (!f || typeof f !== "object") continue;
    const label = String((f as any).label ?? "");
    const value = String((f as any).value ?? "").trim();
    if (!value || !isUniversityLabel(label)) continue;
    if (looksLikeSfId(value)) continue;
    const cleaned = cleanLookupValue(value);
    if (!cleaned) continue;
    return cleaned;
  }
  return "";
}

export function computePetitionDefaults(
  chapter: Pick<Chapter, "name" | "accountSummary">,
  workshopTitles: string[],
): {
  coverLetterBody: string;
  colonyName: string;
  universityName: string;
  signerName: string;
  signerTitle: string;
  workshopCompletions: string;
  includeRoster: boolean;
  includeWorkshops: boolean;
} {
  const colony = chapter.name || "our Colony";
  // Pre-populate the default letter with the actual colony name so it reads
  // correctly out of the box in both the editable form and the generated PDF.
  // (fillColonyNamePlaceholder still runs at render time to replace any
  // [Colony Name] tokens a user types manually or any legacy saved letters.)
  const coverLetterBody = [
    `On behalf of the ${colony} Colony, I submit this petition requesting recognition as an official Chapter of the Kappa Sigma Fraternity.`,
    `[Describe how your colony began, the brothers who started it, and the journey to this point.]`,
    `[Describe the hardships your colony has overcome and how the brotherhood grew stronger through them.]`,
    `[Describe your members' involvement and leadership on campus and in the community.]`,
    `[Describe your colony's commitment to the four pillars of Kappa Sigma: Fellowship, Leadership, Scholarship, and Service.]`,
    `Thank you for your consideration.`,
  ].join("\n\n");

  const workshopCompletions =
    workshopTitles.length > 0
      ? workshopTitles
          .map((t) => `${t} — [date]; Completed by [name]`)
          .join("\n")
      : [
          "Code of Conduct — [date]; Completed by [name]",
          "Professional Development — [date]; Completed by [name]",
          "My Brother's Keeper — [date]; Completed by [name]",
          "Sexual Assault Awareness — [date]; Completed by [name]",
          "EC Workshop — [date]; Completed by [name]",
          "Ritual Workshop — [date]; Completed by [name]",
        ].join("\n");

  return {
    coverLetterBody,
    colonyName: colony,
    universityName: extractUniversityFromSummary(chapter.accountSummary),
    signerName: "",
    signerTitle: "Grand Master",
    workshopCompletions,
    includeRoster: true,
    includeWorkshops: true,
    // (worked example values omitted on purpose; colonies fill these in)
  };
}

/**
 * Replace the [Colony Name] placeholder in cover-letter text with the actual
 * colony name from the form field. Case-insensitive and tolerant of extra
 * spacing, e.g. "[ colony name ]". Older saved letters with the name already
 * baked in simply have no placeholder to replace.
 */
function fillColonyNamePlaceholder(text: string, colonyName: string): string {
  return text.replace(/\[\s*colony\s*name\s*\]/gi, colonyName);
}

/**
 * Use a saved value only when it's actually filled in; otherwise fall back to
 * the computed default. Lets pre-populated fields (Colony, University, Signer
 * Title) auto-fill from chapter data while still honoring any edited value.
 */
export function preferSavedOrDefault(
  saved: string | null | undefined,
  fallback: string,
): string {
  return saved != null && saved.trim() !== "" ? saved : fallback;
}

/** Merge a saved petition row with computed defaults. */
function resolveSettings(
  saved: ColonyPetition | undefined,
  defaults: ReturnType<typeof computePetitionDefaults>,
) {
  return {
    coverLetterBody: saved?.coverLetterBody ?? defaults.coverLetterBody,
    colonyName: preferSavedOrDefault(saved?.colonyName, defaults.colonyName),
    universityName: preferSavedOrDefault(saved?.universityName, defaults.universityName),
    signerName: saved?.signerName ?? defaults.signerName,
    signerTitle: preferSavedOrDefault(saved?.signerTitle, defaults.signerTitle),
    workshopCompletions:
      saved?.workshopCompletions ?? defaults.workshopCompletions,
    includeRoster: saved?.includeRoster ?? defaults.includeRoster,
    includeWorkshops: saved?.includeWorkshops ?? defaults.includeWorkshops,
  };
}

const PAGE_CSS = `
  @page { size: Letter; margin: 1in; }
  * { box-sizing: border-box; }
  body {
    font-family: Georgia, "Times New Roman", serif;
    color: #1a1a1a;
    font-size: 12pt;
    line-height: 1.5;
  }
  .page-break { page-break-before: always; }
  .title-page {
    height: 9in;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
  }
  .title-page h1 { font-size: 28pt; margin: 0 0 0.25in; }
  .title-page h2 { font-size: 18pt; font-weight: normal; margin: 0 0 0.5in; }
  .title-page .sub { font-size: 14pt; color: #444; }
  h1.section { font-size: 20pt; border-bottom: 2px solid #8a6d3b; padding-bottom: 6px; margin-bottom: 18px; }
  h2.section { font-size: 16pt; margin-bottom: 12px; }
  p { margin: 0 0 12px; }
  .salutation { margin-bottom: 12px; }
  .signature { margin-top: 36px; white-space: pre-line; }
  table.roster { width: 100%; border-collapse: collapse; font-size: 11pt; }
  table.roster th, table.roster td { border: 1px solid #ccc; padding: 6px 8px; text-align: left; }
  table.roster th { background: #f3efe6; }
  .doc-body img { max-width: 100%; height: auto; }
  .doc-body table { border-collapse: collapse; width: 100%; }
  .doc-body td, .doc-body th { border: 1px solid #ccc; padding: 4px 6px; }
  .muted { color: #777; font-style: italic; }
`;

/**
 * Assemble the full combined HTML document from its sections.
 * Generic enough to be reused for other combined-document bundles.
 */
function buildCombinedHtml(opts: {
  docTitle: string;
  sections: string[];
}): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${esc(opts.docTitle)}</title>
  <style>${PAGE_CSS}</style>
</head>
<body>
${opts.sections.join('\n<div class="page-break"></div>\n')}
</body>
</html>`;
}

/**
 * Render one or more complete HTML documents to PDF Buffers, reusing a single
 * headless browser for the whole batch. Each input HTML becomes its own PDF
 * (own pages), which keeps section/page boundaries clean when the results are
 * later merged with binary PDF attachments.
 */
async function renderHtmlDocsToPdfs(htmls: string[]): Promise<Buffer[]> {
  if (htmls.length === 0) return [];
  const browser = await launchBrowser();
  try {
    const out: Buffer[] = [];
    for (const html of htmls) {
      const page = await browser.newPage();
      // The petition HTML is static print content; disable JS so any stray
      // markup from an uploaded document can never execute.
      await page.setJavaScriptEnabled(false);
      await page.setContent(html, { waitUntil: "load", timeout: 60000 });
      const pdf = await page.pdf({
        format: "Letter",
        printBackground: true,
        margin: { top: "1in", bottom: "1in", left: "1in", right: "1in" },
      });
      out.push(Buffer.from(pdf));
      await page.close().catch(() => {});
    }
    return out;
  } finally {
    await browser.close().catch(() => {});
  }
}

/** Merge several PDF buffers into one, preserving order. */
async function mergePdfBuffers(buffers: Buffer[]): Promise<Buffer> {
  if (buffers.length === 1) return buffers[0];
  const out = await PDFDocument.create();
  for (const buf of buffers) {
    const src = await PDFDocument.load(buf, { ignoreEncryption: true });
    const pages = await out.copyPages(src, src.getPageIndices());
    pages.forEach((p) => out.addPage(p));
  }
  const bytes = await out.save();
  return Buffer.from(bytes);
}

/**
 * Build the complete combined Final Petition PDF for a colony chapter.
 * Returns the PDF bytes plus a suggested download filename.
 */
export async function generateFinalPetitionPdf(
  chapterId: number,
): Promise<{ pdf: Buffer; filename: string }> {
  const chapter = await storage.getChapter(chapterId);
  if (!chapter) throw new Error("Chapter not found");

  const [members, files, savedPetition, roadmapItems] = await Promise.all([
    storage.getChapterMembers(chapterId),
    storage.getColonyFiles(chapterId),
    storage.getColonyPetition(chapterId),
    storage.getOrSeedColonyRoadmapItems(chapterId),
  ]);

  const workshopTitles = roadmapItems
    .filter((i) => i.category === "workshop")
    .map((i) => i.title);
  const defaults = computePetitionDefaults(chapter, workshopTitles);
  const s = resolveSettings(savedPetition, defaults);

  const today = new Date().toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  const colonyName = s.colonyName || chapter.name;
  const docTitle = `${colonyName} Petition to Charter`;

  // The document is built as an ordered list of "parts". HTML parts are rendered
  // together in one browser pass; uploaded PDF letters pass through untouched.
  // Everything is then stitched into a single PDF (pdf-lib) in this order.
  type Part = { kind: "html"; html: string } | { kind: "pdf"; buf: Buffer };
  const parts: Part[] = [];

  // --- Head sections: title page + cover letter (+ recommendation divider). ---
  const headSections: string[] = [];

  // 1. Title page
  headSections.push(`
    <section class="title-page">
      <h1>${esc(colonyName)} Colony</h1>
      <h2>Petition to Charter</h2>
      ${s.universityName ? `<div class="sub">${esc(s.universityName)}</div>` : ""}
      <div class="sub">Kappa Sigma Fraternity</div>
      <div class="sub" style="margin-top:0.5in;">${esc(today)}</div>
    </section>
  `);

  // 2. Cover letter
  const signatureLines = [
    "Respectfully,",
    "",
    "",
    s.signerName || "",
    s.signerTitle || "",
    `Kappa Sigma ${colonyName} Colony`,
    s.universityName || "",
  ]
    .filter((l, idx) => l !== "" || idx < 3)
    .join("\n");
  headSections.push(`
    <section>
      <p class="salutation">To the Members of the Supreme Executive Committee,</p>
      ${textToHtml(fillColonyNamePlaceholder(s.coverLetterBody, colonyName))}
      <div class="signature">${esc(signatureLines)}</div>
    </section>
  `);

  // 3. Letters of Recommendation — merged right after the cover letter. These
  // are uploaded (Word .docx or PDF), so the divider page is rendered here and
  // each letter is appended as its own PDF part below.
  // storage.getColonyFiles returns newest-first; sort recommendation letters
  // oldest-first (then by id) so the merge order is stable and predictable.
  const recFiles = files
    .filter((f) => f.operationalProgram === LETTERS_OF_RECOMMENDATION)
    .sort((a, b) => {
      const ta = a.uploadedAt ? new Date(a.uploadedAt).getTime() : 0;
      const tb = b.uploadedAt ? new Date(b.uploadedAt).getTime() : 0;
      return ta !== tb ? ta - tb : a.id - b.id;
    });
  if (recFiles.length > 0) {
    const plural = recFiles.length === 1 ? "letter" : "letters";
    const verb = recFiles.length === 1 ? "is" : "are";
    headSections.push(`
      <section>
        <h1 class="section">Letters of Recommendation</h1>
        <p class="muted">The following ${plural} of recommendation ${verb} included in support of this petition.</p>
      </section>
    `);
  }

  parts.push({
    kind: "html",
    html: buildCombinedHtml({ docTitle, sections: headSections }),
  });

  // Each recommendation letter, in upload order.
  for (const file of recFiles) {
    if (isPdf(file)) {
      try {
        const buf = await downloadObjectBuffer(file.objectPath);
        // Validate it parses as a PDF before trusting it in the merge step.
        await PDFDocument.load(buf, { ignoreEncryption: true });
        parts.push({ kind: "pdf", buf });
      } catch (err) {
        console.error(
          `[colonyPetition] Failed to read recommendation letter ${file.name}:`,
          err,
        );
        parts.push({
          kind: "html",
          html: buildCombinedHtml({
            docTitle,
            sections: [
              `<section><p class="muted">Could not include the recommendation letter "${esc(
                file.name,
              )}". Please re-upload it as a Word (.docx) or PDF document.</p></section>`,
            ],
          }),
        });
      }
    } else if (isDocx(file)) {
      try {
        const buf = await downloadObjectBuffer(file.objectPath);
        const docHtml = await docxBufferToHtml(buf);
        parts.push({
          kind: "html",
          html: buildCombinedHtml({
            docTitle,
            sections: [`<section><div class="doc-body">${docHtml}</div></section>`],
          }),
        });
      } catch (err) {
        console.error(
          `[colonyPetition] Failed to convert recommendation letter ${file.name}:`,
          err,
        );
        parts.push({
          kind: "html",
          html: buildCombinedHtml({
            docTitle,
            sections: [
              `<section><p class="muted">Could not include the recommendation letter "${esc(
                file.name,
              )}". Please re-upload it as a Word (.docx) or PDF document.</p></section>`,
            ],
          }),
        });
      }
    } else {
      parts.push({
        kind: "html",
        html: buildCombinedHtml({
          docTitle,
          sections: [
            `<section><p class="muted">"${esc(
              file.name,
            )}" could not be included — please upload recommendation letters as Word (.docx) or PDF documents.</p></section>`,
          ],
        }),
      });
    }
  }

  // --- Tail sections: workshops + roster + operational programs. ---
  const tailSections: string[] = [];

  // 4. Workshop Completion Dates
  if (s.includeWorkshops && (s.workshopCompletions || "").trim()) {
    tailSections.push(`
      <section>
        <h1 class="section">Workshop Completion Dates</h1>
        ${textToHtml(s.workshopCompletions)}
      </section>
    `);
  }

  // 5. Member Roster
  if (s.includeRoster) {
    const roster = members
      .filter(
        (m: ChapterMember) =>
          m.memberType === "active" || m.memberType === "pledge",
      )
      .sort((a, b) => (a.name || "").localeCompare(b.name || ""));
    const rows = roster
      .map(
        (m, i) =>
          `<tr><td>${i + 1}</td><td>${esc(m.name)}</td><td>${
            m.memberType === "pledge" ? "Pledge" : "Active"
          }</td></tr>`,
      )
      .join("\n");
    tailSections.push(`
      <section>
        <h1 class="section">Member Roster</h1>
        ${
          roster.length > 0
            ? `<table class="roster">
                 <thead><tr><th style="width:40px;">#</th><th>Name</th><th style="width:120px;">Status</th></tr></thead>
                 <tbody>${rows}</tbody>
               </table>`
            : `<p class="muted">No active or pledge members on the roster yet.</p>`
        }
      </section>
    `);
  }

  // 6. Operational Program documents (in canonical order)
  for (const program of OPERATIONAL_PROGRAMS) {
    const programFiles = files.filter((f) => f.operationalProgram === program);
    let bodyHtml = "";
    if (programFiles.length === 0) {
      bodyHtml = `<p class="muted">No document has been uploaded for this program yet.</p>`;
    } else {
      const programParts: string[] = [];
      for (const file of programFiles) {
        if (isDocx(file)) {
          try {
            const buf = await downloadObjectBuffer(file.objectPath);
            const html = await docxBufferToHtml(buf);
            programParts.push(`<div class="doc-body">${html}</div>`);
          } catch (err) {
            console.error(
              `[colonyPetition] Failed to convert ${file.name}:`,
              err,
            );
            programParts.push(
              `<p class="muted">Could not read "${esc(
                file.name,
              )}". Please re-upload it as a Word (.docx) document.</p>`,
            );
          }
        } else {
          programParts.push(
            `<p class="muted">"${esc(
              file.name,
            )}" is attached separately (only Word .docx files are merged into this PDF).</p>`,
          );
        }
      }
      bodyHtml = programParts.join('\n<div class="page-break"></div>\n');
    }
    tailSections.push(`
      <section>
        <h1 class="section">${esc(program)}</h1>
        ${bodyHtml}
      </section>
    `);
  }

  parts.push({
    kind: "html",
    html: buildCombinedHtml({ docTitle, sections: tailSections }),
  });

  // Render every HTML part in one browser pass, then merge all parts in order.
  const htmlParts = parts.filter(
    (p): p is { kind: "html"; html: string } => p.kind === "html",
  );
  const renderedHtml = await renderHtmlDocsToPdfs(htmlParts.map((p) => p.html));
  let htmlIdx = 0;
  const orderedBuffers: Buffer[] = parts.map((p) =>
    p.kind === "html" ? renderedHtml[htmlIdx++] : p.buf,
  );
  const pdf = await mergePdfBuffers(orderedBuffers);

  const safeName = (chapter.name || "colony")
    .replace(/[^a-z0-9]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
  return { pdf, filename: `${safeName || "colony"}-final-petition.pdf` };
}
