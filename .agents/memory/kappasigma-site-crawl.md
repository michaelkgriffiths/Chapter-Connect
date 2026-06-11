---
name: kappasigma.org public-site crawl exclusions
description: How the AI knowledge-base crawler excludes the blog on the public kappasigma.org site, and how source config stays in sync.
---

# kappasigma.org site-crawl exclusions

The "Kappa Sigma Public Website" AI source (`kind: "site-crawl"`, url `https://www.kappasigma.org/`) is a WordPress site with **flat permalinks**: blog posts live at root-level slugs (e.g. `/from-the-worthy-grand-master/`) mixed in with real pages, so they **cannot** be excluded by an `excludePaths` prefix.

**Rule:** to exclude the blog, the crawler reads WordPress's `post-sitemap.xml` via the `excludeSitemaps` config key (supported in `ingestSiteCrawl` / `collectSitemapUrls` in `server/aiIngest.ts`) and skips every URL it lists. Archive listings are excluded by path: `/news/`, `/category/`, `/tag/`, `/author/` (plus the long-standing `/caduceus/`).

**Why:** the user asked to keep the blog out of the AI knowledge base. Path prefixes alone can't distinguish posts from pages on this site.

The blog is **also indexed as its own separate AI source** ("Kappa Sigma Blog", url `https://www.kappasigma.org/blog/`, also `kind: "site-crawl"`) using the **opposite** config key: `includeSitemaps: [post-sitemap.xml]`. So the same post-sitemap drives exclusion on the main site source and inclusion on the blog source — keep them in sync if the sitemap URL ever changes.

**`ingestSiteCrawl` sitemap config keys** (all optional, in source `config`):
- `excludeSitemaps` — skip every URL listed (used on the main source to drop blog posts). Fail-closed.
- `includeSitemaps` — **restricted** mode: seed the queue *only* from these URLs and drop any link not in the set, so it indexes exactly those pages and never follows links elsewhere. Used by the blog source. The root URL (e.g. `/blog/`, a listing page) is intentionally NOT seeded since it isn't in the post-sitemap. Fail-closed.
- `seedSitemaps` — **additive** mode (only active when not restricted): adds these URLs to the initial queue *and* keeps normal link-following BFS. Used on the main source with `page-sitemap.xml` so all real pages (incl. ones not linked from nav) get crawled. Best-effort, NOT fail-closed (BFS covers the site anyway). All seeded URLs still pass through the exclude filters.

Main source also excludes `/dipi_popup_maker/` (Divi popups, not real pages). The `jobs-sitemap.xml` was only a test placeholder, so it's not seeded.

**Refreshing these sources (operational):**
- "Refresh All" **deliberately skips** `kind: "site-crawl"` sources (too large). The public website AND blog sources must each be refreshed via their own per-source **Refresh** button in AI Assistant → Sources. If the AI can't answer something that lives on a public page (e.g. current SEC officers / commissioners on `/leadership/`), the most likely cause is the public source has simply never been refreshed (0 docs), not a code bug.
- Public site-crawl sources have `config.requiresAuth === false` — ingestion skips the kappasig.net login, so they need **no** stored credentials. The refresh route must therefore null-guard `creds` (use `creds?.username || ""`); dereferencing `creds.username` crashes the job for an admin who hasn't saved kappasig.net credentials.
  **Why:** this exact bug silently failed every public-site refresh. **How to apply:** any new ingest call site must stay null-safe on creds for `requiresAuth:false` sources.

**Sitemaps must be fetched as RAW XML, never via the headless browser:**
- WordPress/Yoast sitemaps ship an `<?xml-stylesheet type="text/xsl" ...?>` directive. If you load one through Puppeteer (`page.goto` + `response.text()`), Chromium applies the XSL transform and `text()` returns the *rendered HTML table* — **zero `<loc>` tags**. That silently yields 0 URLs and trips the fail-closed `excludeSitemaps`/`includeSitemaps` guards, aborting the entire crawl (0 docs). curl/Node-`fetch` return the real XML (e.g. post-sitemap.xml = 824 `<loc>`).
  **Why:** this is exactly why both .org sources sat at 0 docs. **How to apply:** `collectSitemapUrls()` uses Node's native `fetch` (desktop UA, AbortController timeout). Keep it that way; these sitemaps are public so no cookies/auth are needed. If an *authenticated* site-crawl source is ever added, this helper would need cookie/header injection.

**Crawl is text-only (no images):**
- `ingestSiteCrawl` enables Puppeteer request interception and `abort()`s `image`/`media`/`font`/`stylesheet` requests — we only need `innerText` + links, never page imagery. This cuts memory and load time sharply (heavy image pages no longer time out and get dropped along with their outbound links).
  **Why:** user flagged the crawler "taking pictures" wasting memory; the goal is text ingestion only.
- Keep `waitUntil: "networkidle2"` (NOT `domcontentloaded`). With assets blocked, idle is reached fast, and networkidle2 lets JS-injected nav/footer links render so page discovery stays complete. **Measured:** `domcontentloaded` undercounted (122 pages) vs `networkidle2` (182). Don't "optimize" back to domcontentloaded.
- Pages with `< 200` chars of body text are skipped as too-short. On .org this correctly drops boilerplate-only/test-stub slugs (e.g. `programs` is a legacy empty dup of the indexed `our-programs`; `chapter-listing`, `lifetime-dues-members` render only the header banner). 182 docs = every non-blog page with real text; lowering the threshold would just ingest repeated header/footer noise.

**Running a full site-crawl outside the UI (operational):**
- The crawl runs ~3-5s/page (networkidle2 + assets blocked) → ~182 non-blog pages ≈ 10-13 min, far past the bash 120s cap. A backgrounded `nohup` process is **reaped by the bash sandbox** when the tool call returns. To run it headless, use a temporary **workflow** (`configureWorkflow` console type running a one-off tsx script that calls `ingestAllSources([id], "", "")`), poll `ai_documents` count in the DB, then `removeWorkflow`. Must be ONE continuous process — `ingestSource` wipes the source's docs at start, so chunked restarts never finish.
- **CRITICAL — the one-off script must NOT exit.** Console workflows are auto-restarted by the supervisor when their command exits. Because `ingestSource` wipes the source's docs at the *start* of each run, a script that `process.exit()`s triggers a restart that re-wipes and re-crawls in a loop — and if you `removeWorkflow` mid-restart you're left with a half-crawled source (e.g. dropped from 182 → 10 docs). Make the script run the ingest once, then **idle forever** (`setInterval(()=>{}, 1<<30)`), so it never exits and never auto-restarts. Only after `last_status='ok'` and the doc count settles is it safe to `removeWorkflow` + delete the temp script.

**How to apply:**
- Both `excludeSitemaps` and `includeSitemaps` are **fail-closed** — if the configured sitemap(s) collectively yield zero URLs, ingestion throws instead of crawling, so the main source never silently re-indexes the blog and the blog source never indexes an empty/garbage set. If a refresh errors with "no URLs were collected", the post-sitemap URL/structure likely changed.
- Source `config` is the source of truth in `DEFAULT_AI_SOURCES` (`server/productionSeed.ts`). `seedAiSources()` inserts missing sources AND reconciles existing rows' `config` on boot (order-independent compare, since Postgres jsonb reorders keys), so deploys pick up new sources / exclusion changes without manual DB edits.
