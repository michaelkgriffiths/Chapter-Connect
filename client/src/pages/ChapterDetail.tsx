import { Sidebar } from "@/components/Sidebar";
import { useChapter } from "@/hooks/use-chapters";
import { useDistrict } from "@/hooks/use-district";
import { useAnnouncements, useCreateAnnouncement } from "@/hooks/use-announcements";
import { useEvents, useCreateEvent, useDeleteEvent } from "@/hooks/use-events";
import { useCreateSocialLink, useDeleteSocialLink } from "@/hooks/use-social-links";
import { useAuth } from "@/hooks/use-auth";
import { useOfficerPositions } from "@/hooks/use-officer-positions";
import { useEphemeralChat } from "@/hooks/use-ephemeral-chat";
import { useRoute } from "wouter";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { SocialIcon } from "@/components/SocialMediaIcons";
import { AnnouncementCard } from "@/components/AnnouncementCard";
import { ChapterChat } from "@/components/ChapterChat";
import { LocationSharing } from "@/components/LocationSharing";
import { LocationMap } from "@/components/LocationMap";
import { MemberRoster } from "@/components/MemberRoster";
import { Video, Calendar as CalendarIcon, Megaphone, Share2, Plus, Trash2, Users, Crown, CalendarPlus, Clock, MessageSquare, MapPin, Mail, Phone, Bell, QrCode, UserCheck, AlertTriangle, Camera, X, ExternalLink, Loader2, RefreshCw, FileDown, Receipt, Smartphone, Share, Sprout } from "lucide-react";
import { formatPhoneNumber } from "@/lib/formatters";
import { groupOfficers, type OfficerGroupKey } from "@shared/officerGrouping";
import { Link } from "wouter";
import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage, FormDescription } from "@/components/ui/form";
import { api } from "@shared/routes";
import type { InsertAnnouncement, InsertSocialLink, InsertEvent } from "@shared/schema";
import { EventAttendance } from "@/components/EventAttendance";
import { ChapterVotes } from "@/components/ChapterVotes";
import { ChapterAGC } from "@/components/ChapterAGC";
import ColonyRoadmap from "@/components/ColonyRoadmap";
import ChapterNews from "@/components/ChapterNews";
import { MessagingPanel, type Recipient } from "@/components/MessagingPanel";
import { KappaSigOfficerImportButton } from "@/components/KappaSigOfficerImportButton";
import { KappaSigFaceDataButton } from "@/components/KappaSigFaceDataButton";
import { ChapterFaceData } from "@/components/ChapterFaceData";
import { ChapterAccountSummary } from "@/components/ChapterAccountSummary";
import { format } from "date-fns";

// --- Form Schemas ---
const announcementSchema = api.announcements.create.input;
const socialLinkSchema = api.socialLinks.create.input;

// Social media handle form schema (simplified input)
const socialHandleSchema = z.object({
  platform: z.string().min(1),
  handle: z.string().min(1, "Handle is required"),
  chapterId: z.number(),
});


// Helper to build full URL from platform + handle
function buildSocialUrl(platform: string, handle: string): string {
  const cleanHandle = handle.replace(/^@/, '').trim();
  const urls: Record<string, string> = {
    facebook: `https://facebook.com/${cleanHandle}`,
    instagram: `https://instagram.com/${cleanHandle}`,
    twitter: `https://twitter.com/${cleanHandle}`,
    tiktok: `https://tiktok.com/@${cleanHandle}`,
    snapchat: `https://snapchat.com/add/${cleanHandle}`,
  };
  return urls[platform.toLowerCase()] || `https://${platform}.com/${cleanHandle}`;
}

const eventSchema = z.object({
  title: z.string().min(1, "Title is required"),
  description: z.string().optional(),
  startDate: z.string().min(1, "Start date is required"),
  endDate: z.string().optional().default(""),
  allDay: z.boolean().default(false),
  isMandatory: z.boolean().default(false),
  scope: z.enum(["chapter", "district"]).default("chapter"),
  chapterId: z.number().optional(),
}).refine((data) => !data.endDate || new Date(data.endDate) >= new Date(data.startDate), {
  message: "End date must be after start date",
  path: ["endDate"],
});

interface KSInvoice {
  orderNumber: string;
  total: string;
  orderDate: string;
  status: string;
  balance: string;
  rosterUrl?: string;
}

function ChapterInvoices({ chapterId, salesforceId, canManage }: { chapterId: number; salesforceId: string | null; canManage: boolean }) {
  const hasSfId = !!salesforceId && /^[A-Za-z0-9]{15,18}$/.test(salesforceId);
  const invoiceUrl = hasSfId
    ? `https://www.kappasig.net/commerceContainer?to=%2Finvoices%2F&cId=${salesforceId}&isdtp=p1`
    : null;

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery<{ invoices: KSInvoice[]; cachedAt?: number }>({
    queryKey: ["/api/kappasig/invoices", chapterId],
    queryFn: async () => {
      const res = await fetch(`/api/kappasig/invoices?chapterId=${chapterId}`, { credentials: "include" });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.message || `Failed (${res.status})`);
      }
      return res.json();
    },
    enabled: hasSfId,
    staleTime: 6 * 60 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const parseAmount = (s: string) => {
    const n = parseFloat((s || "").replace(/[^0-9.\-]/g, ""));
    return isNaN(n) ? 0 : n;
  };
  const totals = (data?.invoices || []).reduce(
    (acc, r) => ({ total: acc.total + parseAmount(r.total), balance: acc.balance + parseAmount(r.balance) }),
    { total: 0, balance: 0 }
  );
  const fmtMoney = (n: number) => `$${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  return (
    <Card>
      <CardContent className="p-6 space-y-4">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
              <Receipt className="w-5 h-5 text-indigo-600" />
              Chapter Invoices
            </h2>
            <p className="text-sm text-muted-foreground mt-1">
              Live data scraped from kappasig.net
            </p>
          </div>
          <div className="flex items-center gap-2">
            {invoiceUrl && (
              <a
                href={invoiceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-sm text-indigo-600 hover:text-indigo-800 hover:underline"
                data-testid="link-invoice-source"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                View on kappasig.net
              </a>
            )}
            {hasSfId && (
              <Button
                variant="default"
                size="sm"
                onClick={async () => {
                  await fetch(`/api/kappasig/invoices?chapterId=${chapterId}&refresh=1`, { credentials: "include" });
                  refetch();
                }}
                disabled={isFetching}
                data-testid="button-pull-invoices"
              >
                <RefreshCw className={`w-4 h-4 mr-2 ${isFetching ? "animate-spin" : ""}`} />
                {data?.invoices?.length ? "Refresh" : "Pull Invoices"}
              </Button>
            )}
          </div>
        </div>

        {!hasSfId ? (
          <p className="text-sm text-muted-foreground py-4" data-testid="text-invoices-no-sfid">
            {canManage
              ? "This chapter has no Salesforce ID set. Set it from Manage Chapters (use the kappasig.net chapter search) to enable invoices."
              : "Invoices unavailable: this chapter has no Salesforce ID set."}
          </p>
        ) : isLoading ? (
          <div className="flex items-center justify-center py-12 text-muted-foreground">
            <Loader2 className="w-5 h-5 animate-spin mr-2" />
            Loading invoices from kappasig.net (this may take up to a minute on first load)…
          </div>
        ) : isError ? (
          <div className="text-sm text-red-600 dark:text-red-400 py-4" data-testid="text-invoices-error">
            Could not load invoices: {(error as Error)?.message}
          </div>
        ) : !data || data.invoices.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4">No invoices found.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50">
                  <th className="text-left py-2 px-3 font-semibold text-slate-700">Order Number</th>
                  <th className="text-right py-2 px-3 font-semibold text-slate-700">Total</th>
                  <th className="text-left py-2 px-3 font-semibold text-slate-700">Order Date</th>
                  <th className="text-left py-2 px-3 font-semibold text-slate-700">Status</th>
                  <th className="text-right py-2 px-3 font-semibold text-slate-700">Balance</th>
                  <th className="text-left py-2 px-3 font-semibold text-slate-700">Roster PDF</th>
                </tr>
              </thead>
              <tbody>
                {data.invoices.map((inv, i) => (
                  <tr key={`${inv.orderNumber}-${i}`} className="border-b border-slate-100 hover:bg-slate-50" data-testid={`row-invoice-${inv.orderNumber}`}>
                    <td className="py-2 px-3 font-mono text-xs text-foreground" data-testid={`text-order-${inv.orderNumber}`}>{inv.orderNumber}</td>
                    <td className="py-2 px-3 text-right tabular-nums">{inv.total}</td>
                    <td className="py-2 px-3 text-muted-foreground">{inv.orderDate}</td>
                    <td className="py-2 px-3">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${/paid/i.test(inv.status) ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
                        {inv.status}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums">{inv.balance}</td>
                    <td className="py-2 px-3">
                      {inv.rosterUrl ? (
                        <a
                          href={inv.rosterUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-800 hover:underline"
                          data-testid={`link-roster-${inv.orderNumber}`}
                        >
                          <FileDown className="w-3.5 h-3.5" />
                          Roster
                        </a>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-300 font-semibold bg-slate-50">
                  <td className="py-2 px-3 text-slate-700">{data.invoices.length} invoices</td>
                  <td className="py-2 px-3 text-right tabular-nums">{fmtMoney(totals.total)}</td>
                  <td colSpan={2}></td>
                  <td className="py-2 px-3 text-right tabular-nums">{fmtMoney(totals.balance)}</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function ChapterDetail() {
  const [, params] = useRoute("/chapters/:id");
  const id = Number(params?.id);
  
  const { data: chapter, isLoading: isLoadingChapter } = useChapter(id);
  const { data: district } = useDistrict();
  const { data: announcements, isLoading: isLoadingAnnouncements } = useAnnouncements(id);
  const { data: chapterEvents, isLoading: isLoadingEvents } = useEvents({ chapterIds: [id] });
  const { data: officerPositions = [] } = useOfficerPositions();

  // Map position code → human-readable name from Settings
  const getOfficerTitle = (code: string): string => {
    const match = officerPositions.find(p => p.code.toUpperCase() === code?.toUpperCase());
    return match?.name || code;
  };

  // Group chapter leadership by position code (shared by the Officers tab UI
  // and the "Download contacts" buttons so the two never drift apart).
  const officerGroups = useMemo(() => {
    const all = (chapter?.officers as any[]) || [];
    const { officers, chapterVolunteers, districtVolunteers } = groupOfficers(all);
    return { officersList: officers, chapterVolunteers, districtVolunteers };
  }, [chapter?.officers]);

  // iPhone/iPad detection. On iOS, a multi-contact .vcf opened straight from
  // Safari only previews the FIRST card (a long-standing iOS limitation), so we
  // show step-by-step "save then add all" instructions instead of downloading
  // silently. iPadOS reports as "Macintosh" but has touch, hence the extra check.
  const isIOS = useMemo(() => {
    if (typeof navigator === "undefined") return false;
    const ua = navigator.userAgent || "";
    const iPhoneOrIpad = /iPad|iPhone|iPod/.test(ua);
    const iPadOS = ua.includes("Macintosh") && typeof document !== "undefined" && "ontouchend" in document;
    return iPhoneOrIpad || iPadOS;
  }, []);

  // Pending contact download — when set on iOS, drives the instructions dialog.
  const [contactDownload, setContactDownload] = useState<{ group: OfficerGroupKey; noun: string; count: number } | null>(null);

  const startContactDownload = (group: OfficerGroupKey) => {
    window.location.href = `/api/chapters/${id}/contacts/${group}.vcf`;
  };

  // Download contacts via a server endpoint that returns a vCard response.
  // Navigating to a real text/x-vcard URL is what lets iOS Contacts offer
  // "Add All N Contacts" — a client-side blob:/data: download only ever imports
  // the first card on iPhone.
  const handleDownloadContacts = (list: any[], noun: string, group: OfficerGroupKey) => {
    const count = (list || []).filter(o => o && o.name).length;
    if (count === 0) {
      toast({ title: "Nothing to download", description: `No ${noun} to export.`, variant: "destructive" });
      return;
    }
    if (isIOS) {
      // Show instructions; the dialog's button performs the actual download.
      setContactDownload({ group, noun, count });
      return;
    }
    startContactDownload(group);
    toast({
      title: `Exporting ${count} ${noun}`,
      description: "Open the downloaded file to add them to your phone's contacts.",
    });
  };
  const { mutateAsync: createAnnouncement } = useCreateAnnouncement();
  const { mutateAsync: createEvent } = useCreateEvent();
  const { mutateAsync: deleteEvent } = useDeleteEvent();
  const { mutateAsync: createSocialLink } = useCreateSocialLink();
  const { mutateAsync: deleteSocialLink } = useDeleteSocialLink();
  const { toast } = useToast();
  const { user, isImpersonating } = useAuth();
  
  // SEC officer roles (can view all chapters)
  const secRoles = officerPositions
    .filter(p => p.type === "sec" && p.isActive)
    .map(p => p.code);

  // Generate a unique user ID and name for ephemeral chat
  // When impersonating, use a separate identity so the real user and impersonator don't collide
  const baseUserId = user?.id?.toString() || `guest-${Math.random().toString(36).substring(7)}`;
  const baseName = user?.name || user?.email?.split('@')[0] || "Anonymous";
  const chatUserId = isImpersonating ? `impersonate-${baseUserId}` : baseUserId;
  const chatUserName = isImpersonating ? `${baseName} (Impersonating)` : baseName;

  // Ephemeral chat hook - auto-connects for locations, chat requires explicit join
  const {
    messages: chatMessages,
    locations: sharedLocations,
    activeUsers,
    isConnected: isChatConnected,
    isChatJoined,
    joinChat,
    leaveChat,
    sendMessage,
    shareLocation,
    removeLocation,
  } = useEphemeralChat(id, chatUserId, chatUserName);

  const [isAnnouncementOpen, setIsAnnouncementOpen] = useState(false);
  const [isEventOpen, setIsEventOpen] = useState(false);
  const [isSocialOpen, setIsSocialOpen] = useState(false);
  
  // Message members state
  const [isMessageMembersOpen, setIsMessageMembersOpen] = useState(false);
  const [messageSendEmail, setMessageSendEmail] = useState(true);
  const [messageSendInApp, setMessageSendInApp] = useState(true);
  const [selectedMemberTypes, setSelectedMemberTypes] = useState<string[]>(["active"]);
  const [messageSubject, setMessageSubject] = useState("");
  const [messageBody, setMessageBody] = useState("");
  const [isSendingMessage, setIsSendingMessage] = useState(false);
  const [messageMode, setMessageMode] = useState<"all" | "specific">("all");
  const [selectedMemberIds, setSelectedMemberIds] = useState<number[]>([]);
  const [memberSearch, setMemberSearch] = useState("");

  const { data: chapterMembers = [], isLoading: isLoadingMembers, isError: isMembersError } = useQuery<Array<{ id: number; name: string; email: string | null; phone: string | null; memberType: string; status: string | null }>>({
    queryKey: ['/api/chapters', id, 'members'],
    queryFn: async () => {
      const res = await fetch(`/api/chapters/${id}/members`, { credentials: 'include' });
      if (!res.ok) throw new Error("Failed to load members");
      return res.json();
    },
    enabled: isMessageMembersOpen && messageMode === "specific",
  });

  const filteredMembers = useMemo(() => {
    if (!memberSearch.trim()) return chapterMembers;
    const q = memberSearch.toLowerCase();
    return chapterMembers.filter(m =>
      m.name.toLowerCase().includes(q) ||
      m.email?.toLowerCase().includes(q) ||
      m.memberType.toLowerCase().includes(q)
    );
  }, [chapterMembers, memberSearch]);

  // Forms
  const announcementForm = useForm<InsertAnnouncement>({
    resolver: zodResolver(announcementSchema),
    defaultValues: { title: "", content: "", chapterId: id }
  });

  type SocialHandleForm = z.infer<typeof socialHandleSchema>;
  const socialForm = useForm<SocialHandleForm>({
    resolver: zodResolver(socialHandleSchema),
    defaultValues: { platform: "instagram", handle: "", chapterId: id }
  });

  type EventFormData = z.infer<typeof eventSchema>;
  const eventForm = useForm<EventFormData>({
    resolver: zodResolver(eventSchema),
    defaultValues: { 
      title: "", 
      description: "", 
      startDate: "", 
      endDate: "", 
      allDay: false,
      isMandatory: false,
      scope: "chapter",
      chapterId: id 
    }
  });

  const onAnnouncementSubmit = async (data: InsertAnnouncement) => {
    try {
      await createAnnouncement({ ...data, chapterId: id });
      toast({ title: "Success", description: "Announcement posted!" });
      setIsAnnouncementOpen(false);
      announcementForm.reset();
    } catch (e) {
      toast({ title: "Error", description: "Failed to post announcement", variant: "destructive" });
    }
  };

  const onSocialSubmit = async (data: SocialHandleForm) => {
    try {
      const url = buildSocialUrl(data.platform, data.handle);
      await createSocialLink({ platform: data.platform, url, chapterId: id });
      toast({ title: "Success", description: "Social link added!" });
      setIsSocialOpen(false);
      socialForm.reset();
    } catch (e) {
      toast({ title: "Error", description: "Failed to add link", variant: "destructive" });
    }
  };

  const onEventSubmit = async (data: EventFormData) => {
    try {
      const startStr = data.allDay && data.startDate.length === 10 ? `${data.startDate}T00:00` : data.startDate;
      const endRaw = data.endDate || data.startDate;
      const endStr = data.allDay && endRaw.length === 10 ? `${endRaw}T23:59` : endRaw;
      const eventData: InsertEvent = {
        title: data.title,
        description: data.description || null,
        startDate: new Date(startStr),
        endDate: new Date(endStr),
        allDay: data.allDay,
        isMandatory: data.isMandatory,
        scope: data.scope,
        chapterId: data.scope === "chapter" ? id : null,
      };
      await createEvent(eventData);
      toast({ title: "Success", description: "Event created!" });
      setIsEventOpen(false);
      eventForm.reset({ 
        title: "", 
        description: "", 
        startDate: "", 
        endDate: "", 
        allDay: false,
        isMandatory: false,
        scope: "chapter",
        chapterId: id 
      });
    } catch (e) {
      toast({ title: "Error", description: "Failed to create event", variant: "destructive" });
    }
  };

  const [eventToDelete, setEventToDelete] = useState<number | null>(null);

  const handleDeleteEvent = async () => {
    if (!eventToDelete) return;
    try {
      await deleteEvent(eventToDelete);
      toast({ title: "Deleted", description: "Event removed." });
      setEventToDelete(null);
    } catch (e) {
      toast({ title: "Error", description: "Failed to delete event", variant: "destructive" });
    }
  };

  const handleSendToMembers = async () => {
    if (!messageBody.trim()) return;
    if (messageMode === "all" && selectedMemberTypes.length === 0) return;
    if (messageMode === "specific" && selectedMemberIds.length === 0) return;
    
    if (!messageSendEmail && !messageSendInApp) {
      toast({ title: "Error", description: "Please select at least one delivery method", variant: "destructive" });
      return;
    }
    setIsSendingMessage(true);
    const channel = messageSendEmail ? "email" : "none";
    try {
      const payload = messageMode === "all"
        ? {
            subject: messageSubject.trim() || undefined,
            body: messageBody.trim(),
            channel,
            sendInApp: messageSendInApp,
            scope: "chapter_members" as const,
            chapterId: id,
            memberTypes: selectedMemberTypes,
          }
        : {
            subject: messageSubject.trim() || undefined,
            body: messageBody.trim(),
            channel,
            sendInApp: messageSendInApp,
            scope: "selected" as const,
            recipientIds: { members: selectedMemberIds },
          };

      const response = await fetch("/api/messages/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      
      const data = await response.json();
      
      if (!response.ok) {
        throw new Error(data.message || "Failed to send message");
      }
      
      const { result } = data;
      if (result.sent > 0) {
        toast({
          title: "Messages Sent",
          description: `Successfully sent ${result.sent} message(s).${result.failed > 0 ? ` ${result.failed} failed.` : ""}`,
        });
      } else if (result.failed > 0) {
        toast({
          title: "Send Failed",
          description: `All ${result.failed} message(s) failed to send.`,
          variant: "destructive",
        });
      }
      
      setIsMessageMembersOpen(false);
      setMessageSubject("");
      setMessageBody("");
      setSelectedMemberTypes(["active"]);
      setSelectedMemberIds([]);
      setMemberSearch("");
      setMessageMode("all");
    } catch (e: any) {
      toast({ 
        title: "Error", 
        description: e.message || "Failed to send messages", 
        variant: "destructive" 
      });
    } finally {
      setIsSendingMessage(false);
    }
  };

  if (isLoadingChapter) return <div className="p-8 md:ml-64">Loading...</div>;
  if (!chapter) return <div className="p-8 md:ml-64">Chapter not found</div>;

  // Access control: District officers (DGM, ADGM), SEC officers, or members of this chapter can view
  const userAllRoles = (user as any)?.allRoles || [user?.officerRole].filter(Boolean);
  const userAllTypes = (user as any)?.allTypes || [user?.officerType].filter(Boolean);
  const isDistrictOfficer = userAllTypes.includes("district") || userAllRoles.includes("DGM") || userAllRoles.includes("ADGM");
  const isSECOfficer = userAllRoles.some((r: string) => secRoles.includes(r));
  const isCommissioner = userAllTypes.includes("commissioner") || userAllRoles.includes("COMM");
  const isChapterMember = user?.chapterId === id;
  const canViewAllChapters = isDistrictOfficer || isSECOfficer;
  const hasAccess = canViewAllChapters || isChapterMember;
  
  // Management permissions: only officers (not all members) can manage roster
  const chapterOfficerRoles = officerPositions
    .filter(p => p.type === "chapter" && p.isActive)
    .map(p => p.code);
  const isChapterOfficer = isChapterMember && userAllRoles.some((r: string) => chapterOfficerRoles.includes(r));
  const canManageChapter = !!(isDistrictOfficer || isChapterOfficer);
  const isColony = ((chapter as any)?.recordType || "").toLowerCase().includes("colony");
  const ecPositions = ['GM', 'GP', 'GMC', 'GS', 'GT'];
  const isECOfficer = isChapterMember && userAllRoles.some((r: string) => ecPositions.includes(r));
  const canCreateVote = !!((user as any)?.isSystemAdmin || isECOfficer || isDistrictOfficer || isSECOfficer);
  // Educational Workshop approval: the colony's own Alumnus Advisor (AA),
  // a DGM/ADGM, or a System Admin. Kept narrow (DGM/ADGM by role, not the broad
  // district-type check) to exactly match the backend `isWorkshopApprover`.
  const isColonyAA = isChapterMember && userAllRoles.includes("AA");
  const isDgmOrAdgm = userAllRoles.includes("DGM") || userAllRoles.includes("ADGM");
  const canApproveWorkshops = !!((user as any)?.isSystemAdmin || isDgmOrAdgm || isColonyAA);

  if (!hasAccess) {
    return (
      <div className="flex min-h-screen bg-slate-50/50">
        <Sidebar />
        <main className="flex-1 md:ml-64 p-4 md:p-8">
          <div className="max-w-md mx-auto mt-20 text-center">
            <div className="w-20 h-20 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-6">
              <Users className="w-10 h-10 text-red-500" />
            </div>
            <h1 className="text-2xl font-display font-bold text-slate-900 mb-3">Access Restricted</h1>
            <p className="text-slate-500 mb-6">
              This chapter dashboard is only available to chapter members, district officers, and SEC officers.
            </p>
            <Link href="/chapters">
              <Button>View All Chapters</Button>
            </Link>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-slate-50/50">
      <Sidebar />
      
      <main className="flex-1 md:ml-64 p-4 md:p-8 space-y-8">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
          <div>
            <h1 className="text-3xl md:text-4xl font-display font-bold text-slate-900">{chapter.name}</h1>
            <p className="text-slate-500 mt-2 max-w-2xl">{chapter.description}</p>
          </div>
          
          <div className="flex flex-wrap gap-3">
            <Link href={`/communications?scope=chapter&chapterId=${id}`}>
              <Button variant="outline" data-testid="button-message-chapter-officers">
                <MessageSquare className="w-4 h-4 mr-2" /> Message Officers
              </Button>
            </Link>
            <Dialog open={isMessageMembersOpen} onOpenChange={setIsMessageMembersOpen}>
              <DialogTrigger asChild>
                <Button variant="outline" data-testid="button-message-chapter-members">
                  <Users className="w-4 h-4 mr-2" /> Message Members
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>Message Chapter Members</DialogTitle>
                </DialogHeader>
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label>Delivery Method</Label>
                    <div className="flex items-center gap-4 flex-wrap">
                      <div className="flex items-center gap-2">
                        <Checkbox
                          id="send-email-chapter"
                          checked={messageSendEmail}
                          onCheckedChange={(checked) => setMessageSendEmail(checked as boolean)}
                          data-testid="checkbox-send-email"
                        />
                        <Label htmlFor="send-email-chapter" className="flex items-center gap-1 cursor-pointer">
                          <Mail className="w-4 h-4" />
                          Email
                        </Label>
                      </div>
                      <div className="flex items-center gap-2">
                        <Checkbox
                          id="send-inapp-chapter"
                          checked={messageSendInApp}
                          onCheckedChange={(checked) => setMessageSendInApp(checked as boolean)}
                          data-testid="checkbox-send-inapp"
                        />
                        <Label htmlFor="send-inapp-chapter" className="flex items-center gap-1 cursor-pointer">
                          <Bell className="w-4 h-4" />
                          In-App
                        </Label>
                      </div>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label>Send To</Label>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant={messageMode === "all" ? "default" : "outline"}
                        onClick={() => setMessageMode("all")}
                        data-testid="button-mode-all"
                      >
                        All by Type
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={messageMode === "specific" ? "default" : "outline"}
                        onClick={() => setMessageMode("specific")}
                        data-testid="button-mode-specific"
                      >
                        Specific Members
                      </Button>
                    </div>
                  </div>
                  {messageMode === "all" ? (
                    <div className="space-y-2">
                      <Label>Member Types</Label>
                      <div className="flex flex-wrap gap-2">
                        {["active", "pledge", "pnm"].map((type) => (
                          <label key={type} className="flex items-center gap-2">
                            <Checkbox 
                              checked={selectedMemberTypes.includes(type)}
                              onCheckedChange={(checked) => {
                                if (checked) {
                                  setSelectedMemberTypes([...selectedMemberTypes, type]);
                                } else {
                                  setSelectedMemberTypes(selectedMemberTypes.filter(t => t !== type));
                                }
                              }}
                              data-testid={`checkbox-member-type-${type}`}
                            />
                            <span className="capitalize">{type === "pnm" ? "PNM" : type}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <Input
                          placeholder="Search members..."
                          value={memberSearch}
                          onChange={(e) => setMemberSearch(e.target.value)}
                          data-testid="input-member-search"
                        />
                      </div>
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setSelectedMemberIds(filteredMembers.map(m => m.id))}
                          data-testid="button-select-all-members"
                        >
                          Select All{memberSearch.trim() ? " Filtered" : ""}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setSelectedMemberIds([])}
                          data-testid="button-clear-members"
                        >
                          Clear
                        </Button>
                        {selectedMemberIds.length > 0 && (
                          <Badge variant="secondary" className="ml-auto">
                            {selectedMemberIds.length} selected
                          </Badge>
                        )}
                      </div>
                      <div className="border rounded-md max-h-48 overflow-y-auto">
                        {isLoadingMembers ? (
                          <p className="text-sm text-muted-foreground text-center py-4">Loading members...</p>
                        ) : isMembersError ? (
                          <p className="text-sm text-destructive text-center py-4">Failed to load members</p>
                        ) : filteredMembers.length === 0 ? (
                          <p className="text-sm text-muted-foreground text-center py-4">
                            {memberSearch.trim() ? "No members match your search" : "No members found"}
                          </p>
                        ) : (
                          filteredMembers.map((member) => (
                            <label
                              key={member.id}
                              className="flex items-center gap-3 px-3 py-2 hover-elevate cursor-pointer border-b last:border-b-0"
                              data-testid={`member-select-${member.id}`}
                            >
                              <Checkbox
                                checked={selectedMemberIds.includes(member.id)}
                                onCheckedChange={(checked) => {
                                  if (checked) {
                                    setSelectedMemberIds(prev => [...prev, member.id]);
                                  } else {
                                    setSelectedMemberIds(prev => prev.filter(id => id !== member.id));
                                  }
                                }}
                              />
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-medium truncate">{member.name}</p>
                                <p className="text-xs text-muted-foreground truncate">{member.email || "No email"}</p>
                              </div>
                              <Badge variant="secondary" className="capitalize shrink-0">
                                {member.memberType === "pnm" ? "PNM" : member.memberType}
                              </Badge>
                            </label>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                  {messageSendEmail && (
                    <div className="space-y-2">
                      <Label htmlFor="message-subject">Subject</Label>
                      <Input 
                        id="message-subject"
                        value={messageSubject}
                        onChange={(e) => setMessageSubject(e.target.value)}
                        placeholder="Enter subject..."
                        data-testid="input-message-subject"
                      />
                    </div>
                  )}
                  <div className="space-y-2">
                    <Label htmlFor="message-body">Message</Label>
                    <Textarea 
                      id="message-body"
                      value={messageBody}
                      onChange={(e) => setMessageBody(e.target.value)}
                      placeholder="Enter your message..."
                      rows={4}
                      data-testid="input-message-body"
                    />
                  </div>
                  <Button 
                    onClick={handleSendToMembers}
                    disabled={isSendingMessage || !messageBody.trim() || (messageMode === "all" && selectedMemberTypes.length === 0) || (messageMode === "specific" && selectedMemberIds.length === 0)}
                    className="w-full"
                    data-testid="button-send-message"
                  >
                    {isSendingMessage ? "Sending..." : `Send Message${messageMode === "specific" && selectedMemberIds.length > 0 ? ` to ${selectedMemberIds.length} member${selectedMemberIds.length !== 1 ? "s" : ""}` : ""}`}
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
            {chapter.meetingLink && (
              <a href={chapter.meetingLink} target="_blank" rel="noopener noreferrer">
                <Button className="bg-indigo-600 hover:bg-indigo-700 shadow-lg shadow-indigo-500/20">
                  <Video className="w-4 h-4 mr-2" /> Join Meeting
                </Button>
              </a>
            )}
          </div>
        </div>

        {/* Tabs */}
        <Tabs defaultValue="overview" className="space-y-6">
          <TabsList className="bg-white border border-slate-200 p-1 rounded-xl shadow-sm flex flex-wrap h-auto gap-1 justify-start w-full">
            <TabsTrigger value="overview" className="data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-600 rounded-lg">Overview</TabsTrigger>
            <TabsTrigger value="communications" className="data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-600 rounded-lg">Communications</TabsTrigger>
            <TabsTrigger value="roster" className="data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-600 rounded-lg" data-testid="tab-roster">Roster</TabsTrigger>
            <TabsTrigger value="community" className="data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-600 rounded-lg">Community</TabsTrigger>
            <TabsTrigger value="officers" className="data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-600 rounded-lg">Officers</TabsTrigger>
            <TabsTrigger value="invoices" className="data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-600 rounded-lg" data-testid="tab-invoices">Invoices</TabsTrigger>
            <TabsTrigger value="agc" className="data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-600 rounded-lg" data-testid="tab-agc">AGC</TabsTrigger>
            {isColony && (
              <TabsTrigger value="colony" className="data-[state=active]:bg-amber-50 data-[state=active]:text-amber-700 rounded-lg" data-testid="tab-colony">Colony Road Map</TabsTrigger>
            )}
            <TabsTrigger value="spotlight" className="data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-600 rounded-lg" data-testid="tab-spotlight">Spotlight</TabsTrigger>
            <TabsTrigger value="calendar" className="data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-600 rounded-lg">Calendar</TabsTrigger>
            <TabsTrigger value="votes" className="data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-600 rounded-lg" data-testid="tab-votes">Votes</TabsTrigger>
            <TabsTrigger value="announcements" className="data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-600 rounded-lg">Announcements</TabsTrigger>
          </TabsList>

          {/* OVERVIEW TAB */}
          <TabsContent value="overview" className="space-y-6">
            {(chapter.recordType || "").toLowerCase().includes("colony") && (
              <Card className="border-amber-300 bg-amber-50" data-testid="banner-colony">
                <CardContent className="p-4 flex items-center gap-3">
                  <div className="bg-amber-100 p-2 rounded-lg text-amber-700">
                    <Sprout className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="font-semibold text-amber-900">{chapter.name} is a Colony</p>
                      <Badge className="bg-amber-600 hover:bg-amber-600 text-white" data-testid="badge-colony">Colony</Badge>
                    </div>
                    <p className="text-sm text-amber-800">
                      This group is currently a colony (not yet a chartered chapter), per its kappasig.net record type.
                    </p>
                  </div>
                </CardContent>
              </Card>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Social Media Card */}
              <Card>
                <CardHeader className="flex flex-row items-center justify-between gap-4 flex-wrap pb-2">
                  <CardTitle className="text-lg font-display">Social Media</CardTitle>
                  <Dialog open={isSocialOpen} onOpenChange={setIsSocialOpen}>
                    <DialogTrigger asChild>
                      <Button size="sm" variant="outline"><Plus className="w-4 h-4 mr-2" /> Add Link</Button>
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle>Add Social Media Link</DialogTitle>
                      </DialogHeader>
                      <Form {...socialForm}>
                        <form onSubmit={socialForm.handleSubmit(onSocialSubmit)} className="space-y-4">
                          <FormField control={socialForm.control} name="platform" render={({ field }) => (
                            <FormItem>
                              <FormLabel>Platform</FormLabel>
                              <Select onValueChange={field.onChange} defaultValue={field.value}>
                                <FormControl>
                                  <SelectTrigger>
                                    <SelectValue placeholder="Select platform" />
                                  </SelectTrigger>
                                </FormControl>
                                <SelectContent>
                                  {["facebook", "instagram", "twitter", "tiktok", "snapchat"].map(p => (
                                    <SelectItem key={p} value={p} className="capitalize">{p}</SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                              <FormMessage />
                            </FormItem>
                          )} />
                          <FormField control={socialForm.control} name="handle" render={({ field }) => (
                            <FormItem>
                              <FormLabel>Account Handle</FormLabel>
                              <FormControl>
                                <Input placeholder="@yourusername" {...field} />
                              </FormControl>
                              <FormDescription>
                                Just enter your username or handle (e.g., @kappasigma)
                              </FormDescription>
                              <FormMessage />
                            </FormItem>
                          )} />
                          <Button type="submit" className="w-full">Add Link</Button>
                        </form>
                      </Form>
                    </DialogContent>
                  </Dialog>
                </CardHeader>
                <CardContent>
                  {chapter.socialLinks && chapter.socialLinks.length > 0 ? (
                    <div className="flex flex-wrap gap-4">
                      {chapter.socialLinks.map((link) => (
                        <div key={link.id} className="relative group">
                          <SocialIcon platform={link.platform} url={link.url} className="w-12 h-12 text-2xl" />
                          <button 
                            onClick={() => deleteSocialLink({ id: link.id, chapterId: id })}
                            className="absolute -top-1 -right-1 bg-red-500 text-white rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center py-8 text-slate-500 border-2 border-dashed border-slate-100 rounded-xl">
                      <Share2 className="w-8 h-8 mx-auto mb-2 opacity-50" />
                      <p>No social links added yet</p>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Quick Info Card */}
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg font-display">Chapter Info</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex items-center gap-3 text-slate-600">
                    <div className="bg-indigo-50 p-2 rounded-lg text-indigo-600">
                      <CalendarIcon className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="font-medium text-slate-900">Regular Meetings</p>
                      <p className="text-sm">Check calendar for upcoming sessions</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 text-slate-600">
                    <div className="bg-purple-50 p-2 rounded-lg text-purple-600">
                      <Video className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="font-medium text-slate-900">Virtual Room</p>
                      <p className="text-sm truncate max-w-[200px]">{chapter.meetingLink || "No link set"}</p>
                    </div>
                  </div>
                  {chapter.googleCalendarId && (
                    <div className="flex items-center gap-3 text-slate-600">
                      <div className="bg-emerald-50 p-2 rounded-lg text-emerald-600">
                        <CalendarPlus className="w-5 h-5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-slate-900">Subscribe to Calendar</p>
                        <a 
                          href={`/api/calendar/chapter/${id}/feed.ics`} 
                          className="text-sm text-indigo-600 hover:underline truncate block"
                          data-testid="link-ical-subscribe"
                        >
                          Add to your calendar app
                        </a>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            {/* Chapter Summary — consolidated key details scraped from the
                chapter's kappasig.net account page. Sits above FACE Data. */}
            <ChapterAccountSummary chapterId={id} />

            {/* FACE Data — cached snapshot rendered at the bottom of Overview
                so the most important chapter metrics are one scroll away. The
                dedicated FACE Data tab still exists for a focused view. */}
            <ChapterFaceData chapterId={id} />

          </TabsContent>

          {/* COMMUNICATIONS TAB */}
          <TabsContent value="communications" className="space-y-6">
            <MessagingPanel
              recipients={(chapter.officers || [])
                .filter((o: any) => {
                  const allowedRoles = ['GM', 'GP', 'GMC', 'GS', 'GT', 'AA', 'AAA'];
                  return allowedRoles.includes(o.role);
                })
                .map((o: any) => ({
                  id: o.id,
                  name: o.name,
                  email: o.email,
                  phone: o.phone,
                  position: o.role,
                  subtitle: getOfficerTitle(o.role),
                  type: "chapter" as const,
                }))}
              title={`Message ${chapter.name} Officers`}
              description={`Send email or in-app message to chapter officers`}
              accentColor="emerald"
              endpoint="/api/messages/volunteers"
            />
          </TabsContent>

          {/* ROSTER TAB */}
          <TabsContent value="roster">
            <MemberRoster chapterId={id} canManage={canManageChapter} salesforceId={chapter.salesforceId} />
          </TabsContent>

          {/* COMMUNITY TAB */}
          <TabsContent value="community" className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <ChapterChat
                chapterName={chapter.name}
                userId={chatUserId}
                messages={chatMessages}
                activeUsers={activeUsers}
                isConnected={isChatConnected}
                isJoined={isChatJoined}
                onJoin={joinChat}
                onLeave={leaveChat}
                onSendMessage={sendMessage}
              />
              <LocationSharing
                locations={sharedLocations}
                userId={chatUserId}
                onShareLocation={shareLocation}
                onRemoveLocation={removeLocation}
                isConnected={isChatConnected}
              />
            </div>
            <LocationMap
              locations={sharedLocations}
              userId={chatUserId}
            />
          </TabsContent>

          {/* OFFICERS TAB */}
          <TabsContent value="officers">
            <Card>
              <CardHeader className="flex flex-row items-start justify-between gap-4 flex-wrap">
                <div className="min-w-0">
                  <CardTitle className="flex items-center gap-2">
                    <Crown className="w-5 h-5 text-amber-500" />
                    Chapter Leadership
                  </CardTitle>
                  <CardDescription>
                    Officers serving in this chapter
                  </CardDescription>
                </div>
                <div className="flex flex-wrap gap-2">
                  {canManageChapter && (
                    <KappaSigOfficerImportButton chapterId={id} />
                  )}
                  {chapter.officers && chapter.officers.length > 0 && (
                    <Link href={`/communications?scope=chapter&chapterId=${id}`}>
                      <Button variant="outline" size="sm" data-testid="button-message-chapter-officers">
                        <MessageSquare className="w-4 h-4 mr-2" />
                        Message Officers
                      </Button>
                    </Link>
                  )}
                  {officerGroups.officersList.length > 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleDownloadContacts(officerGroups.officersList, "officer contacts", "officers")}
                      data-testid="button-download-officers"
                    >
                      <FileDown className="w-4 h-4 mr-2" />
                      Download Officers
                    </Button>
                  )}
                  {officerGroups.chapterVolunteers.length > 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleDownloadContacts(officerGroups.chapterVolunteers, "volunteer contacts", "chapter-volunteers")}
                      data-testid="button-download-volunteers"
                    >
                      <FileDown className="w-4 h-4 mr-2" />
                      Download Volunteers
                    </Button>
                  )}
                </div>
              </CardHeader>
              <CardContent>
                {chapter.officers && chapter.officers.length > 0 ? (
                  (() => {
                    const { officersList, chapterVolunteers, districtVolunteers } = officerGroups;

                    const renderCard = (officer: any) => (
                      <div key={`${officer.id}-${officer.position}`} className="flex items-center gap-3 p-4 bg-slate-50 dark:bg-slate-800 rounded-xl border">
                        <div className="w-12 h-12 flex-shrink-0 rounded-full bg-gradient-to-br from-indigo-500 to-purple-500 flex items-center justify-center text-white font-bold">
                          {officer.name.substring(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="font-medium">{officer.name}</p>
                          <p className="text-sm text-indigo-600 dark:text-indigo-400 font-semibold">{getOfficerTitle(officer.position)}</p>
                          <div className="flex flex-col gap-0.5 mt-1">
                            {officer.email && (
                              <a href={`mailto:${officer.email}`} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                                <Mail className="w-3 h-3 flex-shrink-0" />
                                <span className="truncate">{officer.email}</span>
                              </a>
                            )}
                            {officer.phone && (
                              <a href={`tel:${officer.phone.replace(/\D/g, '')}`} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground whitespace-nowrap">
                                <Phone className="w-3 h-3 flex-shrink-0" />
                                <span>{formatPhoneNumber(officer.phone)}</span>
                              </a>
                            )}
                          </div>
                        </div>
                      </div>
                    );

                    return (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div>
                          <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300 mb-3" data-testid="heading-officers">Officers</h3>
                          {officersList.length > 0 ? (
                            <div className="flex flex-col gap-3">{officersList.map(renderCard)}</div>
                          ) : (
                            <p className="text-sm text-slate-400">No officers listed.</p>
                          )}
                        </div>
                        <div className="space-y-6">
                          <div>
                            <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300 mb-3" data-testid="heading-chapter-volunteers">Chapter Volunteers</h3>
                            {chapterVolunteers.length > 0 ? (
                              <div className="flex flex-col gap-3">{chapterVolunteers.map(renderCard)}</div>
                            ) : (
                              <p className="text-sm text-slate-400">No chapter volunteers listed.</p>
                            )}
                          </div>
                          <div>
                            <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300 mb-3" data-testid="heading-district-volunteers">District Volunteers</h3>
                            {districtVolunteers.length > 0 ? (
                              <div className="flex flex-col gap-3">{districtVolunteers.map(renderCard)}</div>
                            ) : (
                              <p className="text-sm text-slate-400">No district volunteers listed.</p>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })()
                ) : (
                  <div className="text-center py-12 border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-xl">
                    <Users className="w-12 h-12 mx-auto text-slate-300 dark:text-slate-600 mb-3" />
                    <p className="text-slate-500 dark:text-slate-400">No officers assigned to this chapter yet.</p>
                    <p className="text-sm text-slate-400 dark:text-slate-500 mt-1">Visit Chapter Management to add officers.</p>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* CALENDAR TAB - Shows Chapter's Own Calendar */}
          <TabsContent value="calendar" className="space-y-6">
            {/* Chapter Calendar */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-lg font-display">{chapter.name} Calendar</CardTitle>
                <CardDescription>Chapter schedule and events</CardDescription>
              </CardHeader>
              <CardContent className="p-0 overflow-hidden rounded-b-xl bg-white min-h-[500px] border-t border-slate-200">
                {chapter.googleCalendarId ? (
                  <iframe 
                    src={`https://calendar.google.com/calendar/embed?src=${encodeURIComponent(chapter.googleCalendarId)}&ctz=America%2FChicago`}
                    style={{ borderWidth: 0 }} 
                    width="100%" 
                    height="500" 
                    frameBorder="0" 
                    scrolling="no"
                  ></iframe>
                ) : (
                  <div className="flex flex-col items-center justify-center h-[500px] text-slate-500">
                    <CalendarIcon className="w-16 h-16 mb-4 text-slate-300" />
                    <p className="text-lg">No calendar configured for this chapter.</p>
                    <p className="text-sm text-muted-foreground">Contact a District Officer to provision Google resources.</p>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Chapter Events */}
            <div className="flex justify-between items-center mb-6 gap-4 flex-wrap">
              <div className="min-w-0">
                <h3 className="text-xl font-bold font-display">Chapter Events</h3>
                <p className="text-sm text-muted-foreground">Events specific to {chapter.name}</p>
              </div>
              <Dialog open={isEventOpen} onOpenChange={setIsEventOpen}>
                <DialogTrigger asChild>
                  <Button data-testid="button-new-event"><CalendarPlus className="w-4 h-4 mr-2" /> New Event</Button>
                </DialogTrigger>
                <DialogContent className="max-w-lg">
                  <DialogHeader>
                    <DialogTitle>Create Event</DialogTitle>
                  </DialogHeader>
                  <Form {...eventForm}>
                    <form onSubmit={eventForm.handleSubmit(onEventSubmit)} className="space-y-4">
                      <FormField control={eventForm.control} name="title" render={({ field }) => (
                        <FormItem>
                          <FormLabel>Event Title</FormLabel>
                          <FormControl>
                            <Input placeholder="Chapter Meeting" {...field} data-testid="input-event-title" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <FormField control={eventForm.control} name="description" render={({ field }) => (
                        <FormItem>
                          <FormLabel>Description (Optional)</FormLabel>
                          <FormControl>
                            <Textarea placeholder="Event details..." className="h-20" {...field} data-testid="input-event-description" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <div className="grid grid-cols-2 gap-4">
                        <FormField control={eventForm.control} name="startDate" render={({ field }) => (
                          <FormItem>
                            <FormLabel>{eventForm.watch("allDay") ? "Start Date" : "Start Date & Time"}</FormLabel>
                            <FormControl>
                              <Input type={eventForm.watch("allDay") ? "date" : "datetime-local"} {...field} data-testid="input-event-start" />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )} />
                        <FormField control={eventForm.control} name="endDate" render={({ field }) => (
                          <FormItem>
                            <FormLabel>{eventForm.watch("allDay") ? "End Date (optional)" : "End Date & Time"}</FormLabel>
                            <FormControl>
                              <Input type={eventForm.watch("allDay") ? "date" : "datetime-local"} {...field} data-testid="input-event-end" />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )} />
                      </div>
                      <div className="flex gap-6">
                        <FormField control={eventForm.control} name="allDay" render={({ field }) => (
                          <FormItem className="flex items-center gap-2 space-y-0">
                            <FormControl>
                              <Checkbox checked={field.value} onCheckedChange={(checked) => {
                                field.onChange(checked);
                                const s = eventForm.getValues("startDate");
                                const e = eventForm.getValues("endDate");
                                if (checked) {
                                  if (s) eventForm.setValue("startDate", s.slice(0, 10));
                                  if (e) eventForm.setValue("endDate", e.slice(0, 10));
                                } else {
                                  if (s && s.length === 10) eventForm.setValue("startDate", `${s}T00:00`);
                                  if (e && e.length === 10) eventForm.setValue("endDate", `${e}T00:00`);
                                }
                              }} data-testid="checkbox-all-day" />
                            </FormControl>
                            <FormLabel className="font-normal">All day event</FormLabel>
                          </FormItem>
                        )} />
                        <FormField control={eventForm.control} name="isMandatory" render={({ field }) => (
                          <FormItem className="flex items-center gap-2 space-y-0">
                            <FormControl>
                              <Checkbox checked={field.value} onCheckedChange={field.onChange} data-testid="checkbox-mandatory" />
                            </FormControl>
                            <FormLabel className="font-normal">Mandatory attendance</FormLabel>
                          </FormItem>
                        )} />
                      </div>
                      <FormField control={eventForm.control} name="scope" render={({ field }) => (
                        <FormItem>
                          <FormLabel>Event Scope</FormLabel>
                          <Select onValueChange={field.onChange} defaultValue={field.value}>
                            <FormControl>
                              <SelectTrigger data-testid="select-event-scope">
                                <SelectValue placeholder="Select scope" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value="chapter">Chapter Event</SelectItem>
                              <SelectItem value="district">District Event</SelectItem>
                            </SelectContent>
                          </Select>
                          <FormDescription>
                            District events are visible to all chapters
                          </FormDescription>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <Button type="submit" className="w-full" data-testid="button-create-event">Create Event</Button>
                    </form>
                  </Form>
                </DialogContent>
              </Dialog>
            </div>

            <div className="space-y-4">
              {isLoadingEvents ? (
                <div className="p-8 text-center">Loading events...</div>
              ) : chapterEvents?.length === 0 ? (
                <div className="p-12 text-center border-2 border-dashed border-slate-200 rounded-xl">
                  <CalendarPlus className="w-12 h-12 mx-auto text-slate-300 mb-4" />
                  <p className="text-slate-500">No events scheduled yet.</p>
                  <p className="text-sm text-slate-400 mt-1">Create an event to get started.</p>
                </div>
              ) : (
                chapterEvents?.map(event => (
                  <Card key={event.id} className="overflow-hidden">
                    <div className={`h-1.5 w-full ${event.scope === "district" ? "bg-[#aa182c]" : "bg-[#1a5632]"}`} />
                    <CardContent className="p-4">
                      <div className="flex justify-between items-start gap-4">
                        <div className="flex-1">
                          <div className="flex items-center gap-2 mb-2 flex-wrap">
                            <h4 className="font-bold text-lg">{event.title}</h4>
                            <Badge variant={event.scope === "district" ? "destructive" : "default"} className="text-xs">
                              {event.scope === "district" ? "District" : "Chapter"}
                            </Badge>
                            {event.allDay && <Badge variant="outline" className="text-xs">All Day</Badge>}
                            {event.isMandatory && <Badge variant="secondary" className="text-xs bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200">Mandatory</Badge>}
                          </div>
                          {event.description && <p className="text-slate-600 text-sm mb-2">{event.description}</p>}
                          <div className="flex items-center gap-4 text-sm text-slate-500">
                            <div className="flex items-center gap-1">
                              <Clock className="w-4 h-4" />
                              <span>{format(new Date(event.startDate), "MMM d, yyyy h:mm a")}</span>
                            </div>
                            <span>to</span>
                            <span>{format(new Date(event.endDate), "MMM d, yyyy h:mm a")}</span>
                          </div>
                        </div>
                        <Button 
                          size="icon" 
                          variant="ghost" 
                          className="text-red-500"
                          onClick={() => setEventToDelete(event.id)}
                          data-testid={`button-delete-event-${event.id}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                      {event.scope === "chapter" && event.chapterId && (
                        <EventAttendance eventId={event.id} chapterId={event.chapterId} eventTitle={event.title} />
                      )}
                    </CardContent>
                  </Card>
                ))
              )}
            </div>

            <AlertDialog open={eventToDelete !== null} onOpenChange={(open) => !open && setEventToDelete(null)}>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete Event</AlertDialogTitle>
                  <AlertDialogDescription>
                    Are you sure you want to delete this event? This action cannot be undone.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={handleDeleteEvent} className="bg-red-600 hover:bg-red-700">
                    Delete
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </TabsContent>

          {/* VOTES TAB */}
          <TabsContent value="votes">
            <ChapterVotes chapterId={id} canCreateVote={canCreateVote} />
          </TabsContent>

          {isColony && (
            <TabsContent value="colony">
              <ColonyRoadmap chapterId={id} canManage={canManageChapter || !!(user as any)?.isSystemAdmin} canAccept={isDistrictOfficer || isSECOfficer || isCommissioner || !!(user as any)?.isSystemAdmin} canApproveWorkshops={canApproveWorkshops} currentUserEmail={user?.email || null} />
            </TabsContent>
          )}

          <TabsContent value="agc">
            <ChapterAGC chapterId={id} canManage={canManageChapter} currentUserEmail={user?.email || null} />
          </TabsContent>

          <TabsContent value="spotlight">
            <ChapterNews chapterId={id} canManage={canManageChapter} currentUserEmail={user?.email || null} />
          </TabsContent>

          {/* ANNOUNCEMENTS TAB */}
          <TabsContent value="announcements">
            <div className="flex justify-between items-center mb-6 gap-4 flex-wrap">
              <h3 className="text-xl font-bold font-display">Chapter News</h3>
              <Dialog open={isAnnouncementOpen} onOpenChange={setIsAnnouncementOpen}>
                <DialogTrigger asChild>
                  <Button><Plus className="w-4 h-4 mr-2" /> New Announcement</Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Post Announcement</DialogTitle>
                  </DialogHeader>
                  <Form {...announcementForm}>
                    <form onSubmit={announcementForm.handleSubmit(onAnnouncementSubmit)} className="space-y-4">
                      <FormField control={announcementForm.control} name="title" render={({ field }) => (
                        <FormItem>
                          <FormLabel>Title</FormLabel>
                          <FormControl>
                            <Input placeholder="Weekly Meeting Updates" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <FormField control={announcementForm.control} name="content" render={({ field }) => (
                        <FormItem>
                          <FormLabel>Content</FormLabel>
                          <FormControl>
                            <Textarea placeholder="Write your announcement here..." className="h-32" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <Button type="submit" className="w-full">Post Announcement</Button>
                    </form>
                  </Form>
                </DialogContent>
              </Dialog>
            </div>

            <div className="space-y-4">
              {isLoadingAnnouncements ? (
                 <div className="p-8 text-center">Loading announcements...</div>
              ) : announcements?.length === 0 ? (
                <div className="p-12 text-center border-2 border-dashed border-slate-200 rounded-xl">
                  <Megaphone className="w-12 h-12 mx-auto text-slate-300 mb-4" />
                  <p className="text-slate-500">No announcements yet.</p>
                </div>
              ) : (
                announcements?.map(announcement => (
                  <AnnouncementCard 
                    key={announcement.id}
                    title={announcement.title}
                    content={announcement.content}
                    createdAt={announcement.createdAt?.toString() || new Date().toISOString()}
                    chapterName={chapter.name}
                  />
                ))
              )}
            </div>
          </TabsContent>

          {/* INVOICES TAB */}
          <TabsContent value="invoices">
            <ChapterInvoices chapterId={id} salesforceId={chapter?.salesforceId || null} canManage={canManageChapter} />
          </TabsContent>

        </Tabs>

      </main>

      {/* iOS contact-import instructions. iPhone Safari only previews the first
          card of a multi-contact file, so we walk the user through saving the
          file and using "Add All N Contacts" from the Contacts share sheet. */}
      <AlertDialog open={!!contactDownload} onOpenChange={(open) => { if (!open) setContactDownload(null); }}>
        <AlertDialogContent data-testid="dialog-ios-contact-help">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Smartphone className="w-5 h-5 text-indigo-600" />
              Add {contactDownload?.count} {contactDownload?.noun} on your iPhone or iPad
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-left">
                <p>
                  iPhone's preview only shows the first contact, but the file has
                  everyone. Follow these steps to add them all:
                </p>
                <ol className="list-decimal list-inside space-y-2">
                  <li>Tap <span className="font-semibold">Download the contact file</span> below.</li>
                  <li>When the file appears, tap it (or find it in your <span className="font-semibold">Files</span> app, in Downloads).</li>
                  <li>
                    Tap the <Share className="inline w-4 h-4 mx-0.5 align-text-bottom" />
                    <span className="font-semibold"> Share</span> button, then choose <span className="font-semibold">Contacts</span>.
                  </li>
                  <li>At the top, tap <span className="font-semibold">"Add All {contactDownload?.count} Contacts."</span></li>
                </ol>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-ios-contact-cancel">Cancel</AlertDialogCancel>
            <AlertDialogAction
              data-testid="button-ios-contact-download"
              onClick={() => {
                if (contactDownload) startContactDownload(contactDownload.group);
                setContactDownload(null);
              }}
            >
              <FileDown className="w-4 h-4 mr-2" />
              Download the contact file
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
