import { db } from "./db";
import {
  districts,
  commissions,
  commissionMembers,
  chapters,
  users,
  announcements,
  monthlyPriorities,
  socialLinks,
  districtSettings,
  officers,
  districtOfficers,
  events,
  messages,
  messageRecipients,
  chapterHighlights,
  verificationTokens,
  chapterMembers,
  officerPositions,
  portalMessages,
  portalMessageRecipients,
  repositoryFiles,
  salesforceCredentials,
  kappaSigResourceCache,
  salesforceOrgConfig,
  type District,
  type InsertDistrict,
  type Commission,
  type InsertCommission,
  type CommissionMember,
  type InsertCommissionMember,
  type Chapter,
  type InsertChapter,
  type User,
  type InsertUser,
  type Announcement,
  type InsertAnnouncement,
  type MonthlyPriority,
  type InsertMonthlyPriority,
  type SocialLink,
  type InsertSocialLink,
  type DistrictSettings,
  type Officer,
  type InsertOfficer,
  type DistrictOfficer,
  type InsertDistrictOfficer,
  type Event,
  type InsertEvent,
  type Message,
  type InsertMessage,
  type MessageRecipient,
  type InsertMessageRecipient,
  type ChapterHighlight,
  type InsertChapterHighlight,
  type VerificationToken,
  type InsertVerificationToken,
  type ChapterMember,
  type InsertChapterMember,
  type OfficerPosition,
  type InsertOfficerPosition,
  type PortalMessage,
  type InsertPortalMessage,
  type PortalMessageRecipient,
  type InsertPortalMessageRecipient,
  type RepositoryFile,
  type InsertRepositoryFile,
  type AlumniSpotlight,
  type InsertAlumniSpotlight,
  type MentorProfile,
  type InsertMentorProfile,
  type JobPost,
  type InsertJobPost,
  type TrainingMaterial,
  type InsertTrainingMaterial,
  type EventAttendance,
  type InsertEventAttendance,
  type ChapterVote,
  type InsertChapterVote,
  type ChapterVoteResponse,
  type InsertChapterVoteResponse,
  type AgcFundraiser,
  type InsertAgcFundraiser,
  type AgcContribution,
  type InsertAgcContribution,
  agcScrapedEntries,
  type AgcScrapedEntry,
  type InsertAgcScrapedEntry,
  chapterNews,
  type ChapterNews,
  type InsertChapterNews,
  colonyRoadmapItems,
  type ColonyRoadmapItem,
  type InsertColonyRoadmapItem,
  colonyFiles,
  type ColonyFile,
  type InsertColonyFile,
  colonyTemplates,
  type ColonyTemplate,
  type InsertColonyTemplate,
  colonyPetition,
  type ColonyPetition,
  type InsertColonyPetition,
  alumniSpotlights,
  mentorProfiles,
  jobPosts,
  trainingMaterials,
  eventAttendance,
  chapterVotes,
  chapterVoteResponses,
  agcFundraisers,
  agcContributions,
  systemAdmins,
  type SystemAdmin,
  type InsertSystemAdmin,
  type SalesforceCredential,
  type SalesforceOrgConfig,
  type KappaSigResourceCache,
  channelFromHierarchyLevel,
} from "@shared/schema";
import { COLONY_ROADMAP_TEMPLATE } from "@shared/colonyRoadmap";
import { eq, or, desc, and, inArray, isNull, gte, lte, ilike, sql } from "drizzle-orm";

export interface DuplicateChapterGroup {
  key: string; // salesforceId or normalized name
  reason: "salesforceId" | "name";
  chapters: Array<{ id: number; name: string; districtId: number | null; districtName: string | null; salesforceId: string | null; memberCount: number; officerCount: number; eventCount: number }>;
}

export interface DuplicateMemberGroup {
  chapterId: number;
  chapterName: string;
  normalizedName: string;
  canonicalId: number;
  members: Array<{ id: number; name: string; email: string | null; phone: string | null; memberType: string; status: string | null; attendanceCount: number; voteResponseCount: number }>;
}

export type MediaSubmission = ChapterNews & { chapterName: string; districtId: number | null };

export interface IStorage {
  // Districts (multi-district support)
  getDistricts(): Promise<District[]>;
  getDistrict(id: number): Promise<District | undefined>;
  getDistrictBySlug(slug: string): Promise<District | undefined>;
  createDistrict(district: InsertDistrict): Promise<District>;
  updateDistrict(id: number, updates: Partial<InsertDistrict>): Promise<District>;
  deleteDistrict(id: number): Promise<void>;

  // Commissions
  getCommissions(): Promise<Commission[]>;
  getCommission(id: number): Promise<Commission | undefined>;
  getCommissionBySlug(slug: string): Promise<Commission | undefined>;
  createCommission(commission: InsertCommission): Promise<Commission>;
  updateCommission(id: number, updates: Partial<InsertCommission>): Promise<Commission>;
  deleteCommission(id: number): Promise<void>;

  // Commission Members
  getAllCommissionMembers(): Promise<CommissionMember[]>;
  getCommissionMembers(commissionId: number): Promise<CommissionMember[]>;
  getCommissionMembersByOfficer(districtOfficerId: number): Promise<CommissionMember[]>;
  addCommissionMember(member: InsertCommissionMember): Promise<CommissionMember>;
  updateCommissionMember(id: number, updates: Partial<InsertCommissionMember>): Promise<CommissionMember>;
  removeCommissionMember(id: number): Promise<void>;

  // District Settings (legacy - backwards compatibility)
  getDistrictSettings(): Promise<DistrictSettings>;
  updateDistrictSettings(updates: Partial<DistrictSettings>): Promise<DistrictSettings>;

  // Chapters
  getChapters(districtId?: number): Promise<Chapter[]>;
  getChapter(id: number): Promise<Chapter | undefined>;
  createChapter(chapter: InsertChapter): Promise<Chapter>;
  updateChapter(id: number, chapter: Partial<InsertChapter>): Promise<Chapter>;
  deleteChapter(id: number): Promise<void>;

  // Users
  getUsers(): Promise<User[]>;
  getUser(id: number): Promise<User | undefined>;
  getUserByUsername(username: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;
  updateUser(id: number, updates: Partial<User>): Promise<User>;

  // Announcements
  getAnnouncements(options?: { districtId?: number; chapterId?: number; volunteerGroup?: string }): Promise<Announcement[]>;
  createAnnouncement(announcement: InsertAnnouncement): Promise<Announcement>;
  deleteAnnouncement(id: number): Promise<void>;

  // Monthly Priorities
  getMonthlyPriorities(options?: { activeOnly?: boolean }): Promise<MonthlyPriority[]>;
  createMonthlyPriority(priority: InsertMonthlyPriority): Promise<MonthlyPriority>;
  updateMonthlyPriority(id: number, updates: Partial<InsertMonthlyPriority>): Promise<MonthlyPriority | undefined>;
  deleteMonthlyPriority(id: number): Promise<void>;

  // Social Links
  getSocialLinks(chapterId: number): Promise<SocialLink[]>;
  createSocialLink(link: InsertSocialLink): Promise<SocialLink>;
  deleteSocialLink(id: number): Promise<void>;

  // Officers
  getOfficers(chapterId: number): Promise<Officer[]>;
  getAllOfficers(): Promise<Officer[]>;
  findOfficerByPhoneOrEmail(phone: string | null, email: string | null): Promise<Officer | undefined>;
  createOfficer(officer: InsertOfficer): Promise<Officer>;
  updateOfficer(id: number, updates: Partial<InsertOfficer>): Promise<Officer>;
  deleteOfficer(id: number): Promise<void>;

  // District Officers
  getDistrictOfficers(districtId?: number): Promise<DistrictOfficer[]>;
  getDistrictOfficersWithPositions(districtId?: number): Promise<(DistrictOfficer & { positionCode: string; positionName: string | null; positionType: string | null })[]>;
  findDistrictOfficerByPhoneOrEmail(phone: string | null, email: string | null): Promise<DistrictOfficer | undefined>;
  createDistrictOfficer(officer: InsertDistrictOfficer): Promise<DistrictOfficer>;
  updateDistrictOfficer(id: number, updates: Partial<InsertDistrictOfficer>): Promise<DistrictOfficer>;
  deleteDistrictOfficer(id: number): Promise<void>;

  // Events
  getEvents(filters?: { districtId?: number; scope?: string; chapterIds?: number[]; volunteerGroup?: string }): Promise<Event[]>;
  getEvent(id: number): Promise<Event | undefined>;
  createEvent(event: InsertEvent): Promise<Event>;
  updateEvent(id: number, updates: Partial<InsertEvent>): Promise<Event>;
  deleteEvent(id: number): Promise<void>;

  // Messages
  getMessages(): Promise<Message[]>;
  getMessage(id: number): Promise<Message | undefined>;
  createMessage(message: InsertMessage): Promise<Message>;
  updateMessage(id: number, updates: Partial<InsertMessage>): Promise<Message>;
  getMessageRecipients(messageId: number): Promise<MessageRecipient[]>;
  createMessageRecipients(recipients: InsertMessageRecipient[]): Promise<MessageRecipient[]>;
  updateMessageRecipient(id: number, updates: Partial<InsertMessageRecipient>): Promise<MessageRecipient>;

  // Chapter Highlights
  getChapterHighlights(chapterId: number): Promise<ChapterHighlight[]>;
  getAllHighlights(): Promise<ChapterHighlight[]>;
  createChapterHighlight(highlight: InsertChapterHighlight): Promise<ChapterHighlight>;
  deleteChapterHighlight(id: number): Promise<void>;

  // Single officer lookups
  getOfficer(id: number): Promise<Officer | undefined>;
  getDistrictOfficer(id: number): Promise<DistrictOfficer | undefined>;

  // Verification Tokens
  createVerificationToken(token: InsertVerificationToken): Promise<VerificationToken>;
  findValidVerificationToken(email: string, code: string): Promise<VerificationToken | undefined>;
  incrementTokenAttempts(id: number): Promise<void>;
  consumeVerificationToken(id: number): Promise<void>;

  // Chapter Members
  getChapterMembers(chapterId: number, memberType?: string): Promise<ChapterMember[]>;
  getChapterMember(id: number): Promise<ChapterMember | undefined>;
  findChapterMemberByPhoneOrEmail(phone: string | null, email: string | null): Promise<ChapterMember | undefined>;
  findChapterMemberByEmail(chapterId: number, email: string): Promise<ChapterMember | undefined>;
  createChapterMember(member: InsertChapterMember): Promise<ChapterMember>;
  createChapterMembers(members: InsertChapterMember[]): Promise<ChapterMember[]>;
  updateChapterMember(id: number, updates: Partial<InsertChapterMember>): Promise<ChapterMember>;
  updateChapterMemberAgc(id: number, agc: { agcHours: number; agcDollars: number; mhcDollars: number; salesforceContactId?: string | null }): Promise<void>;
  deleteChapterMember(id: number): Promise<void>;
  deleteChapterMembersByType(chapterId: number, memberType: string): Promise<void>;
  findDuplicateChapterMembers(): Promise<DuplicateMemberGroup[]>;
  mergeDuplicateChapterMembers(): Promise<{ groupsMerged: number; membersDeleted: number; attendanceReassigned: number; voteResponsesReassigned: number }>;
  findDuplicateChapters(): Promise<DuplicateChapterGroup[]>;

  // Officer Positions
  getOfficerPositions(type?: string): Promise<OfficerPosition[]>;
  getOfficerPosition(id: number): Promise<OfficerPosition | undefined>;
  createOfficerPosition(position: InsertOfficerPosition): Promise<OfficerPosition>;
  updateOfficerPosition(id: number, updates: Partial<InsertOfficerPosition>): Promise<OfficerPosition>;
  deleteOfficerPosition(id: number): Promise<void>;

  // Portal Messages (in-app messaging)
  getPortalMessages(): Promise<PortalMessage[]>;
  getPortalMessage(id: number): Promise<PortalMessage | undefined>;
  createPortalMessage(message: InsertPortalMessage): Promise<PortalMessage>;
  deletePortalMessage(id: number): Promise<void>;
  
  // Portal Message Recipients
  getPortalMessageRecipients(messageId: number): Promise<PortalMessageRecipient[]>;
  getInboxMessages(recipientEmail: string): Promise<(PortalMessageRecipient & { message: PortalMessage })[]>;
  getUnreadMessageCount(recipientEmail: string): Promise<number>;
  createPortalMessageRecipients(recipients: InsertPortalMessageRecipient[]): Promise<PortalMessageRecipient[]>;
  markMessageAsRead(id: number): Promise<void>;
  markAllMessagesAsRead(recipientEmail: string): Promise<void>;

  // File Repository
  createRepositoryFile(file: InsertRepositoryFile): Promise<RepositoryFile>;
  getRepositoryFiles(): Promise<RepositoryFile[]>;
  getRepositoryFile(id: number): Promise<RepositoryFile | undefined>;
  deleteRepositoryFile(id: number): Promise<void>;
  updateRepositoryFile(id: number, updates: Partial<InsertRepositoryFile>): Promise<RepositoryFile | undefined>;

  // Alumni Spotlights
  getAlumniSpotlights(approvedOnly?: boolean): Promise<AlumniSpotlight[]>;
  getAlumniSpotlight(id: number): Promise<AlumniSpotlight | undefined>;
  createAlumniSpotlight(spotlight: InsertAlumniSpotlight): Promise<AlumniSpotlight>;
  updateAlumniSpotlight(id: number, updates: Partial<InsertAlumniSpotlight>): Promise<AlumniSpotlight>;
  deleteAlumniSpotlight(id: number): Promise<void>;

  // Mentor Profiles
  getMentorProfiles(approvedOnly?: boolean): Promise<MentorProfile[]>;
  getMentorProfile(id: number): Promise<MentorProfile | undefined>;
  createMentorProfile(profile: InsertMentorProfile): Promise<MentorProfile>;
  updateMentorProfile(id: number, updates: Partial<InsertMentorProfile>): Promise<MentorProfile>;
  deleteMentorProfile(id: number): Promise<void>;

  // Job Posts
  getJobPosts(approvedOnly?: boolean): Promise<JobPost[]>;
  getJobPost(id: number): Promise<JobPost | undefined>;
  createJobPost(post: InsertJobPost): Promise<JobPost>;
  updateJobPost(id: number, updates: Partial<InsertJobPost>): Promise<JobPost>;
  deleteJobPost(id: number): Promise<void>;

  // Training Materials
  getTrainingMaterials(): Promise<TrainingMaterial[]>;
  createTrainingMaterial(item: InsertTrainingMaterial): Promise<TrainingMaterial>;
  deleteTrainingMaterial(id: number): Promise<void>;

  // Event Attendance
  getEventAttendance(eventId: number): Promise<(EventAttendance & { memberName: string; memberType: string })[]>;
  checkInMember(data: InsertEventAttendance): Promise<EventAttendance>;
  deleteAttendance(id: number): Promise<void>;
  getAttendanceByEventAndMember(eventId: number, memberId: number): Promise<EventAttendance | undefined>;

  // Chapter Votes
  getChapterVotes(chapterId: number): Promise<ChapterVote[]>;
  getChapterVote(id: number): Promise<ChapterVote | undefined>;
  createChapterVote(data: InsertChapterVote): Promise<ChapterVote>;
  closeChapterVote(id: number): Promise<ChapterVote>;
  deleteChapterVote(id: number): Promise<void>;
  getVoteResponses(voteId: number): Promise<{ votedMemberIds: number[]; yesCount: number; noCount: number; totalVotes: number; optionCounts: Record<string, number> }>;
  castVote(data: InsertChapterVoteResponse): Promise<ChapterVoteResponse>;
  getMemberVote(voteId: number, memberId: number): Promise<ChapterVoteResponse | undefined>;

  // AGC — A Greater Cause
  getAgcFundraisers(chapterId: number): Promise<AgcFundraiser[]>;
  getAgcFundraiser(id: number): Promise<AgcFundraiser | undefined>;
  createAgcFundraiser(data: InsertAgcFundraiser): Promise<AgcFundraiser>;
  updateAgcFundraiser(id: number, updates: Partial<InsertAgcFundraiser>): Promise<AgcFundraiser>;
  deleteAgcFundraiser(id: number): Promise<void>;
  getAgcContributions(fundraiserId: number): Promise<AgcContribution[]>;
  getAgcContribution(id: number): Promise<AgcContribution | undefined>;
  createAgcContribution(data: InsertAgcContribution): Promise<AgcContribution>;
  bulkCreateAgcContributions(rows: InsertAgcContribution[]): Promise<AgcContribution[]>;
  deleteAgcContribution(id: number): Promise<void>;
  getAgcScrapedEntries(chapterId: number): Promise<AgcScrapedEntry[]>;
  replaceAgcScrapedEntries(chapterId: number, rows: InsertAgcScrapedEntry[]): Promise<void>;

  // Colony Roadmap
  getOrSeedColonyRoadmapItems(chapterId: number): Promise<ColonyRoadmapItem[]>;
  getColonyRoadmapItem(id: number): Promise<ColonyRoadmapItem | undefined>;
  updateColonyRoadmapItem(id: number, updates: Partial<InsertColonyRoadmapItem>): Promise<ColonyRoadmapItem>;
  getColonyFiles(chapterId: number): Promise<ColonyFile[]>;
  getColonyFile(id: number): Promise<ColonyFile | undefined>;
  createColonyFile(data: InsertColonyFile): Promise<ColonyFile>;
  getColonyTemplates(): Promise<ColonyTemplate[]>;
  getColonyTemplate(id: number): Promise<ColonyTemplate | undefined>;
  createColonyTemplate(data: InsertColonyTemplate): Promise<ColonyTemplate>;
  deleteColonyTemplate(id: number): Promise<void>;
  deleteColonyFile(id: number): Promise<void>;
  getColonyPetition(chapterId: number): Promise<ColonyPetition | undefined>;
  upsertColonyPetition(chapterId: number, data: Partial<InsertColonyPetition>): Promise<ColonyPetition>;

  getChapterNews(chapterId: number): Promise<ChapterNews[]>;
  getChapterNewsItem(id: number): Promise<ChapterNews | undefined>;
  createChapterNews(data: InsertChapterNews): Promise<ChapterNews>;
  updateChapterNews(id: number, updates: Partial<InsertChapterNews>): Promise<ChapterNews>;
  deleteChapterNews(id: number): Promise<void>;
  submitChapterNewsToMedia(id: number, destinations: string[], submittedBy: string): Promise<ChapterNews>;
  reviewChapterNewsMedia(id: number, updates: { status: string; reviewNote: string | null; reviewedBy: string }): Promise<ChapterNews>;
  getMediaSubmissions(): Promise<MediaSubmission[]>;
  getCommunicationsCommissionMemberEmails(): Promise<string[]>;

  // System Admins
  getSystemAdmins(): Promise<SystemAdmin[]>;
  getSystemAdminEmails(): Promise<string[]>;
  addSystemAdmin(admin: InsertSystemAdmin): Promise<SystemAdmin>;
  removeSystemAdmin(id: number): Promise<void>;
  isSystemAdminEmail(email: string): Promise<boolean>;

  // KappaSig scraped-content cache (resources, training videos)
  getKappaSigResourceCache(cacheKey: string): Promise<KappaSigResourceCache | null>;
  setKappaSigResourceCache(cacheKey: string, data: any): Promise<KappaSigResourceCache>;
}

export class DatabaseStorage implements IStorage {
  // Districts (multi-district support)
  async getDistricts(): Promise<District[]> {
    return await db.select().from(districts).orderBy(districts.name);
  }

  async getDistrict(id: number): Promise<District | undefined> {
    const [district] = await db.select().from(districts).where(eq(districts.id, id));
    return district;
  }

  async getDistrictBySlug(slug: string): Promise<District | undefined> {
    const [district] = await db.select().from(districts).where(eq(districts.slug, slug));
    return district;
  }

  async createDistrict(district: InsertDistrict): Promise<District> {
    const [newDistrict] = await db.insert(districts).values(district).returning();
    return newDistrict;
  }

  async updateDistrict(id: number, updates: Partial<InsertDistrict>): Promise<District> {
    const [updated] = await db.update(districts).set(updates).where(eq(districts.id, id)).returning();
    return updated;
  }

  async deleteDistrict(id: number): Promise<void> {
    await db.delete(districts).where(eq(districts.id, id));
  }

  // Commissions
  async getCommissions(): Promise<Commission[]> {
    return await db.select().from(commissions).orderBy(commissions.name);
  }

  async getCommission(id: number): Promise<Commission | undefined> {
    const [commission] = await db.select().from(commissions).where(eq(commissions.id, id));
    return commission;
  }

  async getCommissionBySlug(slug: string): Promise<Commission | undefined> {
    const [commission] = await db.select().from(commissions).where(eq(commissions.slug, slug));
    return commission;
  }

  async createCommission(commission: InsertCommission): Promise<Commission> {
    const [newCommission] = await db.insert(commissions).values(commission).returning();
    return newCommission;
  }

  async updateCommission(id: number, updates: Partial<InsertCommission>): Promise<Commission> {
    const [updated] = await db.update(commissions).set(updates).where(eq(commissions.id, id)).returning();
    return updated;
  }

  async deleteCommission(id: number): Promise<void> {
    await db.delete(commissionMembers).where(eq(commissionMembers.commissionId, id));
    await db.delete(commissions).where(eq(commissions.id, id));
  }

  // Commission Members
  async getAllCommissionMembers(): Promise<CommissionMember[]> {
    return db.select().from(commissionMembers);
  }

  async getCommissionMembers(commissionId: number): Promise<CommissionMember[]> {
    return db.select().from(commissionMembers).where(eq(commissionMembers.commissionId, commissionId));
  }

  async getCommissionMembersByOfficer(districtOfficerId: number): Promise<CommissionMember[]> {
    return db.select().from(commissionMembers).where(eq(commissionMembers.districtOfficerId, districtOfficerId));
  }

  async addCommissionMember(member: InsertCommissionMember): Promise<CommissionMember> {
    const [created] = await db.insert(commissionMembers).values(member).returning();
    return created;
  }

  async updateCommissionMember(id: number, updates: Partial<InsertCommissionMember>): Promise<CommissionMember> {
    const [updated] = await db.update(commissionMembers).set(updates).where(eq(commissionMembers.id, id)).returning();
    return updated;
  }

  async removeCommissionMember(id: number): Promise<void> {
    await db.delete(commissionMembers).where(eq(commissionMembers.id, id));
  }

  // District Settings (legacy - backwards compatibility)
  async getDistrictSettings(): Promise<DistrictSettings> {
    const [settings] = await db.select().from(districtSettings).where(eq(districtSettings.id, 1));
    if (!settings) {
      const [newSettings] = await db.insert(districtSettings).values({ name: "Default District" }).returning();
      return newSettings;
    }
    return settings;
  }

  async updateDistrictSettings(updates: Partial<DistrictSettings>): Promise<DistrictSettings> {
    await this.getDistrictSettings();
    const [updated] = await db
      .update(districtSettings)
      .set(updates)
      .where(eq(districtSettings.id, 1))
      .returning();
    return updated;
  }

  // Chapters
  async getChapters(districtId?: number): Promise<Chapter[]> {
    // Explicit projection to keep `face_data` JSONB out of the list response —
    // the cached snapshot can be tens of KB per chapter and is only needed on
    // the dedicated FACE endpoint. `face_data_fetched_at` is small and useful
    // for "last refreshed" timestamps, so we keep it.
    const cols = {
      id: chapters.id,
      districtId: chapters.districtId,
      name: chapters.name,
      description: chapters.description,
      googleCalendarId: chapters.googleCalendarId,
      meetingLink: chapters.meetingLink,
      iCalUrl: chapters.iCalUrl,
      salesforceId: chapters.salesforceId,
      faceDataFetchedAt: chapters.faceDataFetchedAt,
    };
    if (districtId) {
      return (await db.select(cols).from(chapters).where(eq(chapters.districtId, districtId)).orderBy(chapters.id)) as Chapter[];
    }
    return (await db.select(cols).from(chapters).orderBy(chapters.id)) as Chapter[];
  }

  async getChapter(id: number): Promise<Chapter | undefined> {
    const [chapter] = await db.select().from(chapters).where(eq(chapters.id, id));
    return chapter;
  }

  async createChapter(chapter: InsertChapter): Promise<Chapter> {
    const [newChapter] = await db.insert(chapters).values(chapter).returning();
    return newChapter;
  }

  async updateChapter(id: number, updates: Partial<InsertChapter>): Promise<Chapter> {
    const [updated] = await db
      .update(chapters)
      .set(updates)
      .where(eq(chapters.id, id))
      .returning();
    return updated;
  }

  async deleteChapter(id: number): Promise<void> {
    await db.delete(chapters).where(eq(chapters.id, id));
  }

  // Users
  async getUsers(): Promise<User[]> {
      return await db.select().from(users);
  }

  async getUser(id: number): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.username, username));
    return user;
  }

  async createUser(user: InsertUser): Promise<User> {
    const [newUser] = await db.insert(users).values(user).returning();
    return newUser;
  }

  async updateUser(id: number, updates: Partial<User>): Promise<User> {
      const [updated] = await db.update(users).set(updates).where(eq(users.id, id)).returning();
      return updated;
  }

  // Announcements
  async getAnnouncements(options?: { districtId?: number; chapterId?: number; volunteerGroup?: string }): Promise<Announcement[]> {
    const conditions = [];
    
    if (options?.districtId) {
      // District feed also includes fraternity-wide (global) announcements.
      conditions.push(or(eq(announcements.districtId, options.districtId), eq(announcements.isGlobal, true)));
    }
    
    if (options?.volunteerGroup) {
      conditions.push(eq(announcements.volunteerGroup, options.volunteerGroup));
    } else if (options?.chapterId) {
      // Chapter feed includes chapter-specific, district-wide (null chapter), and fraternity-wide announcements.
      conditions.push(or(eq(announcements.chapterId, options.chapterId), isNull(announcements.chapterId), eq(announcements.isGlobal, true)));
    }
    
    if (conditions.length > 0) {
      return await db.select().from(announcements).where(and(...conditions)).orderBy(desc(announcements.createdAt));
    }
    return await db.select().from(announcements).orderBy(desc(announcements.createdAt));
  }

  async createAnnouncement(announcement: InsertAnnouncement): Promise<Announcement> {
    const [newAnnouncement] = await db.insert(announcements).values(announcement).returning();
    return newAnnouncement;
  }

  async deleteAnnouncement(id: number): Promise<void> {
    await db.delete(announcements).where(eq(announcements.id, id));
  }

  // Monthly Priorities
  async getMonthlyPriorities(options?: { activeOnly?: boolean }): Promise<MonthlyPriority[]> {
    const query = db.select().from(monthlyPriorities);
    if (options?.activeOnly) {
      return await query.where(eq(monthlyPriorities.isActive, true))
        .orderBy(monthlyPriorities.sortOrder, desc(monthlyPriorities.createdAt));
    }
    return await query.orderBy(monthlyPriorities.sortOrder, desc(monthlyPriorities.createdAt));
  }

  async createMonthlyPriority(priority: InsertMonthlyPriority): Promise<MonthlyPriority> {
    const [created] = await db.insert(monthlyPriorities).values(priority).returning();
    return created;
  }

  async updateMonthlyPriority(id: number, updates: Partial<InsertMonthlyPriority>): Promise<MonthlyPriority | undefined> {
    const [updated] = await db.update(monthlyPriorities).set(updates).where(eq(monthlyPriorities.id, id)).returning();
    return updated;
  }

  async deleteMonthlyPriority(id: number): Promise<void> {
    await db.delete(monthlyPriorities).where(eq(monthlyPriorities.id, id));
  }

  // Social Links
  async getSocialLinks(chapterId: number): Promise<SocialLink[]> {
    return await db.select().from(socialLinks).where(eq(socialLinks.chapterId, chapterId));
  }

  async createSocialLink(link: InsertSocialLink): Promise<SocialLink> {
    const [newLink] = await db.insert(socialLinks).values(link).returning();
    return newLink;
  }

  async deleteSocialLink(id: number): Promise<void> {
    await db.delete(socialLinks).where(eq(socialLinks.id, id));
  }

  // Officers
  async getOfficers(chapterId: number): Promise<Officer[]> {
    return await db.select().from(officers).where(eq(officers.chapterId, chapterId));
  }

  async getAllOfficers(): Promise<Officer[]> {
    return await db.select().from(officers);
  }

  async findOfficerByPhoneOrEmail(phone: string | null, email: string | null): Promise<Officer | undefined> {
    const conditions = [];
    if (phone && phone.trim()) {
      // Compare normalized phone numbers (digits only)
      conditions.push(sql`REGEXP_REPLACE(${officers.phone}, '[^0-9]', '', 'g') = ${phone.trim()}`);
    }
    if (email && email.trim()) {
      // Case-insensitive email comparison
      conditions.push(sql`LOWER(${officers.email}) = LOWER(${email.trim()})`);
    }
    if (conditions.length === 0) return undefined;
    
    const [found] = await db.select().from(officers).where(or(...conditions));
    return found;
  }

  async createOfficer(officer: InsertOfficer): Promise<Officer> {
    const [newOfficer] = await db.insert(officers).values(officer).returning();
    return newOfficer;
  }

  async updateOfficer(id: number, updates: Partial<InsertOfficer>): Promise<Officer> {
    const [updated] = await db.update(officers).set(updates).where(eq(officers.id, id)).returning();
    return updated;
  }

  async deleteOfficer(id: number): Promise<void> {
    await db.delete(officers).where(eq(officers.id, id));
  }

  // District Officers
  async getDistrictOfficers(districtId?: number): Promise<DistrictOfficer[]> {
    if (districtId) {
      return await db.select().from(districtOfficers).where(eq(districtOfficers.districtId, districtId));
    }
    return await db.select().from(districtOfficers);
  }

  async getDistrictOfficersWithPositions(districtId?: number): Promise<(DistrictOfficer & { positionCode: string; positionName: string | null; positionType: string | null })[]> {
    let query = db
      .select({
        id: districtOfficers.id,
        districtId: districtOfficers.districtId,
        name: districtOfficers.name,
        position: districtOfficers.position,
        additionalPositions: districtOfficers.additionalPositions,
        districtRole: districtOfficers.districtRole,
        phone: districtOfficers.phone,
        email: districtOfficers.email,
        canAccessSettings: districtOfficers.canAccessSettings,
        positionCode: districtOfficers.position,
        positionName: officerPositions.name,
        positionType: officerPositions.type,
      })
      .from(districtOfficers)
      .leftJoin(officerPositions, eq(districtOfficers.position, officerPositions.code));
    
    if (districtId) {
      return await query.where(eq(districtOfficers.districtId, districtId));
    }
    return await query;
  }

  async findDistrictOfficerByPhoneOrEmail(phone: string | null, email: string | null): Promise<DistrictOfficer | undefined> {
    const conditions = [];
    if (phone && phone.trim()) {
      // Compare normalized phone numbers (digits only)
      conditions.push(sql`REGEXP_REPLACE(${districtOfficers.phone}, '[^0-9]', '', 'g') = ${phone.trim()}`);
    }
    if (email && email.trim()) {
      // Case-insensitive email comparison
      conditions.push(sql`LOWER(${districtOfficers.email}) = LOWER(${email.trim()})`);
    }
    if (conditions.length === 0) return undefined;
    
    const [found] = await db.select().from(districtOfficers).where(or(...conditions));
    return found;
  }

  async createDistrictOfficer(officer: InsertDistrictOfficer): Promise<DistrictOfficer> {
    const [newOfficer] = await db.insert(districtOfficers).values(officer).returning();
    return newOfficer;
  }

  async updateDistrictOfficer(id: number, updates: Partial<InsertDistrictOfficer>): Promise<DistrictOfficer> {
    const [updated] = await db.update(districtOfficers).set(updates).where(eq(districtOfficers.id, id)).returning();
    return updated;
  }

  async deleteDistrictOfficer(id: number): Promise<void> {
    await db.delete(districtOfficers).where(eq(districtOfficers.id, id));
  }

  // Events
  async getEvents(filters?: { districtId?: number; scope?: string; chapterIds?: number[]; volunteerGroup?: string }): Promise<Event[]> {
    const conditions = [];
    
    // Filter by volunteer group - volunteer group events are isolated
    if (filters?.volunteerGroup) {
      conditions.push(eq(events.volunteerGroup, filters.volunteerGroup));
      
      // Also filter by district if provided
      if (filters?.districtId) {
        conditions.push(eq(events.districtId, filters.districtId));
      }
      
      return await db
        .select()
        .from(events)
        .where(and(...conditions))
        .orderBy(events.startDate);
    }
    
    // For district scope only - show only district-level (Fraternity Calendar) events
    if (filters?.scope === "district") {
      if (filters?.districtId) {
        return await db
          .select()
          .from(events)
          .where(and(
            eq(events.districtId, filters.districtId),
            eq(events.scope, "district")
          ))
          .orderBy(events.startDate);
      }
      return await db
        .select()
        .from(events)
        .where(eq(events.scope, "district"))
        .orderBy(events.startDate);
    }
    
    // For chapter scope - include chapter events AND district events (Fraternity Calendar shows on all)
    if (filters?.scope === "chapter" && filters?.chapterIds?.length) {
      const chapterCondition = and(
        eq(events.scope, "chapter"),
        inArray(events.chapterId, filters.chapterIds)
      );
      
      // Include both: chapter-specific events AND district-scope events (Fraternity Calendar)
      if (filters?.districtId) {
        return await db
          .select()
          .from(events)
          .where(and(
            eq(events.districtId, filters.districtId),
            or(
              eq(events.scope, "district"),
              chapterCondition
            )
          ))
          .orderBy(events.startDate);
      }
      
      return await db
        .select()
        .from(events)
        .where(or(eq(events.scope, "district"), chapterCondition))
        .orderBy(events.startDate);
    }
    
    // When chapterIds provided without explicit scope, include both district and chapter events
    if (filters?.chapterIds?.length) {
      const chapterCondition = and(
        eq(events.scope, "chapter"),
        inArray(events.chapterId, filters.chapterIds)
      );
      
      if (filters?.districtId) {
        return await db
          .select()
          .from(events)
          .where(and(
            eq(events.districtId, filters.districtId),
            or(eq(events.scope, "district"), chapterCondition)
          ))
          .orderBy(events.startDate);
      }
      
      return await db
        .select()
        .from(events)
        .where(or(eq(events.scope, "district"), chapterCondition))
        .orderBy(events.startDate);
    }
    
    // Default: filter by district if provided, return all non-volunteer events
    if (filters?.districtId) {
      return await db
        .select()
        .from(events)
        .where(and(
          eq(events.districtId, filters.districtId),
          or(
            eq(events.scope, "district"),
            eq(events.scope, "chapter")
          )
        ))
        .orderBy(events.startDate);
    }

    // No filters - return all events except volunteer group events
    return await db
      .select()
      .from(events)
      .where(or(
        eq(events.scope, "district"),
        eq(events.scope, "chapter")
      ))
      .orderBy(events.startDate);
  }

  async getEvent(id: number): Promise<Event | undefined> {
    const [event] = await db.select().from(events).where(eq(events.id, id));
    return event;
  }

  async createEvent(event: InsertEvent): Promise<Event> {
    const [newEvent] = await db.insert(events).values(event).returning();
    return newEvent;
  }

  async updateEvent(id: number, updates: Partial<InsertEvent>): Promise<Event> {
    const [updated] = await db
      .update(events)
      .set(updates)
      .where(eq(events.id, id))
      .returning();
    return updated;
  }

  async deleteEvent(id: number): Promise<void> {
    await db.delete(events).where(eq(events.id, id));
  }

  // Messages
  async getMessages(): Promise<Message[]> {
    return await db.select().from(messages).orderBy(desc(messages.createdAt));
  }

  async getMessage(id: number): Promise<Message | undefined> {
    const [message] = await db.select().from(messages).where(eq(messages.id, id));
    return message;
  }

  async createMessage(message: InsertMessage): Promise<Message> {
    const [newMessage] = await db.insert(messages).values(message).returning();
    return newMessage;
  }

  async updateMessage(id: number, updates: Partial<InsertMessage>): Promise<Message> {
    const [updated] = await db
      .update(messages)
      .set(updates)
      .where(eq(messages.id, id))
      .returning();
    return updated;
  }

  async getMessageRecipients(messageId: number): Promise<MessageRecipient[]> {
    return await db.select().from(messageRecipients).where(eq(messageRecipients.messageId, messageId));
  }

  async createMessageRecipients(recipients: InsertMessageRecipient[]): Promise<MessageRecipient[]> {
    if (recipients.length === 0) return [];
    return await db.insert(messageRecipients).values(recipients).returning();
  }

  async updateMessageRecipient(id: number, updates: Partial<InsertMessageRecipient>): Promise<MessageRecipient> {
    const [updated] = await db
      .update(messageRecipients)
      .set(updates)
      .where(eq(messageRecipients.id, id))
      .returning();
    return updated;
  }

  // Chapter Highlights
  async getChapterHighlights(chapterId: number): Promise<ChapterHighlight[]> {
    return await db
      .select()
      .from(chapterHighlights)
      .where(eq(chapterHighlights.chapterId, chapterId))
      .orderBy(desc(chapterHighlights.createdAt));
  }

  async getAllHighlights(): Promise<ChapterHighlight[]> {
    return await db
      .select()
      .from(chapterHighlights)
      .orderBy(desc(chapterHighlights.createdAt));
  }

  async createChapterHighlight(highlight: InsertChapterHighlight): Promise<ChapterHighlight> {
    const [newHighlight] = await db.insert(chapterHighlights).values(highlight).returning();
    return newHighlight;
  }

  async deleteChapterHighlight(id: number): Promise<void> {
    await db.delete(chapterHighlights).where(eq(chapterHighlights.id, id));
  }

  // Single officer lookups
  async getOfficer(id: number): Promise<Officer | undefined> {
    const [officer] = await db.select().from(officers).where(eq(officers.id, id));
    return officer;
  }

  async getDistrictOfficer(id: number): Promise<DistrictOfficer | undefined> {
    const [officer] = await db.select().from(districtOfficers).where(eq(districtOfficers.id, id));
    return officer;
  }

  // Verification Tokens
  async createVerificationToken(token: InsertVerificationToken): Promise<VerificationToken> {
    const [newToken] = await db.insert(verificationTokens).values(token).returning();
    return newToken;
  }

  async findValidVerificationToken(email: string, code: string): Promise<VerificationToken | undefined> {
    const [token] = await db
      .select()
      .from(verificationTokens)
      .where(
        and(
          sql`LOWER(${verificationTokens.email}) = LOWER(${email})`,
          eq(verificationTokens.code, code),
          gte(verificationTokens.expiresAt, new Date()),
          isNull(verificationTokens.consumedAt)
        )
      )
      .orderBy(desc(verificationTokens.createdAt))
      .limit(1);
    return token;
  }

  async incrementTokenAttempts(id: number): Promise<void> {
    await db
      .update(verificationTokens)
      .set({ attemptCount: sql`${verificationTokens.attemptCount} + 1` })
      .where(eq(verificationTokens.id, id));
  }

  async consumeVerificationToken(id: number): Promise<void> {
    await db
      .update(verificationTokens)
      .set({ consumedAt: new Date() })
      .where(eq(verificationTokens.id, id));
  }

  // Chapter Members
  async getChapterMembers(chapterId: number, memberType?: string): Promise<ChapterMember[]> {
    if (memberType) {
      return await db
        .select()
        .from(chapterMembers)
        .where(and(eq(chapterMembers.chapterId, chapterId), eq(chapterMembers.memberType, memberType)))
        .orderBy(chapterMembers.name);
    }
    return await db
      .select()
      .from(chapterMembers)
      .where(eq(chapterMembers.chapterId, chapterId))
      .orderBy(chapterMembers.name);
  }

  async getChapterMember(id: number): Promise<ChapterMember | undefined> {
    const [member] = await db
      .select()
      .from(chapterMembers)
      .where(eq(chapterMembers.id, id));
    return member;
  }

  async findChapterMemberByPhoneOrEmail(phone: string | null, email: string | null): Promise<ChapterMember | undefined> {
    const conditions = [];
    if (phone && phone.trim()) {
      conditions.push(sql`REGEXP_REPLACE(${chapterMembers.phone}, '[^0-9]', '', 'g') = ${phone.trim()}`);
    }
    if (email && email.trim()) {
      conditions.push(sql`LOWER(${chapterMembers.email}) = LOWER(${email.trim()})`);
    }
    if (conditions.length === 0) return undefined;
    
    const [found] = await db.select().from(chapterMembers).where(or(...conditions));
    return found;
  }

  async findChapterMemberByEmail(chapterId: number, email: string): Promise<ChapterMember | undefined> {
    const [found] = await db.select().from(chapterMembers)
      .where(and(eq(chapterMembers.chapterId, chapterId), sql`LOWER(${chapterMembers.email}) = LOWER(${email.trim()})`));
    return found;
  }

  async createChapterMember(member: InsertChapterMember): Promise<ChapterMember> {
    const [newMember] = await db.insert(chapterMembers).values(member).returning();
    return newMember;
  }

  async createChapterMembers(members: InsertChapterMember[]): Promise<ChapterMember[]> {
    if (members.length === 0) return [];
    return await db.insert(chapterMembers).values(members).returning();
  }

  async updateChapterMember(id: number, updates: Partial<InsertChapterMember>): Promise<ChapterMember> {
    const [updated] = await db
      .update(chapterMembers)
      .set(updates)
      .where(eq(chapterMembers.id, id))
      .returning();
    return updated;
  }

  async updateChapterMemberAgc(
    id: number,
    agc: { agcHours: number; agcDollars: number; mhcDollars: number; salesforceContactId?: string | null },
  ): Promise<void> {
    const set: Record<string, unknown> = {
      agcHours: agc.agcHours,
      agcDollars: agc.agcDollars,
      mhcDollars: agc.mhcDollars,
      agcDataFetchedAt: new Date(),
    };
    if (agc.salesforceContactId) set.salesforceContactId = agc.salesforceContactId;
    await db.update(chapterMembers).set(set).where(eq(chapterMembers.id, id));
  }

  /**
   * Find a stored kappasig.net credential usable to scrape a chapter's data.
   * Members have no credentials of their own, so the auto-refresh path borrows
   * one: prefer an officer of the chapter's district, then fall back to ANY
   * stored credential (any valid kappasig login can read the AGC directory,
   * same as FACE scraping). Returns null when nobody has saved credentials.
   */
  async findSalesforceCredentialForChapter(chapterId: number): Promise<SalesforceCredential | null> {
    const chapter = await this.getChapter(chapterId);
    if (!chapter) return null;
    const emails: string[] = [];
    if (chapter.districtId) {
      const officers = await this.getDistrictOfficers(chapter.districtId);
      for (const o of officers) if (o.email) emails.push(o.email.toLowerCase());
    }
    for (const email of Array.from(new Set(emails))) {
      const cred = await this.getSalesforceCredentials(email);
      if (cred) return cred;
    }
    const [anyCred] = await db.select().from(salesforceCredentials).limit(1);
    return anyCred || null;
  }

  async deleteChapterMember(id: number): Promise<void> {
    await db.delete(chapterMembers).where(eq(chapterMembers.id, id));
  }

  async deleteChapterMembersByType(chapterId: number, memberType: string): Promise<void> {
    await db
      .delete(chapterMembers)
      .where(and(eq(chapterMembers.chapterId, chapterId), eq(chapterMembers.memberType, memberType)));
  }

  /**
   * Find groups of duplicate chapter members (same chapter + normalized name).
   * Normalization: lowercase, collapse whitespace, strip surrounding punctuation.
   * Returns one group per duplicate set with the canonical (preferred) row first.
   */
  async findDuplicateChapterMembers(): Promise<DuplicateMemberGroup[]> {
    const allMembers = await db.select().from(chapterMembers);
    const allChapters = await db.select().from(chapters);
    const chapterName = new Map(allChapters.map(c => [c.id, c.name]));

    const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

    // Group by chapterId + normalized name
    const groups = new Map<string, ChapterMember[]>();
    for (const m of allMembers) {
      const key = `${m.chapterId}::${norm(m.name)}`;
      const arr = groups.get(key) || [];
      arr.push(m);
      groups.set(key, arr);
    }

    const dupGroups = Array.from(groups.entries()).filter(([, arr]) => arr.length > 1);
    if (dupGroups.length === 0) return [];

    // Per-member attendance and vote-response counts
    const allDupIds = dupGroups.flatMap(([, arr]) => arr.map(m => m.id));
    const attCountRows = await db
      .select({ id: eventAttendance.chapterMemberId, c: sql<number>`count(*)::int` })
      .from(eventAttendance)
      .where(inArray(eventAttendance.chapterMemberId, allDupIds))
      .groupBy(eventAttendance.chapterMemberId);
    const voteCountRows = await db
      .select({ id: chapterVoteResponses.chapterMemberId, c: sql<number>`count(*)::int` })
      .from(chapterVoteResponses)
      .where(inArray(chapterVoteResponses.chapterMemberId, allDupIds))
      .groupBy(chapterVoteResponses.chapterMemberId);
    const attCount = new Map(attCountRows.map(r => [r.id, Number(r.c)]));
    const voteCount = new Map(voteCountRows.map(r => [r.id, Number(r.c)]));

    // Pick canonical: prefer (has email, has phone, has activity, lowest id).
    const score = (m: ChapterMember): number => {
      let s = 0;
      if (m.email) s += 1000;
      if (m.phone) s += 500;
      s += (attCount.get(m.id) || 0) * 10;
      s += (voteCount.get(m.id) || 0) * 10;
      s -= m.id; // older id wins ties
      return s;
    };

    return dupGroups.map(([key, arr]) => {
      const sorted = [...arr].sort((a, b) => score(b) - score(a));
      const canonical = sorted[0];
      const normalizedName = key.split("::")[1] || canonical.name.toLowerCase();
      return {
        chapterId: canonical.chapterId,
        chapterName: chapterName.get(canonical.chapterId) || `Chapter ${canonical.chapterId}`,
        normalizedName,
        canonicalId: canonical.id,
        members: sorted.map(m => ({
          id: m.id,
          name: m.name,
          email: m.email,
          phone: m.phone,
          memberType: m.memberType,
          status: m.status,
          attendanceCount: attCount.get(m.id) || 0,
          voteResponseCount: voteCount.get(m.id) || 0,
        })),
      };
    }).sort((a, b) => a.chapterName.localeCompare(b.chapterName) || a.normalizedName.localeCompare(b.normalizedName));
  }

  async mergeDuplicateChapterMembers(): Promise<{ groupsMerged: number; membersDeleted: number; attendanceReassigned: number; voteResponsesReassigned: number }> {
    const groups = await this.findDuplicateChapterMembers();
    let groupsMerged = 0;
    let membersDeleted = 0;
    let attendanceReassigned = 0;
    let voteResponsesReassigned = 0;

    for (const group of groups) {
      const canonicalId = group.canonicalId;
      const dupIds = group.members.filter(m => m.id !== canonicalId).map(m => m.id);
      if (dupIds.length === 0) continue;

      // Fill in missing fields on the canonical row from the duplicates.
      const [canonical] = await db.select().from(chapterMembers).where(eq(chapterMembers.id, canonicalId));
      if (!canonical) continue;
      const dups = await db.select().from(chapterMembers).where(inArray(chapterMembers.id, dupIds));
      const patch: Partial<InsertChapterMember> = {};
      if (!canonical.email) {
        const withEmail = dups.find(d => d.email);
        if (withEmail) patch.email = withEmail.email;
      }
      if (!canonical.phone) {
        const withPhone = dups.find(d => d.phone);
        if (withPhone) patch.phone = withPhone.phone;
      }
      if (!canonical.status) {
        const withStatus = dups.find(d => d.status);
        if (withStatus) patch.status = withStatus.status;
      }
      if (Object.keys(patch).length > 0) {
        await db.update(chapterMembers).set(patch).where(eq(chapterMembers.id, canonicalId));
      }

      // Reassign event_attendance: drop rows that would collide with an
      // existing canonical attendance for the same event, then repoint the rest.
      const existingAtt = await db
        .select({ eventId: eventAttendance.eventId })
        .from(eventAttendance)
        .where(eq(eventAttendance.chapterMemberId, canonicalId));
      const canonicalEventIds = new Set(existingAtt.map(r => r.eventId));
      if (canonicalEventIds.size > 0) {
        await db
          .delete(eventAttendance)
          .where(and(
            inArray(eventAttendance.chapterMemberId, dupIds),
            inArray(eventAttendance.eventId, Array.from(canonicalEventIds)),
          ));
      }
      const reassignedAtt = await db
        .update(eventAttendance)
        .set({ chapterMemberId: canonicalId })
        .where(inArray(eventAttendance.chapterMemberId, dupIds))
        .returning({ id: eventAttendance.id });
      attendanceReassigned += reassignedAtt.length;

      // Same for chapter_vote_responses.
      const existingVotes = await db
        .select({ voteId: chapterVoteResponses.voteId })
        .from(chapterVoteResponses)
        .where(eq(chapterVoteResponses.chapterMemberId, canonicalId));
      const canonicalVoteIds = new Set(existingVotes.map(r => r.voteId));
      if (canonicalVoteIds.size > 0) {
        await db
          .delete(chapterVoteResponses)
          .where(and(
            inArray(chapterVoteResponses.chapterMemberId, dupIds),
            inArray(chapterVoteResponses.voteId, Array.from(canonicalVoteIds)),
          ));
      }
      const reassignedVotes = await db
        .update(chapterVoteResponses)
        .set({ chapterMemberId: canonicalId })
        .where(inArray(chapterVoteResponses.chapterMemberId, dupIds))
        .returning({ id: chapterVoteResponses.id });
      voteResponsesReassigned += reassignedVotes.length;

      // Delete the duplicate member rows.
      const deleted = await db
        .delete(chapterMembers)
        .where(inArray(chapterMembers.id, dupIds))
        .returning({ id: chapterMembers.id });
      membersDeleted += deleted.length;
      groupsMerged += 1;
    }

    return { groupsMerged, membersDeleted, attendanceReassigned, voteResponsesReassigned };
  }

  /**
   * Find chapters that look like duplicates of each other. Grouped by
   * salesforceId (when present) and by normalized name within the same
   * district. Returns counts of related rows so admins can pick which one
   * to keep and delete the other manually.
   */
  async findDuplicateChapters(): Promise<DuplicateChapterGroup[]> {
    const allChapters = await db.select().from(chapters);
    const allDistricts = await db.select().from(districts);
    const districtName = new Map(allDistricts.map(d => [d.id, d.name]));

    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "").trim();

    // Group by salesforceId (only when set + valid-looking).
    const bySf = new Map<string, Chapter[]>();
    for (const c of allChapters) {
      const sf = (c.salesforceId || "").trim();
      if (!sf) continue;
      const arr = bySf.get(sf) || [];
      arr.push(c);
      bySf.set(sf, arr);
    }

    // Group by district+normalized name.
    const byName = new Map<string, Chapter[]>();
    for (const c of allChapters) {
      const key = `${c.districtId ?? "null"}::${norm(c.name)}`;
      const arr = byName.get(key) || [];
      arr.push(c);
      byName.set(key, arr);
    }

    type Raw = { key: string; reason: "salesforceId" | "name"; chapters: Chapter[] };
    const raw: Raw[] = [];
    const seenSets = new Set<string>();
    const dedupKey = (cs: Chapter[]) => cs.map(c => c.id).sort((a, b) => a - b).join(",");

    for (const [sf, arr] of bySf) {
      if (arr.length > 1) {
        const k = dedupKey(arr);
        if (!seenSets.has(k)) {
          seenSets.add(k);
          raw.push({ key: sf, reason: "salesforceId", chapters: arr });
        }
      }
    }
    for (const [k2, arr] of byName) {
      if (arr.length > 1) {
        const k = dedupKey(arr);
        if (!seenSets.has(k)) {
          seenSets.add(k);
          raw.push({ key: k2.split("::")[1] || k2, reason: "name", chapters: arr });
        }
      }
    }

    if (raw.length === 0) return [];

    // Per-chapter counts of related rows so the user can tell which one
    // is the populated one.
    const allDupChapterIds = raw.flatMap(g => g.chapters.map(c => c.id));
    const memRows = await db
      .select({ id: chapterMembers.chapterId, c: sql<number>`count(*)::int` })
      .from(chapterMembers)
      .where(inArray(chapterMembers.chapterId, allDupChapterIds))
      .groupBy(chapterMembers.chapterId);
    const offRows = await db
      .select({ id: officers.chapterId, c: sql<number>`count(*)::int` })
      .from(officers)
      .where(inArray(officers.chapterId, allDupChapterIds))
      .groupBy(officers.chapterId);
    const evRows = await db
      .select({ id: events.chapterId, c: sql<number>`count(*)::int` })
      .from(events)
      .where(inArray(events.chapterId, allDupChapterIds))
      .groupBy(events.chapterId);
    const memCount = new Map(memRows.map(r => [r.id, Number(r.c)]));
    const offCount = new Map(offRows.map(r => [r.id, Number(r.c)]));
    const evCount = new Map(evRows.filter(r => r.id != null).map(r => [r.id as number, Number(r.c)]));

    return raw.map<DuplicateChapterGroup>(g => ({
      key: g.key,
      reason: g.reason,
      chapters: g.chapters
        .map(c => ({
          id: c.id,
          name: c.name,
          districtId: c.districtId,
          districtName: c.districtId ? districtName.get(c.districtId) || null : null,
          salesforceId: c.salesforceId,
          memberCount: memCount.get(c.id) || 0,
          officerCount: offCount.get(c.id) || 0,
          eventCount: evCount.get(c.id) || 0,
        }))
        // Most-populated first, then lowest id, so the obvious "keep this" row is on top.
        .sort((a, b) =>
          (b.memberCount + b.officerCount + b.eventCount) - (a.memberCount + a.officerCount + a.eventCount)
          || a.id - b.id),
    }));
  }

  // Officer Positions
  async getOfficerPositions(type?: string): Promise<OfficerPosition[]> {
    if (type) {
      return await db
        .select()
        .from(officerPositions)
        .where(eq(officerPositions.type, type))
        .orderBy(officerPositions.sortOrder, officerPositions.code);
    }
    return await db
      .select()
      .from(officerPositions)
      .orderBy(officerPositions.type, officerPositions.sortOrder, officerPositions.code);
  }

  async getOfficerPosition(id: number): Promise<OfficerPosition | undefined> {
    const [position] = await db
      .select()
      .from(officerPositions)
      .where(eq(officerPositions.id, id));
    return position;
  }

  async createOfficerPosition(position: InsertOfficerPosition): Promise<OfficerPosition> {
    const [newPosition] = await db.insert(officerPositions).values(position).returning();
    return newPosition;
  }

  async updateOfficerPosition(id: number, updates: Partial<InsertOfficerPosition>): Promise<OfficerPosition> {
    const [updated] = await db
      .update(officerPositions)
      .set(updates)
      .where(eq(officerPositions.id, id))
      .returning();
    return updated;
  }

  async deleteOfficerPosition(id: number): Promise<void> {
    await db.delete(officerPositions).where(eq(officerPositions.id, id));
  }

  // Portal Messages (in-app messaging)
  async getPortalMessages(): Promise<PortalMessage[]> {
    return await db
      .select()
      .from(portalMessages)
      .orderBy(desc(portalMessages.createdAt));
  }

  async getPortalMessage(id: number): Promise<PortalMessage | undefined> {
    const [message] = await db
      .select()
      .from(portalMessages)
      .where(eq(portalMessages.id, id));
    return message;
  }

  async createPortalMessage(message: InsertPortalMessage): Promise<PortalMessage> {
    // Channel always reflects the sender's role tier. Accept an explicit value
    // only if it's a valid channel; otherwise derive from the hierarchy level.
    const validChannels = ["fraternity", "district", "chapter"];
    const channel = (message.channel && validChannels.includes(message.channel))
      ? message.channel
      : channelFromHierarchyLevel(message.senderHierarchyLevel);
    const [newMessage] = await db.insert(portalMessages).values({ ...message, channel }).returning();
    return newMessage;
  }

  async deletePortalMessage(id: number): Promise<void> {
    await db.delete(portalMessageRecipients).where(eq(portalMessageRecipients.messageId, id));
    await db.delete(portalMessages).where(eq(portalMessages.id, id));
  }

  // Portal Message Recipients
  async getPortalMessageRecipients(messageId: number): Promise<PortalMessageRecipient[]> {
    return await db
      .select()
      .from(portalMessageRecipients)
      .where(eq(portalMessageRecipients.messageId, messageId));
  }

  async getInboxMessages(recipientEmail: string): Promise<(PortalMessageRecipient & { message: PortalMessage })[]> {
    const results = await db
      .select({
        id: portalMessageRecipients.id,
        messageId: portalMessageRecipients.messageId,
        recipientEmail: portalMessageRecipients.recipientEmail,
        recipientName: portalMessageRecipients.recipientName,
        recipientPosition: portalMessageRecipients.recipientPosition,
        recipientHierarchyLevel: portalMessageRecipients.recipientHierarchyLevel,
        isRead: portalMessageRecipients.isRead,
        readAt: portalMessageRecipients.readAt,
        createdAt: portalMessageRecipients.createdAt,
        message: portalMessages,
      })
      .from(portalMessageRecipients)
      .innerJoin(portalMessages, eq(portalMessageRecipients.messageId, portalMessages.id))
      .where(eq(portalMessageRecipients.recipientEmail, recipientEmail.toLowerCase()))
      .orderBy(desc(portalMessages.createdAt));
    
    return results.map(r => ({
      ...r,
      message: r.message,
    }));
  }

  async getUnreadMessageCount(recipientEmail: string): Promise<number> {
    const [result] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(portalMessageRecipients)
      .where(
        and(
          eq(portalMessageRecipients.recipientEmail, recipientEmail.toLowerCase()),
          eq(portalMessageRecipients.isRead, false)
        )
      );
    return result?.count ?? 0;
  }

  async createPortalMessageRecipients(recipients: InsertPortalMessageRecipient[]): Promise<PortalMessageRecipient[]> {
    if (recipients.length === 0) return [];
    return await db.insert(portalMessageRecipients).values(recipients).returning();
  }

  async markMessageAsRead(id: number): Promise<void> {
    await db
      .update(portalMessageRecipients)
      .set({ isRead: true, readAt: new Date() })
      .where(eq(portalMessageRecipients.id, id));
  }

  async markAllMessagesAsRead(recipientEmail: string): Promise<void> {
    await db
      .update(portalMessageRecipients)
      .set({ isRead: true, readAt: new Date() })
      .where(
        and(
          eq(portalMessageRecipients.recipientEmail, recipientEmail.toLowerCase()),
          eq(portalMessageRecipients.isRead, false)
        )
      );
  }

  async createRepositoryFile(file: InsertRepositoryFile): Promise<RepositoryFile> {
    const [result] = await db.insert(repositoryFiles).values(file).returning();
    return result;
  }

  async getRepositoryFiles(): Promise<RepositoryFile[]> {
    return db.select().from(repositoryFiles).orderBy(desc(repositoryFiles.createdAt));
  }

  async getRepositoryFile(id: number): Promise<RepositoryFile | undefined> {
    const [result] = await db.select().from(repositoryFiles).where(eq(repositoryFiles.id, id));
    return result;
  }

  async deleteRepositoryFile(id: number): Promise<void> {
    await db.delete(repositoryFiles).where(eq(repositoryFiles.id, id));
  }

  async updateRepositoryFile(id: number, updates: Partial<InsertRepositoryFile>): Promise<RepositoryFile | undefined> {
    const [result] = await db.update(repositoryFiles).set(updates).where(eq(repositoryFiles.id, id)).returning();
    return result;
  }

  async getAlumniSpotlights(approvedOnly = true): Promise<AlumniSpotlight[]> {
    if (approvedOnly) {
      return db.select().from(alumniSpotlights).where(eq(alumniSpotlights.isApproved, true)).orderBy(desc(alumniSpotlights.createdAt));
    }
    return db.select().from(alumniSpotlights).orderBy(desc(alumniSpotlights.createdAt));
  }

  async getAlumniSpotlight(id: number): Promise<AlumniSpotlight | undefined> {
    const [result] = await db.select().from(alumniSpotlights).where(eq(alumniSpotlights.id, id));
    return result;
  }

  async createAlumniSpotlight(spotlight: InsertAlumniSpotlight): Promise<AlumniSpotlight> {
    const [result] = await db.insert(alumniSpotlights).values(spotlight).returning();
    return result;
  }

  async updateAlumniSpotlight(id: number, updates: Partial<InsertAlumniSpotlight>): Promise<AlumniSpotlight> {
    const [result] = await db.update(alumniSpotlights).set(updates).where(eq(alumniSpotlights.id, id)).returning();
    return result;
  }

  async deleteAlumniSpotlight(id: number): Promise<void> {
    await db.delete(alumniSpotlights).where(eq(alumniSpotlights.id, id));
  }

  async getMentorProfiles(approvedOnly = true): Promise<MentorProfile[]> {
    if (approvedOnly) {
      return db.select().from(mentorProfiles).where(eq(mentorProfiles.isApproved, true)).orderBy(desc(mentorProfiles.createdAt));
    }
    return db.select().from(mentorProfiles).orderBy(desc(mentorProfiles.createdAt));
  }

  async getMentorProfile(id: number): Promise<MentorProfile | undefined> {
    const [result] = await db.select().from(mentorProfiles).where(eq(mentorProfiles.id, id));
    return result;
  }

  async createMentorProfile(profile: InsertMentorProfile): Promise<MentorProfile> {
    const [result] = await db.insert(mentorProfiles).values(profile).returning();
    return result;
  }

  async updateMentorProfile(id: number, updates: Partial<InsertMentorProfile>): Promise<MentorProfile> {
    const [result] = await db.update(mentorProfiles).set(updates).where(eq(mentorProfiles.id, id)).returning();
    return result;
  }

  async deleteMentorProfile(id: number): Promise<void> {
    await db.delete(mentorProfiles).where(eq(mentorProfiles.id, id));
  }

  async getJobPosts(approvedOnly = true): Promise<JobPost[]> {
    if (approvedOnly) {
      return db.select().from(jobPosts).where(eq(jobPosts.isApproved, true)).orderBy(desc(jobPosts.createdAt));
    }
    return db.select().from(jobPosts).orderBy(desc(jobPosts.createdAt));
  }

  async getJobPost(id: number): Promise<JobPost | undefined> {
    const [result] = await db.select().from(jobPosts).where(eq(jobPosts.id, id));
    return result;
  }

  async createJobPost(post: InsertJobPost): Promise<JobPost> {
    const [result] = await db.insert(jobPosts).values(post).returning();
    return result;
  }

  async updateJobPost(id: number, updates: Partial<InsertJobPost>): Promise<JobPost> {
    const [result] = await db.update(jobPosts).set(updates).where(eq(jobPosts.id, id)).returning();
    return result;
  }

  async deleteJobPost(id: number): Promise<void> {
    await db.delete(jobPosts).where(eq(jobPosts.id, id));
  }

  async getTrainingMaterials(): Promise<TrainingMaterial[]> {
    return await db.select().from(trainingMaterials).orderBy(desc(trainingMaterials.createdAt));
  }

  async createTrainingMaterial(item: InsertTrainingMaterial): Promise<TrainingMaterial> {
    const [result] = await db.insert(trainingMaterials).values(item).returning();
    return result;
  }

  async deleteTrainingMaterial(id: number): Promise<void> {
    await db.delete(trainingMaterials).where(eq(trainingMaterials.id, id));
  }

  async getEventAttendance(eventId: number): Promise<(EventAttendance & { memberName: string; memberType: string })[]> {
    const results = await db
      .select({
        id: eventAttendance.id,
        eventId: eventAttendance.eventId,
        chapterMemberId: eventAttendance.chapterMemberId,
        checkedInAt: eventAttendance.checkedInAt,
        checkedInBy: eventAttendance.checkedInBy,
        memberName: chapterMembers.name,
        memberType: chapterMembers.memberType,
      })
      .from(eventAttendance)
      .innerJoin(chapterMembers, eq(eventAttendance.chapterMemberId, chapterMembers.id))
      .where(eq(eventAttendance.eventId, eventId))
      .orderBy(desc(eventAttendance.checkedInAt));
    return results;
  }

  async checkInMember(data: InsertEventAttendance): Promise<EventAttendance> {
    const [result] = await db.insert(eventAttendance).values(data).returning();
    return result;
  }

  async deleteAttendance(id: number): Promise<void> {
    await db.delete(eventAttendance).where(eq(eventAttendance.id, id));
  }

  async getAttendanceByEventAndMember(eventId: number, memberId: number): Promise<EventAttendance | undefined> {
    const [result] = await db
      .select()
      .from(eventAttendance)
      .where(and(eq(eventAttendance.eventId, eventId), eq(eventAttendance.chapterMemberId, memberId)));
    return result;
  }

  async getChapterVotes(chapterId: number): Promise<ChapterVote[]> {
    return db.select().from(chapterVotes).where(eq(chapterVotes.chapterId, chapterId)).orderBy(desc(chapterVotes.createdAt));
  }

  async getChapterVote(id: number): Promise<ChapterVote | undefined> {
    const [result] = await db.select().from(chapterVotes).where(eq(chapterVotes.id, id));
    return result;
  }

  async createChapterVote(data: InsertChapterVote): Promise<ChapterVote> {
    const [result] = await db.insert(chapterVotes).values(data).returning();
    return result;
  }

  async closeChapterVote(id: number): Promise<ChapterVote> {
    const [result] = await db.update(chapterVotes).set({ isActive: false }).where(eq(chapterVotes.id, id)).returning();
    return result;
  }

  async deleteChapterVote(id: number): Promise<void> {
    await db.delete(chapterVoteResponses).where(eq(chapterVoteResponses.voteId, id));
    await db.delete(chapterVotes).where(eq(chapterVotes.id, id));
  }

  async getVoteResponses(voteId: number): Promise<{ votedMemberIds: number[]; yesCount: number; noCount: number; totalVotes: number; optionCounts: Record<string, number> }> {
    const results = await db
      .select({
        chapterMemberId: chapterVoteResponses.chapterMemberId,
        vote: chapterVoteResponses.vote,
      })
      .from(chapterVoteResponses)
      .where(eq(chapterVoteResponses.voteId, voteId));
    const votedMemberIds = results.map(r => r.chapterMemberId);
    const yesCount = results.filter(r => r.vote === "yes").length;
    const noCount = results.filter(r => r.vote === "no").length;
    const optionCounts: Record<string, number> = {};
    for (const r of results) {
      optionCounts[r.vote] = (optionCounts[r.vote] || 0) + 1;
    }
    return { votedMemberIds, yesCount, noCount, totalVotes: results.length, optionCounts };
  }

  async castVote(data: InsertChapterVoteResponse): Promise<ChapterVoteResponse> {
    const [result] = await db.insert(chapterVoteResponses).values(data).returning();
    return result;
  }

  async getMemberVote(voteId: number, memberId: number): Promise<ChapterVoteResponse | undefined> {
    const [result] = await db
      .select()
      .from(chapterVoteResponses)
      .where(and(eq(chapterVoteResponses.voteId, voteId), eq(chapterVoteResponses.chapterMemberId, memberId)));
    return result;
  }

  // AGC — A Greater Cause
  async getAgcFundraisers(chapterId: number): Promise<AgcFundraiser[]> {
    return db.select().from(agcFundraisers).where(eq(agcFundraisers.chapterId, chapterId)).orderBy(desc(agcFundraisers.createdAt));
  }

  async getAgcFundraiser(id: number): Promise<AgcFundraiser | undefined> {
    const [row] = await db.select().from(agcFundraisers).where(eq(agcFundraisers.id, id));
    return row;
  }

  async createAgcFundraiser(data: InsertAgcFundraiser): Promise<AgcFundraiser> {
    const [row] = await db.insert(agcFundraisers).values(data).returning();
    return row;
  }

  async updateAgcFundraiser(id: number, updates: Partial<InsertAgcFundraiser>): Promise<AgcFundraiser> {
    const [row] = await db.update(agcFundraisers).set(updates).where(eq(agcFundraisers.id, id)).returning();
    return row;
  }

  async deleteAgcFundraiser(id: number): Promise<void> {
    await db.delete(agcContributions).where(eq(agcContributions.fundraiserId, id));
    await db.delete(agcFundraisers).where(eq(agcFundraisers.id, id));
  }

  async getAgcContributions(fundraiserId: number): Promise<AgcContribution[]> {
    return db.select().from(agcContributions).where(eq(agcContributions.fundraiserId, fundraiserId)).orderBy(desc(agcContributions.createdAt));
  }

  async getAgcContribution(id: number): Promise<AgcContribution | undefined> {
    const [row] = await db.select().from(agcContributions).where(eq(agcContributions.id, id));
    return row;
  }

  async createAgcContribution(data: InsertAgcContribution): Promise<AgcContribution> {
    const [row] = await db.insert(agcContributions).values(data).returning();
    return row;
  }

  async bulkCreateAgcContributions(rows: InsertAgcContribution[]): Promise<AgcContribution[]> {
    if (rows.length === 0) return [];
    return db.insert(agcContributions).values(rows).returning();
  }

  async deleteAgcContribution(id: number): Promise<void> {
    await db.delete(agcContributions).where(eq(agcContributions.id, id));
  }

  async getAgcScrapedEntries(chapterId: number): Promise<AgcScrapedEntry[]> {
    // Stable scrape order; the route re-sorts chronologically by parsed date.
    return db.select().from(agcScrapedEntries).where(eq(agcScrapedEntries.chapterId, chapterId)).orderBy(agcScrapedEntries.id);
  }

  // Replace a chapter's scraped AGC entries wholesale: the kappasig.net related
  // list is the source of truth, so each refresh drops the old rows and inserts
  // the freshly-scraped ones in one transaction.
  async replaceAgcScrapedEntries(chapterId: number, rows: InsertAgcScrapedEntry[]): Promise<void> {
    await db.transaction(async (tx) => {
      await tx.delete(agcScrapedEntries).where(eq(agcScrapedEntries.chapterId, chapterId));
      if (rows.length) await tx.insert(agcScrapedEntries).values(rows);
    });
  }

  // ---- Colony Roadmap ----
  async getOrSeedColonyRoadmapItems(chapterId: number): Promise<ColonyRoadmapItem[]> {
    const existing = await db.select().from(colonyRoadmapItems)
      .where(eq(colonyRoadmapItems.chapterId, chapterId))
      .orderBy(colonyRoadmapItems.sortOrder, colonyRoadmapItems.id);
    if (existing.length > 0) return existing;
    // Seed from the shared template the first time the roadmap is opened.
    const seed = COLONY_ROADMAP_TEMPLATE.map((item, idx) => ({
      chapterId,
      category: item.category,
      title: item.title,
      description: item.description,
      isComplete: false,
      sortOrder: idx,
    }));
    if (seed.length === 0) return [];
    // Idempotent: a unique (chapter_id, sort_order) index means a concurrent
    // first-open can't duplicate the checklist — the loser's rows are skipped.
    await db.insert(colonyRoadmapItems).values(seed).onConflictDoNothing();
    return db.select().from(colonyRoadmapItems)
      .where(eq(colonyRoadmapItems.chapterId, chapterId))
      .orderBy(colonyRoadmapItems.sortOrder, colonyRoadmapItems.id);
  }

  async getColonyRoadmapItem(id: number): Promise<ColonyRoadmapItem | undefined> {
    const [row] = await db.select().from(colonyRoadmapItems).where(eq(colonyRoadmapItems.id, id));
    return row;
  }

  async updateColonyRoadmapItem(id: number, updates: Partial<InsertColonyRoadmapItem>): Promise<ColonyRoadmapItem> {
    const [row] = await db.update(colonyRoadmapItems).set(updates).where(eq(colonyRoadmapItems.id, id)).returning();
    return row;
  }

  async getColonyFiles(chapterId: number): Promise<ColonyFile[]> {
    return db.select().from(colonyFiles)
      .where(eq(colonyFiles.chapterId, chapterId))
      .orderBy(desc(colonyFiles.uploadedAt));
  }

  async getColonyFile(id: number): Promise<ColonyFile | undefined> {
    const [row] = await db.select().from(colonyFiles).where(eq(colonyFiles.id, id));
    return row;
  }

  async createColonyFile(data: InsertColonyFile): Promise<ColonyFile> {
    const [row] = await db.insert(colonyFiles).values(data).returning();
    return row;
  }

  async deleteColonyFile(id: number): Promise<void> {
    await db.delete(colonyFiles).where(eq(colonyFiles.id, id));
  }

  async getColonyTemplates(): Promise<ColonyTemplate[]> {
    return db.select().from(colonyTemplates)
      .orderBy(colonyTemplates.operationalProgram, desc(colonyTemplates.uploadedAt));
  }

  async getColonyTemplate(id: number): Promise<ColonyTemplate | undefined> {
    const [row] = await db.select().from(colonyTemplates).where(eq(colonyTemplates.id, id));
    return row;
  }

  async createColonyTemplate(data: InsertColonyTemplate): Promise<ColonyTemplate> {
    const [row] = await db.insert(colonyTemplates).values(data).returning();
    return row;
  }

  async deleteColonyTemplate(id: number): Promise<void> {
    await db.delete(colonyTemplates).where(eq(colonyTemplates.id, id));
  }

  async getColonyPetition(chapterId: number): Promise<ColonyPetition | undefined> {
    const [row] = await db.select().from(colonyPetition).where(eq(colonyPetition.chapterId, chapterId));
    return row;
  }

  async upsertColonyPetition(chapterId: number, data: Partial<InsertColonyPetition>): Promise<ColonyPetition> {
    const existing = await this.getColonyPetition(chapterId);
    if (existing) {
      const [row] = await db.update(colonyPetition)
        .set({ ...data, chapterId, updatedAt: new Date() })
        .where(eq(colonyPetition.chapterId, chapterId))
        .returning();
      return row;
    }
    const [row] = await db.insert(colonyPetition)
      .values({ ...data, chapterId } as InsertColonyPetition)
      .returning();
    return row;
  }

  async getChapterNews(chapterId: number): Promise<ChapterNews[]> {
    return db.select().from(chapterNews)
      .where(eq(chapterNews.chapterId, chapterId))
      .orderBy(desc(chapterNews.isFeatured), desc(chapterNews.createdAt));
  }

  async getChapterNewsItem(id: number): Promise<ChapterNews | undefined> {
    const [row] = await db.select().from(chapterNews).where(eq(chapterNews.id, id));
    return row;
  }

  async createChapterNews(data: InsertChapterNews): Promise<ChapterNews> {
    const [row] = await db.insert(chapterNews).values(data).returning();
    return row;
  }

  async updateChapterNews(id: number, updates: Partial<InsertChapterNews>): Promise<ChapterNews> {
    const [row] = await db.update(chapterNews).set(updates).where(eq(chapterNews.id, id)).returning();
    return row;
  }

  async deleteChapterNews(id: number): Promise<void> {
    await db.delete(chapterNews).where(eq(chapterNews.id, id));
  }

  async submitChapterNewsToMedia(id: number, destinations: string[], submittedBy: string): Promise<ChapterNews> {
    const [row] = await db.update(chapterNews).set({
      submittedForMedia: true,
      mediaDestinations: destinations,
      mediaSubmittedBy: submittedBy,
      mediaSubmittedAt: new Date(),
      mediaStatus: "pending",
      // Clear any prior review when (re)submitting.
      mediaReviewNote: null,
      mediaReviewedBy: null,
      mediaReviewedAt: null,
    }).where(eq(chapterNews.id, id)).returning();
    return row;
  }

  async reviewChapterNewsMedia(id: number, updates: { status: string; reviewNote: string | null; reviewedBy: string }): Promise<ChapterNews> {
    const [row] = await db.update(chapterNews).set({
      mediaStatus: updates.status,
      mediaReviewNote: updates.reviewNote,
      mediaReviewedBy: updates.reviewedBy,
      mediaReviewedAt: new Date(),
    }).where(eq(chapterNews.id, id)).returning();
    return row;
  }

  async getMediaSubmissions(): Promise<MediaSubmission[]> {
    const rows = await db.select({
      news: chapterNews,
      chapterName: chapters.name,
      districtId: chapters.districtId,
    }).from(chapterNews)
      .innerJoin(chapters, eq(chapterNews.chapterId, chapters.id))
      .where(eq(chapterNews.submittedForMedia, true))
      .orderBy(desc(chapterNews.mediaSubmittedAt));
    return rows.map(r => ({ ...r.news, chapterName: r.chapterName, districtId: r.districtId }));
  }

  async getCommunicationsCommissionMemberEmails(): Promise<string[]> {
    const rows = await db.select({ email: districtOfficers.email })
      .from(commissionMembers)
      .innerJoin(commissions, eq(commissionMembers.commissionId, commissions.id))
      .innerJoin(districtOfficers, eq(commissionMembers.districtOfficerId, districtOfficers.id))
      .where(eq(commissions.isCommunications, true));
    return rows.map(r => r.email).filter((e): e is string => !!e);
  }

  // System Admins
  async getSystemAdmins(): Promise<SystemAdmin[]> {
    return await db.select().from(systemAdmins).orderBy(systemAdmins.email);
  }

  async getSystemAdminEmails(): Promise<string[]> {
    const admins = await db.select({ email: systemAdmins.email }).from(systemAdmins);
    return admins.map(a => a.email.toLowerCase());
  }

  async addSystemAdmin(admin: InsertSystemAdmin): Promise<SystemAdmin> {
    const [result] = await db.insert(systemAdmins).values({ ...admin, email: admin.email.toLowerCase() }).returning();
    return result;
  }

  async removeSystemAdmin(id: number): Promise<void> {
    await db.delete(systemAdmins).where(eq(systemAdmins.id, id));
  }

  async isSystemAdminEmail(email: string): Promise<boolean> {
    const [result] = await db.select().from(systemAdmins).where(eq(systemAdmins.email, email.toLowerCase()));
    return !!result;
  }

  // Salesforce Credentials
  async saveSalesforceCredentials(officerEmail: string, username: string, encryptedPassword: string): Promise<SalesforceCredential> {
    const [result] = await db
      .insert(salesforceCredentials)
      .values({ officerEmail: officerEmail.toLowerCase(), username, encryptedPassword })
      .onConflictDoUpdate({
        target: salesforceCredentials.officerEmail,
        set: { username, encryptedPassword },
      })
      .returning();
    return result;
  }

  async getSalesforceCredentials(officerEmail: string): Promise<SalesforceCredential | null> {
    const [result] = await db
      .select()
      .from(salesforceCredentials)
      .where(eq(salesforceCredentials.officerEmail, officerEmail.toLowerCase()));
    return result || null;
  }

  async deleteSalesforceCredentials(officerEmail: string): Promise<void> {
    await db.delete(salesforceCredentials).where(eq(salesforceCredentials.officerEmail, officerEmail.toLowerCase()));
  }

  async getKappaSigResourceCache(cacheKey: string): Promise<KappaSigResourceCache | null> {
    const [result] = await db
      .select()
      .from(kappaSigResourceCache)
      .where(eq(kappaSigResourceCache.cacheKey, cacheKey));
    return result || null;
  }

  async setKappaSigResourceCache(cacheKey: string, data: any): Promise<KappaSigResourceCache> {
    const [result] = await db
      .insert(kappaSigResourceCache)
      .values({ cacheKey, data, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: kappaSigResourceCache.cacheKey,
        set: { data, updatedAt: new Date() },
      })
      .returning();
    return result;
  }

  async updateChapterSalesforceId(chapterId: number, salesforceId: string | null): Promise<void> {
    await db.update(chapters).set({ salesforceId }).where(eq(chapters.id, chapterId));
  }

  async updateDistrictSalesforceId(districtId: number, salesforceId: string | null): Promise<void> {
    await db.update(districts).set({ salesforceId }).where(eq(districts.id, districtId));
  }

  // Salesforce Org Config (admin-managed Connected App settings)
  async saveSalesforceOrgConfig(instanceUrl: string, clientId: string, encryptedClientSecret: string): Promise<SalesforceOrgConfig> {
    await db.delete(salesforceOrgConfig);
    const [result] = await db
      .insert(salesforceOrgConfig)
      .values({ instanceUrl, clientId, encryptedClientSecret })
      .returning();
    return result;
  }

  async getSalesforceOrgConfig(): Promise<SalesforceOrgConfig | null> {
    const [result] = await db.select().from(salesforceOrgConfig);
    return result || null;
  }

  async deleteSalesforceOrgConfig(): Promise<void> {
    await db.delete(salesforceOrgConfig);
  }
}

export const storage = new DatabaseStorage();
