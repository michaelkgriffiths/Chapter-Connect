// AI Assistant retrieval + chat helpers.
//
// Two surfaces live on top of the embeddings indexed by aiIngest.ts:
//   1. searchChunks(query, k) — pure pgvector cosine search, returns
//      top-K chunks with their document metadata. Used by both the
//      Document Search tab and as the retrieval step for chat.
//   2. answerWithClaude(question, history) — runs searchChunks, stuffs
//      the chunks into a system prompt, calls Claude, returns the
//      answer plus the citations.

import OpenAI from "openai";
import Anthropic from "@anthropic-ai/sdk";
import { sql } from "drizzle-orm";
import { db } from "./db";

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

const EMBED_MODEL = "text-embedding-3-small";
const CHAT_MODEL = "claude-sonnet-4-6";

export type SearchHit = {
  chunkId: number;
  documentId: number;
  chunkIndex: number;
  content: string;
  similarity: number;
  document: {
    id: number;
    title: string;
    url: string;
    kind: string;
    sourceId: number;
    sourceTitle: string;
  };
};

async function embedQuery(text: string): Promise<number[]> {
  const res = await openai.embeddings.create({
    model: EMBED_MODEL,
    input: text,
  });
  return res.data[0].embedding;
}

// Format a JS number[] as the pgvector literal: "[0.1,0.2,...]"
function toVectorLiteral(vec: number[]): string {
  return `[${vec.join(",")}]`;
}

export async function searchChunks(
  query: string,
  k: number = 8,
  opts: { includeVolunteerSources?: boolean } = {},
): Promise<SearchHit[]> {
  const q = query.trim();
  if (!q) return [];
  const vec = await embedQuery(q);
  const lit = toVectorLiteral(vec);
  const includeVolunteer = opts.includeVolunteerSources !== false;

  // Volunteer-only sources are gated by title prefix. Non-volunteers never
  // see them in search results or as chat context. Over-fetch by 3x when
  // filtering so we still land near k results after the volunteer rows
  // are dropped.
  const fetchK = includeVolunteer ? k : k * 3;
  const volunteerFilter = includeVolunteer ? sql`` : sql`WHERE s.title NOT ILIKE 'Volunteer%'`;

  // Cosine distance via pgvector's <=> operator. similarity = 1 - distance.
  const rows: any[] = await db.execute(sql`
    SELECT
      c.id          AS chunk_id,
      c.document_id AS document_id,
      c.chunk_index AS chunk_index,
      c.content     AS content,
      1 - (c.embedding <=> ${lit}::vector) AS similarity,
      d.title       AS doc_title,
      d.url         AS doc_url,
      d.kind        AS doc_kind,
      d.source_id   AS source_id,
      s.title       AS source_title
    FROM ai_chunks c
    JOIN ai_documents d ON d.id = c.document_id
    JOIN ai_sources   s ON s.id = d.source_id
    ${volunteerFilter}
    ORDER BY c.embedding <=> ${lit}::vector ASC
    LIMIT ${fetchK}
  `).then((r: any) => r.rows ?? r);

  return rows.slice(0, k).map((r) => ({
    chunkId: r.chunk_id,
    documentId: r.document_id,
    chunkIndex: r.chunk_index,
    content: r.content,
    similarity: Number(r.similarity),
    document: {
      id: r.document_id,
      title: r.doc_title,
      url: r.doc_url,
      kind: r.doc_kind,
      sourceId: r.source_id,
      sourceTitle: r.source_title,
    },
  }));
}

export type Citation = {
  documentId: number;
  title: string;
  url: string;
  sourceTitle: string;
  snippet: string;
  similarity: number;
  // Structured contact info for directory (person) citations so the frontend
  // can render dialable tel: links, mailto: links, and map links.
  phones?: string[];
  emails?: string[];
  addresses?: string[];
  // Google Maps directions link for the first address, when one is available.
  directionsUrl?: string;
};

// Build a Google Maps directions link to a given address.
function directionsUrl(address: string): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`;
}

export type ChatTurn = { role: "user" | "assistant"; content: string };

// ---- Directory lookup routing -------------------------------------------------
// Some chat questions are really "look this person/chapter/university/phone up in
// kappasig.net" requests. We detect that intent with a tiny, cheap Claude call,
// and if it's a lookup we route to the live kappasig.net global search instead of
// the document knowledge base.

// Reuse the main chat model for intent classification. A dedicated small model
// (claude-3-5-haiku-latest) was deprecated/removed and started returning 404,
// which silently forced every query down the knowledge-base path. The classify
// call is tiny (~200 tokens), so using the main model keeps it reliable.
const CLASSIFY_MODEL = CHAT_MODEL;

export type DirectoryIntent = {
  isLookup: boolean;
  type: "person" | "chapter" | "university" | "phone" | null;
  query: string;
};

// Deterministic keyword signals. These run alongside the Claude classifier so
// that obvious "look someone/something up" phrasings still route to the live
// kappasig.net directory even if the model is hesitant or briefly unavailable.

// Strong contact-info phrases. If any of these appear, the user almost
// certainly wants a directory record, not a policy document.
const CONTACT_KEYWORDS = [
  "phone number",
  "phone #",
  "cell number",
  "cell phone",
  "telephone",
  "mailing address",
  "home address",
  "email address",
  "contact info",
  "contact information",
  "contact details",
  "how do i contact",
  "how can i contact",
  "how do i reach",
  "how can i reach",
  "get in touch with",
];
// Strong contact-info phrasings. These catch natural questions that don't use
// an explicit lookup verb — e.g. "what's the address for Jane Doe", "phone for
// John Smith", "Jane Doe email" — so contact lookups route to the directory
// even when the model is unavailable.
const CONTACT_PATTERNS = [
  // "<contact word> for/of <name>"
  /\b(phone|cell|mobile|telephone|email|e-?mail|address|contact)\s+(for|of)\b/i,
  // "what's/what is ... <contact word>"
  /\bwhat(?:'?s| is| are)\b[^?]*\b(phone|cell|mobile|telephone|email|e-?mail|address|number)\b/i,
  // "...<name> <contact word>" at the end of the message ("John Smith email")
  /\b(phone(?:\s*number)?|cell|mobile|telephone|email|e-?mail|address|contact\s*info(?:rmation)?)\s*[?.!]*\s*$/i,
];
// Weaker contact words — only count when paired with a lookup verb below, so
// generic questions ("what does the bylaw say about email") don't misfire.
const SOFT_CONTACT_KEYWORDS = ["phone", "address", "email", "contact"];
const LOOKUP_VERBS = ["find", "look up", "lookup", "search for", "who is", "who's", "show me", "give me", "get me", "reach"];
const CHAPTER_KEYWORDS = ["chapter", "colony"];
const UNIVERSITY_KEYWORDS = ["university", "college"];
const PHONE_PATTERN = /\(?\d{3}\)?[\s.\-]\d{3}[\s.\-]\d{4}/;

// "Directions" / "where is" / "how do I get to" requests are directory lookups
// that should resolve a physical address (person, university, or a chapter that
// borrows its university's address) and produce a map link.
const DIRECTION_PATTERNS = [
  /\bdirections?\s+(to|for)\b/i,
  /\bget\s+directions\b/i,
  /\bhow\s+(do|can)\s+i\s+get\s+to\b/i,
  /\bhow\s+to\s+get\s+to\b/i,
  /\bwhere\s+(is|are|'?s)\b/i,
];
// Greek-letter tokens — used to guess that "directions to Theta-Rho" targets a
// chapter even when the word "chapter" isn't present.
const GREEK_TOKENS = [
  "alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta",
  "iota", "kappa", "lambda", "mu", "nu", "xi", "omicron", "pi",
  "rho", "sigma", "tau", "upsilon", "phi", "chi", "psi", "omega", "prime",
];
function mentionsGreekChapter(message: string): boolean {
  const tokens = message.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  return tokens.filter((t) => GREEK_TOKENS.includes(t)).length >= 1;
}

// Best-effort fallback: pull a likely search term (a name) out of the message
// after stripping lookup verbs, contact phrases, and filler. Only used when the
// model didn't return a query but keywords say this is a lookup.
function fallbackQuery(message: string): string {
  let q = message;
  // Strip direction phrases first so "directions to Theta-Rho" → "Theta-Rho".
  for (const p of DIRECTION_PATTERNS) q = q.replace(p, " ");
  q = q.replace(/\b(directions?|get|how)\b/gi, " ");
  for (const k of [...CONTACT_KEYWORDS, ...LOOKUP_VERBS, ...SOFT_CONTACT_KEYWORDS]) {
    q = q.replace(new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"), " ");
  }
  q = q
    .replace(/\b(what|whats|what's|where|the|for|of|a|an|me|please|is|are|do|i|to|from|in|at|on)\b/gi, " ")
    .replace(/[?.,!]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return q;
}

function keywordIntent(message: string): { isLookup: boolean; type: DirectoryIntent["type"] } {
  const m = message.toLowerCase();
  if (PHONE_PATTERN.test(message)) return { isLookup: true, type: "phone" };

  const hasChapter = CHAPTER_KEYWORDS.some((k) => m.includes(k));
  const hasUniversity = UNIVERSITY_KEYWORDS.some((k) => m.includes(k));
  const hasVerb = LOOKUP_VERBS.some((k) => m.includes(k));

  const hasStrongContact =
    CONTACT_KEYWORDS.some((k) => m.includes(k)) || CONTACT_PATTERNS.some((p) => p.test(message));
  const hasSoftContact = SOFT_CONTACT_KEYWORDS.some((k) => new RegExp(`\\b${k}\\b`).test(m));

  const hasDirection = DIRECTION_PATTERNS.some((p) => p.test(message));

  // Contact-info request → person lookup (unless a chapter/university is named).
  if (hasStrongContact || (hasSoftContact && hasVerb)) {
    return { isLookup: true, type: hasChapter ? "chapter" : hasUniversity ? "university" : "person" };
  }
  // Directions / "where is" → resolve an address. Guess the target type:
  // chapter when a chapter word or Greek-letter name appears, university when a
  // school word appears, otherwise treat it as a person.
  if (hasDirection) {
    // Only treat a "directions" / "where is" phrase as a directory lookup when it
    // names something the directory actually contains: a chapter, a university,
    // or a Greek-letter chapter name. A bare "where is the Leadership Conference"
    // is an event / knowledge-base question, NOT a person lookup — so we do not
    // default to "person" here. Leaving it unflagged lets the Claude classifier
    // (which can tell an event from a person) decide, and routes real events to
    // the document knowledge base instead of a dead-end directory scrape.
    if (hasChapter) return { isLookup: true, type: "chapter" };
    if (hasUniversity) return { isLookup: true, type: "university" };
    if (mentionsGreekChapter(message)) return { isLookup: true, type: "chapter" };
  }
  // Bare "chapter"/"university" only counts as a lookup with a lookup verb.
  if (hasChapter && hasVerb) return { isLookup: true, type: "chapter" };
  if (hasUniversity && hasVerb) return { isLookup: true, type: "university" };
  return { isLookup: false, type: null };
}

export async function classifyDirectoryIntent(
  message: string,
  history: ChatTurn[] = [],
): Promise<DirectoryIntent> {
  const recent = history.slice(-2).map((t) => `${t.role}: ${t.content}`).join("\n");
  const kw = keywordIntent(message);
  const system = `You decide whether a user's chat message is a DIRECTORY LOOKUP that should be answered by searching the kappasig.net member directory, versus a general knowledge question answered from documents.

A DIRECTORY LOOKUP is asking to find a specific person, chapter, university/school, or to look up contact info — e.g. "what's the phone number for John Smith", "what's the address for Jane Doe", "email for Mike Griffiths", "how do I reach John Smith", "find the Theta-Rho chapter", "look up University of Alabama", "who is Mike Griffiths", or a pasted phone number like "(337) 936-3774".

Treat any request for a person's phone number, address, email, or other contact info as a DIRECTORY LOOKUP of type "person" (or "phone" when the user pasted phone digits). Requests to find a chapter are type "chapter"; requests to find a university/college/school are type "university".

Also treat requests for DIRECTIONS, a physical/mailing ADDRESS, or "where is X" as a DIRECTORY LOOKUP — e.g. "directions to Theta-Rho", "what's the address of the Theta-Rho chapter", "how do I get to the University of Alabama", "where is John Smith". For directions/address of a chapter (a Greek-letter name like "Theta-Rho" or "Pi-Chi", with or without the word "chapter") use type "chapter". For a university/college use type "university". For a person use type "person".

NOT a lookup: questions about policies, processes, deadlines, how-to (other than "how do I get to"), ritual, forms, definitions, or anything answerable from documents.

Resolve names from recent context. If the user says "his/her phone number" or "the District Grand Master of East Texas" and a specific person's NAME appears in the recent context, use that name as the query.

Respond with ONLY a JSON object, no prose:
{"isLookup": boolean, "type": "person"|"chapter"|"university"|"phone"|null, "query": string}

"query" is the exact thing to search for (a name, chapter name, school name, or the digits of a phone number). If not a lookup, set isLookup=false, type=null, query="".`;

  try {
    const resp = await anthropic.messages.create({
      model: CLASSIFY_MODEL,
      max_tokens: 200,
      system,
      messages: [
        { role: "user", content: `${recent ? `Recent context:\n${recent}\n\n` : ""}Message: ${message}` },
      ],
    });
    const text = resp.content
      .filter((b: any) => b.type === "text")
      .map((b: any) => b.text)
      .join("")
      .trim();
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    const parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : {};
    const llmType = ["person", "chapter", "university", "phone"].includes(parsed.type) ? parsed.type : null;
    const llmQuery = typeof parsed.query === "string" ? parsed.query.trim() : "";
    const llmIsLookup = !!parsed.isLookup;

    // Combine the model's judgment with the deterministic keyword signal: a
    // lookup is confirmed if EITHER source flags it. Keywords also act as a
    // safety net when the model is hesitant or returned an empty query.
    const isLookup = llmIsLookup || kw.isLookup;
    if (!isLookup) return { isLookup: false, type: null, query: "" };

    let query = llmQuery;
    if (!query) {
      query = kw.type === "phone" ? (message.match(PHONE_PATTERN)?.[0] || "") : fallbackQuery(message);
    }
    if (!query) return { isLookup: false, type: null, query: "" };

    // Prefer the model's type; fall back to the keyword-derived type, else person.
    const type = llmType || kw.type || "person";
    return { isLookup: true, type, query };
  } catch (err) {
    console.error("[aiChat] intent classify failed:", err);
    // Model failed — fall back to the deterministic keyword signal alone.
    if (kw.isLookup) {
      const query = kw.type === "phone" ? (message.match(PHONE_PATTERN)?.[0] || "") : fallbackQuery(message);
      if (query) return { isLookup: true, type: kw.type || "person", query };
    }
    return { isLookup: false, type: null, query: "" };
  }
}

// Turn live directory results into a chat answer (plain-text body) plus citation
// cards (the clickable kappasig.net record links rendered by the frontend).
export function formatDirectoryAnswer(args: {
  query: string;
  people: import("./kappaSigScraper").DirectoryPerson[];
  accounts: import("./kappaSigScraper").DirectoryAccount[];
}): { answer: string; citations: Citation[] } {
  const { query, people, accounts } = args;
  const chapters = accounts.filter((a) => a.type === "chapter");
  const universities = accounts.filter((a) => a.type === "university");

  if (people.length === 0 && accounts.length === 0) {
    return {
      answer: `I searched the kappasig.net directory for "${query}" but didn't find any matching people, chapters, or universities. Try a different spelling, a full name, or the chapter's Greek-letter name.`,
      citations: [],
    };
  }

  const lines: string[] = [`Here's what I found in the kappasig.net directory for "${query}":`];

  if (people.length > 0) {
    lines.push("", `People (${people.length}):`);
    for (const p of people) {
      let line = `• ${p.name}`;
      if (p.description) line += ` — ${p.description}`;
      if (p.status) line += ` (${p.status})`;
      lines.push(line);
      const contact: string[] = [];
      if (p.phones.length) contact.push(`Phone: ${p.phones.join(", ")}`);
      if (p.emails.length) contact.push(`Email: ${p.emails.join(", ")}`);
      if (p.addresses.length) contact.push(`Address: ${p.addresses.join("; ")}`);
      if (contact.length) lines.push(`   ${contact.join(" · ")}`);
      if (p.addresses.length) lines.push(`   Directions: ${directionsUrl(p.addresses[0])}`);
    }
  }

  if (chapters.length > 0) {
    lines.push("", `Chapters (${chapters.length}):`);
    for (const c of chapters) {
      lines.push(`• ${c.name}`);
      if (c.addresses.length) {
        const via = c.addressFromUniversity ? ` (via ${c.addressFromUniversity.name})` : "";
        lines.push(`   Address${via}: ${c.addresses[0]}`);
        lines.push(`   Directions: ${directionsUrl(c.addresses[0])}`);
      }
    }
  }
  if (universities.length > 0) {
    lines.push("", `Universities / Organizations (${universities.length}):`);
    for (const u of universities) {
      lines.push(`• ${u.name}`);
      if (u.addresses.length) {
        lines.push(`   Address: ${u.addresses[0]}`);
        lines.push(`   Directions: ${directionsUrl(u.addresses[0])}`);
      }
    }
  }

  lines.push("", "Open any record below to see full details on kappasig.net.");

  // Citations: one card per record. Negative documentIds keep them distinct from
  // real document citations; the frontend renders them as directory links.
  const citations: Citation[] = [];
  let idx = -1;
  for (const p of people) {
    const bits = [p.description, p.status, p.phones.join(", "), p.emails.join(", "), p.addresses.join("; ")].filter(Boolean);
    citations.push({
      documentId: idx--,
      title: p.name,
      url: p.url,
      sourceTitle: "kappasig.net · Person",
      snippet: bits.join(" · "),
      similarity: 1,
      phones: p.phones,
      emails: p.emails,
      addresses: p.addresses,
      directionsUrl: p.addresses.length ? directionsUrl(p.addresses[0]) : undefined,
    });
  }
  for (const c of chapters) {
    const via = c.addressFromUniversity ? `kappasig.net · Chapter · address via ${c.addressFromUniversity.name}` : "kappasig.net · Chapter";
    citations.push({
      documentId: idx--,
      title: c.name,
      url: c.url,
      sourceTitle: via,
      snippet: c.addresses[0] || "",
      similarity: 1,
      addresses: c.addresses,
      directionsUrl: c.addresses.length ? directionsUrl(c.addresses[0]) : undefined,
    });
  }
  for (const u of universities) {
    citations.push({
      documentId: idx--,
      title: u.name,
      url: u.url,
      sourceTitle: "kappasig.net · University",
      snippet: u.addresses[0] || "",
      similarity: 1,
      addresses: u.addresses,
      directionsUrl: u.addresses.length ? directionsUrl(u.addresses[0]) : undefined,
    });
  }

  return { answer: lines.join("\n"), citations };
}

export async function answerWithClaude(args: {
  question: string;
  history: ChatTurn[];
  includeVolunteerSources?: boolean;
}): Promise<{ answer: string; citations: Citation[] }> {
  const { question, history, includeVolunteerSources } = args;
  const hits = await searchChunks(question, 8, { includeVolunteerSources });

  if (hits.length === 0) {
    return {
      answer:
        "I don't have any indexed documents yet, so I can't answer that. Ask an admin to import sources from Settings → AI Knowledge Base.",
      citations: [],
    };
  }

  // Decide whether the retrieved excerpts are actually relevant. searchChunks
  // always returns the top-K nearest chunks regardless of how far away they
  // are, so an off-topic question (e.g. "Robert's Rules of Order" when the KB
  // has no parliamentary-procedure docs) still comes back with 8 unrelated
  // Kappa Sigma chunks. Stuffing those in as the "primary source" makes Claude
  // anchor to them and deflect ("consult the official handbook"). When the best
  // match is weak, treat the KB as having nothing relevant and answer purely
  // from general knowledge instead.
  const RELEVANCE_THRESHOLD = 0.35; // cosine similarity (text-embedding-3-small)
  const bestSimilarity = hits.reduce((m, h) => Math.max(m, h.similarity), 0);
  const hasRelevantDocs = bestSimilarity >= RELEVANCE_THRESHOLD;

  let systemPrompt: string;
  if (hasRelevantDocs) {
    // Build the context block. Each chunk gets a numeric tag so Claude can
    // cite it like [1], [2], etc.
    const contextBlock = hits
      .map((h, i) => {
        return `[${i + 1}] ${h.document.title}  (source: ${h.document.sourceTitle})\n${h.content}`;
      })
      .join("\n\n---\n\n");

    systemPrompt = `You are the Kappa Sigma Fraternity AI Assistant. Your primary source is the excerpts below, drawn from official Kappa Sigma resources (kappasig.net and kappasigma.org).

Rules:
- Answer in clear, plain language. Be specific and cite excerpt numbers like [1], [2] inline after the sentences they support.
- When the excerpts contain the answer, base your answer on them and cite them.
- When the excerpts do NOT fully cover the question, still give a complete, useful answer using your own general knowledge for any widely-known parts (for example, parliamentary procedure / Robert's Rules of Order, leadership, study skills). You may briefly note which part comes from general knowledge, but do NOT refuse, and do NOT tell the user to go read an external handbook or consult another resource — just answer the question yourself.
- Never invent Kappa Sigma–specific facts (policies, deadlines, ritual, officer names, contact info, internal procedures). If a Kappa Sigma–specific detail isn't in the excerpts, say you don't have it in the available materials and suggest who or where they could check.
- Prefer concise, well-organized answers. Use short bulleted lists when listing items.

Excerpts:
${contextBlock}`;
  } else {
    // No relevant Kappa Sigma documents — answer the general question directly.
    systemPrompt = `You are the Kappa Sigma Fraternity AI Assistant. The official Kappa Sigma knowledge base does not contain anything relevant to this question, so answer it directly from your own general knowledge.

Rules:
- Give a complete, genuinely helpful answer to the user's question. For example, if they ask about Robert's Rules of Order / parliamentary procedure, explain the actual procedure (motions, seconding, debate, voting, etc.) in clear, plain language.
- Do NOT refuse. Do NOT tell the user the topic is "outside the scope of the Kappa Sigma materials" or suggest they consult an external handbook or another resource — answer it yourself.
- It's fine to briefly mention that this is general guidance rather than an official Kappa Sigma policy, but lead with the actual answer.
- Never invent Kappa Sigma–specific facts (policies, deadlines, ritual, officer names, contact info, internal procedures). If the user is really asking for a Kappa Sigma–specific detail, say you don't have it in the available materials and suggest who they could check with.
- Prefer concise, well-organized answers. Use short bulleted lists when listing items.`;
  }

  // Trim history to last 8 turns to keep prompt cost bounded.
  const trimmedHistory = history.slice(-8).map((t) => ({
    role: t.role as "user" | "assistant",
    content: t.content,
  }));

  const resp = await anthropic.messages.create({
    model: CHAT_MODEL,
    max_tokens: 1024,
    system: systemPrompt,
    messages: [
      ...trimmedHistory,
      { role: "user", content: question },
    ],
  });

  const answer = resp.content
    .filter((b: any) => b.type === "text")
    .map((b: any) => b.text)
    .join("\n")
    .trim();

  // No citations when we answered from general knowledge — the KB excerpts
  // weren't used, so showing them as sources would be misleading.
  if (!hasRelevantDocs) {
    return { answer, citations: [] };
  }

  // Dedupe citations by documentId, keep highest similarity per doc.
  const byDoc = new Map<number, Citation>();
  for (const h of hits) {
    const existing = byDoc.get(h.document.id);
    if (!existing || h.similarity > existing.similarity) {
      byDoc.set(h.document.id, {
        documentId: h.document.id,
        title: h.document.title,
        url: h.document.url,
        sourceTitle: h.document.sourceTitle,
        snippet: h.content.slice(0, 240),
        similarity: h.similarity,
      });
    }
  }
  const citations = Array.from(byDoc.values()).sort((a, b) => b.similarity - a.similarity);

  return { answer, citations };
}
