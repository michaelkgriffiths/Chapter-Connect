import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useSearch, Link } from "wouter";
import { Sidebar } from "@/components/Sidebar";
import { useAuth } from "@/hooks/use-auth";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useAllChapters } from "@/hooks/use-chapters";
import { useOfficerPositions } from "@/hooks/use-officer-positions";
import { useDistrict } from "@/contexts/DistrictContext";
import { MessageSquare, Send, Users, Building2, Mail, Phone, CheckCircle, XCircle, Clock, AlertCircle, MapPin, ChevronDown, ChevronRight, Inbox, Eye, EyeOff, Trash2, Bell } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import type { Chapter, Officer, DistrictOfficer, Message, MessageRecipient, District, PortalMessage, PortalMessageRecipient, MessageChannel } from "@shared/schema";
import { channelFromHierarchyLevel, MESSAGE_CHANNEL_LABELS } from "@shared/schema";

type MessageWithRecipients = Message & { recipients: MessageRecipient[] };
type InboxMessage = PortalMessageRecipient & { message: PortalMessage };

interface MessagingCapabilities {
  hierarchyLevel: number;
  hierarchyName: string;
  canMessageGroups: string[];
  allowedScopes: string[];
  positionCode?: string;
}

export default function Communications() {
  const { toast } = useToast();
  const { data: chapters = [] } = useAllChapters();
  const { districts } = useDistrict();
  const searchString = useSearch();
  const { data: officerPositions = [] } = useOfficerPositions();
  
  const { user } = useAuth();
  const userAllTypes = (user as any)?.allTypes || [user?.officerType].filter(Boolean);
  const isRosterMember = userAllTypes.includes("member") && userAllTypes.length === 1;

  // Get tab from URL params - roster members default to inbox
  const urlParams = new URLSearchParams(searchString);
  const tabFromUrl = urlParams.get("tab");
  const defaultTab = isRosterMember ? "inbox" : "compose";
  const [activeTab, setActiveTab] = useState<string>(tabFromUrl || defaultTab);
  
  // Sync activeTab when URL changes
  useEffect(() => {
    const params = new URLSearchParams(searchString);
    const tab = params.get("tab");
    if (tab && tab !== activeTab) {
      setActiveTab(tab);
    } else if (!tab && activeTab !== defaultTab) {
      setActiveTab(defaultTab);
    }
  }, [searchString]);
  
  // Get messaging capabilities based on user's hierarchy
  const { data: capabilities } = useQuery<MessagingCapabilities>({
    queryKey: ["/api/messaging/capabilities"],
  });
  
  const { data: allDistrictOfficers = [] } = useQuery<DistrictOfficer[]>({
    queryKey: ["/api/district/officers"],
  });
  
  // Filter officers based on hierarchy - only show those user can message
  const getPositionHierarchy = (posCode: string): number => {
    const pos = officerPositions.find((p: { code: string }) => p.code === posCode);
    return pos?.hierarchyLevel ?? 5;
  };
  
  const userHierarchy = capabilities?.hierarchyLevel ?? 6;
  
  // Filter district officers to only those below user's hierarchy level
  const districtOfficers = allDistrictOfficers.filter(officer => {
    const officerHierarchy = getPositionHierarchy(officer.position);
    return officerHierarchy > userHierarchy;
  });
  
  // SEC officers (hierarchy level 1)
  const secOfficers = allDistrictOfficers.filter(officer => {
    const officerHierarchy = getPositionHierarchy(officer.position);
    return officerHierarchy === 1 && officerHierarchy > userHierarchy;
  });
  
  // Commissioner officers (hierarchy level 2)
  const commissionerOfficers = allDistrictOfficers.filter(officer => {
    const officerHierarchy = getPositionHierarchy(officer.position);
    return officerHierarchy === 2 && officerHierarchy > userHierarchy;
  });
  
  // District leadership (hierarchy level 3 - DGM/ADGM)
  const districtLeadership = allDistrictOfficers.filter(officer => {
    const officerHierarchy = getPositionHierarchy(officer.position);
    return officerHierarchy === 3 && officerHierarchy > userHierarchy;
  });

  const [scope, setScope] = useState<"district" | "chapter_members" | "selected" | "by_districts" | "by_chapters">("chapter_members");
  const [selectedChapterId, setSelectedChapterId] = useState<string>("");
  const [selectedDistrictIds, setSelectedDistrictIds] = useState<number[]>([]);
  const [selectedChapterIds, setSelectedChapterIds] = useState<number[]>([]);
  
  // Hierarchical selection state
  const [districtScope, setDistrictScope] = useState<"all" | "specific">("all");
  const [selectedDistrictId, setSelectedDistrictId] = useState<number | null>(null);
  const [chapterScope, setChapterScope] = useState<"all" | "specific">("all");
  
  // Officer type filter for chapter messaging
  const [officerTypeFilter, setOfficerTypeFilter] = useState<"ec_only" | "ec_and_volunteers">("ec_only");
  
  // Track the initial chapter from URL params (for expanding in Select Recipients)
  const [initialChapterId, setInitialChapterId] = useState<number | null>(null);
  
  // Get chapters for selected district
  const chaptersInSelectedDistrict = chapters.filter(c => c.districtId === selectedDistrictId);

  useEffect(() => {
    const params = new URLSearchParams(searchString);
    const scopeParam = params.get("scope");
    const chapterIdParam = params.get("chapterId");
    const districtIdParam = params.get("districtId");
    
    if (scopeParam === "chapter" && chapterIdParam) {
      // Convert old chapter scope to new by_chapters with district/chapter selection
      const chapter = chapters.find(c => c.id === Number(chapterIdParam));
      if (chapter) {
        setScope("by_chapters");
        setDistrictScope("specific");
        setSelectedDistrictId(chapter.districtId);
        setChapterScope("specific");
        setSelectedChapterIds([chapter.id]);
        setInitialChapterId(chapter.id);
      }
    } else if (districtIdParam && chapterIdParam) {
      setScope("by_chapters");
      setDistrictScope("specific");
      setSelectedDistrictId(Number(districtIdParam));
      setChapterScope("specific");
      setSelectedChapterIds([Number(chapterIdParam)]);
      setInitialChapterId(Number(chapterIdParam));
    } else if (scopeParam === "district") {
      setScope("district");
    }
  }, [searchString, chapters]);
  const [sendEmail, setSendEmail] = useState(true);
  const [sendInApp, setSendInApp] = useState(true);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [selectedOfficers, setSelectedOfficers] = useState<number[]>([]);
  const [selectedDistrictOfficers, setSelectedDistrictOfficers] = useState<number[]>([]);

  const { data: messagingStatus } = useQuery<{ email: { configured: boolean; provider: string } }>({
    queryKey: ["/api/messaging/status"],
  });

  const { data: messages = [] } = useQuery<Message[]>({
    queryKey: ["/api/messages"],
  });

  // In-app messaging (Portal Messages)
  const [selectedInboxMessage, setSelectedInboxMessage] = useState<InboxMessage | null>(null);
  const [replyContent, setReplyContent] = useState("");
  const [isReplying, setIsReplying] = useState(false);
  const [inboxChannel, setInboxChannel] = useState<"all" | MessageChannel>("all");
  
  const { data: inboxMessages = [] } = useQuery<InboxMessage[]>({
    queryKey: ["/api/portal-messages/inbox"],
  });

  // Channel = sender role tier. Fall back to deriving it for older messages.
  const channelOf = (m: InboxMessage): MessageChannel =>
    (m.message.channel as MessageChannel | null) ?? channelFromHierarchyLevel(m.message.senderHierarchyLevel);

  const channelCounts = inboxMessages.reduce(
    (acc, m) => {
      const ch = channelOf(m);
      acc[ch] = (acc[ch] || 0) + 1;
      if (!m.isRead) acc[`${ch}Unread` as const] = (acc[`${ch}Unread` as const] || 0) + 1;
      return acc;
    },
    {} as Record<string, number>,
  );

  const filteredInboxMessages =
    inboxChannel === "all" ? inboxMessages : inboxMessages.filter((m) => channelOf(m) === inboxChannel);

  const CHANNEL_BADGE: Record<MessageChannel, string> = {
    fraternity: "bg-purple-100 text-purple-700 border-purple-200",
    district: "bg-blue-100 text-blue-700 border-blue-200",
    chapter: "bg-emerald-100 text-emerald-700 border-emerald-200",
  };
  
  const { data: unreadCount = { count: 0 } } = useQuery<{ count: number }>({
    queryKey: ["/api/portal-messages/unread-count"],
  });
  
  const markAsReadMutation = useMutation({
    mutationFn: async (id: number) => {
      await apiRequest("POST", `/api/portal-messages/${id}/read`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/portal-messages/inbox"] });
      queryClient.invalidateQueries({ queryKey: ["/api/portal-messages/unread-count"] });
    },
  });
  
  const markAllReadMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("POST", "/api/portal-messages/mark-all-read");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/portal-messages/inbox"] });
      queryClient.invalidateQueries({ queryKey: ["/api/portal-messages/unread-count"] });
      toast({
        title: "Success",
        description: "All messages marked as read",
      });
    },
  });

  const replyMutation = useMutation({
    mutationFn: async ({ messageId, content }: { messageId: number; content: string }) => {
      await apiRequest("POST", `/api/portal-messages/${messageId}/reply`, { content });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/portal-messages/inbox"] });
      queryClient.invalidateQueries({ queryKey: ["/api/portal-messages/unread-count"] });
      setReplyContent("");
      setIsReplying(false);
      toast({ title: "Reply Sent", description: "Your reply has been sent successfully." });
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error.message || "Failed to send reply", variant: "destructive" });
    },
  });

  // Fetch officers for recipient preview based on selected chapters/districts
  const previewChapterIds = scope === "by_chapters" && chapterScope === "specific" 
    ? selectedChapterIds 
    : scope === "by_districts" && districtScope === "specific" && selectedDistrictId && chapterScope === "all"
      ? chaptersInSelectedDistrict.map(c => c.id)
      : scope === "by_districts" && districtScope === "all"
        ? chapters.map(c => c.id)
        : [];

  const { data: previewOfficers = [] } = useQuery<Officer[]>({
    queryKey: ["/api/officers/by-chapters", previewChapterIds, officerTypeFilter],
    queryFn: async () => {
      if (previewChapterIds.length === 0) return [];
      const params = new URLSearchParams();
      previewChapterIds.forEach(id => params.append("chapterIds", String(id)));
      params.append("memberTypes", officerTypeFilter === "ec_only" ? "ec" : "ec,volunteers");
      const res = await fetch(`/api/officers/by-chapters?${params.toString()}`, { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
    enabled: (scope === "by_chapters" || scope === "by_districts") && previewChapterIds.length > 0,
  });

  const sendMessageMutation = useMutation({
    mutationFn: async (data: {
      subject?: string;
      body: string;
      channel: "email" | "both" | "none";
      sendInApp?: boolean;
      scope: "district" | "chapter" | "chapter_members" | "selected" | "by_districts" | "by_chapters";
      chapterId?: number;
      districtIds?: number[];
      chapterIds?: number[];
      memberTypes?: string[];
      recipientIds?: { officers?: number[]; districtOfficers?: number[] };
    }) => {
      const response = await apiRequest("POST", "/api/messages/send", data);
      return response.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/messages"] });
      queryClient.invalidateQueries({ queryKey: ["/api/portal-messages/inbox"] });
      queryClient.invalidateQueries({ queryKey: ["/api/portal-messages/unread-count"] });
      const { result, inAppSent } = data;
      const parts: string[] = [];
      if (result && result.sent > 0) {
        parts.push(`${result.sent} external message(s) sent`);
      }
      if (result && result.failed > 0) {
        parts.push(`${result.failed} failed`);
      }
      if (inAppSent) {
        parts.push("In-App notifications delivered");
      }
      if (parts.length > 0) {
        toast({
          title: "Messages Sent",
          description: parts.join(". ") + ".",
        });
      } else {
        toast({
          title: "Send Failed",
          description: "No messages were sent.",
          variant: "destructive",
        });
      }
      setBody("");
      setSubject("");
      setSelectedOfficers([]);
      setSelectedDistrictOfficers([]);
    },
    onError: (error: Error) => {
      toast({
        title: "Error",
        description: error.message || "Failed to send messages",
        variant: "destructive",
      });
    },
  });

  const handleSend = () => {
    if (!body.trim()) {
      toast({ title: "Error", description: "Message body is required", variant: "destructive" });
      return;
    }

    if (!sendEmail && !sendInApp) {
      toast({ title: "Error", description: "Please select at least one delivery method", variant: "destructive" });
      return;
    }

    if (sendEmail && !subject.trim()) {
      toast({ title: "Error", description: "Subject is required for email", variant: "destructive" });
      return;
    }

    const channel: "email" | "none" = sendEmail ? "email" : "none";

    const data: Parameters<typeof sendMessageMutation.mutate>[0] = {
      body: body.trim(),
      channel,
      sendInApp,
      scope,
    };

    if (subject.trim()) {
      data.subject = subject.trim();
    }

    if (scope === "chapter_members" && selectedChapterId) {
      data.chapterId = Number(selectedChapterId);
    }

    if (scope === "selected") {
      data.recipientIds = {
        officers: selectedOfficers.length > 0 ? selectedOfficers : undefined,
        districtOfficers: selectedDistrictOfficers.length > 0 ? selectedDistrictOfficers : undefined,
      };

      if (!selectedOfficers.length && !selectedDistrictOfficers.length) {
        toast({ title: "Error", description: "Please select at least one recipient", variant: "destructive" });
        return;
      }
    }

    if (scope === "by_districts") {
      if (districtScope === "all") {
        // All districts
        data.districtIds = districts.map(d => d.id);
        // Add officer type filter
        data.memberTypes = officerTypeFilter === "ec_only" ? ["ec"] : ["ec", "volunteers"];
      } else if (selectedDistrictId) {
        // Specific district
        if (chapterScope === "all") {
          // All chapters in this district
          data.districtIds = [selectedDistrictId];
          // Add officer type filter
          data.memberTypes = officerTypeFilter === "ec_only" ? ["ec"] : ["ec", "volunteers"];
        } else {
          // Specific chapters
          if (selectedChapterIds.length === 0) {
            toast({ title: "Error", description: "Please select at least one chapter", variant: "destructive" });
            return;
          }
          data.scope = "by_chapters";
          data.chapterIds = selectedChapterIds;
          // Add officer type filter
          data.memberTypes = officerTypeFilter === "ec_only" ? ["ec"] : ["ec", "volunteers"];
        }
      } else {
        toast({ title: "Error", description: "Please select a district", variant: "destructive" });
        return;
      }
    }

    if (scope === "by_chapters") {
      if (!selectedDistrictId) {
        toast({ title: "Error", description: "Please select a district", variant: "destructive" });
        return;
      }
      if (chapterScope === "all") {
        // All chapters in this district
        data.districtIds = [selectedDistrictId];
        data.scope = "by_districts";
      } else {
        if (selectedChapterIds.length === 0) {
          toast({ title: "Error", description: "Please select at least one chapter", variant: "destructive" });
          return;
        }
        data.chapterIds = selectedChapterIds;
      }
      // Add officer type filter
      data.memberTypes = officerTypeFilter === "ec_only" ? ["ec"] : ["ec", "volunteers"];
    }

    sendMessageMutation.mutate(data);
  };

  const getRecipientCount = (): string => {
    if (scope === "district") {
      return String(districtOfficers.length);
    } else if (scope === "chapter_members") {
      return selectedChapterId ? "all roster" : "select chapter";
    } else if (scope === "by_districts" || scope === "by_chapters") {
      if (districtScope === "all") {
        return `${districts.length} district(s)`;
      } else if (selectedDistrictId) {
        const districtName = districts.find(d => d.id === selectedDistrictId)?.name || "";
        if (chapterScope === "all") {
          return `${districtName} (${chaptersInSelectedDistrict.length} chapters)`;
        } else {
          return `${selectedChapterIds.length} chapter(s)`;
        }
      }
      return "select district";
    } else {
      return String(selectedOfficers.length + selectedDistrictOfficers.length);
    }
  };

  const toggleDistrictSelection = (districtId: number) => {
    setSelectedDistrictIds(prev =>
      prev.includes(districtId) ? prev.filter(id => id !== districtId) : [...prev, districtId]
    );
  };

  const toggleChapterSelection = (chapterId: number) => {
    setSelectedChapterIds(prev =>
      prev.includes(chapterId) ? prev.filter(id => id !== chapterId) : [...prev, chapterId]
    );
  };

  const toggleOfficer = (id: number) => {
    setSelectedOfficers(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const toggleDistrictOfficer = (id: number) => {
    setSelectedDistrictOfficers(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case "sent":
        return <CheckCircle className="w-4 h-4 text-green-500" />;
      case "failed":
        return <XCircle className="w-4 h-4 text-red-500" />;
      case "pending":
      case "sending":
        return <Clock className="w-4 h-4 text-amber-500" />;
      default:
        return <AlertCircle className="w-4 h-4 text-slate-400" />;
    }
  };

  return (
    <div className="flex min-h-screen bg-slate-50/50">
      <Sidebar />
      
      <main className="flex-1 md:ml-64 p-4 md:p-8 space-y-8">
        <div className="flex items-center gap-3 mb-8">
          <div className="bg-indigo-100 p-3 rounded-xl">
            <MessageSquare className="w-6 h-6 text-indigo-600" />
          </div>
          <div>
            <h1 className="text-3xl font-display font-bold text-slate-900">Communications</h1>
            <p className="text-slate-500">Send messages to chapter and district officers</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 mb-6">
          <Badge variant={messagingStatus?.email.configured ? "default" : "secondary"} className="flex items-center gap-1">
            <Mail className="w-3 h-3" />
            Email: {messagingStatus?.email.configured ? "Configured" : "Not Configured"}
          </Badge>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
          <TabsList className="bg-white border border-slate-200 p-1 rounded-xl shadow-sm">
            {!isRosterMember && (
              <TabsTrigger value="compose" className="data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-600 rounded-lg" data-testid="tab-compose">
                <Send className="w-4 h-4 mr-2" /> Compose
              </TabsTrigger>
            )}
            <TabsTrigger value="inbox" className="data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-600 rounded-lg relative" data-testid="tab-inbox">
              <Inbox className="w-4 h-4 mr-2" /> Inbox
              {unreadCount.count > 0 && (
                <Badge variant="destructive" className="absolute -top-1 -right-1 h-5 w-5 p-0 flex items-center justify-center text-xs">
                  {unreadCount.count}
                </Badge>
              )}
            </TabsTrigger>
            {!isRosterMember && (
              <TabsTrigger value="history" className="data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-600 rounded-lg" data-testid="tab-history">
                <Clock className="w-4 h-4 mr-2" /> History
              </TabsTrigger>
            )}
          </TabsList>

          <TabsContent value="compose">
            <div className="grid gap-6 lg:grid-cols-3">
              <div className="lg:col-span-2 space-y-6">
                <Card>
                  <CardHeader>
                    <CardTitle>Compose Message</CardTitle>
                    <CardDescription>Create and send a message to officers</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    {/* Show hierarchy info */}
                    {capabilities && (
                      <div className="flex items-center gap-2 mb-4 p-3 bg-indigo-50 rounded-lg border border-indigo-100">
                        <Badge variant="outline" className="bg-white">
                          {capabilities.hierarchyName} Level
                        </Badge>
                        <span className="text-sm text-slate-600">
                          You can message: {capabilities.canMessageGroups.filter(g => g !== 'members').map(g => {
                            const labels: Record<string, string> = {
                              commissioner: "Commissioners",
                              district: "District Leadership",
                              ec: "EC Officers",
                              chapter: "Chapter Officers"
                            };
                            return labels[g] || g;
                          }).join(", ") || "Roster Members only"}
                        </span>
                      </div>
                    )}
                    
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-2">
                        <Label>Send To</Label>
                        <Select value={scope} onValueChange={(v) => {
                          setScope(v as typeof scope);
                          // Reset hierarchical selections when scope changes
                          setDistrictScope("all");
                          setSelectedDistrictId(null);
                          setChapterScope("all");
                          setSelectedChapterIds([]);
                        }}>
                          <SelectTrigger data-testid="select-scope">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {/* By Districts - hierarchical selection */}
                            {capabilities?.allowedScopes?.includes("by_districts") && districts.length > 0 && (
                              <SelectItem value="by_districts">Districts / Chapters</SelectItem>
                            )}
                            {/* By Chapters - for district officers who can't message by districts */}
                            {capabilities?.allowedScopes?.includes("by_chapters") && !capabilities?.allowedScopes?.includes("by_districts") && chapters.length > 0 && (
                              <SelectItem value="by_chapters">Districts / Chapters</SelectItem>
                            )}
                            {/* District scope - only if user can message district officers */}
                            {capabilities?.allowedScopes?.includes("district") && districtOfficers.length > 0 && (
                              <SelectItem value="district">All Messageable Officers</SelectItem>
                            )}
                            {/* Chapter members - everyone can message */}
                            {capabilities?.allowedScopes?.includes("chapter_members") && (
                              <SelectItem value="chapter_members">Chapter Roster Members</SelectItem>
                            )}
                            {/* Selected recipients */}
                            {capabilities?.allowedScopes?.includes("selected") && (
                              <SelectItem value="selected">Select Recipients</SelectItem>
                            )}
                          </SelectContent>
                        </Select>
                      </div>

                      {/* Hierarchical District/Chapter Selection for by_districts or by_chapters */}
                      {(scope === "by_districts" || scope === "by_chapters") && (
                        <div className="space-y-2">
                          <Label>District</Label>
                          <Select 
                            value={districtScope === "all" ? "all" : (selectedDistrictId?.toString() || "")} 
                            onValueChange={(v) => {
                              if (v === "all") {
                                setDistrictScope("all");
                                setSelectedDistrictId(null);
                                setChapterScope("all");
                                setSelectedChapterIds([]);
                              } else {
                                setDistrictScope("specific");
                                setSelectedDistrictId(Number(v));
                                setChapterScope("all");
                                setSelectedChapterIds([]);
                              }
                            }}
                          >
                            <SelectTrigger data-testid="select-district">
                              <SelectValue placeholder="Choose a district" />
                            </SelectTrigger>
                            <SelectContent>
                              {capabilities?.allowedScopes?.includes("by_districts") && (
                                <SelectItem value="all">All Districts</SelectItem>
                              )}
                              {districts.map((district) => (
                                <SelectItem key={district.id} value={String(district.id)}>
                                  {district.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      )}

                      {(scope === "by_districts" || scope === "by_chapters") && (districtScope === "specific" || !capabilities?.allowedScopes?.includes("by_districts")) && selectedDistrictId && (
                        <div className="space-y-2">
                          <Label>District / Chapter</Label>
                          <Select 
                            value={chapterScope === "all" ? "all" : (selectedChapterIds.length === 1 ? String(selectedChapterIds[0]) : "multiple")} 
                            onValueChange={(v) => {
                              if (v === "all") {
                                setChapterScope("all");
                                setSelectedChapterIds([]);
                              } else if (v !== "multiple") {
                                setChapterScope("specific");
                                setSelectedChapterIds([Number(v)]);
                              }
                            }}
                          >
                            <SelectTrigger data-testid="select-chapter">
                              <SelectValue placeholder="Choose a chapter" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="all">All Chapters</SelectItem>
                              {chaptersInSelectedDistrict.map((chapter: Chapter) => (
                                <SelectItem key={chapter.id} value={String(chapter.id)}>
                                  {chapter.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      )}

                      {/* Officer type filter for chapter messaging */}
                      {(scope === "by_districts" || scope === "by_chapters") && (districtScope === "all" || selectedDistrictId) && (
                        <div className="space-y-2">
                          <Label>Recipients</Label>
                          <Select value={officerTypeFilter} onValueChange={(v) => setOfficerTypeFilter(v as typeof officerTypeFilter)}>
                            <SelectTrigger data-testid="select-officer-type">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="ec_only">EC Officers</SelectItem>
                              <SelectItem value="ec_and_volunteers">Volunteers / EC Officers</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      )}

                      {/* Chapter Roster Members - uses District → Chapter hierarchy */}
                      {scope === "chapter_members" && (
                        <>
                          <div className="space-y-2">
                            <Label>District</Label>
                            <Select 
                              value={selectedDistrictId?.toString() || ""} 
                              onValueChange={(v) => {
                                setSelectedDistrictId(Number(v));
                                setSelectedChapterId("");
                              }}
                            >
                              <SelectTrigger data-testid="select-district-members">
                                <SelectValue placeholder="Choose a district" />
                              </SelectTrigger>
                              <SelectContent>
                                {districts.map((district) => (
                                  <SelectItem key={district.id} value={String(district.id)}>
                                    {district.name}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          {selectedDistrictId && (
                            <div className="space-y-2">
                              <Label>District / Chapter</Label>
                              <Select value={selectedChapterId} onValueChange={setSelectedChapterId}>
                                <SelectTrigger data-testid="select-chapter-members">
                                  <SelectValue placeholder="Choose a chapter" />
                                </SelectTrigger>
                                <SelectContent>
                                  {chaptersInSelectedDistrict.map((chapter: Chapter) => (
                                    <SelectItem key={chapter.id} value={String(chapter.id)}>
                                      {chapter.name}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                          )}
                        </>
                      )}

                      <div className="space-y-2">
                        <Label>Delivery Method</Label>
                        <div className="flex items-center gap-4 flex-wrap">
                          <div className="flex items-center gap-2">
                            <Checkbox
                              id="send-email-comm"
                              checked={sendEmail}
                              onCheckedChange={(checked) => setSendEmail(checked as boolean)}
                              data-testid="checkbox-send-email"
                            />
                            <Label htmlFor="send-email-comm" className="flex items-center gap-1 cursor-pointer">
                              <Mail className="w-4 h-4" />
                              Email
                            </Label>
                          </div>
                          <div className="flex items-center gap-2">
                            <Checkbox
                              id="send-inapp-comm"
                              checked={sendInApp}
                              onCheckedChange={(checked) => setSendInApp(checked as boolean)}
                              data-testid="checkbox-send-inapp"
                            />
                            <Label htmlFor="send-inapp-comm" className="flex items-center gap-1 cursor-pointer">
                              <Bell className="w-4 h-4" />
                              In-App
                            </Label>
                          </div>
                        </div>
                      </div>
                    </div>

                    {sendEmail && (
                      <div className="space-y-2">
                        <Label>Subject</Label>
                        <Input
                          value={subject}
                          onChange={(e) => setSubject(e.target.value)}
                          placeholder="Email subject line"
                          data-testid="input-subject"
                        />
                      </div>
                    )}

                    <div className="space-y-2">
                      <Label>Message</Label>
                      <Textarea
                        value={body}
                        onChange={(e) => setBody(e.target.value)}
                        placeholder="Type your message here..."
                        rows={6}
                        data-testid="input-body"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t">
                      <div className="flex items-center gap-2 text-sm text-slate-600">
                        <Users className="w-4 h-4" />
                        {getRecipientCount()} recipient(s)
                      </div>
                      <Button
                        onClick={handleSend}
                        disabled={sendMessageMutation.isPending}
                        data-testid="button-send"
                      >
                        <Send className="w-4 h-4 mr-2" />
                        {sendMessageMutation.isPending ? "Sending..." : "Send Message"}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </div>

              <div className="space-y-6">
                {/* Hierarchical Selection Summary */}
                {scope === "by_districts" && (
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base flex items-center gap-2">
                        <MapPin className="w-4 h-4" />
                        Recipients Summary
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="space-y-3">
                        {districtScope === "all" ? (
                          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg">
                            <p className="text-sm font-medium text-emerald-800">All Districts</p>
                            <p className="text-xs text-emerald-600 mt-1">
                              Will message all officers in {districts.length} district(s) and their chapters
                            </p>
                          </div>
                        ) : selectedDistrictId ? (
                          <>
                            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg">
                              <p className="text-sm font-medium text-emerald-800">
                                {districts.find(d => d.id === selectedDistrictId)?.name}
                              </p>
                            </div>
                            {chapterScope === "all" ? (
                              <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg">
                                <p className="text-sm font-medium text-blue-800">All Chapters</p>
                                <p className="text-xs text-blue-600 mt-1">
                                  Will message all officers in {chaptersInSelectedDistrict.length} chapter(s)
                                </p>
                              </div>
                            ) : (
                              <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg">
                                <p className="text-sm font-medium text-blue-800">
                                  {selectedChapterIds.length} Chapter(s) Selected
                                </p>
                                {selectedChapterIds.length > 0 && (
                                  <div className="mt-2 flex flex-wrap gap-1">
                                    {selectedChapterIds.map(id => {
                                      const chapter = chapters.find(c => c.id === id);
                                      return chapter ? (
                                        <Badge key={id} variant="secondary" className="text-xs">
                                          {chapter.name}
                                        </Badge>
                                      ) : null;
                                    })}
                                  </div>
                                )}
                              </div>
                            )}
                          </>
                        ) : (
                          <p className="text-sm text-slate-500">Select a district to continue</p>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                )}

                {/* Chapter Selection Summary for by_chapters scope */}
                {scope === "by_chapters" && (
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base flex items-center gap-2">
                        <Building2 className="w-4 h-4" />
                        Recipients Summary
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      {selectedChapterIds.length > 0 ? (
                        <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg">
                          <p className="text-sm font-medium text-blue-800">
                            {selectedChapterIds.length} Chapter(s) Selected
                          </p>
                          <div className="mt-2 flex flex-wrap gap-1">
                            {selectedChapterIds.map(id => {
                              const chapter = chapters.find(c => c.id === id);
                              return chapter ? (
                                <Badge key={id} variant="secondary" className="text-xs">
                                  {chapter.name}
                                </Badge>
                              ) : null;
                            })}
                          </div>
                        </div>
                      ) : (
                        <p className="text-sm text-slate-500">Select chapters to message</p>
                      )}
                    </CardContent>
                  </Card>
                )}

                {scope === "selected" && (
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base">Select Recipients</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <ScrollArea className="h-80">
                        <div className="space-y-4">
                          {/* District Officers section */}
                          {districtOfficers.length > 0 && (
                            <Collapsible defaultOpen>
                              <CollapsibleTrigger className="flex items-center gap-2 w-full text-left p-2 hover:bg-slate-50 rounded-lg">
                                <ChevronDown className="w-4 h-4 transition-transform [&[data-state=closed]>svg]:rotate-[-90deg]" />
                                <Building2 className="w-4 h-4" />
                                <span className="text-sm font-medium">District Officers</span>
                                <Badge variant="secondary" className="ml-auto text-xs">{districtOfficers.length}</Badge>
                              </CollapsibleTrigger>
                              <CollapsibleContent className="pl-6 pt-2">
                                <div className="space-y-2">
                                  {districtOfficers.map((officer: DistrictOfficer) => (
                                    <label key={officer.id} className="flex items-center gap-2 cursor-pointer">
                                      <Checkbox
                                        checked={selectedDistrictOfficers.includes(officer.id)}
                                        onCheckedChange={() => toggleDistrictOfficer(officer.id)}
                                        data-testid={`checkbox-district-officer-${officer.id}`}
                                      />
                                      <span className="text-sm">{officer.name}</span>
                                      <Badge variant="outline" className="text-xs">{officer.position}</Badge>
                                    </label>
                                  ))}
                                </div>
                              </CollapsibleContent>
                            </Collapsible>
                          )}

                          {/* Group chapters by district */}
                          {districts.map((district) => {
                            const districtChapters = chapters.filter((c: Chapter) => c.districtId === district.id);
                            if (districtChapters.length === 0) return null;
                            
                            // Only expand district if it contains the initial chapter from URL
                            const hasInitialChapter = initialChapterId 
                              ? districtChapters.some(c => c.id === initialChapterId)
                              : false;
                            const shouldExpand = initialChapterId ? hasInitialChapter : true;
                            
                            return (
                              <Collapsible key={district.id} defaultOpen={shouldExpand}>
                                <CollapsibleTrigger className="flex items-center gap-2 w-full text-left p-2 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg group">
                                  <ChevronDown className="w-4 h-4 transition-transform group-data-[state=closed]:-rotate-90" />
                                  <MapPin className="w-4 h-4 text-emerald-600" />
                                  <span className="text-sm font-medium">{district.name}</span>
                                  <Badge variant="secondary" className="ml-auto text-xs">{districtChapters.length} chapters</Badge>
                                </CollapsibleTrigger>
                                <CollapsibleContent className="pl-6 pt-2 space-y-3">
                                  {districtChapters.map((chapter: Chapter) => (
                                    <ChapterOfficerSelector
                                      key={chapter.id}
                                      chapter={chapter}
                                      selectedOfficers={selectedOfficers}
                                      onToggle={toggleOfficer}
                                      defaultExpanded={chapter.id === initialChapterId}
                                    />
                                  ))}
                                </CollapsibleContent>
                              </Collapsible>
                            );
                          })}
                        </div>
                      </ScrollArea>
                    </CardContent>
                  </Card>
                )}

                {scope === "district" && districtOfficers.length > 0 && (
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base">Recipients</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="space-y-2">
                        {districtOfficers.map((officer: DistrictOfficer) => (
                          <div key={officer.id} className="flex items-center gap-2 text-sm">
                            <span>{officer.name}</span>
                            <Badge variant="outline" className="text-xs">{officer.position}</Badge>
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                )}

                {/* Recipients Preview - Always show at bottom */}
                {(scope === "by_districts" || scope === "by_chapters") && previewOfficers.length > 0 && (
                  <Card className="border-emerald-200 dark:border-emerald-800">
                    <CardHeader className="pb-2">
                      <CardTitle className="text-base flex items-center gap-2">
                        <Users className="w-4 h-4 text-emerald-600" />
                        Message Recipients ({previewOfficers.length})
                      </CardTitle>
                      <CardDescription>
                        {officerTypeFilter === "ec_only" ? "EC Officers" : "Volunteers / EC Officers"} who will receive this message
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      <ScrollArea className="h-64">
                        <div className="space-y-3">
                          {/* Group officers by chapter */}
                          {(() => {
                            const groupedByChapter = previewOfficers.reduce((acc: Record<number, typeof previewOfficers>, officer) => {
                              const chapterId = officer.chapterId;
                              if (!acc[chapterId]) acc[chapterId] = [];
                              acc[chapterId].push(officer);
                              return acc;
                            }, {});
                            
                            return Object.entries(groupedByChapter).map(([chapterId, officers]) => {
                              const chapter = chapters.find(c => c.id === Number(chapterId));
                              return (
                                <div key={chapterId} className="border-l-2 border-emerald-200 pl-3">
                                  <div className="font-medium text-sm text-emerald-700 dark:text-emerald-400 mb-1">
                                    {chapter?.name || `Chapter ${chapterId}`}
                                  </div>
                                  <div className="space-y-1">
                                    {officers.map((officer: Officer) => (
                                      <div key={officer.id} className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
                                        <span>{officer.name}</span>
                                        <Badge variant="outline" className="text-xs">{officer.position}</Badge>
                                        {officer.email && (
                                          <span className="text-xs text-slate-400">
                                            <Mail className="w-3 h-3 inline mr-1" />
                                            {officer.email}
                                          </span>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              );
                            });
                          })()}
                        </div>
                      </ScrollArea>
                    </CardContent>
                  </Card>
                )}

              </div>
            </div>
          </TabsContent>

          <TabsContent value="inbox">
            <div className="grid gap-6 lg:grid-cols-3">
              <div className="lg:col-span-1">
                <Card>
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-lg">Messages</CardTitle>
                      {unreadCount.count > 0 && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => markAllReadMutation.mutate()}
                          disabled={markAllReadMutation.isPending}
                          data-testid="button-mark-all-read"
                        >
                          <Eye className="w-4 h-4 mr-1" />
                          Mark All Read
                        </Button>
                      )}
                    </div>
                  </CardHeader>
                  <div className="px-4 pb-3 flex flex-wrap gap-1.5">
                    {([
                      { key: "all" as const, label: "All", count: inboxMessages.length },
                      { key: "fraternity" as const, label: "Fraternity", count: channelCounts.fraternity || 0 },
                      { key: "district" as const, label: "District", count: channelCounts.district || 0 },
                      { key: "chapter" as const, label: "Chapter", count: channelCounts.chapter || 0 },
                    ]).map((t) => {
                      const unread = t.key === "all"
                        ? inboxMessages.filter((m) => !m.isRead).length
                        : (channelCounts[`${t.key}Unread`] || 0);
                      return (
                        <button
                          key={t.key}
                          onClick={() => setInboxChannel(t.key)}
                          className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
                            inboxChannel === t.key
                              ? "bg-indigo-600 text-white border-indigo-600"
                              : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                          }`}
                          data-testid={`filter-channel-${t.key}`}
                        >
                          {t.label}
                          <span className="ml-1 opacity-70">{t.count}</span>
                          {unread > 0 && inboxChannel !== t.key && (
                            <span className="ml-1 inline-block w-1.5 h-1.5 rounded-full bg-indigo-500 align-middle" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                  <CardContent className="p-0">
                    <ScrollArea className="h-[500px]">
                      {filteredInboxMessages.length === 0 ? (
                        <div className="text-center py-12 text-slate-500">
                          <Inbox className="w-12 h-12 mx-auto mb-4 opacity-50" />
                          <p>No messages in your inbox</p>
                        </div>
                      ) : (
                        <div className="divide-y">
                          {filteredInboxMessages.map((msg) => (
                            <button
                              key={msg.id}
                              className={`w-full text-left p-4 hover:bg-slate-50 transition-colors ${
                                !msg.isRead ? "bg-indigo-50/50" : ""
                              } ${selectedInboxMessage?.id === msg.id ? "bg-indigo-100" : ""}`}
                              onClick={() => {
                                setSelectedInboxMessage(msg);
                                setIsReplying(false);
                                setReplyContent("");
                                if (!msg.isRead) {
                                  markAsReadMutation.mutate(msg.id);
                                }
                              }}
                              data-testid={`inbox-message-${msg.id}`}
                            >
                              <div className="flex items-start gap-3">
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2 mb-1">
                                    {!msg.isRead && (
                                      <span className="w-2 h-2 rounded-full bg-indigo-500 flex-shrink-0" />
                                    )}
                                    <span className="font-medium text-sm truncate">
                                      {msg.message.senderName}
                                    </span>
                                    {msg.message.senderPosition && (
                                      <Badge variant="outline" className="text-xs flex-shrink-0">
                                        {msg.message.senderPosition}
                                      </Badge>
                                    )}
                                    <Badge variant="outline" className={`text-xs flex-shrink-0 ${CHANNEL_BADGE[channelOf(msg)]}`}>
                                      {MESSAGE_CHANNEL_LABELS[channelOf(msg)]}
                                    </Badge>
                                  </div>
                                  <p className="font-medium text-sm text-slate-900 truncate">
                                    {msg.message.subject}
                                  </p>
                                  <p className="text-xs text-slate-500 truncate mt-0.5">
                                    {msg.message.content.substring(0, 60)}...
                                  </p>
                                  <p className="text-xs text-slate-400 mt-1">
                                    {msg.message.createdAt
                                      ? new Date(msg.message.createdAt).toLocaleString()
                                      : ""}
                                  </p>
                                </div>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </ScrollArea>
                  </CardContent>
                </Card>
              </div>

              <div className="lg:col-span-2">
                <Card className="h-full">
                  {selectedInboxMessage ? (
                    <>
                      <CardHeader className="border-b">
                        <div className="flex items-start justify-between">
                          <div>
                            <CardTitle className="text-lg">{selectedInboxMessage.message.subject}</CardTitle>
                            <CardDescription className="mt-1">
                              From: {selectedInboxMessage.message.senderName}
                              {selectedInboxMessage.message.senderPosition && (
                                <Badge variant="outline" className="ml-2 text-xs">
                                  {selectedInboxMessage.message.senderPosition}
                                </Badge>
                              )}
                              <Badge variant="outline" className={`ml-2 text-xs ${CHANNEL_BADGE[channelOf(selectedInboxMessage)]}`}>
                                {MESSAGE_CHANNEL_LABELS[channelOf(selectedInboxMessage)]}
                              </Badge>
                            </CardDescription>
                            <p className="text-xs text-slate-400 mt-1">
                              {selectedInboxMessage.message.createdAt
                                ? new Date(selectedInboxMessage.message.createdAt).toLocaleString()
                                : ""}
                            </p>
                          </div>
                        </div>
                      </CardHeader>
                      <CardContent className="pt-6 space-y-6">
                        <div className="prose prose-sm max-w-none">
                          <p className="whitespace-pre-wrap">{selectedInboxMessage.message.content}</p>
                        </div>
                        <div className="border-t pt-4">
                          {isReplying ? (
                            <div className="space-y-3">
                              <Label className="text-sm font-medium">
                                Reply to {selectedInboxMessage.message.senderName}
                              </Label>
                              <Textarea
                                value={replyContent}
                                onChange={(e) => setReplyContent(e.target.value)}
                                placeholder="Write your reply..."
                                rows={4}
                                data-testid="input-reply-content"
                              />
                              <div className="flex gap-2">
                                <Button
                                  onClick={() => replyMutation.mutate({ messageId: selectedInboxMessage.messageId, content: replyContent })}
                                  disabled={!replyContent.trim() || replyMutation.isPending}
                                  data-testid="button-send-reply"
                                >
                                  <Send className="w-4 h-4 mr-2" />
                                  {replyMutation.isPending ? "Sending..." : "Send Reply"}
                                </Button>
                                <Button
                                  variant="ghost"
                                  onClick={() => { setIsReplying(false); setReplyContent(""); }}
                                  data-testid="button-cancel-reply"
                                >
                                  Cancel
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <Button
                              variant="outline"
                              onClick={() => setIsReplying(true)}
                              data-testid="button-reply"
                            >
                              <Send className="w-4 h-4 mr-2" />
                              Reply
                            </Button>
                          )}
                        </div>
                      </CardContent>
                    </>
                  ) : (
                    <div className="flex flex-col items-center justify-center h-full py-16 text-slate-500">
                      <MessageSquare className="w-12 h-12 mb-4 opacity-50" />
                      <p>Select a message to read</p>
                    </div>
                  )}
                </Card>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="history">
            <Card>
              <CardHeader>
                <CardTitle>Message History</CardTitle>
                <CardDescription>View previously sent messages</CardDescription>
              </CardHeader>
              <CardContent>
                {messages.length === 0 ? (
                  <div className="text-center py-8 text-slate-500">
                    <MessageSquare className="w-12 h-12 mx-auto mb-4 opacity-50" />
                    <p>No messages sent yet</p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {messages.map((message: Message) => (
                      <div key={message.id} className="p-4 bg-slate-50 rounded-xl border">
                        <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
                          <div className="flex items-center gap-2">
                            {getStatusIcon(message.status)}
                            <Badge variant="outline">{message.channel.toUpperCase()}</Badge>
                            <Badge variant="secondary">{message.scope}</Badge>
                          </div>
                          <span className="text-xs text-slate-500">
                            {message.createdAt ? new Date(message.createdAt).toLocaleString() : ""}
                          </span>
                        </div>
                        {message.subject && (
                          <p className="font-medium text-sm mb-1">{message.subject}</p>
                        )}
                        <p className="text-sm text-slate-600 line-clamp-2">{message.body}</p>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}

function ChapterOfficerSelector({
  chapter,
  selectedOfficers,
  onToggle,
  defaultExpanded = false,
}: {
  chapter: Chapter;
  selectedOfficers: number[];
  onToggle: (id: number) => void;
  defaultExpanded?: boolean;
}) {
  const { data: officers = [] } = useQuery<Officer[]>({
    queryKey: ["/api/chapters", String(chapter.id), "officers"],
  });

  if (officers.length === 0) return null;

  return (
    <Collapsible defaultOpen={defaultExpanded}>
      <CollapsibleTrigger className="flex items-center gap-2 w-full text-left p-1 hover:bg-slate-50 dark:hover:bg-slate-800 rounded group">
        <ChevronDown className="w-3 h-3 transition-transform group-data-[state=closed]:-rotate-90" />
        <Users className="w-4 h-4" />
        <span className="text-sm font-medium">{chapter.name}</span>
        <Badge variant="secondary" className="ml-auto text-xs">{officers.length}</Badge>
      </CollapsibleTrigger>
      <CollapsibleContent className="pl-6 pt-1 space-y-1">
        {officers.map((officer: Officer) => (
          <label key={officer.id} className="flex items-center gap-2 cursor-pointer">
            <Checkbox
              checked={selectedOfficers.includes(officer.id)}
              onCheckedChange={() => onToggle(officer.id)}
              data-testid={`checkbox-officer-${officer.id}`}
            />
            <span className="text-sm">{officer.name}</span>
            <Badge variant="outline" className="text-xs">{officer.position}</Badge>
          </label>
        ))}
      </CollapsibleContent>
    </Collapsible>
  );
}
