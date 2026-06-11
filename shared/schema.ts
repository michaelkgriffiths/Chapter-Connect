import { pgTable, text, serial, integer, timestamp, boolean, jsonb, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { relations } from "drizzle-orm";

// Districts table - supports multiple districts
export const districts = pgTable("districts", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(), // URL-friendly identifier (e.g., "bayou", "gulf-coast")
  googleCalendarEmbedUrl: text("google_calendar_embed_url"),
  googleCalendarId: text("google_calendar_id"), // Selected calendar ID for syncing events
  meetingLink: text("meeting_link"), // District virtual meeting room (Google Meet)
  iCalUrl: text("ical_url"), // Public iCal subscription URL for the district calendar
  salesforceId: text("salesforce_id"), // Salesforce Account ID for the district on kappasig.net
  createdAt: timestamp("created_at").defaultNow(),
});

// Commissions - organizational units managed by Commissioners (no sub-entities)
export const commissions = pgTable("commissions", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  description: text("description"),
  googleCalendarId: text("google_calendar_id"),
  meetingLink: text("meeting_link"),
  iCalUrl: text("ical_url"),
  // When true, this commission's members are fraternity media reviewers — they
  // can review Chapter Spotlight posts submitted for Social Media / Caduceus.
  isCommunications: boolean("is_communications").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

// System administrators - dynamically managed admin accounts
export const systemAdmins = pgTable("system_admins", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name"),
  addedBy: text("added_by"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertSystemAdminSchema = createInsertSchema(systemAdmins).omit({ id: true, createdAt: true });
export type SystemAdmin = typeof systemAdmins.$inferSelect;
export type InsertSystemAdmin = z.infer<typeof insertSystemAdminSchema>;

// Portal-wide settings for the fraternity portal
export const districtSettings = pgTable("district_settings", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().default("My District"),
  // Portal/General Fraternity level calendar/meeting (shown on welcome page)
  portalCalendarId: text("portal_calendar_id"),
  portalMeetingLink: text("portal_meeting_link"),
  portalICalUrl: text("portal_ical_url"),
  // SEC (Organization) level calendar/meeting
  googleCalendarEmbedUrl: text("google_calendar_embed_url"),
  googleCalendarId: text("google_calendar_id"),
  meetingLink: text("meeting_link"),
  iCalUrl: text("ical_url"),
  // Commissioner level calendar/meeting
  commissionerCalendarId: text("commissioner_calendar_id"),
  commissionerMeetingLink: text("commissioner_meeting_link"),
  commissionerICalUrl: text("commissioner_ical_url"),
  // District Leadership level calendar/meeting (for all district leaders)
  districtLeadershipCalendarId: text("district_leadership_calendar_id"),
  districtLeadershipMeetingLink: text("district_leadership_meeting_link"),
  districtLeadershipICalUrl: text("district_leadership_ical_url"),
});

export const chapters = pgTable("chapters", {
  id: serial("id").primaryKey(),
  districtId: integer("district_id").references(() => districts.id),
  name: text("name").notNull(),
  description: text("description"),
  googleCalendarId: text("google_calendar_id"), // Auto-created calendar ID for syncing chapter events
  meetingLink: text("meeting_link"),
  iCalUrl: text("ical_url"), // Public iCal subscription URL for the chapter calendar
  salesforceId: text("salesforce_id"), // Salesforce Account ID — all kappasig.net URLs are derived from this (see shared/kappaSigUrls.ts)
  // Cached snapshot of the most recent /api/kappasig/scrape-face/:chapterId
  // result, persisted so the Overview / FACE Data tab can render instantly
  // without re-scraping kappasig.net on every page load. The full JSON shape
  // matches the FaceResult interface on the client.
  faceData: jsonb("face_data"),
  faceDataFetchedAt: timestamp("face_data_fetched_at"),
  // Cached snapshot of the most recent /api/kappasig/scrape-summary/:chapterId
  // result — the consolidated chapter account-page summary (org name, chapter
  // code, university, pledge counts, addresses, etc.) scraped from the
  // kappasig.net /s/account/<id> page. Shape: { accountUrl, fields: [{label,value}] }.
  accountSummary: jsonb("account_summary"),
  accountSummaryFetchedAt: timestamp("account_summary_fetched_at"),
  // Salesforce "Record Type Name" pulled from the kappasig.net account page
  // (e.g. "Chapter" or "Colony"). Used to flag colonies on the Overview tab.
  recordType: text("record_type"),
});

export const salesforceCredentials = pgTable("salesforce_credentials", {
  id: serial("id").primaryKey(),
  officerEmail: text("officer_email").notNull().unique(),
  username: text("username").notNull(),
  encryptedPassword: text("encrypted_password").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

// Persistent cache of scraped kappasig.net content (resources, training videos).
// Keyed by a string like "resources" or "training-videos:Volunteer_Video" so the
// data survives server restarts and is immediately available after the first pull.
export const kappaSigResourceCache = pgTable("kappasig_resource_cache", {
  id: serial("id").primaryKey(),
  cacheKey: text("cache_key").notNull().unique(),
  data: jsonb("data").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
export type KappaSigResourceCache = typeof kappaSigResourceCache.$inferSelect;

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  username: text("username").notNull().unique(),
  role: text("role").notNull().default("member"), 
  chapterId: integer("chapter_id").references(() => chapters.id),
  // New Officer Roles
  // District roles: DGM, ADGM
  // Chapter roles: AA, AAA, GM, GP, GMC, GS, GT
  officerRole: text("officer_role"), 
});

export const announcements = pgTable("announcements", {
  id: serial("id").primaryKey(),
  districtId: integer("district_id").references(() => districts.id),
  title: text("title").notNull(),
  content: text("content").notNull(),
  chapterId: integer("chapter_id").references(() => chapters.id),
  volunteerGroup: text("volunteer_group"), // "sec", "commissioners", "dgm" for volunteer group announcements
  isGlobal: boolean("is_global").default(false), // fraternity-wide: shown to every district & chapter
  createdAt: timestamp("created_at").defaultNow(),
});

// Monthly Priorities — fraternity-wide monthly reminders shown on the splash page.
// Created by staff (SEC / Commissioners / System Admins) in the Admin area.
export const monthlyPriorities = pgTable("monthly_priorities", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  description: text("description"),
  monthLabel: text("month_label"), // free text, e.g. "June 2026"
  sortOrder: integer("sort_order").default(0),
  isActive: boolean("is_active").default(true),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const socialLinks = pgTable("social_links", {
  id: serial("id").primaryKey(),
  chapterId: integer("chapter_id").references(() => chapters.id).notNull(),
  platform: text("platform").notNull(),
  url: text("url").notNull(),
});

export const officers = pgTable("officers", {
  id: serial("id").primaryKey(),
  chapterId: integer("chapter_id").references(() => chapters.id).notNull(),
  name: text("name").notNull(),
  position: text("position").notNull(),
  phone: text("phone"),
  email: text("email"),
});

export const districtOfficers = pgTable("district_officers", {
  id: serial("id").primaryKey(),
  districtId: integer("district_id").references(() => districts.id),
  name: text("name").notNull(),
  position: text("position").notNull(),
  additionalPositions: text("additional_positions").array().default([]),
  districtRole: text("district_role"),
  phone: text("phone"),
  email: text("email"),
  canAccessSettings: boolean("can_access_settings").default(false),
});

// Commission members - officers assigned to each commission
export const commissionMembers = pgTable("commission_members", {
  id: serial("id").primaryKey(),
  commissionId: integer("commission_id").references(() => commissions.id).notNull(),
  districtOfficerId: integer("district_officer_id").references(() => districtOfficers.id).notNull(),
  role: text("role").notNull(), // "commissioner", "deputy_commissioner", "member"
  createdAt: timestamp("created_at").defaultNow(),
});

export const events = pgTable("events", {
  id: serial("id").primaryKey(),
  districtId: integer("district_id").references(() => districts.id),
  title: text("title").notNull(),
  description: text("description"),
  startDate: timestamp("start_date").notNull(),
  endDate: timestamp("end_date").notNull(),
  allDay: boolean("all_day").default(false),
  scope: text("scope").notNull().default("chapter"), // "district", "chapter", or "volunteer"
  chapterId: integer("chapter_id").references(() => chapters.id), // null for district/volunteer events
  volunteerGroup: text("volunteer_group"), // "sec", "commissioners", "dgm" for volunteer group events
  isMandatory: boolean("is_mandatory").default(false),
  createdBy: text("created_by"), // username of creator
  createdAt: timestamp("created_at").defaultNow(),
  googleCalendarEventId: text("google_calendar_event_id"), // ID from Google Calendar API
});

export const eventAttendance = pgTable("event_attendance", {
  id: serial("id").primaryKey(),
  eventId: integer("event_id").references(() => events.id).notNull(),
  chapterMemberId: integer("chapter_member_id").references(() => chapterMembers.id).notNull(),
  checkedInAt: timestamp("checked_in_at").defaultNow(),
  checkedInBy: text("checked_in_by"),
});

// AGC — "A Greater Cause" — chapter philanthropy / service tracking.
// Members and officers create fundraisers (optionally flagged for Military
// Heroes). Members log hours and/or money raised against each fundraiser;
// officers can bulk-record hours for groups of members.
export const agcFundraisers = pgTable("agc_fundraisers", {
  id: serial("id").primaryKey(),
  chapterId: integer("chapter_id").references(() => chapters.id).notNull(),
  name: text("name").notNull(),
  description: text("description"),
  isMilitaryHeroes: boolean("is_military_heroes").default(false).notNull(),
  goalHours: integer("goal_hours"),
  goalAmount: integer("goal_amount"), // whole dollars
  isActive: boolean("is_active").default(true).notNull(),
  createdBy: text("created_by"), // email of creator
  createdAt: timestamp("created_at").defaultNow(),
});

export const agcContributions = pgTable("agc_contributions", {
  id: serial("id").primaryKey(),
  fundraiserId: integer("fundraiser_id").references(() => agcFundraisers.id).notNull(),
  chapterMemberId: integer("chapter_member_id").references(() => chapterMembers.id).notNull(),
  hours: integer("hours").default(0).notNull(),
  amountRaised: integer("amount_raised").default(0).notNull(), // whole dollars
  note: text("note"),
  recordedBy: text("recorded_by"), // email of officer/member who logged it
  createdAt: timestamp("created_at").defaultNow(),
});

// AGC scraped entries — the INDIVIDUAL "A Greater Cause" entries pulled from a
// chapter's kappasig.net related list (/s/account/related/{id}/AGCEntries__r),
// stored verbatim (not aggregated) so officers can reconcile each line against
// hours from the chapter's events. Replaced wholesale on every AGC refresh.
export const agcScrapedEntries = pgTable("agc_scraped_entries", {
  id: serial("id").primaryKey(),
  chapterId: integer("chapter_id").references(() => chapters.id).notNull(),
  chapterMemberId: integer("chapter_member_id").references(() => chapterMembers.id), // null when the entry's member can't be matched to the roster
  memberName: text("member_name").notNull(),
  entryDate: text("entry_date"), // as displayed on kappasig.net (kept verbatim)
  description: text("description"), // activity/type/name column when present
  hours: integer("hours").default(0).notNull(),
  dollars: integer("dollars").default(0).notNull(), // whole dollars
  mhcDollars: integer("mhc_dollars").default(0).notNull(), // whole dollars
  scrapedAt: timestamp("scraped_at").defaultNow(),
});

// Colony Roadmap — per-chapter checklist for colonies working toward a charter.
// Items are seeded from COLONY_ROADMAP_TEMPLATE (shared/colonyRoadmap.ts) the
// first time a colony's roadmap is opened.
export const colonyRoadmapItems = pgTable("colony_roadmap_items", {
  id: serial("id").primaryKey(),
  chapterId: integer("chapter_id").references(() => chapters.id).notNull(),
  category: text("category").notNull(), // operational | workshop | collective | administrative
  title: text("title").notNull(),
  description: text("description"),
  isComplete: boolean("is_complete").default(false).notNull(),
  dueDate: text("due_date"), // optional YYYY-MM-DD
  completedBy: text("completed_by"), // email of the officer who marked it complete
  completedAt: timestamp("completed_at"),
  // Operational Programs use a two-step approval flow instead of the simple
  // isComplete checkbox: the colony "submits for review", then staff "accept".
  submittedForReview: boolean("submitted_for_review").default(false).notNull(),
  submittedBy: text("submitted_by"), // email of the colony officer who submitted
  submittedAt: timestamp("submitted_at"),
  isAccepted: boolean("is_accepted").default(false).notNull(),
  acceptedBy: text("accepted_by"), // email of the staff/commission member who accepted
  acceptedAt: timestamp("accepted_at"),
  sortOrder: integer("sort_order").default(0).notNull(),
}, (table) => ({
  // Idempotent seeding: one template row per (chapter, position) so concurrent
  // first-opens can't double-insert the checklist.
  uqChapterSort: uniqueIndex("uq_colony_roadmap_chapter_sort").on(table.chapterId, table.sortOrder),
}));

// Colony Files — documents uploaded to support a colony's roadmap (object storage).
export const colonyFiles = pgTable("colony_files", {
  id: serial("id").primaryKey(),
  chapterId: integer("chapter_id").references(() => chapters.id).notNull(),
  name: text("name").notNull(), // display / original filename
  objectPath: text("object_path").notNull(), // /objects/uploads/<uuid>
  mimeType: text("mime_type"),
  size: integer("size"),
  // Which of the 7 Operational Programs this file belongs to (title string from
  // OPERATIONAL_PROGRAMS). Nullable for legacy/unassociated files.
  operationalProgram: text("operational_program"),
  // Example/template documents (uploaded by staff) that colonies download,
  // modify, and re-upload. Regular colony submissions have isTemplate = false.
  isTemplate: boolean("is_template").default(false).notNull(),
  uploadedBy: text("uploaded_by"), // email
  uploadedAt: timestamp("uploaded_at").defaultNow(),
});

// Colony Templates — GLOBAL example/template documents (one set shared by every
// colony, not tied to a chapter). Staff upload these; colonies download them,
// fill them in, and re-upload their version as a colony_files submission. Each
// template is tagged with one of the 7 Operational Programs.
export const colonyTemplates = pgTable("colony_templates", {
  id: serial("id").primaryKey(),
  operationalProgram: text("operational_program").notNull(), // title from OPERATIONAL_PROGRAMS
  name: text("name").notNull(), // display / original filename
  objectPath: text("object_path").notNull(), // /objects/uploads/<uuid>
  mimeType: text("mime_type"),
  size: integer("size"),
  uploadedBy: text("uploaded_by"), // email of the staff member who uploaded it
  uploadedAt: timestamp("uploaded_at").defaultNow(),
});

// Colony Petition — editable cover-letter + additional-page settings used to
// build a colony's combined "Final Petition" PDF. One row per chapter. When no
// row exists the builder/GET falls back to computed defaults (see
// server/colonyPetition.ts). Modeled on the Pi-Alpha "Petition to Charter".
export const colonyPetition = pgTable("colony_petition", {
  id: serial("id").primaryKey(),
  chapterId: integer("chapter_id").references(() => chapters.id).notNull().unique(),
  // The narrative cover letter addressed to the Supreme Executive Committee.
  coverLetterBody: text("cover_letter_body"),
  // The colony's Greek-letter name (e.g. "Epsilon-Chi") shown on the cover
  // letter, title page, and signature block. Defaults to the chapter name.
  colonyName: text("colony_name"),
  // University / institution name shown on the title page + signature block.
  universityName: text("university_name"),
  // Who signs the cover letter (defaults to the colony's Grand Master).
  signerName: text("signer_name"),
  signerTitle: text("signer_title"),
  // Free-text "Workshop Completion Dates" block (one workshop per line).
  workshopCompletions: text("workshop_completions"),
  // Toggle the auto-generated additional pages on/off.
  includeRoster: boolean("include_roster").default(true).notNull(),
  includeWorkshops: boolean("include_workshops").default(true).notNull(),
  updatedBy: text("updated_by"), // email
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const chapterNews = pgTable("chapter_news", {
  id: serial("id").primaryKey(),
  chapterId: integer("chapter_id").references(() => chapters.id).notNull(),
  title: text("title").notNull(),
  content: text("content").notNull(),
  imageUrl: text("image_url"), // optional photo for the spotlight
  eventDate: text("event_date"), // optional date of the event being spotlighted (YYYY-MM-DD)
  isFeatured: boolean("is_featured").default(false).notNull(), // pin to the top of the chapter profile
  createdBy: text("created_by"), // email of author
  // Fraternity media submission — a chapter officer can submit a spotlight to be
  // considered for Fraternity Social Media and/or the Caduceus Magazine.
  submittedForMedia: boolean("submitted_for_media").default(false).notNull(),
  mediaDestinations: text("media_destinations").array().default([]), // "social_media" | "magazine"
  mediaSubmittedBy: text("media_submitted_by"), // email of submitter
  mediaSubmittedAt: timestamp("media_submitted_at"),
  mediaStatus: text("media_status"), // "pending" | "approved" | "published" | "declined"
  mediaReviewNote: text("media_review_note"), // optional note from the reviewer
  mediaReviewedBy: text("media_reviewed_by"), // email of reviewer
  mediaReviewedAt: timestamp("media_reviewed_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const chapterVotes = pgTable("chapter_votes", {
  id: serial("id").primaryKey(),
  chapterId: integer("chapter_id").references(() => chapters.id).notNull(),
  title: text("title").notNull(),
  description: text("description"),
  voteType: text("vote_type").notNull().default("yes_no"),
  options: text("options").array(),
  isActive: boolean("is_active").default(true),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const chapterVoteResponses = pgTable("chapter_vote_responses", {
  id: serial("id").primaryKey(),
  voteId: integer("vote_id").references(() => chapterVotes.id).notNull(),
  chapterMemberId: integer("chapter_member_id").references(() => chapterMembers.id).notNull(),
  vote: text("vote").notNull(),
  votedAt: timestamp("voted_at").defaultNow(),
});

export const messages = pgTable("messages", {
  id: serial("id").primaryKey(),
  districtId: integer("district_id").references(() => districts.id),
  subject: text("subject"),
  body: text("body").notNull(),
  channel: text("channel").notNull(), // "sms", "email", or "both"
  scope: text("scope").notNull(), // "district", "chapter", or "selected"
  chapterId: integer("chapter_id").references(() => chapters.id),
  status: text("status").notNull().default("pending"), // "pending", "sending", "sent", "failed"
  createdBy: text("created_by"),
  createdAt: timestamp("created_at").defaultNow(),
  sentAt: timestamp("sent_at"),
});

export const messageRecipients = pgTable("message_recipients", {
  id: serial("id").primaryKey(),
  messageId: integer("message_id").references(() => messages.id).notNull(),
  recipientType: text("recipient_type").notNull(), // "officer" or "district_officer"
  recipientId: integer("recipient_id").notNull(),
  recipientName: text("recipient_name").notNull(),
  recipientPhone: text("recipient_phone"),
  recipientEmail: text("recipient_email"),
  smsStatus: text("sms_status"), // "pending", "sent", "failed", "skipped"
  emailStatus: text("email_status"), // "pending", "sent", "failed", "skipped"
  errorMessage: text("error_message"),
  sentAt: timestamp("sent_at"),
});

export const chapterHighlights = pgTable("chapter_highlights", {
  id: serial("id").primaryKey(),
  chapterId: integer("chapter_id").references(() => chapters.id).notNull(),
  title: text("title").notNull(),
  description: text("description"),
  imageUrl: text("image_url"),
  sourceUrl: text("source_url"),
  platform: text("platform"), // facebook, instagram, twitter, tiktok, snapchat, other
  createdBy: text("created_by"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const verificationTokens = pgTable("verification_tokens", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  code: text("code").notNull(), // 6-digit verification code
  officerType: text("officer_type").notNull(), // "chapter" or "district"
  officerId: integer("officer_id").notNull(),
  attemptCount: integer("attempt_count").notNull().default(0),
  expiresAt: timestamp("expires_at").notNull(),
  consumedAt: timestamp("consumed_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const officerPositions = pgTable("officer_positions", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(), // e.g., "GM", "DGM", "AA"
  name: text("name").notNull(), // e.g., "Grand Master", "District Grand Master"
  type: text("type").notNull(), // "chapter", "district", "sec", or "commissioner"
  hierarchyLevel: integer("hierarchy_level").notNull().default(5), // 1=SEC, 2=Commissioner, 3=District, 4=EC, 5=Chapter
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

export const chapterMembers = pgTable("chapter_members", {
  id: serial("id").primaryKey(),
  chapterId: integer("chapter_id").references(() => chapters.id).notNull(),
  name: text("name").notNull(),
  email: text("email"),
  phone: text("phone"),
  memberType: text("member_type").notNull(), // "active", "pledge", "pnm"
  status: text("status"), // Original status from Salesforce (e.g., "Initiate, Good Standing")
  codeOfConductComplete: boolean("code_of_conduct_complete"), // From kappasig.net "Code of Conduct Verification Completed" checkbox
  ritualCertificates: integer("ritual_certificates"), // From kappasig.net "# of Ritual Certificates" numeric column
  // Per-member A Greater Cause (AGC) totals scraped from the chapter's
  // /s/account/related/{salesforceId}/AGCEntries__r related list, summed for
  // entries dated on/after May 1 of the current year. Whole numbers.
  agcHours: integer("agc_hours"),
  agcDollars: integer("agc_dollars"),
  mhcDollars: integer("mhc_dollars"), // Military Heroes Campaign dollars (subset of AGC)
  agcDataFetchedAt: timestamp("agc_data_fetched_at"),
  // Salesforce Contact/User record id (003... or 001...) for this member, captured
  // from the AGC entries link or global-search; used to match entries robustly.
  salesforceContactId: text("salesforce_contact_id"),
  // Self-reference: the chapter member (typically an active) who recruited this
  // PNM via the QR-based PNM Exchange flow. NULL for everyone else.
  referredByMemberId: integer("referred_by_member_id"),
  // 1-5 likelihood that this PNM will pledge (PNM tab only — null elsewhere).
  pnmProbability: integer("pnm_probability"),
  createdAt: timestamp("created_at").defaultNow(),
});

// In-app messaging between officers (portal messages)
export const portalMessages = pgTable("portal_messages", {
  id: serial("id").primaryKey(),
  senderId: integer("sender_id").references(() => users.id),
  senderName: text("sender_name").notNull(),
  senderEmail: text("sender_email").notNull(),
  senderPosition: text("sender_position"), // Position code of sender
  senderHierarchyLevel: integer("sender_hierarchy_level").notNull(), // 1=SEC, 2=Comm, 3=District, 4=EC, 5=Chapter
  channel: text("channel"), // "fraternity" | "district" | "chapter" — derived from sender's hierarchy level
  subject: text("subject").notNull(),
  content: text("content").notNull(),
  targetScope: text("target_scope").notNull(), // "all_below", "sec", "commissioners", "district_leadership", "volunteers", "ec_officers", "selected"
  targetDistrictId: integer("target_district_id").references(() => districts.id),
  targetChapterId: integer("target_chapter_id").references(() => chapters.id),
  createdAt: timestamp("created_at").defaultNow(),
});

export const portalMessageRecipients = pgTable("portal_message_recipients", {
  id: serial("id").primaryKey(),
  messageId: integer("message_id").references(() => portalMessages.id).notNull(),
  recipientEmail: text("recipient_email").notNull(),
  recipientName: text("recipient_name").notNull(),
  recipientPosition: text("recipient_position"),
  recipientHierarchyLevel: integer("recipient_hierarchy_level"),
  isRead: boolean("is_read").notNull().default(false),
  readAt: timestamp("read_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

// Relations
export const districtsRelations = relations(districts, ({ many }) => ({
  chapters: many(chapters),
  districtOfficers: many(districtOfficers),
  events: many(events),
  announcements: many(announcements),
  messages: many(messages),
}));

export const chaptersRelations = relations(chapters, ({ one, many }) => ({
  district: one(districts, {
    fields: [chapters.districtId],
    references: [districts.id],
  }),
  users: many(users),
  announcements: many(announcements),
  socialLinks: many(socialLinks),
  officers: many(officers),
  highlights: many(chapterHighlights),
  members: many(chapterMembers),
}));

export const chapterMembersRelations = relations(chapterMembers, ({ one }) => ({
  chapter: one(chapters, {
    fields: [chapterMembers.chapterId],
    references: [chapters.id],
  }),
}));

export const officersRelations = relations(officers, ({ one }) => ({
  chapter: one(chapters, {
    fields: [officers.chapterId],
    references: [chapters.id],
  }),
}));

export const usersRelations = relations(users, ({ one }) => ({
  chapter: one(chapters, {
    fields: [users.chapterId],
    references: [chapters.id],
  }),
}));

export const announcementsRelations = relations(announcements, ({ one }) => ({
  district: one(districts, {
    fields: [announcements.districtId],
    references: [districts.id],
  }),
  chapter: one(chapters, {
    fields: [announcements.chapterId],
    references: [chapters.id],
  }),
}));

export const districtOfficersRelations = relations(districtOfficers, ({ one }) => ({
  district: one(districts, {
    fields: [districtOfficers.districtId],
    references: [districts.id],
  }),
}));

export const socialLinksRelations = relations(socialLinks, ({ one }) => ({
  chapter: one(chapters, {
    fields: [socialLinks.chapterId],
    references: [chapters.id],
  }),
}));

export const eventsRelations = relations(events, ({ one }) => ({
  district: one(districts, {
    fields: [events.districtId],
    references: [districts.id],
  }),
  chapter: one(chapters, {
    fields: [events.chapterId],
    references: [chapters.id],
  }),
}));

export const messagesRelations = relations(messages, ({ one, many }) => ({
  district: one(districts, {
    fields: [messages.districtId],
    references: [districts.id],
  }),
  chapter: one(chapters, {
    fields: [messages.chapterId],
    references: [chapters.id],
  }),
  recipients: many(messageRecipients),
}));

export const messageRecipientsRelations = relations(messageRecipients, ({ one }) => ({
  message: one(messages, {
    fields: [messageRecipients.messageId],
    references: [messages.id],
  }),
}));

export const chapterHighlightsRelations = relations(chapterHighlights, ({ one }) => ({
  chapter: one(chapters, {
    fields: [chapterHighlights.chapterId],
    references: [chapters.id],
  }),
}));

export const portalMessagesRelations = relations(portalMessages, ({ one, many }) => ({
  sender: one(users, {
    fields: [portalMessages.senderId],
    references: [users.id],
  }),
  targetDistrict: one(districts, {
    fields: [portalMessages.targetDistrictId],
    references: [districts.id],
  }),
  targetChapter: one(chapters, {
    fields: [portalMessages.targetChapterId],
    references: [chapters.id],
  }),
  recipients: many(portalMessageRecipients),
}));

export const portalMessageRecipientsRelations = relations(portalMessageRecipients, ({ one }) => ({
  message: one(portalMessages, {
    fields: [portalMessageRecipients.messageId],
    references: [portalMessages.id],
  }),
}));

// Schemas
export const insertDistrictSchema = createInsertSchema(districts).omit({ id: true, createdAt: true });
export const insertCommissionSchema = createInsertSchema(commissions).omit({ id: true, createdAt: true });
export const insertCommissionMemberSchema = createInsertSchema(commissionMembers).omit({ id: true, createdAt: true });
export const insertChapterSchema = createInsertSchema(chapters).omit({ id: true });
export const insertUserSchema = createInsertSchema(users).omit({ id: true });
export const insertAnnouncementSchema = createInsertSchema(announcements).omit({ id: true, createdAt: true });
export const insertMonthlyPrioritySchema = createInsertSchema(monthlyPriorities).omit({ id: true, createdAt: true });
export const insertSocialLinkSchema = createInsertSchema(socialLinks).omit({ id: true });
export const insertDistrictSettingsSchema = createInsertSchema(districtSettings).omit({ id: true });
export const insertOfficerSchema = createInsertSchema(officers).omit({ id: true });
export const insertDistrictOfficerSchema = createInsertSchema(districtOfficers).omit({ id: true });
export const insertEventSchema = createInsertSchema(events).omit({ id: true, createdAt: true });
export const insertMessageSchema = createInsertSchema(messages).omit({ id: true, createdAt: true, sentAt: true });
export const insertMessageRecipientSchema = createInsertSchema(messageRecipients).omit({ id: true, sentAt: true });
export const insertChapterHighlightSchema = createInsertSchema(chapterHighlights).omit({ id: true, createdAt: true }).extend({
  imageUrl: z.string().url().startsWith("http").nullish().or(z.literal("")),
  sourceUrl: z.string().url().startsWith("http").nullish().or(z.literal("")),
});
export const insertVerificationTokenSchema = createInsertSchema(verificationTokens).omit({ id: true, createdAt: true, attemptCount: true, consumedAt: true });
export const insertChapterMemberSchema = createInsertSchema(chapterMembers).omit({ id: true, createdAt: true }).extend({
  // PNM-only 1-5 likelihood. Enforce bounds for any writer (PATCH /api/members/:id, bulk, etc.).
  pnmProbability: z.number().int().min(1).max(5).nullable().optional(),
});
export const insertOfficerPositionSchema = createInsertSchema(officerPositions).omit({ id: true, createdAt: true });
export const insertPortalMessageSchema = createInsertSchema(portalMessages).omit({ id: true, createdAt: true });
export const insertPortalMessageRecipientSchema = createInsertSchema(portalMessageRecipients).omit({ id: true, createdAt: true, readAt: true });

// Job Board - Alumni Spotlights
export const alumniSpotlights = pgTable("alumni_spotlights", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  photoUrl: text("photo_url"),
  bio: text("bio"),
  company: text("company"),
  jobTitle: text("job_title"),
  graduationYear: integer("graduation_year"),
  chapterName: text("chapter_name"),
  linkedInUrl: text("linked_in_url"),
  isApproved: boolean("is_approved").default(false),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

// Job Board - Mentor Profiles
export const mentorProfiles = pgTable("mentor_profiles", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  photoUrl: text("photo_url"),
  bio: text("bio"),
  company: text("company"),
  jobTitle: text("job_title"),
  graduationYear: integer("graduation_year"),
  chapterName: text("chapter_name"),
  expertiseAreas: text("expertise_areas").array().default([]),
  availability: text("availability"),
  contactEmail: text("contact_email"),
  linkedInUrl: text("linked_in_url"),
  isApproved: boolean("is_approved").default(false),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

// Job Board - Job Posts
export const jobPosts = pgTable("job_posts", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  company: text("company").notNull(),
  location: text("location"),
  description: text("description"),
  employmentType: text("employment_type").notNull().default("full-time"),
  applicationUrl: text("application_url"),
  contactEmail: text("contact_email"),
  salaryRange: text("salary_range"),
  isApproved: boolean("is_approved").default(false),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

// File Repository - shared file storage with restrictions and tags
export const repositoryFiles = pgTable("repository_files", {
  id: serial("id").primaryKey(),
  fileName: text("file_name").notNull(),
  originalName: text("original_name").notNull(),
  mimeType: text("mime_type").notNull(),
  fileSize: integer("file_size").notNull(),
  objectPath: text("object_path").notNull(),
  description: text("description"),
  uploadedBy: text("uploaded_by").notNull(),
  uploadedByEmail: text("uploaded_by_email"),
  accessLevel: text("access_level").notNull().default("all"),
  districtId: integer("district_id"),
  chapterId: integer("chapter_id"),
  tags: text("tags").array(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertRepositoryFileSchema = createInsertSchema(repositoryFiles).omit({
  id: true,
  createdAt: true,
});

export const trainingMaterials = pgTable("training_materials", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  description: text("description"),
  category: text("category").notNull().default("general"),
  type: text("type").notNull().default("link"),
  url: text("url").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertEventAttendanceSchema = createInsertSchema(eventAttendance).omit({ id: true, checkedInAt: true });

export const insertAgcFundraiserSchema = createInsertSchema(agcFundraisers).omit({ id: true, createdAt: true });
export const insertAgcContributionSchema = createInsertSchema(agcContributions).omit({ id: true, createdAt: true });
export const insertAgcScrapedEntrySchema = createInsertSchema(agcScrapedEntries).omit({ id: true, scrapedAt: true });

export const insertColonyRoadmapItemSchema = createInsertSchema(colonyRoadmapItems).omit({ id: true, completedAt: true, submittedAt: true, acceptedAt: true });
export const insertColonyFileSchema = createInsertSchema(colonyFiles).omit({ id: true, uploadedAt: true });
export const insertColonyTemplateSchema = createInsertSchema(colonyTemplates).omit({ id: true, uploadedAt: true });
export const insertColonyPetitionSchema = createInsertSchema(colonyPetition).omit({ id: true, updatedAt: true });

export const insertChapterNewsSchema = createInsertSchema(chapterNews).omit({ id: true, createdAt: true });

export const insertChapterVoteSchema = createInsertSchema(chapterVotes).omit({ id: true, createdAt: true });
export const insertChapterVoteResponseSchema = createInsertSchema(chapterVoteResponses).omit({ id: true, votedAt: true });

export const insertTrainingMaterialSchema = createInsertSchema(trainingMaterials).omit({ id: true, createdAt: true });

export const insertAlumniSpotlightSchema = createInsertSchema(alumniSpotlights).omit({ id: true, createdAt: true });
export const insertMentorProfileSchema = createInsertSchema(mentorProfiles).omit({ id: true, createdAt: true });
export const insertJobPostSchema = createInsertSchema(jobPosts).omit({ id: true, createdAt: true });

// Types
export type District = typeof districts.$inferSelect;
export type InsertDistrict = z.infer<typeof insertDistrictSchema>;
export type Commission = typeof commissions.$inferSelect;
export type InsertCommission = z.infer<typeof insertCommissionSchema>;
export type CommissionMember = typeof commissionMembers.$inferSelect;
export type InsertCommissionMember = z.infer<typeof insertCommissionMemberSchema>;
export type Chapter = typeof chapters.$inferSelect;
export type InsertChapter = z.infer<typeof insertChapterSchema>;
export type User = typeof users.$inferSelect;
export type InsertUser = z.infer<typeof insertUserSchema>;
export type Announcement = typeof announcements.$inferSelect;
export type InsertAnnouncement = z.infer<typeof insertAnnouncementSchema>;
export type MonthlyPriority = typeof monthlyPriorities.$inferSelect;
export type InsertMonthlyPriority = z.infer<typeof insertMonthlyPrioritySchema>;
export type SocialLink = typeof socialLinks.$inferSelect;
export type InsertSocialLink = z.infer<typeof insertSocialLinkSchema>;
export type DistrictSettings = typeof districtSettings.$inferSelect;
export type Officer = typeof officers.$inferSelect;
export type InsertOfficer = z.infer<typeof insertOfficerSchema>;
export type DistrictOfficer = typeof districtOfficers.$inferSelect;
export type InsertDistrictOfficer = z.infer<typeof insertDistrictOfficerSchema>;
export type Event = typeof events.$inferSelect;
export type InsertEvent = z.infer<typeof insertEventSchema>;
export type Message = typeof messages.$inferSelect;
export type InsertMessage = z.infer<typeof insertMessageSchema>;
export type MessageRecipient = typeof messageRecipients.$inferSelect;
export type InsertMessageRecipient = z.infer<typeof insertMessageRecipientSchema>;
export type ChapterHighlight = typeof chapterHighlights.$inferSelect;
export type InsertChapterHighlight = z.infer<typeof insertChapterHighlightSchema>;
export type VerificationToken = typeof verificationTokens.$inferSelect;
export type InsertVerificationToken = z.infer<typeof insertVerificationTokenSchema>;
export type ChapterMember = typeof chapterMembers.$inferSelect;
export type InsertChapterMember = z.infer<typeof insertChapterMemberSchema>;
export type OfficerPosition = typeof officerPositions.$inferSelect;
export type InsertOfficerPosition = z.infer<typeof insertOfficerPositionSchema>;
export type PortalMessage = typeof portalMessages.$inferSelect;
export type InsertPortalMessage = z.infer<typeof insertPortalMessageSchema>;

export type MessageChannel = "fraternity" | "district" | "chapter";

// Derive the inbox channel from the sender's hierarchy level:
// 1=SEC, 2=Commissioner/Staff -> fraternity; 3=DGM/ADGM -> district; 4=EC, 5=Chapter -> chapter
export function channelFromHierarchyLevel(level: number | null | undefined): MessageChannel {
  if (level != null && level <= 2) return "fraternity";
  if (level === 3) return "district";
  return "chapter";
}

export const MESSAGE_CHANNEL_LABELS: Record<MessageChannel, string> = {
  fraternity: "Fraternity",
  district: "District",
  chapter: "Chapter",
};
export type PortalMessageRecipient = typeof portalMessageRecipients.$inferSelect;
export type InsertPortalMessageRecipient = z.infer<typeof insertPortalMessageRecipientSchema>;
export type RepositoryFile = typeof repositoryFiles.$inferSelect;
export type InsertRepositoryFile = z.infer<typeof insertRepositoryFileSchema>;

export type EventAttendance = typeof eventAttendance.$inferSelect;
export type InsertEventAttendance = z.infer<typeof insertEventAttendanceSchema>;

export type AgcFundraiser = typeof agcFundraisers.$inferSelect;
export type InsertAgcFundraiser = z.infer<typeof insertAgcFundraiserSchema>;
export type AgcContribution = typeof agcContributions.$inferSelect;
export type InsertAgcContribution = z.infer<typeof insertAgcContributionSchema>;
export type AgcScrapedEntry = typeof agcScrapedEntries.$inferSelect;
export type InsertAgcScrapedEntry = z.infer<typeof insertAgcScrapedEntrySchema>;

export type ColonyRoadmapItem = typeof colonyRoadmapItems.$inferSelect;
export type InsertColonyRoadmapItem = z.infer<typeof insertColonyRoadmapItemSchema>;
export type ColonyFile = typeof colonyFiles.$inferSelect;
export type InsertColonyFile = z.infer<typeof insertColonyFileSchema>;
export type ColonyTemplate = typeof colonyTemplates.$inferSelect;
export type InsertColonyTemplate = z.infer<typeof insertColonyTemplateSchema>;
export type ColonyPetition = typeof colonyPetition.$inferSelect;
export type InsertColonyPetition = z.infer<typeof insertColonyPetitionSchema>;

export type ChapterNews = typeof chapterNews.$inferSelect;
export type InsertChapterNews = z.infer<typeof insertChapterNewsSchema>;

// Fraternity media submission destinations + review statuses for Chapter Spotlight posts.
export type MediaDestination = "social_media" | "magazine";
export const MEDIA_DESTINATIONS: MediaDestination[] = ["social_media", "magazine"];
export const MEDIA_DESTINATION_LABELS: Record<MediaDestination, string> = {
  social_media: "Fraternity Social Media",
  magazine: "Caduceus Magazine",
};
export type MediaStatus = "pending" | "approved" | "published" | "declined";
export const MEDIA_STATUSES: MediaStatus[] = ["pending", "approved", "published", "declined"];
export const MEDIA_STATUS_LABELS: Record<MediaStatus, string> = {
  pending: "Pending review",
  approved: "Approved",
  published: "Published",
  declined: "Declined",
};

export type ChapterVote = typeof chapterVotes.$inferSelect;
export type InsertChapterVote = z.infer<typeof insertChapterVoteSchema>;
export type ChapterVoteResponse = typeof chapterVoteResponses.$inferSelect;
export type InsertChapterVoteResponse = z.infer<typeof insertChapterVoteResponseSchema>;

export type TrainingMaterial = typeof trainingMaterials.$inferSelect;
export type InsertTrainingMaterial = z.infer<typeof insertTrainingMaterialSchema>;

export type AlumniSpotlight = typeof alumniSpotlights.$inferSelect;
export type InsertAlumniSpotlight = z.infer<typeof insertAlumniSpotlightSchema>;
export type MentorProfile = typeof mentorProfiles.$inferSelect;
export type InsertMentorProfile = z.infer<typeof insertMentorProfileSchema>;
export type JobPost = typeof jobPosts.$inferSelect;
export type InsertJobPost = z.infer<typeof insertJobPostSchema>;

export type SalesforceCredential = typeof salesforceCredentials.$inferSelect;

// Salesforce org-level Connected App config (set once by admin)
export const salesforceOrgConfig = pgTable("salesforce_org_config", {
  id: serial("id").primaryKey(),
  instanceUrl: text("instance_url").notNull(),
  clientId: text("client_id").notNull(),
  encryptedClientSecret: text("encrypted_client_secret").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});
export type SalesforceOrgConfig = typeof salesforceOrgConfig.$inferSelect;

// =====================================================================
// AI Knowledge Base & Assistant
// =====================================================================
// One row per top-level URL to crawl (resource lists, training pages,
// single files, etc.). Each source expands into many ai_documents.
export const aiSources = pgTable("ai_sources", {
  id: serial("id").primaryKey(),
  url: text("url").notNull().unique(),
  title: text("title").notNull(),
  kind: text("kind").notNull(), // "resource-list" | "video-list" | "file" | "page" | "site-crawl"
  enabled: boolean("enabled").notNull().default(true),
  lastScrapedAt: timestamp("last_scraped_at"),
  lastStatus: text("last_status"), // "ok" | "error" | "pending"
  lastError: text("last_error"),
  documentCount: integer("document_count").notNull().default(0),
  // Per-source config. For site-crawl: { excludePaths: string[], maxPages?: number, requiresAuth?: boolean }.
  config: jsonb("config"),
  createdAt: timestamp("created_at").defaultNow(),
});

// One document = one downloaded file (PDF/DOCX) or one extracted page or
// one transcribed video. Full text lives in `content`; `objectKey` is the
// object-storage path for the raw file (if any).
export const aiDocuments = pgTable("ai_documents", {
  id: serial("id").primaryKey(),
  sourceId: integer("source_id").notNull().references(() => aiSources.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  url: text("url"), // canonical link back to kappasig.net for citations
  kind: text("kind").notNull(), // "pdf" | "docx" | "page" | "video-transcript" | "file"
  content: text("content").notNull(), // extracted plain text
  objectKey: text("object_key"), // raw file in object storage
  metadata: jsonb("metadata"), // {bytes, pages, durationSec, mimeType, etc.}
  createdAt: timestamp("created_at").defaultNow(),
});

// Embedded chunks for semantic search. The `embedding` column uses
// pgvector (1536 dims = OpenAI text-embedding-3-small). Drizzle has no
// first-class vector type yet, so we declare it as text and rely on raw
// SQL for inserts/queries.
export const aiChunks = pgTable("ai_chunks", {
  id: serial("id").primaryKey(),
  documentId: integer("document_id").notNull().references(() => aiDocuments.id, { onDelete: "cascade" }),
  chunkIndex: integer("chunk_index").notNull(),
  content: text("content").notNull(),
  tokenCount: integer("token_count").notNull().default(0),
  // embedding vector(1536) — managed via raw SQL in server/aiKnowledgeBase.ts
  createdAt: timestamp("created_at").defaultNow(),
});

// Chat history per user — keyed by email since auth is email-based OTP.
export const aiChats = pgTable("ai_chats", {
  id: serial("id").primaryKey(),
  userEmail: text("user_email").notNull(),
  title: text("title").notNull().default("New chat"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const aiMessages = pgTable("ai_messages", {
  id: serial("id").primaryKey(),
  chatId: integer("chat_id").notNull().references(() => aiChats.id, { onDelete: "cascade" }),
  role: text("role").notNull(), // "user" | "assistant"
  content: text("content").notNull(),
  // citations: [{ documentId, title, url, snippet }]
  citations: jsonb("citations"),
  // "knowledge" (document KB answer) | "directory" (live kappasig.net lookup).
  // Null for user messages and legacy rows (treated as "knowledge").
  mode: text("mode"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertAiSourceSchema = createInsertSchema(aiSources).omit({ id: true, createdAt: true, lastScrapedAt: true, lastStatus: true, lastError: true, documentCount: true });
export const insertAiDocumentSchema = createInsertSchema(aiDocuments).omit({ id: true, createdAt: true });
export const insertAiChunkSchema = createInsertSchema(aiChunks).omit({ id: true, createdAt: true });
export const insertAiChatSchema = createInsertSchema(aiChats).omit({ id: true, createdAt: true, updatedAt: true });
export const insertAiMessageSchema = createInsertSchema(aiMessages).omit({ id: true, createdAt: true });

export type AiSource = typeof aiSources.$inferSelect;
export type InsertAiSource = z.infer<typeof insertAiSourceSchema>;
export type AiDocument = typeof aiDocuments.$inferSelect;
export type InsertAiDocument = z.infer<typeof insertAiDocumentSchema>;
export type AiChunk = typeof aiChunks.$inferSelect;
export type InsertAiChunk = z.infer<typeof insertAiChunkSchema>;
export type AiChat = typeof aiChats.$inferSelect;
export type InsertAiChat = z.infer<typeof insertAiChatSchema>;
export type AiMessage = typeof aiMessages.$inferSelect;
export type InsertAiMessage = z.infer<typeof insertAiMessageSchema>;

// API Types
export type AnnouncementResponse = Announcement & { chapter?: Chapter };
export type ChapterResponse = Chapter & { socialLinks?: SocialLink[] };
