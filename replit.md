# District Portal

## Overview

The District Portal is a multi-district management application for Kappa Sigma Fraternity. Its primary purpose is to centralize and coordinate activities across various districts and their constituent chapters. It provides a unified dashboard for managing chapters, announcements, calendars, and officer assignments, ensuring each district operates independently with its own set of data and configurations. The project aims to streamline administrative tasks and improve communication within the fraternity's hierarchical structure.

## User Preferences

Preferred communication style: Simple, everyday language.

When searching kappasig.net for chapters, always insert a dash between adjacent Greek-letter parts of the name (e.g., "Theta Rho" → "Theta-Rho", "EpsilonGamma" → "Epsilon-Gamma"). This is enforced via `normalizeChapterQuery()` in `shared/kappaSigUrls.ts` and applied on both the client (`KappaSigChapterSearchButton`) and server (`POST /api/kappasig/search-chapter`). Any new chapter search/lookup code must call `normalizeChapterQuery` before sending the query.

---

## System Architecture

### Tech Stack
- **Frontend**: React 18 with TypeScript. Routing via Wouter. State management via TanStack React Query. UI components from shadcn/ui (built on Radix UI), styled with Tailwind CSS. Forms via React Hook Form with Zod validation. Build tool: Vite.
- **Backend**: Express.js with TypeScript. RESTful API with typed route definitions for robust input/output validation. Drizzle ORM with PostgreSQL dialect. Session management via `express-session` with `connect-pg-simple`.
- **Shared Code**: Monorepo structure — client, server, and shared code (types, schemas, route definitions) are co-located for type safety and consistency. Type-safe API: Zod schemas are used for API route validation.

### Multi-District Design
The application supports multiple independent districts, each with its own chapters, officers, events, and announcements. This is achieved through a `districtId` foreign key on all major entities, and a `DistrictContext` on the frontend for scoping. A district selector allows users to switch between managed districts.

### Data Layer
- **Database**: PostgreSQL.
- **Schema**: Defined in `shared/schema.ts` using Drizzle.
- **Migrations**: Managed by Drizzle Kit.
- **Key Entities**: Districts, Chapters, Officers, Events, Announcements, Messages, and Verification Tokens.

### Authentication & Access Control
- **Authentication**:
  - Custom email-based OTP verification.
  - Session-based authentication storing officer data (role, chapter ID) for authorization.
  - System Administrator impersonation feature for debugging and support.
- **Settings Access Control**: Access to the Settings page is controlled by a `canAccessSettings` flag on `district_officers`, or implicitly for DGMs and System Administrators.
- **Role-Based Add/Create Permissions**:
  - **System Admin (isAdmin)**: Has access to ALL features and actions. Checked via `isSystemAdmin()` on the backend and `(user as any)?.isSystemAdmin` on the frontend.
  - **SEC role (isSEC)**: Can add Commissions, Commissioners, Districts, DGMs, and all officer types.
  - **DGM role (isDGM)**: Can add ADGM, AA, AAA (district-level subordinates).
  - **Commissioner role (isCommissioner)**: Can add DCOMM (Deputy Commissioner) and CMEM (Commission Member).
  - These restrictions are enforced both on the frontend (button visibility) and backend (API authorization).
  - Frontend permission variables: `isAdmin`, `isSEC`, `isDGM`, `isCommissioner` derived from `userAllRoles`/`userAllTypes`.
  - Backend uses `isSystemAdmin()`, `hasType(user, "sec")`, `hasRole(user, "DGM")`, `hasRole(user, "COMM")` helpers.
  - Permission gate pattern: `isAdmin || <role-check>` — admin always passes, everything else is purely role-based.
- **System Admin Management**:
  - **Hardcoded Admins**: `michaelkgriffiths@gmail.com` and `isaac.lipscomb@hq.kappasigma.org` always have admin access.
  - **Dynamic Admins**: Additional admins can be added/removed via Settings > System Admins tab (visible only to existing admins).
  - **Key Entity**: `system_admins` table with email, name, addedBy fields.
  - **Auth Flow**: `isSystemAdmin()` checks both hardcoded list and session `isSystemAdmin` flag (set from DB during login). New admins must log out and back in for access to take effect.
  - **API Routes**: `GET/POST/DELETE /api/system-admins` (admin-only).

---

## Features

### Officer Management and Messaging
- Supports hierarchical officer positions with defined messaging permissions, allowing officers to message those below them in the hierarchy.
- Multi-role support for officers holding multiple positions simultaneously.
- **Inbox Message Channels (Fraternity / District / Chapter)**: Every portal (inbox) message is tagged with a `channel` derived from the sender's role tier — `portal_messages.channel`. Mapping comes from `channelFromHierarchyLevel()` in `shared/schema.ts`: hierarchy level 1 (SEC) or 2 (Commissioner/Staff) → `fraternity`, 3 (DGM/ADGM) → `district`, 4 (EC officers) / 5 (chapter volunteers & members) → `chapter`. Derivation is centralized in `storage.createPortalMessage` (covers every send AND reply path; an explicit channel is accepted only if it's one of the three valid values, otherwise re-derived), so no route can bypass it. Backfilled for existing rows in `server/productionSeed.ts`. In `client/src/pages/Communications.tsx` the Inbox tab shows All/Fraternity/District/Chapter filter pills (with per-channel counts + unread dots) and a colored channel badge on each message row and the read panel (`MESSAGE_CHANNEL_LABELS`). Legacy/null-channel rows fall back to deriving the channel from `senderHierarchyLevel`.
- Volunteer Management: A dedicated section for DGMs, Commissioners, and System Admins to manage district officers, including bulk reassignment and editing.
- Commissions: Independent organizational units with members and roles, distinct from districts.

### Chapter Roster & KappaSig.net Import
- **PNM Probability**: `chapter_members.pnm_probability` (integer 1-5, nullable) — likelihood that a PNM will pledge (5 = most likely). On the chapter Roster's **PNM tab only**, the generic "Status" column is replaced with a "Probability" column rendered by `EditableProbability` in `client/src/components/MemberRoster.tsx`. Actives/Pledges keep the existing Status dropdown. Editable by anyone with `canManage`; updates flow through the existing `PATCH /api/members/:id` route (insertChapterMemberSchema.partial covers the new field automatically).
- **Chapter Member Compliance Fields**: `chapter_members.code_of_conduct_complete` (boolean — the "Code of Conduct Verification Completed" checkbox on kappasig.net) and `chapter_members.ritual_certificates` (integer — the "# of Ritual Certificates" count) are scraped during the "Import from KappaSig.net" flow and displayed in the chapter Roster table (visible on `lg:` and up). The scraper parses the kappasig.net cell directly (checked `<input>` / Visualforce checkbox image for CoC, integer match for ritual count). When a re-import finds an existing member, the apply step quietly refreshes those two fields via the `toUpdate` array on `POST /api/kappasig/apply-roster/:chapterId`.
- **Actives + Pledges import (member-type dropdown)**: kappasig.net rosters (e.g. colonies like Epsilon-Chi) split Initiates and Pledges behind a "member type" `<select>` — the default view shows ONLY Initiates, so a naive scrape misses every pledge. `scrapeChapterRoster` (`server/kappaSigScraper.ts`) detects this filter via `findMemberTypeFilter(page)` (any frame whose `<select>` has both an Initiate-like and Pledge-like option, normalized to `active`/`pledge`, **active-first**) and scrapes each option in turn: `selectMemberTypeAcrossFrames(page, value)` re-resolves the live frame on every call (Visualforce postbacks detach/recreate the iframe) and re-throws detach errors so `withNavRetry` can retry — `false` means the option is genuinely absent. Each scraped member is tagged with the authoritative `memberType` (new optional field on `ScrapedMember`) before dedup; `mergeInto` only fills `memberType` when missing, and active-first ordering means a failed Pledge postback that re-shows Initiates dedups against already-tagged actives (no mis-tagging). A view-fingerprint check records a `lastError` when a later option's view doesn't change. Chapters with one combined table have no dropdown → single pass, `memberType` undefined. Server classification (`POST /api/kappasig/scrape-roster/:chapterId`) is now `m.memberType ?? (isPledgeRole(m.role) ? "pledge" : "active")` — trust the dropdown, fall back to the role-text heuristic.

### Calendar & Event Management
- Events can be created at Fraternity, Chapter, or Volunteer Group levels.
- Google Calendar syncs events automatically to respective calendars.
- **Two calendar pages, one component**: `client/src/pages/Calendar.tsx` takes a `view: "fraternity" | "district"` prop. Both routes are registered in `App.tsx`:
  - `/calendar` → `<Calendar view="fraternity" />` — titled "Fraternity Calendar", iframe embeds the portal-level calendar from `districtSettings.portalCalendarId`. Linked from the sidebar "Calendar" item and the Home page "Fraternity Calendar" button.
  - `/district-calendar` → `<Calendar view="district" />` — titled "{districtName} Calendar", iframe embeds the current district's calendar (`district.googleCalendarEmbedUrl`, or constructed from `district.googleCalendarId`). Linked from the District Dashboard "{districtName} Calendar" button.
  - The event list/filters/add-event UI is identical between views — only the page title, subtitle, and embedded Google Calendar iframe URL differ.
- **Event Attendance Tracking**: QR code-based attendance for chapter events.
  - Events can be marked as mandatory via `isMandatory` boolean field.
  - QR codes encode URL: `{origin}/api/attend/{eventId}/{memberId}` — scannable by any phone camera.
  - "My QR Code" section at bottom of ChapterDetail: member selects an event, generates per-event QR code.
  - `GET /api/attend/:eventId/:memberId` — public URL that records attendance and returns HTML confirmation.
  - `GET /api/chapters/:chapterId/my-member` — returns logged-in user's member record (email match).
  - "Event Attendance" collapsible section on each chapter event: "Scan QR Code" + "Manual Check-In" buttons.
  - Attendance recorded in `event_attendance` table with unique constraint on (eventId, chapterMemberId).
  - API routes: `GET/POST/DELETE /api/events/:eventId/attendance` with chapter membership validation.
  - Frontend components: `EventAttendance.tsx` (per-event attendance), `MyQRCode.tsx` (personal QR display).
  - Libraries: `qrcode.react` (generation), `html5-qrcode` (scanning).

### Chapter Voting
- Confidential voting system for chapter members with two vote types: Yes/No and Multiple Choice.
- EC officers (GM, GP, GMC, GS, GT), DGMs, SEC officers, and System Admins can create vote subjects.
- Members vote as themselves (matched by email to chapter roster); each member limited to a single vote.
- Individual vote choices are never revealed — only aggregate counts are shown.
- Multiple Choice votes allow creating a list of options; members select one via radio buttons.
- Real-time aggregate vote count and percentage bar display.
- Votes can be closed (no more voting) or deleted entirely.
- **Key Entities**: `chapter_votes` (with `vote_type` and `options` fields), `chapter_vote_responses` tables with unique constraint on (voteId, chapterMemberId).
- **API Routes**: `GET/POST /api/chapters/:chapterId/votes`, `PATCH .../close`, `DELETE`, `GET/POST /api/votes/:voteId/responses`.
- **Frontend**: `ChapterVotes.tsx` component rendered in ChapterDetail Votes tab.

### AGC — A Greater Cause (Chapter Philanthropy Tracking)
- Per-chapter section for tracking fundraisers and service hours/dollars contributed by members. Lives as the "AGC" tab on `ChapterDetail`, between Votes and Announcements.
- **Fundraisers**: name + description, optional `goalHours` and `goalAmount` (whole dollars), `isActive` (closeable), and an `isMilitaryHeroes` boolean checkbox for fundraisers benefiting Military Heroes (shown as a blue badge on the card).
- **Contributions**: each row is one entry against a fundraiser by one chapter member, storing `hours` (int) + `amountRaised` (int dollars) + optional `note`.
- **Permissions**:
  - View: any chapter member, district officer (DGM/ADGM), SEC, or admin.
  - Create fundraiser: any active/pledge on the roster (`isContributor`) or any officer.
  - Edit/Close/Delete fundraiser: the creator (by email), chapter officers (any role in `CHAPTER_POSITIONS`), DGMs, SEC, or admin.
  - Log own contribution: actives and pledges only (matched via session email → roster).
  - Bulk-record contributions for many members: officers only (admin/DGM/SEC/chapter officer). Officers can target All / Actives only / Pledges only and select-all; backend filters out non-active/pledge IDs defensively.
  - Delete a contribution: the owning member or any officer.
- **Key Entities**: `agc_fundraisers` (chapterId, name, description, isMilitaryHeroes, goalHours, goalAmount, isActive, createdBy email), `agc_contributions` (fundraiserId, chapterMemberId, hours, amountRaised, note, recordedBy email). Hours and dollars are stored as whole integers — round when entering.
- **API Routes**: `GET/POST /api/chapters/:chapterId/agc/fundraisers`, `PATCH/DELETE /api/chapters/:chapterId/agc/fundraisers/:fundraiserId`, `GET/POST /api/chapters/:chapterId/agc/fundraisers/:fundraiserId/contributions`, `POST /api/chapters/:chapterId/agc/fundraisers/:fundraiserId/bulk-contributions`, `DELETE /api/chapters/:chapterId/agc/contributions/:contributionId`. All gated through `loadAgcContext()` which computes `isOfficer`, `isContributor`, `canView` once per request.
- **Frontend**: `client/src/components/ChapterAGC.tsx` (header scoreboard, `CreateFundraiserDialog`, `FundraiserCard` with progress bars + entries list, `LogContributionDialog`, `BulkAddDialog` with All/Actives/Pledges tabs and select-all). Wired into `ChapterDetail.tsx` as the `value="agc"` tab.
- **Header scoreboard (FACE-sourced)**: The 5 top metrics on the AGC tab are read from the chapter's CURRENT FACE snapshot (`GET /api/chapters/:id/face-data` → `data.currentDetails[].fields`, the same cache the FACE Data tab uses), NOT recomputed from local contributions: **AGC $ Actual** (`AGC Dollars Actual (Since May 1)`), **AGC Hours Actual** (`AGC Hours Actual (Since May 1)`), **AGC Dollars Points** (`AGC Dollars Points`), **MHC $ / Man** (`MHC Dollars per man`), **MHC Donations** (`MHC Donations`). Values are matched by label regex and shown verbatim; missing fields render "—" with a hint to load FACE data on the FACE Data tab.
- **Per-member AGC totals (scraped from KappaSig.net)**: `chapter_members` carries `agcHours`, `agcDollars`, `mhcDollars` (whole ints), `agcDataFetchedAt`, and `salesforceContactId`. These are scraped per member from the chapter's `/s/account/related/{salesforceId}/AGCEntries__r` related list by `scrapeChapterAgcEntries(user, pass, accountId)` (`server/kappaSigScraper.ts`) — only entries dated on/after **May 1 of the current year** (`agcProgramYearStart()`) count, aggregated per member by Salesforce contact id else name. `refreshChapterAgc()` (`server/routes.ts`) matches scraped rows to active/pledge roster rows via `normalizeMemberName()` (order-independent token set so kappasig's "Last, First" matches our "First Last"; strips suffixes/middle initials), persists via `storage.updateChapterMemberAgc()` (which also stamps `agcDataFetchedAt`), and **zeros out** any active/pledge with no current-year entries so stale totals don't linger.
  - **Two refresh paths**: (1) officer one-click — `POST /api/chapters/:chapterId/agc/refresh-members` (gated on `loadAgcContext().isOfficer`, uses the caller's own saved kappasig creds), surfaced as the officer-only "Refresh AGC" button in the `ChapterAGC` header. (2) Auto staleness refresh — `maybeAutoRefreshChapterAgc(chapterId)` fires fire-and-forget from `GET /api/me/member` and `GET /api/chapters/:chapterId/my-member`; it borrows ANY stored kappasig credential (`storage.findSalesforceCredentialForChapter`, prefers a district officer's, falls back to any) since members have none of their own. Staleness is judged on the **oldest** active/pledge `agcDataFetchedAt` (not newest), so a partial-failure refresh that leaves some rows stale still retries; threshold is 12h. A process-wide `agcRefreshInFlight` Set serializes the manual and auto paths per chapter.
  - **Roster column**: `MemberRoster.tsx` shows an "AGC Hrs / $" column on the Actives/Pledges tabs only (hidden on the PNM tab, `sm:` and up).
  - **Individual scraped entries (collapsible card)**: the SAME scrape now also returns the non-aggregated line items — `scrapeChapterAgcEntries` returns `{ entries (aggregated), rawEntries (individual) }` in one pass; `ScrapedAgcRawEntry` has `name/contactId/date/description/hours/dollars/mhcDollars`. Persisted to the `agc_scraped_entries` table (chapterId, chapterMemberId nullable, memberName, entryDate text-verbatim, description, hours, dollars, mhcDollars, scrapedAt) via `storage.replaceAgcScrapedEntries()` (wholesale delete+insert in a tx) at the end of `refreshChapterAgc()`. Each line is matched to a roster member by `matchMember(contactId, name)` — Salesforce contact id first, then normalized name **only when exactly one** roster member normalizes to that name (ambiguous names → unmatched, never auto-assigned; this shared helper now also guards the per-member totals match). Read via `GET /api/chapters/:chapterId/agc/entries` (gated on `loadAgcContext().canView`), which re-sorts newest-first by parsed `entryDate` (the stored text date can't be trusted to SQL-sort). Surfaced as the collapsible **"KappaSig.net AGC Entries"** card (`AgcEntriesCard` in `client/src/components/ChapterAGC.tsx`, between the header scoreboard and the fundraiser list) — a date/member/activity/hours/$/MHC table with column totals and a "last pulled" timestamp; unmatched members get an "(unmatched)" hint. Populated/invalidated by the existing officer "Refresh AGC" button (no separate scrape).

### Personal Profile (view-only)
- `/profile` (`client/src/pages/Profile.tsx`, sidebar "My Profile" for chapter users) is a **read-only** summary of the logged-in member's own record, fetched from `GET /api/me/member` (resolves the member by session email via `storage.findChapterMemberByPhoneOrEmail`, returns `{ member, chapter }`, and triggers the auto AGC refresh). Shows AGC Hours, AGC Dollars, MHC Dollars (since May 1), Code of Conduct Verification, # Ritual Certificates, and contact info (name, email, phone, chapter, member type). No editing.

### Chapter Spotlight (Chapter News / Profile)
- Per-chapter "Spotlight" tab on `ChapterDetail` (between AGC and Calendar) for posting news items that showcase current chapter events and build a chapter profile.
- **Key Entity**: `chapter_news` (chapterId, title, content, imageUrl optional, eventDate optional text YYYY-MM-DD, isFeatured boolean, createdBy email, createdAt). Listing is ordered featured-first then newest-first.
- **Permissions**: View — anyone who can view the chapter (`loadAgcContext().canView`). Create — chapter officers only (`isOfficer`: admin/DGM/SEC/chapter officer), matching the UI's officer-gated "New Spotlight" button. Edit/Delete — officers or the post's author (by email).
- **API Routes**: `GET/POST /api/chapters/:chapterId/news`, `PATCH/DELETE /api/chapters/:chapterId/news/:newsId`. All gated through the shared `loadAgcContext()`.
- **Frontend**: `client/src/components/ChapterNews.tsx` (default export) — grid of `NewsCard`s (optional photo, Featured badge, event date), `NewsDialog` for create/edit. Wired into `ChapterDetail.tsx` as the `value="spotlight"` tab. (Note: the separate "Announcements" tab is internally headed "Chapter News" — Spotlight is the distinct chapter-profile feed.)

### PNM Exchange (Rush Recruiting QR Flow)
- Active/pledge members generate a QR code that a PNM scans on their own phone — no login required — to add their contact info to the chapter's PNM list and receive the member's vCard in return.
- QR encodes URL: `{origin}/pnm-exchange/{chapterId}/{memberId}`.
- Public routes: `GET/POST /api/pnm-exchange/:chapterId/:memberId`. GET returns referrer + chapter; POST creates the PNM and returns referrer info for the vCard.
- Referrer must be `memberType` "active" or "pledge". POST is rate-limited per IP (20/hr, in-memory).
- Dedupe: matches existing `memberType="pnm"` only by email or phone. Never mutates active/pledge records that share contact info (which would corrupt referral metadata).
- `chapter_members.referredByMemberId` (nullable, self-ref, no FK — soft reference) tracks the referring member. Surfaced as "Referred By" column on the PNM tab of `MemberRoster`.
- Frontend: `client/src/pages/PnmExchangePage.tsx` (public mobile-first form + vCard download), `client/src/components/PnmExchangeDialog.tsx` (QR dialog used in Sidebar and PNM tab). Public route registered in `App.tsx` alongside `/privacy`, `/terms`.

### Colony Final Petition (Combined PDF Builder)
- On a colony chapter's roadmap, the "Final Petition" card builds ONE combined PDF modeled on the shared Pi-Alpha "Petition to Charter" structure: title page → editable cover letter (to the SEC) → letters of recommendation → workshop completion dates → member roster (active/pledge) → all 7 Operational Program documents in canonical order.
- **No LibreOffice**: uploaded `.docx` files are converted to HTML with `mammoth`. Because the bundle can also contain already-PDF uploads (recommendation letters may be `.docx` OR `.pdf`), the builder assembles the document as ordered "parts": each HTML part is rendered to its own PDF with the shared puppeteer browser (`launchBrowser()` from `server/kappaSigScraper.ts`, one browser pass via `renderHtmlDocsToPdfs`), uploaded PDFs are passed through as-is, then all parts are concatenated **in order** with `pdf-lib` (`mergePdfBuffers`). Helpers in `server/colonyPetition.ts` are generic for reuse by other document bundles.
- **Letters of Recommendation**: uploaded under the Final Petition card itself (Word `.docx` or PDF) and merged into the petition immediately after the cover letter. Stored as `colony_files` rows tagged with the `LETTERS_OF_RECOMMENDATION` sentinel (in `shared/colonyRoadmap.ts`, deliberately kept OUT of `OPERATIONAL_PROGRAMS` so they don't appear in the op-program grouping). Upload/delete is **officer-only** — enforced on the client (`canManage`) AND the server (`POST /api/chapters/:chapterId/colony/files` returns 403 for non-officers when the tag is `LETTERS_OF_RECOMMENDATION`). Order is stable: `storage.getColonyFiles()` returns newest-first, so both the builder and the UI sort recommendation letters oldest-first (`uploadedAt ASC, id ASC`) so the merge order matches what's shown. Corrupt/encrypted PDF uploads are caught per-file (`PDFDocument.load`) and replaced with an explanatory placeholder page so one bad file can't abort the whole build.
- **Editable settings** stored per chapter in `colony_petition` (chapterId unique; coverLetterBody, colonyName, universityName, signerName, signerTitle, workshopCompletions, includeRoster, includeWorkshops, updatedBy/At). `colonyName` is the colony's Greek-letter name (e.g. "Epsilon-Chi") shown on the title page, signature block, and PDF title; it defaults to the chapter name when blank.
- **Pre-populated fields (Colony / University / Signer Title)**: the edit dialog and PDF default these three fields from chapter data so a colony rarely types them. `colonyName` ← chapter name, `signerTitle` ← "Grand Master", and `universityName` ← the chapter's cached **Chapter Summary** (`accountSummary` jsonb, the `University` field). `extractUniversityFromSummary()` in `server/colonyPetition.ts` reads `accountSummary.fields` and returns the first non-blank `University` value, skipping Salesforce record IDs (15–18 char alnum) so an ID never lands on the petition. Blank-aware fallback via `preferSavedOrDefault()` (used in `resolveSettings` AND the GET route): a saved value wins only when it's actually filled in, so an empty saved value still pulls the default while any edited value flows straight into the generated PDF. When no row exists, `computePetitionDefaults()` returns sensible placeholders so the edit form and generated PDF always agree. The default cover letter body uses a literal `[Colony Name]` token (not the resolved name); at render time `fillColonyNamePlaceholder()` replaces every `[Colony Name]` (case-insensitive, spacing-tolerant) with the `colonyName` field value, so editing the Colony Name field always flows through to the letter. Older saved letters with the name baked in simply have no token to replace.
- **Operational Program docs** come from `colony_files` rows whose `operationalProgram` matches each of the 7 `OPERATIONAL_PROGRAMS` titles. Uploaded under the existing "Colony Files" card; the builder downloads each via `ObjectStorageService.getObjectEntityFile(objectPath)` (paths confined to `/objects/`).
- **API**: `GET/PUT /api/chapters/:chapterId/colony/petition` (settings; GET=canView, PUT=isOfficer) and `GET /api/chapters/:chapterId/colony/petition.pdf` (streams PDF, canView). All gated through `loadAgcContext()` + `isColonyChapter()`.
- **Frontend**: Final Petition card + edit dialog in `client/src/components/ColonyRoadmap.tsx` ("Build & Download Final Petition (PDF)" fetches the blob and triggers a download; "Edit Cover Letter & Pages" is officer-only via `canManage`).

### AI Assistant (Knowledge Base + Chat)
- Goal: index every PDF / page / linked file / training video from a list of kappasig.net resource pages, then let any logged-in user chat with the corpus (Claude) and run semantic document search (OpenAI embeddings). Citations link back to the original kappasig.net document.
- **Phase status**: P1 (foundation), P2 (document ingestion), P3 (video transcription) shipped. P4 (Claude chat + semantic search UI) and P5 (cost dashboard) still to do.
- **Secrets**: `OPENAI_API_KEY` (embeddings via `text-embedding-3-small` + Whisper), `ANTHROPIC_API_KEY` (Claude chat).
- **Packages**: `openai`, `@anthropic-ai/sdk`, `pdf-parse`, `mammoth`. `ffmpeg` is available system-wide via Nix.
- **DB**: `CREATE EXTENSION vector` enabled. Tables: `ai_sources`, `ai_documents`, `ai_chunks` (`embedding vector(1536)` managed via raw SQL, ivfflat cosine index), `ai_chats`, `ai_messages`.
- **Ingestion engine** (`server/aiIngest.ts`): Launches puppeteer, logs in via the requesting admin's stored kappasig.net credentials (`storage.getSalesforceCredentials`), walks each source by kind:
  - `resource-list` / `page`: indexes the page's own innerText as a "page" doc, then walks every link matching `.pdf/.docx/.pptx/.xlsx/.txt/.csv` or Salesforce file URLs (`/sfc/p/`, `/sfc/servlet.shepherd/`, `/servlet/servlet.fileDownload`).
  - `file`: single direct file URL.
  - `video-list`: kappasig.net training videos are domain-restricted **unlisted Vimeo embeds** rendered inside an apex iframe (`/apex/VolunteerTrainingDetails`) with RichFaces postback nav — NOT native `<video src>` tags. Ingestion reuses the proven `scrapeKappaSigTrainingVideos(username, password, category)` scraper (the same one the Learning Material page uses) to pull each video's `{title, embedUrl}`. Category is parsed from the source URL's `?Category=` param. Each video is then transcribed via `transcribeVimeoEmbed()`: `yt-dlp` downloads the audio (with a `https://www.kappasig.net/` referer to satisfy Vimeo's domain lock — installed as a Nix system dep), ffmpeg re-encodes to mono 22kHz 32kbps mp3 **segmented into 20-min chunks** (each ~4.5 MB, safely under Whisper's 25 MB cap so even long webinars transcribe in full), then each chunk goes through Whisper and the text is concatenated. Stored as `kind: "video-transcript"` (transcript in content). If download/transcription fails, falls back to indexing title + embed link only (`kind: "video"`). External processes (`yt-dlp` 10min, `ffmpeg` 15min, Whisper 5min/chunk) have hard timeouts via `runProcess()` so a hung process can't block the global ingestion mutex.
- **Authenticated downloads** use puppeteer's `page.cookies(url)` to grab session cookies, then call Node's native `fetch` with `Cookie` + `User-Agent` headers. This dodges browser CORS (Salesforce file URLs are cross-origin to kappasig.net) and avoids marshalling large binaries across the puppeteer boundary. If a login-form HTML is returned in place of a file, that's surfaced as an explicit error rather than silently embedded.
- **Chunking + embedding**: 3500-char chunks with 200-char overlap, batched at 96 per OpenAI `text-embedding-3-small` call. Persistence is transactional per document: embeddings run BEFORE the DB transaction, then `ai_documents` + all `ai_chunks` rows insert in one tx so partial state is impossible.
- **Job runner** (`server/aiJobs.ts`): in-memory `Map<sourceId, AiJobState>` with status/step/progress/log. Process-wide `ingestionInFlight` mutex serializes all refreshes — one source OR one refresh-all at a time, never two in parallel. Lost on server restart by design.
- **API**:
  - `GET /api/ai/sources` — any authenticated user. Powers the Sources admin panel and the "empty knowledge base" banner.
  - `POST /api/ai/sources` — admin only. Adds a new resource URL to the knowledge base. Validates `{ url, title, kind }` (kind ∈ `page` | `file` | `resource-list`), auto-detects `config.requiresAuth` (true only when host is/ends with `kappasig.net`), returns 409 on duplicate URL. Exposed via the "Import Information" card at the top of `AiSourcesTab` (Settings → AI Knowledge Base); after creating, the frontend auto-triggers that source's refresh to ingest it immediately.
  - `GET /api/ai/jobs` — admin only. Live job state for polling.
  - `POST /api/ai/sources/:id/refresh` — admin only, 202 + background job, returns 409 if any refresh is in flight or admin has no saved kappasig creds.
  - `POST /api/ai/refresh-all` — admin only, sequentially refreshes every enabled source.
- **Frontend** (`client/src/pages/AiAssistant.tsx`): Chat / Document Search / Sources (admin) tabs at `/ai-assistant`. Sidebar "AI Assistant" (Sparkles icon) between Calendar and Job Board. The Sources tab has a "Refresh All" button + per-source "Refresh" button, live polling of `/api/ai/jobs` (2s while active, 15s idle), progress bar + collapsible log. Cost-warning banner: "30–60 min and roughly $5–10 in OpenAI usage for the initial pull."
- **Naming convention**: every AI table/route/file uses the `ai*` / `/api/ai/*` prefix to keep the feature easy to find and tear out.

### Job Board & Alumni Network
- **Alumni Spotlights**: Featured alumni profiles with photo, bio, company, graduation year, and LinkedIn links.
- **Mentor Profiles**: Alumni offering mentorship with expertise areas, availability, and contact info. Mentorship requests via email.
- **Job Board**: Job postings with title, company, location, employment type, salary range, and application links.
- **Approval Workflow**: Non-admin submissions require admin approval before visibility. Admins see all (approved + pending) entries.
- **Key Entities**: `alumni_spotlights`, `mentor_profiles`, `job_posts` tables.
- **API Routes**: `/api/job-board/spotlights`, `/api/job-board/mentors`, `/api/job-board/jobs` with GET/POST/PATCH/DELETE.
- **Frontend**: Single page at `/job-board` with three tabs (Alumni Spotlights, Mentors, Job Board). Sidebar nav item visible to all authenticated users.

### SAJ Donations
- **External Link**: `https://donate.sajgiving.com/` opens in a new tab directly from the sidebar.
- **Sidebar**: "SAJ Donations" external link with Heart icon and external link indicator, visible to all authenticated users. Works the same as the GCM Finances link.

### Admin Area (Fraternity-wide management)
- **Sidebar**: "Admin" item (Shield icon) sits directly above Settings, gated to `canAccessAdmin = isSEC || isCommissioner || isSystemAdmin`. Threaded into `NavContent` as a prop (computed in `Sidebar`). Route `/admin` registered in `App.tsx`; page is `client/src/pages/AdminPage.tsx` with three tabs and its own access guard.
- **Fraternity-wide Announcements**: `announcements.isGlobal` (boolean, NOT NULL DEFAULT FALSE). When true, `storage.getAnnouncements` ORs the row into BOTH district and chapter feeds so it shows everywhere. The Admin tab creates these with `isGlobal: true` and lists/deletes only global ones. Backend authz: `POST /api/announcements` requires staff (`isSystemAdmin || hasType(user,"sec","commissioner") || hasRole(user,"COMM")`) **only when `isGlobal` is true** — normal district/chapter posting is unchanged. `DELETE /api/announcements/:id` is staff-gated.
- **Fraternity Calendar tab**: embeds the SEC/Fraternity Google Calendar. IMPORTANT — district-scope events sync to `districtSettings.googleCalendarId` on the backend, so the embed uses `googleCalendarId` (falling back to `portalCalendarId`) so created events actually appear. The add-event form posts `scope: "district"` and is gated to `isSEC || isSystemAdmin` to mirror the backend's `canManageDistrictEvents` (commissioners can't create district events, so they don't see the form).
- **Monthly Priorities**: `monthly_priorities` table (title, description, monthLabel, sortOrder, isActive, createdBy, createdAt). Routes `GET /api/monthly-priorities` (public read; `?activeOnly=true` filter), `POST/PATCH/DELETE` staff-gated. Admin tab does full CRUD + active toggle. The splash/Home page renders active ones via `client/src/components/MonthlyPrioritiesSection.tsx` (queryKey `["/api/monthly-priorities?activeOnly=true"]`; renders nothing when empty).
- **Production migration**: `announcements.is_global` column + `monthly_priorities` table are created idempotently in `server/productionSeed.ts` (the startup migration), NOT via drizzle-kit push.

---

## External Dependencies

### Database
- **PostgreSQL**: Primary data store.
- **Drizzle ORM**: Used for database interactions.

### Email & SMS
- **SendGrid**: For sending email-based OTP verification codes and email messages.
- **Twilio** (Optional): For SMS messaging.

### AI Services
- **OpenAI**: Embeddings (`text-embedding-3-small`) and audio transcription (Whisper) for the AI Assistant. Secret: `OPENAI_API_KEY`.
- **Anthropic (Claude)**: Chat for the AI Assistant. Secret: `ANTHROPIC_API_KEY`.

### Third-Party Services
- **Google Calendar**: For embedding calendars and event synchronization.
- **Google Fonts**: For typography (Outfit, Plus Jakarta Sans).
