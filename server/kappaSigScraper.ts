import puppeteer, { type Browser, type Page } from "puppeteer-core";
import { execSync } from "child_process";
import { existsSync } from "fs";

const BASE_URL = "https://www.kappasig.net";

let cachedChromiumPath: string | null = null;

/**
 * Resolve the chromium executable at runtime. The Nix store hash differs
 * between dev and production deployment images, so a hardcoded path will
 * silently hang puppeteer.launch in prod. Strategy:
 *   1. PUPPETEER_EXECUTABLE_PATH env override
 *   2. `which chromium` / `which chromium-browser` on PATH
 *   3. Glob /nix/store for any chromium-* /bin/chromium
 *   4. Common Linux fallback paths
 */
function resolveChromiumPath(): string {
  if (cachedChromiumPath) return cachedChromiumPath;

  const envPath = process.env.PUPPETEER_EXECUTABLE_PATH;
  if (envPath && existsSync(envPath)) {
    cachedChromiumPath = envPath;
    return envPath;
  }

  for (const cmd of ["chromium", "chromium-browser", "google-chrome"]) {
    try {
      const resolved = execSync(`which ${cmd}`, { encoding: "utf8" }).trim();
      if (resolved && existsSync(resolved)) {
        cachedChromiumPath = resolved;
        return resolved;
      }
    } catch {}
  }

  try {
    const found = execSync(
      `ls -d /nix/store/*-chromium-*/bin/chromium 2>/dev/null | head -1`,
      { encoding: "utf8" }
    ).trim();
    if (found && existsSync(found)) {
      cachedChromiumPath = found;
      return found;
    }
  } catch {}

  for (const p of ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome"]) {
    if (existsSync(p)) {
      cachedChromiumPath = p;
      return p;
    }
  }

  throw new Error(
    "Could not locate a chromium executable. Set PUPPETEER_EXECUTABLE_PATH or install chromium."
  );
}

export interface ScrapedMember {
  name: string;
  email: string | null;
  phone: string | null;
  role?: string | null;
  /** Authoritative member type when the roster was scraped via the kappasig.net
   * "member type" dropdown (Initiate → "active", Pledge → "pledge"). When set,
   * the server trusts this over the role-text heuristic. Undefined when the
   * roster has no such filter (single combined table). */
  memberType?: "active" | "pledge";
  /** "Code of Conduct Verification Completed" checkbox on the kappasig.net
   * roster. true = checked, false = unchecked, null = column not present. */
  codeOfConductComplete?: boolean | null;
  /** "# of Ritual Certificates" count from the kappasig.net roster column.
   * Integer 0+, or null when the column isn't present / value isn't numeric. */
  ritualCertificates?: number | null;
  /** All raw cell values for this row, so the consumer can position-match
   * against any column (kappasig.net puts the office in different columns
   * on different sub-tables — EC vs Advisors vs Volunteers). */
  allCells?: string[];
}

export interface ScrapeResult {
  members: ScrapedMember[];
  pageTitle?: string;
  error?: string;
}

export async function launchBrowser(): Promise<Browser> {
  const executablePath = resolveChromiumPath();
  console.log(`[kappaSigScraper] Launching chromium at ${executablePath}`);
  return puppeteer.launch({
    executablePath,
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
      "--no-zygote",
      "--disable-software-rasterizer",
      "--disable-background-networking",
      "--disable-default-apps",
      "--disable-extensions",
      "--disable-sync",
      "--disable-translate",
      "--metrics-recording-only",
      "--mute-audio",
      "--no-first-run",
    ],
    timeout: 60000,
    protocolTimeout: 60000,
  });
}

/**
 * Validate kappasig.net credentials by performing a real login in a headless
 * browser. Returns success or a structured error. Does not throw on bad creds.
 */
export async function testKappaSigLogin(username: string, password: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const HARD_TIMEOUT_MS = 75_000;
  let browser: Browser | null = null;
  const work = (async (): Promise<{ ok: true } | { ok: false; error: string }> => {
    try {
      const t0 = Date.now();
      browser = await launchBrowser();
      console.log(`[kappaSigScraper] browser launched in ${Date.now() - t0}ms`);
      const page = await browser.newPage();
      await page.evaluateOnNewDocument(() => { (globalThis as any).__name = (fn: any) => fn; });
      const tLogin = Date.now();
      await loginToKappaSig(page, username, password);
      console.log(`[kappaSigScraper] login completed in ${Date.now() - tLogin}ms`);
      return { ok: true };
    } catch (e: any) {
      console.error(`[kappaSigScraper] login error:`, e?.message || e);
      return { ok: false, error: e?.message || "Login failed" };
    }
  })();
  const timeout = new Promise<{ ok: false; error: string }>((resolve) =>
    setTimeout(() => resolve({ ok: false, error: `Login timed out after ${HARD_TIMEOUT_MS / 1000}s — kappasig.net may be slow or unreachable from the server` }), HARD_TIMEOUT_MS)
  );
  try {
    return await Promise.race([work, timeout]);
  } finally {
    if (browser) { try { await (browser as Browser).close(); } catch {} }
  }
}

// Type into a field robustly. The SF Lightning login form re-renders after
// first paint, which can detach an element handle between $() and click()
// ("Node is either not clickable or not an Element"). We resolve the field
// fresh, focus it via the DOM, clear it, and type — no handle .click().
async function typeIntoField(page: Page, selector: string, value: string): Promise<void> {
  await page.waitForSelector(selector, { visible: true, timeout: 20000 });
  // Focus + clear directly in the DOM so we never depend on click hit-testing.
  await page.evaluate((sel) => {
    const el = document.querySelector(sel) as HTMLInputElement | null;
    if (el) {
      el.focus();
      el.value = "";
    }
  }, selector);
  await page.type(selector, value, { delay: 30 });
}

async function doLoginAttempt(page: Page, username: string, password: string): Promise<void> {
  // Use domcontentloaded (not networkidle2) — Salesforce Experience Cloud
  // pages keep firing background requests and networkidle2 often eats most of
  // the 30s budget, leaving no time for waitForSelector. domcontentloaded
  // returns as soon as the HTML/JS is parsed; the SF Lightning form renders
  // shortly after, and our waitForSelector handles the wait.
  await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded", timeout: 30000 });

  // Fill username and password. If this fails, capture diagnostic info about
  // what page was actually served (verification challenge, bot-protection,
  // SF maintenance, etc.) so the operator can see it in the job log.
  try {
    await page.waitForSelector('input[name="username"], input[id="username"], input[type="text"]', { timeout: 20000 });
  } catch (e: any) {
    let diag = "";
    try {
      const url = page.url();
      const title = await page.title().catch(() => "");
      const bodyText = await page.evaluate(() => (document.body?.innerText || "").slice(0, 400)).catch(() => "");
      diag = ` [page=${url} title="${title}" body="${bodyText.replace(/\s+/g, " ").trim()}"]`;
    } catch {}
    throw new Error(`Login page did not render a username field within 20s.${diag}`);
  }

  // Small settle pause: the SF Lightning form often re-renders once right
  // after the inputs first appear. Typing too early detaches the element.
  await new Promise((r) => setTimeout(r, 800));

  await typeIntoField(page, 'input[name="username"], input[id="username"], input[type="text"]', username);
  await typeIntoField(page, 'input[name="password"], input[id="password"], input[type="password"]', password);

  // Submit. Trigger the click inside the DOM (with a handle-click fallback)
  // so we don't hit "Node is not clickable" when the button is overlaid or
  // re-rendered.
  const btnSelector = 'input[type="submit"][value="Log In"], button[type="submit"], input[value="Log In"]';
  await page.waitForSelector(btnSelector, { timeout: 20000 });

  // Arm the navigation wait BEFORE triggering the submit so a fast SF redirect
  // can't fire before we start listening (classic click→wait race). We click
  // in the DOM (bypasses hit-testing/overlay issues) and fall back to a
  // handle click if the element isn't resolvable in-page.
  // Use domcontentloaded (not networkidle2) — SF Experience Cloud keeps firing
  // background requests forever, so networkidle2 reliably times out in
  // production even when login succeeded.
  const navPromise = page
    .waitForNavigation({ waitUntil: "domcontentloaded", timeout: 45000 })
    .catch(() => null); // a missing nav event isn't fatal — we verify by URL/markers below
  const clickedInDom = await page.evaluate((sel) => {
    const el = document.querySelector(sel) as HTMLElement | null;
    if (!el) return false;
    el.scrollIntoView({ block: "center" });
    el.click();
    return true;
  }, btnSelector);
  if (!clickedInDom) {
    const loginBtn = await page.$(btnSelector);
    if (!loginBtn) throw new Error("Could not find login button");
    await loginBtn.click();
  }
  await navPromise;

  // Confirm the outcome. A credential failure may or may not navigate, so we
  // probe both the URL and any error marker. waitForSelector with a short
  // timeout catches an inline error that renders without a navigation event.
  const onLoginPage = () => {
    const u = page.url();
    return u.includes("/login") || u.includes("error");
  };
  if (onLoginPage()) {
    const errorEl = await page.$(".loginError, .error, [class*='error']");
    const errorText = errorEl ? await page.evaluate((el) => el?.textContent?.trim(), errorEl) : null;
    throw new BadCredentialsError(errorText || "Login failed — please check your username and password");
  }
}

// Thrown when kappasig.net rejects the supplied credentials. The retry
// wrapper must never retry this — retrying bad creds just wastes time.
class BadCredentialsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BadCredentialsError";
  }
}

export async function loginToKappaSig(page: Page, username: string, password: string): Promise<void> {
  // SF Lightning login is flaky — element handles can detach mid-flow during
  // re-render ("Node is either not clickable or not an Element"). Retry once
  // on a transient failure, but never retry a genuine bad-credentials error.
  try {
    await doLoginAttempt(page, username, password);
  } catch (err: any) {
    if (err instanceof BadCredentialsError) throw err;
    await new Promise((r) => setTimeout(r, 1500));
    await doLoginAttempt(page, username, password);
  }
}

export interface ChapterSearchResult {
  id: string;
  slug: string;
  url: string;
  label: string;
}

// ---- Directory (global) search: people + accounts ----------------------------
// kappasig.net global search returns two kinds of records:
//   - People  -> <a href="/s/detail/{id}"> with the person's full name as text.
//                The surrounding result row also carries a description like
//                "Michael K. Griffiths (Theta-Rho, McNeese State University, '87)"
//                and a status ("Alumnus, Good Standing"). Phone/email are NOT in
//                the results list — they live on the /s/detail/{id} record page.
//   - Accounts -> <a href="/s/account/{id}/{slug}"> for both chapters and
//                universities. We classify by Greek-letter heuristic.
export interface DirectoryPerson {
  type: "person";
  id: string;
  name: string;
  url: string;
  description: string; // e.g. "Theta-Rho, McNeese State University, '87"
  status: string;      // e.g. "Alumnus, Good Standing"
  phones: string[];
  emails: string[];
  addresses: string[]; // best-effort US mailing addresses from the detail page
}

export interface DirectoryAccount {
  type: "chapter" | "university";
  id: string;
  slug: string;
  name: string;
  url: string;
  // Best-effort physical/mailing address scraped from the account's record page.
  addresses: string[];
  // When a chapter has no address of its own, we fall back to the address of the
  // university it's associated with — this records which university that was.
  addressFromUniversity?: { name: string; url: string };
}

export interface DirectorySearchResults {
  people: DirectoryPerson[];
  accounts: DirectoryAccount[];
}

const DIR_GREEK = [
  "alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta",
  "iota", "kappa", "lambda", "mu", "nu", "xi", "omicron", "pi",
  "rho", "sigma", "tau", "upsilon", "phi", "chi", "psi", "omega", "prime",
];

// A chapter account label looks like "Theta-Rho" / "Pi-Chi" — hyphen-joined
// Greek letters. Universities are plain school names ("Ramapo College ...").
function classifyAccount(label: string): "chapter" | "university" {
  const parts = label.toLowerCase().split(/[-\s]+/).filter(Boolean);
  if (parts.length === 0) return "university";
  const greekParts = parts.filter((p) => DIR_GREEK.includes(p));
  // Chapter names are entirely Greek tokens (1-3 of them).
  if (greekParts.length === parts.length && parts.length <= 3) return "chapter";
  return "university";
}

/**
 * Search the kappasig.net global directory for people, chapters, and
 * universities. Optionally opens up to `maxDetailFetches` person record pages
 * to pull phone numbers / emails (best-effort — they are not in the results
 * list). Returns people and accounts separately so the caller can format them.
 */
export async function searchKappaSigDirectory(
  query: string,
  username: string,
  password: string,
  opts: { maxDetailFetches?: number; maxAccountDetailFetches?: number } = {},
): Promise<{ ok: true; results: DirectorySearchResults } | { ok: false; error: string }> {
  const maxDetailFetches = opts.maxDetailFetches ?? 5;
  const maxAccountDetailFetches = opts.maxAccountDetailFetches ?? 3;
  const HARD_TIMEOUT_MS = 110_000;
  let browser: Browser | null = null;

  const work = (async (): Promise<{ ok: true; results: DirectorySearchResults } | { ok: false; error: string }> => {
    try {
      browser = await launchBrowser();
      const page = await browser.newPage();
      await page.evaluateOnNewDocument(() => { (globalThis as any).__name = (fn: any) => fn; });
      await loginToKappaSig(page, username, password);

      const encoded = encodeURIComponent(query.trim());
      const searchUrl = `${BASE_URL}/s/global-search/${encoded}`;
      console.log(`[kappaSigScraper] directory search: ${searchUrl}`);
      try {
        await page.goto(searchUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
      } catch (e: any) {
        console.log(`[kappaSigScraper] directory goto failed (continuing to poll): ${e?.message || e}`);
      }
      await new Promise((r) => setTimeout(r, 1500));

      const scrape = async (): Promise<DirectorySearchResults> => {
        try {
          return await page.evaluate(() => {
            const people: any[] = [];
            const seenPeople = new Set<string>();
            const detailAnchors = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href*="/s/detail/"]'));
            for (const a of detailAnchors) {
              const m = a.getAttribute("href")?.match(/\/s\/detail\/([A-Za-z0-9]{15,18})/);
              if (!m) continue;
              const id = m[1];
              if (seenPeople.has(id)) continue;
              const name = (a.textContent || "").trim();
              if (!name) continue;
              seenPeople.add(id);
              // Walk up to the result row and read its descriptive text.
              let row: HTMLElement | null = a;
              for (let i = 0; i < 6 && row?.parentElement; i++) {
                row = row.parentElement;
                if ((row.textContent || "").includes("(")) break;
              }
              const rowText = (row?.textContent || "").replace(/\s+/g, " ").trim();
              const descMatch = rowText.match(/\(([^)]+)\)/);
              const description = descMatch ? descMatch[1].trim() : "";
              // Status follows the parenthetical. The result columns are
              // concatenated without separators ("Alumnus, Good StandingTheta-Rho
              // AlumnusAlumnusGraduate"), so capture an optional member-type
              // prefix plus a standing keyword and stop there.
              let status = "";
              if (descMatch) {
                const after = rowText.slice(rowText.indexOf(descMatch[0]) + descMatch[0].length).trim();
                const sm = after.match(/^([A-Za-z]+,\s*)?(Good Standing|Not in Good Standing|Resigned|Expelled|Deceased|Suspended|Inactive)/);
                if (sm) status = sm[0].replace(/\s+/g, " ").trim();
              }
              people.push({ type: "person", id, name, url: `https://www.kappasig.net/s/detail/${id}`, description, status, phones: [], emails: [], addresses: [] });
            }

            const accounts: any[] = [];
            const seenAcc = new Set<string>();
            const accountAnchors = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href*="/s/account/"]'));
            for (const a of accountAnchors) {
              const m = a.getAttribute("href")?.match(/\/s\/account\/([A-Za-z0-9]{15,18})\/([^/?#]+)/);
              if (!m) continue;
              const [, id, slug] = m;
              if (seenAcc.has(id)) continue;
              seenAcc.add(id);
              const label = (a.textContent || "").trim() || slug;
              accounts.push({ id, slug, name: label, url: `https://www.kappasig.net/s/account/${id}/${slug}` });
            }
            return { people, accounts };
          });
        } catch {
          return { people: [], accounts: [] };
        }
      };

      // Poll up to ~12s for results to render.
      let results: DirectorySearchResults = { people: [], accounts: [] };
      const deadline = Date.now() + 12000;
      while (Date.now() < deadline) {
        results = await scrape();
        if (results.people.length > 0 || results.accounts.length > 0) break;
        await new Promise((r) => setTimeout(r, 600));
      }

      // Classify accounts (chapter vs university).
      const accounts: DirectoryAccount[] = results.accounts.map((a) => ({
        type: classifyAccount(a.name),
        id: a.id,
        slug: a.slug,
        name: a.name,
        url: a.url,
        addresses: [],
      }));

      // Best-effort: open the top person records to pull phone/email.
      const people = results.people as DirectoryPerson[];
      const toFetch = people.slice(0, Math.max(0, maxDetailFetches));
      for (const person of toFetch) {
        try {
          await page.goto(person.url, { waitUntil: "domcontentloaded", timeout: 25000 });
        } catch { /* keep going — we'll just have no phone */ }
        const detDeadline = Date.now() + 12000;
        while (Date.now() < detDeadline) {
          const det = await page.evaluate(() => {
            const text = document.body.innerText || "";
            const flat = text.replace(/\s+/g, " ");
            const phones = Array.from(new Set((text.match(/\(?\d{3}\)?[\s.\-]\d{3}[\s.\-]\d{4}/g) || [])));
            const emails = Array.from(new Set((text.match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) || [])));
            // Best-effort US mailing address: a street number + street, city,
            // 2-letter state, and 5(+4) ZIP. Anchored on the ZIP to limit false
            // positives. Newlines were flattened to spaces above.
            const addresses = Array.from(
              new Set(
                (flat.match(/\d{1,6}\s+[A-Za-z0-9.,'#\- ]{3,60},\s*[A-Za-z .'\-]{2,40},?\s*[A-Z]{2}\s+\d{5}(?:-\d{4})?/g) || []).map(
                  (a) => a.replace(/\s+/g, " ").trim(),
                ),
              ),
            );
            return { phones, emails, addresses };
          }).catch(() => ({ phones: [], emails: [], addresses: [] as string[] }));
          if (det.phones.length || det.emails.length || det.addresses.length) {
            person.phones = det.phones.slice(0, 4);
            person.emails = det.emails.slice(0, 4);
            person.addresses = det.addresses.slice(0, 3);
            break;
          }
          await new Promise((r) => setTimeout(r, 1000));
        }
      }

      // Best-effort: open the top chapter/university account pages to pull a
      // physical address. Chapters often don't list an address of their own, so
      // when one is missing we follow the chapter's associated university link
      // and borrow that university's address instead.
      const accountsToFetch = accounts.slice(0, Math.max(0, maxAccountDetailFetches));
      for (const acc of accountsToFetch) {
        const det = await scrapeAccountAddress(page, acc.url);
        if (det.addresses.length) {
          acc.addresses = det.addresses.slice(0, 2);
          continue;
        }
        // Chapter with no address of its own → fall back to its university.
        if (acc.type === "chapter") {
          const uni = det.accountLinks.find(
            (l) => l.id !== acc.id && classifyAccount(l.name) === "university",
          );
          if (uni) {
            const uniUrl = `${BASE_URL}/s/account/${uni.id}/${uni.slug}`;
            const uniDet = await scrapeAccountAddress(page, uniUrl);
            if (uniDet.addresses.length) {
              acc.addresses = uniDet.addresses.slice(0, 2);
              acc.addressFromUniversity = { name: uni.name, url: uniUrl };
            }
          }
        }
      }

      return { ok: true, results: { people, accounts } };
    } catch (e: any) {
      console.error(`[kappaSigScraper] directory search error:`, e?.message || e);
      return { ok: false, error: e?.message || "Directory search failed" };
    }
  })();

  const timeout = new Promise<{ ok: false; error: string }>((resolve) =>
    setTimeout(() => resolve({ ok: false, error: `Directory search timed out after ${HARD_TIMEOUT_MS / 1000}s` }), HARD_TIMEOUT_MS),
  );
  try {
    return await Promise.race([work, timeout]);
  } finally {
    if (browser) { try { await (browser as Browser).close(); } catch {} }
  }
}

/**
 * Open a kappasig.net account record page (chapter or university) and pull a
 * best-effort physical/mailing address, plus any linked account records (used
 * to discover the university associated with a chapter). Polls briefly while the
 * Lightning page hydrates.
 */
async function scrapeAccountAddress(
  page: Page,
  url: string,
): Promise<{ addresses: string[]; accountLinks: Array<{ id: string; slug: string; name: string }> }> {
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25000 });
  } catch { /* keep going — we'll just have no address */ }

  let out: { addresses: string[]; accountLinks: Array<{ id: string; slug: string; name: string }> } = {
    addresses: [],
    accountLinks: [],
  };
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const det = await page.evaluate(() => {
      const text = document.body.innerText || "";
      const flat = text.replace(/\s+/g, " ");
      // Same ZIP-anchored US address heuristic used for person records.
      const addresses = Array.from(
        new Set(
          (flat.match(/\d{1,6}\s+[A-Za-z0-9.,'#\- ]{3,60},\s*[A-Za-z .'\-]{2,40},?\s*[A-Z]{2}\s+\d{5}(?:-\d{4})?/g) || []).map(
            (a) => a.replace(/\s+/g, " ").trim(),
          ),
        ),
      );
      const accountLinks: Array<{ id: string; slug: string; name: string }> = [];
      const seen = new Set<string>();
      for (const a of Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href*="/s/account/"]'))) {
        const m = a.getAttribute("href")?.match(/\/s\/account\/([A-Za-z0-9]{15,18})\/([^/?#]+)/);
        if (!m) continue;
        const [, id, slug] = m;
        if (seen.has(id)) continue;
        seen.add(id);
        accountLinks.push({ id, slug, name: (a.textContent || "").trim() || slug });
      }
      return { addresses, accountLinks };
    }).catch(() => ({ addresses: [] as string[], accountLinks: [] as Array<{ id: string; slug: string; name: string }> }));

    if (det.addresses.length || det.accountLinks.length) {
      out = { addresses: det.addresses, accountLinks: det.accountLinks };
    }
    if (det.addresses.length) break;
    await new Promise((r) => setTimeout(r, 800));
  }
  return out;
}

/**
 * Search kappasig.net for a chapter by name and return the matching
 * /s/account/{id}/{slug} record. Chapter pages follow the pattern
 *   https://www.kappasig.net/s/account/001i000000yoDjaAAE/thetarho
 * so we scan the search results page for the first matching link.
 */
export async function searchKappaSigChapter(
  query: string,
  username: string,
  password: string
): Promise<{ ok: true; results: ChapterSearchResult[] } | { ok: false; error: string }> {
  const HARD_TIMEOUT_MS = 75_000;
  let browser: Browser | null = null;
  const work = (async (): Promise<{ ok: true; results: ChapterSearchResult[] } | { ok: false; error: string }> => {
    try {
      browser = await launchBrowser();
      const page = await browser.newPage();
      await page.evaluateOnNewDocument(() => { (globalThis as any).__name = (fn: any) => fn; });
      await loginToKappaSig(page, username, password);

      const trimmed = query.trim();
      // Two-pass search: first try the fully-hyphenated form (spaces → dashes),
      // then the fully-spaced form (dashes → spaces). Combine the results so
      // either variant of the user's input ("Theta Prime" or "Theta-Prime")
      // surfaces the same chapter.
      const variants: string[] = [];
      const push = (v: string) => { const t = v.trim(); if (t && !variants.includes(t)) variants.push(t); };
      push(trimmed.replace(/\s+/g, "-")); // pass 1: all spaces → dashes
      push(trimmed.replace(/-/g, " ").replace(/\s+/g, " ")); // pass 2: all dashes → spaces

      const expectedSlug = trimmed.toLowerCase().replace(/\s+/g, "-").replace(/-+/g, "-");

      // Wrap in try/catch — SF Experience Cloud often does a client-side
      // navigation right after page.goto, which destroys the JS execution
      // context mid-evaluate and surfaces as "Execution context was destroyed".
      // We just retry on the next poll tick.
      const scrapeResults = async (): Promise<ChapterSearchResult[]> => {
        try {
          return await page.evaluate(() => {
            const out: { id: string; slug: string; url: string; label: string }[] = [];
            const seen = new Set<string>();
            const anchors = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href*="/s/account/"]'));
            for (const a of anchors) {
              const m = a.getAttribute("href")?.match(/\/s\/account\/([A-Za-z0-9]{15,18})\/([^/?#]+)/);
              if (!m) continue;
              const [, id, slug] = m;
              if (seen.has(id)) continue;
              seen.add(id);
              const label = (a.textContent || "").trim() || slug;
              out.push({
                id,
                slug,
                url: `https://www.kappasig.net/s/account/${id}/${slug}`,
                label,
              });
            }
            return out;
          });
        } catch (e: any) {
          // Context destroyed mid-eval — caller will retry.
          return [];
        }
      };

      let results: ChapterSearchResult[] = [];
      for (const variant of variants) {
        const encoded = encodeURIComponent(variant);
        const searchUrl = `${BASE_URL}/s/global-search/${encoded}`;
        console.log(`[kappaSigScraper] searching: ${searchUrl}`);
        try {
          // domcontentloaded instead of networkidle2: the SF page keeps long-
          // polling and never goes idle, so networkidle2 either times out or
          // races the client-side navigation that destroys the context.
          await page.goto(searchUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
        } catch (e: any) {
          console.log(`[kappaSigScraper] goto failed (continuing to poll): ${e?.message || e}`);
        }
        // Let the SPA settle past its initial client-side redirect.
        await new Promise(r => setTimeout(r, 1500));
        // Poll up to ~10s per variant. Each scrape is wrapped so a navigation
        // mid-eval just yields [] and we retry on the next tick.
        const deadline = Date.now() + 10000;
        while (Date.now() < deadline) {
          results = await scrapeResults();
          if (results.length > 0) break;
          await new Promise(r => setTimeout(r, 500));
        }
        // Prefer a result whose slug actually matches the user's query — this
        // protects "Theta-Prime" from being shadowed by a "Theta" prefix match.
        if (results.some(r => r.slug.toLowerCase() === expectedSlug)) {
          results = results.filter(r => r.slug.toLowerCase() === expectedSlug)
            .concat(results.filter(r => r.slug.toLowerCase() !== expectedSlug));
          break;
        }
        if (results.length > 0) break;
      }

      return { ok: true, results };
    } catch (e: any) {
      console.error(`[kappaSigScraper] chapter search error:`, e?.message || e);
      return { ok: false, error: e?.message || "Chapter search failed" };
    }
  })();
  const timeout = new Promise<{ ok: false; error: string }>((resolve) =>
    setTimeout(() => resolve({ ok: false, error: `Chapter search timed out after ${HARD_TIMEOUT_MS / 1000}s` }), HARD_TIMEOUT_MS)
  );
  try {
    return await Promise.race([work, timeout]);
  } finally {
    if (browser) { try { await (browser as Browser).close(); } catch {} }
  }
}

// ---------------------------------------------------------------------------
// A Greater Cause (AGC) per-member entries
// ---------------------------------------------------------------------------
// One AGC entry is a single contribution by one member: some number of service
// hours and/or dollars raised, plus an optional Military Heroes Campaign (MHC)
// dollar amount, on a given date. We sum the entries per member for the current
// program year (on/after May 1) so each member gets running totals.
export interface ScrapedAgcEntry {
  /** Member (Contact) name exactly as it appears in the AGC entry row. */
  name: string;
  /** Salesforce Contact/User id from the row's record link, if present. */
  contactId: string | null;
  agcHours: number;
  agcDollars: number;
  mhcDollars: number;
}

// One INDIVIDUAL (non-aggregated) AGC entry row, kept so officers can reconcile
// each line against hours from the chapter's events.
export interface ScrapedAgcRawEntry {
  /** Member (Contact) name exactly as it appears in the row. */
  name: string;
  /** Salesforce Contact/User id from the row's record link, if present. */
  contactId: string | null;
  /** Date string exactly as displayed (verbatim), or null when absent. */
  date: string | null;
  /** An activity/type/description column when present, else null. */
  description: string | null;
  hours: number;
  dollars: number;
  mhcDollars: number;
}

/**
 * Compute the "since May 1" program-year cutoff. The fraternity's AGC year
 * starts May 1; if we're before May 1 we're still in the year that began on
 * May 1 of the PREVIOUS calendar year.
 */
function agcProgramYearStart(now = new Date()): Date {
  const y = now.getFullYear();
  // getMonth() is 0-based: April = 3, May = 4.
  const startYear = now.getMonth() < 4 ? y - 1 : y;
  return new Date(startYear, 4, 1); // May 1, local time, midnight
}

/**
 * Scrape a chapter's "A Greater Cause" (AGC) entries from the kappasig.net
 * related-list page:
 *   /s/account/related/{accountId}/AGCEntries__r
 *
 * The related-list full view is a native Lightning (LWR) datatable rendered
 * inside shadow DOM, so we walk shadow roots to read the table, map columns by
 * header text (with numeric fallbacks), scroll to load lazily-rendered rows,
 * filter to the current program year (on/after May 1), and sum per member.
 */
export async function scrapeChapterAgcEntries(
  username: string,
  password: string,
  accountId: string,
): Promise<{ ok: true; entries: ScrapedAgcEntry[]; rawEntries: ScrapedAgcRawEntry[] } | { ok: false; error: string }> {
  const HARD_TIMEOUT_MS = 95_000;
  const cutoff = agcProgramYearStart();
  let browser: Browser | null = null;

  const work = (async (): Promise<{ ok: true; entries: ScrapedAgcEntry[]; rawEntries: ScrapedAgcRawEntry[] } | { ok: false; error: string }> => {
    try {
      browser = await launchBrowser();
      const page = await browser.newPage();
      await page.evaluateOnNewDocument(() => { (globalThis as any).__name = (fn: any) => fn; });
      await loginToKappaSig(page, username, password);

      const url = `${BASE_URL}/s/account/related/${accountId}/AGCEntries__r`;
      console.log(`[kappaSigScraper] scraping AGC entries: ${url}`);
      try {
        await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
      } catch (e: any) {
        console.log(`[kappaSigScraper] AGC goto failed (continuing to poll): ${e?.message || e}`);
      }
      // Let the LWR datatable hydrate past its initial client-side redirect.
      await new Promise((r) => setTimeout(r, 2500));

      // Pull every data row out of the page, walking shadow roots. Returns the
      // raw cell text per row plus any record-link id/text, so column mapping
      // happens once in Node where it's easy to reason about.
      type RawRow = { cells: string[]; headers: string[]; linkId: string | null; linkText: string | null };
      const extractRows = async (): Promise<RawRow[]> => {
        try {
          return await page.evaluate(() => {
            // Collect all elements across the light DOM AND every shadow root.
            const all: Element[] = [];
            const stack: (Document | ShadowRoot)[] = [document];
            while (stack.length) {
              const node = stack.pop()!;
              const els = Array.from(node.querySelectorAll("*"));
              for (const el of els) {
                all.push(el);
                const sr = (el as any).shadowRoot as ShadowRoot | null;
                if (sr) stack.push(sr);
              }
            }

            const tables = all.filter((el) => el.tagName === "TABLE") as HTMLTableElement[];
            const rows: Array<{ cells: string[]; headers: string[]; linkId: string | null; linkText: string | null }> = [];

            const idFromAnchor = (a: HTMLAnchorElement): { id: string; text: string } | null => {
              const href = a.getAttribute("href") || "";
              const m = href.match(/\/s\/(?:detail|contact|account|lightning\/r\/\w+)\/([A-Za-z0-9]{15,18})/)
                || href.match(/\/([A-Za-z0-9]{15,18})(?:\/view|\/?$)/);
              if (!m) return null;
              const text = (a.textContent || "").replace(/\s+/g, " ").trim();
              return { id: m[1], text };
            };

            for (const table of tables) {
              // Header cells: prefer thead, else the first row that has <th>.
              let headerCells: string[] = [];
              const thead = table.querySelector("thead");
              if (thead) {
                headerCells = Array.from(thead.querySelectorAll("th, td")).map(
                  (c) => (c.getAttribute("aria-label") || c.textContent || "").replace(/\s+/g, " ").trim().toLowerCase(),
                );
              }
              const bodyRows = Array.from((table.querySelector("tbody") || table).querySelectorAll("tr"));
              for (const tr of bodyRows) {
                const tds = Array.from(tr.querySelectorAll("th, td"));
                if (tds.length === 0) continue;
                if (!headerCells.length && tr.querySelector("th") && !tr.querySelector("td")) {
                  // This row is the header — capture it and skip.
                  headerCells = tds.map((c) => (c.textContent || "").replace(/\s+/g, " ").trim().toLowerCase());
                  continue;
                }
                const cells = tds.map((c) => (c.textContent || "").replace(/\s+/g, " ").trim());
                if (cells.every((c) => c === "")) continue;
                let linkId: string | null = null;
                let linkText: string | null = null;
                for (const a of Array.from(tr.querySelectorAll<HTMLAnchorElement>("a[href]"))) {
                  const info = idFromAnchor(a);
                  if (info && info.text) { linkId = info.id; linkText = info.text; break; }
                  if (info && !linkId) { linkId = info.id; linkText = info.text || null; }
                }
                rows.push({ cells, headers: headerCells, linkId, linkText });
              }
            }
            return rows;
          });
        } catch {
          return [];
        }
      };

      // Scroll to coax the lazy datatable into rendering all rows. Stop when the
      // row count stops growing for two consecutive passes (or we hit the cap).
      let rawRows: RawRow[] = [];
      let stable = 0;
      for (let i = 0; i < 25 && stable < 2; i++) {
        const current = await extractRows();
        if (current.length > rawRows.length) {
          rawRows = current;
          stable = 0;
        } else {
          stable++;
        }
        await page.evaluate(() => {
          // Scroll the window and any obvious scrollable container to the bottom.
          window.scrollTo(0, document.body.scrollHeight);
          document.querySelectorAll<HTMLElement>(".slds-scrollable, .slds-scrollable_y, [role='grid']").forEach((el) => {
            el.scrollTop = el.scrollHeight;
          });
        }).catch(() => {});
        await new Promise((r) => setTimeout(r, 900));
      }
      // Final read after the last scroll settles.
      const finalRows = await extractRows();
      if (finalRows.length >= rawRows.length) rawRows = finalRows;

      console.log(`[kappaSigScraper] AGC raw rows: ${rawRows.length}`);

      // ----- Column mapping + aggregation (Node side) -----
      const parseNum = (s: string | undefined): number => {
        if (!s) return 0;
        const m = s.replace(/[, $]/g, "").match(/-?\d+(?:\.\d+)?/);
        return m ? parseFloat(m[0]) : 0;
      };
      const parseDate = (s: string | undefined): Date | null => {
        if (!s) return null;
        const t = Date.parse(s);
        return isNaN(t) ? null : new Date(t);
      };

      const agg = new Map<string, ScrapedAgcEntry>();
      const rawEntries: ScrapedAgcRawEntry[] = [];
      for (const row of rawRows) {
        const headers = row.headers;
        const findCol = (pred: (h: string) => boolean) => headers.findIndex(pred);
        const hoursCol = findCol((h) => /hour/.test(h));
        const mhcCol = findCol((h) => /military|mhc|hero/.test(h) && /(dollar|amount|\$|raised)/.test(h));
        const dollarsCol = findCol((h) => /(dollar|amount|raised)/.test(h) && !/military|mhc|hero/.test(h));
        const dateCol = findCol((h) => /date/.test(h));
        const nameCol = findCol((h) => /(contact|member|brother|name)/.test(h) && !/entry/.test(h));
        const descCol = findCol((h) => /(activit|type|descript|categ|project|event|cause|name)/.test(h) && !/(contact|member|brother)/.test(h));

        // Date filter — keep entries on/after the program-year start. If there's
        // no recognizable date column/value, keep the row (best effort).
        const dateStr = dateCol >= 0 ? row.cells[dateCol] : row.cells.find((c) => /\d{1,4}[\/\-]\d{1,2}[\/\-]\d{1,4}/.test(c));
        const d = parseDate(dateStr);
        if (d && d < cutoff) continue;

        // Member name: prefer the record-link text, then a name-like column,
        // then the first cell that looks like a person name.
        let name = (row.linkText || "").trim();
        if (!name && nameCol >= 0) name = (row.cells[nameCol] || "").trim();
        if (!name) {
          name = row.cells.find((c) => /^[A-Za-z][A-Za-z'’.\-]+(,?\s+[A-Za-z][A-Za-z'’.\-]+){1,3}$/.test(c)) || "";
        }
        name = name.replace(/\s+/g, " ").trim();
        if (!name) continue;

        let hours = hoursCol >= 0 ? parseNum(row.cells[hoursCol]) : 0;
        let dollars = dollarsCol >= 0 ? parseNum(row.cells[dollarsCol]) : 0;
        let mhc = mhcCol >= 0 ? parseNum(row.cells[mhcCol]) : 0;
        // If headers were unreadable, fall back to numeric cells by position:
        // treat the largest as dollars and a small (<1000) value as hours.
        if (hoursCol < 0 && dollarsCol < 0 && mhcCol < 0) {
          const nums = row.cells.map(parseNum).filter((n) => n > 0);
          if (nums.length) {
            dollars = Math.max(...nums);
            const h = nums.find((n) => n !== dollars && n < 1000);
            if (h) hours = h;
          }
        }

        // Keep the individual line for reconciliation. Skip a description that's
        // just the member's name again (common when the only "name" column is the
        // record link), so the description column stays meaningful.
        let desc = descCol >= 0 ? (row.cells[descCol] || "").replace(/\s+/g, " ").trim() : "";
        if (desc && desc.toLowerCase() === name.toLowerCase()) desc = "";
        rawEntries.push({
          name,
          contactId: row.linkId,
          date: dateStr ? dateStr.replace(/\s+/g, " ").trim() : null,
          description: desc || null,
          hours: Math.round(hours),
          dollars: Math.round(dollars),
          mhcDollars: Math.round(mhc),
        });

        const key = (row.linkId || name.toLowerCase());
        const existing = agg.get(key);
        if (existing) {
          existing.agcHours += hours;
          existing.agcDollars += dollars;
          existing.mhcDollars += mhc;
          if (!existing.contactId && row.linkId) existing.contactId = row.linkId;
        } else {
          agg.set(key, {
            name,
            contactId: row.linkId,
            agcHours: hours,
            agcDollars: dollars,
            mhcDollars: mhc,
          });
        }
      }

      const entries = Array.from(agg.values()).map((e) => ({
        ...e,
        agcHours: Math.round(e.agcHours),
        agcDollars: Math.round(e.agcDollars),
        mhcDollars: Math.round(e.mhcDollars),
      }));
      console.log(`[kappaSigScraper] AGC members with entries: ${entries.length} (${rawEntries.length} raw rows)`);
      return { ok: true, entries, rawEntries };
    } catch (e: any) {
      console.error(`[kappaSigScraper] AGC scrape error:`, e?.message || e);
      return { ok: false, error: e?.message || "AGC scrape failed" };
    }
  })();

  const timeout = new Promise<{ ok: false; error: string }>((resolve) =>
    setTimeout(() => resolve({ ok: false, error: `AGC scrape timed out after ${HARD_TIMEOUT_MS / 1000}s` }), HARD_TIMEOUT_MS),
  );
  try {
    return await Promise.race([work, timeout]);
  } finally {
    if (browser) { try { await (browser as Browser).close(); } catch {} }
  }
}

/**
 * Find the frame that actually contains the roster table. The kappasig.net
 * ChapterRoster page is a Visualforce page embedded in Experience Cloud — the
 * real content lives inside one or more nested iframes. Score each frame and
 * pick the one with the most member-like content.
 */
async function findRosterFrame(page: Page): Promise<import("puppeteer-core").Frame> {
  const deadline = Date.now() + 15000;
  let bestFrame: import("puppeteer-core").Frame | null = null;
  let bestScore = 0;

  while (Date.now() < deadline) {
    const frames = page.frames();
    for (const f of frames) {
      try {
        const score = await f.evaluate(() => {
          let best = 0;
          document.querySelectorAll("table").forEach(t => {
            const rows = t.querySelectorAll("tr").length;
            const headerText = (t.querySelector("tr")?.textContent || "").toLowerCase();
            const hasMemberHeader = /name|email|phone|member|role|position/.test(headerText);
            const hasEmailsInBody = !!t.querySelector("td a[href^='mailto:'], td")
              && /@[\w.-]+\.[a-z]{2,}/i.test(t.textContent || "");
            let score = rows;
            if (hasMemberHeader) score += 20;
            if (hasEmailsInBody) score += 10;
            if (score > best) best = score;
          });
          // Bonus if frame has pagination controls
          const txt = document.body?.textContent?.toLowerCase() || "";
          if (txt.includes("first") && txt.includes("next") && txt.includes("last")) best += 15;
          return best;
        }).catch(() => 0);

        if (score > bestScore) {
          bestScore = score;
          bestFrame = f;
        }
      } catch { /* frame detached, skip */ }
    }
    if (bestScore >= 25) return bestFrame!; // Confident match
    await new Promise(r => setTimeout(r, 500));
  }
  return bestFrame || page.mainFrame();
}

/**
 * Re-locate the roster frame after a navigation/refresh. Used between pagination
 * clicks since Visualforce postbacks may detach the old frame reference.
 */
async function refindRosterFrame(
  page: Page,
  previous: import("puppeteer-core").Frame
): Promise<import("puppeteer-core").Frame> {
  // Check if previous frame is still attached & has a table
  try {
    const stillValid = await previous.evaluate(() => document.querySelectorAll("table tr").length > 1).catch(() => false);
    if (stillValid) return previous;
  } catch { /* detached */ }
  return findRosterFrame(page);
}

export interface MemberTypeOption {
  /** The <option> value to select. */
  value: string;
  /** The visible label, e.g. "Initiate" or "Pledge". */
  label: string;
  /** Our normalized member type. */
  type: "active" | "pledge";
}

/**
 * kappasig.net rosters split Initiates and Pledges behind a "member type"
 * dropdown — by default only Initiates are shown, so a plain scrape misses
 * every pledge. Search every frame for a <select> whose options include both
 * an Initiate-like and a Pledge-like choice, and return the normalized options
 * (active-first). Returns null when no such filter exists (some chapters render
 * one combined table — handled by the role-text heuristic instead).
 *
 * We deliberately return only the option values, NOT the frame: Visualforce
 * postbacks detach/recreate frames, so selection re-resolves the live frame
 * every call (see selectMemberTypeAcrossFrames) rather than caching one.
 */
async function findMemberTypeFilter(page: Page): Promise<MemberTypeOption[] | null> {
  for (const frame of page.frames()) {
    let raw: Array<{ value: string; label: string }> = [];
    try {
      raw = await frame.evaluate(() => {
        const selects = Array.from(document.querySelectorAll("select")) as HTMLSelectElement[];
        for (const sel of selects) {
          const options = Array.from(sel.options).map((o) => ({
            value: o.value,
            label: (o.textContent || "").trim(),
          }));
          const hasPledge = options.some((o) => /pledge/i.test(o.label));
          const hasInitiate = options.some((o) => /initiate|active/i.test(o.label));
          if (hasPledge && hasInitiate) return options;
        }
        return [];
      });
    } catch {
      // Detached/cross-origin frame — skip it, keep scanning the others.
      raw = [];
    }
    if (raw.length) {
      // Normalize + dedupe by type (keep the first option of each type), then
      // order active-first so Initiates seed the dedup map before Pledges.
      const mapped: MemberTypeOption[] = [];
      const seen = new Set<string>();
      for (const o of raw) {
        const type: "active" | "pledge" | null = /pledge/i.test(o.label)
          ? "pledge"
          : /initiate|active/i.test(o.label)
            ? "active"
            : null;
        if (!type || seen.has(type)) continue;
        seen.add(type);
        mapped.push({ value: o.value, label: o.label, type });
      }
      mapped.sort((a, b) => (a.type === b.type ? 0 : a.type === "active" ? -1 : 1));
      if (mapped.length >= 2) return mapped;
    }
  }
  return null;
}

/**
 * Select the member-type option (by value) in whichever live frame currently
 * hosts a <select> offering it, then fire change/input so the Visualforce
 * postback reloads the roster table. Re-resolves frames on every call so a
 * postback that recreated the iframe can't leave us holding a stale handle.
 *
 * Returns true when the option was found and selected. Returns false ONLY when
 * no live frame contains the option (genuinely absent). Frame-eval errors
 * (e.g. "Execution context was destroyed" mid-postback) are RE-THROWN so the
 * caller's withNavRetry can retry — they must not be confused with "absent".
 */
async function selectMemberTypeAcrossFrames(page: Page, optionValue: string): Promise<boolean> {
  let lastEvalError: unknown = null;
  for (const frame of page.frames()) {
    let selected = false;
    try {
      selected = await frame.evaluate((val) => {
        const selects = Array.from(document.querySelectorAll("select")) as HTMLSelectElement[];
        for (const sel of selects) {
          const opt = Array.from(sel.options).find((o) => o.value === val);
          if (opt) {
            sel.value = val;
            sel.dispatchEvent(new Event("change", { bubbles: true }));
            sel.dispatchEvent(new Event("input", { bubbles: true }));
            return true;
          }
        }
        return false;
      }, optionValue);
    } catch (e) {
      // Detached/navigating frame — remember it but keep trying other frames.
      lastEvalError = e;
      continue;
    }
    if (selected) return true;
  }
  // If every candidate frame threw (rather than cleanly reporting "absent"),
  // surface the error so withNavRetry retries instead of silently skipping.
  if (lastEvalError) throw lastEvalError;
  return false;
}

/**
 * Lightweight fingerprint of the currently displayed roster: the first handful
 * of member names/emails. Used to confirm a member-type postback actually
 * changed the view before we trust + tag the rows.
 */
async function rosterViewFingerprint(frame: import("puppeteer-core").Frame): Promise<string> {
  try {
    const members = await extractMembersFromFrame(frame);
    return members
      .slice(0, 8)
      .map((m) => `${m.name}|${m.email ?? ""}`)
      .join("§");
  } catch {
    return "";
  }
}

/**
 * Extract members from the current state of the given frame.
 */
async function extractMembersFromFrame(frame: import("puppeteer-core").Frame): Promise<ScrapedMember[]> {
  return frame.evaluate(() => {
    const results: Array<{ name: string; email: string | null; phone: string | null; role: string | null; codeOfConductComplete: boolean | null; ritualCertificates: number | null; allCells: string[] }> = [];

    // Score every table — the kappasig.net Chapter Officers page renders
    // multiple sections (Advisors, EC Officers, Chapter Volunteers) as separate
    // tables. Read members from EVERY member-like table, not just the best one.
    const memberTables: HTMLTableElement[] = [];
    document.querySelectorAll("table").forEach(t => {
      const headerText = (t.querySelector("tr")?.textContent || "").toLowerCase();
      const bodyText = (t.textContent || "");
      const rows = t.querySelectorAll("tr").length;
      const hasMemberHeader = /name|member/.test(headerText)
        || /email|e-mail/.test(headerText)
        || /role|position|office/.test(headerText);
      const hasEmailInBody = /[\w._%+\-]+@[\w.\-]+\.[a-z]{2,}/i.test(bodyText);
      if (rows >= 2 && (hasMemberHeader || hasEmailInBody)) {
        memberTables.push(t as HTMLTableElement);
      }
    });

    if (memberTables.length === 0) return results;

    const extractFromTable = (table: HTMLTableElement) => {
      const allRows = Array.from(table.querySelectorAll("tr"));
      let headerRow: HTMLTableRowElement | null = null;
      let headerIdx = -1;
      for (let i = 0; i < Math.min(3, allRows.length); i++) {
        const r = allRows[i];
        const hasTH = r.querySelector("th");
        const text = (r.textContent || "").toLowerCase();
        if (hasTH || /name|email|phone|member|role|position|office/.test(text)) {
          headerRow = r;
          headerIdx = i;
          break;
        }
      }

      const headerCells = headerRow
        ? Array.from(headerRow.querySelectorAll("th, td")).map(c => (c.textContent || "").trim().toLowerCase())
        : [];

      const findCol = (...keywords: string[]) =>
        headerCells.findIndex(h => keywords.some(k => h.includes(k)));

      const nameCol = findCol("name", "member");
      const emailCol = findCol("email", "e-mail");
      const phoneCol = findCol("phone", "mobile", "cell");
      const roleCol = findCol("role", "position", "office", "status");
      // Code of Conduct: "Code of Conduct", "Code of Conduct Date", "Conduct Complete" etc.
      const codeOfConductCol = headerCells.findIndex(h => /code\s*of\s*conduct|conduct\s*(complete|date|status)/.test(h));
      // Ritual Certifications: "Ritual Cert", "Ritual Certifications", "Ritual Certificates".
      // Require the word "ritual" in the same header to avoid matching unrelated
      // "Cert" columns (e.g. CPR Cert, Risk Mgmt Cert) that sometimes appear.
      const ritualCol = headerCells.findIndex(h => /ritual/.test(h) && /cert/.test(h));

      // Pager/control row patterns to skip
      const isPagerRow = (rowText: string): boolean => {
        const t = rowText.trim().toLowerCase();
        if (t.length === 0) return true;
        if (/^(first|back|next|last|previous|prev)(\s|$|>|<|«|»)/.test(t)) return true;
        if (/page\s+\d+\s+of\s+\d+/.test(t)) return true;
        if (t === "first back next last" || t === "first previous next last") return true;
        if (/^[‹›«»<>\s\d]+$/.test(t)) return true; // Just arrows/numbers
        return false;
      };

      allRows.forEach((row, idx) => {
        if (idx <= headerIdx) return;
        // Skip rows that are just headers re-rendered
        if (row.querySelector("th") && !row.querySelector("td")) return;

        const tdElements = Array.from(row.querySelectorAll("td"));
        const cells = tdElements.map(c => (c.textContent || "").trim());
        if (cells.length === 0) return;

        const rowText = cells.join(" | ");
        if (isPagerRow(rowText)) return;

        // Reject rows with too few cells relative to header
        if (headerCells.length > 0 && cells.length < Math.min(2, headerCells.length)) return;

        let name = nameCol >= 0 && cells[nameCol] ? cells[nameCol] : "";
        let email = emailCol >= 0 && cells[emailCol] ? cells[emailCol] : "";
        let phone = phoneCol >= 0 && cells[phoneCol] ? cells[phoneCol] : "";
        const role = roleCol >= 0 && cells[roleCol] ? cells[roleCol] : "";

        // Phone sanity check — a real phone needs at least 7 digits. If the
        // header-matched cell is actually a name/text (Beta Psi's roster has
        // a column layout where the matched header cell ends up holding the
        // member's name), discard it and fall through to the regex search.
        const looksLikePhone = (s: string) => {
          const digits = (s.match(/\d/g) || []).length;
          // Must have 7+ digits, and must not look like an email or pure name.
          if (digits < 7) return false;
          if (/@/.test(s)) return false;
          // Reject strings dominated by alphabetic words (names like
          // "Smith, John 5551234" still pass; "John Smith" alone won't).
          return /\d{3}.*\d{3}.*\d{4}|\(\d{3}\)|\+\d|\d{7,}/.test(s);
        };
        if (phone && !looksLikePhone(phone)) phone = "";

        // Fallback heuristics
        if (!name) {
          name = cells.find(c => /^[A-Z][a-zA-Z'’.\-]+(\s+[A-Z][a-zA-Z'’.\-]+){1,3}$/.test(c.trim())) || "";
        }
        if (!email) {
          const found = cells.find(c => /[\w._%+\-]+@[\w.\-]+\.[a-z]{2,}/i.test(c));
          const m = found?.match(/[\w._%+\-]+@[\w.\-]+\.[a-z]{2,}/i);
          email = m ? m[0] : "";
        } else {
          const m = email.match(/[\w._%+\-]+@[\w.\-]+\.[a-z]{2,}/i);
          email = m ? m[0] : "";
        }
        if (!phone) {
          // Scan ALL cells for a phone-shaped value (extract just the digits
          // span via regex so surrounding text doesn't poison the field).
          for (const c of cells) {
            const m = c.match(/(\+?\d[\d\s().\-]{7,}\d)/);
            if (m && looksLikePhone(m[1])) { phone = m[1].trim(); break; }
          }
        } else {
          // Even when phoneCol matched a valid-looking cell, strip extraneous
          // text and keep just the phone token.
          const m = phone.match(/(\+?\d[\d\s().\-]{7,}\d)/);
          if (m) phone = m[1].trim();
        }

        name = name.replace(/\s+/g, " ").trim();

        // Final sanity: must look like a real person — has a multi-word name or an email
        const looksLikeName = name && name.length >= 3 && name.length <= 100 && /\s/.test(name) && /[A-Za-z]{2,}/.test(name);
        if (!looksLikeName && !email) return;
        if (!name && email) {
          // Use email local part as fallback name
          name = email.split("@")[0].replace(/[._\-]+/g, " ").replace(/\b\w/g, c => c.toUpperCase());
        }
        if (!name) return;

        // Code of Conduct Verification Completed — kappasig.net renders this
        // as either a Salesforce/Visualforce <input type="checkbox"> or an
        // <img> ("checkbox_checked.gif" / "checkbox_unchecked.gif"), with
        // textContent often empty. Inspect the cell to decide.
        let codeOfConductComplete: boolean | null = null;
        if (codeOfConductCol >= 0 && tdElements[codeOfConductCol]) {
          const td = tdElements[codeOfConductCol];
          const cb = td.querySelector('input[type="checkbox"]');
          if (cb) {
            codeOfConductComplete = (cb as HTMLInputElement).checked;
          } else {
            const html = (td.innerHTML || "").toLowerCase();
            const text = (td.textContent || "").trim().toLowerCase();
            // Check UNCHECKED patterns first — many Visualforce assets are
            // named e.g. "checkbox_unchecked.gif" / "uncheck.gif", and a naive
            // "check.gif" match would substring-match those and flip false→true.
            if (/checkbox[_-]?unchecked|\buncheck(ed)?\.gif|\bfalse\.gif/.test(html) || /^(false|no|n|incomplete)$/.test(text)) {
              codeOfConductComplete = false;
            } else if (/checkbox[_-]?checked|\bchecked\.gif|\btrue\.gif|✓|✔/.test(html) || /^(true|yes|y|complete(d)?)$/.test(text)) {
              codeOfConductComplete = true;
            }
          }
        }

        // # of Ritual Certificates — integer count, may be empty.
        let ritualCertificates: number | null = null;
        if (ritualCol >= 0 && cells[ritualCol]) {
          const m = cells[ritualCol].match(/-?\d+/);
          if (m) {
            const n = parseInt(m[0], 10);
            if (Number.isFinite(n)) ritualCertificates = n;
          }
        }

        results.push({
          name,
          email: email || null,
          phone: phone || null,
          role: role || null,
          codeOfConductComplete,
          ritualCertificates,
          allCells: cells.slice(),
        });
      });
    };

    for (const t of memberTables) {
      try { extractFromTable(t); } catch { /* skip bad table */ }
    }

    return results;
  });
}

/**
 * Compute a stable fingerprint of the table's current page (first few rows of data).
 */
async function getTableFingerprint(frame: import("puppeteer-core").Frame): Promise<string> {
  return frame.evaluate(() => {
    const rows = document.querySelectorAll("tbody tr, table tr");
    const samples: string[] = [];
    for (let i = 0; i < Math.min(5, rows.length); i++) {
      samples.push((rows[i].textContent || "").trim().slice(0, 120));
    }
    return samples.join("||");
  }).catch(() => "");
}

/**
 * Try to click the "Next" pagination button. Returns true if a new page loaded.
 * Tries all matching candidates (a page may have duplicate pagers) and tolerates
 * variant labels.
 */
async function clickNextPage(frame: import("puppeteer-core").Frame): Promise<boolean> {
  const beforeFingerprint = await getTableFingerprint(frame);

  const clicked = await frame.evaluate(() => {
    const isNextLabel = (s: string) => {
      const t = s.trim().toLowerCase();
      return t === "next" || t === "next >" || t === "next »" || t === ">" || t === "»" || t === "next ›" || t === "›";
    };
    const isDisabled = (el: Element): boolean => {
      if ((el as HTMLButtonElement).disabled) return true;
      if (el.getAttribute("aria-disabled") === "true") return true;
      if (el.getAttribute("disabled") !== null) return true;
      const cls = el.className || "";
      if (typeof cls === "string" && /\b(disabled|inactive|btnDisabled)\b/i.test(cls)) return true;
      const style = (el as HTMLElement).style;
      if (style?.pointerEvents === "none") return true;
      // Anchor with no real href
      if (el.tagName === "A") {
        const href = el.getAttribute("href");
        if (!href || href === "#" || href.trim() === "") {
          // Allow # if there's an onclick handler
          const hasHandler = (el as HTMLElement).onclick !== null || el.getAttribute("onclick");
          if (!hasHandler) return true;
        }
      }
      return false;
    };

    const candidates = Array.from(document.querySelectorAll(
      "a, button, input[type='button'], input[type='submit'], span[onclick], div[onclick]"
    ));

    // Collect all "Next" candidates (don't stop at first disabled one)
    const nextCandidates: Element[] = [];
    for (const el of candidates) {
      const text = ((el as HTMLElement).innerText || (el as HTMLInputElement).value || el.textContent || "").trim();
      if (isNextLabel(text)) nextCandidates.push(el);
    }

    // Try enabled candidates first
    for (const el of nextCandidates) {
      if (!isDisabled(el)) {
        (el as HTMLElement).click();
        return true;
      }
    }
    return false;
  }).catch(() => false);

  if (!clicked) return false;

  // Wait for the table contents to change (Visualforce postback)
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 400));
    const after = await getTableFingerprint(frame);
    if (after && after !== beforeFingerprint) return true;
  }
  return false;
}

/**
 * Scrape the chapter roster page at a given URL after logging in.
 * Handles iframe-embedded Visualforce pages and "First Back Next Last" pagination.
 */
export async function scrapeChapterRoster(
  username: string,
  password: string,
  rosterUrl: string
): Promise<ScrapeResult> {
  let browser: Browser | null = null;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage();
    await page.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0 Safari/537.36");
    await page.setViewport({ width: 1400, height: 900 });
    // tsx/esbuild wraps named arrow fns with __name(); shim it in every frame so page.evaluate works
    await page.evaluateOnNewDocument(() => {
      // @ts-ignore
      if (typeof (window as any).__name === "undefined") (window as any).__name = (fn: any) => fn;
    });

    await loginToKappaSig(page, username, password);

    const targetUrl = rosterUrl.startsWith("http") ? rosterUrl : `${BASE_URL}${rosterUrl}`;
    await page.goto(targetUrl, { waitUntil: "networkidle2", timeout: 45000 });

    // Salesforce Experience Cloud often does a second client-side route change
    // right after networkidle2 resolves. Wrap every page/frame interaction in
    // a small retry that swallows the puppeteer "Execution context was
    // destroyed, most likely because of a navigation" error and tries again
    // after a short settle.
    const withNavRetry = async <T>(fn: () => Promise<T>, label: string, attempts = 4): Promise<T> => {
      let lastErr: any;
      for (let i = 0; i < attempts; i++) {
        try {
          return await fn();
        } catch (e: any) {
          lastErr = e;
          const msg = String(e?.message || e);
          if (!/Execution context was destroyed|Target closed|Frame .* detached|Navigation/.test(msg)) {
            throw e;
          }
          console.warn(`[kappaSigScraper] ${label} interrupted by navigation (attempt ${i + 1}/${attempts}): ${msg}`);
          await new Promise(r => setTimeout(r, 1500));
        }
      }
      throw lastErr;
    };

    const pageTitle = await withNavRetry(() => page.title(), "page.title()").catch(() => "");

    // Allow Experience Cloud + Visualforce to fully render
    await new Promise(r => setTimeout(r, 3000));

    // Locate the frame holding the roster table
    let frame = await withNavRetry(() => findRosterFrame(page), "findRosterFrame");

    // Accumulate members across all pages
    const allMembers: ScrapedMember[] = [];
    const byEmail = new Map<string, ScrapedMember>();
    const byName = new Map<string, ScrapedMember>();
    const MAX_PAGES = 25;
    let lastError: string | undefined;

    // kappasig.net's Visualforce roster table renders each member in TWO rows
    // (a rich row with email/phone and a name-only row). Merge them by email,
    // falling back to name when no email is present, so we don't double-count.
    const mergeInto = (existing: ScrapedMember, incoming: ScrapedMember) => {
      if (!existing.email && incoming.email) existing.email = incoming.email;
      if (!existing.phone && incoming.phone) existing.phone = incoming.phone;
      if (!existing.role && incoming.role) existing.role = incoming.role;
      if (existing.codeOfConductComplete == null && incoming.codeOfConductComplete != null) existing.codeOfConductComplete = incoming.codeOfConductComplete;
      if (existing.ritualCertificates == null && incoming.ritualCertificates != null) existing.ritualCertificates = incoming.ritualCertificates;
      // Keep the first authoritative member type; never let a later view (e.g. a
      // failed Pledge-filter postback re-showing Initiates) re-tag a person.
      if (existing.memberType == null && incoming.memberType != null) existing.memberType = incoming.memberType;
      // Prefer the longer / more complete cell set for downstream column matching.
      if ((incoming.allCells?.length || 0) > (existing.allCells?.length || 0)) {
        existing.allCells = incoming.allCells;
      }
    };

    const dedupAdd = (m: ScrapedMember): boolean => {
      const emailKey = m.email?.toLowerCase().trim() || "";
      const nameKey = m.name.toLowerCase().replace(/\s+/g, " ").trim();
      const existingByEmail = emailKey ? byEmail.get(emailKey) : undefined;
      const existingByName = byName.get(nameKey);
      const existing = existingByEmail || existingByName;
      if (existing) {
        mergeInto(existing, m);
        if (emailKey && !byEmail.has(emailKey)) byEmail.set(emailKey, existing);
        if (nameKey && !byName.has(nameKey)) byName.set(nameKey, existing);
        return false;
      }
      if (emailKey) byEmail.set(emailKey, m);
      if (nameKey) byName.set(nameKey, m);
      allMembers.push(m);
      return true;
    };

    // Scrape every page of whatever view is currently shown, tagging each
    // member with `tagType` (the authoritative member type from the dropdown,
    // or undefined when there's no filter). Shared dedup accumulators mean a
    // person already captured under a prior view is merged, never duplicated.
    const scrapeCurrentView = async (tagType?: "active" | "pledge") => {
      for (let pageNum = 1; pageNum <= MAX_PAGES; pageNum++) {
        // Re-resolve frame in case Visualforce postback detached it
        try {
          frame = await refindRosterFrame(page, frame);
        } catch (e: any) {
          lastError = `frame lookup failed on page ${pageNum}: ${e.message}`;
          break;
        }

        let pageMembers: ScrapedMember[] = [];
        try {
          pageMembers = await extractMembersFromFrame(frame);
        } catch (e: any) {
          lastError = `extract failed on page ${pageNum}: ${e.message}`;
          // Try once more after re-resolving frame
          try {
            frame = await findRosterFrame(page);
            pageMembers = await extractMembersFromFrame(frame);
            lastError = undefined;
          } catch {
            break; // Give up but keep results so far
          }
        }

        let newOnThisPage = 0;
        for (const m of pageMembers) {
          if (tagType) m.memberType = tagType;
          if (dedupAdd(m)) newOnThisPage++;
        }

        // If we got nothing new (and we're past page 1), stop
        if (pageNum > 1 && newOnThisPage === 0) break;

        let advanced = false;
        try {
          advanced = await clickNextPage(frame);
        } catch (e: any) {
          lastError = `pagination failed on page ${pageNum}: ${e.message}`;
          break;
        }
        if (!advanced) break;

        await new Promise(r => setTimeout(r, 800));
      }
    };

    // kappasig.net hides pledges behind a "member type" dropdown (Initiate vs
    // Pledge). When present, scrape each option in turn (Initiates first so they
    // seed the dedup map) so both actives AND pledges are imported and correctly
    // typed. When absent, fall back to a single pass + role-text heuristic.
    let memberTypeOptions: MemberTypeOption[] | null = null;
    try {
      memberTypeOptions = await withNavRetry(() => findMemberTypeFilter(page), "findMemberTypeFilter");
    } catch {
      memberTypeOptions = null;
    }

    if (memberTypeOptions) {
      for (let i = 0; i < memberTypeOptions.length; i++) {
        const opt = memberTypeOptions[i];
        // Fingerprint the view BEFORE switching so we can confirm the postback
        // actually changed which members are shown.
        let before = "";
        try {
          frame = await refindRosterFrame(page, frame);
          before = await rosterViewFingerprint(frame);
        } catch { /* will re-resolve below */ }

        let selected = false;
        try {
          // selectMemberTypeAcrossFrames re-resolves the live frame each call,
          // so a postback that recreated the iframe can't strand us; it throws
          // (not returns false) on detach errors, so withNavRetry can retry.
          selected = await withNavRetry(
            () => selectMemberTypeAcrossFrames(page, opt.value),
            "selectMemberType",
          );
        } catch (e: any) {
          lastError = `member-type select failed for "${opt.label}": ${e.message}`;
          continue;
        }
        if (!selected) continue;

        // Let the Visualforce postback rebuild the roster table, then re-find
        // the roster frame (the postback can detach it).
        await new Promise(r => setTimeout(r, 2500));
        try {
          frame = await withNavRetry(() => findRosterFrame(page), "findRosterFrame(after select)");
        } catch (e: any) {
          lastError = `frame re-find failed after selecting "${opt.label}": ${e.message}`;
          continue;
        }

        // The very first option is usually the default view (Initiate), so an
        // unchanged fingerprint there is expected. For later options (Pledge),
        // an unchanged view means the postback didn't take — scraping it would
        // just re-encounter already-tagged actives (dedup keeps them "active",
        // so no corruption), but record it so the failure is visible.
        if (i > 0 && before) {
          const after = await rosterViewFingerprint(frame);
          if (after === before) {
            lastError = `member-type view did not change after selecting "${opt.label}" — its members may be missing`;
          }
        }

        await scrapeCurrentView(opt.type);
      }
    } else {
      await scrapeCurrentView();
    }

    // Only surface an error if we got zero members — otherwise return partial success
    return {
      members: allMembers,
      pageTitle,
      ...(allMembers.length === 0 && lastError ? { error: lastError } : {}),
    };
  } catch (err: any) {
    return { members: [], error: err.message || "Scraping failed" };
  } finally {
    if (browser) await browser.close();
  }
}

export interface DashboardRow {
  /** First column / record name, e.g. "FACE 2025-2026 Pi Epsilon" */
  name: string;
  /** All raw cell values for this row, in column order */
  cells: string[];
  /** Anchor href for the record (the dashboard detail page), if present */
  url: string | null;
}

export interface DashboardScrapeResult {
  rows: DashboardRow[];
  pageTitle?: string;
  /** Detailed FACE data scraped from individual dashboard records (when detailMatcher provided) */
  details?: FaceDashboardDetail[];
  error?: string;
}

export interface FaceFieldPair { label: string; value: string }
export interface FaceTable { caption?: string; headers: string[]; rows: string[][] }
export interface FaceDashboardDetail {
  url: string;
  /** Row name from the listing page, e.g. "FACE 2025-2026 Pi Epsilon" */
  rowName: string;
  /** Document title of the detail page */
  pageTitle?: string;
  /** Salesforce field-label/value pairs from the detail layout */
  fields: FaceFieldPair[];
  /** Any tabular data on the page (component breakdowns, scores, etc.) */
  tables: FaceTable[];
  /** Numeric highlights extracted from fields (best-effort), e.g. total score / grade */
  highlights: FaceFieldPair[];
  error?: string;
}

/**
 * Visit a kappasig.net Chapter Dashboard detail page (e.g. /s/detail/<sfid>)
 * and pull every label/value field, plus tables and best-effort score highlights.
 * Reusable by both the listing-driven scrape and direct-URL scrape paths.
 */
async function extractFaceDetailFromPage(
  page: Page,
  url: string,
  rowName: string
): Promise<FaceDashboardDetail> {
  try {
    // Salesforce Lightning uses CLOSED shadow roots so DOM/textContent walks
    // miss every field value. Instead we intercept every JSON / text response
    // the page makes while loading and pull field data out of the Aura /
    // UI-API payloads (which contain the record fields *and* their labels).
    const capturedBodies: string[] = [];
    const onResponse = async (resp: any) => {
      try {
        const ct = (resp.headers()?.["content-type"] || "").toLowerCase();
        if (!ct.includes("json") && !ct.includes("text") && !ct.includes("javascript")) return;
        const u = resp.url();
        if (!/kappasig\.net|salesforce|aura|sfdc|lightning|recordui|record-ui/i.test(u)) return;
        const txt = await resp.text();
        if (txt && txt.length < 5_000_000) capturedBodies.push(txt);
      } catch { /* ignore */ }
    };
    page.on("response", onResponse);

    await page.goto(url, { waitUntil: "networkidle2", timeout: 45000 });
    await new Promise(r => setTimeout(r, 4000));

    page.off("response", onResponse);

    // Walk every captured payload looking for Salesforce UI-API shapes.
    // We collect two things:
    //   (1) apiName -> { label, dataType } from objectInfos.fields
    //   (2) apiName -> { value, displayValue } from records.<id>.fields
    // Then merge them into label/value pairs.
    const labelByApi: Record<string, string> = {};
    const valueByApi: Record<string, { displayValue: string | null; value: any }> = {};

    const walk = (node: any) => {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) { node.forEach(walk); return; }

      // objectInfos.<ObjectApiName>.fields.<FieldApiName>: { label, apiName, dataType, ... }
      if (typeof node.label === "string" && typeof node.apiName === "string" && !("fields" in node)) {
        if (!labelByApi[node.apiName]) labelByApi[node.apiName] = node.label;
      }

      // record.fields.<FieldApiName>: { value, displayValue }
      if ("value" in node && ("displayValue" in node) && !("fields" in node) && !("apiName" in node)) {
        // We don't know the api name here; it's the key in the parent object.
        // Handled below when we see the parent fields object.
      }

      // Parent "fields" object whose keys are field api names
      if (node.fields && typeof node.fields === "object" && !Array.isArray(node.fields)) {
        for (const [api, v] of Object.entries(node.fields as Record<string, any>)) {
          if (v && typeof v === "object" && ("value" in v || "displayValue" in v)) {
            const dv = typeof v.displayValue === "string" ? v.displayValue : null;
            const val = v.value;
            valueByApi[api] = { displayValue: dv, value: val };
          }
        }
      }

      for (const k of Object.keys(node)) walk(node[k]);
    };

    for (const body of capturedBodies) {
      // Aura responses are usually `while(1);\n{...}` or pure JSON. Strip the prefix.
      const cleaned = body.replace(/^while\s*\(1\);?\s*/i, "").trim();
      if (!cleaned.startsWith("{") && !cleaned.startsWith("[")) continue;
      try { walk(JSON.parse(cleaned)); } catch { /* skip non-JSON */ }
    }

    // Build the field/value list. Skip system fields the user doesn't care about.
    const SKIP_API = /^(Id|OwnerId|CreatedById|CreatedDate|LastModifiedById|LastModifiedDate|SystemModstamp|IsDeleted|RecordTypeId|LastViewedDate|LastReferencedDate|CurrencyIsoCode|FirstName|LastName|Name|MiddleName|Suffix|Account|AccountId|Chapter_Dashboard_ID__c|Chapter_Dashboard_Id__c)$/i;
    // Drop any field whose user-facing label matches this list — these are
    // system / relationship-shadow fields we never want in the UI.
    const SKIP_LABEL = /^(owner|created\s*by|last\s*modified\s*by|first\s*name|last\s*name|chapter\s*dashboard\s*id|account|account\s*r)$/i;
    const networkFields: Array<{ label: string; value: string }> = [];
    for (const [api, lv] of Object.entries(valueByApi)) {
      if (SKIP_API.test(api)) continue;
      const rawLabel = labelByApi[api] || api.replace(/__c$/, "").replace(/_/g, " ");
      const label = rawLabel.replace(/\s+/g, " ").trim();
      if (SKIP_LABEL.test(label)) continue;
      let value: string;
      if (lv.displayValue !== null && lv.displayValue !== undefined) value = String(lv.displayValue);
      else if (lv.value === null || lv.value === undefined) value = "";
      else if (typeof lv.value === "boolean") value = lv.value ? "Yes" : "No";
      else if (typeof lv.value === "object") continue;
      else value = String(lv.value);
      if (!value && value !== "0") continue;
      networkFields.push({ label, value });
    }

    console.log(`[kappasig-face][detail] ${url} bodies=${capturedBodies.length} apiFields=${Object.keys(valueByApi).length} labeledFields=${networkFields.length}`);

    const detail = await page.evaluate(() => {
      const norm = (s: string | null | undefined) => (s || "").replace(/\s+/g, " ").trim();

      // Lightning lookup links (University, Parent Organization) render their
      // name plus hidden assistive text like "Open <name> Preview", and often
      // repeat the name. Prefer an explicit title attribute, otherwise strip the
      // assistive nodes / preview phrase before reading the text.
      const readClean = (node: Element | null): string => {
        if (!node) return "";
        const ownTitle = (node.getAttribute && node.getAttribute("title")) || "";
        if (ownTitle.trim()) return norm(ownTitle);
        const titled = node.querySelector && node.querySelector("[title]");
        const innerTitle = titled ? titled.getAttribute("title") || "" : "";
        if (innerTitle.trim()) return norm(innerTitle);
        const clone = node.cloneNode(true) as HTMLElement;
        clone.querySelectorAll(".slds-assistive-text, .assistiveText, [class*='assistive']").forEach(n => n.remove());
        let txt = norm(clone.textContent || "");
        txt = txt.replace(/\bOpen\b.*?\bPreview\b/gi, " ").replace(/\s+/g, " ").trim();
        return txt;
      };

      // Walk every shadow root so we reach Lightning Web Component content
      const collectAll = (selector: string): Element[] => {
        const found: Element[] = [];
        const walk = (root: Document | ShadowRoot) => {
          root.querySelectorAll(selector).forEach(el => found.push(el));
          root.querySelectorAll("*").forEach(el => {
            const sr = (el as any).shadowRoot as ShadowRoot | null;
            if (sr) walk(sr);
          });
        };
        walk(document);
        return found;
      };

      const fieldPairs: Array<{ label: string; value: string }> = [];
      const seen = new Set<string>();
      const pushPair = (label: string, value: string, keepLines = false) => {
        const l = norm(label).replace(/[:\s]+$/, "");
        // Address fields keep their per-line structure so the UI can stack them.
        const v = keepLines
          ? (value || "")
              .split(/\r?\n/)
              .map(s => s.replace(/[ \t\u00a0]+/g, " ").trim())
              .filter(Boolean)
              .join("\n")
              .trim()
          : norm(value);
        if (!l || !v) return;
        if (l.toLowerCase() === v.toLowerCase()) return;
        // Strip stray trailing repeat of the label that Lightning sometimes appends to bools
        const cleanV = keepLines
          ? v
          : v.replace(new RegExp(`\\s*${l.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\$&")}\\s*$`, "i"), "").trim() || v;
        const key = `${l.toLowerCase()}|${cleanV.toLowerCase()}`;
        if (seen.has(key)) return;
        seen.add(key);
        fieldPairs.push({ label: l, value: cleanV });
      };

      // Pattern 1: Lightning record-layout / output-field items
      collectAll("records-record-layout-item, lightning-output-field, .slds-form-element").forEach(el => {
        const labelEl = el.querySelector(
          ".slds-form-element__label, .test-id__field-label, label, .label, .field-label, lightning-output-field-label"
        );
        const valueEl = el.querySelector(
          ".slds-form-element__control, .test-id__field-value, .fieldValue, .value, output, " +
          "lightning-formatted-text, lightning-formatted-number, lightning-formatted-rich-text, " +
          "lightning-formatted-url, lightning-formatted-email, lightning-formatted-phone, " +
          "lightning-formatted-date-time, lightning-formatted-checkbox, lightning-formatted-name, " +
          // Lookup fields (University, Parent Organization) render the name as a link.
          // Scoped to lookup components only — never a generic <a> (avoids grabbing
          // stray help/hover links on FACE pages which share this extractor).
          "force-lookup, records-hoverable-link"
        );
        if (!labelEl) return;
        const isAddr = /address/i.test(labelEl.textContent || "");
        const isId = (s: string) => /^[A-Za-z0-9]{15,18}$/.test((s || "").trim());
        let value = "";
        if (valueEl) {
          value = isAddr ? (valueEl as HTMLElement).innerText || valueEl.textContent || "" : readClean(valueEl);
        }
        value = (value || "").trim();
        // If the structured value is empty or just a raw Salesforce ID, this is
        // almost always a lookup field (University, Parent Organization) whose
        // human-readable name lives in an anchor. Grab the anchor text, then fall
        // back to the element's text minus the label. The merge step's
        // plausible-name guard keeps stray FACE links from poisoning real values.
        if (!value || isId(value)) {
          const link = el.querySelector("a[href]");
          const linkText = readClean(link);
          if (linkText && !isId(linkText)) {
            value = linkText;
          } else {
            const whole = (el as HTMLElement).innerText || el.textContent || "";
            const stripped = whole.replace(labelEl.textContent || "", "").trim();
            if (stripped) value = stripped;
          }
        }
        if (value) pushPair(labelEl.textContent || "", value, isAddr);
      });

      // Pattern 2: dt/dd pairs
      collectAll("dl").forEach(dl => {
        const dts = Array.from(dl.querySelectorAll("dt"));
        const dds = Array.from(dl.querySelectorAll("dd"));
        for (let i = 0; i < Math.min(dts.length, dds.length); i++) {
          pushPair(dts[i].textContent || "", dds[i].textContent || "");
        }
      });

      // Pattern 3: <th> + <td> in a single row
      collectAll("tr").forEach(tr => {
        const th = tr.querySelector("th");
        const td = tr.querySelector("td");
        if (th && td) pushPair(th.textContent || "", td.textContent || "");
      });

      // Pattern 4 (fallback for the layout in user's screenshots): sequential
      // <span class="slds-form-element__label"> followed by <div class="slds-form-element__control">
      // already covered by Pattern 1, but also try a sibling-pair sweep
      collectAll(".slds-form-element__label").forEach(labelEl => {
        const parent = labelEl.parentElement;
        if (!parent) return;
        const valueEl = parent.querySelector(".slds-form-element__control, .slds-form-element__static");
        if (valueEl) pushPair(labelEl.textContent || "", valueEl.textContent || "");
      });

      // Pattern 5: classic Salesforce detail page (apex:detail / isdtp=p1 views).
      // Fields render as <td class="labelCol"> + <td class="dataCol">, often with
      // two label/value pairs per <tr>. This is what the account "account page"
      // (?isdtp=p1) uses — lookups like University / Parent Organization live here.
      collectAll("td.labelCol, .labelCol").forEach(labelEl => {
        let dataEl: Element | null = labelEl.nextElementSibling;
        while (dataEl && !(dataEl.classList && dataEl.classList.contains("dataCol"))) {
          dataEl = dataEl.nextElementSibling;
        }
        if (!dataEl) return;
        const label = labelEl.textContent || "";
        const isAddr = /address/i.test(label);
        const value = isAddr ? (dataEl as HTMLElement).innerText || dataEl.textContent || "" : dataEl.textContent || "";
        pushPair(label, value, isAddr);
      });

      // Tables
      const tables: Array<{ caption?: string; headers: string[]; rows: string[][] }> = [];
      collectAll("table").forEach(table => {
        const headerCells = Array.from(table.querySelectorAll("thead th")).map(th => norm(th.textContent));
        const bodyRows: string[][] = [];
        const trs = Array.from(table.querySelectorAll("tbody tr"));
        const sourceTrs = trs.length > 0 ? trs : Array.from(table.querySelectorAll("tr"));
        sourceTrs.forEach(tr => {
          const tds = Array.from(tr.querySelectorAll("td"));
          if (tds.length === 0) return;
          const cells = tds.map(td => norm(td.textContent));
          if (cells.every(c => !c)) return;
          bodyRows.push(cells);
        });
        if (bodyRows.length === 0) return;
        if (headerCells.length === 0 && bodyRows.every(r => r.length <= 2)) return;
        const caption = norm(table.querySelector("caption")?.textContent || "");
        tables.push({ caption: caption || undefined, headers: headerCells, rows: bodyRows });
      });

      return { title: document.title, fieldPairs, tables };
    });

    // Merge: network-extracted fields take precedence (they have proper labels
    // from Salesforce metadata). DOM-extracted fields are appended only for
    // labels we don't already have.
    const mergedFields: Array<{ label: string; value: string }> = [...networkFields];
    const looksLikeSfId = (v: string) => /^[A-Za-z0-9]{15,18}$/.test((v || "").trim());
    // A DOM value may only override a network Salesforce ID when it actually
    // looks like a human-readable name — not a URL, not a bare number, not junk.
    const isPlausibleName = (v: string) => {
      const t = (v || "").trim();
      if (t.length < 2 || t.length > 120) return false;
      if (/^https?:\/\//i.test(t)) return false;
      if (/^[0-9.,$%\-\s]+$/.test(t)) return false;
      return /[a-zA-Z]/.test(t);
    };
    const labelIndex = new Map<string, number>();
    mergedFields.forEach((f, i) => labelIndex.set(f.label.toLowerCase().replace(/\s+/g, " ").trim(), i));
    for (const p of detail.fieldPairs) {
      const k = p.label.toLowerCase().replace(/\s+/g, " ").trim();
      if (labelIndex.has(k)) {
        // Network fields win, EXCEPT when the network value is a raw Salesforce
        // record ID (lookup fields like University / Parent District) while the
        // on-screen DOM value is the human-readable name. Prefer the name.
        const idx = labelIndex.get(k)!;
        if (p.value && looksLikeSfId(mergedFields[idx].value) && !looksLikeSfId(p.value) && isPlausibleName(p.value)) {
          mergedFields[idx] = { label: mergedFields[idx].label, value: p.value };
        }
        continue;
      }
      labelIndex.set(k, mergedFields.length);
      mergedFields.push(p);
    }

    if (mergedFields.length > 0) {
      console.log(`[kappasig-face][detail] ${url} merged=${mergedFields.length} sample: ${mergedFields.slice(0, 6).map(f => `${f.label}=${f.value}`).join(" | ")}`);
    }

    // Title every record by the Academic Year field when it's available.
    const yearField = mergedFields.find(p => /^academic\s*year$/i.test(p.label));
    const derivedName = yearField
      ? `FACE Data for Academic Year ${yearField.value}`
      : rowName;

    const interesting = /score|grade|total|rank|percent|gpa|points?|standing|goal/i;
    const highlights = mergedFields.filter(p => interesting.test(p.label) || /^-?[0-9.,%]+$/.test(p.value));

    return {
      url,
      rowName: derivedName,
      pageTitle: detail.title,
      fields: mergedFields,
      tables: detail.tables,
      highlights: highlights.slice(0, 10),
    };
  } catch (e: any) {
    return {
      url,
      rowName,
      fields: [],
      tables: [],
      highlights: [],
      error: e?.message || "Failed to load detail page",
    };
  }
}

/**
 * Log in to kappasig.net and scrape each detail URL directly. Use when the
 * caller already knows the exact /s/detail/<id> URLs and wants to bypass the
 * Lightning related-list page (which doesn't always expose rows to scraping).
 */
export async function scrapeFaceDetailUrls(
  username: string,
  password: string,
  urls: string[]
): Promise<{ details: FaceDashboardDetail[]; error?: string }> {
  let browser: Browser | null = null;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage();
    await page.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0 Safari/537.36");
    await page.evaluateOnNewDocument(() => {
      // @ts-ignore
      if (typeof (window as any).__name === "undefined") (window as any).__name = (fn: any) => fn;
    });

    await loginToKappaSig(page, username, password);

    const details: FaceDashboardDetail[] = [];
    for (const url of urls.slice(0, 12)) {
      const full = url.startsWith("http") ? url : `${BASE_URL}${url}`;
      details.push(await extractFaceDetailFromPage(page, full, full));
    }
    return { details };
  } catch (err: any) {
    return { details: [], error: err?.message || "Detail scrape failed" };
  } finally {
    if (browser) await browser.close();
  }
}

/**
 * Scrape the kappasig.net "Chapter Dashboards" related list page for a chapter
 * (e.g. https://www.kappasig.net/s/account/related/<acctId>/Chapter_Dashboards__r).
 * Returns every dashboard record visible on the page. The caller filters for
 * FACE / current year / last year.
 */
export async function scrapeChapterDashboards(
  username: string,
  password: string,
  dashboardUrl: string,
  detailMatcher?: { keyword?: RegExp; yearLabels?: string[]; topN?: number }
): Promise<DashboardScrapeResult> {
  let browser: Browser | null = null;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage();
    await page.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0 Safari/537.36");
    await page.evaluateOnNewDocument(() => {
      // @ts-ignore
      if (typeof (window as any).__name === "undefined") (window as any).__name = (fn: any) => fn;
    });

    await loginToKappaSig(page, username, password);

    const fullUrl = dashboardUrl.startsWith("http") ? dashboardUrl : `${BASE_URL}${dashboardUrl}`;

    // Capture every JSON-ish response from kappasig.net. Salesforce Lightning
    // related lists are populated by Aura action calls (POST /s/sfsites/aura,
    // POST /aura, /services/data/...), and the response payload contains the
    // record IDs that the visual grid renders. Instead of fighting closed
    // shadow roots in the DOM, we scrape the network payload for IDs.
    const capturedBodies: string[] = [];
    const onResponse = async (res: any) => {
      try {
        const url = res.url();
        if (!/kappasig\.net/.test(url)) return;
        const ct = (res.headers()["content-type"] || "").toLowerCase();
        if (!/json|javascript|text/.test(ct)) return;
        const body = await res.text();
        if (body && body.length < 5_000_000) capturedBodies.push(body);
      } catch {
        // ignore — some responses (redirects, no-body) throw on .text()
      }
    };
    page.on("response", onResponse);

    await page.goto(fullUrl, { waitUntil: "networkidle2", timeout: 45000 });
    await new Promise(r => setTimeout(r, 4000));

    const pageTitle = await page.title();

    // ── Extract Chapter Dashboard record IDs from captured network payloads.
    //    Salesforce IDs for this custom object are 15- or 18-char strings that
    //    start with the object's key prefix "a1t". The same prefix is reused
    //    across the entire Salesforce org, so it's safe to hard-anchor here.
    const idRegex = /\b(a1t[A-Za-z0-9]{12,15})\b/g;
    const seen = new Set<string>();
    const orderedIds: string[] = [];
    for (const body of capturedBodies) {
      const matches = body.match(idRegex);
      if (!matches) continue;
      for (const m of matches) {
        const key = m.slice(0, 15); // collapse 15/18-char duplicates
        if (seen.has(key)) continue;
        seen.add(key);
        orderedIds.push(m);
      }
    }

    // Build pseudo-rows so existing downstream code (sorting, top-N picking,
    // year labelling) keeps working unchanged. Cells stay empty — academic
    // year and other fields will be read from each detail page directly.
    const networkRows = orderedIds.map(id => ({
      name: id.slice(0, 15),
      cells: [] as string[],
      url: `${BASE_URL}/s/detail/${id}`,
    }));

    console.log(`[kappasig-face][listing] capturedBodies=${capturedBodies.length} extractedIds=${orderedIds.length}`);

    page.off("response", onResponse);

    // Keep the DOM walk as a last-ditch backup, but the network path is the
    // primary source of truth now that the user has asked us to stop relying
    // on Salesforce's closed shadow roots. A failure here must NOT tank the
    // scrape — we've already got the IDs from the network capture.
    let domRows: Array<{ name: string; cells: string[]; url: string | null }> = [];
    try {
      domRows = await page.evaluate(() => {
      const collectAll = (selector: string): Element[] => {
        const out: Element[] = [];
        const walk = (root: Document | ShadowRoot) => {
          root.querySelectorAll(selector).forEach(el => out.push(el));
          root.querySelectorAll("*").forEach(el => {
            const sr = (el as any).shadowRoot as ShadowRoot | null;
            if (sr) walk(sr);
          });
        };
        walk(document);
        return out;
      };
      const queryWithin = (root: Element, selector: string): Element[] => {
        const out: Element[] = [];
        const walk = (r: Element | ShadowRoot) => {
          r.querySelectorAll(selector).forEach(el => out.push(el));
          r.querySelectorAll("*").forEach(el => {
            const sr = (el as any).shadowRoot as ShadowRoot | null;
            if (sr) walk(sr);
          });
        };
        walk(root);
        return out;
      };
      const firstLinkWithin = (root: Element): HTMLAnchorElement | null => {
        const links = queryWithin(root, "a[href]") as HTMLAnchorElement[];
        return links.find(a => /\/s\/(detail|sfdcpage)/.test(a.getAttribute("href") || "")) || links[0] || null;
      };

      const seen = new Set<string>();
      const collected: Array<{ name: string; cells: string[]; url: string | null }> = [];

      const pushRow = (cells: string[], url: string | null) => {
        const cleaned = cells.map(c => (c || "").replace(/\s+/g, " ").trim());
        const name = cleaned[0] || "";
        if (!name || name.length < 2) return;
        const lower = name.toLowerCase();
        if (/^(action|name|object|owner|type|created|modified|last\s+modified|chapter\s+das)/.test(lower)) return;
        if (cleaned.every(c => !c)) return;
        const key = cleaned.join("|").slice(0, 300);
        if (seen.has(key)) return;
        seen.add(key);
        collected.push({ name, cells: cleaned, url });
      };

      // 1) Native tables (across shadow roots)
      collectAll("table").forEach(table => {
        const trs = queryWithin(table, "tr");
        trs.forEach(tr => {
          const tds = queryWithin(tr, "td");
          if (tds.length === 0) return;
          const cells = tds.map(td => td.textContent || "");
          const link = firstLinkWithin(tr);
          pushRow(cells, link?.href || null);
        });
      });

      // 2) Lightning role=row / gridcell grids (across shadow roots)
      collectAll('[role="row"]').forEach(row => {
        const cellEls = queryWithin(row as Element, '[role="gridcell"], [role="cell"]');
        if (cellEls.length === 0) return;
        const cells = cellEls.map(c => c.textContent || "");
        const link = firstLinkWithin(row as Element);
        pushRow(cells, link?.href || null);
      });

      return collected;
      });
    } catch (e: any) {
      console.log(`[kappasig-face][listing] DOM walk failed (non-fatal): ${e?.message || e}`);
      domRows = [];
    }

    // Merge: network-discovered IDs come first (primary source); any extra
    // rows found in the DOM are appended and de-duped by URL.
    const seenUrls = new Set<string>();
    const rows: { name: string; cells: string[]; url: string | null }[] = [];
    for (const r of [...networkRows, ...domRows]) {
      const key = r.url || r.name;
      if (seenUrls.has(key)) continue;
      seenUrls.add(key);
      rows.push(r);
    }

    let details: FaceDashboardDetail[] | undefined;
    if (detailMatcher) {
      const { keyword, yearLabels, topN } = detailMatcher;

      // Pull the academic year out of any row cell (typically the 2nd column)
      const yearOf = (r: { cells: string[] }): string | null => {
        for (const c of r.cells) {
          const m = c.trim().match(/^(\d{4})\s*[-/]\s*(\d{4})$/);
          if (m) return `${m[1]}-${m[2]}`;
        }
        return null;
      };

      let matches = rows
        .filter(r => !!r.url)
        .map(r => ({ ...r, _year: yearOf(r) }));

      if (keyword) {
        matches = matches.filter(r => keyword.test(`${r.name} ${r.cells.join(" ")}`));
      }

      // If specific year labels were requested, filter to those.
      if (yearLabels && yearLabels.length > 0) {
        const want = new Set(yearLabels);
        matches = matches.filter(r => r._year && want.has(r._year));
      }

      // Sort by academic-year (start year) descending so the most recent
      // dashboards come first; rows missing a year fall to the bottom.
      matches.sort((a, b) => {
        const ay = a._year ? parseInt(a._year.slice(0, 4), 10) : -1;
        const by = b._year ? parseInt(b._year.slice(0, 4), 10) : -1;
        return by - ay;
      });

      // Re-label using the year cell so the UI shows "Academic Year YYYY-YYYY"
      // instead of the Salesforce item number (e.g. "9620").
      const labeled = matches.map(r => r._year ? { ...r, name: `Academic Year ${r._year}` } : r);

      const take = Math.max(1, Math.min(12, topN ?? labeled.length));
      details = [];
      for (const row of labeled.slice(0, take)) {
        if (!row.url) continue;
        const d = await extractFaceDetailFromPage(page, row.url, row.name);
        console.log(`[kappasig-face][detail] ${row.url} fields=${d.fields.length} tables=${d.tables.length} ${d.error ? `error=${d.error}` : ""}`);
        if (d.fields.length > 0) {
          console.log(`[kappasig-face][detail] sample labels: ${d.fields.slice(0, 8).map(f => f.label).join(" | ")}`);
        }
        details.push(d);
      }
    }

    return { rows, pageTitle, details };
  } catch (err: any) {
    return { rows: [], error: err.message || "Dashboard scrape failed" };
  } finally {
    if (browser) await browser.close();
  }
}

/**
 * Log into kappasig.net and return the list of pages/links available
 * to help users find their chapter's roster URL.
 */
export async function discoverKappaSigPages(
  username: string,
  password: string
): Promise<{ links: Array<{ text: string; url: string }>; currentUrl: string; error?: string }> {
  let browser: Browser | null = null;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage();
    await page.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0 Safari/537.36");
    await page.evaluateOnNewDocument(() => {
      // @ts-ignore
      if (typeof (window as any).__name === "undefined") (window as any).__name = (fn: any) => fn;
    });

    await loginToKappaSig(page, username, password);
    await new Promise(r => setTimeout(r, 1500));

    const currentUrl = page.url();

    // Collect navigation links that look like chapter/member pages
    const links = await page.evaluate(() => {
      const anchors = Array.from(document.querySelectorAll("a[href]"));
      return anchors
        .map(a => ({
          text: (a.textContent?.trim() || "").slice(0, 80),
          url: (a as HTMLAnchorElement).href,
        }))
        .filter(l =>
          l.text.length > 1 &&
          l.url.includes("kappasig.net") &&
          !l.url.includes("login") &&
          !l.url.includes("logout") &&
          !l.url.includes("javascript")
        )
        .slice(0, 60);
    });

    return { links, currentUrl };
  } catch (err: any) {
    return { links: [], currentUrl: "", error: err.message };
  } finally {
    if (browser) await browser.close();
  }
}

/**
 * Scrape a page and return its raw structure/links for debugging.
 */
export async function scrapePagePreview(
  username: string,
  password: string,
  targetUrl: string
): Promise<{ html: string; links: Array<{ text: string; url: string }>; tables: string[][]; error?: string }> {
  let browser: Browser | null = null;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage();
    await page.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0 Safari/537.36");
    await page.evaluateOnNewDocument(() => {
      // @ts-ignore
      if (typeof (window as any).__name === "undefined") (window as any).__name = (fn: any) => fn;
    });

    await loginToKappaSig(page, username, password);

    const fullUrl = targetUrl.startsWith("http") ? targetUrl : `${BASE_URL}${targetUrl}`;
    await page.goto(fullUrl, { waitUntil: "networkidle2", timeout: 30000 });
    await new Promise(r => setTimeout(r, 2000));

    const result = await page.evaluate(() => {
      // Get all links
      const links = Array.from(document.querySelectorAll("a[href]"))
        .map(a => ({ text: (a.textContent?.trim() || "").slice(0, 80), url: (a as HTMLAnchorElement).href }))
        .filter(l => l.text.length > 0 && !l.url.includes("javascript"))
        .slice(0, 50);

      // Get table data
      const tables: string[][] = [];
      document.querySelectorAll("table").forEach(table => {
        const rows = Array.from(table.querySelectorAll("tr")).map(row =>
          Array.from(row.querySelectorAll("td, th")).map(c => c.textContent?.trim() || "")
        );
        if (rows.length > 0) tables.push(...rows);
      });

      return { links, tables: tables.slice(0, 100) };
    });

    const html = (await page.content()).slice(0, 5000);
    return { ...result, html };
  } catch (err: any) {
    return { html: "", links: [], tables: [], error: err.message };
  } finally {
    if (browser) await browser.close();
  }
}

// ============================================================================
// KAPPA SIG RESOURCES & TRAINING VIDEOS SCRAPERS
// ============================================================================

export interface KappaSigResourceLink {
  title: string;
  url: string;
  section?: string;
}

export interface KappaSigTrainingVideo {
  title: string;
  embedUrl: string; // e.g. https://player.vimeo.com/video/...
}

const KS_BASE = "https://www.kappasig.net";

/**
 * Scrape the public-to-members /s/resourcelist page and return every external
 * link with its visible title. Internal navigation anchors (#, ?nocache=) are
 * excluded. Section headings (the h2/h3 text immediately above a group of
 * links) are attached when detectable.
 */
export async function scrapeKappaSigResources(
  username: string,
  password: string,
  path: string = "/s/resourcelist"
): Promise<{ links: KappaSigResourceLink[]; error?: string }> {
  let browser: Browser | undefined;
  // The slug (e.g. "resourcelist" or "volunteer-training-resources") is used to
  // exclude self-links back to the listing page itself.
  const selfSlug = (path.split("/").filter(Boolean).pop() || "").toLowerCase();
  try {
    browser = await launchBrowser();
    const page = await browser.newPage();
    await page.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0 Safari/537.36");
    // tsx/esbuild wraps named arrow fns with __name(); shim it in every frame so page.evaluate works
    await page.evaluateOnNewDocument(() => {
      // @ts-ignore
      if (typeof (window as any).__name === "undefined") (window as any).__name = (fn: any) => fn;
    });
    await loginToKappaSig(page, username, password);
    await page.goto(`${KS_BASE}${path}`, { waitUntil: "networkidle2", timeout: 45000 });
    await new Promise(r => setTimeout(r, 5000));

    const links: KappaSigResourceLink[] = await page.evaluate((selfSlug: string) => {
      const out: { title: string; url: string; section?: string }[] = [];
      const selfRe = new RegExp(`/s/${selfSlug}(\\?|#|$)`);
      const isInternal = (href: string) =>
        !href ||
        href.startsWith("javascript:") ||
        href.endsWith("#") ||
        (!!selfSlug && selfRe.test(href)) ||
        /nocache=/.test(href);

      // Walk the DOM. Track the most-recent heading/strong text as a section.
      let currentSection: string | undefined;
      const walk = (node: Element) => {
        const tag = node.tagName.toLowerCase();
        if (/^h[1-6]$/.test(tag)) {
          const t = (node.textContent || "").trim();
          if (t && t.length < 80) currentSection = t;
        }
        if (tag === "a") {
          const a = node as HTMLAnchorElement;
          const href = a.href;
          const title = (a.textContent || "").trim().replace(/\s+/g, " ");
          if (title && href && !isInternal(href)) {
            out.push({ title, url: href, section: currentSection });
          }
        }
        for (const c of Array.from(node.children)) walk(c);
      };
      walk(document.body);

      // Dedupe by url+title
      const seen = new Set<string>();
      return out.filter(l => {
        const k = l.title + "|" + l.url;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    }, selfSlug);

    await browser.close();
    return { links };
  } catch (err: any) {
    if (browser) try { await browser.close(); } catch {}
    return { links: [], error: err?.message || String(err) };
  }
}

/**
 * Scrape /s/training-videos?Category=<category>. The titles render in an
 * apex iframe (VolunteerTrainingDetails) as JSF/RichFaces AJAX links that
 * post back to swap the video. We click each link and capture the resulting
 * Vimeo (or other) embed iframe src.
 */
export async function scrapeKappaSigTrainingVideos(
  username: string,
  password: string,
  category: string
): Promise<{ videos: KappaSigTrainingVideo[]; error?: string }> {
  let browser: Browser | undefined;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage();
    await page.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0 Safari/537.36");
    // tsx/esbuild wraps named arrow fns with __name(); shim it in every frame so page.evaluate works
    await page.evaluateOnNewDocument(() => {
      // @ts-ignore
      if (typeof (window as any).__name === "undefined") (window as any).__name = (fn: any) => fn;
    });
    await loginToKappaSig(page, username, password);
    const safeCat = encodeURIComponent(category);
    // domcontentloaded (not networkidle2) — SF Experience Cloud never goes
    // network-idle in production. The apex-iframe polling loop below handles
    // the wait for the JSF/RichFaces content to finish rendering.
    await page.goto(`${KS_BASE}/s/training-videos?Category=${safeCat}`, { waitUntil: "domcontentloaded", timeout: 45000 });
    await new Promise(r => setTimeout(r, 6000));

    // Locate the apex iframe that contains the list of video titles.
    const findApex = () => page.frames().find(f => f.url().includes("/apex/VolunteerTrainingDetails"));
    let apex = findApex();
    const deadline = Date.now() + 10000;
    while (!apex && Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 500));
      apex = findApex();
    }
    if (!apex) throw new Error("Training videos iframe not found");

    // In production the apex iframe element exists before its RichFaces list
    // finishes rendering, so the title anchors aren't present on first read.
    // Poll the frame until the "show" links appear. Capture each link's exact
    // element id rather than hardcoding the JSF-generated component id
    // (e.g. j_id10), which is fragile — derive it from the DOM so the click
    // step targets the real anchors.
    type ShowLink = { id: string; title: string };
    let showLinks: ShowLink[] = [];
    const titleDeadline = Date.now() + 30000;
    while (Date.now() < titleDeadline) {
      const cur = findApex();
      if (cur) {
        showLinks = await cur.evaluate(() =>
          Array.from(document.querySelectorAll("a[id*='MainForm'][id$=':show']"))
            .map(a => ({ id: (a as HTMLElement).id || "", title: (a.textContent || "").trim() }))
            .filter(x => x.id.length > 0 && x.title.length > 0)
        ).catch(() => [] as ShowLink[]);
        if (showLinks.length > 0) break;
      }
      await new Promise(r => setTimeout(r, 1000));
    }

    const videos: KappaSigTrainingVideo[] = [];
    let lastEmbedUrl: string | null = null;
    for (let i = 0; i < showLinks.length; i++) {
      try {
        const { id: linkId, title } = showLinks[i];
        // Re-acquire the apex frame on every iteration: RichFaces postbacks may
        // detach/replace the frame, in which case the prior reference is stale.
        let curApex = findApex();
        const reDeadline = Date.now() + 5000;
        while (!curApex && Date.now() < reDeadline) {
          await new Promise(r => setTimeout(r, 250));
          curApex = findApex();
        }
        if (!curApex) continue;

        // Click the anchor by its exact element id.
        const clicked = await curApex.evaluate((id) => {
          const link = document.getElementById(id) as HTMLAnchorElement | null;
          if (!link) return false;
          link.click();
          return true;
        }, linkId).catch(() => false);
        if (!clicked) continue;

        // Wait for embed iframe to change from previous value. Poll up to 10s.
        const startedAt = Date.now();
        let embedUrl: string | null = null;
        while (Date.now() - startedAt < 10000) {
          await new Promise(r => setTimeout(r, 400));
          const frame = findApex();
          if (!frame) continue;
          const candidate = await frame.evaluate(() => {
            const ifr = Array.from(document.querySelectorAll("iframe")).find(i => {
              const src = (i as HTMLIFrameElement).src || "";
              return /vimeo|youtube|youtu\.be/i.test(src);
            }) as HTMLIFrameElement | undefined;
            return ifr ? ifr.src : null;
          }).catch(() => null);
          if (candidate && candidate !== lastEmbedUrl) {
            embedUrl = candidate;
            break;
          }
        }
        if (embedUrl) {
          videos.push({ title, embedUrl });
          lastEmbedUrl = embedUrl;
        }
      } catch (e) {
        // skip this one, continue
      }
    }

    await browser.close();
    return { videos };
  } catch (err: any) {
    if (browser) try { await browser.close(); } catch {}
    return { videos: [], error: err?.message || String(err) };
  }
}

export interface KappaSigInvoice {
  orderNumber: string;
  total: string;
  orderDate: string;
  status: string;
  balance: string;
  rosterUrl?: string;
}

/**
 * Scrape /s/invoices — the user's chapter's invoice list. Rendered by
 * Salesforce Lightning, possibly inside Lightning Web Components with shadow
 * DOM. We walk every shadow root looking for table rows that contain an
 * `ORDER-####` pattern, then pull the cell text and any non-javascript
 * anchor as the roster link.
 */
export async function scrapeKappaSigInvoices(
  username: string,
  password: string,
  savedUrl: string
): Promise<{ invoices: KappaSigInvoice[]; error?: string }> {
  let browser: Browser | undefined;
  try {
    if (!savedUrl) {
      return { invoices: [], error: "No invoice URL saved for this chapter" };
    }
    browser = await launchBrowser();
    const page = await browser.newPage();
    await page.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0 Safari/537.36");
    await page.evaluateOnNewDocument(() => {
      // @ts-ignore
      if (typeof (window as any).__name === "undefined") (window as any).__name = (fn: any) => fn;
    });
    await loginToKappaSig(page, username, password);
    await page.goto(savedUrl, { waitUntil: "networkidle2", timeout: 45000 });
    await new Promise(r => setTimeout(r, 8000));

    // The invoice table lives inside the inner `commerce?to=/invoices/...` iframe
    // (not the top-level commerceContainer frame). Find it by URL pattern.
    const invoiceFrame =
      page.frames().find(f => /\/commerce\?.*invoices/i.test(f.url())) ||
      page.frames().find(f => /\/invoices/i.test(f.url()) && f !== page.mainFrame()) ||
      page.mainFrame();

    const invoices: KappaSigInvoice[] = await invoiceFrame.evaluate(() => {
      const collectAll = (selector: string): Element[] => {
        const found: Element[] = [];
        const walk = (root: Document | ShadowRoot) => {
          root.querySelectorAll(selector).forEach(el => found.push(el));
          root.querySelectorAll("*").forEach(el => {
            const sr = (el as any).shadowRoot as ShadowRoot | null;
            if (sr) walk(sr);
          });
        };
        walk(document);
        return found;
      };
      const norm = (s: string) => (s || "").replace(/\s+/g, " ").trim();

      const rows = collectAll("tr");
      const out: any[] = [];
      const seen = new Set<string>();

      for (const row of rows) {
        const cells = Array.from(row.querySelectorAll("th,td")).map(c => norm((c as HTMLElement).innerText || c.textContent || ""));
        if (cells.length === 0) continue;
        // Locate the ORDER-#### cell and its index — the row template may have
        // a leading checkbox/icon column.
        const orderIdx = cells.findIndex(c => /^ORDER-\d+/.test(c));
        if (orderIdx === -1) continue;

        const orderNumber = (cells[orderIdx].match(/ORDER-\d+/) || [""])[0];
        const total = cells[orderIdx + 1] || "";
        const orderDate = cells[orderIdx + 2] || "";
        const status = cells[orderIdx + 3] || "";
        const balance = cells[orderIdx + 4] || "";

        // The Angular `ng-repeat` template injects an <a> for EVERY attachment
        // into EVERY row, hiding all but the matching one via the `ng-hide`
        // class on the wrapping <div>. Only consider visible anchors whose
        // ancestors are not ng-hide and that the browser actually rendered.
        let rosterUrl: string | undefined;
        const anchors = Array.from(row.querySelectorAll("a")) as HTMLAnchorElement[];
        for (const a of anchors) {
          const href = a.href || "";
          if (!href || href.startsWith("javascript:") || /\/s\/invoices(\?|#|$)/.test(href)) continue;
          if (/ORDER-\d+/.test(norm(a.textContent || ""))) continue;
          // Walk up looking for ng-hide on any wrapping element
          let hidden = false;
          let cur: Element | null = a;
          while (cur && cur !== row) {
            if ((cur as HTMLElement).classList?.contains("ng-hide")) { hidden = true; break; }
            cur = cur.parentElement;
          }
          if (hidden) continue;
          // Also require the element to be visible in layout
          if ((a as HTMLElement).offsetParent === null) continue;
          rosterUrl = href;
          break;
        }

        const key = orderNumber + "|" + orderDate;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ orderNumber, total, orderDate, status, balance, rosterUrl });
      }
      return out;
    });

    await browser.close();
    return { invoices };
  } catch (err: any) {
    if (browser) try { await browser.close(); } catch {}
    return { invoices: [], error: err?.message || String(err) };
  }
}
