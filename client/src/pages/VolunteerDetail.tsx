import { useState } from "react";
import { Sidebar } from "@/components/Sidebar";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogDescription, DialogClose } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Link, useParams } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { 
  ArrowLeft, Users, Crown, Shield, Mail, Phone, User, Calendar, CalendarPlus,
  Megaphone, MessageSquare, Plus, Trash2, MapPin, Send, LogIn, LogOut, ChevronDown, ChevronUp, X, Video, Loader2, Pencil
} from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useDistrict } from "@/hooks/use-district";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { format, formatDistanceToNow } from "date-fns";
import { apiRequest } from "@/lib/queryClient";
import { useEphemeralChat } from "@/hooks/use-ephemeral-chat";
import { MessagingPanel, type Recipient } from "@/components/MessagingPanel";
import { LocationMap } from "@/components/LocationMap";
import { LocationSharing } from "@/components/LocationSharing";
import type { Announcement, Event as EventType, InsertAnnouncement, InsertEvent } from "@shared/schema";

interface DistrictOfficer {
  id: number;
  districtId: number | null;
  name: string;
  email: string | null;
  phone: string | null;
  positionCode: string;
  positionName?: string;
  positionType?: string;
  additionalPositions?: string[];
}

interface District {
  id: number;
  name: string;
  slug: string;
}

interface Commission {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  googleCalendarId: string | null;
  meetingLink: string | null;
  iCalUrl: string | null;
  createdAt: string;
}

interface CommissionMember {
  id: number;
  commissionId: number;
  districtOfficerId: number;
  role: string;
  createdAt: string;
}

function formatPhoneNumber(phone: string): string {
  const cleaned = phone.replace(/\D/g, '');
  if (cleaned.length === 10) {
    return `(${cleaned.slice(0, 3)}) ${cleaned.slice(3, 6)}-${cleaned.slice(6)}`;
  }
  if (cleaned.length === 11 && cleaned.startsWith('1')) {
    return `(${cleaned.slice(1, 4)}) ${cleaned.slice(4, 7)}-${cleaned.slice(7)}`;
  }
  return phone;
}

const announcementSchema = z.object({
  title: z.string().min(1, "Title is required"),
  content: z.string().min(1, "Content is required"),
});

const eventSchema = z.object({
  title: z.string().min(1, "Title is required"),
  description: z.string().optional(),
  startDate: z.string().min(1, "Start date is required"),
  endDate: z.string().min(1, "End date is required"),
  allDay: z.boolean().default(false),
});

interface OfficerPosition {
  id: number;
  code: string;
  name: string;
  type: string;
  hierarchyLevel: number;
}

function DistrictLeadershipGroup({ title, description, dgms, adgms, defaultOpen = true, officerPositions = [] }: {
  title: string;
  description: string;
  dgms: any[];
  adgms: any[];
  defaultOpen?: boolean;
  officerPositions?: OfficerPosition[];
}) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const totalOfficers = dgms.length + adgms.length;

  return (
    <Card>
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-full text-left"
        data-testid={`button-toggle-district-${title.toLowerCase().replace(/\s+/g, '-')}`}
      >
        <CardHeader className="flex flex-row items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <Crown className="w-5 h-5 text-amber-500 flex-shrink-0" />
            <div className="min-w-0">
              <CardTitle className="truncate">{title}</CardTitle>
              <CardDescription>{description}</CardDescription>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <Badge variant="secondary">{totalOfficers} officer{totalOfficers !== 1 ? 's' : ''}</Badge>
            <ChevronDown className={`w-5 h-5 text-muted-foreground transition-transform ${isOpen ? 'rotate-180' : ''}`} />
          </div>
        </CardHeader>
      </button>
      {isOpen && (
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-2">
            {dgms.map((dgm: any) => (
              <Card key={dgm.id} className="border bg-amber-50/50 dark:bg-amber-950/20">
                <CardContent className="p-4">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-full bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center flex-shrink-0">
                      <span className="text-sm font-bold text-amber-600">
                        {dgm.name.split(' ').map((n: string) => n[0]).join('').substring(0, 2)}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-medium truncate">{dgm.name}</h4>
                      <p className="text-sm text-amber-700 dark:text-amber-400 font-medium">District Grand Master</p>
                      {(dgm as any).additionalPositions?.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1" data-testid={`additional-roles-dgm-${dgm.id}`}>
                          {(dgm as any).additionalPositions.map((code: string) => {
                            const pos = officerPositions.find((p: OfficerPosition) => p.code === code);
                            return (
                              <Badge key={code} variant="outline" className="text-xs">
                                {pos?.name || code}
                              </Badge>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="mt-3 space-y-1">
                    {dgm.email && (
                      <a href={`mailto:${dgm.email}`} className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
                        <Mail className="w-4 h-4" />
                        <span className="truncate">{dgm.email}</span>
                      </a>
                    )}
                    {dgm.phone && (
                      <a href={`tel:${dgm.phone.replace(/\D/g, '')}`} className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
                        <Phone className="w-4 h-4" />
                        <span>{formatPhoneNumber(dgm.phone)}</span>
                      </a>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
            {adgms.map((adgm: any) => (
              <Card key={adgm.id} className="border">
                <CardContent className="p-4">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center flex-shrink-0">
                      <span className="text-sm font-bold text-muted-foreground">
                        {adgm.name.split(' ').map((n: string) => n[0]).join('').substring(0, 2)}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-medium truncate">{adgm.name}</h4>
                      <p className="text-sm text-muted-foreground">Assistant District Grand Master</p>
                      {(adgm as any).additionalPositions?.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1" data-testid={`additional-roles-adgm-${adgm.id}`}>
                          {(adgm as any).additionalPositions.map((code: string) => {
                            const pos = officerPositions.find((p: OfficerPosition) => p.code === code);
                            return (
                              <Badge key={code} variant="outline" className="text-xs">
                                {pos?.name || code}
                              </Badge>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="mt-3 space-y-1">
                    {adgm.email && (
                      <a href={`mailto:${adgm.email}`} className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
                        <Mail className="w-4 h-4" />
                        <span className="truncate">{adgm.email}</span>
                      </a>
                    )}
                    {adgm.phone && (
                      <a href={`tel:${adgm.phone.replace(/\D/g, '')}`} className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
                        <Phone className="w-4 h-4" />
                        <span>{formatPhoneNumber(adgm.phone)}</span>
                      </a>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </CardContent>
      )}
    </Card>
  );
}

function ManageDistrictGroup({ title, officers, defaultOpen = true, onEdit, onDelete }: {
  title: string;
  officers: any[];
  defaultOpen?: boolean;
  onEdit?: (officer: any) => void;
  onDelete?: (officerId: number) => void;
}) {
  const [isOpen, setIsOpen] = useState(defaultOpen);

  return (
    <div className="border rounded-lg">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-full text-left p-4 flex items-center justify-between gap-2"
        data-testid={`button-toggle-manage-${title.toLowerCase().replace(/\s+/g, '-')}`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <Crown className="w-4 h-4 text-amber-500 flex-shrink-0" />
          <h4 className="font-semibold text-lg truncate">{title}</h4>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <Badge variant="secondary">{officers.length} officer{officers.length !== 1 ? 's' : ''}</Badge>
          <ChevronDown className={`w-5 h-5 text-muted-foreground transition-transform ${isOpen ? 'rotate-180' : ''}`} />
        </div>
      </button>
      {isOpen && (
        <div className="px-4 pb-4 space-y-3">
          {officers.map((officer: any) => (
            <div key={officer.id} className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
              <div className="min-w-0">
                <p className="font-medium">{officer.name}</p>
                <p className="text-sm text-amber-600 dark:text-amber-400 font-medium">
                  {officer.positionCode === "DGM" ? "District Grand Master" : "Assistant District Grand Master"}
                </p>
                <div className="flex flex-wrap gap-3 mt-1">
                  {officer.email && (
                    <a href={`mailto:${officer.email}`} className="text-sm text-muted-foreground hover:text-foreground flex items-center gap-1">
                      <Mail className="w-3 h-3" />
                      {officer.email}
                    </a>
                  )}
                  {officer.phone && (
                    <a href={`tel:${officer.phone.replace(/\D/g, '')}`} className="text-sm text-muted-foreground hover:text-foreground flex items-center gap-1">
                      <Phone className="w-3 h-3" />
                      {formatPhoneNumber(officer.phone)}
                    </a>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-1 flex-shrink-0">
                {onEdit && (
                  <Button size="icon" variant="ghost" onClick={() => onEdit(officer)} data-testid={`button-edit-officer-${officer.id}`}>
                    <Pencil className="w-4 h-4" />
                  </Button>
                )}
                {onDelete && (
                  <Button size="icon" variant="ghost" onClick={() => onDelete(officer.id)} data-testid={`button-delete-officer-${officer.id}`}>
                    <Trash2 className="w-4 h-4" />
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function VolunteerDetail() {
  const { id } = useParams<{ id: string }>();
  const { data: district } = useDistrict();
  const { user, isImpersonating } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const districtName = district?.name || "District";

  const { data: districtOfficers, isLoading } = useQuery<DistrictOfficer[]>({
    queryKey: ["/api/district-officers/with-positions"],
  });

  const { data: allDistricts = [] } = useQuery<District[]>({
    queryKey: ["/api/districts"],
  });

  const { data: commissionsList = [], isLoading: isCommissionsLoading } = useQuery<Commission[]>({
    queryKey: ["/api/commissions"],
  });

  const { data: allCommissionMembersMain = [] } = useQuery<CommissionMember[]>({
    queryKey: ["/api/commission-members/all"],
  });

  const { data: officerPositionsMain = [] } = useQuery<OfficerPosition[]>({
    queryKey: ["/api/officer-positions"],
  });

  const updateAdditionalPositionsMutation = useMutation({
    mutationFn: async ({ id, additionalPositions }: { id: number; additionalPositions: string[] }) => {
      return apiRequest("PUT", `/api/district/officers/${id}/additional-positions`, { additionalPositions });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/district-officers/with-positions"] });
      toast({ title: "Success", description: "Additional roles updated" });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to update additional roles", variant: "destructive" });
    },
  });

  const { data: announcements = [], isLoading: isLoadingAnnouncements } = useQuery<Announcement[]>({
    queryKey: ["/api/announcements", { volunteerGroup: id }],
    queryFn: async () => {
      const res = await fetch(`/api/announcements?volunteerGroup=${id}`);
      return res.json();
    },
  });

  const { data: events = [], isLoading: isLoadingEvents } = useQuery<EventType[]>({
    queryKey: ["/api/events", { volunteerGroup: id }],
    queryFn: async () => {
      const res = await fetch(`/api/events?volunteerGroup=${id}`);
      return res.json();
    },
  });

  const groupConfigs: Record<string, { 
    title: string; 
    description: string; 
    icon: typeof Shield; 
    color: string;
    bgColor: string;
    textColor: string;
    filter: (o: DistrictOfficer) => boolean;
  }> = {
    sec: {
      title: "SEC & Staff",
      description: "Scholarship, Education & Counseling officers and staff who support chapter development and member growth through mentorship, educational programs, and leadership training.",
      icon: Shield,
      color: "text-indigo-600",
      bgColor: "bg-indigo-100",
      textColor: "text-indigo-600",
      filter: (o) => (o.positionType === "sec" && o.positionCode !== "COMM") || o.positionCode === "STAFF",
    },
    commissioners: {
      title: "Commissioners",
      description: "Commissioners who oversee chapter operations and provide guidance to chapter leadership. They work closely with chapters to ensure standards are met and support is provided.",
      icon: Users,
      color: "text-purple-600",
      bgColor: "bg-purple-100",
      textColor: "text-purple-600",
      filter: (o) => o.positionType === "commissioner",
    },
    dgm: {
      title: `District Leadership`,
      description: `SEC officers, Commissioners, ${districtName} Grand Master, and Assistant ${districtName} Grand Master who lead the district, coordinating all chapter activities and representing the district at the national level.`,
      icon: Crown,
      color: "text-amber-600",
      bgColor: "bg-amber-100",
      textColor: "text-amber-600",
      filter: (o) => o.positionType === "sec" || o.positionType === "commissioner" || o.positionType === "district",
    },
  };

  const config = groupConfigs[id || ""] || groupConfigs.sec;
  const Icon = config.icon;
  
  const officers = districtOfficers?.filter(config.filter) || [];

  const baseUserId = user?.id?.toString() || `guest-${Math.random().toString(36).substring(7)}`;
  const baseName = user?.name || user?.email?.split('@')[0] || "Anonymous";
  const chatUserId = isImpersonating ? `impersonate-${baseUserId}` : baseUserId;
  const chatUserName = isImpersonating ? `${baseName} (Impersonating)` : baseName;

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
  } = useEphemeralChat(
    `volunteer-${id}`,
    chatUserId,
    chatUserName
  );

  const [isAnnouncementOpen, setIsAnnouncementOpen] = useState(false);
  const [isEventOpen, setIsEventOpen] = useState(false);
  const [isFraternityEventOpen, setIsFraternityEventOpen] = useState(false);
  const [eventToDelete, setEventToDelete] = useState<number | null>(null);
  const [chatInput, setChatInput] = useState("");
  const [isAddDistrictLeaderOpen, setIsAddDistrictLeaderOpen] = useState(false);
  const [newDistrictLeader, setNewDistrictLeader] = useState({ name: "", position: "DGM", phone: "", email: "", districtId: "" });
  const [editingDistrictLeader, setEditingDistrictLeader] = useState<{ id: number; name: string; position: string; phone: string; email: string; districtId: string } | null>(null);
  const [editingSECMember, setEditingSECMember] = useState<{ id: number; name: string; position: string; phone: string; email: string } | null>(null);
  const [isAddCommissionOpen, setIsAddCommissionOpen] = useState(false);
  const [editingCommission, setEditingCommission] = useState<{ id: number; name: string; slug: string; description: string; meetingLink: string } | null>(null);
  const [newCommission, setNewCommission] = useState({ name: "", slug: "", description: "", meetingLink: "" });
  const [expandedCommissionId, setExpandedCommissionId] = useState<number | null>(null);
  const [addMemberForCommissionId, setAddMemberForCommissionId] = useState<number | null>(null);
  const [newMember, setNewMember] = useState({ districtOfficerId: 0, role: "member" });
  const [editingMemberContact, setEditingMemberContact] = useState<{ districtOfficerId: number; name: string; email: string; phone: string } | null>(null);

  const announcementForm = useForm<z.infer<typeof announcementSchema>>({
    resolver: zodResolver(announcementSchema),
    defaultValues: { title: "", content: "" }
  });

  const eventForm = useForm<z.infer<typeof eventSchema>>({
    resolver: zodResolver(eventSchema),
    defaultValues: { 
      title: "", 
      description: "", 
      startDate: "", 
      endDate: "", 
      allDay: false
    }
  });

  const fraternityEventForm = useForm<z.infer<typeof eventSchema>>({
    resolver: zodResolver(eventSchema),
    defaultValues: { 
      title: "", 
      description: "", 
      startDate: "", 
      endDate: "", 
      allDay: false
    }
  });

  const createAnnouncementMutation = useMutation({
    mutationFn: async (data: z.infer<typeof announcementSchema>) => {
      return apiRequest("POST", "/api/announcements", {
        ...data,
        volunteerGroup: id,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/announcements"] });
      toast({ title: "Success", description: "Announcement posted!" });
      setIsAnnouncementOpen(false);
      announcementForm.reset();
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to post announcement", variant: "destructive" });
    },
  });

  const createEventMutation = useMutation({
    mutationFn: async (data: z.infer<typeof eventSchema>) => {
      return apiRequest("POST", "/api/events", {
        title: data.title,
        description: data.description || null,
        startDate: new Date(data.startDate),
        endDate: new Date(data.endDate),
        allDay: data.allDay,
        scope: "volunteer",
        volunteerGroup: id,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/events"] });
      toast({ title: "Success", description: "Event created!" });
      setIsEventOpen(false);
      eventForm.reset();
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to create event", variant: "destructive" });
    },
  });

  const deleteEventMutation = useMutation({
    mutationFn: async (eventId: number) => {
      return apiRequest("DELETE", `/api/events/${eventId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/events"] });
      toast({ title: "Deleted", description: "Event removed." });
      setEventToDelete(null);
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to delete event", variant: "destructive" });
    },
  });

  const createFraternityEventMutation = useMutation({
    mutationFn: async (data: z.infer<typeof eventSchema>) => {
      return apiRequest("POST", "/api/events", {
        title: data.title,
        description: data.description || null,
        startDate: new Date(data.startDate),
        endDate: new Date(data.endDate),
        allDay: data.allDay,
        scope: "district",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/events"] });
      toast({ title: "Success", description: "Fraternity Calendar event created!" });
      setIsFraternityEventOpen(false);
      fraternityEventForm.reset();
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to create Fraternity event", variant: "destructive" });
    },
  });


  const updateDistrictLeaderMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: { name: string; position: string; phone: string; email: string; districtId: string } }) => {
      const res = await fetch(`/api/district/officers/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          name: data.name,
          position: data.position,
          email: data.email || null,
          phone: data.phone || null,
          districtId: data.districtId ? parseInt(data.districtId) : null,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.message || "Failed to update officer");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/district-officers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/district-officers/with-positions"] });
      toast({ title: "Success", description: "Officer updated successfully!" });
      setEditingDistrictLeader(null);
    },
    onError: (error: Error) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const deleteOfficerMutation = useMutation({
    mutationFn: async (officerId: number) => {
      const res = await fetch(`/api/district/officers/${officerId}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to delete officer");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/district-officers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/district-officers/with-positions"] });
      toast({ title: "Removed", description: "Officer removed successfully" });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to remove officer", variant: "destructive" });
    },
  });


  const createDistrictLeaderMutation = useMutation({
    mutationFn: async (data: { name: string; position: string; phone: string; email: string; districtId: string }) => {
      const res = await fetch("/api/district/officers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          name: data.name,
          position: data.position,
          email: data.email || null,
          phone: data.phone || null,
          districtId: data.districtId ? parseInt(data.districtId) : null,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.message || "Failed to add district leader");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/district-officers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/district-officers/with-positions"] });
      toast({ title: "Success", description: "District leader added successfully!" });
      setIsAddDistrictLeaderOpen(false);
      setNewDistrictLeader({ name: "", position: "DGM", phone: "", email: "", districtId: "" });
    },
    onError: (error: Error) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const createCommissionMutation = useMutation({
    mutationFn: async (data: { name: string; slug: string; description: string; meetingLink: string }) => {
      return apiRequest("POST", "/api/commissions", {
        name: data.name,
        slug: data.slug,
        description: data.description || null,
        meetingLink: data.meetingLink || null,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/commissions"] });
      toast({ title: "Success", description: "Commission created successfully!" });
      setIsAddCommissionOpen(false);
      setNewCommission({ name: "", slug: "", description: "", meetingLink: "" });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to create commission", variant: "destructive" });
    },
  });

  const updateCommissionMutation = useMutation({
    mutationFn: async (data: { id: number; name: string; slug: string; description: string; meetingLink: string }) => {
      return apiRequest("PUT", `/api/commissions/${data.id}`, {
        name: data.name,
        slug: data.slug,
        description: data.description || null,
        meetingLink: data.meetingLink || null,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/commissions"] });
      toast({ title: "Success", description: "Commission updated successfully!" });
      setEditingCommission(null);
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to update commission", variant: "destructive" });
    },
  });

  const deleteCommissionMutation = useMutation({
    mutationFn: async (id: number) => {
      return apiRequest("DELETE", `/api/commissions/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/commissions"] });
      toast({ title: "Deleted", description: "Commission removed." });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to delete commission", variant: "destructive" });
    },
  });

  const [provisioningCommissionId, setProvisioningCommissionId] = useState<number | null>(null);

  const provisionCommissionMutation = useMutation({
    mutationFn: async (commissionId: number) => {
      setProvisioningCommissionId(commissionId);
      const res = await apiRequest("POST", `/api/commissions/${commissionId}/provision`);
      return res.json();
    },
    onSuccess: (data) => {
      setProvisioningCommissionId(null);
      queryClient.invalidateQueries({ queryKey: ["/api/commissions"] });
      toast({ title: "Resources Created", description: `Calendar and Meet link created for ${data.commission}` });
    },
    onError: () => {
      setProvisioningCommissionId(null);
      toast({ title: "Error", description: "Failed to provision Google resources", variant: "destructive" });
    },
  });

  const provisionAllCommissionsMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/commissions/provision-all");
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/commissions"] });
      const created = data.results?.filter((r: any) => r.calendarCreated || r.meetLinkCreated).length || 0;
      toast({ title: "Provisioning Complete", description: `Created resources for ${created} commission(s)` });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to provision all commissions", variant: "destructive" });
    },
  });

  const { data: commissionMembers = [] } = useQuery<CommissionMember[]>({
    queryKey: [`/api/commissions/${expandedCommissionId}/members`],
    enabled: !!expandedCommissionId,
  });

  const addMemberMutation = useMutation({
    mutationFn: async (data: { commissionId: number; districtOfficerId: number; role: string }) => {
      return apiRequest("POST", `/api/commissions/${data.commissionId}/members`, {
        districtOfficerId: data.districtOfficerId,
        role: data.role,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/commissions/${expandedCommissionId}/members`] });
      queryClient.invalidateQueries({ queryKey: ["/api/commission-members/all"] });
      toast({ title: "Success", description: "Member added to commission" });
      setAddMemberForCommissionId(null);
      setNewMember({ districtOfficerId: 0, role: "member" });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to add member", variant: "destructive" });
    },
  });

  const updateMemberContactMutation = useMutation({
    mutationFn: async (data: { districtOfficerId: number; name: string; email: string; phone: string }) => {
      const res = await fetch(`/api/district/officers/${data.districtOfficerId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          name: data.name,
          email: data.email || null,
          phone: data.phone || null,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.message || "Failed to update contact details");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/district-officers/with-positions"] });
      queryClient.invalidateQueries({ queryKey: ["/api/district-officers"] });
      toast({ title: "Success", description: "Contact details updated" });
      setEditingMemberContact(null);
    },
    onError: (err: any) => {
      toast({ title: "Error", description: err.message || "Failed to update contact details", variant: "destructive" });
    },
  });

  const removeMemberMutation = useMutation({
    mutationFn: async (id: number) => {
      return apiRequest("DELETE", `/api/commission-members/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/commissions/${expandedCommissionId}/members`] });
      queryClient.invalidateQueries({ queryKey: ["/api/commission-members/all"] });
      toast({ title: "Removed", description: "Member removed from commission" });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to remove member", variant: "destructive" });
    },
  });

  const userAllRoles = (user as any)?.allRoles || [user?.officerRole].filter(Boolean);
  const userAllTypes = (user as any)?.allTypes || [user?.officerType].filter(Boolean);
  const isDistrictOfficer = userAllTypes.includes("district") || userAllRoles.includes("DGM") || userAllRoles.includes("ADGM");
  const isSECOfficer = userAllTypes.includes("sec");
  const isCommissioner = userAllRoles.includes("COMM");
  const isDGM = userAllRoles.includes("DGM");
  const isSystemAdmin = (user as any)?.isSystemAdmin || false;
  const canManage = isDistrictOfficer;
  const canManageFraternityEvents = isSECOfficer || isDistrictOfficer || isSystemAdmin;
  const canManageCommissionerTeam = isCommissioner || isSECOfficer || isSystemAdmin;
  const canManageDistrictLeadership = isDGM || isSystemAdmin;

  // Access control: SEC page only for admins and SEC officers
  if (id === "sec" && !(isSystemAdmin || isSECOfficer)) {
    return (
      <div className="flex min-h-screen bg-slate-50/50">
        <Sidebar />
        <main className="flex-1 md:ml-64 p-4 md:p-8">
          <div className="max-w-md mx-auto mt-20 text-center">
            <div className="w-20 h-20 bg-slate-100 rounded-full flex items-center justify-center mx-auto mb-6">
              <Shield className="w-10 h-10 text-slate-400" />
            </div>
            <h1 className="text-2xl font-display font-bold text-slate-900 mb-3">Access Restricted</h1>
            <p className="text-slate-500 mb-6">
              This section is only available to SEC officers and System Administrators.
            </p>
            <Link href="/volunteers">
              <Button variant="outline">
                <ArrowLeft className="w-4 h-4 mr-2" />
                Back to Volunteers
              </Button>
            </Link>
          </div>
        </main>
      </div>
    );
  }

  // Access control: Commissioners page for admins, SEC, and Commissioners
  if (id === "commissioners" && !(isSystemAdmin || isSECOfficer || isCommissioner)) {
    return (
      <div className="flex min-h-screen bg-slate-50/50">
        <Sidebar />
        <main className="flex-1 md:ml-64 p-4 md:p-8">
          <div className="max-w-md mx-auto mt-20 text-center">
            <div className="w-20 h-20 bg-slate-100 rounded-full flex items-center justify-center mx-auto mb-6">
              <Users className="w-10 h-10 text-slate-400" />
            </div>
            <h1 className="text-2xl font-display font-bold text-slate-900 mb-3">Access Restricted</h1>
            <p className="text-slate-500 mb-6">
              This section is only available to Commissioners, SEC officers, and System Administrators.
            </p>
            <Link href="/volunteers">
              <Button variant="outline">
                <ArrowLeft className="w-4 h-4 mr-2" />
                Back to Volunteers
              </Button>
            </Link>
          </div>
        </main>
      </div>
    );
  }

  const handleSendMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (chatInput.trim()) {
      sendMessage(chatInput.trim());
      setChatInput("");
    }
  };

  return (
    <div className="flex min-h-screen bg-slate-50/50">
      <Sidebar />
      
      <main className="flex-1 md:ml-64 p-4 md:p-8 space-y-6">
        <div className="flex items-center gap-4">
          <Link href="/volunteers">
            <Button variant="ghost" size="sm" className="gap-2" data-testid="button-back-volunteers">
              <ArrowLeft className="w-4 h-4" />
              Back to Volunteers
            </Button>
          </Link>
        </div>

        <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
          <div className="flex items-center gap-4">
            <div className={`w-16 h-16 rounded-xl ${config.bgColor} flex items-center justify-center`}>
              <Icon className={`w-8 h-8 ${config.color}`} />
            </div>
            <div>
              <h1 className="text-3xl md:text-4xl font-display font-bold text-slate-900">{config.title}</h1>
              <p className="text-slate-500 mt-1 max-w-2xl text-sm">{config.description}</p>
            </div>
          </div>
          
        </div>

        <Tabs defaultValue="overview" className="space-y-6">
          <TabsList className="bg-white border border-slate-200 p-1 rounded-xl shadow-sm flex-wrap h-auto">
            <TabsTrigger value="overview" className={`data-[state=active]:${config.bgColor} data-[state=active]:${config.textColor} rounded-lg`}>Overview</TabsTrigger>
            <TabsTrigger value="communications" className={`data-[state=active]:${config.bgColor} data-[state=active]:${config.textColor} rounded-lg`}>Communications</TabsTrigger>
            <TabsTrigger value="community" className={`data-[state=active]:${config.bgColor} data-[state=active]:${config.textColor} rounded-lg`}>Community</TabsTrigger>
            {id !== "commissioners" && (
              <TabsTrigger value="officers" className={`data-[state=active]:${config.bgColor} data-[state=active]:${config.textColor} rounded-lg`}>Officers</TabsTrigger>
            )}
            {(id === "commissioners" || id === "sec") && canManageCommissionerTeam && (
              <TabsTrigger value="manage-commissions" className={`data-[state=active]:${config.bgColor} data-[state=active]:${config.textColor} rounded-lg`}>Manage Commissions</TabsTrigger>
            )}
            {id === "dgm" && canManageDistrictLeadership && (
              <TabsTrigger value="manage-district-leadership" className={`data-[state=active]:${config.bgColor} data-[state=active]:${config.textColor} rounded-lg`}>Manage Team</TabsTrigger>
            )}
            <TabsTrigger value="calendar" className={`data-[state=active]:${config.bgColor} data-[state=active]:${config.textColor} rounded-lg`}>Calendar</TabsTrigger>
            <TabsTrigger value="events" className={`data-[state=active]:${config.bgColor} data-[state=active]:${config.textColor} rounded-lg`}>Events</TabsTrigger>
            <TabsTrigger value="announcements" className={`data-[state=active]:${config.bgColor} data-[state=active]:${config.textColor} rounded-lg`}>Announcements</TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-lg font-display flex items-center gap-2">
                    <Users className={`w-5 h-5 ${config.color}`} />
                    Team Members
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="text-3xl font-bold">{officers.length}</div>
                  <p className="text-sm text-slate-500">Active members</p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-lg font-display flex items-center gap-2">
                    <CalendarPlus className={`w-5 h-5 ${config.color}`} />
                    Upcoming Events
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="text-3xl font-bold">
                    {events.filter(e => new Date(e.startDate) >= new Date()).length}
                  </div>
                  <p className="text-sm text-slate-500">Scheduled events</p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-lg font-display flex items-center gap-2">
                    <Megaphone className={`w-5 h-5 ${config.color}`} />
                    Announcements
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="text-3xl font-bold">{announcements.length}</div>
                  <p className="text-sm text-slate-500">Posted announcements</p>
                </CardContent>
              </Card>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg font-display">Recent Announcements</CardTitle>
                </CardHeader>
                <CardContent>
                  {announcements.length === 0 ? (
                    <p className="text-slate-500 text-sm">No announcements yet</p>
                  ) : (
                    <div className="space-y-3">
                      {announcements.slice(0, 3).map((a) => (
                        <div key={a.id} className="border-l-4 border-l-slate-200 pl-3">
                          <h4 className="font-medium text-sm">{a.title}</h4>
                          <p className="text-xs text-slate-500 mt-1 line-clamp-2">{a.content}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-lg font-display">Upcoming Events</CardTitle>
                </CardHeader>
                <CardContent>
                  {events.filter(e => new Date(e.startDate) >= new Date()).length === 0 ? (
                    <p className="text-slate-500 text-sm">No upcoming events</p>
                  ) : (
                    <div className="space-y-3">
                      {events
                        .filter(e => new Date(e.startDate) >= new Date())
                        .slice(0, 3)
                        .map((e) => (
                          <div key={e.id} className="flex items-center gap-3">
                            <div className={`w-10 h-10 rounded-lg ${config.bgColor} flex items-center justify-center`}>
                              <Calendar className={`w-5 h-5 ${config.color}`} />
                            </div>
                            <div>
                              <h4 className="font-medium text-sm">{e.title}</h4>
                              <p className="text-xs text-slate-500">
                                {format(new Date(e.startDate), "MMM d, yyyy")}
                              </p>
                            </div>
                          </div>
                        ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="communications" className="space-y-6">
            <MessagingPanel
              recipients={officers.map(o => ({
                id: o.id,
                name: o.name,
                email: o.email,
                phone: o.phone,
                position: o.positionCode,
                subtitle: allDistricts.find(d => d.id === o.districtId)?.name,
                type: "district" as const,
              }))}
              title={`Message ${config.title}`}
              description={`Send email or in-app message to ${config.title} members`}
              accentColor={id === "sec" ? "indigo" : id === "commissioners" ? "purple" : "amber"}
            />
          </TabsContent>

          <TabsContent value="community" className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card className="flex flex-col h-[500px]">
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-lg font-display flex items-center gap-2">
                      <MessageSquare className={`w-5 h-5 ${config.color}`} />
                      Live Chat
                    </CardTitle>
                    <div className="flex items-center gap-2">
                      <Badge variant={isChatConnected ? "secondary" : "outline"} className="text-xs">
                        {isChatConnected ? `${activeUsers.length} online` : "Connecting..."}
                      </Badge>
                      {isChatJoined ? (
                        <Button size="sm" variant="outline" onClick={leaveChat}>
                          <LogOut className="w-4 h-4 mr-1" /> Leave
                        </Button>
                      ) : (
                        <Button size="sm" onClick={joinChat} className={config.bgColor.replace("bg-", "bg-") + " " + config.textColor}>
                          <LogIn className="w-4 h-4 mr-1" /> Join
                        </Button>
                      )}
                    </div>
                  </div>
                  <CardDescription>
                    {isChatJoined ? "Messages are ephemeral - they disappear when everyone leaves" : "Join the chat to see messages"}
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex-1 overflow-y-auto space-y-2 min-h-0">
                  {!isChatJoined ? (
                    <div className="flex items-center justify-center h-full text-slate-400">
                      <div className="text-center">
                        <MessageSquare className="w-12 h-12 mx-auto mb-2 opacity-50" />
                        <p>Join the chat to participate</p>
                      </div>
                    </div>
                  ) : chatMessages.length === 0 ? (
                    <div className="flex items-center justify-center h-full text-slate-400">
                      <p>No messages yet. Start the conversation!</p>
                    </div>
                  ) : (
                    chatMessages.map((msg) => (
                      <div
                        key={msg.id}
                        className={`p-2 rounded-lg ${
                          msg.senderId === chatUserId
                            ? `${config.bgColor} ml-8`
                            : "bg-slate-100 mr-8"
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                          <span className="font-medium">{msg.senderName}</span>
                          <span>{formatDistanceToNow(msg.timestamp, { addSuffix: true })}</span>
                        </div>
                        <p className="text-sm">{msg.content}</p>
                      </div>
                    ))
                  )}
                </CardContent>
                {isChatJoined && (
                  <CardFooter className="pt-2">
                    <form onSubmit={handleSendMessage} className="flex gap-2 w-full">
                      <Input
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        placeholder="Type a message..."
                        className="flex-1"
                        data-testid="input-chat-message"
                      />
                      <Button type="submit" size="icon" data-testid="button-send-chat">
                        <Send className="w-4 h-4" />
                      </Button>
                    </form>
                  </CardFooter>
                )}
              </Card>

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

          <TabsContent value="officers" className="space-y-6">
            {id === "dgm" ? (
              // District Leadership - organized by collapsible district groups
              <div className="space-y-3">
                {allDistricts.map((dist) => {
                  const districtLeaders = officers.filter(o => 
                    o.districtId === dist.id && o.positionType === "district"
                  );
                  const dgms = districtLeaders.filter(o => o.positionCode === "DGM");
                  const adgms = districtLeaders.filter(o => o.positionCode === "ADGM");
                  
                  if (districtLeaders.length === 0) return null;
                  
                  return (
                    <DistrictLeadershipGroup
                      key={dist.id}
                      title={dist.name}
                      description="District leadership team"
                      dgms={dgms}
                      adgms={adgms}
                      defaultOpen={false}
                      officerPositions={officerPositionsMain}
                    />
                  );
                })}
                {(() => {
                  const unassignedLeaders = officers.filter(o => 
                    !o.districtId && o.positionType === "district"
                  );
                  if (unassignedLeaders.length === 0) return null;
                  const unassignedDgms = unassignedLeaders.filter(o => o.positionCode === "DGM");
                  const unassignedAdgms = unassignedLeaders.filter(o => o.positionCode === "ADGM");
                  return (
                    <DistrictLeadershipGroup
                      title="Unassigned to District"
                      description="Officers not yet assigned to a specific district"
                      dgms={unassignedDgms}
                      adgms={unassignedAdgms}
                      defaultOpen={false}
                      officerPositions={officerPositionsMain}
                    />
                  );
                })()}
                {allDistricts.length === 0 && officers.filter(o => o.positionType === "district").length === 0 && (
                  <Card>
                    <CardContent className="py-12">
                      <div className="text-center">
                        <div className="w-16 h-16 rounded-full bg-amber-100 flex items-center justify-center mx-auto mb-4">
                          <Crown className="w-8 h-8 text-amber-600" />
                        </div>
                        <h3 className="text-lg font-semibold text-slate-900 mb-2">No Districts Yet</h3>
                        <p className="text-slate-500 max-w-md mx-auto">
                          Districts will appear here once they are created.
                        </p>
                      </div>
                    </CardContent>
                  </Card>
                )}
              </div>
            ) : (
              // Other volunteer groups - standard officer list
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Icon className={`w-5 h-5 ${config.color}`} />
                    {config.title} Officers
                  </CardTitle>
                  <CardDescription>
                    Leadership team for this volunteer group
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {officers.length === 0 ? (
                    <div className="text-center py-12">
                      <div className={`w-16 h-16 rounded-full ${config.bgColor} flex items-center justify-center mx-auto mb-4`}>
                        <Icon className={`w-8 h-8 ${config.color}`} />
                      </div>
                      <h3 className="text-lg font-semibold text-slate-900 mb-2">No Officers Yet</h3>
                      <p className="text-slate-500 max-w-md mx-auto">
                        There are no officers assigned to this group.
                      </p>
                    </div>
                  ) : (
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {officers.map((officer) => (
                        <Card key={officer.id} className="border">
                          <CardContent className="p-4">
                            <div className="flex items-center gap-3">
                              <div className={`w-10 h-10 rounded-full ${config.bgColor} flex items-center justify-center flex-shrink-0`}>
                                <span className={`text-sm font-bold ${config.color}`}>
                                  {officer.name.split(' ').map(n => n[0]).join('').substring(0, 2)}
                                </span>
                              </div>
                              <div className="min-w-0">
                                <h4 className="font-medium text-sm truncate">{officer.name}</h4>
                                <p className="text-xs text-slate-500 truncate">{officer.positionName || officer.positionCode}</p>
                              </div>
                            </div>
                            <div className="mt-3 space-y-1">
                              {officer.email && (
                                <a 
                                  href={`mailto:${officer.email}`}
                                  className="flex items-center gap-2 text-xs text-slate-600 hover:text-primary"
                                >
                                  <Mail className="w-3 h-3" />
                                  <span className="truncate">{officer.email}</span>
                                </a>
                              )}
                              {officer.phone && (
                                <a 
                                  href={`tel:${officer.phone.replace(/\D/g, '')}`}
                                  className="flex items-center gap-2 text-xs text-slate-600 hover:text-primary"
                                >
                                  <Phone className="w-3 h-3" />
                                  <span>{formatPhoneNumber(officer.phone)}</span>
                                </a>
                              )}
                            </div>
                          </CardContent>
                        </Card>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            )}
          </TabsContent>

          {(id === "commissioners" || id === "sec") && canManageCommissionerTeam && (
            <TabsContent value="manage-commissions" className="space-y-6">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between gap-4 flex-wrap">
                  <div className="min-w-0">
                    <CardTitle className="flex items-center gap-2">
                      <Shield className="w-5 h-5 text-purple-600" />
                      Manage Commissions
                    </CardTitle>
                    <CardDescription>
                      Manage commissions and assign Commissioners, Deputy Commissioners, and Members
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => provisionAllCommissionsMutation.mutate()}
                      disabled={provisionAllCommissionsMutation.isPending || commissionsList.length === 0}
                      data-testid="button-provision-all-commissions"
                    >
                      {provisionAllCommissionsMutation.isPending ? (
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      ) : (
                        <Video className="w-4 h-4 mr-2" />
                      )}
                      {provisionAllCommissionsMutation.isPending ? "Provisioning..." : "Create All Meet Links"}
                    </Button>
                    <Dialog open={isAddCommissionOpen} onOpenChange={setIsAddCommissionOpen}>
                      <DialogTrigger asChild>
                        <Button size="sm" className="bg-purple-600" data-testid="button-add-commission">
                          <Plus className="w-4 h-4 mr-2" /> Add Commission
                        </Button>
                      </DialogTrigger>
                      <DialogContent>
                        <DialogHeader>
                          <DialogTitle>Create New Commission</DialogTitle>
                          <DialogDescription>Add a new commission to the organization</DialogDescription>
                        </DialogHeader>
                        <div className="space-y-4 py-4">
                          <div className="space-y-2">
                            <Label>Name *</Label>
                            <Input
                              value={newCommission.name}
                              onChange={(e) => {
                                const name = e.target.value;
                                const slug = name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
                                setNewCommission(prev => ({ ...prev, name, slug }));
                              }}
                              placeholder="Commission Name"
                              data-testid="input-commission-name"
                            />
                          </div>
                          <div className="space-y-2">
                            <Label>Slug *</Label>
                            <Input
                              value={newCommission.slug}
                              onChange={(e) => setNewCommission(prev => ({ ...prev, slug: e.target.value.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') }))}
                              placeholder="commission-slug"
                              data-testid="input-commission-slug"
                            />
                            <p className="text-xs text-slate-500">URL-friendly identifier (lowercase, hyphens only)</p>
                          </div>
                          <div className="space-y-2">
                            <Label>Description</Label>
                            <Textarea
                              value={newCommission.description}
                              onChange={(e) => setNewCommission(prev => ({ ...prev, description: e.target.value }))}
                              placeholder="Brief description of the commission"
                              data-testid="input-commission-description"
                            />
                          </div>
                          <div className="space-y-2">
                            <Label>Meeting Link</Label>
                            <Input
                              value={newCommission.meetingLink}
                              onChange={(e) => setNewCommission(prev => ({ ...prev, meetingLink: e.target.value }))}
                              placeholder="https://meet.google.com/..."
                              data-testid="input-commission-meeting-link"
                            />
                          </div>
                        </div>
                        <DialogFooter>
                          <DialogClose asChild>
                            <Button variant="outline">Cancel</Button>
                          </DialogClose>
                          <Button
                            onClick={() => createCommissionMutation.mutate(newCommission)}
                            disabled={createCommissionMutation.isPending || !newCommission.name.trim() || !newCommission.slug.trim()}
                            data-testid="button-save-commission"
                          >
                            {createCommissionMutation.isPending ? "Creating..." : "Create Commission"}
                          </Button>
                        </DialogFooter>
                      </DialogContent>
                    </Dialog>
                  </div>
                </CardHeader>
                <CardContent>
                  {isCommissionsLoading ? (
                    <div className="flex items-center justify-center py-8">
                      <Loader2 className="w-6 h-6 animate-spin" />
                    </div>
                  ) : commissionsList.length === 0 ? (
                    <div className="text-center py-8 text-slate-500">
                      <Shield className="w-12 h-12 mx-auto mb-4 opacity-50" />
                      <p>No commissions yet</p>
                      <p className="text-sm">Click "Add Commission" to create your first commission</p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {commissionsList.map((commission) => {
                        const isExpanded = expandedCommissionId === commission.id;
                        const membersForCommission = isExpanded ? commissionMembers : [];
                        const commissionerMembers = membersForCommission.filter(m => m.role === "commissioner");
                        const deputyMembers = membersForCommission.filter(m => m.role === "deputy_commissioner");
                        const regularMembers = membersForCommission.filter(m => m.role === "member");

                        return (
                          <Collapsible key={commission.id} open={isExpanded} onOpenChange={() => setExpandedCommissionId(isExpanded ? null : commission.id)}>
                            <div className="border rounded-xl overflow-visible" data-testid={`commission-card-${commission.id}`}>
                              <div className="flex items-center justify-between gap-4 p-4 flex-wrap">
                                <CollapsibleTrigger asChild>
                                  <div className="flex items-center gap-3 cursor-pointer flex-1 min-w-0">
                                    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-purple-500 to-purple-700 flex items-center justify-center text-white font-bold shrink-0">
                                      {commission.name.charAt(0).toUpperCase()}
                                    </div>
                                    <div className="min-w-0">
                                      <p className="font-medium" data-testid={`text-commission-name-${commission.id}`}>{commission.name}</p>
                                      <div className="flex flex-wrap items-center gap-2 mt-1">
                                        <Badge variant="secondary" className="text-xs">{commission.slug}</Badge>
                                        <span className="text-xs text-muted-foreground">{membersForCommission.length} member{membersForCommission.length !== 1 ? "s" : ""}</span>
                                        {commission.description && (
                                          <span className="text-xs text-muted-foreground hidden sm:inline">- {commission.description}</span>
                                        )}
                                      </div>
                                    </div>
                                    {isExpanded ? <ChevronUp className="w-4 h-4 text-muted-foreground shrink-0" /> : <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />}
                                  </div>
                                </CollapsibleTrigger>
                                <div className="flex items-center gap-2">
                                  {commission.meetingLink ? (
                                    <a
                                      href={commission.meetingLink}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-purple-600"
                                      title="Join Virtual Room"
                                      data-testid={`link-commission-meeting-${commission.id}`}
                                    >
                                      <Video className="w-4 h-4" />
                                    </a>
                                  ) : (
                                    <Button
                                      size="icon"
                                      variant="ghost"
                                      onClick={() => provisionCommissionMutation.mutate(commission.id)}
                                      disabled={provisionCommissionMutation.isPending && provisioningCommissionId === commission.id}
                                      title="Create Calendar & Meet Link"
                                      data-testid={`button-provision-commission-${commission.id}`}
                                    >
                                      {provisionCommissionMutation.isPending && provisioningCommissionId === commission.id ? (
                                        <Loader2 className="w-4 h-4 animate-spin" />
                                      ) : (
                                        <Video className="w-4 h-4 text-slate-400" />
                                      )}
                                    </Button>
                                  )}
                                  <Dialog open={editingCommission?.id === commission.id} onOpenChange={(open) => !open && setEditingCommission(null)}>
                                    <DialogTrigger asChild>
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        onClick={() => setEditingCommission({
                                          id: commission.id,
                                          name: commission.name,
                                          slug: commission.slug,
                                          description: commission.description || "",
                                          meetingLink: commission.meetingLink || ""
                                        })}
                                        data-testid={`button-edit-commission-${commission.id}`}
                                      >
                                        <Pencil className="w-4 h-4" />
                                      </Button>
                                    </DialogTrigger>
                                    <DialogContent>
                                      <DialogHeader>
                                        <DialogTitle>Edit Commission</DialogTitle>
                                        <DialogDescription>Update commission details</DialogDescription>
                                      </DialogHeader>
                                      {editingCommission && (
                                        <div className="space-y-4 py-4">
                                          <div className="space-y-2">
                                            <Label>Name *</Label>
                                            <Input
                                              value={editingCommission.name}
                                              onChange={(e) => setEditingCommission(prev => prev ? { ...prev, name: e.target.value } : null)}
                                              data-testid="input-edit-commission-name"
                                            />
                                          </div>
                                          <div className="space-y-2">
                                            <Label>Slug *</Label>
                                            <Input
                                              value={editingCommission.slug}
                                              onChange={(e) => setEditingCommission(prev => prev ? { ...prev, slug: e.target.value.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') } : null)}
                                              data-testid="input-edit-commission-slug"
                                            />
                                          </div>
                                          <div className="space-y-2">
                                            <Label>Description</Label>
                                            <Textarea
                                              value={editingCommission.description}
                                              onChange={(e) => setEditingCommission(prev => prev ? { ...prev, description: e.target.value } : null)}
                                              data-testid="input-edit-commission-description"
                                            />
                                          </div>
                                          <div className="space-y-2">
                                            <Label>Meeting Link</Label>
                                            <Input
                                              value={editingCommission.meetingLink}
                                              onChange={(e) => setEditingCommission(prev => prev ? { ...prev, meetingLink: e.target.value } : null)}
                                              data-testid="input-edit-commission-meeting-link"
                                            />
                                          </div>
                                        </div>
                                      )}
                                      <DialogFooter>
                                        <DialogClose asChild>
                                          <Button variant="outline">Cancel</Button>
                                        </DialogClose>
                                        <Button
                                          onClick={() => editingCommission && updateCommissionMutation.mutate(editingCommission)}
                                          disabled={updateCommissionMutation.isPending}
                                          data-testid="button-update-commission"
                                        >
                                          {updateCommissionMutation.isPending ? "Saving..." : "Save Changes"}
                                        </Button>
                                      </DialogFooter>
                                    </DialogContent>
                                  </Dialog>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    className="text-red-500"
                                    onClick={() => deleteCommissionMutation.mutate(commission.id)}
                                    disabled={deleteCommissionMutation.isPending}
                                    data-testid={`button-delete-commission-${commission.id}`}
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </Button>
                                </div>
                              </div>

                              <CollapsibleContent>
                                <div className="border-t px-4 pb-4 pt-3 space-y-4">
                                  {commissionerMembers.length > 0 && (
                                    <div>
                                      <p className="text-xs font-semibold text-purple-700 uppercase tracking-wider mb-2">Commissioners</p>
                                      <div className="space-y-2">
                                        {commissionerMembers.map(member => {
                                          const officer = (districtOfficers || []).find(o => o.id === member.districtOfficerId);
                                          return (
                                            <div key={member.id} className="flex items-center justify-between gap-4 p-3 bg-purple-50 rounded-lg border border-purple-100 flex-wrap" data-testid={`member-${member.id}`}>
                                              <div className="flex items-center gap-3 min-w-0">
                                                <div className="w-8 h-8 rounded-full bg-purple-600 flex items-center justify-center text-white text-xs font-bold shrink-0">
                                                  {officer?.name?.charAt(0) || "?"}
                                                </div>
                                                <div className="min-w-0">
                                                  <p className="font-medium text-sm">{officer?.name || "Unknown Officer"}</p>
                                                  <div className="flex flex-wrap items-center gap-2">
                                                    <Badge variant="secondary" className="text-xs bg-purple-100 text-purple-700">Commissioner</Badge>
                                                    {officer?.email && <span className="text-xs text-muted-foreground">{officer.email}</span>}
                                                    {officer?.phone && <span className="text-xs text-muted-foreground">{formatPhoneNumber(officer.phone)}</span>}
                                                  </div>
                                                </div>
                                              </div>
                                              <div className="flex items-center gap-1 flex-shrink-0">
                                                <Button size="icon" variant="ghost" onClick={() => officer && setEditingMemberContact({ districtOfficerId: officer.id, name: officer.name, email: officer.email || "", phone: officer.phone || "" })} data-testid={`button-edit-member-${member.id}`}>
                                                  <Pencil className="w-4 h-4 text-slate-400" />
                                                </Button>
                                                <Button size="icon" variant="ghost" onClick={() => removeMemberMutation.mutate(member.id)} data-testid={`button-remove-member-${member.id}`}>
                                                  <X className="w-4 h-4 text-slate-400" />
                                                </Button>
                                              </div>
                                            </div>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  )}

                                  {deputyMembers.length > 0 && (
                                    <div>
                                      <p className="text-xs font-semibold text-blue-700 uppercase tracking-wider mb-2">Deputy Commissioners</p>
                                      <div className="space-y-2">
                                        {deputyMembers.map(member => {
                                          const officer = (districtOfficers || []).find(o => o.id === member.districtOfficerId);
                                          return (
                                            <div key={member.id} className="flex items-center justify-between gap-4 p-3 bg-blue-50 rounded-lg border border-blue-100 flex-wrap" data-testid={`member-${member.id}`}>
                                              <div className="flex items-center gap-3 min-w-0">
                                                <div className="w-8 h-8 rounded-full bg-blue-600 flex items-center justify-center text-white text-xs font-bold shrink-0">
                                                  {officer?.name?.charAt(0) || "?"}
                                                </div>
                                                <div className="min-w-0">
                                                  <p className="font-medium text-sm">{officer?.name || "Unknown Officer"}</p>
                                                  <div className="flex flex-wrap items-center gap-2">
                                                    <Badge variant="secondary" className="text-xs bg-blue-100 text-blue-700">Deputy Commissioner</Badge>
                                                    {officer?.email && <span className="text-xs text-muted-foreground">{officer.email}</span>}
                                                    {officer?.phone && <span className="text-xs text-muted-foreground">{formatPhoneNumber(officer.phone)}</span>}
                                                  </div>
                                                </div>
                                              </div>
                                              <div className="flex items-center gap-1 flex-shrink-0">
                                                <Button size="icon" variant="ghost" onClick={() => officer && setEditingMemberContact({ districtOfficerId: officer.id, name: officer.name, email: officer.email || "", phone: officer.phone || "" })} data-testid={`button-edit-member-${member.id}`}>
                                                  <Pencil className="w-4 h-4 text-slate-400" />
                                                </Button>
                                                <Button size="icon" variant="ghost" onClick={() => removeMemberMutation.mutate(member.id)} data-testid={`button-remove-member-${member.id}`}>
                                                  <X className="w-4 h-4 text-slate-400" />
                                                </Button>
                                              </div>
                                            </div>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  )}

                                  {regularMembers.length > 0 && (
                                    <div>
                                      <p className="text-xs font-semibold text-slate-600 uppercase tracking-wider mb-2">Members</p>
                                      <div className="space-y-2">
                                        {regularMembers.map(member => {
                                          const officer = (districtOfficers || []).find(o => o.id === member.districtOfficerId);
                                          return (
                                            <div key={member.id} className="flex items-center justify-between gap-4 p-3 bg-slate-50 rounded-lg border flex-wrap" data-testid={`member-${member.id}`}>
                                              <div className="flex items-center gap-3 min-w-0">
                                                <div className="w-8 h-8 rounded-full bg-slate-400 flex items-center justify-center text-white text-xs font-bold shrink-0">
                                                  {officer?.name?.charAt(0) || "?"}
                                                </div>
                                                <div className="min-w-0">
                                                  <p className="font-medium text-sm">{officer?.name || "Unknown Officer"}</p>
                                                  <div className="flex flex-wrap items-center gap-2">
                                                    <Badge variant="secondary" className="text-xs">Member</Badge>
                                                    {officer?.email && <span className="text-xs text-muted-foreground">{officer.email}</span>}
                                                    {officer?.phone && <span className="text-xs text-muted-foreground">{formatPhoneNumber(officer.phone)}</span>}
                                                  </div>
                                                </div>
                                              </div>
                                              <div className="flex items-center gap-1 flex-shrink-0">
                                                <Button size="icon" variant="ghost" onClick={() => officer && setEditingMemberContact({ districtOfficerId: officer.id, name: officer.name, email: officer.email || "", phone: officer.phone || "" })} data-testid={`button-edit-member-${member.id}`}>
                                                  <Pencil className="w-4 h-4 text-slate-400" />
                                                </Button>
                                                <Button size="icon" variant="ghost" onClick={() => removeMemberMutation.mutate(member.id)} data-testid={`button-remove-member-${member.id}`}>
                                                  <X className="w-4 h-4 text-slate-400" />
                                                </Button>
                                              </div>
                                            </div>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  )}

                                  {membersForCommission.length === 0 && (
                                    <p className="text-sm text-muted-foreground text-center py-4">No members assigned to this commission yet.</p>
                                  )}

                                  <Dialog open={addMemberForCommissionId === commission.id} onOpenChange={(open) => { if (!open) { setAddMemberForCommissionId(null); setNewMember({ districtOfficerId: 0, role: "member" }); } }}>
                                    <DialogTrigger asChild>
                                      <Button variant="outline" className="w-full" onClick={() => setAddMemberForCommissionId(commission.id)} data-testid={`button-add-member-${commission.id}`}>
                                        <Plus className="w-4 h-4 mr-2" /> Add Commissioner / Deputy / Member
                                      </Button>
                                    </DialogTrigger>
                                    <DialogContent>
                                      <DialogHeader>
                                        <DialogTitle>Add Member to {commission.name}</DialogTitle>
                                        <DialogDescription>Select an officer and their role in this commission</DialogDescription>
                                      </DialogHeader>
                                      <div className="space-y-4 py-4">
                                        <div className="space-y-2">
                                          <Label>Officer *</Label>
                                          <Select
                                            value={newMember.districtOfficerId.toString()}
                                            onValueChange={(value) => setNewMember(prev => ({ ...prev, districtOfficerId: parseInt(value) }))}
                                          >
                                            <SelectTrigger data-testid="select-member-officer">
                                              <SelectValue placeholder="Select an officer" />
                                            </SelectTrigger>
                                            <SelectContent>
                                              {(districtOfficers || [])
                                                .filter(o => !membersForCommission.some(m => m.districtOfficerId === o.id))
                                                .map(officer => (
                                                  <SelectItem key={officer.id} value={officer.id.toString()}>
                                                    {officer.name} ({officer.positionCode})
                                                  </SelectItem>
                                                ))}
                                            </SelectContent>
                                          </Select>
                                        </div>
                                        <div className="space-y-2">
                                          <Label>Role *</Label>
                                          <Select
                                            value={newMember.role}
                                            onValueChange={(value) => setNewMember(prev => ({ ...prev, role: value }))}
                                          >
                                            <SelectTrigger data-testid="select-member-role">
                                              <SelectValue placeholder="Select role" />
                                            </SelectTrigger>
                                            <SelectContent>
                                              <SelectItem value="commissioner">Commissioner</SelectItem>
                                              <SelectItem value="deputy_commissioner">Deputy Commissioner</SelectItem>
                                              <SelectItem value="member">Member</SelectItem>
                                            </SelectContent>
                                          </Select>
                                        </div>
                                      </div>
                                      <DialogFooter>
                                        <DialogClose asChild>
                                          <Button variant="outline">Cancel</Button>
                                        </DialogClose>
                                        <Button
                                          onClick={() => addMemberMutation.mutate({ commissionId: commission.id, districtOfficerId: newMember.districtOfficerId, role: newMember.role })}
                                          disabled={addMemberMutation.isPending || !newMember.districtOfficerId}
                                          data-testid="button-save-member"
                                        >
                                          {addMemberMutation.isPending ? "Adding..." : "Add Member"}
                                        </Button>
                                      </DialogFooter>
                                    </DialogContent>
                                  </Dialog>
                                </div>
                              </CollapsibleContent>
                            </div>
                          </Collapsible>
                        );
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>

              <Dialog open={!!editingMemberContact} onOpenChange={(open) => !open && setEditingMemberContact(null)}>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Edit Contact Details</DialogTitle>
                    <DialogDescription>Update the volunteer's name, email, and phone number</DialogDescription>
                  </DialogHeader>
                  {editingMemberContact && (
                    <div className="space-y-4 py-2">
                      <div className="space-y-2">
                        <Label>Name</Label>
                        <Input
                          value={editingMemberContact.name}
                          onChange={(e) => setEditingMemberContact(prev => prev ? { ...prev, name: e.target.value } : null)}
                          data-testid="input-edit-member-name"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>Email</Label>
                        <Input
                          type="email"
                          value={editingMemberContact.email}
                          onChange={(e) => setEditingMemberContact(prev => prev ? { ...prev, email: e.target.value } : null)}
                          placeholder="email@example.com"
                          data-testid="input-edit-member-email"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>Phone</Label>
                        <Input
                          value={editingMemberContact.phone}
                          onChange={(e) => setEditingMemberContact(prev => prev ? { ...prev, phone: e.target.value } : null)}
                          placeholder="(555) 123-4567"
                          data-testid="input-edit-member-phone"
                        />
                      </div>
                    </div>
                  )}
                  <DialogFooter>
                    <DialogClose asChild>
                      <Button variant="outline">Cancel</Button>
                    </DialogClose>
                    <Button
                      onClick={() => editingMemberContact && updateMemberContactMutation.mutate(editingMemberContact)}
                      disabled={updateMemberContactMutation.isPending || !editingMemberContact?.name.trim()}
                      data-testid="button-save-member-contact"
                    >
                      {updateMemberContactMutation.isPending ? "Saving..." : "Save Changes"}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </TabsContent>
          )}

          {id === "dgm" && canManageDistrictLeadership && (
            <TabsContent value="manage-district-leadership" className="space-y-6">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between gap-4 flex-wrap">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <Crown className="w-5 h-5 text-amber-600" />
                      Manage District Leadership
                    </CardTitle>
                    <CardDescription>
                      Add District Grand Masters and Assistant District Grand Masters
                    </CardDescription>
                  </div>
                  <Dialog open={isAddDistrictLeaderOpen} onOpenChange={setIsAddDistrictLeaderOpen}>
                    <DialogTrigger asChild>
                      <Button size="sm" className="bg-amber-600" data-testid="button-add-district-leader">
                        <Plus className="w-4 h-4 mr-2" /> Add District Leader
                      </Button>
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle>Add District Leader</DialogTitle>
                        <DialogDescription>Add a District Grand Master or Assistant District Grand Master</DialogDescription>
                      </DialogHeader>
                      <div className="space-y-4 py-4">
                        <div className="space-y-2">
                          <Label>Name *</Label>
                          <Input
                            value={newDistrictLeader.name}
                            onChange={(e) => setNewDistrictLeader(prev => ({ ...prev, name: e.target.value }))}
                            placeholder="Full name"
                            data-testid="input-district-leader-name"
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>Position *</Label>
                          <Select 
                            value={newDistrictLeader.position} 
                            onValueChange={(v) => setNewDistrictLeader(prev => ({ ...prev, position: v }))}
                          >
                            <SelectTrigger data-testid="select-district-leader-position">
                              <SelectValue placeholder="Select position" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="DGM">District Grand Master</SelectItem>
                              <SelectItem value="ADGM">Assistant District Grand Master</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-2">
                          <Label>District *</Label>
                          <Select 
                            value={newDistrictLeader.districtId} 
                            onValueChange={(v) => setNewDistrictLeader(prev => ({ ...prev, districtId: v }))}
                          >
                            <SelectTrigger data-testid="select-district-leader-district">
                              <SelectValue placeholder="Select district" />
                            </SelectTrigger>
                            <SelectContent>
                              {allDistricts.map((dist) => (
                                <SelectItem key={dist.id} value={dist.id.toString()}>{dist.name}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-2">
                          <Label>Email</Label>
                          <Input
                            value={newDistrictLeader.email}
                            onChange={(e) => setNewDistrictLeader(prev => ({ ...prev, email: e.target.value }))}
                            placeholder="email@example.com"
                            type="email"
                            data-testid="input-district-leader-email"
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>Phone</Label>
                          <Input
                            value={newDistrictLeader.phone}
                            onChange={(e) => setNewDistrictLeader(prev => ({ ...prev, phone: e.target.value }))}
                            placeholder="(555) 123-4567"
                            data-testid="input-district-leader-phone"
                          />
                        </div>
                      </div>
                      <DialogFooter>
                        <DialogClose asChild>
                          <Button variant="outline">Cancel</Button>
                        </DialogClose>
                        <Button 
                          onClick={() => createDistrictLeaderMutation.mutate(newDistrictLeader)} 
                          disabled={createDistrictLeaderMutation.isPending || !newDistrictLeader.name.trim() || !newDistrictLeader.districtId}
                          data-testid="button-save-district-leader"
                        >
                          {createDistrictLeaderMutation.isPending ? "Adding..." : "Add District Leader"}
                        </Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                </CardHeader>
                <CardContent>
                  {officers.filter(o => o.positionCode === "DGM" || o.positionCode === "ADGM").length === 0 ? (
                    <div className="text-center py-8 text-muted-foreground">
                      <Crown className="w-12 h-12 mx-auto mb-4 opacity-50" />
                      <p>No District Grand Masters or Assistant District Grand Masters yet</p>
                      <p className="text-sm">Click "Add District Leader" to get started</p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {allDistricts.map((dist) => {
                        const districtLeaders = officers.filter(o => 
                          o.districtId === dist.id && (o.positionCode === "DGM" || o.positionCode === "ADGM")
                        );
                        if (districtLeaders.length === 0) return null;
                        
                        return (
                          <ManageDistrictGroup
                            key={dist.id}
                            title={dist.name}
                            officers={districtLeaders}
                            defaultOpen={false}
                            onEdit={(officer) => setEditingDistrictLeader({
                              id: officer.id,
                              name: officer.name,
                              position: officer.positionCode,
                              email: officer.email || "",
                              phone: officer.phone || "",
                              districtId: officer.districtId ? String(officer.districtId) : "",
                            })}
                            onDelete={(officerId) => deleteOfficerMutation.mutate(officerId)}
                          />
                        );
                      })}
                      {(() => {
                        const unassigned = officers.filter(o => 
                          !o.districtId && (o.positionCode === "DGM" || o.positionCode === "ADGM")
                        );
                        if (unassigned.length === 0) return null;
                        return (
                          <ManageDistrictGroup
                            title="Unassigned to District"
                            officers={unassigned}
                            defaultOpen={false}
                            onEdit={(officer) => setEditingDistrictLeader({
                              id: officer.id,
                              name: officer.name,
                              position: officer.positionCode,
                              email: officer.email || "",
                              phone: officer.phone || "",
                              districtId: officer.districtId ? String(officer.districtId) : "",
                            })}
                            onDelete={(officerId) => deleteOfficerMutation.mutate(officerId)}
                          />
                        );
                      })()}
                    </div>
                  )}
                </CardContent>
              </Card>

              <Dialog open={!!editingDistrictLeader} onOpenChange={(open) => { if (!open) setEditingDistrictLeader(null); }}>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Edit District Leader</DialogTitle>
                    <DialogDescription>Update this officer's information</DialogDescription>
                  </DialogHeader>
                  {editingDistrictLeader && (
                    <div className="space-y-4 py-4">
                      <div className="space-y-2">
                        <Label>Name *</Label>
                        <Input
                          value={editingDistrictLeader.name}
                          onChange={(e) => setEditingDistrictLeader(prev => prev ? { ...prev, name: e.target.value } : null)}
                          data-testid="input-edit-district-leader-name"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>Position *</Label>
                        <Select
                          value={editingDistrictLeader.position}
                          onValueChange={(v) => setEditingDistrictLeader(prev => prev ? { ...prev, position: v } : null)}
                        >
                          <SelectTrigger data-testid="select-edit-district-leader-position">
                            <SelectValue placeholder="Select position" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="DGM">District Grand Master</SelectItem>
                            <SelectItem value="ADGM">Assistant District Grand Master</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <Label>District *</Label>
                        <Select
                          value={editingDistrictLeader.districtId}
                          onValueChange={(v) => setEditingDistrictLeader(prev => prev ? { ...prev, districtId: v } : null)}
                        >
                          <SelectTrigger data-testid="select-edit-district-leader-district">
                            <SelectValue placeholder="Select district" />
                          </SelectTrigger>
                          <SelectContent>
                            {allDistricts.map((dist) => (
                              <SelectItem key={dist.id} value={dist.id.toString()}>{dist.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <Label>Email</Label>
                        <Input
                          value={editingDistrictLeader.email}
                          onChange={(e) => setEditingDistrictLeader(prev => prev ? { ...prev, email: e.target.value } : null)}
                          type="email"
                          data-testid="input-edit-district-leader-email"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>Phone</Label>
                        <Input
                          value={editingDistrictLeader.phone}
                          onChange={(e) => setEditingDistrictLeader(prev => prev ? { ...prev, phone: e.target.value } : null)}
                          data-testid="input-edit-district-leader-phone"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>Additional Roles</Label>
                        {(() => {
                          const officer = districtOfficers?.find(o => o.id === editingDistrictLeader.id);
                          const currentAdditional = (officer as any)?.additionalPositions || [];
                          const allowedCodes = ["DGM", "ADGM", "COMM", "DCOMM", "CMEM"];
                          const availableRoles = officerPositionsMain.filter(
                            p => allowedCodes.includes(p.code) && p.code !== editingDistrictLeader.position && !currentAdditional.includes(p.code)
                          );
                          return (
                            <div className="space-y-2">
                              <div className="flex flex-wrap gap-1" data-testid="additional-roles-district-leader-list">
                                {currentAdditional.length === 0 && (
                                  <span className="text-sm text-muted-foreground italic">No additional roles</span>
                                )}
                                {currentAdditional.map((code: string) => {
                                  const pos = officerPositionsMain.find(p => p.code === code);
                                  return (
                                    <Badge key={code} variant="outline" className="text-xs gap-1">
                                      {pos?.name || code}
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const updated = currentAdditional.filter((c: string) => c !== code);
                                          updateAdditionalPositionsMutation.mutate({ id: editingDistrictLeader.id, additionalPositions: updated });
                                        }}
                                        data-testid={`button-remove-role-district-leader-${code}`}
                                      >
                                        <X className="w-3 h-3" />
                                      </button>
                                    </Badge>
                                  );
                                })}
                              </div>
                              {availableRoles.length > 0 && (
                                <Select
                                  value=""
                                  onValueChange={(code) => {
                                    const updated = [...currentAdditional, code];
                                    updateAdditionalPositionsMutation.mutate({ id: editingDistrictLeader.id, additionalPositions: updated });
                                  }}
                                >
                                  <SelectTrigger data-testid="select-add-role-district-leader">
                                    <SelectValue placeholder="Add a role..." />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {availableRoles.map(p => (
                                      <SelectItem key={p.code} value={p.code}>{p.name}</SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  )}
                  <DialogFooter>
                    <DialogClose asChild>
                      <Button variant="outline">Cancel</Button>
                    </DialogClose>
                    <Button
                      onClick={() => editingDistrictLeader && updateDistrictLeaderMutation.mutate({ id: editingDistrictLeader.id, data: editingDistrictLeader })}
                      disabled={updateDistrictLeaderMutation.isPending || !editingDistrictLeader?.name.trim()}
                      data-testid="button-save-edit-district-leader"
                    >
                      {updateDistrictLeaderMutation.isPending ? "Saving..." : "Save Changes"}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </TabsContent>
          )}

          <TabsContent value="calendar" className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Calendar className={`w-5 h-5 ${config.color}`} />
                  {config.title} Calendar
                </CardTitle>
                <CardDescription>
                  Group calendar showing all scheduled events and meetings
                </CardDescription>
              </CardHeader>
              <CardContent>
                {district?.googleCalendarEmbedUrl ? (
                  <iframe
                    src={district.googleCalendarEmbedUrl}
                    style={{ border: 0 }}
                    className="w-full h-[600px] rounded-lg"
                    title={`${config.title} Calendar`}
                  />
                ) : (
                  <div className="text-center py-12">
                    <Calendar className={`w-16 h-16 mx-auto mb-4 ${config.color} opacity-50`} />
                    <h3 className="text-lg font-semibold text-slate-900 mb-2">Calendar Not Configured</h3>
                    <p className="text-slate-500 max-w-md mx-auto">
                      The district calendar has not been set up yet. Contact an administrator to configure it.
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="events" className="space-y-6">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-4 flex-wrap">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <CalendarPlus className={`w-5 h-5 ${config.color}`} />
                    Events
                  </CardTitle>
                  <CardDescription>
                    Upcoming and past events for {config.title}
                  </CardDescription>
                </div>
                <div className="flex gap-2 flex-wrap">
                  {id === "sec" && canManageFraternityEvents && (
                    <Dialog open={isFraternityEventOpen} onOpenChange={setIsFraternityEventOpen}>
                      <DialogTrigger asChild>
                        <Button size="sm" className="bg-[#1a5632] hover:bg-[#1a5632]/90" data-testid="button-add-fraternity-event">
                          <Plus className="w-4 h-4 mr-2" /> Add Fraternity Event
                        </Button>
                      </DialogTrigger>
                      <DialogContent>
                        <DialogHeader>
                          <DialogTitle>Create Fraternity Calendar Event</DialogTitle>
                          <DialogDescription>
                            This event will appear on the main Fraternity Calendar visible to all members.
                          </DialogDescription>
                        </DialogHeader>
                        <Form {...fraternityEventForm}>
                          <form onSubmit={fraternityEventForm.handleSubmit((data) => createFraternityEventMutation.mutate(data))} className="space-y-4">
                            <FormField
                              control={fraternityEventForm.control}
                              name="title"
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>Title</FormLabel>
                                  <FormControl>
                                    <Input {...field} placeholder="Fraternity event title" data-testid="input-fraternity-event-title" />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                            <FormField
                              control={fraternityEventForm.control}
                              name="description"
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>Description</FormLabel>
                                  <FormControl>
                                    <Textarea {...field} placeholder="Event description" data-testid="input-fraternity-event-description" />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                            <div className="grid grid-cols-2 gap-4">
                              <FormField
                                control={fraternityEventForm.control}
                                name="startDate"
                                render={({ field }) => (
                                  <FormItem>
                                    <FormLabel>Start Date</FormLabel>
                                    <FormControl>
                                      <Input type="datetime-local" {...field} data-testid="input-fraternity-event-start" />
                                    </FormControl>
                                    <FormMessage />
                                  </FormItem>
                                )}
                              />
                              <FormField
                                control={fraternityEventForm.control}
                                name="endDate"
                                render={({ field }) => (
                                  <FormItem>
                                    <FormLabel>End Date</FormLabel>
                                    <FormControl>
                                      <Input type="datetime-local" {...field} data-testid="input-fraternity-event-end" />
                                    </FormControl>
                                    <FormMessage />
                                  </FormItem>
                                )}
                              />
                            </div>
                            <FormField
                              control={fraternityEventForm.control}
                              name="allDay"
                              render={({ field }) => (
                                <FormItem className="flex items-center gap-2">
                                  <FormControl>
                                    <Checkbox 
                                      checked={field.value} 
                                      onCheckedChange={field.onChange}
                                      data-testid="checkbox-fraternity-event-allday"
                                    />
                                  </FormControl>
                                  <FormLabel className="!mt-0">All Day Event</FormLabel>
                                </FormItem>
                              )}
                            />
                            <div className="flex justify-end gap-2">
                              <Button type="button" variant="outline" onClick={() => setIsFraternityEventOpen(false)}>Cancel</Button>
                              <Button 
                                type="submit" 
                                disabled={createFraternityEventMutation.isPending}
                                className="bg-[#1a5632] hover:bg-[#1a5632]/90"
                                data-testid="button-submit-fraternity-event"
                              >
                                {createFraternityEventMutation.isPending ? "Creating..." : "Create Event"}
                              </Button>
                            </div>
                          </form>
                        </Form>
                      </DialogContent>
                    </Dialog>
                  )}
                  {canManage && (
                    <Dialog open={isEventOpen} onOpenChange={setIsEventOpen}>
                      <DialogTrigger asChild>
                        <Button size="sm" variant="outline" data-testid="button-add-event">
                          <Plus className="w-4 h-4 mr-2" /> Add {config.title} Event
                        </Button>
                      </DialogTrigger>
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle>Create Event</DialogTitle>
                      </DialogHeader>
                      <Form {...eventForm}>
                        <form onSubmit={eventForm.handleSubmit((data) => createEventMutation.mutate(data))} className="space-y-4">
                          <FormField
                            control={eventForm.control}
                            name="title"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Title</FormLabel>
                                <FormControl>
                                  <Input {...field} placeholder="Event title" data-testid="input-event-title" />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                          <FormField
                            control={eventForm.control}
                            name="description"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Description</FormLabel>
                                <FormControl>
                                  <Textarea {...field} placeholder="Event description" data-testid="input-event-description" />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                          <div className="grid grid-cols-2 gap-4">
                            <FormField
                              control={eventForm.control}
                              name="startDate"
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>Start Date</FormLabel>
                                  <FormControl>
                                    <Input type="datetime-local" {...field} data-testid="input-event-start" />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                            <FormField
                              control={eventForm.control}
                              name="endDate"
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>End Date</FormLabel>
                                  <FormControl>
                                    <Input type="datetime-local" {...field} data-testid="input-event-end" />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                          </div>
                          <FormField
                            control={eventForm.control}
                            name="allDay"
                            render={({ field }) => (
                              <FormItem className="flex items-center gap-2">
                                <FormControl>
                                  <Checkbox
                                    checked={field.value}
                                    onCheckedChange={field.onChange}
                                    data-testid="checkbox-all-day"
                                  />
                                </FormControl>
                                <FormLabel className="!mt-0">All day event</FormLabel>
                              </FormItem>
                            )}
                          />
                          <Button type="submit" className="w-full" disabled={createEventMutation.isPending} data-testid="button-submit-event">
                            {createEventMutation.isPending ? "Creating..." : "Create Event"}
                          </Button>
                        </form>
                      </Form>
                    </DialogContent>
                  </Dialog>
                  )}
                </div>
              </CardHeader>
              <CardContent>
                {isLoadingEvents ? (
                  <div className="space-y-4">
                    {Array(3).fill(0).map((_, i) => (
                      <Skeleton key={i} className="h-20 w-full" />
                    ))}
                  </div>
                ) : events.length === 0 ? (
                  <div className="text-center py-12">
                    <CalendarPlus className={`w-16 h-16 mx-auto mb-4 ${config.color} opacity-50`} />
                    <h3 className="text-lg font-semibold text-slate-900 mb-2">No Events Yet</h3>
                    <p className="text-slate-500 max-w-md mx-auto">
                      {canManage ? "Create your first event to get started." : "No events have been scheduled yet."}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {events.map((event) => (
                      <div key={event.id} className="flex items-center gap-4 p-4 border rounded-lg">
                        <div className={`w-12 h-12 rounded-lg ${config.bgColor} flex items-center justify-center flex-shrink-0`}>
                          <Calendar className={`w-6 h-6 ${config.color}`} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <h4 className="font-medium">{event.title}</h4>
                          {event.description && (
                            <p className="text-sm text-slate-500 line-clamp-1">{event.description}</p>
                          )}
                          <p className="text-xs text-slate-400 mt-1">
                            {format(new Date(event.startDate), "PPP")}
                            {!event.allDay && ` at ${format(new Date(event.startDate), "p")}`}
                          </p>
                        </div>
                        {canManage && (
                          <Dialog open={eventToDelete === event.id} onOpenChange={(open) => !open && setEventToDelete(null)}>
                            <DialogTrigger asChild>
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => setEventToDelete(event.id)}
                                data-testid={`button-delete-event-${event.id}`}
                              >
                                <Trash2 className="w-4 h-4 text-slate-400" />
                              </Button>
                            </DialogTrigger>
                            <DialogContent>
                              <DialogHeader>
                                <DialogTitle>Delete Event</DialogTitle>
                                <DialogDescription>
                                  Are you sure you want to delete "{event.title}"? This action cannot be undone.
                                </DialogDescription>
                              </DialogHeader>
                              <DialogFooter>
                                <Button variant="outline" onClick={() => setEventToDelete(null)}>Cancel</Button>
                                <Button
                                  variant="destructive"
                                  onClick={() => deleteEventMutation.mutate(event.id)}
                                  disabled={deleteEventMutation.isPending}
                                  data-testid="button-confirm-delete-event"
                                >
                                  {deleteEventMutation.isPending ? "Deleting..." : "Delete"}
                                </Button>
                              </DialogFooter>
                            </DialogContent>
                          </Dialog>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="announcements" className="space-y-6">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-4 flex-wrap">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Megaphone className={`w-5 h-5 ${config.color}`} />
                    Announcements
                  </CardTitle>
                  <CardDescription>
                    Important updates for {config.title}
                  </CardDescription>
                </div>
                {canManage && (
                  <Dialog open={isAnnouncementOpen} onOpenChange={setIsAnnouncementOpen}>
                    <DialogTrigger asChild>
                      <Button size="sm" data-testid="button-add-announcement">
                        <Plus className="w-4 h-4 mr-2" /> Post Announcement
                      </Button>
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle>Post Announcement</DialogTitle>
                      </DialogHeader>
                      <Form {...announcementForm}>
                        <form onSubmit={announcementForm.handleSubmit((data) => createAnnouncementMutation.mutate(data))} className="space-y-4">
                          <FormField
                            control={announcementForm.control}
                            name="title"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Title</FormLabel>
                                <FormControl>
                                  <Input {...field} placeholder="Announcement title" data-testid="input-announcement-title" />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                          <FormField
                            control={announcementForm.control}
                            name="content"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Content</FormLabel>
                                <FormControl>
                                  <Textarea {...field} placeholder="Announcement content" rows={4} data-testid="input-announcement-content" />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                          <Button type="submit" className="w-full" disabled={createAnnouncementMutation.isPending} data-testid="button-submit-announcement">
                            {createAnnouncementMutation.isPending ? "Posting..." : "Post Announcement"}
                          </Button>
                        </form>
                      </Form>
                    </DialogContent>
                  </Dialog>
                )}
              </CardHeader>
              <CardContent>
                {isLoadingAnnouncements ? (
                  <div className="space-y-4">
                    {Array(3).fill(0).map((_, i) => (
                      <Skeleton key={i} className="h-24 w-full" />
                    ))}
                  </div>
                ) : announcements.length === 0 ? (
                  <div className="text-center py-12">
                    <Megaphone className={`w-16 h-16 mx-auto mb-4 ${config.color} opacity-50`} />
                    <h3 className="text-lg font-semibold text-slate-900 mb-2">No Announcements Yet</h3>
                    <p className="text-slate-500 max-w-md mx-auto">
                      {canManage ? "Post your first announcement to keep the group informed." : "No announcements have been posted yet."}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {announcements.map((announcement) => (
                      <div key={announcement.id} className={`p-4 border-l-4 ${config.bgColor.replace("bg-", "border-l-")} bg-white rounded-lg border`}>
                        <h4 className="font-medium">{announcement.title}</h4>
                        <p className="text-sm text-slate-600 mt-2 whitespace-pre-wrap">{announcement.content}</p>
                        <p className="text-xs text-slate-400 mt-2">
                          {announcement.createdAt && format(new Date(announcement.createdAt), "PPP 'at' p")}
                        </p>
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
