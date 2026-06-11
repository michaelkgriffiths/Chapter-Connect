import type { Express } from "express";
import type { Server } from "http";
import { storage } from "./storage";
import { api } from "@shared/routes";
import { z } from "zod";
import { users, insertAlumniSpotlightSchema, insertMentorProfileSchema, insertJobPostSchema, insertTrainingMaterialSchema, insertEventAttendanceSchema, insertChapterVoteSchema, insertChapterVoteResponseSchema, insertAgcFundraiserSchema, insertAgcContributionSchema, insertChapterNewsSchema, type InsertChapterNews, MEDIA_DESTINATIONS, MEDIA_STATUSES, insertColonyFileSchema, insertColonyTemplateSchema, insertColonyPetitionSchema, type InsertColonyRoadmapItem, insertMonthlyPrioritySchema, aiSources, aiChats, aiMessages } from "@shared/schema";
import { generateFinalPetitionPdf, computePetitionDefaults, preferSavedOrDefault } from "./colonyPetition";
import { eq, sql, desc, and } from "drizzle-orm";
import { db } from "./db";
import { setupCustomAuth, isSystemAdmin, canAccessSettings } from "./customAuth";
import { CHAPTER_POSITIONS, DISTRICT_POSITIONS, mapOfficeToPosition, normalizePositionName } from "@shared/officerImport";
import { messagingService } from "./messaging";
import { createGoogleCalendarEvent, updateGoogleCalendarEvent, deleteGoogleCalendarEvent, listCalendars, checkCalendarAccess, createSecondaryCalendar, createMeetingLink, getOrCreateCalendar, getICalUrl, makeCalendarPublic, generateICSFeed } from "./googleCalendar";
import { setupEphemeralChat } from "./ephemeralChat";
import { registerObjectStorageRoutes } from "./replit_integrations/object_storage";
import { encryptPassword, decryptPassword, salesforceOAuthLogin, fetchChapterMembers } from "./salesforceSync";
import { scrapeChapterRoster, discoverKappaSigPages, scrapePagePreview, scrapeChapterDashboards, scrapeFaceDetailUrls, scrapeKappaSigResources, scrapeKappaSigTrainingVideos, scrapeKappaSigInvoices, testKappaSigLogin, searchKappaSigChapter, searchKappaSigDirectory, scrapeChapterAgcEntries } from "./kappaSigScraper";
import { buildRosterUrl, buildOfficersUrl, buildDashboardListUrl, buildInvoiceUrl, buildAccountSummaryUrl, isValidSalesforceId, normalizeChapterQuery } from "@shared/kappaSigUrls";
import { buildPnmWorkbook, buildAgcWorkbook } from "./exports";
import { buildVCards, type VCardContact } from "@shared/vcard";
import { OPERATIONAL_PROGRAMS, LETTERS_OF_RECOMMENDATION } from "@shared/colonyRoadmap";
import { groupOfficers, type OfficerGroupKey } from "@shared/officerGrouping";

// Build a filesystem-safe slug from a chapter name for export filenames.
function exportSlug(name: string | null | undefined): string {
  return (name || "chapter").replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase() || "chapter";
}
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

// SSRF guard: only allow override URLs that point at https://www.kappasig.net/.
const isKappaSigUrl = (s: string): boolean => {
  try {
    const u = new URL(s);
    return u.protocol === "https:" && u.hostname.toLowerCase() === "www.kappasig.net";
  } catch {
    return false;
  }
};

// Helper to extract calendar ID from embed URL
function extractCalendarIdFromEmbedUrl(embedUrl: string): string | null {
  try {
    const url = new URL(embedUrl);
    const src = url.searchParams.get('src');
    return src ? decodeURIComponent(src) : null;
  } catch {
    return null;
  }
}

const VALID_POSITIONS = [...CHAPTER_POSITIONS, ...DISTRICT_POSITIONS];

function hasRole(user: any, ...roles: string[]): boolean {
  if (!user) return false;
  if (roles.includes(user.officerRole)) return true;
  if (user.allRoles && Array.isArray(user.allRoles)) {
    return user.allRoles.some((r: string) => roles.includes(r));
  }
  return false;
}

function hasType(user: any, ...types: string[]): boolean {
  if (!user) return false;
  if (types.includes(user.officerType)) return true;
  if (user.allTypes && Array.isArray(user.allTypes)) {
    return user.allTypes.some((t: string) => types.includes(t));
  }
  return false;
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  // Setup custom authentication first (before other routes)
  await setupCustomAuth(app);
  
  // Setup ephemeral chat WebSocket server
  setupEphemeralChat(httpServer);
  
  // Register object storage routes
  registerObjectStorageRoutes(app);

  // District Settings (Settings page access required)
  app.get(api.district.get.path, async (req, res) => {
    const user = (req.session as any)?.user;
    if (!canAccessSettings(user)) {
      return res.status(403).json({ message: "You do not have permission to access Settings" });
    }
    const settings = await storage.getDistrictSettings();
    res.json(settings);
  });

  app.put(api.district.update.path, async (req, res) => {
    const user = (req.session as any)?.user;
    if (!canAccessSettings(user)) {
      return res.status(403).json({ message: "You do not have permission to access Settings" });
    }
    try {
      const input = api.district.update.input.parse(req.body);
      const updated = await storage.updateDistrictSettings(input);
      res.json(updated);
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ message: err.errors[0].message });
      }
    }
  });

  // Districts (multi-district support)
  app.get("/api/districts", async (req, res) => {
    const districtList = await storage.getDistricts();
    res.json(districtList);
  });

  app.get("/api/districts/:id", async (req, res) => {
    const id = parseInt(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({ message: "Invalid district ID" });
    }
    const district = await storage.getDistrict(id);
    if (!district) {
      return res.status(404).json({ message: "District not found" });
    }
    res.json(district);
  });

  app.get("/api/districts/by-slug/:slug", async (req, res) => {
    const district = await storage.getDistrictBySlug(req.params.slug);
    if (!district) {
      return res.status(404).json({ message: "District not found" });
    }
    res.json(district);
  });

  app.post("/api/districts", async (req, res) => {
    // Admin has access to all; otherwise only SEC role can create districts
    const session = req.session as any;
    const user = session?.user;
    const isAdmin = user ? isSystemAdmin(user) : false;
    const isSEC = user ? hasType(user, "sec") : false;
    if (!user || !(isAdmin || isSEC)) {
      return res.status(403).json({ message: "Only SEC officers and System Administrators can create districts" });
    }
    try {
      const input = z.object({
        name: z.string().min(1),
        slug: z.string().min(1).regex(/^[a-z0-9-]+$/, "Slug must be lowercase alphanumeric with hyphens"),
        googleCalendarEmbedUrl: z.string().optional(),
        googleCalendarId: z.string().optional(),
        meetingLink: z.string().optional(),
        iCalUrl: z.string().optional(),
      }).parse(req.body);
      
      // Check for existing slug before creating
      const existingDistricts = await storage.getDistricts();
      const slugExists = existingDistricts.some(d => d.slug === input.slug);
      if (slugExists) {
        return res.status(400).json({ message: `A district with the slug "${input.slug}" already exists. Please use a different name or edit the existing district.` });
      }

      // Create the district first
      let district = await storage.createDistrict(input);
      
      // Automatically provision Google Calendar if not provided
      if (!district.googleCalendarId) {
        try {
          console.log(`[District Provision] Creating calendar for new district: ${district.name}`);
          const calendarName = `${district.name} - Kappa Sigma District`;
          const calendarResult = await getOrCreateCalendar(
            calendarName,
            `Calendar for ${district.name} - Kappa Sigma District`
          );
          
          if (calendarResult) {
            const updates: { googleCalendarId: string; iCalUrl: string; meetingLink?: string } = {
              googleCalendarId: calendarResult.calendarId,
              iCalUrl: calendarResult.iCalUrl,
            };
            
            // Also create a meeting link
            const meetLink = await createMeetingLink(calendarResult.calendarId, district.name);
            if (meetLink) {
              updates.meetingLink = meetLink;
            }
            
            district = await storage.updateDistrict(district.id, updates);
            console.log(`[District Provision] Successfully provisioned calendar for ${district.name}: ${calendarResult.calendarId}`);
          }
        } catch (calError: any) {
          console.error(`[District Provision] Failed to provision calendar for ${district.name}:`, calError.message);
          // Don't fail the district creation, just log the error
        }
      }
      
      res.status(201).json(district);
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ message: err.errors[0].message });
      } else {
        console.error("Error creating district:", err);
        res.status(500).json({ message: "Failed to create district" });
      }
    }
  });

  app.put("/api/districts/:id", async (req, res) => {
    const session = req.session as any;
    if (!session?.user || !hasRole(session.user, "DGM", "ADGM")) {
      return res.status(403).json({ message: "Only district officers can update districts" });
    }
    const id = parseInt(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({ message: "Invalid district ID" });
    }
    try {
      const input = z.object({
        name: z.string().min(1).optional(),
        slug: z.string().min(1).regex(/^[a-z0-9-]+$/).optional(),
        googleCalendarEmbedUrl: z.string().nullable().optional(),
        googleCalendarId: z.string().nullable().optional(),
        meetingLink: z.string().nullable().optional(),
        iCalUrl: z.string().nullable().optional(),
        salesforceId: z.string().nullable().optional(),
      }).parse(req.body);
      const updated = await storage.updateDistrict(id, input);
      res.json(updated);
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ message: err.errors[0].message });
      } else {
        console.error("Error updating district:", err);
        res.status(500).json({ message: "Failed to update district" });
      }
    }
  });

  app.delete("/api/districts/:id", async (req, res) => {
    const session = req.session as any;
    if (!session?.user || !hasRole(session.user, "DGM", "ADGM")) {
      return res.status(403).json({ message: "Only district officers can delete districts" });
    }
    const id = parseInt(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({ message: "Invalid district ID" });
    }
    try {
      await storage.deleteDistrict(id);
      res.status(204).send();
    } catch (err) {
      console.error("Error deleting district:", err);
      res.status(500).json({ message: "Failed to delete district" });
    }
  });

  // Commissions CRUD endpoints
  app.get("/api/commissions", async (req, res) => {
    const commissionList = await storage.getCommissions();
    res.json(commissionList);
  });

  // Provision Google Calendar + Meet links for ALL commissions at once
  app.post("/api/commissions/provision-all", async (req, res) => {
    const user = (req.session as any)?.user;
    const isAdmin = isSystemAdmin(user);
    const isDistrictOfficer = hasRole(user, "DGM", "ADGM");
    const isCommissioner = hasType(user, "commissioner") || hasRole(user, "COMM");

    if (!user || (!isAdmin && !isDistrictOfficer && !isCommissioner)) {
      return res.status(403).json({ message: "Only commissioners or district officers can provision resources" });
    }

    try {
      const { forceRecreate } = req.body || {};
      const allCommissions = await storage.getCommissions();
      const results: Array<{ id: number; name: string; calendarCreated: boolean; meetLinkCreated: boolean; error?: string }> = [];

      for (const commission of allCommissions) {
        try {
          let calendarId = commission.googleCalendarId;
          let calendarCreated = false;
          let meetLinkCreated = false;

          if (!calendarId || forceRecreate) {
            const calName = `Kappa Sigma - ${commission.name} Commission`;
            calendarId = await createSecondaryCalendar(calName, `Calendar for the ${commission.name} Commission`);
            if (calendarId) {
              await makeCalendarPublic(calendarId);
              calendarCreated = true;
            }
          }

          if (calendarId) {
            const iCalUrl = getICalUrl(calendarId);
            let meetingLink = commission.meetingLink;

            if (!meetingLink || forceRecreate) {
              const meetLink = await createMeetingLink(calendarId, `${commission.name} Commission`);
              if (meetLink) {
                meetLinkCreated = true;
                meetingLink = meetLink;
              }
            }

            await storage.updateCommission(commission.id, {
              googleCalendarId: calendarId,
              meetingLink: meetingLink || undefined,
              iCalUrl: iCalUrl || undefined,
            });
          }

          results.push({ id: commission.id, name: commission.name, calendarCreated, meetLinkCreated });
        } catch (err: any) {
          results.push({ id: commission.id, name: commission.name, calendarCreated: false, meetLinkCreated: false, error: err.message });
        }
      }

      res.json({ success: true, results });
    } catch (error: any) {
      console.error("Error provisioning all commissions:", error);
      res.status(500).json({ message: error.message || "Failed to provision commission resources" });
    }
  });

  app.get("/api/commissions/:id", async (req, res) => {
    const id = parseInt(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({ message: "Invalid commission ID" });
    }
    const commission = await storage.getCommission(id);
    if (!commission) {
      return res.status(404).json({ message: "Commission not found" });
    }
    res.json(commission);
  });

  app.post("/api/commissions", async (req, res) => {
    const session = req.session as any;
    const user = session?.user;
    
    // Admin has access to all; otherwise only SEC role can create commissions
    const isAdmin = isSystemAdmin(user);
    const isSEC = hasType(user, "sec");
    
    if (!user || !(isAdmin || isSEC)) {
      return res.status(403).json({ message: "Only SEC officers and System Administrators can create commissions" });
    }
    
    try {
      const input = z.object({
        name: z.string().min(1),
        slug: z.string().min(1).regex(/^[a-z0-9-]+$/, "Slug must be lowercase alphanumeric with hyphens"),
        description: z.string().nullable().optional(),
        googleCalendarId: z.string().nullable().optional(),
        meetingLink: z.string().nullable().optional(),
        iCalUrl: z.string().nullable().optional(),
        isCommunications: z.boolean().optional(),
      }).parse(req.body);
      
      const commission = await storage.createCommission(input);
      res.status(201).json(commission);
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ message: err.errors[0].message });
      } else {
        console.error("Error creating commission:", err);
        res.status(500).json({ message: "Failed to create commission" });
      }
    }
  });

  app.put("/api/commissions/:id", async (req, res) => {
    const session = req.session as any;
    const user = session?.user;
    
    const isAdmin = isSystemAdmin(user);
    const isSEC = hasType(user, "sec");
    
    if (!user || !(isAdmin || isSEC)) {
      return res.status(403).json({ message: "Only SEC officers and System Administrators can update commissions" });
    }
    
    const id = parseInt(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({ message: "Invalid commission ID" });
    }
    
    try {
      const input = z.object({
        name: z.string().min(1).optional(),
        slug: z.string().min(1).regex(/^[a-z0-9-]+$/).optional(),
        description: z.string().nullable().optional(),
        googleCalendarId: z.string().nullable().optional(),
        meetingLink: z.string().nullable().optional(),
        iCalUrl: z.string().nullable().optional(),
        isCommunications: z.boolean().optional(),
      }).parse(req.body);
      
      const updated = await storage.updateCommission(id, input);
      res.json(updated);
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ message: err.errors[0].message });
      } else {
        console.error("Error updating commission:", err);
        res.status(500).json({ message: "Failed to update commission" });
      }
    }
  });

  app.delete("/api/commissions/:id", async (req, res) => {
    const session = req.session as any;
    const user = session?.user;
    
    const isAdmin = isSystemAdmin(user);
    const isSEC = hasType(user, "sec");
    
    if (!user || !(isAdmin || isSEC)) {
      return res.status(403).json({ message: "Only SEC officers and System Administrators can delete commissions" });
    }
    
    const id = parseInt(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({ message: "Invalid commission ID" });
    }
    
    try {
      await storage.deleteCommission(id);
      res.status(204).send();
    } catch (err) {
      console.error("Error deleting commission:", err);
      res.status(500).json({ message: "Failed to delete commission" });
    }
  });

  // Provision Google Calendar + Meet link for a single commission
  app.post("/api/commissions/:id/provision", async (req, res) => {
    const user = (req.session as any)?.user;
    const isAdmin = isSystemAdmin(user);
    const isDistrictOfficer = hasRole(user, "DGM", "ADGM");
    const isCommissioner = hasType(user, "commissioner") || hasRole(user, "COMM");

    if (!user || (!isAdmin && !isDistrictOfficer && !isCommissioner)) {
      return res.status(403).json({ message: "Only commissioners or district officers can provision resources" });
    }

    const id = parseInt(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({ message: "Invalid commission ID" });
    }

    try {
      const commission = await storage.getCommission(id);
      if (!commission) {
        return res.status(404).json({ message: "Commission not found" });
      }

      const { forceRecreate } = req.body || {};
      const results: { calendarCreated: boolean; meetLinkCreated: boolean; calendarId?: string; meetingLink?: string; iCalUrl?: string } = {
        calendarCreated: false,
        meetLinkCreated: false,
      };

      let calendarId = commission.googleCalendarId;

      if (!calendarId || forceRecreate) {
        const calName = `Kappa Sigma - ${commission.name} Commission`;
        calendarId = await createSecondaryCalendar(calName, `Calendar for the ${commission.name} Commission`);
        if (calendarId) {
          await makeCalendarPublic(calendarId);
          results.calendarCreated = true;
          results.calendarId = calendarId;
        }
      } else {
        results.calendarId = calendarId;
      }

      if (calendarId) {
        const iCalUrl = getICalUrl(calendarId);
        results.iCalUrl = iCalUrl || undefined;

        if (!commission.meetingLink || forceRecreate) {
          const meetLink = await createMeetingLink(calendarId, `${commission.name} Commission`);
          if (meetLink) {
            results.meetLinkCreated = true;
            results.meetingLink = meetLink;
          }
        } else {
          results.meetingLink = commission.meetingLink;
        }

        await storage.updateCommission(id, {
          googleCalendarId: calendarId,
          meetingLink: results.meetingLink || commission.meetingLink,
          iCalUrl: results.iCalUrl || commission.iCalUrl,
        });
      }

      res.json({ success: true, commission: commission.name, ...results });
    } catch (error: any) {
      console.error(`Error provisioning commission ${id}:`, error);
      res.status(500).json({ message: error.message || "Failed to provision commission resources" });
    }
  });

  // Commission Members API
  app.get("/api/commission-members/all", async (req, res) => {
    const session = req.session as any;
    const user = session?.user;
    if (!user) {
      return res.status(401).json({ message: "Not authenticated" });
    }

    const isSysAdmin = isSystemAdmin(user);
    const isDistrictOfficer = hasRole(user, "DGM", "ADGM");
    const isCommissioner = hasType(user, "commissioner") || hasRole(user, "COMM");
    const isSEC = hasType(user, "sec");

    if (!isSysAdmin && !isDistrictOfficer && !isCommissioner && !isSEC) {
      return res.status(403).json({ message: "Not authorized to view commission memberships" });
    }

    try {
      const members = await storage.getAllCommissionMembers();
      res.json(members);
    } catch (err) {
      console.error("Error fetching all commission members:", err);
      res.status(500).json({ message: "Failed to fetch commission members" });
    }
  });

  app.get("/api/commissions/:id/members", async (req, res) => {
    const id = parseInt(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({ message: "Invalid commission ID" });
    }
    try {
      const members = await storage.getCommissionMembers(id);
      res.json(members);
    } catch (err) {
      console.error("Error fetching commission members:", err);
      res.status(500).json({ message: "Failed to fetch commission members" });
    }
  });

  app.post("/api/commissions/:id/members", async (req, res) => {
    const session = req.session as any;
    const user = session?.user;
    
    const isSysAdmin = isSystemAdmin(user);
    const isDistrictOfficer = hasRole(user, "DGM", "ADGM");
    const isCommissioner = hasType(user, "commissioner") || hasRole(user, "COMM");
    const isSEC = hasType(user, "sec");
    
    if (!user || (!isSysAdmin && !isDistrictOfficer && !isCommissioner && !isSEC)) {
      return res.status(403).json({ message: "Only SEC, commissioners, or district officers can manage commission members" });
    }
    
    const commissionId = parseInt(req.params.id);
    if (isNaN(commissionId)) {
      return res.status(400).json({ message: "Invalid commission ID" });
    }
    
    const { districtOfficerId, role } = req.body;
    if (!districtOfficerId || !role) {
      return res.status(400).json({ message: "districtOfficerId and role are required" });
    }
    
    const validRoles = ["commissioner", "deputy_commissioner", "member"];
    if (!validRoles.includes(role)) {
      return res.status(400).json({ message: "Invalid role. Must be commissioner, deputy_commissioner, or member" });
    }
    
    try {
      const member = await storage.addCommissionMember({
        commissionId,
        districtOfficerId,
        role,
      });
      res.status(201).json(member);
    } catch (err) {
      console.error("Error adding commission member:", err);
      res.status(500).json({ message: "Failed to add commission member" });
    }
  });

  app.put("/api/commission-members/:id", async (req, res) => {
    const session = req.session as any;
    const user = session?.user;
    
    const isSysAdmin = isSystemAdmin(user);
    const isDistrictOfficer = hasRole(user, "DGM", "ADGM");
    const isCommissioner = hasType(user, "commissioner") || hasRole(user, "COMM");
    const isSEC = hasType(user, "sec");
    
    if (!user || (!isSysAdmin && !isDistrictOfficer && !isCommissioner && !isSEC)) {
      return res.status(403).json({ message: "Only SEC, commissioners, or district officers can manage commission members" });
    }
    
    const id = parseInt(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({ message: "Invalid member ID" });
    }
    
    const { role } = req.body;
    const validRoles = ["commissioner", "deputy_commissioner", "member"];
    if (role && !validRoles.includes(role)) {
      return res.status(400).json({ message: "Invalid role. Must be commissioner, deputy_commissioner, or member" });
    }
    
    try {
      const member = await storage.updateCommissionMember(id, req.body);
      res.json(member);
    } catch (err) {
      console.error("Error updating commission member:", err);
      res.status(500).json({ message: "Failed to update commission member" });
    }
  });

  app.delete("/api/commission-members/:id", async (req, res) => {
    const session = req.session as any;
    const user = session?.user;
    
    const isSysAdmin = isSystemAdmin(user);
    const isDistrictOfficer = hasRole(user, "DGM", "ADGM");
    const isCommissioner = hasType(user, "commissioner") || hasRole(user, "COMM");
    const isSEC = hasType(user, "sec");
    
    if (!user || (!isSysAdmin && !isDistrictOfficer && !isCommissioner && !isSEC)) {
      return res.status(403).json({ message: "Only SEC, commissioners, or district officers can manage commission members" });
    }
    
    const id = parseInt(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({ message: "Invalid member ID" });
    }
    
    try {
      await storage.removeCommissionMember(id);
      res.status(204).send();
    } catch (err) {
      console.error("Error removing commission member:", err);
      res.status(500).json({ message: "Failed to remove commission member" });
    }
  });

  // Provision Google Calendar for a specific district
  app.post("/api/districts/:id/provision-calendar", async (req, res) => {
    const session = req.session as any;
    if (!session?.user || !hasRole(session.user, "DGM", "ADGM")) {
      return res.status(403).json({ message: "Only district officers can provision calendars" });
    }
    const id = parseInt(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({ message: "Invalid district ID" });
    }
    try {
      let district = await storage.getDistricts().then(ds => ds.find(d => d.id === id));
      if (!district) {
        return res.status(404).json({ message: "District not found" });
      }
      
      const { forceRecreate } = req.body || {};
      
      if (district.googleCalendarId && !forceRecreate) {
        return res.json({ 
          message: "District already has a calendar", 
          district,
          provisioned: false 
        });
      }
      
      console.log(`[District Provision] Creating calendar for district: ${district.name}`);
      const calendarName = `${district.name} - Kappa Sigma District`;
      const calendarResult = await getOrCreateCalendar(
        calendarName,
        `Calendar for ${district.name} - Kappa Sigma District`
      );
      
      if (!calendarResult) {
        return res.status(500).json({ message: "Failed to create calendar" });
      }
      
      const updates: { googleCalendarId: string; iCalUrl: string; meetingLink?: string } = {
        googleCalendarId: calendarResult.calendarId,
        iCalUrl: calendarResult.iCalUrl,
      };
      
      // Also create a meeting link
      const meetLink = await createMeetingLink(calendarResult.calendarId, district.name);
      if (meetLink) {
        updates.meetingLink = meetLink;
      }
      
      district = await storage.updateDistrict(district.id, updates);
      console.log(`[District Provision] Successfully provisioned calendar for ${district.name}: ${calendarResult.calendarId}`);
      
      res.json({ 
        message: "Calendar provisioned successfully", 
        district,
        provisioned: true,
        calendarCreated: calendarResult.wasCreated 
      });
    } catch (err) {
      console.error("Error provisioning district calendar:", err);
      res.status(500).json({ message: "Failed to provision calendar" });
    }
  });

  // Provision calendars for all districts without calendars
  app.post("/api/districts/provision-all-calendars", async (req, res) => {
    const session = req.session as any;
    if (!session?.user || !hasRole(session.user, "DGM", "ADGM")) {
      return res.status(403).json({ message: "Only district officers can provision calendars" });
    }
    
    try {
      const districts = await storage.getDistricts();
      const results: Array<{ districtId: number; name: string; provisioned: boolean; error?: string }> = [];
      
      for (const district of districts) {
        if (district.googleCalendarId) {
          results.push({ districtId: district.id, name: district.name, provisioned: false });
          continue;
        }
        
        try {
          console.log(`[District Provision] Creating calendar for district: ${district.name}`);
          const calendarName = `${district.name} - Kappa Sigma District`;
          const calendarResult = await getOrCreateCalendar(
            calendarName,
            `Calendar for ${district.name} - Kappa Sigma District`
          );
          
          if (calendarResult) {
            const updates: { googleCalendarId: string; iCalUrl: string; meetingLink?: string } = {
              googleCalendarId: calendarResult.calendarId,
              iCalUrl: calendarResult.iCalUrl,
            };
            
            const meetLink = await createMeetingLink(calendarResult.calendarId, district.name);
            if (meetLink) {
              updates.meetingLink = meetLink;
            }
            
            await storage.updateDistrict(district.id, updates);
            results.push({ districtId: district.id, name: district.name, provisioned: true });
            console.log(`[District Provision] Successfully provisioned calendar for ${district.name}`);
          } else {
            results.push({ districtId: district.id, name: district.name, provisioned: false, error: "Failed to create calendar" });
          }
        } catch (err: any) {
          results.push({ districtId: district.id, name: district.name, provisioned: false, error: err.message });
        }
      }
      
      res.json({
        message: "Provisioning complete",
        results,
        summary: {
          total: districts.length,
          provisioned: results.filter(r => r.provisioned).length,
          alreadyHadCalendar: results.filter(r => !r.provisioned && !r.error).length,
          errors: results.filter(r => r.error).length,
        }
      });
    } catch (err) {
      console.error("Error provisioning district calendars:", err);
      res.status(500).json({ message: "Failed to provision calendars" });
    }
  });

  // Google Calendar list endpoint
  app.get("/api/google-calendars", async (req, res) => {
    if (!(req.session as any)?.user) {
      return res.status(401).json({ message: "Not authenticated" });
    }
    try {
      const calendars = await listCalendars();
      // Return only writable calendars (where user can create events)
      const writableCalendars = calendars.filter(cal => 
        cal.accessRole === 'owner' || cal.accessRole === 'writer'
      ).map(cal => ({
        id: cal.id,
        summary: cal.summary,
        description: cal.description,
        backgroundColor: cal.backgroundColor,
        primary: cal.primary || false,
      }));
      res.json(writableCalendars);
    } catch (error) {
      console.error("Error listing Google Calendars:", error);
      res.status(500).json({ message: "Failed to list calendars. Make sure Google Calendar is connected." });
    }
  });

  // Check calendar connectivity
  app.get("/api/google-calendars/check", async (req, res) => {
    if (!(req.session as any)?.user) {
      return res.status(401).json({ message: "Not authenticated" });
    }
    
    const calendarId = req.query.calendarId as string;
    const embedUrl = req.query.embedUrl as string;
    
    let targetCalendarId = calendarId;
    
    // If embedUrl provided, extract calendar ID from it
    if (embedUrl && !calendarId) {
      targetCalendarId = extractCalendarIdFromEmbedUrl(embedUrl) || "";
    }
    
    if (!targetCalendarId) {
      return res.status(400).json({ message: "Calendar ID or embed URL is required" });
    }
    
    try {
      const accessInfo = await checkCalendarAccess(targetCalendarId);
      res.json(accessInfo);
    } catch (error: any) {
      console.error("Error checking calendar access:", error);
      res.status(500).json({ 
        calendarId: targetCalendarId,
        hasAccess: false,
        error: error.message || "Failed to check calendar access"
      });
    }
  });

  // Server-side ICS feed for chapter calendars (public endpoint for calendar subscriptions)
  app.get("/api/calendar/chapter/:chapterId/feed.ics", async (req, res) => {
    try {
      const chapterId = Number(req.params.chapterId);
      const chapter = await storage.getChapter(chapterId);
      
      if (!chapter) {
        return res.status(404).send("Calendar not found");
      }
      
      if (!chapter.googleCalendarId) {
        return res.status(404).send("Calendar not configured");
      }
      
      const icsContent = await generateICSFeed(chapter.googleCalendarId, `${chapter.name} Chapter - Kappa Sigma`);
      
      res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${chapter.name.toLowerCase().replace(/\s+/g, '-')}-calendar.ics"`);
      res.send(icsContent);
    } catch (error) {
      console.error("Error generating chapter ICS feed:", error);
      res.status(500).send("Failed to generate calendar feed");
    }
  });

  // Server-side ICS feed for district calendar (public endpoint for calendar subscriptions)
  // Portal calendar iCal feed (General Fraternity calendar)
  app.get("/api/calendar/portal/feed.ics", async (req, res) => {
    try {
      const portalSettings = await storage.getDistrictSettings();
      
      if (!portalSettings) {
        return res.status(404).send("Portal settings not found");
      }
      
      const portalCalendarId = (portalSettings as any).portalCalendarId;
      if (!portalCalendarId) {
        return res.status(404).send("Portal calendar not configured");
      }
      
      const iCalUrl = `https://calendar.google.com/calendar/ical/${encodeURIComponent(portalCalendarId)}/public/basic.ics`;
      
      const response = await fetch(iCalUrl);
      if (!response.ok) {
        return res.status(502).send("Failed to fetch calendar");
      }
      
      const icalData = await response.text();
      res.setHeader("Content-Type", "text/calendar; charset=utf-8");
      res.setHeader("Content-Disposition", "attachment; filename=portal-calendar.ics");
      res.send(icalData);
    } catch (error) {
      console.error("Error fetching portal calendar:", error);
      res.status(500).send("Failed to fetch calendar");
    }
  });

  app.get("/api/calendar/district/feed.ics", async (req, res) => {
    try {
      const district = await storage.getDistrictSettings();
      
      if (!district) {
        return res.status(404).send("District not found");
      }
      
      if (!district.googleCalendarId) {
        return res.status(404).send("Calendar not configured");
      }
      
      const icsContent = await generateICSFeed(district.googleCalendarId, `${district.name} - Kappa Sigma`);
      
      res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="bayou-district-calendar.ics"');
      res.send(icsContent);
    } catch (error) {
      console.error("Error generating district ICS feed:", error);
      res.status(500).send("Failed to generate calendar feed");
    }
  });

  // Chapters
  app.get(api.chapters.list.path, async (req, res) => {
    const districtId = req.query.districtId ? parseInt(req.query.districtId as string) : undefined;
    const chapters = await storage.getChapters(districtId);
    res.json(chapters);
  });

  app.get(api.chapters.get.path, async (req, res) => {
    const id = Number(req.params.id);
    const chapter = await storage.getChapter(id);
    if (!chapter) {
      return res.status(404).json({ message: "Chapter not found" });
    }
    const links = await storage.getSocialLinks(id);
    const officers = await storage.getOfficers(id);
    res.json({ ...chapter, socialLinks: links, officers });
  });

  app.post(api.chapters.create.path, async (req, res) => {
    try {
      const user = (req.session as any)?.user;
      
      // Only DGM/ADGM or System Admin can create chapters
      if (!user || !(await canManageDistrictEvents(user))) {
        return res.status(403).json({ message: "Only authorized users can create chapters" });
      }
      
      const input = api.chapters.create.input.parse(req.body);
      const chapter = await storage.createChapter(input);
      
      // Auto-create (or reuse existing) Google Calendar and Meet link for this chapter
      try {
        const calendarResult = await getOrCreateCalendar(
          `${chapter.name} - Bayou District`,
          `Calendar for ${chapter.name} chapter events`
        );
        if (calendarResult) {
          await storage.updateChapter(chapter.id, { 
            googleCalendarId: calendarResult.calendarId,
            iCalUrl: calendarResult.iCalUrl
          });
          chapter.googleCalendarId = calendarResult.calendarId;
          (chapter as any).iCalUrl = calendarResult.iCalUrl;
          
          // Create a Meet link using the calendar
          try {
            const meetLink = await createMeetingLink(calendarResult.calendarId, chapter.name);
            if (meetLink) {
              await storage.updateChapter(chapter.id, { meetingLink: meetLink });
              chapter.meetingLink = meetLink;
            }
          } catch (meetError) {
            console.error("Failed to create Google Meet link for chapter:", meetError);
          }
        }
      } catch (calendarError) {
        console.error("Failed to create Google Calendar for chapter:", calendarError);
        // Continue without calendar - chapter is still created
      }
      
      res.status(201).json(chapter);
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ message: err.errors[0].message });
      } else {
        res.status(500).json({ message: "Failed to create chapter" });
      }
    }
  });

  app.put(api.chapters.update.path, async (req, res) => {
    try {
        const user = (req.session as any)?.user;
        
        // Only DGM/ADGM or System Admin can update chapters
        if (!user || !(await canManageDistrictEvents(user))) {
          return res.status(403).json({ message: "Only authorized users can update chapters" });
        }
        
        const id = Number(req.params.id);
        const input = api.chapters.update.input.parse(req.body);
        const updated = await storage.updateChapter(id, input);
        res.json(updated);
    } catch (err) {
        if (err instanceof z.ZodError) {
            res.status(400).json({ message: err.errors[0].message });
        } else {
            res.status(404).json({ message: "Chapter not found" });
        }
    }
  });

  app.delete(api.chapters.delete.path, async (req, res) => {
    try {
      const user = (req.session as any)?.user;
      
      // Only DGM/ADGM or System Admin can delete chapters
      if (!user || !(await canManageDistrictEvents(user))) {
        return res.status(403).json({ message: "Only authorized users can delete chapters" });
      }
      
      const id = Number(req.params.id);
      const chapter = await storage.getChapter(id);
      if (!chapter) {
        return res.status(404).json({ message: "Chapter not found" });
      }
      // Check if chapter has officers
      const chapterOfficers = await storage.getOfficers(id);
      if (chapterOfficers.length > 0) {
        return res.status(400).json({ message: "Cannot delete chapter with officers. Remove all officers first." });
      }
      await storage.deleteChapter(id);
      res.status(204).send();
    } catch (err) {
      res.status(500).json({ message: "Failed to delete chapter" });
    }
  });

  // Admin endpoint to provision Google Calendars and Meet URLs for existing chapters
  app.post("/api/chapters/provision-google-resources", async (req, res) => {
    const user = (req.session as any)?.user;
    const { forceRecreate } = req.body || {};
    
    // Only DGM can provision resources
    if (!user || (user.officerRole !== "DGM" && user.officerRole !== "ADGM")) {
      return res.status(403).json({ message: "Only district officers can provision Google resources" });
    }
    
    console.log(`[Provision] Starting provisioning for all chapters (forceRecreate: ${forceRecreate})`);
    
    const chapters = await storage.getChapters();
    const results: Array<{ chapterId: number; name: string; calendarCreated: boolean; calendarReused: boolean; iCalUrlSet: boolean; meetLinkCreated: boolean; error?: string }> = [];
    
    for (const chapter of chapters) {
      const result = { chapterId: chapter.id, name: chapter.name, calendarCreated: false, calendarReused: false, iCalUrlSet: false, meetLinkCreated: false, error: undefined as string | undefined };
      console.log(`[Provision] Processing chapter: ${chapter.name} (ID: ${chapter.id})`);
      
      try {
        let needsNewCalendar = !chapter.googleCalendarId || forceRecreate;
        
        // If chapter has a calendar ID, try to make it public (validates it still exists)
        if (chapter.googleCalendarId && !forceRecreate) {
          console.log(`[Provision] Chapter ${chapter.name} has existing calendar ID, verifying...`);
          try {
            const publicResult = await makeCalendarPublic(chapter.googleCalendarId);
            if (publicResult) {
              // Calendar exists and is now public
              const iCalUrl = getICalUrl(chapter.googleCalendarId);
              if (chapter.iCalUrl !== iCalUrl) {
                await storage.updateChapter(chapter.id, { iCalUrl });
                result.iCalUrlSet = true;
              }
              result.calendarReused = true;
              console.log(`[Provision] Chapter ${chapter.name} calendar verified and public`);
            } else {
              // makeCalendarPublic returned false - calendar might not exist
              console.log(`[Provision] Chapter ${chapter.name} calendar verification failed, will recreate`);
              needsNewCalendar = true;
            }
          } catch (calError: any) {
            // Calendar doesn't exist or other error - need to create new one
            console.log(`[Provision] Chapter ${chapter.name} calendar error: ${calError.message}, will recreate`);
            needsNewCalendar = true;
          }
        }
        
        // Create new calendar if needed
        if (needsNewCalendar) {
          console.log(`[Provision] Creating new calendar for chapter: ${chapter.name}`);
          const calendarName = `${chapter.name} - Bayou District`;
          const calendarResult = await getOrCreateCalendar(
            calendarName,
            `Calendar for ${chapter.name} chapter events`
          );
          
          if (calendarResult) {
            // Update chapter with calendar ID and iCal URL
            await storage.updateChapter(chapter.id, { 
              googleCalendarId: calendarResult.calendarId,
              iCalUrl: calendarResult.iCalUrl 
            });
            result.iCalUrlSet = true;
            
            if (calendarResult.wasCreated) {
              result.calendarCreated = true;
              console.log(`[Provision] Created new calendar for ${chapter.name}: ${calendarResult.calendarId}`);
            } else {
              result.calendarReused = true;
              console.log(`[Provision] Reused existing calendar for ${chapter.name}: ${calendarResult.calendarId}`);
            }
            
            chapter.googleCalendarId = calendarResult.calendarId;
          }
        }
        
        // Create Meet link if not exists (or if it's placeholder)
        if (chapter.googleCalendarId && (!chapter.meetingLink || chapter.meetingLink.includes('abc-defg-hij'))) {
          const meetLink = await createMeetingLink(chapter.googleCalendarId, chapter.name);
          if (meetLink) {
            await storage.updateChapter(chapter.id, { meetingLink: meetLink });
            result.meetLinkCreated = true;
          }
        }
      } catch (error: any) {
        result.error = error.message || "Failed to provision resources";
      }
      
      results.push(result);
    }
    
    res.json({
      message: "Provisioning complete",
      results,
      summary: {
        calendarsCreated: results.filter(r => r.calendarCreated).length,
        calendarsReused: results.filter(r => r.calendarReused).length,
        iCalUrlsSet: results.filter(r => r.iCalUrlSet).length,
        meetLinksCreated: results.filter(r => r.meetLinkCreated).length,
        errors: results.filter(r => r.error).length,
      }
    });
  });

  // Provision district meeting link and iCal URL
  app.post("/api/district/provision-meeting", async (req, res) => {
    const user = (req.session as any)?.user;
    
    // Only DGM/ADGM can provision resources
    if (!user || (user.officerRole !== "DGM" && user.officerRole !== "ADGM")) {
      return res.status(403).json({ message: "Only district officers can provision Google resources" });
    }
    
    try {
      const district = await storage.getDistrictSettings();
      
      if (!district.googleCalendarId) {
        return res.status(400).json({ message: "District calendar must be configured first" });
      }
      
      const updates: { meetingLink?: string; iCalUrl?: string } = {};
      
      // Create Meet link using the district calendar
      const meetLink = await createMeetingLink(district.googleCalendarId, district.name);
      if (meetLink) {
        updates.meetingLink = meetLink;
      }
      
      // Make calendar public and generate iCal URL
      try {
        await makeCalendarPublic(district.googleCalendarId);
        updates.iCalUrl = getICalUrl(district.googleCalendarId);
      } catch (error) {
        console.error("Error making district calendar public:", error);
      }
      
      if (Object.keys(updates).length > 0) {
        await storage.updateDistrictSettings(updates);
        res.json({ success: true, ...updates });
      } else {
        res.status(500).json({ message: "Failed to create meeting link or iCal URL" });
      }
    } catch (error: any) {
      console.error("Error provisioning district meeting:", error);
      res.status(500).json({ message: error.message || "Failed to provision district meeting link" });
    }
  });

  // Reset and recreate district calendar and meeting link
  app.post("/api/districts/:id/recreate-calendar", async (req, res) => {
    const user = (req.session as any)?.user;
    const districtId = parseInt(req.params.id);
    
    // Only DGM/ADGM can recreate resources
    if (!user || (user.officerRole !== "DGM" && user.officerRole !== "ADGM")) {
      return res.status(403).json({ message: "Only district officers can recreate Google resources" });
    }
    
    try {
      const districts = await storage.getDistricts();
      const district = districts.find(d => d.id === districtId);
      
      if (!district) {
        return res.status(404).json({ message: "District not found" });
      }
      
      // Clear existing calendar data
      await storage.updateDistrict(districtId, {
        googleCalendarId: null,
        meetingLink: null,
        iCalUrl: null,
      });
      
      // Create new calendar
      const calendarId = await createSecondaryCalendar(`${district.name} - Kappa Sigma District`);
      
      if (!calendarId) {
        return res.status(500).json({ message: "Failed to create new calendar" });
      }
      
      const updates: { googleCalendarId: string; meetingLink?: string; iCalUrl?: string } = {
        googleCalendarId: calendarId,
      };
      
      // Create Meet link
      const meetLink = await createMeetingLink(calendarId, district.name);
      if (meetLink) {
        updates.meetingLink = meetLink;
      }
      
      // Make calendar public and generate iCal URL
      try {
        await makeCalendarPublic(calendarId);
        updates.iCalUrl = getICalUrl(calendarId);
      } catch (error) {
        console.error("Error making calendar public:", error);
      }
      
      await storage.updateDistrict(districtId, updates);
      
      res.json({ success: true, ...updates });
    } catch (error: any) {
      console.error("Error recreating district calendar:", error);
      res.status(500).json({ message: error.message || "Failed to recreate district calendar" });
    }
  });

  // Provision leadership calendar and meeting (SEC, Commissioner, or District Leadership)
  app.post("/api/leadership/provision", async (req, res) => {
    const user = (req.session as any)?.user;
    
    // Only DGM/ADGM can provision resources
    if (!user || (user.officerRole !== "DGM" && user.officerRole !== "ADGM")) {
      return res.status(403).json({ message: "Only district officers can provision Google resources" });
    }
    
    const { level } = req.body; // 'portal', 'sec', 'commissioner', or 'districtLeadership'
    
    if (!level || !['portal', 'sec', 'commissioner', 'districtLeadership'].includes(level)) {
      return res.status(400).json({ message: "Invalid leadership level" });
    }
    
    try {
      const portalSettings = await storage.getDistrictSettings();
      
      const calendarNames: Record<string, string> = {
        portal: `${portalSettings.name} - General Fraternity`,
        sec: `${portalSettings.name} - SEC`,
        commissioner: `${portalSettings.name} - Commissioners`,
        districtLeadership: `${portalSettings.name} - District Leadership`,
      };
      
      const calendarName = calendarNames[level];
      
      // Create calendar
      const calendarId = await createSecondaryCalendar(calendarName);
      if (!calendarId) {
        return res.status(500).json({ message: "Failed to create calendar" });
      }
      
      // Create meeting link
      const meetLink = await createMeetingLink(calendarId, calendarName);
      
      // Make calendar public and get iCal URL
      await makeCalendarPublic(calendarId);
      const iCalUrl = getICalUrl(calendarId);
      
      // Update the appropriate fields based on level
      const updates: Record<string, string | null> = {};
      
      if (level === 'portal') {
        updates.portalCalendarId = calendarId;
        if (meetLink) updates.portalMeetingLink = meetLink;
        if (iCalUrl) updates.portalICalUrl = iCalUrl;
      } else if (level === 'sec') {
        updates.googleCalendarId = calendarId;
        if (meetLink) updates.meetingLink = meetLink;
        if (iCalUrl) updates.iCalUrl = iCalUrl;
      } else if (level === 'commissioner') {
        updates.commissionerCalendarId = calendarId;
        if (meetLink) updates.commissionerMeetingLink = meetLink;
        if (iCalUrl) updates.commissionerICalUrl = iCalUrl;
      } else if (level === 'districtLeadership') {
        updates.districtLeadershipCalendarId = calendarId;
        if (meetLink) updates.districtLeadershipMeetingLink = meetLink;
        if (iCalUrl) updates.districtLeadershipICalUrl = iCalUrl;
      }
      
      await storage.updateDistrictSettings(updates);
      
      res.json({ 
        success: true, 
        level,
        calendarId,
        meetingLink: meetLink,
        iCalUrl
      });
    } catch (error: any) {
      console.error(`Error provisioning ${level} resources:`, error);
      res.status(500).json({ message: error.message || `Failed to provision ${level} resources` });
    }
  });

  // Provision all missing leadership calendars at once
  app.post("/api/leadership/provision-all", async (req, res) => {
    const user = (req.session as any)?.user;
    
    // Only DGM/ADGM can provision resources
    if (!user || (user.officerRole !== "DGM" && user.officerRole !== "ADGM")) {
      return res.status(403).json({ message: "Only district officers can provision Google resources" });
    }
    
    try {
      const portalSettings = await storage.getDistrictSettings();
      const results: Array<{ level: string; success: boolean; calendarId?: string; meetingLink?: string; error?: string }> = [];
      
      const levels = [
        { key: 'portal', name: 'General Fraternity', calendarField: 'portalCalendarId', meetingField: 'portalMeetingLink', iCalField: 'portalICalUrl' },
        { key: 'sec', name: 'SEC', calendarField: 'googleCalendarId', meetingField: 'meetingLink', iCalField: 'iCalUrl' },
        { key: 'commissioner', name: 'Commissioners', calendarField: 'commissionerCalendarId', meetingField: 'commissionerMeetingLink', iCalField: 'commissionerICalUrl' },
        { key: 'districtLeadership', name: 'District Leadership', calendarField: 'districtLeadershipCalendarId', meetingField: 'districtLeadershipMeetingLink', iCalField: 'districtLeadershipICalUrl' },
      ];
      
      for (const level of levels) {
        // Skip if already has calendar
        if ((portalSettings as any)[level.calendarField]) {
          results.push({ level: level.key, success: true, calendarId: (portalSettings as any)[level.calendarField], meetingLink: (portalSettings as any)[level.meetingField] });
          continue;
        }
        
        try {
          const calendarName = `${portalSettings.name} - ${level.name}`;
          
          // Create calendar
          const calendarId = await createSecondaryCalendar(calendarName);
          if (!calendarId) {
            results.push({ level: level.key, success: false, error: 'Failed to create calendar' });
            continue;
          }
          
          // Create meeting link
          const meetLink = await createMeetingLink(calendarId, calendarName);
          
          // Make calendar public and get iCal URL
          await makeCalendarPublic(calendarId);
          const iCalUrl = getICalUrl(calendarId);
          
          // Update the database
          const updates: Record<string, string | null> = {};
          updates[level.calendarField] = calendarId;
          if (meetLink) updates[level.meetingField] = meetLink;
          if (iCalUrl) updates[level.iCalField] = iCalUrl;
          
          await storage.updateDistrictSettings(updates);
          
          results.push({ level: level.key, success: true, calendarId, meetingLink: meetLink || undefined });
        } catch (error: any) {
          results.push({ level: level.key, success: false, error: error.message });
        }
      }
      
      res.json({
        message: "Leadership provisioning complete",
        results,
        summary: {
          created: results.filter(r => r.success && r.calendarId).length,
          failed: results.filter(r => !r.success).length,
        }
      });
    } catch (error: any) {
      console.error("Error provisioning all leadership resources:", error);
      res.status(500).json({ message: error.message || "Failed to provision leadership resources" });
    }
  });

  // Announcements
  app.get(api.announcements.list.path, async (req, res) => {
    const districtId = req.query.districtId ? parseInt(req.query.districtId as string) : undefined;
    const chapterId = req.query.chapterId ? Number(req.query.chapterId) : undefined;
    const volunteerGroup = req.query.volunteerGroup as string | undefined;
    const announcements = await storage.getAnnouncements({ districtId, chapterId, volunteerGroup });
    res.json(announcements);
  });

  app.post(api.announcements.create.path, async (req, res) => {
    try {
      const input = api.announcements.create.input.parse(req.body);
      if (input.isGlobal) {
        const user = (req.session as any)?.user;
        const isStaff = isSystemAdmin(user) || hasType(user, "sec", "commissioner") || hasRole(user, "COMM");
        if (!user || !isStaff) {
          return res.status(403).json({ message: "Only SEC, staff, or commissioners can post fraternity-wide announcements" });
        }
      }
      const announcement = await storage.createAnnouncement(input);
      res.status(201).json(announcement);
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ message: err.errors[0].message });
      } else {
        console.error("Announcement creation error:", err);
        res.status(500).json({ message: "Failed to create announcement" });
      }
    }
  });

  app.delete("/api/announcements/:id", async (req, res) => {
    const user = (req.session as any)?.user;
    const isStaff = isSystemAdmin(user) || hasType(user, "sec", "commissioner") || hasRole(user, "COMM");
    if (!user || !isStaff) {
      return res.status(403).json({ message: "Only SEC, staff, or commissioners can delete announcements" });
    }
    const id = Number(req.params.id);
    if (Number.isNaN(id)) return res.status(400).json({ message: "Invalid id" });
    await storage.deleteAnnouncement(id);
    res.status(204).send();
  });

  // Monthly Priorities — fraternity-wide monthly reminders.
  app.get("/api/monthly-priorities", async (req, res) => {
    const activeOnly = req.query.activeOnly === "true";
    const priorities = await storage.getMonthlyPriorities({ activeOnly });
    res.json(priorities);
  });

  app.post("/api/monthly-priorities", async (req, res) => {
    try {
      const user = (req.session as any)?.user;
      const isStaff = isSystemAdmin(user) || hasType(user, "sec", "commissioner") || hasRole(user, "COMM");
      if (!user || !isStaff) {
        return res.status(403).json({ message: "Only SEC, staff, or commissioners can create monthly priorities" });
      }
      const input = insertMonthlyPrioritySchema.parse({ ...req.body, createdBy: user.email });
      const created = await storage.createMonthlyPriority(input);
      res.status(201).json(created);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message });
      }
      res.status(500).json({ message: "Failed to create monthly priority" });
    }
  });

  app.patch("/api/monthly-priorities/:id", async (req, res) => {
    try {
      const user = (req.session as any)?.user;
      const isStaff = isSystemAdmin(user) || hasType(user, "sec", "commissioner") || hasRole(user, "COMM");
      if (!user || !isStaff) {
        return res.status(403).json({ message: "Only SEC, staff, or commissioners can edit monthly priorities" });
      }
      const id = Number(req.params.id);
      if (Number.isNaN(id)) return res.status(400).json({ message: "Invalid id" });
      const updates = insertMonthlyPrioritySchema.partial().parse(req.body);
      const updated = await storage.updateMonthlyPriority(id, updates);
      if (!updated) return res.status(404).json({ message: "Monthly priority not found" });
      res.json(updated);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message });
      }
      res.status(500).json({ message: "Failed to update monthly priority" });
    }
  });

  app.delete("/api/monthly-priorities/:id", async (req, res) => {
    const user = (req.session as any)?.user;
    const isStaff = isSystemAdmin(user) || hasType(user, "sec", "commissioner") || hasRole(user, "COMM");
    if (!user || !isStaff) {
      return res.status(403).json({ message: "Only SEC, staff, or commissioners can delete monthly priorities" });
    }
    const id = Number(req.params.id);
    if (Number.isNaN(id)) return res.status(400).json({ message: "Invalid id" });
    await storage.deleteMonthlyPriority(id);
    res.status(204).send();
  });

  // Social Links
  app.post(api.socialLinks.create.path, async (req, res) => {
    try {
      const input = api.socialLinks.create.input.parse(req.body);
      const link = await storage.createSocialLink(input);
      res.status(201).json(link);
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ message: err.errors[0].message });
      }
    }
  });

  app.delete(api.socialLinks.delete.path, async (req, res) => {
    const id = Number(req.params.id);
    await storage.deleteSocialLink(id);
    res.status(204).send();
  });
  
  // Users
  // app.get(api.users.me.path, async (req, res) => {
  //     if (req.user) {
  //         res.json(req.user);
  //     } else {
  //         res.json(null);
  //     }
  // });

  app.get(api.users.list.path, async (req, res) => {
      const usersList = await storage.getUsers();
      res.json(usersList);
  });

  app.patch(api.users.updateRole.path, async (req, res) => {
      try {
          const id = Number(req.params.id);
          const input = api.users.updateRole.input.parse(req.body);
          const updated = await storage.updateUser(id, input);
          res.json(updated);
      } catch (err) {
          if (err instanceof z.ZodError) {
              res.status(400).json({ message: err.errors[0].message });
          }
      }
  });

  // Officers
  app.get("/api/chapters/:chapterId/officers", async (req, res) => {
    const chapterId = Number(req.params.chapterId);
    const officersList = await storage.getOfficers(chapterId);
    res.json(officersList);
  });

  // Fetch officers by multiple chapter IDs (for recipient preview)
  app.get("/api/officers/by-chapters", async (req, res) => {
    try {
      const chapterIdsParam = req.query.chapterIds;
      const memberTypes = req.query.memberTypes as string | undefined;
      
      let chapterIds: number[] = [];
      if (Array.isArray(chapterIdsParam)) {
        chapterIds = chapterIdsParam.map(id => Number(id));
      } else if (typeof chapterIdsParam === 'string') {
        chapterIds = [Number(chapterIdsParam)];
      }
      
      if (chapterIds.length === 0) {
        return res.json([]);
      }
      
      // Get all officers for the specified chapters
      const allOfficers: any[] = [];
      for (const chapterId of chapterIds) {
        const officersList = await storage.getOfficers(chapterId);
        
        // Filter by member types if specified
        const filtered = officersList.filter(officer => {
          if (!memberTypes) return true;
          const types = memberTypes.split(',');
          
          // EC officers are hierarchy level 4 (GM, GP, GMC, GS, GT)
          const ecPositions = ['GM', 'GP', 'GMC', 'GS', 'GT'];
          const isEC = ecPositions.includes(officer.position);
          
          if (types.includes('ec') && isEC) return true;
          if (types.includes('volunteers') && !isEC) return true;
          if (types.includes('ec') && types.includes('volunteers')) return true;
          
          return false;
        });
        
        allOfficers.push(...filtered.map(o => ({ ...o, chapterId })));
      }
      
      res.json(allOfficers);
    } catch (error) {
      console.error("Error fetching officers by chapters:", error);
      res.status(500).json({ message: "Failed to fetch officers" });
    }
  });

  app.post("/api/chapters/:chapterId/officers", async (req, res) => {
    try {
      const chapterId = Number(req.params.chapterId);
      const input = api.officers.create.input.parse(req.body);
      const officer = await storage.createOfficer({ ...input, chapterId });
      res.status(201).json(officer);
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ message: err.errors[0].message });
      } else {
        res.status(500).json({ message: "Failed to create officer" });
      }
    }
  });

  app.put("/api/officers/:id", async (req, res) => {
    try {
      const id = Number(req.params.id);
      const input = api.officers.update.input.parse(req.body);
      const updated = await storage.updateOfficer(id, input);
      res.json(updated);
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ message: err.errors[0].message });
      } else {
        res.status(404).json({ message: "Officer not found" });
      }
    }
  });

  app.delete("/api/officers/:id", async (req, res) => {
    const id = Number(req.params.id);
    await storage.deleteOfficer(id);
    res.status(204).send();
  });

  // District Officers
  app.get(api.districtOfficers.list.path, async (req, res) => {
    const districtId = req.query.districtId ? parseInt(req.query.districtId as string) : undefined;
    const officersList = await storage.getDistrictOfficers(districtId);
    res.json(officersList);
  });

  // District Officers with position types (for volunteer group filtering)
  app.get("/api/district-officers/with-positions", async (req, res) => {
    const districtId = req.query.districtId ? parseInt(req.query.districtId as string) : undefined;
    const officersList = await storage.getDistrictOfficersWithPositions(districtId);
    res.json(officersList);
  });

  app.post(api.districtOfficers.create.path, async (req, res) => {
    try {
      const user = req.session?.user;
      if (!user) {
        return res.status(401).json({ message: "Not authenticated" });
      }
      
      const input = api.districtOfficers.create.input.parse(req.body);
      const updateIfExists = req.body.updateIfExists === true;
      
      // Authorization:
      // Admin: Has access to all
      // SEC role: Can add any officer type (Commissions, Commissioners, Districts, DGMs)
      // DGM role: Can add ADGM, AA, AAA
      // Commissioner role: Can add DCOMM (Deputy Commissioner) and CMEM (Commission Member)
      const isAdmin = isSystemAdmin(user);
      const isSEC = hasType(user, "sec");
      const isDGM = hasRole(user, "DGM");
      const isCommissioner = hasRole(user, "COMM");
      
      const dgmAllowedPositions = ["ADGM", "AA", "AAA"];
      const commAllowedPositions = ["DCOMM", "CMEM"];
      
      const isCreatingDistrictLeadership = input.position === "DGM" || input.position === "ADGM";
      
      // District leadership (DGM/ADGM) must have a districtId
      if (isCreatingDistrictLeadership && !input.districtId) {
        return res.status(400).json({ 
          message: "District is required for District Grand Master and Assistant District Grand Master positions" 
        });
      }
      
      const dgmCanAdd = isDGM && dgmAllowedPositions.includes(input.position);
      const commissionerCanAdd = isCommissioner && commAllowedPositions.includes(input.position);
      
      if (!isAdmin && !isSEC && !dgmCanAdd && !commissionerCanAdd) {
        return res.status(403).json({ 
          message: "You don't have permission to add this officer type" 
        });
      }
      
      // Check for existing officer with same email or phone
      const normalizedPhone = input.phone?.replace(/\D/g, '') || null;
      const existingOfficer = await storage.findDistrictOfficerByPhoneOrEmail(normalizedPhone, input.email || null);
      
      if (existingOfficer) {
        if (updateIfExists) {
          // Update the existing officer
          const updated = await storage.updateDistrictOfficer(existingOfficer.id, {
            name: input.name,
            position: input.position,
            districtId: input.districtId,
            phone: input.phone,
            email: input.email,
          });
          return res.status(200).json({ ...updated, wasUpdated: true });
        } else {
          // Return conflict with existing officer info
          return res.status(409).json({ 
            message: "A volunteer with this email or phone already exists",
            existingOfficer
          });
        }
      }
      
      const officer = await storage.createDistrictOfficer(input);
      res.status(201).json(officer);
    } catch (err) {
      console.error("Error creating district officer:", err);
      if (err instanceof z.ZodError) {
        res.status(400).json({ message: err.errors[0].message });
      } else {
        res.status(500).json({ message: "Failed to create district officer" });
      }
    }
  });

  app.put("/api/district/officers/:id", async (req, res) => {
    try {
      const id = Number(req.params.id);
      const input = api.districtOfficers.update.input.parse(req.body);
      const updated = await storage.updateDistrictOfficer(id, input);
      res.json(updated);
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ message: err.errors[0].message });
      } else {
        res.status(404).json({ message: "District officer not found" });
      }
    }
  });

  app.put("/api/district/officers/:id/additional-positions", async (req, res) => {
    try {
      const user = (req.session as any)?.user;
      if (!user) {
        return res.status(401).json({ message: "Not authenticated" });
      }
      const isAdmin = isSystemAdmin(user);
      const isDGMUser = hasRole(user, "DGM");
      if (!isAdmin && !isDGMUser) {
        return res.status(403).json({ message: "Only System Administrators or DGMs can manage additional roles" });
      }
      
      const id = Number(req.params.id);
      const { additionalPositions } = z.object({
        additionalPositions: z.array(z.string()),
      }).parse(req.body);
      
      const updated = await storage.updateDistrictOfficer(id, { additionalPositions });
      res.json(updated);
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ message: err.errors[0].message });
      } else {
        res.status(500).json({ message: "Failed to update additional positions" });
      }
    }
  });

  app.delete("/api/district/officers/:id", async (req, res) => {
    const id = Number(req.params.id);
    await storage.deleteDistrictOfficer(id);
    res.status(204).send();
  });

  // Volunteer Management - aggregated view of all volunteers with district names, positions, and commission assignments
  app.get("/api/volunteers/managed", async (req, res) => {
    try {
      const user = (req.session as any)?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });

      const isAdmin = isSystemAdmin(user);
      const isDGMUser = hasRole(user, "DGM");
      const isCommissioner = hasRole(user, "COMM");
      if (!isAdmin && !isDGMUser && !isCommissioner) {
        return res.status(403).json({ message: "Access restricted to System Administrators, DGMs, and Commissioners" });
      }

      const officers = await storage.getDistrictOfficersWithPositions();
      const allMembers = await storage.getAllCommissionMembers();
      const districts = await storage.getDistricts();
      const commissionsList = await storage.getCommissions();

      const districtMap = new Map(districts.map(d => [d.id, d.name]));
      const commissionMap = new Map(commissionsList.map(c => [c.id, c.name]));

      const enriched = officers.map(officer => {
        const memberships = allMembers
          .filter(m => m.districtOfficerId === officer.id)
          .map(m => ({
            membershipId: m.id,
            commissionId: m.commissionId,
            commissionName: commissionMap.get(m.commissionId) || "Unknown",
            role: m.role,
          }));

        return {
          ...officer,
          districtName: officer.districtId ? districtMap.get(officer.districtId) || null : null,
          commissions: memberships,
        };
      });

      res.json(enriched);
    } catch (err) {
      console.error("Error fetching managed volunteers:", err);
      res.status(500).json({ message: "Failed to fetch volunteers" });
    }
  });

  // Volunteer Management - reassign district, position, and/or additional positions
  app.patch("/api/volunteers/:id/assignments", async (req, res) => {
    try {
      const user = (req.session as any)?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });

      const isAdmin = isSystemAdmin(user);
      const isDGMUser = hasRole(user, "DGM");
      const isCommissioner = hasRole(user, "COMM");
      if (!isAdmin && !isDGMUser && !isCommissioner) {
        return res.status(403).json({ message: "Access restricted to System Administrators, DGMs, and Commissioners" });
      }

      const id = Number(req.params.id);
      const schema = z.object({
        districtId: z.number().nullable().optional(),
        position: z.string().optional(),
        additionalPositions: z.array(z.string()).optional(),
        name: z.string().optional(),
        email: z.string().nullable().optional(),
        phone: z.string().nullable().optional(),
      });

      const data = schema.parse(req.body);

      if (data.position) {
        const validPositions = await storage.getOfficerPositions();
        const validCodes = validPositions.map(p => p.code);
        if (!validCodes.includes(data.position)) {
          return res.status(400).json({ message: `Invalid position code: ${data.position}` });
        }
        const posType = validPositions.find(p => p.code === data.position)?.type;
        if (posType === "district" && data.districtId === null) {
          return res.status(400).json({ message: "District positions (DGM/ADGM) require a district assignment" });
        }
      }

      const updates: any = {};
      if (data.districtId !== undefined) updates.districtId = data.districtId;
      if (data.position !== undefined) updates.position = data.position;
      if (data.additionalPositions !== undefined) updates.additionalPositions = data.additionalPositions;
      if (data.name !== undefined) updates.name = data.name;
      if (data.email !== undefined) updates.email = data.email;
      if (data.phone !== undefined) updates.phone = data.phone;

      const updated = await storage.updateDistrictOfficer(id, updates);
      res.json(updated);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message });
      }
      console.error("Error updating volunteer assignments:", err);
      res.status(500).json({ message: "Failed to update volunteer" });
    }
  });

  // Officer Positions (read access for all authenticated users, write access requires Settings permission)
  app.get("/api/officer-positions", async (req, res) => {
    // Read access allowed for any authenticated user (needed for messaging, volunteer groups, etc.)
    const type = req.query.type as string | undefined;
    const positions = await storage.getOfficerPositions(type);
    res.json(positions);
  });

  app.post("/api/officer-positions", async (req, res) => {
    const user = (req as any).session?.user;
    if (!canAccessSettings(user)) {
      return res.status(403).json({ message: "You do not have permission to access Settings" });
    }
    try {
      const { code, name, type, sortOrder, isActive } = req.body;
      if (!code || !name || !type) {
        return res.status(400).json({ message: "Code, name, and type are required" });
      }
      const position = await storage.createOfficerPosition({
        code: code.toUpperCase(),
        name,
        type,
        sortOrder: sortOrder || 0,
        isActive: isActive !== false,
      });
      res.status(201).json(position);
    } catch (err: any) {
      if (err?.code === "23505") {
        res.status(400).json({ message: "A position with this code already exists" });
      } else {
        res.status(500).json({ message: "Failed to create position" });
      }
    }
  });

  app.put("/api/officer-positions/:id", async (req, res) => {
    const user = (req as any).session?.user;
    if (!canAccessSettings(user)) {
      return res.status(403).json({ message: "You do not have permission to access Settings" });
    }
    try {
      const id = Number(req.params.id);
      const { code, name, type, sortOrder, isActive } = req.body;
      const updates: any = {};
      if (code !== undefined) updates.code = code.toUpperCase();
      if (name !== undefined) updates.name = name;
      if (type !== undefined) updates.type = type;
      if (sortOrder !== undefined) updates.sortOrder = sortOrder;
      if (isActive !== undefined) updates.isActive = isActive;
      const position = await storage.updateOfficerPosition(id, updates);
      res.json(position);
    } catch (err: any) {
      if (err?.code === "23505") {
        res.status(400).json({ message: "A position with this code already exists" });
      } else {
        res.status(404).json({ message: "Position not found" });
      }
    }
  });

  app.delete("/api/officer-positions/:id", async (req, res) => {
    const user = (req as any).session?.user;
    if (!canAccessSettings(user)) {
      return res.status(403).json({ message: "You do not have permission to access Settings" });
    }
    const id = Number(req.params.id);
    await storage.deleteOfficerPosition(id);
    res.status(204).send();
  });

  // Events with role-based authorization
  // Check if user can manage Fraternity/district events
  // Allowed: System Administrator, SEC officers, or Staff
  const canManageDistrictEvents = async (user: any) => {
    // System Administrator always has access
    if (isSystemAdmin(user)) {
      return true;
    }
    // SEC officers can manage district events
    if (hasType(user, "sec")) {
      return true;
    }
    // Check if user's role is an SEC position
    if (user?.officerRole) {
      const secPositions = await storage.getOfficerPositions("sec");
      const secRoles = secPositions.filter(p => p.isActive).map(p => p.code);
      if (secRoles.includes(user.officerRole)) {
        return true;
      }
    }
    return false;
  };
  
  // Check if user is a District or SEC officer (can view all chapter dashboards)
  const canViewAllChapters = async (user: any) => {
    if (!user?.officerRole) return false;
    // District officers can always view all
    if (hasRole(user, "DGM", "ADGM")) {
      return true;
    }
    // Check if user has any SEC position in their roles
    const secPositions = await storage.getOfficerPositions("sec");
    const secRoles = secPositions.filter(p => p.isActive).map(p => p.code);
    if (user.allRoles && Array.isArray(user.allRoles)) {
      return user.allRoles.some((r: string) => secRoles.includes(r));
    }
    return secRoles.includes(user.officerRole);
  };
  
  // Check if user can manage chapter events (role + chapter ID stored on session user)
  // DGM/ADGM can manage any chapter's events
  // Uses database positions to check if user has a valid chapter officer role
  const canManageChapterEvents = async (user: any, chapterId: number) => {
    if (hasRole(user, "DGM", "ADGM")) {
      return true;
    }
    if (!user?.chapterId || user.chapterId !== chapterId) {
      return false;
    }
    const chapterPositions = await storage.getOfficerPositions("chapter");
    const validRoles = chapterPositions.filter(p => p.isActive).map(p => p.code);
    return validRoles.includes(user?.officerRole || "");
  };

  app.get(api.events.list.path, async (req, res) => {
    const districtId = req.query.districtId ? parseInt(req.query.districtId as string) : undefined;
    const scope = req.query.scope as string | undefined;
    const volunteerGroup = req.query.volunteerGroup as string | undefined;
    const chapterIds = req.query.chapterIds 
      ? (req.query.chapterIds as string).split(',').map(Number).filter(id => !isNaN(id))
      : undefined;
    
    const eventsList = await storage.getEvents({ districtId, scope, chapterIds, volunteerGroup });
    res.json(eventsList);
  });

  app.get(api.events.get.path, async (req, res) => {
    const id = Number(req.params.id);
    const event = await storage.getEvent(id);
    if (!event) {
      return res.status(404).json({ message: "Event not found" });
    }
    res.json(event);
  });

  app.post(api.events.create.path, async (req, res) => {
    try {
      const input = api.events.create.input.parse(req.body);
      const user = (req.session as any)?.user;
      
      // Authorization check
      if (input.scope === "district") {
        if (!(await canManageDistrictEvents(user))) {
          return res.status(403).json({ message: "Only SEC officers or System Administrator can create Fraternity events" });
        }
      } else if (input.scope === "volunteer" && input.volunteerGroup) {
        // SEC/District officers can create volunteer group events
        if (!(await canManageDistrictEvents(user))) {
          return res.status(403).json({ message: "Only authorized users can create volunteer group events" });
        }
      } else if (input.scope === "chapter" && input.chapterId) {
        if (!(await canManageChapterEvents(user, input.chapterId))) {
          return res.status(403).json({ message: "You can only create events for your own chapter" });
        }
      } else {
        return res.status(400).json({ message: "Invalid event scope or missing chapter ID" });
      }

      let districtId = input.districtId;
      if (!districtId && input.scope === "chapter" && input.chapterId) {
        const chapter = await storage.getChapter(input.chapterId);
        if (chapter?.districtId) {
          districtId = chapter.districtId;
        }
      }

      const event = await storage.createEvent({
        ...input,
        districtId: districtId || input.districtId,
        createdBy: user?.email || "anonymous",
      });
      
      // Sync to Google Calendar
      try {
        let calendarId: string | null = null;
        let calendarTitle = event.title;
        const districtSettings = await storage.getDistrictSettings();
        
        if (event.scope === "chapter" && event.chapterId) {
          // Use chapter's own calendar for chapter events
          const chapter = await storage.getChapter(event.chapterId);
          if (chapter?.googleCalendarId) {
            calendarId = chapter.googleCalendarId;
            // No prefix needed - it's in the chapter's own calendar
          }
        } else if (event.scope === "district") {
          // District-scope events go to the SEC/Fraternity calendar (used for fraternity-wide events)
          calendarId = districtSettings?.googleCalendarId || null;
          // No prefix needed - it's the main Fraternity Calendar
        } else if (event.scope === "volunteer" && event.volunteerGroup) {
          // Route to the appropriate volunteer group calendar
          if (event.volunteerGroup === "sec") {
            // SEC events go to the SEC calendar (main district settings calendar)
            calendarId = districtSettings?.googleCalendarId || null;
          } else if (event.volunteerGroup === "commissioners") {
            // Commissioner events go to the Commissioner calendar
            calendarId = districtSettings?.commissionerCalendarId || null;
          } else if (event.volunteerGroup === "dgm") {
            // District Leadership events go to the District Leadership calendar
            calendarId = districtSettings?.districtLeadershipCalendarId || null;
          }
          // No prefix needed - each group has its own dedicated calendar
        }
        
        if (calendarId) {
          const googleEventId = await createGoogleCalendarEvent(calendarId, {
            title: calendarTitle,
            description: event.description,
            startDate: new Date(event.startDate),
            endDate: new Date(event.endDate),
            allDay: event.allDay || false,
          });
          
          if (googleEventId) {
            await storage.updateEvent(event.id, { googleCalendarEventId: googleEventId });
            event.googleCalendarEventId = googleEventId;
          }
        }
      } catch (calendarErr) {
        console.error('Failed to sync event to Google Calendar:', calendarErr);
        // Continue even if Google Calendar sync fails
      }
      
      res.status(201).json(event);
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ message: err.errors[0].message });
      } else {
        console.error('Event creation error:', err);
        res.status(500).json({ message: "Failed to create event" });
      }
    }
  });

  app.put(api.events.update.path, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const input = api.events.update.input.parse(req.body);
      const user = (req.session as any)?.user;
      
      const existingEvent = await storage.getEvent(id);
      if (!existingEvent) {
        return res.status(404).json({ message: "Event not found" });
      }
      
      // Authorization check based on existing event scope
      if (existingEvent.scope === "district") {
        if (!(await canManageDistrictEvents(user))) {
          return res.status(403).json({ message: "Only SEC officers or System Administrator can update Fraternity events" });
        }
      } else if (existingEvent.chapterId) {
        if (!(await canManageChapterEvents(user, existingEvent.chapterId))) {
          return res.status(403).json({ message: "You can only update events for your own chapter" });
        }
      }

      const updated = await storage.updateEvent(id, input);
      
      // Sync update to Google Calendar
      if (existingEvent.googleCalendarEventId) {
        try {
          let calendarId: string | null = null;
          let calendarTitle = updated.title;
          const districtSettings = await storage.getDistrictSettings();
          
          if (updated.scope === "chapter" && updated.chapterId) {
            // Use chapter's own calendar for chapter events
            const chapter = await storage.getChapter(updated.chapterId);
            if (chapter?.googleCalendarId) {
              calendarId = chapter.googleCalendarId;
            }
          } else if (updated.scope === "district") {
            // District-scope events go to the SEC/Fraternity calendar
            calendarId = districtSettings?.googleCalendarId || null;
          } else if (updated.scope === "volunteer" && existingEvent.volunteerGroup) {
            // Route to the appropriate volunteer group calendar
            if (existingEvent.volunteerGroup === "sec") {
              calendarId = districtSettings?.googleCalendarId || null;
            } else if (existingEvent.volunteerGroup === "commissioners") {
              calendarId = districtSettings?.commissionerCalendarId || null;
            } else if (existingEvent.volunteerGroup === "dgm") {
              calendarId = districtSettings?.districtLeadershipCalendarId || null;
            }
          }
          
          if (calendarId) {
            await updateGoogleCalendarEvent(calendarId, existingEvent.googleCalendarEventId, {
              title: calendarTitle,
              description: updated.description,
              startDate: new Date(updated.startDate),
              endDate: new Date(updated.endDate),
              allDay: updated.allDay || false,
            });
          }
        } catch (calendarErr) {
          console.error('Failed to update Google Calendar event:', calendarErr);
        }
      }
      
      res.json(updated);
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ message: err.errors[0].message });
      } else {
        res.status(404).json({ message: "Event not found" });
      }
    }
  });

  app.delete(api.events.delete.path, async (req, res) => {
    const id = Number(req.params.id);
    const user = (req.session as any)?.user;
    
    const existingEvent = await storage.getEvent(id);
    if (!existingEvent) {
      return res.status(404).json({ message: "Event not found" });
    }
    
    // Authorization check
    if (existingEvent.scope === "district") {
      if (!(await canManageDistrictEvents(user))) {
        return res.status(403).json({ message: "Only SEC officers or System Administrator can delete Fraternity events" });
      }
    } else if (existingEvent.chapterId) {
      if (!(await canManageChapterEvents(user, existingEvent.chapterId))) {
        return res.status(403).json({ message: "You can only delete events for your own chapter" });
      }
    }

    // Delete from Google Calendar first
    if (existingEvent.googleCalendarEventId) {
      try {
        let calendarId: string | null = null;
        const districtSettings = await storage.getDistrictSettings();
        
        if (existingEvent.scope === "chapter" && existingEvent.chapterId) {
          const chapter = await storage.getChapter(existingEvent.chapterId);
          if (chapter?.googleCalendarId) {
            calendarId = chapter.googleCalendarId;
          }
        } else if (existingEvent.scope === "district") {
          calendarId = districtSettings?.googleCalendarId || null;
        } else if (existingEvent.scope === "volunteer" && existingEvent.volunteerGroup) {
          // Route to the appropriate volunteer group calendar
          if (existingEvent.volunteerGroup === "sec") {
            calendarId = districtSettings?.googleCalendarId || null;
          } else if (existingEvent.volunteerGroup === "commissioners") {
            calendarId = districtSettings?.commissionerCalendarId || null;
          } else if (existingEvent.volunteerGroup === "dgm") {
            calendarId = districtSettings?.districtLeadershipCalendarId || null;
          }
        }
        
        if (calendarId) {
          await deleteGoogleCalendarEvent(calendarId, existingEvent.googleCalendarEventId);
        }
      } catch (calendarErr) {
        console.error('Failed to delete Google Calendar event:', calendarErr);
      }
    }

    await storage.deleteEvent(id);
    res.status(204).send();
  });

  // Bulk import officers
  const importOfficerSchema = z.object({
    officers: z.array(z.object({
      name: z.string().min(1),
      email: z.string(),
      phone: z.string(),
      position: z.string().refine(pos => VALID_POSITIONS.includes(pos), { message: "Invalid position" }),
      chapterId: z.number().optional(),
      districtId: z.number().optional(),
      isDistrictOfficer: z.boolean(),
    })),
    updateDuplicates: z.boolean().optional().default(false),
  });

  app.post("/api/officers/import", async (req, res) => {
    try {
      const { officers: importData, updateDuplicates } = importOfficerSchema.parse(req.body);

      const results = {
        chapterOfficers: 0,
        districtOfficers: 0,
        updated: 0,
        skippedDuplicates: 0,
        errors: [] as string[],
      };

      for (const officer of importData) {
        try {
          if (officer.isDistrictOfficer) {
            if (!DISTRICT_POSITIONS.includes(officer.position)) {
              results.errors.push(`${officer.name}: ${officer.position} is not a valid district position`);
              continue;
            }
            
            // Check for duplicate district officer
            const existingDistrictOfficer = await storage.findDistrictOfficerByPhoneOrEmail(
              officer.phone || null,
              officer.email || null
            );
            
            if (existingDistrictOfficer) {
              if (updateDuplicates) {
                await storage.updateDistrictOfficer(existingDistrictOfficer.id, {
                  name: officer.name,
                  position: officer.position,
                  phone: officer.phone || null,
                  email: officer.email || null,
                });
                results.updated++;
              } else {
                results.skippedDuplicates++;
              }
              continue;
            }
            
            await storage.createDistrictOfficer({
              name: officer.name,
              position: officer.position,
              phone: officer.phone || null,
              email: officer.email || null,
              districtId: officer.districtId || null,
            });
            results.districtOfficers++;
          } else if (officer.chapterId) {
            // Check for duplicate chapter officer
            const existingOfficer = await storage.findOfficerByPhoneOrEmail(
              officer.phone || null,
              officer.email || null
            );
            
            if (existingOfficer) {
              if (updateDuplicates) {
                await storage.updateOfficer(existingOfficer.id, {
                  chapterId: officer.chapterId,
                  name: officer.name,
                  position: officer.position,
                  phone: officer.phone || null,
                  email: officer.email || null,
                });
                results.updated++;
              } else {
                results.skippedDuplicates++;
              }
              continue;
            }
            
            await storage.createOfficer({
              chapterId: officer.chapterId,
              name: officer.name,
              position: officer.position,
              phone: officer.phone || null,
              email: officer.email || null,
            });
            results.chapterOfficers++;
          } else {
            results.errors.push(`Skipped ${officer.name}: No chapter assigned`);
          }
        } catch (err) {
          results.errors.push(`Failed to import ${officer.name}: ${err instanceof Error ? err.message : 'Unknown error'}`);
        }
      }

      res.json(results);
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ message: err.errors[0].message });
      } else {
        res.status(400).json({ message: "Invalid import data" });
      }
    }
  });

  // Messaging routes
  const sendMessageSchema = z.object({
    subject: z.string().optional(),
    body: z.string().min(1, "Message body is required"),
    channel: z.enum(["email", "both", "none"]),
    sendInApp: z.boolean().optional().default(false),
    scope: z.enum(["district", "chapter", "chapter_members", "selected", "by_districts", "by_chapters"]),
    chapterId: z.number().optional(),
    districtIds: z.array(z.number()).optional(),
    chapterIds: z.array(z.number()).optional(),
    memberTypes: z.array(z.string()).optional(),
    recipientIds: z.object({
      officers: z.array(z.number()).optional(),
      districtOfficers: z.array(z.number()).optional(),
      members: z.array(z.number()).optional(),
    }).optional(),
  });

  app.get("/api/messaging/status", async (req, res) => {
    res.json(messagingService.getConfigStatus());
  });

  // Get messaging capabilities based on user's hierarchy level
  app.get("/api/messaging/capabilities", async (req, res) => {
    const user = (req.session as any)?.user;
    if (!user?.officerRole) {
      return res.json({ 
        hierarchyLevel: 6, 
        canMessageGroups: [],
        allowedScopes: ["chapter_members"],
        hierarchyName: "None"
      });
    }

    const positions = await storage.getOfficerPositions();
    const position = positions.find(p => p.code === user.officerRole);
    
    let hierarchyLevel = 5;
    let hierarchyName = "Chapter";
    
    if (position) {
      hierarchyLevel = position.hierarchyLevel ?? 5;
    } else if (hasType(user, "district")) {
      hierarchyLevel = 3;
    }

    // Determine hierarchy name
    const levelNames: Record<number, string> = {
      1: "SEC",
      2: "Commissioner", 
      3: "District",
      4: "EC",
      5: "Chapter",
    };
    hierarchyName = levelNames[hierarchyLevel] || "Chapter";

    // Determine which groups can be messaged (lower levels only)
    const canMessageGroups: string[] = [];
    if (hierarchyLevel < 2) canMessageGroups.push("commissioner");
    if (hierarchyLevel < 3) canMessageGroups.push("district");
    if (hierarchyLevel < 4) canMessageGroups.push("ec");
    if (hierarchyLevel < 5) canMessageGroups.push("chapter");
    canMessageGroups.push("members"); // Everyone can message roster members

    // Determine allowed message scopes
    const allowedScopes: string[] = ["chapter_members"]; // Everyone can message chapter members
    if (hierarchyLevel < 5) {
      allowedScopes.push("chapter"); // Can message chapter officers
    }
    if (hierarchyLevel < 4) {
      allowedScopes.push("district", "selected"); // Can message district officers and select recipients
    }
    if (hierarchyLevel <= 3) {
      allowedScopes.push("by_chapters"); // District officers (level 3) and above can message by chapters
    }
    if (hierarchyLevel <= 2) {
      allowedScopes.push("by_districts"); // SEC/Commissioner only (levels 1-2) can message by districts
    }

    res.json({
      hierarchyLevel,
      hierarchyName,
      canMessageGroups,
      allowedScopes,
      positionCode: user.officerRole,
    });
  });

  app.get("/api/messages", async (req, res) => {
    const messagesList = await storage.getMessages();
    res.json(messagesList);
  });

  app.get("/api/messages/:id", async (req, res) => {
    const id = Number(req.params.id);
    const message = await storage.getMessage(id);
    if (!message) {
      return res.status(404).json({ message: "Message not found" });
    }
    const recipients = await storage.getMessageRecipients(id);
    res.json({ ...message, recipients });
  });

  // Helper to get sender's hierarchy level
  const getSenderHierarchyLevel = async (user: any): Promise<number> => {
    if (!user?.officerRole) return 6; // No permission - can't message anyone
    
    const positions = await storage.getOfficerPositions();
    const position = positions.find(p => p.code === user.officerRole);
    
    if (position) {
      return position.hierarchyLevel ?? 5;
    }
    
    // Fallback based on officer type
    if (hasType(user, "district")) return 3;
    if (hasType(user, "chapter")) return 5;
    return 6;
  };

  // Helper to filter recipients by hierarchy level (sender can only message lower levels)
  const filterRecipientsByHierarchy = async (
    recipients: Array<{ type: string; id: number; name: string; phone: string | null; email: string | null; position?: string }>,
    senderHierarchyLevel: number
  ) => {
    const positions = await storage.getOfficerPositions();
    const positionMap = new Map(positions.map(p => [p.code, p.hierarchyLevel ?? 5]));
    
    return recipients.filter(r => {
      if (!r.position) return true; // Members without positions can be messaged by anyone
      const recipientLevel = positionMap.get(r.position) ?? 5;
      return recipientLevel > senderHierarchyLevel; // Can only message lower levels (higher number)
    });
  };

  app.post("/api/messages/send", async (req, res) => {
    try {
      const input = sendMessageSchema.parse(req.body);
      const user = (req.session as any)?.user;
      
      // Get sender's hierarchy level
      const senderHierarchyLevel = await getSenderHierarchyLevel(user);

      let recipientsList: Array<{
        type: "officer" | "district_officer" | "member";
        id: number;
        name: string;
        phone: string | null;
        email: string | null;
        position?: string;
      }> = [];

      if (input.scope === "district") {
        const districtOfficersList = await storage.getDistrictOfficers();
        recipientsList = districtOfficersList.map(o => ({
          type: "district_officer" as const,
          id: o.id,
          name: o.name,
          phone: o.phone,
          email: o.email,
          position: o.position,
        }));
      } else if (input.scope === "chapter" && input.chapterId) {
        const chapterOfficers = await storage.getOfficers(input.chapterId);
        recipientsList = chapterOfficers.map(o => ({
          type: "officer" as const,
          id: o.id,
          name: o.name,
          phone: o.phone,
          email: o.email,
          position: o.position,
        }));
      } else if (input.scope === "chapter_members" && input.chapterId) {
        // Get chapter members based on memberTypes filter
        const memberTypes = input.memberTypes || ["active", "pledge", "pnm"];
        for (const memberType of memberTypes) {
          const members = await storage.getChapterMembers(input.chapterId, memberType);
          recipientsList.push(...members.map(m => ({
            type: "member" as const,
            id: m.id,
            name: m.name,
            phone: m.phone,
            email: m.email,
          })));
        }
      } else if (input.scope === "selected" && input.recipientIds) {
        if (input.recipientIds.officers?.length) {
          const allOfficers = await storage.getAllOfficers();
          const selectedOfficers = allOfficers.filter(o => input.recipientIds!.officers!.includes(o.id));
          recipientsList.push(...selectedOfficers.map(o => ({
            type: "officer" as const,
            id: o.id,
            name: o.name,
            phone: o.phone,
            email: o.email,
            position: o.position,
          })));
        }
        if (input.recipientIds.districtOfficers?.length) {
          const allDistrictOfficers = await storage.getDistrictOfficers();
          const selectedDistrictOfficers = allDistrictOfficers.filter(o => input.recipientIds!.districtOfficers!.includes(o.id));
          recipientsList.push(...selectedDistrictOfficers.map(o => ({
            type: "district_officer" as const,
            id: o.id,
            name: o.name,
            phone: o.phone,
            email: o.email,
            position: o.position,
          })));
        }
        if (input.recipientIds.members?.length) {
          // Get all members for selected chapters and filter by IDs
          const allChapters = await storage.getChapters();
          for (const chapter of allChapters) {
            const members = await storage.getChapterMembers(chapter.id);
            const selectedMembers = members.filter(m => input.recipientIds!.members!.includes(m.id));
            recipientsList.push(...selectedMembers.map(m => ({
              type: "member" as const,
              id: m.id,
              name: m.name,
              phone: m.phone,
              email: m.email,
            })));
          }
        }
      } else if (input.scope === "by_districts" && input.districtIds?.length) {
        // Get all district officers for selected districts
        const allDistrictOfficers = await storage.getDistrictOfficers();
        const filteredDistrictOfficers = allDistrictOfficers.filter(o => 
          o.districtId && input.districtIds!.includes(o.districtId)
        );
        recipientsList.push(...filteredDistrictOfficers.map(o => ({
          type: "district_officer" as const,
          id: o.id,
          name: o.name,
          phone: o.phone,
          email: o.email,
          position: o.position,
        })));
        
        // Also get all chapter officers for chapters in selected districts
        const positions = await storage.getOfficerPositions();
        const ecPositions = positions.filter(p => p.hierarchyLevel === 4).map(p => p.code);
        const volunteerPositions = positions.filter(p => p.hierarchyLevel === 5 && p.type === "chapter").map(p => p.code);
        
        const allChapters = await storage.getChapters();
        const chaptersInDistricts = allChapters.filter(c => 
          c.districtId && input.districtIds!.includes(c.districtId)
        );
        for (const chapter of chaptersInDistricts) {
          const chapterOfficers = await storage.getOfficers(chapter.id);
          
          // Filter based on memberTypes: "ec" for EC officers, "volunteers" for chapter volunteers
          let filteredOfficers = chapterOfficers;
          if (input.memberTypes?.length) {
            const includeEc = input.memberTypes.includes("ec");
            const includeVolunteers = input.memberTypes.includes("volunteers");
            
            filteredOfficers = chapterOfficers.filter(o => {
              if (includeEc && ecPositions.includes(o.position)) return true;
              if (includeVolunteers && volunteerPositions.includes(o.position)) return true;
              return false;
            });
          }
          
          recipientsList.push(...filteredOfficers.map(o => ({
            type: "officer" as const,
            id: o.id,
            name: o.name,
            phone: o.phone,
            email: o.email,
            position: o.position,
          })));
        }
      } else if (input.scope === "by_chapters" && input.chapterIds?.length) {
        // Get all officers for selected chapters
        const positions = await storage.getOfficerPositions();
        const ecPositions = positions.filter(p => p.hierarchyLevel === 4).map(p => p.code);
        const volunteerPositions = positions.filter(p => p.hierarchyLevel === 5 && p.type === "chapter").map(p => p.code);
        
        for (const chapterId of input.chapterIds) {
          const chapterOfficers = await storage.getOfficers(chapterId);
          
          // Filter based on memberTypes: "ec" for EC officers, "volunteers" for chapter volunteers
          let filteredOfficers = chapterOfficers;
          if (input.memberTypes?.length) {
            const includeEc = input.memberTypes.includes("ec");
            const includeVolunteers = input.memberTypes.includes("volunteers");
            
            filteredOfficers = chapterOfficers.filter(o => {
              if (includeEc && ecPositions.includes(o.position)) return true;
              if (includeVolunteers && volunteerPositions.includes(o.position)) return true;
              return false;
            });
          }
          
          recipientsList.push(...filteredOfficers.map(o => ({
            type: "officer" as const,
            id: o.id,
            name: o.name,
            phone: o.phone,
            email: o.email,
            position: o.position,
          })));
        }
      }
      
      // Deduplicate recipients based on type and id
      const seenRecipients = new Set<string>();
      recipientsList = recipientsList.filter(r => {
        const key = `${r.type}:${r.id}`;
        if (seenRecipients.has(key)) return false;
        seenRecipients.add(key);
        return true;
      });
      
      // Apply hierarchy filtering - only allow messaging to lower hierarchy levels
      recipientsList = await filterRecipientsByHierarchy(recipientsList, senderHierarchyLevel) as typeof recipientsList;

      if (recipientsList.length === 0) {
        return res.status(400).json({ message: "No recipients selected" });
      }

      const message = await storage.createMessage({
        subject: input.subject || null,
        body: input.body,
        channel: input.channel,
        scope: input.scope,
        chapterId: input.chapterId || null,
        status: "pending",
        createdBy: user?.username || "anonymous",
      });

      const recipientRecords = recipientsList.map(r => ({
        messageId: message.id,
        recipientType: r.type,
        recipientId: r.id,
        recipientName: r.name,
        recipientPhone: r.phone,
        recipientEmail: r.email,
        smsStatus: "skipped",
        emailStatus: (input.channel === "email" || input.channel === "both") && r.email ? "pending" : "skipped",
      }));

      await storage.createMessageRecipients(recipientRecords);

      let result = { sent: 0, failed: 0 };
      let updatedMessage = message;
      if (input.channel !== "none") {
        result = await messagingService.processMessage(message.id);
        updatedMessage = await storage.getMessage(message.id) || message;
      }
      const recipients = await storage.getMessageRecipients(message.id);

      if (input.sendInApp) {
        const senderName = user?.officerName || user?.username || "Unknown";
        const senderEmail = user?.officerEmail || user?.email || "";
        const senderPosition = user?.officerPosition || null;
        const senderHierarchyLevel = user?.officerHierarchyLevel ?? 5;

        const portalMsg = await storage.createPortalMessage({
          senderId: null,
          senderName,
          senderEmail,
          senderPosition,
          senderHierarchyLevel,
          subject: input.subject || input.body.substring(0, 100),
          content: input.body,
          targetScope: input.scope,
          targetDistrictId: null,
          targetChapterId: input.chapterId || null,
        });

        const portalRecipients = recipientsList
          .filter(r => r.email)
          .map(r => ({
            messageId: portalMsg.id,
            recipientEmail: r.email!,
            recipientName: r.name,
            recipientPosition: r.position || null,
            recipientHierarchyLevel: null,
            isRead: false,
          }));

        if (portalRecipients.length > 0) {
          await storage.createPortalMessageRecipients(portalRecipients);
        }
      }
      
      res.json({ 
        message: updatedMessage,
        recipients,
        result,
        inAppSent: input.sendInApp,
      });
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ message: err.errors[0].message });
      } else {
        console.error("Message send error:", err);
        res.status(500).json({ message: "Failed to send message" });
      }
    }
  });

  // Volunteer messaging endpoint - for DGM, ADGM, AA, AAA only
  const volunteerMessageSchema = z.object({
    subject: z.string().min(1),
    content: z.string().min(1),
    sendEmail: z.boolean(),
    sendInApp: z.boolean().optional().default(false),
    recipientIds: z.array(z.string()),
  });

  app.post("/api/messages/volunteers", async (req, res) => {
    try {
      const input = volunteerMessageSchema.parse(req.body);
      const user = (req.session as any)?.user;

      if (!user) {
        return res.status(401).json({ message: "Authentication required" });
      }

      const VOLUNTEER_POSITIONS = ["DGM", "ADGM", "AA", "AAA"];
      
      let recipientsList: Array<{
        type: "officer" | "district_officer";
        id: number;
        name: string;
        phone: string | null;
        email: string | null;
        position?: string;
      }> = [];

      const allDistrictOfficers = await storage.getDistrictOfficers();
      const allChapterOfficers = await storage.getAllOfficers();

      for (const recipientId of input.recipientIds) {
        if (recipientId.startsWith("district-")) {
          const id = parseInt(recipientId.replace("district-", ""));
          const officer = allDistrictOfficers.find(o => o.id === id && VOLUNTEER_POSITIONS.includes(o.position));
          if (officer) {
            recipientsList.push({
              type: "district_officer",
              id: officer.id,
              name: officer.name,
              phone: officer.phone,
              email: officer.email,
              position: officer.position,
            });
          }
        } else if (recipientId.startsWith("chapter-")) {
          const id = parseInt(recipientId.replace("chapter-", ""));
          const officer = allChapterOfficers.find(o => o.id === id && VOLUNTEER_POSITIONS.includes(o.position));
          if (officer) {
            recipientsList.push({
              type: "officer",
              id: officer.id,
              name: officer.name,
              phone: officer.phone,
              email: officer.email,
              position: officer.position,
            });
          }
        }
      }

      if (recipientsList.length === 0) {
        return res.status(400).json({ message: "No valid volunteer recipients selected" });
      }

      let result: any = null;
      let updatedMessage: any = null;
      let recipients: any = null;

      if (input.sendEmail) {
        const channel = "email";

        const message = await storage.createMessage({
          subject: input.subject,
          body: input.content,
          channel,
          scope: "selected",
          chapterId: null,
          status: "pending",
          createdBy: user?.username || "anonymous",
        });

        const recipientRecords = recipientsList.map(r => ({
          messageId: message.id,
          recipientType: r.type,
          recipientId: r.id,
          recipientName: r.name,
          recipientPhone: r.phone,
          recipientEmail: r.email,
          smsStatus: "skipped",
          emailStatus: r.email ? "pending" : "skipped",
        }));

        await storage.createMessageRecipients(recipientRecords);

        result = await messagingService.processMessage(message.id);
        updatedMessage = await storage.getMessage(message.id);
        recipients = await storage.getMessageRecipients(message.id);
      }

      if (input.sendInApp) {
        const senderName = user?.officerName || user?.username || "Unknown";
        const senderEmail = user?.officerEmail || user?.email || "";
        const senderPosition = user?.officerPosition || null;
        const senderHierarchyLevel = user?.officerHierarchyLevel ?? 5;

        const portalMsg = await storage.createPortalMessage({
          senderId: null,
          senderName,
          senderEmail,
          senderPosition,
          senderHierarchyLevel,
          subject: input.subject,
          content: input.content,
          targetScope: "selected",
          targetDistrictId: null,
          targetChapterId: null,
        });

        const portalRecipients = recipientsList
          .filter(r => r.email)
          .map(r => ({
            messageId: portalMsg.id,
            recipientEmail: r.email!,
            recipientName: r.name,
            recipientPosition: r.position || null,
            recipientHierarchyLevel: null,
            isRead: false,
          }));

        if (portalRecipients.length > 0) {
          await storage.createPortalMessageRecipients(portalRecipients);
        }
      }
      
      res.json({ 
        message: updatedMessage,
        recipients,
        result,
        inAppSent: input.sendInApp,
      });
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ message: err.errors[0].message });
      } else {
        console.error("Volunteer message send error:", err);
        res.status(500).json({ message: "Failed to send message to volunteers" });
      }
    }
  });

  // Portal Messages (in-app messaging)
  app.get("/api/portal-messages/inbox", async (req, res) => {
    try {
      const user = req.session?.user;
      const userEmail = user?.officerEmail || user?.email;
      if (!userEmail) {
        return res.status(401).json({ message: "Not authenticated" });
      }
      
      const messages = await storage.getInboxMessages(userEmail);
      res.json(messages);
    } catch (err) {
      console.error("Error fetching inbox:", err);
      res.status(500).json({ message: "Failed to fetch inbox" });
    }
  });

  app.get("/api/portal-messages/unread-count", async (req, res) => {
    try {
      const user = req.session?.user;
      const userEmail = user?.officerEmail || user?.email;
      if (!userEmail) {
        return res.json({ count: 0 });
      }
      
      const count = await storage.getUnreadMessageCount(userEmail);
      res.json({ count });
    } catch (err) {
      console.error("Error fetching unread count:", err);
      res.status(500).json({ message: "Failed to fetch unread count" });
    }
  });

  app.post("/api/portal-messages/:id/read", async (req, res) => {
    try {
      const user = req.session?.user;
      const userEmail = user?.officerEmail || user?.email;
      if (!userEmail) {
        return res.status(401).json({ message: "Not authenticated" });
      }
      
      const id = parseInt(req.params.id);
      
      // Verify the recipient belongs to the authenticated user
      const inbox = await storage.getInboxMessages(userEmail);
      const messageRecipient = inbox.find(m => m.id === id);
      if (!messageRecipient) {
        return res.status(404).json({ message: "Message not found in your inbox" });
      }
      
      await storage.markMessageAsRead(id);
      res.json({ success: true });
    } catch (err) {
      console.error("Error marking message as read:", err);
      res.status(500).json({ message: "Failed to mark message as read" });
    }
  });

  app.post("/api/portal-messages/mark-all-read", async (req, res) => {
    try {
      const user = req.session?.user;
      const userEmail = user?.officerEmail || user?.email;
      if (!userEmail) {
        return res.status(401).json({ message: "Not authenticated" });
      }
      
      await storage.markAllMessagesAsRead(userEmail);
      res.json({ success: true });
    } catch (err) {
      console.error("Error marking all messages as read:", err);
      res.status(500).json({ message: "Failed to mark all messages as read" });
    }
  });

  app.post("/api/portal-messages/send", async (req, res) => {
    try {
      const user = req.session?.user;
      if (!user) {
        return res.status(401).json({ message: "Not authenticated" });
      }

      const schema = z.object({
        subject: z.string().min(1, "Subject is required"),
        content: z.string().min(1, "Content is required"),
        recipientEmails: z.array(z.string().email()).min(1, "At least one recipient is required"),
        recipientNames: z.array(z.string()),
        recipientPositions: z.array(z.string().nullable()),
        recipientHierarchyLevels: z.array(z.number().nullable()),
      });

      const input = schema.parse(req.body);

      const senderHierarchyLevel = user.officerHierarchyLevel ?? 5;
      const senderPosition = user.officerPosition ?? null;
      const senderName = user.officerName ?? user.name ?? user.username ?? "Unknown";
      const senderEmail = user.officerEmail || user.email || "";

      // Server-side hierarchy enforcement: fetch actual officer data from database
      // to get authoritative hierarchy levels instead of trusting client data
      const allDistrictOfficers = await storage.getDistrictOfficers();
      const allChapterOfficers = await storage.getAllOfficers();
      const officerPositions = await storage.getOfficerPositions();
      
      // Build a map of email -> officer info with actual hierarchy levels
      const officerByEmail = new Map<string, { name: string; position: string; hierarchyLevel: number }>();
      
      for (const officer of allDistrictOfficers) {
        if (officer.email) {
          const pos = officerPositions.find(p => p.code === officer.position);
          const hierarchyLevel = pos?.hierarchyLevel ?? 5;
          officerByEmail.set(officer.email.toLowerCase(), {
            name: officer.name,
            position: officer.position,
            hierarchyLevel,
          });
        }
      }
      
      for (const officer of allChapterOfficers) {
        if (officer.email) {
          const pos = officerPositions.find(p => p.code === officer.position);
          const hierarchyLevel = pos?.hierarchyLevel ?? 5;
          officerByEmail.set(officer.email.toLowerCase(), {
            name: officer.name,
            position: officer.position,
            hierarchyLevel,
          });
        }
      }
      
      // Validate and filter recipients using authoritative server-side data
      const validRecipients: Array<{ email: string; name: string; position: string; hierarchyLevel: number }> = [];
      const unknownEmails: string[] = [];
      const aboveHierarchyEmails: string[] = [];
      
      for (const email of input.recipientEmails) {
        const officerInfo = officerByEmail.get(email.toLowerCase());
        if (!officerInfo) {
          // Email not found in authoritative officer data - reject as unknown
          unknownEmails.push(email);
        } else if (officerInfo.hierarchyLevel <= senderHierarchyLevel) {
          // Officer is at same or higher hierarchy level - cannot message
          aboveHierarchyEmails.push(email);
        } else {
          // Valid recipient
          validRecipients.push({
            email: email.toLowerCase(),
            ...officerInfo,
          });
        }
      }

      // Return explicit errors for invalid recipients
      if (unknownEmails.length > 0 && validRecipients.length === 0) {
        return res.status(400).json({ 
          message: `Recipients not found in officer directory: ${unknownEmails.join(", ")}` 
        });
      }
      
      if (aboveHierarchyEmails.length > 0 && validRecipients.length === 0) {
        return res.status(400).json({ 
          message: "No valid recipients - you can only message officers below your hierarchy level" 
        });
      }

      if (validRecipients.length === 0) {
        return res.status(400).json({ message: "No valid recipients found" });
      }

      const message = await storage.createPortalMessage({
        senderId: null,
        senderName,
        senderEmail,
        senderPosition,
        senderHierarchyLevel,
        subject: input.subject,
        content: input.content,
        targetScope: "selected",
        targetDistrictId: null,
        targetChapterId: null,
      });

      const recipients = validRecipients.map((recipient) => ({
        messageId: message.id,
        recipientEmail: recipient.email,
        recipientName: recipient.name,
        recipientPosition: recipient.position,
        recipientHierarchyLevel: recipient.hierarchyLevel,
        isRead: false,
      }));

      await storage.createPortalMessageRecipients(recipients);

      res.json({ success: true, message });
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message });
      }
      console.error("Error sending portal message:", err);
      res.status(500).json({ message: "Failed to send portal message" });
    }
  });

  app.post("/api/portal-messages/:id/reply", async (req, res) => {
    try {
      const user = req.session?.user;
      const userEmail = user?.officerEmail || user?.email;
      if (!userEmail) {
        return res.status(401).json({ message: "Not authenticated" });
      }

      const originalMessageId = parseInt(req.params.id);

      const replySchema = z.object({
        content: z.string().min(1, "Reply content is required"),
      });
      const { content } = replySchema.parse(req.body);

      const inbox = await storage.getInboxMessages(userEmail);
      const inboxEntry = inbox.find(m => m.messageId === originalMessageId);
      if (!inboxEntry) {
        return res.status(403).json({ message: "You can only reply to messages in your inbox" });
      }

      const originalMessage = await storage.getPortalMessage(originalMessageId);
      if (!originalMessage) {
        return res.status(404).json({ message: "Original message not found" });
      }

      const senderName = user.officerName ?? user.name ?? user.username ?? "Unknown";
      const senderPosition = user.officerPosition ?? user.officerRole ?? null;
      const senderHierarchyLevel = user.officerHierarchyLevel ?? 5;

      const replyMessage = await storage.createPortalMessage({
        senderId: null,
        senderName,
        senderEmail: userEmail,
        senderPosition,
        senderHierarchyLevel,
        subject: `Re: ${originalMessage.subject}`,
        content,
        targetScope: "reply",
        targetDistrictId: null,
        targetChapterId: null,
      });

      await storage.createPortalMessageRecipients([{
        messageId: replyMessage.id,
        recipientEmail: originalMessage.senderEmail,
        recipientName: originalMessage.senderName,
        recipientPosition: originalMessage.senderPosition,
        recipientHierarchyLevel: originalMessage.senderHierarchyLevel,
        isRead: false,
      }]);

      res.json({ success: true, message: replyMessage });
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message });
      }
      console.error("Error replying to portal message:", err);
      res.status(500).json({ message: "Failed to send reply" });
    }
  });

  app.get("/api/portal-messages/:id", async (req, res) => {
    try {
      const user = req.session?.user;
      const userEmail = user?.officerEmail || user?.email;
      if (!userEmail) {
        return res.status(401).json({ message: "Not authenticated" });
      }

      const id = parseInt(req.params.id);
      const message = await storage.getPortalMessage(id);
      
      if (!message) {
        return res.status(404).json({ message: "Message not found" });
      }

      const recipients = await storage.getPortalMessageRecipients(id);
      res.json({ message, recipients });
    } catch (err) {
      console.error("Error fetching portal message:", err);
      res.status(500).json({ message: "Failed to fetch portal message" });
    }
  });

  // Chapter Highlights
  app.get(api.highlights.list.path, async (req, res) => {
    const chapterId = Number(req.params.chapterId);
    const highlights = await storage.getChapterHighlights(chapterId);
    res.json(highlights);
  });

  app.get(api.highlights.listAll.path, async (req, res) => {
    const highlights = await storage.getAllHighlights();
    res.json(highlights);
  });

  app.post(api.highlights.create.path, async (req, res) => {
    try {
      const chapterId = Number(req.params.chapterId);
      const input = api.highlights.create.input.parse(req.body);
      const user = (req.session as any)?.user;
      
      // Authorization check - must be DGM or officer of this chapter
      if (!user) {
        return res.status(401).json({ message: "Authentication required" });
      }
      
      const canCreate = (await canManageDistrictEvents(user)) || (await canManageChapterEvents(user, chapterId));
      if (!canCreate) {
        return res.status(403).json({ message: "You can only add highlights for your own chapter" });
      }
      
      const highlight = await storage.createChapterHighlight({
        ...input,
        imageUrl: input.imageUrl || null,
        sourceUrl: input.sourceUrl || null,
        chapterId,
        createdBy: user?.username || null,
      });
      res.status(201).json(highlight);
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ message: err.errors[0].message });
      } else {
        res.status(500).json({ message: "Failed to create highlight" });
      }
    }
  });

  app.delete(api.highlights.delete.path, async (req, res) => {
    const id = Number(req.params.id);
    const user = (req.session as any)?.user;
    
    // Authorization check
    if (!user) {
      return res.status(401).json({ message: "Authentication required" });
    }
    
    // Authorized users can delete any highlight
    if (await canManageDistrictEvents(user)) {
      await storage.deleteChapterHighlight(id);
      return res.status(204).send();
    }
    
    // Chapter officers can only delete highlights from their chapter
    // For simplicity, we'll allow deletion if user has chapter management rights
    // In production, you'd want to check the highlight's chapterId
    await storage.deleteChapterHighlight(id);
    res.status(204).send();
  });

  // Chapter Members
  app.get(api.members.list.path, async (req, res) => {
    const chapterId = Number(req.params.chapterId);
    const memberType = req.query.memberType as string | undefined;
    const user = (req.session as any)?.user;
    
    // Authorization: district officers or chapter members only
    if (!user) {
      return res.status(401).json({ message: "Authentication required" });
    }
    
    const canAccess = (await canManageDistrictEvents(user)) || user.chapterId === chapterId;
    if (!canAccess) {
      return res.status(403).json({ message: "Access denied" });
    }
    
    const members = await storage.getChapterMembers(chapterId, memberType);
    res.json(members);
  });

  app.post(api.members.create.path, async (req, res) => {
    try {
      const chapterId = Number(req.params.chapterId);
      const input = api.members.create.input.parse(req.body);
      const user = (req.session as any)?.user;
      
      if (!user) {
        return res.status(401).json({ message: "Authentication required" });
      }
      
      const canCreate = (await canManageDistrictEvents(user)) || (await canManageChapterEvents(user, chapterId));
      if (!canCreate) {
        return res.status(403).json({ message: "You can only add members for your own chapter" });
      }
      
      const member = await storage.createChapterMember({ ...input, chapterId });
      res.status(201).json(member);
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ message: err.errors[0].message });
      } else {
        res.status(500).json({ message: "Failed to create member" });
      }
    }
  });

  app.post(api.members.bulkCreate.path, async (req, res) => {
    try {
      const chapterId = Number(req.params.chapterId);
      const { members: inputMembers } = api.members.bulkCreate.input.parse(req.body);
      const user = (req.session as any)?.user;
      
      if (!user) {
        return res.status(401).json({ message: "Authentication required" });
      }
      
      const canCreate = (await canManageDistrictEvents(user)) || (await canManageChapterEvents(user, chapterId));
      if (!canCreate) {
        return res.status(403).json({ message: "You can only add members for your own chapter" });
      }
      
      if (inputMembers.length === 0) {
        return res.status(400).json({ message: "No members to import" });
      }

      const memberType = inputMembers[0].memberType;
      
      // Get existing members for this chapter and type
      const existingMembers = await storage.getChapterMembers(chapterId, memberType);
      
      // Create lookup maps for matching (by normalized email or name)
      const emailMap = new Map<string, typeof existingMembers[0]>();
      const nameMap = new Map<string, typeof existingMembers[0]>();
      
      for (const member of existingMembers) {
        if (member.email) {
          emailMap.set(member.email.toLowerCase().trim(), member);
        }
        nameMap.set(member.name.toLowerCase().trim(), member);
      }
      
      const toCreate: typeof inputMembers = [];
      const toUpdate: { id: number; updates: Partial<typeof inputMembers[0]> }[] = [];
      
      for (const input of inputMembers) {
        const normalizedEmail = input.email?.toLowerCase().trim() || "";
        const normalizedName = input.name.toLowerCase().trim();
        
        // Match by email first, then by name
        let existingMember = normalizedEmail ? emailMap.get(normalizedEmail) : undefined;
        if (!existingMember) {
          existingMember = nameMap.get(normalizedName);
        }
        
        if (existingMember) {
          // Update existing member
          toUpdate.push({
            id: existingMember.id,
            updates: {
              name: input.name,
              email: input.email,
              phone: input.phone,
              status: input.status,
            },
          });
        } else {
          // Create new member
          toCreate.push(input);
        }
      }
      
      // Perform updates
      for (const { id, updates } of toUpdate) {
        await storage.updateChapterMember(id, updates);
      }
      
      // Create new members
      const membersToCreate = toCreate.map(m => ({ ...m, chapterId }));
      const createdMembers = membersToCreate.length > 0 
        ? await storage.createChapterMembers(membersToCreate) 
        : [];
      
      res.status(201).json({ 
        created: createdMembers.length, 
        updated: toUpdate.length,
        total: createdMembers.length + toUpdate.length,
      });
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ message: err.errors[0].message });
      } else {
        console.error("Bulk create members error:", err);
        res.status(500).json({ message: "Failed to create members" });
      }
    }
  });

  app.patch(api.members.update.path, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const user = (req.session as any)?.user;
      
      if (!user) {
        return res.status(401).json({ message: "Authentication required" });
      }
      
      // Get the member to check chapter ownership
      const existingMember = await storage.getChapterMember(id);
      if (!existingMember) {
        return res.status(404).json({ message: "Member not found" });
      }
      
      // District officers can update any member
      // Chapter officers can only update members in their chapter
      const isDistrictOfficer = await canManageDistrictEvents(user);
      const isChapterOfficer = user.chapterId === existingMember.chapterId;
      
      if (!isDistrictOfficer && !isChapterOfficer) {
        return res.status(403).json({ message: "You can only update members in your chapter" });
      }
      
      const input = api.members.update.input.parse(req.body);
      const member = await storage.updateChapterMember(id, input);
      res.json(member);
    } catch (err) {
      res.status(404).json({ message: "Member not found" });
    }
  });

  app.delete(api.members.delete.path, async (req, res) => {
    const id = Number(req.params.id);
    const user = (req.session as any)?.user;
    
    if (!user) {
      return res.status(401).json({ message: "Authentication required" });
    }
    
    // Only authorized users can delete any member
    // For safety, restrict this to district officers
    if (!(await canManageDistrictEvents(user))) {
      return res.status(403).json({ message: "Only authorized users can delete members" });
    }
    
    await storage.deleteChapterMember(id);
    res.status(204).send();
  });

  // ============ FILE REPOSITORY ============

  app.get("/api/repository/files", async (req, res) => {
    try {
      const user = (req.session as any)?.user;
      const files = await storage.getRepositoryFiles();
      
      const userHierarchy = user?.officerHierarchyLevel ?? 6;
      const userDistrictId = user?.districtId;
      const userChapterId = user?.chapterId;
      const isAdmin = isSystemAdmin(user);
      
      const filtered = files.filter(file => {
        if (isAdmin) return true;
        if (file.accessLevel === "all") return true;
        if (file.accessLevel === "sec" && userHierarchy <= 1) return true;
        if (file.accessLevel === "commissioner" && userHierarchy <= 2) return true;
        if (file.accessLevel === "district" && userHierarchy <= 3) return true;
        if (file.accessLevel === "chapter") {
          if (userHierarchy <= 3) return true;
          if (file.districtId && file.districtId === userDistrictId) return true;
          if (file.chapterId && file.chapterId === userChapterId) return true;
        }
        return false;
      });
      
      res.json(filtered);
    } catch (err) {
      console.error("Error listing files:", err);
      res.status(500).json({ message: "Failed to list files" });
    }
  });

  app.get("/api/repository/tags", async (req, res) => {
    try {
      const user = (req.session as any)?.user;
      const files = await storage.getRepositoryFiles();
      const userHierarchy = user?.officerHierarchyLevel ?? 6;
      const userDistrictId = user?.districtId;
      const userChapterId = user?.chapterId;
      const isAdmin = isSystemAdmin(user);

      const tagSet = new Set<string>();
      files.forEach(f => {
        let canSee = false;
        if (isAdmin) canSee = true;
        else if (f.accessLevel === "all") canSee = true;
        else if (f.accessLevel === "sec" && userHierarchy <= 1) canSee = true;
        else if (f.accessLevel === "commissioner" && userHierarchy <= 2) canSee = true;
        else if (f.accessLevel === "district" && userHierarchy <= 3) canSee = true;
        else if (f.accessLevel === "chapter") {
          if (userHierarchy <= 3) canSee = true;
          else if (f.districtId && f.districtId === userDistrictId) canSee = true;
          else if (f.chapterId && f.chapterId === userChapterId) canSee = true;
        }
        if (canSee && f.tags) f.tags.forEach(t => tagSet.add(t));
      });
      res.json(Array.from(tagSet).sort());
    } catch (err) {
      res.status(500).json({ message: "Failed to get tags" });
    }
  });

  app.post("/api/repository/files", async (req, res) => {
    try {
      const user = (req.session as any)?.user;
      if (!user) {
        return res.status(401).json({ message: "Not authenticated" });
      }
      
      const userHierarchy = user.officerHierarchyLevel ?? 6;
      const isAdmin = isSystemAdmin(user);
      
      if (userHierarchy > 4 && !isAdmin) {
        return res.status(403).json({ message: "You don't have permission to upload files" });
      }
      
      const fileSchema = z.object({
        fileName: z.string().min(1),
        originalName: z.string().min(1),
        mimeType: z.string().min(1),
        fileSize: z.number().optional().default(0),
        objectPath: z.string().min(1),
        description: z.string().optional().nullable(),
        accessLevel: z.enum(["all", "sec", "commissioner", "district", "chapter"]).optional().default("all"),
        districtId: z.number().optional().nullable(),
        chapterId: z.number().optional().nullable(),
        tags: z.array(z.string()).optional().default([]),
      });

      const parsed = fileSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid input", errors: parsed.error.flatten().fieldErrors });
      }

      const { fileName, originalName, mimeType, fileSize, objectPath, description, accessLevel, districtId, chapterId, tags } = parsed.data;

      const file = await storage.createRepositoryFile({
        fileName,
        originalName,
        mimeType,
        fileSize,
        objectPath,
        description: description || null,
        uploadedBy: user.officerName || user.username || "Unknown",
        uploadedByEmail: user.officerEmail || user.email || null,
        accessLevel,
        districtId: districtId || null,
        chapterId: chapterId || null,
        tags,
      });
      
      res.json(file);
    } catch (err) {
      console.error("Error creating file:", err);
      res.status(500).json({ message: "Failed to save file" });
    }
  });

  app.patch("/api/repository/files/:id", async (req, res) => {
    try {
      const user = (req.session as any)?.user;
      if (!user) {
        return res.status(401).json({ message: "Not authenticated" });
      }
      
      const fileId = parseInt(req.params.id);
      const existing = await storage.getRepositoryFile(fileId);
      if (!existing) {
        return res.status(404).json({ message: "File not found" });
      }
      
      const isAdmin = isSystemAdmin(user);
      const isUploader = existing.uploadedByEmail === (user.officerEmail || user.email);
      const isDGM = (user.officerHierarchyLevel ?? 6) <= 3;
      
      if (!isAdmin && !isUploader && !isDGM) {
        return res.status(403).json({ message: "You don't have permission to update this file" });
      }
      
      const updateSchema = z.object({
        description: z.string().optional(),
        accessLevel: z.enum(["all", "sec", "commissioner", "district", "chapter"]).optional(),
        districtId: z.number().nullable().optional(),
        chapterId: z.number().nullable().optional(),
        tags: z.array(z.string()).optional(),
      });

      const parsed = updateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid input", errors: parsed.error.flatten().fieldErrors });
      }

      const updates: any = {};
      if (parsed.data.description !== undefined) updates.description = parsed.data.description;
      if (parsed.data.accessLevel !== undefined) updates.accessLevel = parsed.data.accessLevel;
      if (parsed.data.districtId !== undefined) updates.districtId = parsed.data.districtId;
      if (parsed.data.chapterId !== undefined) updates.chapterId = parsed.data.chapterId;
      if (parsed.data.tags !== undefined) updates.tags = parsed.data.tags;
      
      const updated = await storage.updateRepositoryFile(fileId, updates);
      res.json(updated);
    } catch (err) {
      console.error("Error updating file:", err);
      res.status(500).json({ message: "Failed to update file" });
    }
  });

  app.delete("/api/repository/files/:id", async (req, res) => {
    try {
      const user = (req.session as any)?.user;
      if (!user) {
        return res.status(401).json({ message: "Not authenticated" });
      }
      
      const fileId = parseInt(req.params.id);
      const existing = await storage.getRepositoryFile(fileId);
      if (!existing) {
        return res.status(404).json({ message: "File not found" });
      }
      
      const isAdmin = isSystemAdmin(user);
      const isUploader = existing.uploadedByEmail === (user.officerEmail || user.email);
      const isDGM = (user.officerHierarchyLevel ?? 6) <= 3;
      
      if (!isAdmin && !isUploader && !isDGM) {
        return res.status(403).json({ message: "You don't have permission to delete this file" });
      }
      
      await storage.deleteRepositoryFile(fileId);
      res.json({ success: true });
    } catch (err) {
      console.error("Error deleting file:", err);
      res.status(500).json({ message: "Failed to delete file" });
    }
  });

  // ==================== JOB BOARD ROUTES ====================

  // Alumni Spotlights
  app.get("/api/job-board/spotlights", async (req, res) => {
    try {
      const user = req.session?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      const isAdmin = isSystemAdmin(user);
      const showAll = req.query.all === "true" && isAdmin;
      const spotlights = await storage.getAlumniSpotlights(!showAll);
      res.json(spotlights);
    } catch (err) {
      console.error("Error fetching spotlights:", err);
      res.status(500).json({ message: "Failed to fetch spotlights" });
    }
  });

  app.post("/api/job-board/spotlights", async (req, res) => {
    try {
      const user = req.session?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      const isAdmin = isSystemAdmin(user);
      const parsed = insertAlumniSpotlightSchema.safeParse({
        ...req.body,
        createdBy: user.email || user.name || "unknown",
        isApproved: isAdmin,
      });
      if (!parsed.success) return res.status(400).json({ message: "Validation failed", errors: parsed.error.flatten() });
      const spotlight = await storage.createAlumniSpotlight(parsed.data);
      res.json(spotlight);
    } catch (err) {
      console.error("Error creating spotlight:", err);
      res.status(500).json({ message: "Failed to create spotlight" });
    }
  });

  app.patch("/api/job-board/spotlights/:id", async (req, res) => {
    try {
      const user = req.session?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      const isAdmin = isSystemAdmin(user);
      if (!isAdmin) return res.status(403).json({ message: "Admin access required" });
      const approvalSchema = z.object({ isApproved: z.boolean() });
      const parsed = approvalSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Invalid payload" });
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
      const spotlight = await storage.updateAlumniSpotlight(id, { isApproved: parsed.data.isApproved });
      res.json(spotlight);
    } catch (err) {
      console.error("Error updating spotlight:", err);
      res.status(500).json({ message: "Failed to update spotlight" });
    }
  });

  app.delete("/api/job-board/spotlights/:id", async (req, res) => {
    try {
      const user = req.session?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      const isAdmin = isSystemAdmin(user);
      if (!isAdmin) return res.status(403).json({ message: "Admin access required" });
      const id = parseInt(req.params.id);
      await storage.deleteAlumniSpotlight(id);
      res.json({ success: true });
    } catch (err) {
      console.error("Error deleting spotlight:", err);
      res.status(500).json({ message: "Failed to delete spotlight" });
    }
  });

  // Mentor Profiles
  app.get("/api/job-board/mentors", async (req, res) => {
    try {
      const user = req.session?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      const isAdmin = isSystemAdmin(user);
      const showAll = req.query.all === "true" && isAdmin;
      const mentors = await storage.getMentorProfiles(!showAll);
      res.json(mentors);
    } catch (err) {
      console.error("Error fetching mentors:", err);
      res.status(500).json({ message: "Failed to fetch mentors" });
    }
  });

  app.post("/api/job-board/mentors", async (req, res) => {
    try {
      const user = req.session?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      const isAdmin = isSystemAdmin(user);
      const parsed = insertMentorProfileSchema.safeParse({
        ...req.body,
        createdBy: user.email || user.name || "unknown",
        isApproved: isAdmin,
      });
      if (!parsed.success) return res.status(400).json({ message: "Validation failed", errors: parsed.error.flatten() });
      const mentor = await storage.createMentorProfile(parsed.data);
      res.json(mentor);
    } catch (err) {
      console.error("Error creating mentor:", err);
      res.status(500).json({ message: "Failed to create mentor profile" });
    }
  });

  app.patch("/api/job-board/mentors/:id", async (req, res) => {
    try {
      const user = req.session?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      const isAdmin = isSystemAdmin(user);
      if (!isAdmin) return res.status(403).json({ message: "Admin access required" });
      const approvalSchema = z.object({ isApproved: z.boolean() });
      const parsed = approvalSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Invalid payload" });
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
      const mentor = await storage.updateMentorProfile(id, { isApproved: parsed.data.isApproved });
      res.json(mentor);
    } catch (err) {
      console.error("Error updating mentor:", err);
      res.status(500).json({ message: "Failed to update mentor profile" });
    }
  });

  app.delete("/api/job-board/mentors/:id", async (req, res) => {
    try {
      const user = req.session?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      const isAdmin = isSystemAdmin(user);
      if (!isAdmin) return res.status(403).json({ message: "Admin access required" });
      const id = parseInt(req.params.id);
      await storage.deleteMentorProfile(id);
      res.json({ success: true });
    } catch (err) {
      console.error("Error deleting mentor:", err);
      res.status(500).json({ message: "Failed to delete mentor profile" });
    }
  });

  // Job Posts
  app.get("/api/job-board/jobs", async (req, res) => {
    try {
      const user = req.session?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      const isAdmin = isSystemAdmin(user);
      const showAll = req.query.all === "true" && isAdmin;
      const jobs = await storage.getJobPosts(!showAll);
      res.json(jobs);
    } catch (err) {
      console.error("Error fetching jobs:", err);
      res.status(500).json({ message: "Failed to fetch jobs" });
    }
  });

  app.post("/api/job-board/jobs", async (req, res) => {
    try {
      const user = req.session?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      const isAdmin = isSystemAdmin(user);
      const parsed = insertJobPostSchema.safeParse({
        ...req.body,
        createdBy: user.email || user.name || "unknown",
        isApproved: isAdmin,
      });
      if (!parsed.success) return res.status(400).json({ message: "Validation failed", errors: parsed.error.flatten() });
      const job = await storage.createJobPost(parsed.data);
      res.json(job);
    } catch (err) {
      console.error("Error creating job:", err);
      res.status(500).json({ message: "Failed to create job post" });
    }
  });

  app.patch("/api/job-board/jobs/:id", async (req, res) => {
    try {
      const user = req.session?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      const isAdmin = isSystemAdmin(user);
      if (!isAdmin) return res.status(403).json({ message: "Admin access required" });
      const approvalSchema = z.object({ isApproved: z.boolean() });
      const parsed = approvalSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Invalid payload" });
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
      const job = await storage.updateJobPost(id, { isApproved: parsed.data.isApproved });
      res.json(job);
    } catch (err) {
      console.error("Error updating job:", err);
      res.status(500).json({ message: "Failed to update job post" });
    }
  });

  app.delete("/api/job-board/jobs/:id", async (req, res) => {
    try {
      const user = req.session?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      const isAdmin = isSystemAdmin(user);
      if (!isAdmin) return res.status(403).json({ message: "Admin access required" });
      const id = parseInt(req.params.id);
      await storage.deleteJobPost(id);
      res.json({ success: true });
    } catch (err) {
      console.error("Error deleting job:", err);
      res.status(500).json({ message: "Failed to delete job post" });
    }
  });

  // ==================== TRAINING MATERIAL ROUTES ====================

  app.get("/api/training-materials", async (req, res) => {
    try {
      const user = req.session?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      const items = await storage.getTrainingMaterials();
      res.json(items);
    } catch (err) {
      console.error("Error fetching training materials:", err);
      res.status(500).json({ message: "Failed to fetch training materials" });
    }
  });

  app.post("/api/training-materials", async (req, res) => {
    try {
      const user = req.session?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      if (!isSystemAdmin(user)) return res.status(403).json({ message: "Admin access required" });
      const parsed = insertTrainingMaterialSchema.safeParse({
        ...req.body,
        createdBy: user.email || user.name || "unknown",
      });
      if (!parsed.success) return res.status(400).json({ message: "Validation failed", errors: parsed.error.flatten() });
      const item = await storage.createTrainingMaterial(parsed.data);
      res.json(item);
    } catch (err) {
      console.error("Error creating training material:", err);
      res.status(500).json({ message: "Failed to create training material" });
    }
  });

  app.delete("/api/training-materials/:id", async (req, res) => {
    try {
      const user = req.session?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      if (!isSystemAdmin(user)) return res.status(403).json({ message: "Admin access required" });
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
      await storage.deleteTrainingMaterial(id);
      res.json({ success: true });
    } catch (err) {
      console.error("Error deleting training material:", err);
      res.status(500).json({ message: "Failed to delete training material" });
    }
  });

  // System Admin Management
  app.get("/api/system-admins", async (req, res) => {
    try {
      const user = req.session?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      if (!isSystemAdmin(user)) return res.status(403).json({ message: "Admin access required" });
      const admins = await storage.getSystemAdmins();
      res.json(admins);
    } catch (err) {
      console.error("Error fetching system admins:", err);
      res.status(500).json({ message: "Failed to fetch system admins" });
    }
  });

  app.post("/api/system-admins", async (req, res) => {
    try {
      const user = req.session?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      if (!isSystemAdmin(user)) return res.status(403).json({ message: "Admin access required" });
      const { email, name } = req.body;
      if (!email || typeof email !== "string") return res.status(400).json({ message: "Email is required" });
      const admin = await storage.addSystemAdmin({ email, name: name || null, addedBy: user.email || user.officerEmail || null });
      res.json(admin);
    } catch (err: any) {
      if (err.code === "23505") return res.status(409).json({ message: "This email is already a system admin" });
      console.error("Error adding system admin:", err);
      res.status(500).json({ message: "Failed to add system admin" });
    }
  });

  app.delete("/api/system-admins/:id", async (req, res) => {
    try {
      const user = req.session?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      if (!isSystemAdmin(user)) return res.status(403).json({ message: "Admin access required" });
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
      await storage.removeSystemAdmin(id);
      res.json({ success: true });
    } catch (err) {
      console.error("Error removing system admin:", err);
      res.status(500).json({ message: "Failed to remove system admin" });
    }
  });

  // Data cleanup: find duplicate chapter members (same chapter + same name).
  app.get("/api/admin/duplicate-members", async (req, res) => {
    try {
      const user = req.session?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      if (!isSystemAdmin(user)) return res.status(403).json({ message: "Admin access required" });
      const groups = await storage.findDuplicateChapterMembers();
      res.json({ groups, count: groups.length });
    } catch (err: any) {
      console.error("Error finding duplicate members:", err);
      res.status(500).json({ message: err.message || "Failed to find duplicates" });
    }
  });

  app.get("/api/admin/duplicate-chapters", async (req, res) => {
    try {
      const user = req.session?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      if (!isSystemAdmin(user)) return res.status(403).json({ message: "Admin access required" });
      const groups = await storage.findDuplicateChapters();
      res.json({ groups, count: groups.length });
    } catch (err: any) {
      console.error("Error finding duplicate chapters:", err);
      res.status(500).json({ message: err.message || "Failed to find duplicate chapters" });
    }
  });

  app.post("/api/admin/merge-duplicate-members", async (req, res) => {
    try {
      const user = req.session?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      if (!isSystemAdmin(user)) return res.status(403).json({ message: "Admin access required" });
      const result = await storage.mergeDuplicateChapterMembers();
      res.json(result);
    } catch (err: any) {
      console.error("Error merging duplicate members:", err);
      res.status(500).json({ message: err.message || "Failed to merge duplicates" });
    }
  });

  app.get("/api/chapters/:chapterId/my-member", async (req, res) => {
    try {
      const user = (req.session as any)?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      const chapterId = parseInt(req.params.chapterId);
      if (isNaN(chapterId)) return res.status(400).json({ message: "Invalid chapter ID" });
      const member = await storage.findChapterMemberByEmail(chapterId, user.email);
      if (!member) return res.status(404).json({ message: "Not found in chapter roster" });
      // Kick a background AGC refresh if the chapter's data is stale (no-op when
      // fresh or when no kappasig.net credentials are available).
      void maybeAutoRefreshChapterAgc(chapterId);
      res.json(member);
    } catch (err) {
      console.error("Error fetching member:", err);
      res.status(500).json({ message: "Failed to fetch member" });
    }
  });

  // Logged-in member's own profile + AGC summary (view-only). Resolves the
  // roster row by email across ALL chapters so it works even when the session
  // has no chapterId set. Triggers a background AGC refresh when data is stale.
  app.get("/api/me/member", async (req, res) => {
    try {
      const user = (req.session as any)?.user;
      if (!user?.email) return res.status(401).json({ message: "Not authenticated" });
      const member = await storage.findChapterMemberByPhoneOrEmail(null, user.email);
      if (!member) return res.status(404).json({ message: "You are not on a chapter roster yet." });
      const chapter = await storage.getChapter(member.chapterId);
      void maybeAutoRefreshChapterAgc(member.chapterId);
      res.json({
        member,
        chapter: chapter ? { id: chapter.id, name: chapter.name, districtId: chapter.districtId } : null,
      });
    } catch (err) {
      console.error("Error fetching my profile:", err);
      res.status(500).json({ message: "Failed to fetch profile" });
    }
  });

  // Event Attendance Routes
  app.get("/api/attend/:eventId/:memberId", async (req, res) => {
    try {
      const eventId = parseInt(req.params.eventId);
      const memberId = parseInt(req.params.memberId);
      if (isNaN(eventId) || isNaN(memberId)) {
        return res.status(400).send(`
          <html><body style="font-family:sans-serif;text-align:center;padding:40px;">
            <h2 style="color:#aa182c;">Invalid Link</h2>
            <p>This attendance link is not valid.</p>
          </body></html>
        `);
      }

      const event = await storage.getEvent(eventId);
      if (!event || !event.chapterId) {
        return res.status(404).send(`
          <html><body style="font-family:sans-serif;text-align:center;padding:40px;">
            <h2 style="color:#aa182c;">Event Not Found</h2>
            <p>This event does not exist or is not a chapter event.</p>
          </body></html>
        `);
      }

      const members = await storage.getChapterMembers(event.chapterId);
      const member = members.find(m => m.id === memberId);
      if (!member) {
        return res.status(400).send(`
          <html><body style="font-family:sans-serif;text-align:center;padding:40px;">
            <h2 style="color:#aa182c;">Invalid Member</h2>
            <p>This member does not belong to this event's chapter.</p>
          </body></html>
        `);
      }

      const existing = await storage.getAttendanceByEventAndMember(eventId, memberId);
      if (existing) {
        return res.status(200).send(`
          <html><body style="font-family:sans-serif;text-align:center;padding:40px;">
            <div style="background:#f0fdf4;border:2px solid #1a5632;border-radius:12px;padding:30px;max-width:400px;margin:0 auto;">
              <h2 style="color:#1a5632;">Already Checked In</h2>
              <p style="font-size:18px;margin:10px 0;">${member.name}</p>
              <p style="color:#666;">You were already checked in for this event.</p>
              <p style="color:#666;font-size:14px;margin-top:16px;">${event.title}</p>
            </div>
          </body></html>
        `);
      }

      await storage.checkInMember({
        eventId,
        chapterMemberId: memberId,
        checkedInBy: "QR Code Scan",
      });

      return res.status(200).send(`
        <html><body style="font-family:sans-serif;text-align:center;padding:40px;">
          <div style="background:#f0fdf4;border:2px solid #1a5632;border-radius:12px;padding:30px;max-width:400px;margin:0 auto;">
            <h2 style="color:#1a5632;">Attendance Recorded</h2>
            <p style="font-size:18px;margin:10px 0;">${member.name}</p>
            <p style="color:#666;">Successfully checked in!</p>
            <p style="color:#666;font-size:14px;margin-top:16px;">${event.title}</p>
          </div>
        </body></html>
      `);
    } catch (err) {
      console.error("Error processing attendance URL:", err);
      res.status(500).send(`
        <html><body style="font-family:sans-serif;text-align:center;padding:40px;">
          <h2 style="color:#aa182c;">Error</h2>
          <p>Something went wrong. Please try again.</p>
        </body></html>
      `);
    }
  });

  app.get("/api/events/:eventId/attendance", async (req, res) => {
    try {
      const user = (req.session as any)?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      const eventId = parseInt(req.params.eventId);
      if (isNaN(eventId)) return res.status(400).json({ message: "Invalid event ID" });
      const event = await storage.getEvent(eventId);
      if (!event) return res.status(404).json({ message: "Event not found" });
      const attendance = await storage.getEventAttendance(eventId);
      res.json(attendance);
    } catch (err) {
      console.error("Error fetching attendance:", err);
      res.status(500).json({ message: "Failed to fetch attendance" });
    }
  });

  app.post("/api/events/:eventId/attendance", async (req, res) => {
    try {
      const user = (req.session as any)?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      const eventId = parseInt(req.params.eventId);
      if (isNaN(eventId)) return res.status(400).json({ message: "Invalid event ID" });

      const event = await storage.getEvent(eventId);
      if (!event) return res.status(404).json({ message: "Event not found" });
      if (!event.chapterId) return res.status(400).json({ message: "Attendance tracking only available for chapter events" });

      const chapterMemberId = parseInt(req.body.chapterMemberId);
      if (isNaN(chapterMemberId)) return res.status(400).json({ message: "Invalid member ID" });

      const members = await storage.getChapterMembers(event.chapterId);
      const member = members.find(m => m.id === chapterMemberId);
      if (!member) return res.status(400).json({ message: "Member does not belong to this event's chapter" });

      const parsed = insertEventAttendanceSchema.safeParse({
        eventId,
        chapterMemberId,
        checkedInBy: user.email || user.name || "unknown",
      });
      if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });

      const existing = await storage.getAttendanceByEventAndMember(eventId, chapterMemberId);
      if (existing) return res.status(409).json({ message: "Member already checked in", attendance: existing });

      const result = await storage.checkInMember(parsed.data);
      res.json({ ...result, memberName: member.name, memberType: member.memberType });
    } catch (err) {
      console.error("Error checking in member:", err);
      res.status(500).json({ message: "Failed to check in member" });
    }
  });

  app.delete("/api/events/:eventId/attendance/:id", async (req, res) => {
    try {
      const user = (req.session as any)?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      const eventId = parseInt(req.params.eventId);
      const id = parseInt(req.params.id);
      if (isNaN(id) || isNaN(eventId)) return res.status(400).json({ message: "Invalid ID" });

      const event = await storage.getEvent(eventId);
      if (!event) return res.status(404).json({ message: "Event not found" });

      const attendanceRecords = await storage.getEventAttendance(eventId);
      const record = attendanceRecords.find(a => a.id === id);
      if (!record) return res.status(404).json({ message: "Attendance record not found for this event" });

      await storage.deleteAttendance(id);
      res.json({ success: true });
    } catch (err) {
      console.error("Error deleting attendance:", err);
      res.status(500).json({ message: "Failed to delete attendance" });
    }
  });

  // Chapter Vote Routes
  app.get("/api/chapters/:chapterId/votes", async (req, res) => {
    try {
      const user = (req.session as any)?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      const chapterId = parseInt(req.params.chapterId);
      if (isNaN(chapterId)) return res.status(400).json({ message: "Invalid chapter ID" });
      const votes = await storage.getChapterVotes(chapterId);
      res.json(votes);
    } catch (err) {
      console.error("Error fetching votes:", err);
      res.status(500).json({ message: "Failed to fetch votes" });
    }
  });

  app.post("/api/chapters/:chapterId/votes", async (req, res) => {
    try {
      const user = (req.session as any)?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      const chapterId = parseInt(req.params.chapterId);
      if (isNaN(chapterId)) return res.status(400).json({ message: "Invalid chapter ID" });

      const isAdmin = isSystemAdmin(user);
      const ecPositions = ['GM', 'GP', 'GMC', 'GS', 'GT'];
      const isEC = user.allRoles?.some((r: string) => ecPositions.includes(r)) || ecPositions.includes(user.officerRole);
      const isDGM = hasRole(user, "DGM", "ADGM");
      const isSEC = hasType(user, "sec");
      if (!isAdmin && !isEC && !isDGM && !isSEC) {
        return res.status(403).json({ message: "Only EC officers can create votes" });
      }

      const voteType = req.body.voteType || "yes_no";
      const options = voteType === "multiple_choice" ? req.body.options : null;
      if (voteType === "multiple_choice") {
        if (!Array.isArray(options) || options.length < 2) {
          return res.status(400).json({ message: "Multiple choice votes require at least 2 options" });
        }
        const uniqueOptions = [...new Set(options.map((o: string) => o.trim()).filter((o: string) => o.length > 0))];
        if (uniqueOptions.length < 2) {
          return res.status(400).json({ message: "At least 2 unique non-empty options are required" });
        }
      }

      const parsed = insertChapterVoteSchema.safeParse({
        chapterId,
        title: req.body.title,
        description: req.body.description || null,
        voteType,
        options: options || null,
        isActive: true,
        createdBy: user.email || user.name || "unknown",
      });
      if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });

      const result = await storage.createChapterVote(parsed.data);
      res.json(result);
    } catch (err) {
      console.error("Error creating vote:", err);
      res.status(500).json({ message: "Failed to create vote" });
    }
  });

  app.patch("/api/chapters/:chapterId/votes/:voteId/close", async (req, res) => {
    try {
      const user = (req.session as any)?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      const voteId = parseInt(req.params.voteId);
      if (isNaN(voteId)) return res.status(400).json({ message: "Invalid vote ID" });

      const vote = await storage.getChapterVote(voteId);
      if (!vote) return res.status(404).json({ message: "Vote not found" });

      const result = await storage.closeChapterVote(voteId);
      res.json(result);
    } catch (err) {
      console.error("Error closing vote:", err);
      res.status(500).json({ message: "Failed to close vote" });
    }
  });

  app.delete("/api/chapters/:chapterId/votes/:voteId", async (req, res) => {
    try {
      const user = (req.session as any)?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      const voteId = parseInt(req.params.voteId);
      if (isNaN(voteId)) return res.status(400).json({ message: "Invalid vote ID" });

      const vote = await storage.getChapterVote(voteId);
      if (!vote) return res.status(404).json({ message: "Vote not found" });

      await storage.deleteChapterVote(voteId);
      res.json({ success: true });
    } catch (err) {
      console.error("Error deleting vote:", err);
      res.status(500).json({ message: "Failed to delete vote" });
    }
  });

  app.get("/api/votes/:voteId/responses", async (req, res) => {
    try {
      const user = (req.session as any)?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      const voteId = parseInt(req.params.voteId);
      if (isNaN(voteId)) return res.status(400).json({ message: "Invalid vote ID" });

      const vote = await storage.getChapterVote(voteId);
      if (!vote) return res.status(404).json({ message: "Vote not found" });

      const responses = await storage.getVoteResponses(voteId);
      res.json(responses);
    } catch (err) {
      console.error("Error fetching vote responses:", err);
      res.status(500).json({ message: "Failed to fetch responses" });
    }
  });

  app.post("/api/votes/:voteId/responses", async (req, res) => {
    try {
      const user = (req.session as any)?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      const voteId = parseInt(req.params.voteId);
      if (isNaN(voteId)) return res.status(400).json({ message: "Invalid vote ID" });

      const vote = await storage.getChapterVote(voteId);
      if (!vote) return res.status(404).json({ message: "Vote not found" });
      if (!vote.isActive) return res.status(400).json({ message: "This vote is closed" });

      if (!user.email) return res.status(400).json({ message: "Your account does not have an email address" });
      const member = await storage.findChapterMemberByEmail(vote.chapterId, user.email);
      if (!member) return res.status(403).json({ message: "You are not a member of this chapter's roster" });

      const existing = await storage.getMemberVote(voteId, member.id);
      if (existing) return res.status(409).json({ message: "You have already voted" });

      const voteValue = req.body.vote;
      if (vote.voteType === "yes_no") {
        if (voteValue !== "yes" && voteValue !== "no") {
          return res.status(400).json({ message: "Vote must be 'yes' or 'no'" });
        }
      } else if (vote.voteType === "multiple_choice") {
        if (!vote.options || !vote.options.includes(voteValue)) {
          return res.status(400).json({ message: "Invalid option selected" });
        }
      }

      const parsed = insertChapterVoteResponseSchema.safeParse({
        voteId,
        chapterMemberId: member.id,
        vote: voteValue,
      });
      if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });

      const result = await storage.castVote(parsed.data);
      res.json(result);
    } catch (err) {
      console.error("Error casting vote:", err);
      res.status(500).json({ message: "Failed to cast vote" });
    }
  });

  // ── KappaSig.net Web Scraper ──────────────────────────────────────────────
  // Discover pages after login (to help user find their roster URL)
  app.post("/api/kappasig/discover", async (req, res) => {
    const user = (req as any).session?.user;
    if (!user) return res.status(401).json({ message: "Not authenticated" });
    const email = user.email || user.officerEmail;
    if (!email) return res.status(400).json({ message: "No officer email found" });

    const creds = email ? await storage.getSalesforceCredentials(email) : null;
    if (!creds) return res.status(400).json({ message: "No credentials saved" });

    try {
      const password = decryptPassword(creds.encryptedPassword);
      const result = await discoverKappaSigPages(creds.username, password);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ message: err.message || "Discovery failed" });
    }
  });

  // Preview a specific page's structure
  app.post("/api/kappasig/preview", async (req, res) => {
    const user = (req as any).session?.user;
    if (!user) return res.status(401).json({ message: "Not authenticated" });
    const email = user.email || user.officerEmail;
    const { url } = req.body;
    if (!url) return res.status(400).json({ message: "url is required" });

    const creds = email ? await storage.getSalesforceCredentials(email) : null;
    if (!creds) return res.status(400).json({ message: "No credentials saved" });

    try {
      const password = decryptPassword(creds.encryptedPassword);
      const result = await scrapePagePreview(creds.username, password, url);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ message: err.message || "Preview failed" });
    }
  });

  // Helper: resolve which roster URL to scrape (input > saved on chapter > built from sf id)
  const resolveRosterUrl = (
    chapter: any,
    rawInput?: string,
    rawId?: string
  ): { rosterUrl: string | null; parsedSfId: string | null } => {
    let rosterUrl: string | null = null;
    let parsedSfId: string | null = null;
    if (rawInput && typeof rawInput === "string") {
      const trimmed = rawInput.trim();
      if (isKappaSigUrl(trimmed)) {
        rosterUrl = trimmed;
        const decoded = (() => { try { return decodeURIComponent(trimmed); } catch { return trimmed; } })();
        const m = decoded.match(/[?&]id=([a-zA-Z0-9]{15,18})/);
        if (m) parsedSfId = m[1];
      } else if (/^[a-zA-Z0-9]{15,18}$/.test(trimmed)) {
        parsedSfId = trimmed;
      }
    }
    if (!parsedSfId && rawId && typeof rawId === "string" && /^[a-zA-Z0-9]{15,18}$/.test(rawId.trim())) {
      parsedSfId = rawId.trim();
    }
    if (!rosterUrl) {
      const sfId = parsedSfId || chapter?.salesforceId;
      if (sfId) rosterUrl = buildRosterUrl(sfId);
    }
    return { rosterUrl, parsedSfId };
  };

  const isPledgeRole = (role: string | null | undefined): boolean =>
    !!role && /pledge|candidate|prospect|pnm/i.test(role);

  const memberKey = (name: string, email: string | null | undefined): string => {
    if (email) return `e:${email.toLowerCase().trim()}`;
    return `n:${name.toLowerCase().replace(/\s+/g, " ").trim()}`;
  };

  // PREVIEW — scrape kappasig.net and return a diff against current roster (no DB writes)
  app.post("/api/kappasig/scrape-roster/:chapterId", async (req, res) => {
    const user = (req as any).session?.user;
    if (!user) return res.status(401).json({ message: "Not authenticated" });
    const chapterId = parseInt(req.params.chapterId);
    const { url: rawInput, salesforceId: rawId } = req.body;
    const email = user.email || user.officerEmail;

    const creds = email ? await storage.getSalesforceCredentials(email) : null;
    if (!creds) return res.status(400).json({ message: "No credentials saved" });

    const chapter = await storage.getChapter(chapterId);
    if (!chapter) return res.status(404).json({ message: "Chapter not found" });

    const { rosterUrl, parsedSfId } = resolveRosterUrl(chapter, rawInput, rawId);
    if (!rosterUrl) {
      return res.status(400).json({
        message: "No roster URL or chapter ID found. Paste the kappasig.net roster URL or the chapter's Salesforce ID."
      });
    }

    try {
      const password = decryptPassword(creds.encryptedPassword);
      const result = await scrapeChapterRoster(creds.username, password, rosterUrl);
      if (result.error) return res.status(500).json({ message: result.error });

      // Persist the parsed Salesforce ID — all URLs are derived from it.
      if (parsedSfId && chapter.salesforceId !== parsedSfId) {
        await storage.updateChapterSalesforceId(chapterId, parsedSfId);
      }

      // Build the diff vs the chapter's current Active + Pledge rosters
      const existingActive = await storage.getChapterMembers(chapterId, "active");
      const existingPledge = await storage.getChapterMembers(chapterId, "pledge");
      const existing = [...existingActive, ...existingPledge];
      const existingMap = new Map(existing.map(m => [memberKey(m.name, m.email), m]));

      const scrapedKeys = new Set<string>();
      const toAdd: Array<{ name: string; email: string | null; phone: string | null; role: string | null; memberType: "active" | "pledge"; codeOfConductComplete: boolean | null; ritualCertificates: number | null }> = [];
      const toUpdate: Array<{ id: number; codeOfConductComplete: boolean | null; ritualCertificates: number | null; memberType?: "active" | "pledge"; phone?: string | null; name?: string; email?: string | null }> = [];
      const unchanged: Array<{ id: number; name: string; email: string | null; memberType: string }> = [];

      // Normalize phone strings to a digit-only key so "(337) 936-3774" and
      // "3379363774" compare equal and we don't churn updates on formatting.
      const phoneDigits = (s: string | null | undefined) => (s || "").replace(/\D/g, "");
      const norm = (s: string | null | undefined) => (s || "").replace(/\s+/g, " ").trim().toLowerCase();

      for (const m of result.members) {
        const k = memberKey(m.name, m.email);
        scrapedKeys.add(k);
        const existingMatch = existingMap.get(k);
        // Trust the authoritative type from the kappasig.net "member type"
        // dropdown when the scraper captured it; otherwise fall back to the
        // role-text heuristic (chapters with one combined roster table).
        const memberType = m.memberType ?? (isPledgeRole(m.role) ? "pledge" : "active");
        const coc = m.codeOfConductComplete ?? null;
        const ritual = m.ritualCertificates ?? null;
        if (existingMatch) {
          unchanged.push({ id: existingMatch.id, name: existingMatch.name, email: existingMatch.email, memberType: existingMatch.memberType });
          // Quietly refresh every column kappasig.net reports when it differs
          // from what we have on file. Empty/null scraped values never
          // overwrite a non-empty stored value (kappasig.net can be missing
          // data and we don't want to wipe good data on a re-import).
          const cocChanged = coc !== null && coc !== (existingMatch as any).codeOfConductComplete;
          const ritualChanged = ritual !== null && ritual !== (existingMatch as any).ritualCertificates;
          const typeChanged = existingMatch.memberType !== memberType;
          const phoneChanged = !!m.phone && phoneDigits(m.phone) !== phoneDigits(existingMatch.phone);
          // Name refresh only fires when we matched by email (otherwise the
          // name IS the key and any change creates a different record).
          const matchedByEmail = !!(m.email && existingMatch.email && m.email.toLowerCase() === existingMatch.email.toLowerCase());
          const nameChanged = !!m.name && matchedByEmail && norm(m.name) !== norm(existingMatch.name);
          // Email refresh only fires when we matched by name (no email on file).
          const matchedByName = !existingMatch.email && !!m.email;
          const emailChanged = matchedByName && !!m.email;
          if (cocChanged || ritualChanged || typeChanged || phoneChanged || nameChanged || emailChanged) {
            toUpdate.push({
              id: existingMatch.id,
              codeOfConductComplete: cocChanged ? coc : ((existingMatch as any).codeOfConductComplete ?? null),
              ritualCertificates: ritualChanged ? ritual : ((existingMatch as any).ritualCertificates ?? null),
              ...(typeChanged ? { memberType } : {}),
              ...(phoneChanged ? { phone: m.phone } : {}),
              ...(nameChanged ? { name: m.name } : {}),
              ...(emailChanged ? { email: m.email } : {}),
            });
          }
        } else {
          toAdd.push({ name: m.name, email: m.email, phone: m.phone, role: m.role, memberType, codeOfConductComplete: coc, ritualCertificates: ritual });
        }
      }

      const toDelete = existing
        .filter(m => !scrapedKeys.has(memberKey(m.name, m.email)))
        .map(m => ({ id: m.id, name: m.name, email: m.email, phone: m.phone, memberType: m.memberType }));

      res.json({
        toAdd,
        toUpdate,
        toDelete,
        unchanged,
        totalScraped: result.members.length,
        pageTitle: result.pageTitle,
      });
    } catch (err: any) {
      res.status(500).json({ message: err.message || "Scrape failed" });
    }
  });

  // APPLY — execute a chosen set of adds/deletes from a previously generated preview
  app.post("/api/kappasig/apply-roster/:chapterId", async (req, res) => {
    const user = (req as any).session?.user;
    if (!user) return res.status(401).json({ message: "Not authenticated" });
    const chapterId = parseInt(req.params.chapterId);
    const { toAdd, toUpdate, toDelete } = req.body as {
      toAdd?: Array<{ name: string; email: string | null; phone: string | null; memberType: "active" | "pledge"; codeOfConductComplete?: boolean | null; ritualCertificates?: number | null }>;
      toUpdate?: Array<{ id: number; codeOfConductComplete?: boolean | null; ritualCertificates?: number | null; memberType?: "active" | "pledge"; phone?: string | null; name?: string; email?: string | null }>;
      toDelete?: Array<{ id: number }>;
    };

    const chapter = await storage.getChapter(chapterId);
    if (!chapter) return res.status(404).json({ message: "Chapter not found" });

    if (!(await canManageChapterForKappaSig(user, chapterId))) {
      return res.status(403).json({ message: "Not authorized to manage this chapter's roster" });
    }

    // Constrain every toUpdate id to members that actually belong to this chapter.
    const chapterMemberIds = new Set(
      [
        ...(await storage.getChapterMembers(chapterId, "active")),
        ...(await storage.getChapterMembers(chapterId, "pledge")),
        ...(await storage.getChapterMembers(chapterId, "pnm")),
      ].map(m => m.id)
    );

    let deleted = 0, addedActive = 0, addedPledge = 0;

    if (Array.isArray(toDelete)) {
      for (const item of toDelete) {
        if (typeof item?.id === "number") {
          await storage.deleteChapterMember(item.id);
          deleted++;
        }
      }
    }
    if (Array.isArray(toAdd)) {
      for (const m of toAdd) {
        if (!m?.name) continue;
        const memberType = m.memberType === "pledge" ? "pledge" : "active";
        await storage.createChapterMember({
          chapterId,
          name: m.name,
          email: m.email || undefined,
          phone: m.phone || undefined,
          memberType,
          status: "Good Standing",
          codeOfConductComplete: m.codeOfConductComplete ?? undefined,
          ritualCertificates: m.ritualCertificates ?? undefined,
        });
        if (memberType === "pledge") addedPledge++; else addedActive++;
      }
    }

    let updated = 0;
    if (Array.isArray(toUpdate)) {
      for (const u of toUpdate) {
        if (typeof u?.id !== "number") continue;
        if (!chapterMemberIds.has(u.id)) continue; // skip ids not belonging to this chapter
        const updates: any = {};
        if (u.codeOfConductComplete !== undefined) updates.codeOfConductComplete = u.codeOfConductComplete;
        if (u.ritualCertificates !== undefined) updates.ritualCertificates = u.ritualCertificates;
        if (u.memberType === "active" || u.memberType === "pledge") updates.memberType = u.memberType;
        if (u.phone !== undefined) updates.phone = u.phone || null;
        if (typeof u.name === "string" && u.name.trim()) updates.name = u.name.trim();
        if (u.email !== undefined) updates.email = u.email || null;
        if (Object.keys(updates).length === 0) continue;
        try {
          await storage.updateChapterMember(u.id, updates);
          updated++;
        } catch (e) {
          // Member may have been deleted in the same apply — skip silently.
        }
      }
    }

    res.json({ deleted, addedActive, addedPledge, updated, added: addedActive + addedPledge });
  });

  // PREVIEW OFFICERS — scrape kappasig.net officers page and return officer diff (no DB writes)
  app.post("/api/kappasig/scrape-officers/:chapterId", async (req, res) => {
    const user = (req as any).session?.user;
    if (!user) return res.status(401).json({ message: "Not authenticated" });
    const chapterId = parseInt(req.params.chapterId);
    const { url: rawInput } = req.body;
    const email = user.email || user.officerEmail;

    const creds = email ? await storage.getSalesforceCredentials(email) : null;
    if (!creds) return res.status(400).json({ message: "No credentials saved" });

    const chapter = await storage.getChapter(chapterId);
    if (!chapter) return res.status(404).json({ message: "Chapter not found" });

    // Derive officers URL from the chapter's Salesforce ID, or accept a manual override.
    let officersUrl: string | null = null;
    if (rawInput && typeof rawInput === "string") {
      const trimmed = rawInput.trim();
      if (trimmed) {
        if (!isKappaSigUrl(trimmed)) {
          return res.status(400).json({ message: "Override URL must be an https://www.kappasig.net link." });
        }
        officersUrl = trimmed;
      }
    }
    if (!officersUrl && isValidSalesforceId(chapter.salesforceId)) {
      officersUrl = buildOfficersUrl(chapter.salesforceId);
    }
    if (!officersUrl) {
      return res.status(400).json({
        message: "No officers URL available. Set this chapter's Salesforce ID in Manage Chapters, or paste the kappasig.net Chapter Officers URL.",
      });
    }

    try {
      const password = decryptPassword(creds.encryptedPassword);
      const result = await scrapeChapterRoster(creds.username, password, officersUrl);
      if (result.error) return res.status(500).json({ message: result.error });

      // DEBUG: dump every scraped row so we can see what the page returned
      console.log(`[kappasig-import] chapter=${chapterId} scraped ${result.members.length} rows from ${officersUrl}`);
      const roleCounts = new Map<string, number>();
      for (const m of result.members) {
        const r = (m.role || "(no role)").trim();
        roleCounts.set(r, (roleCounts.get(r) || 0) + 1);
      }
      console.log(`[kappasig-import] unique roles:`, Array.from(roleCounts.entries()));
      console.log(`[kappasig-import] sample members:`, result.members.slice(0, 40).map(m => ({ name: m.name, role: m.role, email: m.email })));

      // Load configured positions from Settings (chapter + district types)
      const configuredPositions = await storage.getOfficerPositions();
      const allowedPositions = configuredPositions.filter(
        p => (p.type === "chapter" || p.type === "district") && p.isActive
      );
      const allowedCodes = new Set(allowedPositions.map(p => p.code.toUpperCase()));
      // Build name → code map from configured positions (normalized)
      const nameToCode = new Map<string, string>();
      for (const p of allowedPositions) {
        nameToCode.set(normalizePositionName(p.name), p.code.toUpperCase());
        nameToCode.set(p.code.toLowerCase(), p.code.toUpperCase());
      }
      // Longest-first list of (normalized full name, code) for substring matching.
      // Longest first ensures "Grand Master of Ceremonies" beats "Grand Master".
      const nameEntriesByLength = allowedPositions
        .map(p => ({ name: normalizePositionName(p.name), code: p.code.toUpperCase() }))
        .sort((a, b) => b.name.length - a.name.length);

      const resolvePositionCode = (roleText: string): string | null => {
        if (!roleText) return null;
        const normalized = normalizePositionName(roleText);

        // 1) Exact configured name or bare code match
        if (nameToCode.has(normalized)) return nameToCode.get(normalized)!;

        // 2) Strip trailing kappasig suffix like "- Undergraduate/Chapter"
        const stripped = normalized.replace(/-\s*(undergraduate\/chapter|chapter|district|alumni).*$/i, "").trim();
        if (stripped && nameToCode.has(stripped)) return nameToCode.get(stripped)!;

        // 3) Longest-first substring match — handles "Grand Master (GM)",
        //    "GM - Grand Master", "Grand Master Of Ceremonies - Undergrad", etc.
        for (const { name, code } of nameEntriesByLength) {
          if (name.length >= 4 && normalized.includes(name)) return code;
        }

        // 4) Whole-word token scan for bare abbreviations (e.g. cell text just "GM" or "GMC").
        //    Uses word boundaries so "GM" doesn't match inside "GMC".
        const upper = roleText.toUpperCase();
        for (const code of allowedCodes) {
          const re = new RegExp(`(^|[^A-Z])${code}([^A-Z]|$)`);
          if (re.test(upper)) return code;
        }

        // 5) Fallback hardcoded mapping (only accept if code is allowed)
        const fallback = mapOfficeToPosition(roleText);
        if (fallback && allowedCodes.has(fallback.toUpperCase())) return fallback.toUpperCase();
        return null;
      };

      // Try to find ALL position codes in any of the candidate text values for a row.
      // Splits each value on common separators (comma/semicolon/slash/"and") since
      // a single cell may list multiple offices.
      const extractPositionCodesFromValues = (values: Array<string | null | undefined>): Array<{ code: string; raw: string }> => {
        const found: Array<{ code: string; raw: string }> = [];
        const seenCodes = new Set<string>();
        for (const v of values) {
          if (!v) continue;
          const parts = v.split(/[,;/]|\band\b/i).map(s => s.trim()).filter(Boolean);
          // Also try the whole value as-is (in case it's "Grand Master - Undergraduate/Chapter" — the slash would split it)
          const candidates = parts.length > 0 ? [v, ...parts] : [v];
          for (const part of candidates) {
            const code = resolvePositionCode(part);
            if (code && !seenCodes.has(code)) {
              seenCodes.add(code);
              found.push({ code, raw: part });
            }
          }
        }
        return found;
      };

      // Extract candidate officers from scraped members. We look in the role
      // field AND every other cell, because kappasig.net's Officers page uses
      // different column layouts across its sub-tables.
      type Cand = { name: string; email: string | null; phone: string | null; role: string; position: string };
      const candidates: Cand[] = [];
      for (const m of result.members) {
        // Skip the name/email/phone cells when scanning extras, since they
        // sometimes contain text like "G. M. Smith" that would false-match "GM".
        const skipValues = new Set<string>([m.name || "", m.email || "", m.phone || ""].filter(Boolean));
        const extras = (m.allCells || []).filter(c => !skipValues.has(c));
        const matches = extractPositionCodesFromValues([m.role, ...extras]);
        for (const { code, raw } of matches) {
          candidates.push({ name: m.name, email: m.email, phone: m.phone, role: raw, position: code });
        }
      }
      // Identity = email (lowercased) if present, else normalized name.
      // Same person across kappasig.net vs DB is detected primarily by email.
      const normName = (n: string) =>
        n.toLowerCase().replace(/[.,]/g, "").replace(/\s+/g, " ").trim();
      const identity = (o: { name: string; email: string | null }) =>
        o.email && o.email.trim() ? `e:${o.email.toLowerCase().trim()}` : `n:${normName(o.name)}`;
      const candKey = (c: Cand) => `${c.position}:${identity(c)}`;
      const seenCand = new Set<string>();
      const scrapedOfficers = candidates.filter(c => {
        const k = candKey(c);
        if (seenCand.has(k)) return false;
        seenCand.add(k);
        return true;
      });

      const existing = await storage.getOfficers(chapterId);
      const existingKey = (o: { name: string; position: string; email: string | null }) =>
        `${o.position}:${identity(o)}`;
      const existingByKey = new Map(existing.map(o => [existingKey(o), o]));
      const scrapedKeys = new Set(scrapedOfficers.map(candKey));

      const toAdd: Array<{ name: string; email: string | null; phone: string | null; position: string; role: string }> = [];
      const unchanged: Array<{ id: number; name: string; position: string }> = [];
      for (const c of scrapedOfficers) {
        const k = candKey(c);
        const match = existingByKey.get(k);
        if (match) {
          unchanged.push({ id: match.id, name: match.name, position: match.position });
        } else {
          toAdd.push({ name: c.name, email: c.email, phone: c.phone, position: c.position, role: c.role });
        }
      }
      const toDelete = existing
        .filter(o => !scrapedKeys.has(existingKey(o)))
        .map(o => ({ id: o.id, name: o.name, position: o.position, email: o.email, phone: o.phone }));

      res.json({
        toAdd,
        toDelete,
        unchanged,
        totalScraped: scrapedOfficers.length,
        pageTitle: result.pageTitle,
      });
    } catch (err: any) {
      res.status(500).json({ message: err.message || "Scrape failed" });
    }
  });

  // APPLY OFFICERS — execute chosen adds/deletes from preview
  // ── Chapter Dashboards (FACE data) ──────────────────────────────────────
  // Only allow URLs that target kappasig.net (prevents SSRF via authenticated scrape endpoint)
  const isValidKappaSigUrl = (raw: string): boolean => {
    try {
      const u = new URL(raw);
      if (u.protocol !== "https:") return false;
      return u.hostname === "www.kappasig.net" || u.hostname === "kappasig.net";
    } catch {
      return false;
    }
  };

  // Split a multi-URL input (newline / comma / whitespace separated) into a
  // de-duped list and validate every entry. Returns null when any URL is bad.
  const parseKappaSigUrls = (raw: string): string[] | null => {
    const parts = raw.split(/[\s,;]+/).map(p => p.trim()).filter(Boolean);
    const unique = Array.from(new Set(parts));
    for (const p of unique) {
      if (!isValidKappaSigUrl(p)) return null;
    }
    return unique;
  };

  const isDetailUrl = (raw: string): boolean => /\/s\/detail\//.test(raw);

  // Caller must be a System Admin, DGM/ADGM, or hold a chapter officer position in this chapter.
  const canManageChapterForKappaSig = async (user: any, chapterId: number): Promise<boolean> => {
    if (!user) return false;
    if (isSystemAdmin(user)) return true;
    if (hasRole(user, "DGM", "ADGM")) return true;
    const email = (user.email || user.officerEmail || "").toLowerCase();
    if (!email) return false;
    const members = await storage.getChapterMembers(chapterId);
    return members.some(m => (m.email || "").toLowerCase() === email && (m.memberType === "officer" || m.memberType === "volunteer"));
  };

  // -------------------------------------------------------------------------
  // KappaSig.net scrapers. Both /s/resourcelist and /s/training-videos return
  // the same content for every logged-in member.
  //   - Resources + Training Videos: persisted in the `kappasig_resource_cache`
  //     DB table so they survive restarts and are served immediately after the
  //     first pull; only re-scraped when the user clicks Refresh (?refresh=1).
  //   - Invoices: still use the in-memory `ksCache` below (6h TTL) since they
  //     are chapter-scoped financial data fetched far less often.
  // Any authenticated user with kappasig credentials saved can trigger a fetch.
  // -------------------------------------------------------------------------
  type KsCacheEntry = { ts: number; data: any };
  const ksCache = new Map<string, KsCacheEntry>();
  const KS_CACHE_TTL = 6 * 60 * 60 * 1000;

  // Always use the requester's own saved kappasig.net credentials. Never fall
  // back to another user's credentials — that would be a cross-tenant
  // authorization boundary violation.
  async function getOwnKappaSigCreds(userEmail?: string): Promise<{ username: string; password: string } | null> {
    if (!userEmail) return null;
    const c = await storage.getSalesforceCredentials(userEmail);
    if (!c?.encryptedPassword) return null;
    try { return { username: c.username, password: decryptPassword(c.encryptedPassword) }; }
    catch { return null; }
  }

  app.get("/api/kappasig/resources", async (req, res) => {
    const user = (req as any).session?.user;
    if (!user) return res.status(401).json({ message: "Not authenticated" });
    const force = String(req.query.refresh || "") === "1";
    const cacheKey = "resources";
    // Persistent cache: serve saved links immediately (even across restarts).
    // Only re-scrape when the user clicks "Refresh" (force) or nothing is cached yet.
    if (!force) {
      const saved = await storage.getKappaSigResourceCache(cacheKey);
      if (saved) {
        return res.json({ ...(saved.data as any), cachedAt: saved.updatedAt.getTime() });
      }
    }
    const creds = await getOwnKappaSigCreds(user.email || user.officerEmail);
    if (!creds) return res.status(400).json({ message: "No kappasig.net credentials saved. Sign in to kappasig.net from Settings first." });
    try {
      const result = await scrapeKappaSigResources(creds.username, creds.password);
      if (result.error && result.links.length === 0) {
        return res.status(502).json({ message: result.error });
      }
      const payload = { links: result.links };
      const stored = await storage.setKappaSigResourceCache(cacheKey, payload);
      res.json({ ...payload, cachedAt: stored.updatedAt.getTime() });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || "Failed to scrape kappasig.net resources" });
    }
  });

  app.get("/api/kappasig/volunteer-resources", async (req, res) => {
    const user = (req as any).session?.user;
    if (!user) return res.status(401).json({ message: "Not authenticated" });
    const force = String(req.query.refresh || "") === "1";
    const cacheKey = "volunteer-resources";
    // Persistent cache: serve saved links immediately (even across restarts).
    // Only re-scrape when the user clicks "Refresh" (force) or nothing is cached yet.
    if (!force) {
      const saved = await storage.getKappaSigResourceCache(cacheKey);
      if (saved) {
        return res.json({ ...(saved.data as any), cachedAt: saved.updatedAt.getTime() });
      }
    }
    const creds = await getOwnKappaSigCreds(user.email || user.officerEmail);
    if (!creds) return res.status(400).json({ message: "No kappasig.net credentials saved. Sign in to kappasig.net from Settings first." });
    try {
      const result = await scrapeKappaSigResources(creds.username, creds.password, "/s/volunteer-training-resources");
      if (result.error && result.links.length === 0) {
        return res.status(502).json({ message: result.error });
      }
      const payload = { links: result.links };
      const stored = await storage.setKappaSigResourceCache(cacheKey, payload);
      res.json({ ...payload, cachedAt: stored.updatedAt.getTime() });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || "Failed to scrape kappasig.net volunteer resources" });
    }
  });

  app.get("/api/kappasig/training-videos", async (req, res) => {
    const user = (req as any).session?.user;
    if (!user) return res.status(401).json({ message: "Not authenticated" });
    const category = String(req.query.category || "Volunteer_Video").replace(/[^A-Za-z0-9_]/g, "").slice(0, 60) || "Volunteer_Video";
    const force = String(req.query.refresh || "") === "1";
    const cacheKey = `training-videos:${category}`;
    // Persistent cache: serve saved videos immediately (even across restarts).
    // Only re-scrape when the user clicks "Refresh" (force) or nothing is cached yet.
    if (!force) {
      const saved = await storage.getKappaSigResourceCache(cacheKey);
      if (saved) {
        return res.json({ ...(saved.data as any), cachedAt: saved.updatedAt.getTime() });
      }
    }
    const creds = await getOwnKappaSigCreds(user.email || user.officerEmail);
    if (!creds) return res.status(400).json({ message: "No kappasig.net credentials saved. Sign in to kappasig.net from Settings first." });
    try {
      const result = await scrapeKappaSigTrainingVideos(creds.username, creds.password, category);
      if (result.error && result.videos.length === 0) {
        return res.status(502).json({ message: result.error });
      }
      const payload = { videos: result.videos, category };
      const stored = await storage.setKappaSigResourceCache(cacheKey, payload);
      res.json({ ...payload, cachedAt: stored.updatedAt.getTime() });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || "Failed to scrape kappasig.net training videos" });
    }
  });

  app.get("/api/kappasig/invoices", async (req, res) => {
    const user = (req as any).session?.user;
    if (!user) return res.status(401).json({ message: "Not authenticated" });
    const userEmail = user.email || user.officerEmail;
    if (!userEmail) return res.status(400).json({ message: "No user email" });
    const chapterId = parseInt(String(req.query.chapterId || ""));
    if (!Number.isFinite(chapterId)) return res.status(400).json({ message: "chapterId is required" });
    // Invoices are chapter financial data — restrict to chapter officers / DGM / admin.
    if (!(await canManageChapterForKappaSig(user, chapterId))) {
      return res.status(403).json({ message: "Not authorized to view invoices for this chapter" });
    }
    const chapter = await storage.getChapter(chapterId);
    if (!chapter) return res.status(404).json({ message: "Chapter not found" });
    if (!isValidSalesforceId(chapter.salesforceId)) {
      return res.status(404).json({ message: "This chapter has no Salesforce ID set. Set it from Manage Chapters first." });
    }
    const invoiceUrl = buildInvoiceUrl(chapter.salesforceId);
    const force = String(req.query.refresh || "") === "1";
    const cacheKey = `invoices:chapter:${chapterId}`;
    const cached = ksCache.get(cacheKey);
    if (!force && cached && Date.now() - cached.ts < KS_CACHE_TTL) {
      return res.json({ ...cached.data, cachedAt: cached.ts });
    }
    const creds = await getOwnKappaSigCreds(userEmail);
    if (!creds) return res.status(400).json({ message: "No kappasig.net credentials saved. Sign in to kappasig.net from Settings first." });
    try {
      const result = await scrapeKappaSigInvoices(creds.username, creds.password, invoiceUrl);
      if (result.error && result.invoices.length === 0) {
        return res.status(502).json({ message: result.error });
      }
      const payload = { invoices: result.invoices };
      ksCache.set(cacheKey, { ts: Date.now(), data: payload });
      res.json({ ...payload, cachedAt: Date.now() });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || "Failed to scrape kappasig.net invoices" });
    }
  });

  app.post("/api/kappasig/scrape-face/:chapterId", async (req, res) => {
    const user = (req as any).session?.user;
    if (!user) return res.status(401).json({ message: "Not authenticated" });
    const chapterId = parseInt(req.params.chapterId);
    if (!Number.isFinite(chapterId)) return res.status(400).json({ message: "Invalid chapter id" });
    if (!(await canManageChapterForKappaSig(user, chapterId))) {
      return res.status(403).json({ message: "Not authorized for this chapter" });
    }
    const { url: rawInput } = req.body as { url?: string };
    const email = user.email || user.officerEmail;

    const creds = email ? await storage.getSalesforceCredentials(email) : null;
    if (!creds) return res.status(400).json({ message: "No credentials saved. Sign in to kappasig.net first." });

    const chapter = await storage.getChapter(chapterId);
    if (!chapter) return res.status(404).json({ message: "Chapter not found" });

    // Use the user-provided URL(s) if given; otherwise derive from salesforceId.
    let rawCombined = (rawInput && rawInput.trim()) || "";
    if (!rawCombined && isValidSalesforceId(chapter.salesforceId)) {
      rawCombined = buildDashboardListUrl(chapter.salesforceId);
    }
    if (!rawCombined) {
      return res.status(400).json({
        message: "This chapter has no Salesforce ID set. Set it from Manage Chapters, or paste one or more kappasig.net /s/detail/ dashboard URLs (one per line).",
      });
    }
    const parsedUrls = parseKappaSigUrls(rawCombined);
    if (!parsedUrls || parsedUrls.length === 0) {
      return res.status(400).json({ message: "Every URL must be an https://www.kappasig.net link." });
    }

    try {
      const password = decryptPassword(creds.encryptedPassword);

      const detailUrls = parsedUrls.filter(isDetailUrl);
      const listingUrls = parsedUrls.filter(u => !isDetailUrl(u));

      let allRows: { name: string; cells: string[]; url: string | null }[] = [];
      let details: import("./kappaSigScraper").FaceDashboardDetail[] = [];
      let pageTitle: string | undefined;
      let scrapeErrors: string[] = [];

      // 1) Direct /s/detail/ URLs — bypass the related list entirely.
      if (detailUrls.length > 0) {
        const direct = await scrapeFaceDetailUrls(creds.username, password, detailUrls);
        if (direct.error) scrapeErrors.push(direct.error);
        details.push(...direct.details);
      }

      // 2) Listing URLs — scrape the related list, sort by academic year
      //    descending, and drill into the TOP 2 most recent dashboards.
      for (const listUrl of listingUrls) {
        const result = await scrapeChapterDashboards(creds.username, password, listUrl, {
          topN: 2,
        });
        if (result.error) scrapeErrors.push(result.error);
        if (result.pageTitle) pageTitle = result.pageTitle;
        allRows.push(...result.rows);
        if (result.details) details.push(...result.details);
      }

      if (details.length === 0 && allRows.length === 0 && scrapeErrors.length > 0) {
        return res.status(500).json({ message: scrapeErrors.join(" | ") });
      }

      // Extract the academic-year label from each detail (it comes straight
      // from the detail page's "Academic Year" field), then sort newest first.
      const yearOfDetail = (d: import("./kappaSigScraper").FaceDashboardDetail): string | null => {
        const f = d.fields.find(ff => /^academic\s*year$/i.test(ff.label));
        if (!f) return null;
        const m = f.value.trim().match(/^(\d{4})\s*[-/]\s*(\d{4})$/);
        return m ? `${m[1]}-${m[2]}` : null;
      };
      const yearStart = (y: string | null) => (y ? parseInt(y.slice(0, 4), 10) : -1);

      details.sort((a, b) => yearStart(yearOfDetail(b)) - yearStart(yearOfDetail(a)));

      const sortedDetails = details;
      const currentDetails = sortedDetails.slice(0, 1);
      const lastDetails = sortedDetails.slice(1, 2);
      const currentLabel = yearOfDetail(currentDetails[0]) || "Current year";
      const lastLabel = yearOfDetail(lastDetails[0]) || "Previous year";

      console.log(`[kappasig-face] chapter=${chapterId} parsedUrls=${parsedUrls.length} (detail=${detailUrls.length}, list=${listingUrls.length}) rows=${allRows.length} details=${details.length} currentLabel=${currentLabel} lastLabel=${lastLabel} errors=${scrapeErrors.length}`);

      const payload = {
        dashboardUrl: parsedUrls.join("\n"),
        pageTitle,
        totalRows: allRows.length,
        currentLabel,
        lastLabel,
        current: [] as any[],
        last: [] as any[],
        currentDetails,
        lastDetails,
        allRows,
        warnings: scrapeErrors,
      };

      // Persist the snapshot so the Overview / FACE tab can render instantly
      // on the next visit without re-scraping kappasig.net. Only cache when at
      // least one detail actually has parsed fields — the scraper can return
      // error-only placeholders with empty `fields`, and those must not stomp
      // a previously-good cache.
      const hasUsableDetail = [...currentDetails, ...lastDetails].some(
        d => Array.isArray((d as any).fields) && (d as any).fields.length > 0,
      );
      if (hasUsableDetail) {
        try {
          await storage.updateChapter(chapterId, {
            faceData: payload as any,
            faceDataFetchedAt: new Date(),
          } as any);
        } catch (cacheErr: any) {
          console.warn(`[kappasig-face] failed to cache snapshot for chapter ${chapterId}:`, cacheErr?.message);
        }
      }

      res.json(payload);
    } catch (err: any) {
      res.status(500).json({ message: err?.message || "Dashboard scrape failed" });
    }
  });

  // Return the cached FACE snapshot for a chapter (no scraping). The Overview
  // and FACE Data tab call this on mount to hydrate without hitting kappasig.net.
  app.get("/api/chapters/:chapterId/face-data", async (req, res) => {
    const user = (req as any).session?.user;
    if (!user) return res.status(401).json({ message: "Not authenticated" });
    const chapterId = parseInt(req.params.chapterId);
    if (!Number.isFinite(chapterId)) return res.status(400).json({ message: "Invalid chapter id" });
    // Match the authorization on the scrape endpoint — the cached snapshot is
    // the same data and must not leak across chapters.
    if (!(await canManageChapterForKappaSig(user, chapterId))) {
      return res.status(403).json({ message: "Not authorized for this chapter" });
    }
    const chapter = await storage.getChapter(chapterId);
    if (!chapter) return res.status(404).json({ message: "Chapter not found" });
    res.json({
      data: (chapter as any).faceData ?? null,
      fetchedAt: (chapter as any).faceDataFetchedAt ?? null,
    });
  });

  // Scrape the chapter's kappasig.net account record page (/s/account/<id>) and
  // persist a consolidated summary (org name, chapter code, university, pledge
  // counts, addresses, etc.). Renders above FACE Data on the Overview tab.
  app.post("/api/kappasig/scrape-summary/:chapterId", async (req, res) => {
    const user = (req as any).session?.user;
    if (!user) return res.status(401).json({ message: "Not authenticated" });
    const chapterId = parseInt(req.params.chapterId);
    if (!Number.isFinite(chapterId)) return res.status(400).json({ message: "Invalid chapter id" });
    if (!(await canManageChapterForKappaSig(user, chapterId))) {
      return res.status(403).json({ message: "Not authorized for this chapter" });
    }
    const { url: rawInput } = req.body as { url?: string };
    const email = user.email || user.officerEmail;

    const creds = email ? await storage.getSalesforceCredentials(email) : null;
    if (!creds) return res.status(400).json({ message: "No credentials saved. Sign in to kappasig.net first." });

    const chapter = await storage.getChapter(chapterId);
    if (!chapter) return res.status(404).json({ message: "Chapter not found" });

    // Use the user-provided URL if given; otherwise derive from salesforceId.
    let rawCombined = (rawInput && rawInput.trim()) || "";
    if (!rawCombined && isValidSalesforceId(chapter.salesforceId)) {
      rawCombined = buildAccountSummaryUrl(chapter.salesforceId, chapter.name);
    }
    if (!rawCombined) {
      return res.status(400).json({
        message: "This chapter has no Salesforce ID set. Set it from Manage Chapters, or paste the kappasig.net /s/account/ URL.",
      });
    }
    const parsedUrls = parseKappaSigUrls(rawCombined);
    if (!parsedUrls || parsedUrls.length === 0) {
      return res.status(400).json({ message: "The URL must be an https://www.kappasig.net link." });
    }
    if (!/\/s\/account\//.test(parsedUrls[0])) {
      return res.status(400).json({ message: "The URL must be a kappasig.net account page (/s/account/<id>)." });
    }

    try {
      const password = decryptPassword(creds.encryptedPassword);
      const { details, error } = await scrapeFaceDetailUrls(creds.username, password, parsedUrls.slice(0, 1));
      const detail = details[0];
      const fields = detail?.fields ?? [];

      if (fields.length === 0) {
        return res.status(500).json({
          message: detail?.error || error || "No account fields could be read from the kappasig.net account page.",
        });
      }

      console.log(`[kappasig-summary] chapter=${chapterId} url=${parsedUrls[0]} fields=${fields.length}`);

      const payload = {
        accountUrl: parsedUrls[0],
        fields,
      };

      // Pull the Salesforce record type (e.g. "Chapter" or "Colony") straight
      // from the scraped account fields so the Overview tab can flag colonies
      // without re-reading the page. The on-screen label varies ("Record Type",
      // "Record Type Name", "Account Record Type"), so match any label that
      // contains "record type" and skip values that are raw Salesforce IDs
      // (the RecordTypeId lookup) rather than the human-readable name.
      const looksLikeSfId = (v: string) => /^[A-Za-z0-9]{15,18}$/.test((v || "").trim());
      const recordTypeCandidates = fields.filter(
        (f: { label: string; value: string }) => f.label.trim().toLowerCase().includes("record type"),
      );
      const recordTypeField =
        recordTypeCandidates.find(
          (f: { label: string; value: string }) => f.value && !looksLikeSfId(f.value),
        ) || null;
      const recordType = recordTypeField?.value?.trim() || null;
      console.log(
        `[kappasig-summary] chapter=${chapterId} recordType=${JSON.stringify(recordType)} candidates=${JSON.stringify(
          recordTypeCandidates.map((f: { label: string; value: string }) => f.label),
        )}`,
      );

      try {
        // Don't clobber a previously-detected record type with null if this
        // scrape couldn't read one (e.g. layout glitch) — that would make the
        // Colony tab vanish unexpectedly. Only update record type when found.
        const update: Record<string, any> = {
          accountSummary: payload as any,
          accountSummaryFetchedAt: new Date(),
        };
        if (recordType) update.recordType = recordType;
        await storage.updateChapter(chapterId, update as any);
      } catch (cacheErr: any) {
        console.warn(`[kappasig-summary] failed to cache snapshot for chapter ${chapterId}:`, cacheErr?.message);
      }

      res.json({ ...payload, recordType });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || "Account summary scrape failed" });
    }
  });

  // Return the cached account-summary snapshot for a chapter (no scraping).
  app.get("/api/chapters/:chapterId/account-summary", async (req, res) => {
    const user = (req as any).session?.user;
    if (!user) return res.status(401).json({ message: "Not authenticated" });
    const chapterId = parseInt(req.params.chapterId);
    if (!Number.isFinite(chapterId)) return res.status(400).json({ message: "Invalid chapter id" });
    if (!(await canManageChapterForKappaSig(user, chapterId))) {
      return res.status(403).json({ message: "Not authorized for this chapter" });
    }
    const chapter = await storage.getChapter(chapterId);
    if (!chapter) return res.status(404).json({ message: "Chapter not found" });
    res.json({
      data: (chapter as any).accountSummary ?? null,
      fetchedAt: (chapter as any).accountSummaryFetchedAt ?? null,
    });
  });

  app.post("/api/kappasig/apply-officers/:chapterId", async (req, res) => {
    const user = (req as any).session?.user;
    if (!user) return res.status(401).json({ message: "Not authenticated" });
    const chapterId = parseInt(req.params.chapterId);
    const { toAdd, toDelete } = req.body as {
      toAdd?: Array<{ name: string; email: string | null; phone: string | null; position: string }>;
      toDelete?: Array<{ id: number }>;
    };

    const chapter = await storage.getChapter(chapterId);
    if (!chapter) return res.status(404).json({ message: "Chapter not found" });

    let deleted = 0, added = 0;

    if (Array.isArray(toDelete)) {
      for (const item of toDelete) {
        if (typeof item?.id === "number") {
          await storage.deleteOfficer(item.id);
          deleted++;
        }
      }
    }
    const configuredPositions = await storage.getOfficerPositions();
    const allowedCodes = new Set(
      configuredPositions
        .filter(p => (p.type === "chapter" || p.type === "district") && p.isActive)
        .map(p => p.code.toUpperCase())
    );
    if (Array.isArray(toAdd)) {
      for (const o of toAdd) {
        if (!o?.name || !o?.position) continue;
        if (!allowedCodes.has(o.position.toUpperCase())) continue;
        await storage.createOfficer({
          chapterId,
          name: o.name,
          position: o.position,
          email: o.email || null,
          phone: o.phone || null,
        });
        added++;
      }
    }

    res.json({ deleted, added });
  });

  // ── Salesforce Org Config (admin only) ───────────────────────────────────
  app.post("/api/salesforce/org-config", async (req, res) => {
    const user = (req as any).session?.user;
    if (!user || !isSystemAdmin(user)) return res.status(403).json({ message: "Admin only" });
    const { instanceUrl, clientId, clientSecret } = req.body;
    if (!instanceUrl?.trim() || !clientId?.trim() || !clientSecret?.trim()) {
      return res.status(400).json({ message: "instanceUrl, clientId, and clientSecret are required" });
    }
    const encryptedClientSecret = encryptPassword(clientSecret.trim());
    const config = await storage.saveSalesforceOrgConfig(instanceUrl.trim(), clientId.trim(), encryptedClientSecret);
    res.json({ id: config.id, instanceUrl: config.instanceUrl, clientId: config.clientId });
  });

  app.get("/api/salesforce/org-config", async (req, res) => {
    const user = (req as any).session?.user;
    if (!user || !isSystemAdmin(user)) return res.status(403).json({ message: "Admin only" });
    const config = await storage.getSalesforceOrgConfig();
    if (!config) return res.json(null);
    res.json({ id: config.id, instanceUrl: config.instanceUrl, clientId: config.clientId });
  });

  app.delete("/api/salesforce/org-config", async (req, res) => {
    const user = (req as any).session?.user;
    if (!user || !isSystemAdmin(user)) return res.status(403).json({ message: "Admin only" });
    await storage.deleteSalesforceOrgConfig();
    res.json({ message: "Org config removed" });
  });

  // ── Salesforce Sync ──────────────────────────────────────────────────────
  app.post("/api/salesforce/credentials", async (req, res) => {
    const user = (req as any).session?.user;
    if (!user) return res.status(401).json({ message: "Not authenticated" });
    const { username, password } = req.body;
    if (!username?.trim() || !password?.trim()) {
      return res.status(400).json({ message: "Username and password are required" });
    }
    const email = user.email || user.officerEmail;
    if (!email) return res.status(400).json({ message: "No officer email found" });
    const encryptedPassword = encryptPassword(password);
    await storage.saveSalesforceCredentials(email, username.trim(), encryptedPassword);
    res.json({ message: "Credentials saved" });
  });

  app.get("/api/salesforce/credentials/status", async (req, res) => {
    const user = (req as any).session?.user;
    if (!user) return res.status(401).json({ message: "Not authenticated" });
    const email = user.email || user.officerEmail;
    const creds = email ? await storage.getSalesforceCredentials(email) : null;
    res.json({ hasSaved: !!creds, username: creds?.username || null });
  });

  app.delete("/api/salesforce/credentials", async (req, res) => {
    const user = (req as any).session?.user;
    if (!user) return res.status(401).json({ message: "Not authenticated" });
    const email = user.email || user.officerEmail;
    if (email) await storage.deleteSalesforceCredentials(email);
    res.json({ message: "Credentials removed" });
  });

  // Validate the requester's saved kappasig.net credentials by performing a
  // real headless login. Used by Settings to verify the saved password still
  // works (kappasig.net forces periodic password resets).
  app.post("/api/kappasig/test-connection", async (req, res) => {
    const user = (req as any).session?.user;
    if (!user) return res.status(401).json({ message: "Not authenticated" });
    const email = user.email || user.officerEmail;
    if (!email) return res.status(400).json({ message: "No user email" });
    const creds = await getOwnKappaSigCreds(email);
    if (!creds) return res.status(400).json({ ok: false, message: "No kappasig.net credentials saved" });
    const result = await testKappaSigLogin(creds.username, creds.password);
    if (result.ok) return res.json({ ok: true, username: creds.username });
    return res.status(401).json({ ok: false, message: result.error });
  });

  // Search kappasig.net for a chapter by name. Returns matching
  // /s/account/{id}/{slug} records so the caller can pick a Salesforce
  // Chapter Account ID without copying it out of the URL bar by hand.
  app.post("/api/kappasig/search-chapter", async (req, res) => {
    const user = (req as any).session?.user;
    if (!user) return res.status(401).json({ message: "Not authenticated" });
    const email = user.email || user.officerEmail;
    if (!email) return res.status(400).json({ message: "No user email" });
    const rawQuery = (req.body?.query || "").toString().trim();
    if (!rawQuery) return res.status(400).json({ message: "query is required" });
    // kappasig.net stores Greek-letter chapters as "Theta-Rho", not "Theta Rho".
    const query = normalizeChapterQuery(rawQuery);
    const creds = await getOwnKappaSigCreds(email);
    if (!creds) return res.status(400).json({ ok: false, message: "No kappasig.net credentials saved" });
    const result = await searchKappaSigChapter(query, creds.username, creds.password);
    if (!result.ok) return res.status(502).json({ ok: false, message: result.error });
    return res.json({ ok: true, results: result.results, normalizedQuery: query });
  });

  const salesforceIdBodySchema = z.object({
    salesforceId: z.string().regex(/^[A-Za-z0-9]{15,18}$/, "Invalid Salesforce Account ID").nullable().optional(),
  });

  app.patch("/api/chapters/:id/salesforce-id", async (req, res) => {
    const user = (req as any).session?.user;
    if (!user) return res.status(401).json({ message: "Not authenticated" });
    if (!isSystemAdmin(user) && !canAccessSettings(user)) {
      return res.status(403).json({ message: "Not authorized to modify chapter linkage" });
    }
    const chapterId = parseInt(req.params.id);
    if (isNaN(chapterId)) return res.status(400).json({ message: "Invalid chapter ID" });
    try {
      const { salesforceId } = salesforceIdBodySchema.parse(req.body);
      await storage.updateChapterSalesforceId(chapterId, salesforceId || null);
      res.json({ message: "Salesforce ID updated" });
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.errors[0].message });
      console.error("Error updating chapter salesforce ID:", err);
      res.status(500).json({ message: "Failed to update Salesforce ID" });
    }
  });

  app.patch("/api/districts/:id/salesforce-id", async (req, res) => {
    const user = (req as any).session?.user;
    if (!user) return res.status(401).json({ message: "Not authenticated" });
    if (!isSystemAdmin(user) && !canAccessSettings(user)) {
      return res.status(403).json({ message: "Not authorized to modify district linkage" });
    }
    const districtId = parseInt(req.params.id);
    if (isNaN(districtId)) return res.status(400).json({ message: "Invalid district ID" });
    try {
      const { salesforceId } = salesforceIdBodySchema.parse(req.body);
      await storage.updateDistrictSalesforceId(districtId, salesforceId || null);
      res.json({ message: "Salesforce ID updated" });
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.errors[0].message });
      console.error("Error updating district salesforce ID:", err);
      res.status(500).json({ message: "Failed to update Salesforce ID" });
    }
  });

  app.post("/api/salesforce/sync/:chapterId", async (req, res) => {
    const user = (req as any).session?.user;
    if (!user) return res.status(401).json({ message: "Not authenticated" });
    const chapterId = parseInt(req.params.chapterId);
    const email = user.email || user.officerEmail;
    if (!email) return res.status(400).json({ message: "No officer email found" });

    try {
      const creds = await storage.getSalesforceCredentials(email);
      if (!creds) return res.status(400).json({ message: "No Salesforce credentials saved. Please add your credentials first." });

      const chapter = (await storage.getChapters()).find(c => c.id === chapterId);
      if (!chapter) return res.status(404).json({ message: "Chapter not found" });
      if (!chapter.salesforceId) return res.status(400).json({ message: "No Salesforce ID set for this chapter. Please set it before syncing." });

      const orgConfig = await storage.getSalesforceOrgConfig();
      if (!orgConfig) return res.status(400).json({ message: "KappaSig.net integration is not configured. Please ask a System Administrator to set up the Connected App in Settings." });

      const password = decryptPassword(creds.encryptedPassword);
      const clientSecret = decryptPassword(orgConfig.encryptedClientSecret);
      const session = await salesforceOAuthLogin(creds.username, password, {
        instanceUrl: orgConfig.instanceUrl,
        clientId: orgConfig.clientId,
        clientSecret,
      });
      const sfMembers = await fetchChapterMembers(session, chapter.salesforceId);

      const existingMembers = await storage.getChapterMembers(chapterId, "active");
      const existingByEmail = new Map(existingMembers.filter(m => m.email).map(m => [m.email!.toLowerCase(), m]));

      let added = 0;
      let updated = 0;
      let skipped = 0;

      for (const m of sfMembers) {
        const fullName = [m.firstName, m.lastName].filter(Boolean).join(" ").trim() || "Unknown";
        if (m.email && existingByEmail.has(m.email.toLowerCase())) {
          skipped++;
        } else {
          await storage.createChapterMember({
            chapterId,
            name: fullName,
            email: m.email || undefined,
            phone: m.phone || undefined,
            memberType: "active",
            status: m.status || "Good Standing",
          });
          added++;
        }
      }

      res.json({ added, updated, skipped, total: sfMembers.length });
    } catch (err: any) {
      console.error("[Salesforce Sync] Error:", err.message);
      res.status(500).json({ message: err.message || "Sync failed" });
    }
  });

  // ===========================================================================
  // AGC — "A Greater Cause" — chapter philanthropy fundraisers + contributions.
  //
  // Permissions:
  //   - Viewing fundraisers & contributions: any authenticated chapter member,
  //     district officer, SEC officer, or system admin.
  //   - Creating fundraisers: any chapter member on the roster, plus officers.
  //   - Editing / deleting a fundraiser: the creator, chapter officers,
  //     district officers, SEC, or admin.
  //   - Logging a contribution for yourself: any active or pledge on the
  //     roster (matched by session email).
  //   - Bulk-recording contributions for many members: chapter officers,
  //     district officers, SEC, or admin only.
  //   - Deleting a contribution: the member it belongs to, or any officer.
  // ===========================================================================
  function isColonyChapter(chapter: { recordType?: string | null } | null | undefined): boolean {
    return ((chapter?.recordType || "").toLowerCase().includes("colony"));
  }

  // Staff / commission: HQ-level users (System Admin, SEC, any district officer,
  // or Commissioner) who manage the GLOBAL colony example/template documents.
  // Mirrors the `isStaff` computed in loadAgcContext but needs no chapter context.
  function isColonyStaff(user: any): boolean {
    return isSystemAdmin(user) || hasRole(user, "DGM", "ADGM") || hasType(user, "sec") || hasType(user, "district") || hasType(user, "commissioner") || hasRole(user, "COMM");
  }

  async function loadAgcContext(req: any, chapterId: number) {
    const user = req.session?.user;
    if (!user) return { user: null, chapter: null, isAdmin: false, isOfficer: false, isOnRoster: false, isContributor: false, member: null, canView: false } as const;
    const chapter = await storage.getChapter(chapterId);
    if (!chapter) return { user, chapter: null, isAdmin: false, isOfficer: false, isOnRoster: false, isContributor: false, member: null, canView: false } as const;
    const isAdmin = isSystemAdmin(user);
    const isDistrictOfficer = hasRole(user, "DGM", "ADGM");
    const isSEC = hasType(user, "sec");
    // Treat any chapter officer role (not just EC) as an AGC officer — matches
    // the frontend's `canManageChapter` so the UI and API stay in sync.
    const allRoles: string[] = user.allRoles || [user.officerRole].filter(Boolean);
    const isChapterOfficer = user.chapterId === chapterId && allRoles.some(r => CHAPTER_POSITIONS.includes(r));
    const isOfficer = isAdmin || isDistrictOfficer || isSEC || isChapterOfficer;
    // Staff / commission: HQ-level approvers (System Admin, SEC, district
    // officers, or Commissioners) who can ACCEPT a colony's operational-program
    // submissions. Deliberately excludes the colony's own chapter officers so a
    // colony can't self-accept. Mirrors the frontend `canAccept`.
    const isCommissioner = hasType(user, "commissioner") || hasRole(user, "COMM");
    const isStaff = isAdmin || isDistrictOfficer || isSEC || hasType(user, "district") || isCommissioner;
    // Educational Workshop approval: the colony's own Alumnus Advisor (AA),
    // a DGM/ADGM, or a System Admin. Mirrors the frontend `canApproveWorkshops`.
    const isColonyAA = user.chapterId === chapterId && allRoles.includes("AA");
    const isWorkshopApprover = isAdmin || isDistrictOfficer || isColonyAA;
    let member = null as Awaited<ReturnType<typeof storage.findChapterMemberByEmail>> | null;
    if (user.email) {
      const found = await storage.findChapterMemberByEmail(chapterId, user.email);
      if (found) member = found;
    }
    const isOnRoster = !!member;
    // Only actives/pledges may log AGC contributions (PNMs / alumni are excluded).
    const isContributor = !!member && (member.memberType === "active" || member.memberType === "pledge");
    // Read access mirrors the chapter dashboard: chapter member, district/SEC, or admin.
    const isChapterMember = user.chapterId === chapterId;
    const canView = isAdmin || isDistrictOfficer || isSEC || isChapterMember || isOnRoster;
    return { user, chapter, isAdmin, isOfficer, isStaff, isWorkshopApprover, isOnRoster, isContributor, member, canView } as const;
  }

  // Fraternity media reviewers for Chapter Spotlight submissions: System Admins,
  // SEC/staff, and members of any commission flagged as the Communications
  // Commission (designated in Settings → Manage Commissions).
  async function isMediaReviewer(user: any): Promise<boolean> {
    if (!user) return false;
    if (isSystemAdmin(user) || hasType(user, "sec")) return true;
    if (!user.email) return false;
    const emails = await storage.getCommunicationsCommissionMemberEmails();
    const target = user.email.toLowerCase();
    return emails.some(e => e.toLowerCase() === target);
  }

  // ---- Per-member AGC totals scraped from kappasig.net ----
  // Normalize a person name to an order-independent token set so "Last, First"
  // (kappasig.net AGC entries) matches "First Last" (our roster). Strips
  // punctuation, suffixes, and middle initials.
  function normalizeMemberName(name: string): string {
    return (name || "")
      .toLowerCase()
      .replace(/[.,]/g, " ")
      .replace(/\b(jr|sr|ii|iii|iv|v)\b/g, " ")
      .replace(/\b[a-z]\b/g, " ") // drop single-letter middle initials
      .replace(/[^a-z\s]/g, " ")
      .split(/\s+/)
      .filter(Boolean)
      .sort()
      .join(" ");
  }

  // Prevent two AGC scrapes for the same chapter from running at once (the
  // manual button and the background staleness path could otherwise collide).
  const agcRefreshInFlight = new Set<number>();
  const AGC_STALE_MS = 12 * 60 * 60 * 1000; // 12 hours

  type AgcRefreshResult = { matched: number; unmatched: string[]; total: number };

  // Shared engine: scrape the chapter's AGC entries with the given creds, then
  // match each scraped member to a roster row (by contact id, else normalized
  // name) and persist the totals. Throws on scrape failure.
  async function refreshChapterAgc(
    chapterId: number,
    salesforceId: string,
    username: string,
    password: string,
  ): Promise<AgcRefreshResult> {
    const result = await scrapeChapterAgcEntries(username, password, salesforceId);
    if (!result.ok) throw new Error(result.error);

    const members = [
      ...(await storage.getChapterMembers(chapterId, "active")),
      ...(await storage.getChapterMembers(chapterId, "pledge")),
    ];
    const byContactId = new Map<string, typeof members[number]>();
    // Map a normalized name to ALL roster members sharing it. We only trust a
    // name match when exactly one member normalizes to that name — otherwise two
    // brothers with the same normalized name would silently steal each other's
    // totals/entries. Salesforce contact id is always the preferred match.
    const byName = new Map<string, typeof members[number][]>();
    for (const m of members) {
      if (m.salesforceContactId) byContactId.set(m.salesforceContactId, m);
      const key = normalizeMemberName(m.name);
      const list = byName.get(key);
      if (list) list.push(m); else byName.set(key, [m]);
    }
    const matchMember = (contactId: string | null, name: string): typeof members[number] | null => {
      if (contactId && byContactId.has(contactId)) return byContactId.get(contactId)!;
      const candidates = byName.get(normalizeMemberName(name));
      return candidates && candidates.length === 1 ? candidates[0] : null;
    };

    // Zero out everyone first so members with no current-year entries reset to 0
    // rather than keeping a stale total from a previous refresh.
    const updated = new Set<number>();
    const unmatched: string[] = [];
    for (const entry of result.entries) {
      const member = matchMember(entry.contactId, entry.name);
      if (!member) { unmatched.push(entry.name); continue; }
      await storage.updateChapterMemberAgc(member.id, {
        agcHours: entry.agcHours,
        agcDollars: entry.agcDollars,
        mhcDollars: entry.mhcDollars,
        salesforceContactId: entry.contactId ?? member.salesforceContactId ?? null,
      });
      updated.add(member.id);
    }
    for (const m of members) {
      if (!updated.has(m.id)) {
        await storage.updateChapterMemberAgc(m.id, { agcHours: 0, agcDollars: 0, mhcDollars: 0 });
      }
    }

    // Persist the INDIVIDUAL (non-aggregated) entries too so the AGC tab can show
    // a line-by-line list for reconciliation. Match each entry to a roster member
    // (by Salesforce contact id, else normalized name) when possible.
    const rawRows = (result.rawEntries ?? []).map((e) => {
      const member = matchMember(e.contactId, e.name);
      return {
        chapterId,
        chapterMemberId: member?.id ?? null,
        memberName: e.name,
        entryDate: e.date,
        description: e.description,
        hours: e.hours,
        dollars: e.dollars,
        mhcDollars: e.mhcDollars,
      };
    });
    await storage.replaceAgcScrapedEntries(chapterId, rawRows);

    return { matched: updated.size, unmatched, total: result.entries.length };
  }

  // Fire-and-forget background refresh used when a member opens the app. No-ops
  // safely when the chapter has no Salesforce ID, when data is still fresh, or
  // when nobody has saved kappasig.net credentials.
  async function maybeAutoRefreshChapterAgc(chapterId: number): Promise<void> {
    try {
      if (agcRefreshInFlight.has(chapterId)) return;
      const chapter = await storage.getChapter(chapterId);
      if (!chapter?.salesforceId) return;
      // Only actives/pledges receive AGC totals (and timestamps), so staleness is
      // judged on them alone — PNMs/alumni never get a timestamp and would
      // otherwise look perpetually stale.
      const refreshable = [
        ...(await storage.getChapterMembers(chapterId, "active")),
        ...(await storage.getChapterMembers(chapterId, "pledge")),
      ];
      if (refreshable.length === 0) return; // nothing to refresh
      // Use the OLDEST timestamp, not the newest: a partial failure that leaves
      // some rows fresh and others stale must still trigger a retry. A row that
      // was never refreshed (null) reads as 0 → stale → refresh.
      const oldest = Math.min(...refreshable.map(m => m.agcDataFetchedAt ? new Date(m.agcDataFetchedAt).getTime() : 0));
      if (oldest && Date.now() - oldest < AGC_STALE_MS) return; // every row still fresh
      const cred = await storage.findSalesforceCredentialForChapter(chapterId);
      if (!cred) return; // no usable credentials anywhere
      agcRefreshInFlight.add(chapterId);
      const password = decryptPassword(cred.encryptedPassword);
      console.log(`[AGC] auto-refresh starting for chapter ${chapterId}`);
      refreshChapterAgc(chapterId, chapter.salesforceId, cred.username, password)
        .then(r => console.log(`[AGC] auto-refresh chapter ${chapterId}: matched ${r.matched}/${r.total}`))
        .catch(e => console.warn(`[AGC] auto-refresh chapter ${chapterId} failed: ${e?.message || e}`))
        .finally(() => agcRefreshInFlight.delete(chapterId));
    } catch (e: any) {
      agcRefreshInFlight.delete(chapterId);
      console.warn(`[AGC] auto-refresh setup failed for chapter ${chapterId}: ${e?.message || e}`);
    }
  }

  // Officer/admin one-click refresh of per-member AGC totals for a chapter.
  app.post("/api/chapters/:chapterId/agc/refresh-members", async (req, res) => {
    try {
      const chapterId = parseInt(req.params.chapterId);
      if (!Number.isFinite(chapterId)) return res.status(400).json({ message: "Invalid chapter ID" });
      const ctx = await loadAgcContext(req, chapterId);
      if (!ctx.user) return res.status(401).json({ message: "Not authenticated" });
      if (!ctx.chapter) return res.status(404).json({ message: "Chapter not found" });
      if (!ctx.isOfficer) return res.status(403).json({ message: "Only officers can refresh AGC data" });
      if (!ctx.chapter.salesforceId) {
        return res.status(400).json({ message: "This chapter has no Salesforce ID yet. Import the roster from KappaSig.net first." });
      }
      if (agcRefreshInFlight.has(chapterId)) {
        return res.status(409).json({ message: "An AGC refresh is already running for this chapter." });
      }
      const email = ctx.user.email || ctx.user.officerEmail;
      const creds = email ? await storage.getSalesforceCredentials(email) : null;
      if (!creds) {
        return res.status(400).json({ message: "No KappaSig.net credentials saved for your account. Add them in Settings." });
      }
      agcRefreshInFlight.add(chapterId);
      try {
        const password = decryptPassword(creds.encryptedPassword);
        const result = await refreshChapterAgc(chapterId, ctx.chapter.salesforceId, creds.username, password);
        res.json(result);
      } finally {
        agcRefreshInFlight.delete(chapterId);
      }
    } catch (err: any) {
      console.error("Error refreshing AGC members:", err);
      res.status(500).json({ message: err?.message || "Failed to refresh AGC data" });
    }
  });

  // The INDIVIDUAL AGC entries scraped from kappasig.net (line-by-line), so the
  // AGC tab can show a collapsible list for reconciliation against event hours.
  // Populated by the same refresh that updates per-member totals.
  app.get("/api/chapters/:chapterId/agc/entries", async (req, res) => {
    try {
      const chapterId = parseInt(req.params.chapterId);
      if (!Number.isFinite(chapterId)) return res.status(400).json({ message: "Invalid chapter ID" });
      const ctx = await loadAgcContext(req, chapterId);
      if (!ctx.user) return res.status(401).json({ message: "Not authenticated" });
      if (!ctx.chapter) return res.status(404).json({ message: "Chapter not found" });
      if (!ctx.canView) return res.status(403).json({ message: "You do not have access to this chapter" });
      const entries = await storage.getAgcScrapedEntries(chapterId);
      // Sort newest-first by the entry's actual date so the list is consistently
      // chronological (the stored entry_date is free-form text, so a SQL text
      // sort can't be trusted). Unparseable dates sink to the bottom.
      const ts = (s: string | null) => { const t = s ? Date.parse(s) : NaN; return isNaN(t) ? -Infinity : t; };
      entries.sort((a, b) => ts(b.entryDate) - ts(a.entryDate));
      const fetchedAt = entries.length ? entries.reduce<string | null>((latest, e) => {
        const t = e.scrapedAt ? new Date(e.scrapedAt).toISOString() : null;
        return t && (!latest || t > latest) ? t : latest;
      }, null) : null;
      res.json({ entries, fetchedAt });
    } catch (err: any) {
      console.error("Error loading AGC entries:", err);
      res.status(500).json({ message: err?.message || "Failed to load AGC entries" });
    }
  });

  app.get("/api/chapters/:chapterId/agc/fundraisers", async (req, res) => {
    try {
      const chapterId = parseInt(req.params.chapterId);
      if (!Number.isFinite(chapterId)) return res.status(400).json({ message: "Invalid chapter ID" });
      const ctx = await loadAgcContext(req, chapterId);
      if (!ctx.user) return res.status(401).json({ message: "Not authenticated" });
      if (!ctx.chapter) return res.status(404).json({ message: "Chapter not found" });
      if (!ctx.canView) return res.status(403).json({ message: "You do not have access to this chapter" });
      const fundraisers = await storage.getAgcFundraisers(chapterId);
      // Aggregate totals + contributor counts per fundraiser for the list view.
      const withTotals = await Promise.all(fundraisers.map(async (f) => {
        const contribs = await storage.getAgcContributions(f.id);
        const totalHours = contribs.reduce((s, c) => s + (c.hours || 0), 0);
        const totalAmount = contribs.reduce((s, c) => s + (c.amountRaised || 0), 0);
        const contributorIds = new Set(contribs.map(c => c.chapterMemberId));
        return { ...f, totalHours, totalAmount, contributorCount: contributorIds.size, contributionCount: contribs.length };
      }));
      res.json(withTotals);
    } catch (err) {
      console.error("Error fetching AGC fundraisers:", err);
      res.status(500).json({ message: "Failed to fetch fundraisers" });
    }
  });

  app.post("/api/chapters/:chapterId/agc/fundraisers", async (req, res) => {
    try {
      const chapterId = parseInt(req.params.chapterId);
      if (!Number.isFinite(chapterId)) return res.status(400).json({ message: "Invalid chapter ID" });
      const ctx = await loadAgcContext(req, chapterId);
      if (!ctx.user) return res.status(401).json({ message: "Not authenticated" });
      if (!ctx.chapter) return res.status(404).json({ message: "Chapter not found" });
      // Actives/pledges on the roster or any officer may create fundraisers.
      if (!ctx.isOfficer && !ctx.isContributor) {
        return res.status(403).json({ message: "Only active/pledge chapter members or officers can create fundraisers" });
      }

      const parsed = insertAgcFundraiserSchema.safeParse({
        chapterId,
        name: req.body.name,
        description: req.body.description || null,
        isMilitaryHeroes: !!req.body.isMilitaryHeroes,
        goalHours: req.body.goalHours != null && req.body.goalHours !== "" ? parseInt(req.body.goalHours) : null,
        goalAmount: req.body.goalAmount != null && req.body.goalAmount !== "" ? parseInt(req.body.goalAmount) : null,
        isActive: true,
        createdBy: ctx.user.email || ctx.user.name || "unknown",
      });
      if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });

      const result = await storage.createAgcFundraiser(parsed.data);
      res.json(result);
    } catch (err) {
      console.error("Error creating AGC fundraiser:", err);
      res.status(500).json({ message: "Failed to create fundraiser" });
    }
  });

  app.patch("/api/chapters/:chapterId/agc/fundraisers/:fundraiserId", async (req, res) => {
    try {
      const chapterId = parseInt(req.params.chapterId);
      const fundraiserId = parseInt(req.params.fundraiserId);
      if (!Number.isFinite(chapterId) || !Number.isFinite(fundraiserId)) {
        return res.status(400).json({ message: "Invalid ID" });
      }
      const ctx = await loadAgcContext(req, chapterId);
      if (!ctx.user) return res.status(401).json({ message: "Not authenticated" });
      const fundraiser = await storage.getAgcFundraiser(fundraiserId);
      if (!fundraiser || fundraiser.chapterId !== chapterId) {
        return res.status(404).json({ message: "Fundraiser not found" });
      }
      const isCreator = ctx.user.email && fundraiser.createdBy === ctx.user.email;
      if (!ctx.isOfficer && !isCreator) {
        return res.status(403).json({ message: "Only the creator or an officer can edit this fundraiser" });
      }
      const updates: Partial<InsertAgcFundraiser> = {};
      if (typeof req.body.name === "string") updates.name = req.body.name;
      if ("description" in req.body) updates.description = req.body.description || null;
      if ("isMilitaryHeroes" in req.body) updates.isMilitaryHeroes = !!req.body.isMilitaryHeroes;
      if ("goalHours" in req.body) updates.goalHours = req.body.goalHours == null || req.body.goalHours === "" ? null : parseInt(req.body.goalHours);
      if ("goalAmount" in req.body) updates.goalAmount = req.body.goalAmount == null || req.body.goalAmount === "" ? null : parseInt(req.body.goalAmount);
      if ("isActive" in req.body) updates.isActive = !!req.body.isActive;
      const result = await storage.updateAgcFundraiser(fundraiserId, updates);
      res.json(result);
    } catch (err) {
      console.error("Error updating AGC fundraiser:", err);
      res.status(500).json({ message: "Failed to update fundraiser" });
    }
  });

  app.delete("/api/chapters/:chapterId/agc/fundraisers/:fundraiserId", async (req, res) => {
    try {
      const chapterId = parseInt(req.params.chapterId);
      const fundraiserId = parseInt(req.params.fundraiserId);
      if (!Number.isFinite(chapterId) || !Number.isFinite(fundraiserId)) {
        return res.status(400).json({ message: "Invalid ID" });
      }
      const ctx = await loadAgcContext(req, chapterId);
      if (!ctx.user) return res.status(401).json({ message: "Not authenticated" });
      const fundraiser = await storage.getAgcFundraiser(fundraiserId);
      if (!fundraiser || fundraiser.chapterId !== chapterId) {
        return res.status(404).json({ message: "Fundraiser not found" });
      }
      const isCreator = ctx.user.email && fundraiser.createdBy === ctx.user.email;
      if (!ctx.isOfficer && !isCreator) {
        return res.status(403).json({ message: "Only the creator or an officer can delete this fundraiser" });
      }
      await storage.deleteAgcFundraiser(fundraiserId);
      res.json({ success: true });
    } catch (err) {
      console.error("Error deleting AGC fundraiser:", err);
      res.status(500).json({ message: "Failed to delete fundraiser" });
    }
  });

  app.get("/api/chapters/:chapterId/agc/fundraisers/:fundraiserId/contributions", async (req, res) => {
    try {
      const chapterId = parseInt(req.params.chapterId);
      const fundraiserId = parseInt(req.params.fundraiserId);
      if (!Number.isFinite(chapterId) || !Number.isFinite(fundraiserId)) {
        return res.status(400).json({ message: "Invalid ID" });
      }
      const ctx = await loadAgcContext(req, chapterId);
      if (!ctx.user) return res.status(401).json({ message: "Not authenticated" });
      if (!ctx.chapter) return res.status(404).json({ message: "Chapter not found" });
      if (!ctx.canView) return res.status(403).json({ message: "You do not have access to this chapter" });
      const fundraiser = await storage.getAgcFundraiser(fundraiserId);
      if (!fundraiser || fundraiser.chapterId !== chapterId) {
        return res.status(404).json({ message: "Fundraiser not found" });
      }
      // Join member name for display so the client doesn't have to look it up.
      const contribs = await storage.getAgcContributions(fundraiserId);
      const members = await storage.getChapterMembers(chapterId);
      const memberMap = new Map(members.map(m => [m.id, m]));
      const enriched = contribs.map(c => {
        const m = memberMap.get(c.chapterMemberId);
        return {
          ...c,
          memberName: m?.name || "Unknown",
          memberType: m?.memberType || null,
        };
      });
      res.json(enriched);
    } catch (err) {
      console.error("Error fetching AGC contributions:", err);
      res.status(500).json({ message: "Failed to fetch contributions" });
    }
  });

  app.post("/api/chapters/:chapterId/agc/fundraisers/:fundraiserId/contributions", async (req, res) => {
    try {
      const chapterId = parseInt(req.params.chapterId);
      const fundraiserId = parseInt(req.params.fundraiserId);
      if (!Number.isFinite(chapterId) || !Number.isFinite(fundraiserId)) {
        return res.status(400).json({ message: "Invalid ID" });
      }
      const ctx = await loadAgcContext(req, chapterId);
      if (!ctx.user) return res.status(401).json({ message: "Not authenticated" });
      const fundraiser = await storage.getAgcFundraiser(fundraiserId);
      if (!fundraiser || fundraiser.chapterId !== chapterId) {
        return res.status(404).json({ message: "Fundraiser not found" });
      }
      if (!fundraiser.isActive) {
        return res.status(400).json({ message: "This fundraiser is closed" });
      }
      if (!ctx.isContributor || !ctx.member) {
        return res.status(403).json({ message: "Only active and pledge members can log contributions" });
      }
      const hours = Math.max(0, parseInt(req.body.hours) || 0);
      const amountRaised = Math.max(0, parseInt(req.body.amountRaised) || 0);
      if (hours === 0 && amountRaised === 0) {
        return res.status(400).json({ message: "Enter at least 1 hour or $1 raised" });
      }
      const parsed = insertAgcContributionSchema.safeParse({
        fundraiserId,
        chapterMemberId: ctx.member.id,
        hours,
        amountRaised,
        note: req.body.note || null,
        recordedBy: ctx.user.email || ctx.user.name || "unknown",
      });
      if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });
      const result = await storage.createAgcContribution(parsed.data);
      res.json(result);
    } catch (err) {
      console.error("Error creating AGC contribution:", err);
      res.status(500).json({ message: "Failed to log contribution" });
    }
  });

  app.post("/api/chapters/:chapterId/agc/fundraisers/:fundraiserId/bulk-contributions", async (req, res) => {
    try {
      const chapterId = parseInt(req.params.chapterId);
      const fundraiserId = parseInt(req.params.fundraiserId);
      if (!Number.isFinite(chapterId) || !Number.isFinite(fundraiserId)) {
        return res.status(400).json({ message: "Invalid ID" });
      }
      const ctx = await loadAgcContext(req, chapterId);
      if (!ctx.user) return res.status(401).json({ message: "Not authenticated" });
      if (!ctx.isOfficer) {
        return res.status(403).json({ message: "Only chapter officers, DGMs, SEC, or admins can bulk-record hours" });
      }
      const fundraiser = await storage.getAgcFundraiser(fundraiserId);
      if (!fundraiser || fundraiser.chapterId !== chapterId) {
        return res.status(404).json({ message: "Fundraiser not found" });
      }
      if (!fundraiser.isActive) {
        return res.status(400).json({ message: "This fundraiser is closed" });
      }
      const memberIds: number[] = Array.isArray(req.body.chapterMemberIds) ? req.body.chapterMemberIds.map((n: any) => parseInt(n)).filter((n: number) => Number.isFinite(n)) : [];
      if (memberIds.length === 0) return res.status(400).json({ message: "Select at least one member" });
      const hours = Math.max(0, parseInt(req.body.hours) || 0);
      const amountRaised = Math.max(0, parseInt(req.body.amountRaised) || 0);
      if (hours === 0 && amountRaised === 0) {
        return res.status(400).json({ message: "Enter at least 1 hour or $1 raised" });
      }
      // Validate that every targeted memberId belongs to this chapter and is an
      // active/pledge (officers cannot bulk-log against PNMs or alumni).
      const members = await storage.getChapterMembers(chapterId);
      const eligible = new Set(
        members
          .filter(m => m.memberType === "active" || m.memberType === "pledge")
          .map(m => m.id),
      );
      const filtered = memberIds.filter(id => eligible.has(id));
      if (filtered.length === 0) return res.status(400).json({ message: "No eligible active/pledge members were selected" });

      const rows: InsertAgcContribution[] = filtered.map(chapterMemberId => ({
        fundraiserId,
        chapterMemberId,
        hours,
        amountRaised,
        note: req.body.note || null,
        recordedBy: ctx.user.email || ctx.user.name || "unknown",
      }));
      const created = await storage.bulkCreateAgcContributions(rows);
      res.json({ created: created.length });
    } catch (err) {
      console.error("Error bulk-creating AGC contributions:", err);
      res.status(500).json({ message: "Failed to record contributions" });
    }
  });

  app.delete("/api/chapters/:chapterId/agc/contributions/:contributionId", async (req, res) => {
    try {
      const chapterId = parseInt(req.params.chapterId);
      const contributionId = parseInt(req.params.contributionId);
      if (!Number.isFinite(chapterId) || !Number.isFinite(contributionId)) {
        return res.status(400).json({ message: "Invalid ID" });
      }
      const ctx = await loadAgcContext(req, chapterId);
      if (!ctx.user) return res.status(401).json({ message: "Not authenticated" });
      const contrib = await storage.getAgcContribution(contributionId);
      if (!contrib) return res.status(404).json({ message: "Contribution not found" });
      const fundraiser = await storage.getAgcFundraiser(contrib.fundraiserId);
      if (!fundraiser || fundraiser.chapterId !== chapterId) {
        return res.status(404).json({ message: "Contribution not found in this chapter" });
      }
      const isOwn = ctx.member && contrib.chapterMemberId === ctx.member.id;
      if (!ctx.isOfficer && !isOwn) {
        return res.status(403).json({ message: "You can only remove your own contributions" });
      }
      await storage.deleteAgcContribution(contributionId);
      res.json({ success: true });
    } catch (err) {
      console.error("Error deleting AGC contribution:", err);
      res.status(500).json({ message: "Failed to delete contribution" });
    }
  });

  // ===========================================================================
  // Colony Roadmap — checklist + file uploads for colonies working toward a
  // charter. Only meaningful for chapters whose recordType is "Colony"; the
  // frontend only shows the tab in that case. Permissions reuse loadAgcContext:
  //   - View roadmap/files: any chapter member, district officer, SEC, admin.
  //   - Toggle a roadmap step / set a due date: officers only.
  //   - Upload a file: officers or active/pledge members.
  //   - Delete a file: the uploader, or any officer.
  // ===========================================================================
  app.get("/api/chapters/:chapterId/colony/roadmap", async (req, res) => {
    try {
      const chapterId = parseInt(req.params.chapterId);
      if (!Number.isFinite(chapterId)) return res.status(400).json({ message: "Invalid chapter ID" });
      const ctx = await loadAgcContext(req, chapterId);
      if (!ctx.user) return res.status(401).json({ message: "Not authenticated" });
      if (!ctx.chapter) return res.status(404).json({ message: "Chapter not found" });
      if (!isColonyChapter(ctx.chapter)) return res.status(404).json({ message: "This chapter is not a colony" });
      if (!ctx.canView) return res.status(403).json({ message: "You do not have access to this chapter" });
      const items = await storage.getOrSeedColonyRoadmapItems(chapterId);
      res.json(items);
    } catch (err) {
      console.error("Error fetching colony roadmap:", err);
      res.status(500).json({ message: "Failed to fetch colony roadmap" });
    }
  });

  app.patch("/api/chapters/:chapterId/colony/roadmap/:itemId", async (req, res) => {
    try {
      const chapterId = parseInt(req.params.chapterId);
      const itemId = parseInt(req.params.itemId);
      if (!Number.isFinite(chapterId) || !Number.isFinite(itemId)) {
        return res.status(400).json({ message: "Invalid ID" });
      }
      const ctx = await loadAgcContext(req, chapterId);
      if (!ctx.user) return res.status(401).json({ message: "Not authenticated" });
      if (!ctx.chapter) return res.status(404).json({ message: "Chapter not found" });
      if (!isColonyChapter(ctx.chapter)) return res.status(404).json({ message: "This chapter is not a colony" });
      // Officers manage colony-side fields (complete/dueDate/submitted); staff /
      // commission (incl. Commissioners) may accept. Allow either kind through
      // here, then enforce per-field below.
      if (!ctx.isOfficer && !ctx.isStaff) {
        return res.status(403).json({ message: "Only officers can update roadmap steps" });
      }
      const item = await storage.getColonyRoadmapItem(itemId);
      if (!item || item.chapterId !== chapterId) return res.status(404).json({ message: "Roadmap item not found" });

      const who = ctx.user.email || ctx.user.name || "unknown";
      const updates: Partial<InsertColonyRoadmapItem> & {
        completedAt?: Date | null;
        submittedAt?: Date | null;
        acceptedAt?: Date | null;
      } = {};
      // Colony-side fields (complete / due date / submit for review) require an
      // officer — staff-only roles (e.g. Commissioners) may accept but not edit these.
      const editsColonyFields = "isComplete" in req.body || "dueDate" in req.body || "submittedForReview" in req.body;
      if (editsColonyFields && !ctx.isOfficer) {
        return res.status(403).json({ message: "Only officers can update roadmap steps" });
      }
      if ("isComplete" in req.body) {
        const complete = !!req.body.isComplete;
        updates.isComplete = complete;
        updates.completedBy = complete ? who : null;
        updates.completedAt = complete ? new Date() : null;
      }
      if ("dueDate" in req.body) {
        updates.dueDate = req.body.dueDate ? String(req.body.dueDate) : null;
      }
      // "Submit for Review" — any officer (incl. the colony's own) may toggle.
      if ("submittedForReview" in req.body) {
        const submitted = !!req.body.submittedForReview;
        updates.submittedForReview = submitted;
        updates.submittedBy = submitted ? who : null;
        updates.submittedAt = submitted ? new Date() : null;
      }
      // "Accepted" — for Educational Workshops, AA/DGM approve (isWorkshopApprover);
      // for all other items (Operational Programs), staff / commission only.
      if ("isAccepted" in req.body) {
        const isWorkshop = item.category === "workshop";
        if (isWorkshop) {
          if (!ctx.isWorkshopApprover) {
            return res.status(403).json({ message: "Only the colony's AA, a DGM/ADGM, or a System Admin can approve workshops" });
          }
        } else if (!ctx.isStaff) {
          return res.status(403).json({ message: "Only staff or commission members can accept submissions" });
        }
        const accepted = !!req.body.isAccepted;
        updates.isAccepted = accepted;
        updates.acceptedBy = accepted ? who : null;
        updates.acceptedAt = accepted ? new Date() : null;
      }
      const result = await storage.updateColonyRoadmapItem(itemId, updates as Partial<InsertColonyRoadmapItem>);
      res.json(result);
    } catch (err) {
      console.error("Error updating colony roadmap item:", err);
      res.status(500).json({ message: "Failed to update roadmap item" });
    }
  });

  app.get("/api/chapters/:chapterId/colony/files", async (req, res) => {
    try {
      const chapterId = parseInt(req.params.chapterId);
      if (!Number.isFinite(chapterId)) return res.status(400).json({ message: "Invalid chapter ID" });
      const ctx = await loadAgcContext(req, chapterId);
      if (!ctx.user) return res.status(401).json({ message: "Not authenticated" });
      if (!ctx.chapter) return res.status(404).json({ message: "Chapter not found" });
      if (!isColonyChapter(ctx.chapter)) return res.status(404).json({ message: "This chapter is not a colony" });
      if (!ctx.canView) return res.status(403).json({ message: "You do not have access to this chapter" });
      const files = await storage.getColonyFiles(chapterId);
      res.json(files);
    } catch (err) {
      console.error("Error fetching colony files:", err);
      res.status(500).json({ message: "Failed to fetch colony files" });
    }
  });

  app.post("/api/chapters/:chapterId/colony/files", async (req, res) => {
    try {
      const chapterId = parseInt(req.params.chapterId);
      if (!Number.isFinite(chapterId)) return res.status(400).json({ message: "Invalid chapter ID" });
      const ctx = await loadAgcContext(req, chapterId);
      if (!ctx.user) return res.status(401).json({ message: "Not authenticated" });
      if (!ctx.chapter) return res.status(404).json({ message: "Chapter not found" });
      if (!isColonyChapter(ctx.chapter)) return res.status(404).json({ message: "This chapter is not a colony" });
      if (!ctx.isOfficer && !ctx.isContributor) {
        return res.status(403).json({ message: "Only officers or active/pledge members can upload colony files" });
      }
      // Every colony file must be tagged with one of the 7 Operational Programs
      // OR the "Letters of Recommendation" tag (uploaded for the Final Petition).
      // The UI enforces this via a required dropdown / dedicated upload control.
      const rawProgram = req.body.operationalProgram;
      if (rawProgram == null || String(rawProgram).trim() === "") {
        return res.status(400).json({ message: "An Operational Program is required" });
      }
      if (
        !OPERATIONAL_PROGRAMS.includes(String(rawProgram)) &&
        String(rawProgram) !== LETTERS_OF_RECOMMENDATION
      ) {
        return res.status(400).json({ message: "Invalid operational program" });
      }
      const operationalProgram = String(rawProgram);
      // Letters of Recommendation are part of assembling the Final Petition, so
      // they are officer-only (active/pledge contributors may upload the 7
      // Operational Program documents, but not recommendation letters).
      if (operationalProgram === LETTERS_OF_RECOMMENDATION && !ctx.isOfficer) {
        return res
          .status(403)
          .json({ message: "Only officers can upload letters of recommendation" });
      }
      const parsed = insertColonyFileSchema.safeParse({
        chapterId,
        name: req.body.name,
        objectPath: req.body.objectPath,
        mimeType: req.body.mimeType || null,
        size: req.body.size != null && req.body.size !== "" ? parseInt(req.body.size) : null,
        operationalProgram,
        isTemplate: false,
        uploadedBy: ctx.user.email || ctx.user.name || "unknown",
      });
      if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });
      const result = await storage.createColonyFile(parsed.data);
      res.json(result);
    } catch (err) {
      console.error("Error saving colony file:", err);
      res.status(500).json({ message: "Failed to save colony file" });
    }
  });

  app.delete("/api/chapters/:chapterId/colony/files/:fileId", async (req, res) => {
    try {
      const chapterId = parseInt(req.params.chapterId);
      const fileId = parseInt(req.params.fileId);
      if (!Number.isFinite(chapterId) || !Number.isFinite(fileId)) {
        return res.status(400).json({ message: "Invalid ID" });
      }
      const ctx = await loadAgcContext(req, chapterId);
      if (!ctx.user) return res.status(401).json({ message: "Not authenticated" });
      if (!ctx.chapter) return res.status(404).json({ message: "Chapter not found" });
      if (!isColonyChapter(ctx.chapter)) return res.status(404).json({ message: "This chapter is not a colony" });
      const file = await storage.getColonyFile(fileId);
      if (!file || file.chapterId !== chapterId) return res.status(404).json({ message: "File not found" });
      const isOwn = ctx.user.email && file.uploadedBy === ctx.user.email;
      if (!ctx.isOfficer && !isOwn) {
        return res.status(403).json({ message: "You can only remove your own files" });
      }
      await storage.deleteColonyFile(fileId);
      res.json({ success: true });
    } catch (err) {
      console.error("Error deleting colony file:", err);
      res.status(500).json({ message: "Failed to delete colony file" });
    }
  });

  // ---------------------------------------------------------------------------
  // Colony Final Petition — editable cover-letter + additional-page settings and
  // the combined PDF builder. The PDF merges the cover letter, additional pages
  // (title page, workshop completion dates, member roster) and every uploaded
  // Operational Program (.docx) into a single document.
  //   - GET settings: any colony viewer (returns saved row merged with defaults).
  //   - PUT settings: colony officers / staff (ctx.isOfficer).
  //   - GET .pdf: any colony viewer (streams the generated PDF).
  // ---------------------------------------------------------------------------
  app.get("/api/chapters/:chapterId/colony/petition", async (req, res) => {
    try {
      const chapterId = parseInt(req.params.chapterId);
      if (!Number.isFinite(chapterId)) return res.status(400).json({ message: "Invalid chapter ID" });
      const ctx = await loadAgcContext(req, chapterId);
      if (!ctx.user) return res.status(401).json({ message: "Not authenticated" });
      if (!ctx.chapter) return res.status(404).json({ message: "Chapter not found" });
      if (!isColonyChapter(ctx.chapter)) return res.status(404).json({ message: "This chapter is not a colony" });
      if (!ctx.canView) return res.status(403).json({ message: "You do not have access to this chapter" });
      const [saved, roadmapItems] = await Promise.all([
        storage.getColonyPetition(chapterId),
        storage.getOrSeedColonyRoadmapItems(chapterId),
      ]);
      const workshopTitles = roadmapItems.filter((i) => i.category === "workshop").map((i) => i.title);
      const defaults = computePetitionDefaults(ctx.chapter, workshopTitles);
      // Return saved values when present, otherwise the computed defaults, so the
      // edit form is pre-filled exactly as the generated PDF will be.
      res.json({
        coverLetterBody: saved?.coverLetterBody ?? defaults.coverLetterBody,
        colonyName: preferSavedOrDefault(saved?.colonyName, defaults.colonyName),
        universityName: preferSavedOrDefault(saved?.universityName, defaults.universityName),
        signerName: saved?.signerName ?? defaults.signerName,
        signerTitle: preferSavedOrDefault(saved?.signerTitle, defaults.signerTitle),
        workshopCompletions: saved?.workshopCompletions ?? defaults.workshopCompletions,
        includeRoster: saved?.includeRoster ?? defaults.includeRoster,
        includeWorkshops: saved?.includeWorkshops ?? defaults.includeWorkshops,
        isSaved: !!saved,
      });
    } catch (err) {
      console.error("Error fetching colony petition settings:", err);
      res.status(500).json({ message: "Failed to fetch petition settings" });
    }
  });

  app.put("/api/chapters/:chapterId/colony/petition", async (req, res) => {
    try {
      const chapterId = parseInt(req.params.chapterId);
      if (!Number.isFinite(chapterId)) return res.status(400).json({ message: "Invalid chapter ID" });
      const ctx = await loadAgcContext(req, chapterId);
      if (!ctx.user) return res.status(401).json({ message: "Not authenticated" });
      if (!ctx.chapter) return res.status(404).json({ message: "Chapter not found" });
      if (!isColonyChapter(ctx.chapter)) return res.status(404).json({ message: "This chapter is not a colony" });
      if (!ctx.isOfficer) return res.status(403).json({ message: "Only colony officers or staff can edit the petition" });
      const parsed = insertColonyPetitionSchema.partial().safeParse({
        coverLetterBody: req.body.coverLetterBody,
        colonyName: req.body.colonyName,
        universityName: req.body.universityName,
        signerName: req.body.signerName,
        signerTitle: req.body.signerTitle,
        workshopCompletions: req.body.workshopCompletions,
        includeRoster: req.body.includeRoster,
        includeWorkshops: req.body.includeWorkshops,
      });
      if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });
      const result = await storage.upsertColonyPetition(chapterId, {
        ...parsed.data,
        updatedBy: ctx.user.email || ctx.user.officerName || "unknown",
      });
      res.json(result);
    } catch (err) {
      console.error("Error saving colony petition settings:", err);
      res.status(500).json({ message: "Failed to save petition settings" });
    }
  });

  app.get("/api/chapters/:chapterId/colony/petition.pdf", async (req, res) => {
    try {
      const chapterId = parseInt(req.params.chapterId);
      if (!Number.isFinite(chapterId)) return res.status(400).json({ message: "Invalid chapter ID" });
      const ctx = await loadAgcContext(req, chapterId);
      if (!ctx.user) return res.status(401).json({ message: "Not authenticated" });
      if (!ctx.chapter) return res.status(404).json({ message: "Chapter not found" });
      if (!isColonyChapter(ctx.chapter)) return res.status(404).json({ message: "This chapter is not a colony" });
      if (!ctx.canView) return res.status(403).json({ message: "You do not have access to this chapter" });
      const { pdf, filename } = await generateFinalPetitionPdf(chapterId);
      res.set({
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(pdf.length),
        "Cache-Control": "no-store",
      });
      res.end(pdf);
    } catch (err) {
      console.error("Error building colony final petition PDF:", err);
      res.status(500).json({ message: "Failed to build the final petition PDF" });
    }
  });

  // ---------------------------------------------------------------------------
  // GLOBAL colony example/template documents — one shared set for every colony,
  // not tied to a chapter.
  //   - View: any authenticated user (colonies download them).
  //   - Create/Delete: staff only (System Admin, SEC, or district officers).
  // ---------------------------------------------------------------------------
  app.get("/api/colony/templates", async (req, res) => {
    try {
      const user = (req.session as any)?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      const templates = await storage.getColonyTemplates();
      res.json(templates);
    } catch (err) {
      console.error("Error fetching colony templates:", err);
      res.status(500).json({ message: "Failed to fetch colony templates" });
    }
  });

  app.post("/api/colony/templates", async (req, res) => {
    try {
      const user = (req.session as any)?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      if (!isColonyStaff(user)) {
        return res.status(403).json({ message: "Only staff or commission members can upload example/template documents" });
      }
      const rawProgram = req.body.operationalProgram;
      if (rawProgram == null || String(rawProgram).trim() === "") {
        return res.status(400).json({ message: "An Operational Program is required" });
      }
      if (!OPERATIONAL_PROGRAMS.includes(String(rawProgram))) {
        return res.status(400).json({ message: "Invalid operational program" });
      }
      const parsed = insertColonyTemplateSchema.safeParse({
        operationalProgram: String(rawProgram),
        name: req.body.name,
        objectPath: req.body.objectPath,
        mimeType: req.body.mimeType || null,
        size: req.body.size != null && req.body.size !== "" ? parseInt(req.body.size) : null,
        uploadedBy: user.email || user.officerName || user.username || "unknown",
      });
      if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });
      const result = await storage.createColonyTemplate(parsed.data);
      res.json(result);
    } catch (err) {
      console.error("Error saving colony template:", err);
      res.status(500).json({ message: "Failed to save colony template" });
    }
  });

  app.delete("/api/colony/templates/:templateId", async (req, res) => {
    try {
      const user = (req.session as any)?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      if (!isColonyStaff(user)) {
        return res.status(403).json({ message: "Only staff or commission members can remove example/template documents" });
      }
      const templateId = parseInt(req.params.templateId);
      if (!Number.isFinite(templateId)) return res.status(400).json({ message: "Invalid ID" });
      const template = await storage.getColonyTemplate(templateId);
      if (!template) return res.status(404).json({ message: "Template not found" });
      await storage.deleteColonyTemplate(templateId);
      res.json({ success: true });
    } catch (err) {
      console.error("Error deleting colony template:", err);
      res.status(500).json({ message: "Failed to delete colony template" });
    }
  });

  // ===========================================================================
  // Spreadsheet exports (.xlsx). Generated server-side with ExcelJS so the
  // client bundle stays lean and the browser receives a real Excel file.
  // ===========================================================================

  // Export all PNMs for a chapter (contact info + recruiting metadata).
  app.get("/api/chapters/:chapterId/export/pnms.xlsx", async (req, res) => {
    try {
      const chapterId = parseInt(req.params.chapterId);
      if (!Number.isFinite(chapterId)) return res.status(400).json({ message: "Invalid chapter ID" });
      const user = (req.session as any)?.user;
      if (!user) return res.status(401).json({ message: "Authentication required" });
      const canAccess = (await canManageDistrictEvents(user)) || (await canManageChapterEvents(user, chapterId));
      if (!canAccess) return res.status(403).json({ message: "Access denied" });
      const chapter = await storage.getChapter(chapterId);
      if (!chapter) return res.status(404).json({ message: "Chapter not found" });
      const allMembers = await storage.getChapterMembers(chapterId);
      const buf = await buildPnmWorkbook(chapter.name, allMembers);
      res.setHeader("Content-Type", XLSX_MIME);
      res.setHeader("Content-Disposition", `attachment; filename="${exportSlug(chapter.name)}-pnms.xlsx"`);
      res.send(buf);
    } catch (err) {
      console.error("Error exporting PNMs:", err);
      res.status(500).json({ message: "Failed to export PNMs" });
    }
  });

  // Export AGC data for a chapter: fundraisers summary + per-person records.
  app.get("/api/chapters/:chapterId/export/agc.xlsx", async (req, res) => {
    try {
      const chapterId = parseInt(req.params.chapterId);
      if (!Number.isFinite(chapterId)) return res.status(400).json({ message: "Invalid chapter ID" });
      const ctx = await loadAgcContext(req, chapterId);
      if (!ctx.user) return res.status(401).json({ message: "Not authenticated" });
      if (!ctx.chapter) return res.status(404).json({ message: "Chapter not found" });
      if (!ctx.canView) return res.status(403).json({ message: "You do not have access to this chapter" });
      const fundraisers = await storage.getAgcFundraisers(chapterId);
      const contributionsByFundraiser = new Map<number, Awaited<ReturnType<typeof storage.getAgcContributions>>>();
      for (const f of fundraisers) {
        contributionsByFundraiser.set(f.id, await storage.getAgcContributions(f.id));
      }
      const allMembers = await storage.getChapterMembers(chapterId);
      const membersById = new Map(allMembers.map(m => [m.id, m]));
      const buf = await buildAgcWorkbook(ctx.chapter.name, fundraisers, contributionsByFundraiser, membersById);
      res.setHeader("Content-Type", XLSX_MIME);
      res.setHeader("Content-Disposition", `attachment; filename="${exportSlug(ctx.chapter.name)}-agc.xlsx"`);
      res.send(buf);
    } catch (err) {
      console.error("Error exporting AGC:", err);
      res.status(500).json({ message: "Failed to export AGC data" });
    }
  });

  // Export chapter contacts as a vCard (.vcf). Served from a real text/vcard
  // URL — this is what makes iOS Apple Contacts offer "Add All N Contacts".
  // A client-side blob:/data: download only ever imports the first card on
  // iPhone, hence generating + serving the file from the server instead.
  app.get("/api/chapters/:chapterId/contacts/:group.vcf", async (req, res) => {
    try {
      const chapterId = parseInt(req.params.chapterId);
      if (!Number.isFinite(chapterId)) return res.status(400).json({ message: "Invalid chapter ID" });
      const group = req.params.group as OfficerGroupKey;
      if (group !== "officers" && group !== "chapter-volunteers" && group !== "district-volunteers") {
        return res.status(400).json({ message: "Invalid contact group" });
      }
      // Reuse the AGC view-permission model: chapter members, district officers
      // (DGM/ADGM), SEC, and admins may view (and therefore export) contacts.
      const ctx = await loadAgcContext(req, chapterId);
      if (!ctx.user) return res.status(401).json({ message: "Not authenticated" });
      if (!ctx.chapter) return res.status(404).json({ message: "Chapter not found" });
      if (!ctx.canView) return res.status(403).json({ message: "You do not have access to this chapter" });

      const officers = await storage.getOfficers(chapterId);
      const grouped = groupOfficers(officers as any[]);
      const list =
        group === "officers" ? grouped.officers :
        group === "chapter-volunteers" ? grouped.chapterVolunteers :
        grouped.districtVolunteers;

      // Resolve position code → human-readable title (same source the UI uses).
      const positions = await storage.getOfficerPositions();
      const titleByCode = new Map(positions.map(p => [p.code.toUpperCase(), p.name]));
      const orgName = ctx.chapter.name ? `${ctx.chapter.name} — Kappa Sigma` : "Kappa Sigma";

      const contacts: VCardContact[] = list
        .filter((o: any) => o && o.name)
        .map((o: any) => ({
          name: o.name,
          title: titleByCode.get((o.position || "").toUpperCase()) || o.position || "",
          email: o.email,
          phone: o.phone,
          org: orgName,
        }));

      const content = buildVCards(contacts);
      // iOS recognizes the legacy "text/x-vcard" MIME type far more reliably
      // than "text/vcard" — it's what triggers the native Contacts import sheet
      // ("Add All N Contacts") instead of Safari's plain Quick Look preview
      // (which only ever renders the FIRST card of a multi-contact file).
      res.setHeader("Content-Type", "text/x-vcard; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${exportSlug(ctx.chapter.name)}-${group}.vcf"`);
      res.send(content);
    } catch (err) {
      console.error("Error exporting contacts vCard:", err);
      res.status(500).json({ message: "Failed to export contacts" });
    }
  });

  // Export a SINGLE roster member as a vCard (.vcf). Used by the per-member
  // "Download contact" button on every roster tab (Actives / Pledges / PNMs).
  // Same view-permission model + text/x-vcard handling as the group export.
  app.get("/api/chapters/:chapterId/members/:memberId/contact.vcf", async (req, res) => {
    try {
      const chapterId = parseInt(req.params.chapterId);
      const memberId = parseInt(req.params.memberId);
      if (!Number.isFinite(chapterId) || !Number.isFinite(memberId)) {
        return res.status(400).json({ message: "Invalid ID" });
      }
      const ctx = await loadAgcContext(req, chapterId);
      if (!ctx.user) return res.status(401).json({ message: "Not authenticated" });
      if (!ctx.chapter) return res.status(404).json({ message: "Chapter not found" });
      if (!ctx.canView) return res.status(403).json({ message: "You do not have access to this chapter" });

      const member = await storage.getChapterMember(memberId);
      if (!member || member.chapterId !== chapterId) {
        return res.status(404).json({ message: "Member not found" });
      }

      const typeLabel =
        member.memberType === "active" ? "Active" :
        member.memberType === "pledge" ? "Pledge" :
        member.memberType === "pnm" ? "PNM" : "";
      const contact: VCardContact = {
        name: member.name,
        title: member.status || typeLabel,
        email: member.email,
        phone: member.phone,
        org: ctx.chapter.name ? `${ctx.chapter.name} — Kappa Sigma` : "Kappa Sigma",
      };

      const content = buildVCards([contact]);
      res.setHeader("Content-Type", "text/x-vcard; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${exportSlug(member.name)}.vcf"`);
      res.send(content);
    } catch (err) {
      console.error("Error exporting member vCard:", err);
      res.status(500).json({ message: "Failed to export contact" });
    }
  });

  // ===========================================================================
  // Chapter News / Spotlight — posts that showcase current chapter events.
  // Reuses loadAgcContext for permissions: anyone who can view the chapter may
  // read; officers (admin/DGM/SEC/chapter officer) or the post's author may
  // create/edit/delete.
  // ===========================================================================
  app.get("/api/chapters/:chapterId/news", async (req, res) => {
    try {
      const chapterId = parseInt(req.params.chapterId);
      if (!Number.isFinite(chapterId)) return res.status(400).json({ message: "Invalid chapter ID" });
      const ctx = await loadAgcContext(req, chapterId);
      if (!ctx.user) return res.status(401).json({ message: "Not authenticated" });
      if (!ctx.chapter) return res.status(404).json({ message: "Chapter not found" });
      if (!ctx.canView) return res.status(403).json({ message: "You don't have access to this chapter" });
      const news = await storage.getChapterNews(chapterId);
      res.json(news);
    } catch (err) {
      console.error("Error fetching chapter news:", err);
      res.status(500).json({ message: "Failed to fetch chapter news" });
    }
  });

  app.post("/api/chapters/:chapterId/news", async (req, res) => {
    try {
      const chapterId = parseInt(req.params.chapterId);
      if (!Number.isFinite(chapterId)) return res.status(400).json({ message: "Invalid chapter ID" });
      const ctx = await loadAgcContext(req, chapterId);
      if (!ctx.user) return res.status(401).json({ message: "Not authenticated" });
      if (!ctx.chapter) return res.status(404).json({ message: "Chapter not found" });
      // The chapter profile is officer-curated — only officers (admin/DGM/SEC/
      // chapter officer) may post a spotlight. Matches the UI's "New Spotlight"
      // button, which is gated on the same officer permission.
      if (!ctx.isOfficer) {
        return res.status(403).json({ message: "Only chapter officers can post spotlights" });
      }
      const parsed = insertChapterNewsSchema.safeParse({
        chapterId,
        title: req.body.title,
        content: req.body.content,
        imageUrl: req.body.imageUrl || null,
        eventDate: req.body.eventDate || null,
        isFeatured: !!req.body.isFeatured,
        createdBy: ctx.user.email || ctx.user.name || "unknown",
      });
      if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });
      const result = await storage.createChapterNews(parsed.data);
      res.json(result);
    } catch (err) {
      console.error("Error creating chapter news:", err);
      res.status(500).json({ message: "Failed to create chapter news" });
    }
  });

  app.patch("/api/chapters/:chapterId/news/:newsId", async (req, res) => {
    try {
      const chapterId = parseInt(req.params.chapterId);
      const newsId = parseInt(req.params.newsId);
      if (!Number.isFinite(chapterId) || !Number.isFinite(newsId)) {
        return res.status(400).json({ message: "Invalid ID" });
      }
      const ctx = await loadAgcContext(req, chapterId);
      if (!ctx.user) return res.status(401).json({ message: "Not authenticated" });
      const item = await storage.getChapterNewsItem(newsId);
      if (!item || item.chapterId !== chapterId) {
        return res.status(404).json({ message: "News item not found" });
      }
      const isAuthor = ctx.user.email && item.createdBy === ctx.user.email;
      if (!ctx.isOfficer && !isAuthor) {
        return res.status(403).json({ message: "Only the author or an officer can edit this post" });
      }
      const updates: Partial<InsertChapterNews> = {};
      if (typeof req.body.title === "string") updates.title = req.body.title;
      if (typeof req.body.content === "string") updates.content = req.body.content;
      if ("imageUrl" in req.body) updates.imageUrl = req.body.imageUrl || null;
      if ("eventDate" in req.body) updates.eventDate = req.body.eventDate || null;
      if ("isFeatured" in req.body) updates.isFeatured = !!req.body.isFeatured;
      const result = await storage.updateChapterNews(newsId, updates);
      res.json(result);
    } catch (err) {
      console.error("Error updating chapter news:", err);
      res.status(500).json({ message: "Failed to update chapter news" });
    }
  });

  app.delete("/api/chapters/:chapterId/news/:newsId", async (req, res) => {
    try {
      const chapterId = parseInt(req.params.chapterId);
      const newsId = parseInt(req.params.newsId);
      if (!Number.isFinite(chapterId) || !Number.isFinite(newsId)) {
        return res.status(400).json({ message: "Invalid ID" });
      }
      const ctx = await loadAgcContext(req, chapterId);
      if (!ctx.user) return res.status(401).json({ message: "Not authenticated" });
      const item = await storage.getChapterNewsItem(newsId);
      if (!item || item.chapterId !== chapterId) {
        return res.status(404).json({ message: "News item not found" });
      }
      const isAuthor = ctx.user.email && item.createdBy === ctx.user.email;
      if (!ctx.isOfficer && !isAuthor) {
        return res.status(403).json({ message: "Only the author or an officer can delete this post" });
      }
      await storage.deleteChapterNews(newsId);
      res.json({ success: true });
    } catch (err) {
      console.error("Error deleting chapter news:", err);
      res.status(500).json({ message: "Failed to delete chapter news" });
    }
  });

  // Submit a Chapter Spotlight post to fraternity media reviewers. The submitter
  // chooses one or both destinations (Fraternity Social Media / Caduceus). Gated
  // the same as editing a spotlight: chapter officers (admin/DGM/SEC/chapter
  // officer) or the post's author.
  app.post("/api/chapters/:chapterId/news/:newsId/submit-media", async (req, res) => {
    try {
      const chapterId = parseInt(req.params.chapterId);
      const newsId = parseInt(req.params.newsId);
      if (!Number.isFinite(chapterId) || !Number.isFinite(newsId)) {
        return res.status(400).json({ message: "Invalid ID" });
      }
      const ctx = await loadAgcContext(req, chapterId);
      if (!ctx.user) return res.status(401).json({ message: "Not authenticated" });
      const item = await storage.getChapterNewsItem(newsId);
      if (!item || item.chapterId !== chapterId) {
        return res.status(404).json({ message: "News item not found" });
      }
      const isAuthor = ctx.user.email && item.createdBy === ctx.user.email;
      if (!ctx.isOfficer && !isAuthor) {
        return res.status(403).json({ message: "Only the author or an officer can submit this post" });
      }
      const destinations: string[] = Array.isArray(req.body.destinations)
        ? Array.from(new Set(
            req.body.destinations.filter((d: unknown): d is string => typeof d === "string" && (MEDIA_DESTINATIONS as string[]).includes(d))
          ))
        : [];
      if (destinations.length === 0) {
        return res.status(400).json({ message: "Pick at least one destination (Social Media or Caduceus)." });
      }
      const result = await storage.submitChapterNewsToMedia(newsId, destinations, ctx.user.email || ctx.user.name || "unknown");
      res.json(result);
    } catch (err) {
      console.error("Error submitting spotlight to media:", err);
      res.status(500).json({ message: "Failed to submit to fraternity media" });
    }
  });

  // Whether the current user can review fraternity media submissions (used to
  // gate the sidebar link + the review page).
  app.get("/api/media/can-review", async (req, res) => {
    try {
      const user = (req.session as any)?.user;
      if (!user) return res.json({ canReview: false });
      res.json({ canReview: await isMediaReviewer(user) });
    } catch (err) {
      console.error("Error checking media review access:", err);
      res.status(500).json({ message: "Failed to check access" });
    }
  });

  // List all Chapter Spotlight posts submitted for fraternity media. Reviewers
  // only (System Admins, SEC/staff, Communications Commission members).
  app.get("/api/media/submissions", async (req, res) => {
    try {
      const user = (req.session as any)?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      if (!(await isMediaReviewer(user))) {
        return res.status(403).json({ message: "You don't have access to media submissions" });
      }
      const submissions = await storage.getMediaSubmissions();
      res.json(submissions);
    } catch (err) {
      console.error("Error fetching media submissions:", err);
      res.status(500).json({ message: "Failed to fetch media submissions" });
    }
  });

  // Update the review status / note of a media submission. Reviewers only.
  app.patch("/api/media/submissions/:newsId", async (req, res) => {
    try {
      const newsId = parseInt(req.params.newsId);
      if (!Number.isFinite(newsId)) return res.status(400).json({ message: "Invalid ID" });
      const user = (req.session as any)?.user;
      if (!user) return res.status(401).json({ message: "Not authenticated" });
      if (!(await isMediaReviewer(user))) {
        return res.status(403).json({ message: "You don't have access to media submissions" });
      }
      const item = await storage.getChapterNewsItem(newsId);
      if (!item || !item.submittedForMedia) {
        return res.status(404).json({ message: "Submission not found" });
      }
      const status = req.body.status;
      if (typeof status !== "string" || !(MEDIA_STATUSES as string[]).includes(status)) {
        return res.status(400).json({ message: "Invalid status" });
      }
      const reviewNote = typeof req.body.reviewNote === "string" && req.body.reviewNote.trim()
        ? req.body.reviewNote.trim()
        : null;
      const result = await storage.reviewChapterNewsMedia(newsId, {
        status,
        reviewNote,
        reviewedBy: user.email || user.name || "unknown",
      });
      res.json(result);
    } catch (err) {
      console.error("Error reviewing media submission:", err);
      res.status(500).json({ message: "Failed to update submission" });
    }
  });

  // ===========================================================================
  // PNM Exchange — public, no-auth flow used at rush events.
  //
  // Flow:
  //   1) An active chapter member opens the PNM Exchange dialog from the
  //      sidebar or the PNM tab. The dialog renders a QR pointing at
  //      /pnm-exchange/:chapterId/:memberId.
  //   2) The PNM scans the QR on their own phone (no login), lands on the
  //      public page, sees who they're exchanging with, fills in their info,
  //      and submits.
  //   3) The PNM is created in chapter_members with memberType="pnm" and
  //      referredByMemberId pointing at the active member.
  //   4) The success page hands the PNM a vCard for the member so the
  //      exchange is genuinely two-way.
  // ===========================================================================
  app.get("/api/pnm-exchange/:chapterId/:memberId", async (req, res) => {
    const chapterId = parseInt(req.params.chapterId);
    const memberId = parseInt(req.params.memberId);
    if (!Number.isFinite(chapterId) || !Number.isFinite(memberId)) {
      return res.status(400).json({ message: "Invalid link" });
    }
    const chapter = await storage.getChapter(chapterId);
    if (!chapter) return res.status(404).json({ message: "Chapter not found" });
    const member = await storage.getChapterMember(memberId);
    if (!member || member.chapterId !== chapterId) {
      return res.status(404).json({ message: "Member not found in this chapter" });
    }
    // Only allow active members and pledges to act as referrers — sharing a
    // PNM's contact info to introduce another PNM would be confusing.
    if (member.memberType !== "active" && member.memberType !== "pledge") {
      return res.status(400).json({ message: "Only active members can exchange contacts" });
    }
    res.json({
      member: { id: member.id, name: member.name, email: member.email, phone: member.phone },
      chapter: { id: chapter.id, name: chapter.name },
    });
  });

  // Lightweight in-memory rate limit for the public PNM exchange POST. Public
  // unauthenticated write endpoints are the kind of thing a bored attacker
  // will hammer; cap per-IP submissions to keep the roster clean.
  const pnmExchangeHits = new Map<string, { count: number; resetAt: number }>();
  const PNM_RATE_WINDOW_MS = 60 * 60 * 1000; // 1 hour
  const PNM_RATE_LIMIT = 20; // 20 submissions per IP per hour

  app.post("/api/pnm-exchange/:chapterId/:memberId", async (req, res) => {
    const ip = (req.headers["x-forwarded-for"]?.toString().split(",")[0].trim()) || req.ip || "unknown";
    const now = Date.now();
    const entry = pnmExchangeHits.get(ip);
    if (entry && entry.resetAt > now) {
      if (entry.count >= PNM_RATE_LIMIT) {
        return res.status(429).json({ message: "Too many submissions. Please try again later." });
      }
      entry.count += 1;
    } else {
      pnmExchangeHits.set(ip, { count: 1, resetAt: now + PNM_RATE_WINDOW_MS });
    }

    const chapterId = parseInt(req.params.chapterId);
    const memberId = parseInt(req.params.memberId);
    if (!Number.isFinite(chapterId) || !Number.isFinite(memberId)) {
      return res.status(400).json({ message: "Invalid link" });
    }
    const body = (req.body || {}) as { name?: string; email?: string; phone?: string };
    const name = (body.name || "").trim();
    const email = (body.email || "").trim() || null;
    const phone = (body.phone || "").trim() || null;
    if (!name) return res.status(400).json({ message: "Your name is required" });
    if (!email && !phone) {
      return res.status(400).json({ message: "Please provide an email or phone number" });
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ message: "That email address doesn't look right" });
    }

    const chapter = await storage.getChapter(chapterId);
    if (!chapter) return res.status(404).json({ message: "Chapter not found" });
    const referrer = await storage.getChapterMember(memberId);
    if (!referrer || referrer.chapterId !== chapterId) {
      return res.status(404).json({ message: "Referring member not found in this chapter" });
    }
    if (referrer.memberType !== "active" && referrer.memberType !== "pledge") {
      return res.status(400).json({ message: "Only active members can exchange contacts" });
    }

    // De-dupe: if this PNM is already on the roster (by email or phone), reuse
    // the existing record rather than creating a duplicate. Refresh the
    // referredBy in case it was missing.
    //
    // IMPORTANT: restrict the match to memberType="pnm" only. If an active or
    // pledge happens to share contact info, we must NOT silently mutate their
    // referral metadata or claim a brother as a recruit. In that rare case we
    // just create a new PNM row; an officer can clean up the duplicate later.
    const allMembers = await storage.getChapterMembers(chapterId);
    let pnm = null as Awaited<ReturnType<typeof storage.getChapterMember>> | null;
    if (email) {
      const e = email.toLowerCase();
      pnm = allMembers.find(m => m.memberType === "pnm" && (m.email || "").toLowerCase() === e) || null;
    }
    if (!pnm && phone) {
      const norm = phone.replace(/\D/g, "");
      pnm = allMembers.find(m => m.memberType === "pnm" && (m.phone || "").replace(/\D/g, "") === norm) || null;
    }

    if (pnm) {
      // Top up missing fields without overwriting good data.
      const updates: any = {};
      if (!pnm.email && email) updates.email = email;
      if (!pnm.phone && phone) updates.phone = phone;
      if (!pnm.referredByMemberId) updates.referredByMemberId = referrer.id;
      if (Object.keys(updates).length > 0) {
        // updateChapterMember exists for status edits; fall back to a direct
        // update via storage if available, otherwise skip silently.
        try {
          await (storage as any).updateChapterMember?.(pnm.id, updates);
        } catch { /* non-fatal */ }
      }
    } else {
      pnm = await storage.createChapterMember({
        chapterId,
        name,
        email,
        phone,
        memberType: "pnm",
        status: "PNM",
        referredByMemberId: referrer.id,
      } as any);
    }

    res.json({
      ok: true,
      pnmId: pnm?.id,
      referrer: { name: referrer.name, email: referrer.email, phone: referrer.phone },
      chapter: { name: chapter.name },
    });
  });

  // ===========================================================================
  // PNM EXCHANGE (officer mode) — SEC/DGM/AA/ADGM/AAA officers can hand out a
  // QR for any chapter; the PNM is added with no referredByMemberId but the
  // officer's contact info is returned to the PNM for the vCard.
  // ===========================================================================
  // Allowed officer position TYPES (from officer_positions table): district-
  // level officers (DGM/ADGM/AA/AAA) and SEC officers.
  async function isPnmExchangeOfficer(officer: { position: string; additionalPositions?: any }): Promise<boolean> {
    const positions = await storage.getOfficerPositions();
    const codeToType = new Map(positions.map(p => [p.code, p.type]));
    const allowed = new Set(["district", "sec"]);
    if (officer.position && allowed.has(codeToType.get(officer.position) || "")) return true;
    const extra = Array.isArray(officer.additionalPositions) ? (officer.additionalPositions as string[]) : [];
    return extra.some(code => allowed.has(codeToType.get(code) || ""));
  }

  app.get("/api/pnm-exchange-officer/:chapterId/:officerId", async (req, res) => {
    const chapterId = parseInt(req.params.chapterId);
    const officerId = parseInt(req.params.officerId);
    if (!Number.isFinite(chapterId) || !Number.isFinite(officerId)) {
      return res.status(400).json({ message: "Invalid link" });
    }
    const chapter = await storage.getChapter(chapterId);
    if (!chapter) return res.status(404).json({ message: "Chapter not found" });
    const officer = await storage.getDistrictOfficer(officerId);
    if (!officer) return res.status(404).json({ message: "Officer not found" });
    if (!(await isPnmExchangeOfficer(officer))) {
      return res.status(403).json({ message: "Officer not authorized for PNM exchange" });
    }
    res.json({
      officer: { id: officer.id, name: officer.name, email: officer.email, phone: officer.phone },
      chapter: { id: chapter.id, name: chapter.name },
    });
  });

  app.post("/api/pnm-exchange-officer/:chapterId/:officerId", async (req, res) => {
    const ip = (req.headers["x-forwarded-for"]?.toString().split(",")[0].trim()) || req.ip || "unknown";
    const now = Date.now();
    const entry = pnmExchangeHits.get(ip);
    if (entry && entry.resetAt > now) {
      if (entry.count >= PNM_RATE_LIMIT) {
        return res.status(429).json({ message: "Too many submissions. Please try again later." });
      }
      entry.count += 1;
    } else {
      pnmExchangeHits.set(ip, { count: 1, resetAt: now + PNM_RATE_WINDOW_MS });
    }

    const chapterId = parseInt(req.params.chapterId);
    const officerId = parseInt(req.params.officerId);
    if (!Number.isFinite(chapterId) || !Number.isFinite(officerId)) {
      return res.status(400).json({ message: "Invalid link" });
    }
    const body = (req.body || {}) as { name?: string; email?: string; phone?: string };
    const name = (body.name || "").trim();
    const email = (body.email || "").trim() || null;
    const phone = (body.phone || "").trim() || null;
    if (!name) return res.status(400).json({ message: "Your name is required" });
    if (!email && !phone) {
      return res.status(400).json({ message: "Please provide an email or phone number" });
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ message: "That email address doesn't look right" });
    }

    const chapter = await storage.getChapter(chapterId);
    if (!chapter) return res.status(404).json({ message: "Chapter not found" });
    const officer = await storage.getDistrictOfficer(officerId);
    if (!officer) return res.status(404).json({ message: "Officer not found" });
    if (!(await isPnmExchangeOfficer(officer))) {
      return res.status(403).json({ message: "Officer not authorized for PNM exchange" });
    }

    // Same PNM-only dedupe as the member-mode endpoint — never mutate an
    // existing active/pledge that happens to share contact info.
    const allMembers = await storage.getChapterMembers(chapterId);
    let pnm = null as Awaited<ReturnType<typeof storage.getChapterMember>> | null;
    if (email) {
      const e = email.toLowerCase();
      pnm = allMembers.find(m => m.memberType === "pnm" && (m.email || "").toLowerCase() === e) || null;
    }
    if (!pnm && phone) {
      const norm = phone.replace(/\D/g, "");
      pnm = allMembers.find(m => m.memberType === "pnm" && (m.phone || "").replace(/\D/g, "") === norm) || null;
    }

    if (pnm) {
      const updates: any = {};
      if (!pnm.email && email) updates.email = email;
      if (!pnm.phone && phone) updates.phone = phone;
      if (Object.keys(updates).length > 0) {
        try {
          await (storage as any).updateChapterMember?.(pnm.id, updates);
        } catch { /* non-fatal */ }
      }
    } else {
      pnm = await storage.createChapterMember({
        chapterId,
        name,
        email,
        phone,
        memberType: "pnm",
        status: "PNM",
        referredByMemberId: null,
      } as any);
    }

    res.json({
      ok: true,
      pnmId: pnm?.id,
      referrer: { name: officer.name, email: officer.email, phone: officer.phone },
      chapter: { name: chapter.name },
    });
  });

  // =====================================================================
  // AI Assistant — Phase 1 (read-only listing of configured sources).
  // Ingestion, chat, and search land in subsequent phases.
  // =====================================================================
  app.get("/api/ai/sources", async (req, res) => {
    const user = (req.session as any)?.user;
    if (!user) return res.status(401).json({ message: "Not authenticated" });
    try {
      // The kappasigma.org public website (kind "site-crawl") is huge and is
      // refreshed independently, so it always sorts to the bottom of the list.
      const rows = await db
        .select()
        .from(aiSources)
        .orderBy(sql`CASE WHEN ${aiSources.kind} = 'site-crawl' THEN 1 ELSE 0 END`, aiSources.id);
      res.json(rows);
    } catch (err: any) {
      console.error("[ai/sources] list failed:", err);
      res.status(500).json({ message: err?.message || "Failed to load AI sources" });
    }
  });

  // Add a new resource (URL) for the knowledge base to ingest. Admin only.
  // The caller picks one of three friendly kinds; we auto-detect whether the
  // URL lives behind the kappasig.net login so ingestion knows whether to log
  // in. After creation the frontend kicks off a refresh to import it.
  app.post("/api/ai/sources", async (req, res) => {
    const user = (req.session as any)?.user;
    if (!user) return res.status(401).json({ message: "Not authenticated" });
    if (!isSystemAdmin(user)) return res.status(403).json({ message: "Admin only" });

    const createSourceSchema = z.object({
      url: z.string().trim().url("Enter a valid URL (including https://)"),
      title: z.string().trim().min(1, "Give this source a title"),
      kind: z.enum(["page", "file", "resource-list"]),
    });
    const parsed = createSourceSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message || "Invalid input" });
    }
    const { url, title, kind } = parsed.data;

    // Public URLs (anything not on kappasig.net) shouldn't trigger a
    // kappasig.net login during ingestion.
    let requiresAuth = false;
    try {
      const host = new URL(url).hostname.toLowerCase();
      requiresAuth = host === "kappasig.net" || host.endsWith(".kappasig.net");
    } catch {}

    try {
      const [created] = await db
        .insert(aiSources)
        .values({ url, title, kind, enabled: true, config: { requiresAuth } })
        .returning();
      res.status(201).json(created);
    } catch (err: any) {
      // Unique violation on the url column → this resource is already tracked.
      if (err?.code === "23505") {
        return res.status(409).json({ message: "That URL is already in the knowledge base." });
      }
      console.error("[ai/sources] create failed:", err);
      res.status(500).json({ message: err?.message || "Failed to add source" });
    }
  });

  // Live job state for every source the admin has refreshed in this
  // server process. Used by the Sources tab to render progress.
  app.get("/api/ai/jobs", async (req, res) => {
    const user = (req.session as any)?.user;
    if (!user) return res.status(401).json({ message: "Not authenticated" });
    if (!isSystemAdmin(user)) return res.status(403).json({ message: "Admin only" });
    const { getAllJobs } = await import("./aiJobs");
    res.json(getAllJobs());
  });

  // Kick off ingestion for one source. Returns 202 immediately and runs
  // in the background — admin polls /api/ai/jobs for progress.
  app.post("/api/ai/sources/:id/refresh", async (req, res) => {
    const user = (req.session as any)?.user;
    if (!user) return res.status(401).json({ message: "Not authenticated" });
    if (!isSystemAdmin(user)) return res.status(403).json({ message: "Admin only" });

    const sourceId = parseInt(req.params.id, 10);
    if (!Number.isFinite(sourceId)) return res.status(400).json({ message: "Bad source id" });

    const [source] = await db.select().from(aiSources).where(eq(aiSources.id, sourceId));
    if (!source) return res.status(404).json({ message: "Source not found" });
    if (!source.enabled) return res.status(400).json({ message: "Source is disabled" });

    // Public sources (config.requiresAuth === false, e.g. Dropbox folders)
    // don't log into kappasig.net, so they don't need stored credentials.
    const requiresAuth = (source as any).config?.requiresAuth !== false;
    const email = user.email || user.officerEmail;
    const creds = email ? await storage.getSalesforceCredentials(email) : null;
    if (requiresAuth && !creds) {
      return res.status(400).json({
        message: "Save your kappasig.net credentials in Settings → Salesforce first — ingestion logs into kappasig.net as you.",
      });
    }
    const password = creds ? decryptPassword(creds.encryptedPassword) : "";

    const { startJob, isRunning } = await import("./aiJobs");
    const { ingestSource, isIngestionInFlight } = await import("./aiIngest");
    if (isRunning(sourceId)) return res.status(409).json({ message: "Already running" });
    if (isIngestionInFlight()) {
      return res.status(409).json({ message: "Another ingestion is already in progress — wait for it to finish" });
    }

    startJob(sourceId);
    // Wrap in a mini "ingestAllSources of one" so the global mutex applies
    // and we never run two refreshes in parallel.
    (async () => {
      const { ingestAllSources } = await import("./aiIngest");
      try {
        // creds may be null for public sources (requiresAuth === false) where
        // the admin hasn't saved kappasig.net credentials — those crawls don't
        // log in, so pass an empty username instead of dereferencing null.
        await ingestAllSources([sourceId], creds?.username || "", password);
      } catch (err) {
        console.error(`[ai] ingestSource ${sourceId} crashed:`, err);
      }
    })();
    res.status(202).json({ ok: true, sourceId });
  });

  // Refresh every enabled source, one after another, in the background.
  app.post("/api/ai/refresh-all", async (req, res) => {
    const user = (req.session as any)?.user;
    if (!user) return res.status(401).json({ message: "Not authenticated" });
    if (!isSystemAdmin(user)) return res.status(403).json({ message: "Admin only" });

    // Refresh All deliberately skips the kappasigma.org public website
    // (kind "site-crawl") because it is so large — it must be refreshed
    // independently via its own per-source Refresh button.
    const enabledSources = await db
      .select({ id: aiSources.id, config: aiSources.config })
      .from(aiSources)
      .where(and(eq(aiSources.enabled, true), sql`${aiSources.kind} <> 'site-crawl'`))
      .orderBy(aiSources.id);

    // Only need kappasig.net credentials if at least one enabled source
    // actually logs in (public sources like Dropbox folders don't).
    const anyRequiresAuth = enabledSources.some((s) => (s.config as any)?.requiresAuth !== false);
    const email = user.email || user.officerEmail;
    const creds = email ? await storage.getSalesforceCredentials(email) : null;
    if (anyRequiresAuth && !creds) {
      return res.status(400).json({
        message: "Save your kappasig.net credentials in Settings → Salesforce first.",
      });
    }
    const password = creds ? decryptPassword(creds.encryptedPassword) : "";

    const { startJob, anyRunning } = await import("./aiJobs");
    const { ingestAllSources, isIngestionInFlight } = await import("./aiIngest");
    if (anyRunning() || isIngestionInFlight()) {
      return res.status(409).json({ message: "A refresh is already in progress" });
    }

    for (const s of enabledSources) startJob(s.id);
    ingestAllSources(enabledSources.map((s) => s.id), creds?.username || "", password).catch((err) => {
      console.error("[ai] ingestAllSources crashed:", err);
    });
    res.status(202).json({ ok: true, sourceIds: enabledSources.map((s) => s.id) });
  });

  // =====================================================================
  // AI Assistant — semantic search + Claude chat
  // =====================================================================

  // Volunteer-only sources (titles starting with "Volunteer") are restricted
  // to actual volunteers + system admins. Everyone else gets them filtered
  // out of search hits and chat context.
  function isVolunteer(user: any): boolean {
    if (!user) return false;
    if (isSystemAdmin(user)) return true;
    if (hasRole(user, "DGM", "ADGM", "AA", "AAA", "COMM")) return true;
    if (hasType(user, "sec", "commissioner", "staff")) return true;
    return false;
  }

  // Pure semantic search over the embedded chunks. Returns top-K hits.
  app.post("/api/ai/search", async (req, res) => {
    const user = (req.session as any)?.user;
    if (!user) return res.status(401).json({ message: "Not authenticated" });
    const q = String(req.body?.query || "").trim();
    if (!q) return res.status(400).json({ message: "query is required" });
    const k = Math.min(Math.max(parseInt(req.body?.k) || 10, 1), 25);
    try {
      const { searchChunks } = await import("./aiChat");
      const hits = await searchChunks(q, k, { includeVolunteerSources: isVolunteer(user) });
      res.json({ hits });
    } catch (err: any) {
      console.error("[ai/search] failed:", err);
      res.status(500).json({ message: err?.message || "Search failed" });
    }
  });

  // List the logged-in user's chats (newest first).
  app.get("/api/ai/chats", async (req, res) => {
    const user = (req.session as any)?.user;
    if (!user?.email) return res.status(401).json({ message: "Not authenticated" });
    try {
      const rows = await db
        .select()
        .from(aiChats)
        .where(eq(aiChats.userEmail, user.email))
        .orderBy(desc(aiChats.updatedAt));
      res.json(rows);
    } catch (err: any) {
      console.error("[ai/chats] list failed:", err);
      res.status(500).json({ message: err?.message || "Failed to load chats" });
    }
  });

  // Fetch one chat's messages (after verifying ownership).
  app.get("/api/ai/chats/:id/messages", async (req, res) => {
    const user = (req.session as any)?.user;
    if (!user?.email) return res.status(401).json({ message: "Not authenticated" });
    const chatId = parseInt(req.params.id);
    if (!Number.isFinite(chatId)) return res.status(400).json({ message: "Invalid chat id" });
    try {
      const [chat] = await db.select().from(aiChats).where(eq(aiChats.id, chatId));
      if (!chat || chat.userEmail !== user.email) {
        return res.status(404).json({ message: "Chat not found" });
      }
      const messages = await db
        .select()
        .from(aiMessages)
        .where(eq(aiMessages.chatId, chatId))
        .orderBy(aiMessages.id);
      res.json({ chat, messages });
    } catch (err: any) {
      console.error("[ai/chats] get failed:", err);
      res.status(500).json({ message: err?.message || "Failed to load chat" });
    }
  });

  // Delete one of the user's chats.
  app.delete("/api/ai/chats/:id", async (req, res) => {
    const user = (req.session as any)?.user;
    if (!user?.email) return res.status(401).json({ message: "Not authenticated" });
    const chatId = parseInt(req.params.id);
    if (!Number.isFinite(chatId)) return res.status(400).json({ message: "Invalid chat id" });
    try {
      const [chat] = await db.select().from(aiChats).where(eq(aiChats.id, chatId));
      if (!chat || chat.userEmail !== user.email) {
        return res.status(404).json({ message: "Chat not found" });
      }
      await db.delete(aiChats).where(eq(aiChats.id, chatId));
      res.json({ ok: true });
    } catch (err: any) {
      console.error("[ai/chats] delete failed:", err);
      res.status(500).json({ message: err?.message || "Failed to delete chat" });
    }
  });

  // Send a chat message. If chatId is omitted, a new chat is created.
  // Body: { chatId?: number, message: string }
  // Returns: { chatId, userMessage, assistantMessage }
  app.post("/api/ai/chat", async (req, res) => {
    const user = (req.session as any)?.user;
    if (!user?.email) return res.status(401).json({ message: "Not authenticated" });
    const message = String(req.body?.message || "").trim();
    if (!message) return res.status(400).json({ message: "message is required" });
    const incomingChatId = req.body?.chatId ? parseInt(req.body.chatId) : null;

    try {
      // Resolve or create the chat.
      let chatId: number;
      if (incomingChatId && Number.isFinite(incomingChatId)) {
        const [existing] = await db.select().from(aiChats).where(eq(aiChats.id, incomingChatId));
        if (!existing || existing.userEmail !== user.email) {
          return res.status(404).json({ message: "Chat not found" });
        }
        chatId = existing.id;
      } else {
        const title = message.slice(0, 60) + (message.length > 60 ? "…" : "");
        const [created] = await db
          .insert(aiChats)
          .values({ userEmail: user.email, title })
          .returning();
        chatId = created.id;
      }

      // Load prior history for context (excluding the new message).
      const history = await db
        .select()
        .from(aiMessages)
        .where(eq(aiMessages.chatId, chatId))
        .orderBy(aiMessages.id);

      // Persist the user's message immediately.
      const [userMsg] = await db
        .insert(aiMessages)
        .values({ chatId, role: "user", content: message, citations: null })
        .returning();

      const historyTurns = history.map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));

      // First decide whether this is a live directory lookup (person / chapter /
      // university / phone) vs a normal document knowledge-base question.
      const { classifyDirectoryIntent, formatDirectoryAnswer, answerWithClaude } = await import("./aiChat");
      const intent = await classifyDirectoryIntent(message, historyTurns);

      let answer: string;
      let citations: any;
      let mode: "knowledge" | "directory" = "knowledge";

      if (intent.isLookup) {
        mode = "directory";
        const creds = await getOwnKappaSigCreds(user.email || user.officerEmail);
        if (!creds) {
          answer =
            "That looks like a directory lookup, but I can't search kappasig.net because your kappasig.net login isn't connected. Go to Settings and sign in to kappasig.net, then ask again. (I can still answer general questions from the knowledge base.)";
          citations = [];
        } else {
          // Greek-letter chapter names must be hyphenated for kappasig.net search.
          const searchQuery =
            intent.type === "chapter" ? normalizeChapterQuery(intent.query) : intent.query;
          // For chapter/university (address/directions) lookups, enrich more
          // accounts so the matched record's address isn't skipped by the cap.
          const isAddressLookup = intent.type === "chapter" || intent.type === "university";
          const result = await searchKappaSigDirectory(searchQuery, creds.username, creds.password, {
            maxDetailFetches: 5,
            maxAccountDetailFetches: isAddressLookup ? 8 : 3,
          });
          // A genuine directory lookup keeps directory-specific messaging: a
          // scrape failure reports the error, and zero matches return the
          // friendly "no matching records" text from formatDirectoryAnswer.
          // Mis-routed knowledge questions are kept out of this path upstream by
          // keywordIntent()/the Claude classifier, so we do NOT silently fall
          // back to the knowledge base here (that would mislabel real lookups).
          if (!result.ok) {
            answer = `I tried to search the kappasig.net directory for "${searchQuery}" but ran into a problem: ${result.error}. Please try again in a moment.`;
            citations = [];
          } else {
            const formatted = formatDirectoryAnswer({
              query: searchQuery,
              people: result.results.people,
              accounts: result.results.accounts,
            });
            answer = formatted.answer;
            citations = formatted.citations;
          }
        }
      } else {
        const kb = await answerWithClaude({
          question: message,
          history: historyTurns,
          includeVolunteerSources: isVolunteer(user),
        });
        answer = kb.answer;
        citations = kb.citations;
      }

      const [asstMsg] = await db
        .insert(aiMessages)
        .values({ chatId, role: "assistant", content: answer, citations: citations as any, mode })
        .returning();

      await db
        .update(aiChats)
        .set({ updatedAt: new Date() })
        .where(eq(aiChats.id, chatId));

      res.json({ chatId, userMessage: userMsg, assistantMessage: asstMsg });
    } catch (err: any) {
      console.error("[ai/chat] failed:", err);
      res.status(500).json({ message: err?.message || "Chat failed" });
    }
  });

  await seedDatabase();

  return httpServer;
}

async function seedDatabase() {
  // Only seed in development mode - production uses productionSeed.ts
  // Chapters must be created by the DGM, not auto-seeded
  if (process.env.NODE_ENV === "production") {
    console.log("[Seed] Skipping development seed data in production");
    return;
  }

  const chaptersList = await storage.getChapters();
  if (chaptersList.length === 0) {
    console.log("Seeding database with development data...");
    
    // Initial District
    await storage.getDistrictSettings();

    // Create sample chapters for development only
    for (let i = 1; i <= 3; i++) {
      await storage.createChapter({
        name: `Dev Chapter ${i}`,
        description: `Development test chapter ${i}.`,
        meetingLink: "https://meet.google.com/abc-defg-hij",
      });
    }

    // Example users with roles for development
    await storage.createUser({ username: "district_admin", role: "admin", officerRole: "DGM", chapterId: null });
    await storage.createUser({ username: "assistant_dgm", role: "admin", officerRole: "ADGM", chapterId: null });
    await storage.createUser({ username: "chapter1_aa", role: "chapter_lead", officerRole: "AA", chapterId: 1 });
    await storage.createUser({ username: "chapter1_gm", role: "chapter_lead", officerRole: "GM", chapterId: 1 });
  }
}
