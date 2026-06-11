import { db } from "./db";
import { districtOfficers, districtSettings, chapters, officers, officerPositions, districts, aiSources } from "@shared/schema";
import { sql, eq, isNull, inArray } from "drizzle-orm";

const DGM_SEED_DATA = {
  name: "Michael K. Griffiths",
  position: "DGM",
  phone: "(337) 936-3774",
  email: "michaelkgriffiths@gmail.com",
  districtRole: "Technology Commissioner",
};

const DISTRICT_SEED_DATA = {
  name: "Bayou District",
  googleCalendarEmbedUrl: "https://calendar.google.com/calendar/embed?src=def5137aa669a72452aef3b450d2166defd6709ae29b72e2a4d480ef03837a82%40group.calendar.google.com&ctz=America%2FChicago",
};

// Set to true to clear all chapters and officers on next deploy, then set back to false
const CLEAR_CHAPTERS_ON_DEPLOY = false;

// Adds the nullable integer `pnm_probability` column to chapter_members so the
// PNM tab's 1-5 likelihood selector has somewhere to store its value. Idempotent.
async function migratePnmProbability() {
  console.log("[Migration] Checking chapter_members.pnm_probability...");
  await db.execute(sql`ALTER TABLE chapter_members ADD COLUMN IF NOT EXISTS pnm_probability integer`);
  console.log("[Migration] chapter_members.pnm_probability migration complete");
}

// "Installation Dates" and "Submit Final Petition" were originally seeded under
// the "Administrative Tasks" category. They now belong to "Collective Colony
// Tasks" (the template was updated). Colony roadmaps seed once and persist, so
// existing rows need to be relocated. Idempotent: only touches rows not already
// in "collective". Preserves completion state (only the category changes).
async function migrateColonyRoadmapCategories() {
  console.log("[Migration] Checking colony roadmap item categories...");
  const result = await db.execute(sql`
    UPDATE colony_roadmap_items
    SET category = 'collective'
    WHERE title IN ('Installation Dates', 'Submit Final Petition')
      AND category <> 'collective'
  `);
  const moved = (result as any).rowCount ?? 0;
  console.log(`[Migration] Colony roadmap categories migration complete (${moved} item(s) moved)`);
}

// Seed the AI Knowledge Base sources on first boot. Each row is inserted only
// if no source with the same URL already exists, so this is safe to re-run.
// The `config` column is added defensively in case the publish flow has not
// applied the schema diff yet.
const DEFAULT_AI_SOURCES: Array<{
  url: string;
  title: string;
  kind: string;
  enabled: boolean;
  config: any | null;
}> = [
  { url: "https://www.kappasig.net/s/resourcelist", title: "Resource List", kind: "resource-list", enabled: true, config: null },
  { url: "https://www.kappasig.net/s/bia-resources", title: "BIA Resources", kind: "resource-list", enabled: true, config: null },
  { url: "https://www.kappasig.net/s/bia-for-pledgesbeta", title: "BIA for Pledges", kind: "resource-list", enabled: true, config: null },
  { url: "https://www.kappasig.net/s/bia-manual-page", title: "BIA Manual", kind: "resource-list", enabled: true, config: null },
  { url: "https://www.dropbox.com/scl/fo/dlwf3wtitq1mrta7cw0wt/ADyQ3vajlrK9hBxwwe-6_6c?rlkey=02lx16ve298dmc79rmvkvr2el&e=1&dl=0", title: "BIA Pledge Slide Decks", kind: "dropbox-folder", enabled: true, config: { requiresAuth: false } },
  { url: "https://www.kappasig.net/s/training-videos?Category=Volunteer_Video", title: "Volunteer Training Videos", kind: "video-list", enabled: true, config: null },
  { url: "https://www.kappasig.net/s/reporting-deadlines-and-due-dates", title: "Reporting Deadlines and Due Dates", kind: "resource-list", enabled: true, config: null },
  { url: "https://www.kappasig.net/s/district-conclave-resources-", title: "District Conclave Resources", kind: "resource-list", enabled: true, config: null },
  { url: "https://www.kappasig.net/s/volunteer-training-resources", title: "Volunteer Training Resources", kind: "resource-list", enabled: true, config: null },
  { url: "https://www.kappasig.net/s/communications-toolkit", title: "Communications Toolkit", kind: "resource-list", enabled: true, config: null },
  { url: "https://www.kappasig.net/s/colony-resources", title: "Colony Resources", kind: "resource-list", enabled: true, config: null },
  { url: "https://di0000000j7fgeai.my.salesforce.com/sfc/p/i0000000j7Fg/a/Pj000005yVUH/Hg.yynpiia60vKCNDD4kWKYOF3elamLt1SN6rsW.TwM", title: "A Greater Cause Toolkit", kind: "file", enabled: true, config: null },
  { url: "https://www.kappasigma.org/", title: "Kappa Sigma Public Website", kind: "site-crawl", enabled: true, config: { maxPages: 1500, excludePaths: ["/caduceus/", "/blog/", "/news/", "/category/", "/tag/", "/author/", "/dipi_popup_maker/"], excludeSitemaps: ["https://www.kappasigma.org/post-sitemap.xml"], seedSitemaps: ["https://www.kappasigma.org/page-sitemap.xml"], requiresAuth: false } },
  { url: "https://www.kappasigma.org/blog/", title: "Kappa Sigma Blog", kind: "site-crawl", enabled: true, config: { maxPages: 2000, includeSitemaps: ["https://www.kappasigma.org/post-sitemap.xml"], requiresAuth: false } },
];

async function seedAiSources() {
  console.log("[Migration] Checking AI knowledge base sources...");
  // Defensive: ensure the config column exists before inserting.
  await db.execute(sql`ALTER TABLE ai_sources ADD COLUMN IF NOT EXISTS config JSONB`);

  const existing = await db.select({ url: aiSources.url, config: aiSources.config }).from(aiSources);
  const existingUrls = new Set(existing.map((r) => r.url));
  const existingByUrl = new Map(existing.map((r) => [r.url, r]));

  // Reconcile config for already-seeded sources so deploys pick up changes to
  // excludePaths / excludeSitemaps (etc.) without manual DB edits. Idempotent:
  // only writes when the stored config differs from the seed definition.
  // Compares with key order normalized, since Postgres jsonb reorders keys.
  const stableStringify = (v: any): string => {
    if (v === null || typeof v !== "object") return JSON.stringify(v);
    if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
    const keys = Object.keys(v).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(v[k])}`).join(",")}}`;
  };
  let reconciled = 0;
  for (const s of DEFAULT_AI_SOURCES) {
    if (s.config == null) continue;
    const row = existingByUrl.get(s.url);
    if (!row) continue;
    if (stableStringify(row.config ?? null) === stableStringify(s.config)) continue;
    await db.update(aiSources).set({ config: s.config as any }).where(eq(aiSources.url, s.url));
    reconciled++;
  }
  if (reconciled > 0) {
    console.log(`[Migration] Updated config for ${reconciled} existing AI source(s)`);
  }

  const missing = DEFAULT_AI_SOURCES.filter((s) => !existingUrls.has(s.url));
  if (missing.length === 0) {
    console.log("[Migration] AI sources already seeded, skipping");
    return;
  }

  await db.insert(aiSources).values(missing.map((s) => ({
    url: s.url,
    title: s.title,
    kind: s.kind,
    enabled: s.enabled,
    config: s.config as any,
  })));
  console.log(`[Migration] Seeded ${missing.length} AI source(s): ${missing.map((s) => s.title).join(", ")}`);
}

export async function seedProductionData() {
  // Always run migrations regardless of environment
  try {
    await migrateOfficerPositions();
  } catch (error) {
    console.error("[Migration] Error running officer positions migration:", error);
  }
  try {
    await migrateDistrictsAndChapters();
  } catch (error) {
    console.error("[Migration] Error running districts/chapters migration:", error);
  }
  try {
    await migrateSalesforceSync();
  } catch (error) {
    console.error("[Migration] Error running Salesforce sync migration:", error);
  }
  try {
    await migratePnmProbability();
  } catch (error) {
    console.error("[Migration] Error running PNM probability migration:", error);
  }
  try {
    await migrateColonyRoadmapCategories();
  } catch (error) {
    console.error("[Migration] Error running colony roadmap categories migration:", error);
  }
  try {
    await seedAiSources();
  } catch (error) {
    console.error("[Migration] Error seeding AI sources:", error);
  }

  if (process.env.NODE_ENV !== "production") {
    return;
  }

  console.log("[Seed] Running production data seeding...");

  try {
    // One-time cleanup of chapters and officers if flag is set
    if (CLEAR_CHAPTERS_ON_DEPLOY) {
      console.log("[Seed] Clearing all officers and chapters...");
      await db.delete(officers);
      await db.delete(chapters);
      console.log("[Seed] Officers and chapters cleared successfully");
    }

    const existingDistrict = await db.select().from(districtSettings).limit(1);
    if (existingDistrict.length === 0) {
      console.log("[Seed] Creating default district...");
      await db.insert(districtSettings).values(DISTRICT_SEED_DATA);
      console.log("[Seed] District created successfully");
    }

    const existingDGM = await db
      .select()
      .from(districtOfficers)
      .where(sql`LOWER(${districtOfficers.email}) = LOWER(${DGM_SEED_DATA.email})`);

    if (existingDGM.length === 0) {
      console.log("[Seed] DGM officer not found, creating...");
      await db.insert(districtOfficers).values(DGM_SEED_DATA);
      console.log("[Seed] DGM officer created successfully:", DGM_SEED_DATA.email);
    } else {
      console.log("[Seed] DGM officer already exists, skipping seed");
    }
  } catch (error) {
    console.error("[Seed] Error seeding production data:", error);
  }
}

async function migrateOfficerPositions() {
  console.log("[Migration] Checking officer positions for migration...");

  const positions = await db.select().from(officerPositions);
  if (positions.length === 0) {
    console.log("[Migration] No officer positions found, skipping migration");
    return;
  }

  const positionDefs: Record<string, { level: number; type: string; name: string }> = {
    "WGM": { level: 1, type: "sec", name: "Worthy Grand Master" },
    "WGP": { level: 1, type: "sec", name: "Worthy Grand Procurator" },
    "WGMC": { level: 1, type: "sec", name: "Worthy Grand Master of Ceremonies" },
    "WGS": { level: 1, type: "sec", name: "Worthy Grand Scribe" },
    "WGT": { level: 1, type: "sec", name: "Worthy Grand Treasurer" },
    "COMM": { level: 2, type: "commissioner", name: "Commissioner" },
    "DCOMM": { level: 2, type: "commissioner", name: "Deputy Commissioner" },
    "CMEM": { level: 2, type: "commissioner", name: "Commission Member" },
    "DGM": { level: 3, type: "district", name: "District Grand Master" },
    "ADGM": { level: 3, type: "district", name: "Assistant District Grand Master" },
    "GM": { level: 4, type: "chapter", name: "Grand Master" },
    "GP": { level: 4, type: "chapter", name: "Grand Procurator" },
    "GMC": { level: 4, type: "chapter", name: "Grand Master of Ceremonies" },
    "GS": { level: 4, type: "chapter", name: "Grand Scribe" },
    "GT": { level: 4, type: "chapter", name: "Grand Treasurer" },
    "COND": { level: 5, type: "chapter", name: "Conductor (Pledge Educator)" },
    "GUARD": { level: 5, type: "chapter", name: "Guard" },
    "FACE": { level: 5, type: "chapter", name: "FACE Awards" },
    "AGC": { level: 5, type: "chapter", name: "A Greater Cause" },
    "CQ": { level: 5, type: "chapter", name: "Champion Quest (Rush)" },
    "RUSH": { level: 5, type: "chapter", name: "Champion Quest (Rush)" },
    "AA": { level: 5, type: "chapter", name: "Alumnus Advisor" },
    "AAA": { level: 5, type: "chapter", name: "Assistant Alumnus Advisor" },
    "AGS": { level: 5, type: "chapter", name: "Assistant Grand Scribe" },
    "AGT": { level: 5, type: "chapter", name: "Assistant Grand Treasurer" },
  };

  const existingCodes = new Set(positions.map(p => p.code));

  for (const position of positions) {
    const def = positionDefs[position.code];
    if (def && (position.name !== def.name || position.hierarchyLevel !== def.level || position.type !== def.type)) {
      await db.update(officerPositions)
        .set({ name: def.name, hierarchyLevel: def.level, type: def.type })
        .where(eq(officerPositions.id, position.id));
      console.log(`[Migration] Updated ${position.code}: name=${def.name}, hierarchy=${def.level}, type=${def.type}`);
    }
  }

  const missingPositions = Object.entries(positionDefs)
    .filter(([code]) => !existingCodes.has(code))
    .map(([code, def], idx) => ({
      code,
      name: def.name,
      type: def.type,
      sortOrder: idx + 1,
      hierarchyLevel: def.level,
    }));

  if (missingPositions.length > 0) {
    console.log(`[Migration] Adding ${missingPositions.length} missing positions: ${missingPositions.map(p => p.code).join(", ")}`);
    await db.insert(officerPositions).values(missingPositions);
  }

  console.log("[Migration] Officer positions migration complete");
}

async function migrateDistrictsAndChapters() {
  console.log("[Migration] Checking districts and chapters for migration...");

  const existingDistricts = await db.select().from(districts);
  
  // Check if there are unassigned chapters or officers
  const unassignedChapters = await db.select().from(chapters).where(isNull(chapters.districtId));
  const unassignedDGMs = await db.select().from(districtOfficers)
    .where(sql`${districtOfficers.position} IN ('DGM', 'ADGM') AND ${districtOfficers.districtId} IS NULL`);

  if (existingDistricts.length > 0 && unassignedChapters.length === 0 && unassignedDGMs.length === 0) {
    console.log("[Migration] Districts and chapters already migrated, skipping");
    return;
  }

  // Get district settings to pull calendar info
  const settings = await db.select().from(districtSettings).limit(1);
  const calendarId = settings[0]?.googleCalendarId || null;
  const meetingLink = settings[0]?.meetingLink || null;
  const iCalUrl = settings[0]?.iCalUrl || null;

  let bayouDistrictId: number;

  if (existingDistricts.length === 0) {
    console.log("[Migration] Creating Bayou District...");
    const [newDistrict] = await db.insert(districts).values({
      name: "Bayou District",
      slug: "bayou",
      googleCalendarId: calendarId,
      meetingLink: meetingLink,
      iCalUrl: iCalUrl,
    }).returning();
    bayouDistrictId = newDistrict.id;
    console.log(`[Migration] Created Bayou District with id=${bayouDistrictId}`);
  } else {
    bayouDistrictId = existingDistricts[0].id;
    console.log(`[Migration] Using existing district id=${bayouDistrictId}`);
  }

  // Assign all unassigned chapters to Bayou District
  if (unassignedChapters.length > 0) {
    const chapterIds = unassignedChapters.map(c => c.id);
    await db.update(chapters)
      .set({ districtId: bayouDistrictId })
      .where(inArray(chapters.id, chapterIds));
    console.log(`[Migration] Assigned ${unassignedChapters.length} chapters to Bayou District`);
  }

  // Assign all unassigned DGM/ADGM officers to Bayou District
  if (unassignedDGMs.length > 0) {
    const officerIds = unassignedDGMs.map(o => o.id);
    await db.update(districtOfficers)
      .set({ districtId: bayouDistrictId })
      .where(inArray(districtOfficers.id, officerIds));
    console.log(`[Migration] Assigned ${unassignedDGMs.length} DGM/ADGM officers to Bayou District`);
  }

  // Provision calendar for any district missing one
  const allDistricts = await db.select().from(districts);
  for (const district of allDistricts) {
    if (!district.googleCalendarId) {
      console.log(`[Migration] District "${district.name}" has no calendar - it can be provisioned from Settings`);
    }
  }

  console.log("[Migration] Districts and chapters migration complete");
}

async function migrateSalesforceSync() {
  console.log("[Migration] Checking Salesforce sync tables...");
  await db.execute(sql`
    ALTER TABLE chapters ADD COLUMN IF NOT EXISTS salesforce_id TEXT;
    -- All kappasig.net URLs are now derived from salesforce_id (see shared/kappaSigUrls.ts).
    -- Drop the formerly-persisted URL columns if they exist from a previous deploy.
    ALTER TABLE chapters DROP COLUMN IF EXISTS kappasig_roster_url;
    ALTER TABLE chapters DROP COLUMN IF EXISTS kappasig_officers_url;
    ALTER TABLE chapters DROP COLUMN IF EXISTS kappasig_volunteers_url;
    ALTER TABLE chapters DROP COLUMN IF EXISTS kappasig_dashboard_url;
    ALTER TABLE chapters DROP COLUMN IF EXISTS kappasig_invoice_url;
    CREATE TABLE IF NOT EXISTS salesforce_credentials (
      id SERIAL PRIMARY KEY,
      officer_email TEXT NOT NULL UNIQUE,
      username TEXT NOT NULL,
      encrypted_password TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS salesforce_org_config (
      id SERIAL PRIMARY KEY,
      instance_url TEXT NOT NULL,
      client_id TEXT NOT NULL,
      encrypted_client_secret TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT NOW()
    );
    -- Roster-imported per-member compliance fields scraped from kappasig.net.
    -- Earlier deploys used TEXT for both; replaced with the kappasig.net native
    -- types: "Code of Conduct Verification Completed" is a checkbox (boolean),
    -- "# of Ritual Certificates" is a count (integer).
    ALTER TABLE chapter_members DROP COLUMN IF EXISTS code_of_conduct;
    ALTER TABLE chapter_members DROP COLUMN IF EXISTS ritual_certifications;
    ALTER TABLE chapter_members ADD COLUMN IF NOT EXISTS code_of_conduct_complete BOOLEAN;
    ALTER TABLE chapter_members ADD COLUMN IF NOT EXISTS ritual_certificates INTEGER;

    -- Cached FACE dashboard snapshot per chapter (see chapters.faceData in schema.ts)
    ALTER TABLE chapters ADD COLUMN IF NOT EXISTS face_data JSONB;
    ALTER TABLE chapters ADD COLUMN IF NOT EXISTS face_data_fetched_at TIMESTAMP;

    -- PNM Exchange: track which active member referred a PNM
    ALTER TABLE chapter_members ADD COLUMN IF NOT EXISTS referred_by_member_id INTEGER;

    -- AGC ("A Greater Cause") — chapter philanthropy fundraisers and member contributions
    CREATE TABLE IF NOT EXISTS agc_fundraisers (
      id SERIAL PRIMARY KEY,
      chapter_id INTEGER NOT NULL REFERENCES chapters(id),
      name TEXT NOT NULL,
      description TEXT,
      is_military_heroes BOOLEAN NOT NULL DEFAULT FALSE,
      goal_hours INTEGER,
      goal_amount INTEGER,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_by TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_agc_fundraisers_chapter ON agc_fundraisers(chapter_id);

    CREATE TABLE IF NOT EXISTS agc_contributions (
      id SERIAL PRIMARY KEY,
      fundraiser_id INTEGER NOT NULL REFERENCES agc_fundraisers(id),
      chapter_member_id INTEGER NOT NULL REFERENCES chapter_members(id),
      hours INTEGER NOT NULL DEFAULT 0,
      amount_raised INTEGER NOT NULL DEFAULT 0,
      note TEXT,
      recorded_by TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_agc_contributions_fundraiser ON agc_contributions(fundraiser_id);
    CREATE INDEX IF NOT EXISTS idx_agc_contributions_member ON agc_contributions(chapter_member_id);

    -- Individual AGC entries scraped from kappasig.net (not aggregated), for reconciliation
    CREATE TABLE IF NOT EXISTS agc_scraped_entries (
      id SERIAL PRIMARY KEY,
      chapter_id INTEGER NOT NULL REFERENCES chapters(id),
      chapter_member_id INTEGER REFERENCES chapter_members(id),
      member_name TEXT NOT NULL,
      entry_date TEXT,
      description TEXT,
      hours INTEGER NOT NULL DEFAULT 0,
      dollars INTEGER NOT NULL DEFAULT 0,
      mhc_dollars INTEGER NOT NULL DEFAULT 0,
      scraped_at TIMESTAMP DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_agc_scraped_entries_chapter ON agc_scraped_entries(chapter_id);

    -- Admin area: fraternity-wide announcements + monthly priorities
    ALTER TABLE announcements ADD COLUMN IF NOT EXISTS is_global BOOLEAN NOT NULL DEFAULT FALSE;
    CREATE TABLE IF NOT EXISTS monthly_priorities (
      id SERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT,
      month_label TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_by TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    );

    -- Inbox message channels (Fraternity / District / Chapter), derived from sender hierarchy level
    ALTER TABLE portal_messages ADD COLUMN IF NOT EXISTS channel TEXT;
    UPDATE portal_messages
    SET channel = CASE
      WHEN sender_hierarchy_level <= 2 THEN 'fraternity'
      WHEN sender_hierarchy_level = 3 THEN 'district'
      ELSE 'chapter'
    END
    WHERE channel IS NULL;

    -- Communications commission flag (its members are fraternity media reviewers)
    ALTER TABLE commissions ADD COLUMN IF NOT EXISTS is_communications BOOLEAN NOT NULL DEFAULT FALSE;

    -- Chapter Spotlight → fraternity media submission (Social Media / Caduceus)
    ALTER TABLE chapter_news ADD COLUMN IF NOT EXISTS submitted_for_media BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE chapter_news ADD COLUMN IF NOT EXISTS media_destinations TEXT[] DEFAULT '{}';
    ALTER TABLE chapter_news ADD COLUMN IF NOT EXISTS media_submitted_by TEXT;
    ALTER TABLE chapter_news ADD COLUMN IF NOT EXISTS media_submitted_at TIMESTAMP;
    ALTER TABLE chapter_news ADD COLUMN IF NOT EXISTS media_status TEXT;
    ALTER TABLE chapter_news ADD COLUMN IF NOT EXISTS media_review_note TEXT;
    ALTER TABLE chapter_news ADD COLUMN IF NOT EXISTS media_reviewed_by TEXT;
    ALTER TABLE chapter_news ADD COLUMN IF NOT EXISTS media_reviewed_at TIMESTAMP;

    -- Per-member A Greater Cause (AGC) totals scraped from kappasig.net
    ALTER TABLE chapter_members ADD COLUMN IF NOT EXISTS agc_hours INTEGER;
    ALTER TABLE chapter_members ADD COLUMN IF NOT EXISTS agc_dollars INTEGER;
    ALTER TABLE chapter_members ADD COLUMN IF NOT EXISTS mhc_dollars INTEGER;
    ALTER TABLE chapter_members ADD COLUMN IF NOT EXISTS agc_data_fetched_at TIMESTAMP;
    ALTER TABLE chapter_members ADD COLUMN IF NOT EXISTS salesforce_contact_id TEXT;
  `);
  console.log("[Migration] Salesforce sync migration complete");
}
