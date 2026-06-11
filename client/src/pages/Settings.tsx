import { Link } from "wouter";
import { Sidebar } from "@/components/Sidebar";
import { KappaSigChapterSearchButton } from "@/components/KappaSigChapterSearchButton";
import { useDistrict, useUpdateDistrict, useCreateDistrict, useDeleteDistrict, useDistrictSettings, useUpdateDistrictSettings } from "@/hooks/use-district";
import { useDistrict as useDistrictContext } from "@/contexts/DistrictContext";
import { useUsers, useUpdateUserRole } from "@/hooks/use-users";
import { useAllChapters } from "@/hooks/use-chapters";
import { useAllDistrictOfficers, useCreateDistrictOfficer, useUpdateDistrictOfficer, useDeleteDistrictOfficer } from "@/hooks/use-district-officers";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogClose } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { useState, useEffect } from "react";
import { Settings as SettingsIcon, Users, Building2, Crown, Shield, Plus, Pencil, Trash2, Phone, Mail, User, Calendar, MessageSquare, RefreshCw, CheckCircle, Search, AlertTriangle, XCircle, Video, Loader2, BadgeCheck, MapPin, Upload, Home, Check, X, ChevronDown, ChevronUp, Sparkles } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Checkbox } from "@/components/ui/checkbox";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { AiSourcesTab } from "@/components/AiSourcesTab";
import { formatPhoneNumber } from "@/lib/formatters";
import type { DistrictOfficer, OfficerPosition, Commission, CommissionMember } from "@shared/schema";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useOfficerPositions, useCreateOfficerPosition, useUpdateOfficerPosition, useDeleteOfficerPosition } from "@/hooks/use-officer-positions";
import { useAuth } from "@/hooks/use-auth";

function sortDistrictOfficers(officers: DistrictOfficer[], positionOrder: string[]): DistrictOfficer[] {
  return [...officers].sort((a, b) => {
    const aIndex = positionOrder.indexOf(a.position);
    const bIndex = positionOrder.indexOf(b.position);
    
    // First sort by position order (DGM first, then ADGM)
    if (aIndex !== bIndex) {
      if (aIndex !== -1 && bIndex !== -1) return aIndex - bIndex;
      if (aIndex !== -1) return -1;
      if (bIndex !== -1) return 1;
      return a.position.localeCompare(b.position);
    }
    
    // Within same position, sort alphabetically by name
    return a.name.localeCompare(b.name);
  });
}

export default function Settings() {
  const { data: district, isLoading: isLoadingDistrict } = useDistrict();
  const { districts } = useDistrictContext();
  const { data: users, isLoading: isLoadingUsers } = useUsers();
  const { data: chapters } = useAllChapters();
  const { data: districtOfficersList = [] } = useAllDistrictOfficers();
  const { data: portalSettings } = useDistrictSettings();
  const { mutateAsync: updatePortalSettings } = useUpdateDistrictSettings();
  const { mutateAsync: updateDistrict } = useUpdateDistrict();
  const { mutateAsync: createDistrict, isPending: isCreatingDistrict } = useCreateDistrict();
  const { mutateAsync: deleteDistrict } = useDeleteDistrict();
  const { mutateAsync: updateUserRole } = useUpdateUserRole();
  const { mutateAsync: createDistrictOfficer, isPending: isCreatingOfficer } = useCreateDistrictOfficer();
  const { mutateAsync: updateDistrictOfficer } = useUpdateDistrictOfficer();
  const { mutateAsync: deleteDistrictOfficer } = useDeleteDistrictOfficer();
  const { toast } = useToast();
  const { user } = useAuth();

  const [impersonateEmail, setImpersonateEmail] = useState("");
  const impersonateMutation = useMutation({
    mutationFn: async (email: string) => {
      const res = await fetch("/api/auth/impersonate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.message || "Failed to impersonate");
      }
      return res.json();
    },
    onSuccess: (data) => {
      toast({ title: "Impersonating", description: data.message });
      setImpersonateEmail("");
      window.location.reload();
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const isAdmin = (user as any)?.isSystemAdmin === true;
  const userAllRoles: string[] = (user as any)?.allRoles || [(user as any)?.officerRole].filter(Boolean);
  const userAllTypes: string[] = (user as any)?.allTypes || [(user as any)?.officerType].filter(Boolean);
  const isSEC = userAllTypes.includes("sec");
  const isDGM = userAllRoles.includes("DGM");
  const isCommissioner = userAllRoles.includes("COMM");

  // Commission management
  const { data: commissions = [], isLoading: isLoadingCommissions } = useQuery<Commission[]>({
    queryKey: ['/api/commissions'],
  });

  const [portalName, setPortalName] = useState("");
  const [districtName, setDistrictName] = useState("");
  const [districtCalendarUrl, setDistrictCalendarUrl] = useState("");
  const [selectedGoogleCalendarId, setSelectedGoogleCalendarId] = useState<string>("");
  const [isCheckingConnectivity, setIsCheckingConnectivity] = useState(false);
  const [connectivityResult, setConnectivityResult] = useState<{
    calendarId: string;
    hasAccess: boolean;
    accessRole?: string;
    summary?: string;
    error?: string;
  } | null>(null);
  const [isAddingDistrictOfficer, setIsAddingDistrictOfficer] = useState(false);
  const [newDistrictOfficer, setNewDistrictOfficer] = useState({ name: "", position: "", districtRole: "", phone: "", email: "", districtId: "", commissionId: "" });
  const [editingDistrictOfficer, setEditingDistrictOfficer] = useState<DistrictOfficer | null>(null);
  const [isProvisioningChapters, setIsProvisioningChapters] = useState(false);
  const [provisioningResult, setProvisioningResult] = useState<{
    message: string;
    summary: { calendarsCreated: number; calendarsReused: number; iCalUrlsSet: number; meetLinksCreated: number; errors: number };
    results: Array<{ chapterId: number; name: string; calendarCreated: boolean; calendarReused: boolean; iCalUrlSet: boolean; meetLinkCreated: boolean; error?: string }>;
  } | null>(null);
  const [provisioningLevel, setProvisioningLevel] = useState<string | null>(null);
  const [isProvisioningAllLeadership, setIsProvisioningAllLeadership] = useState(false);
  
  // District officer assignment state
  const [selectedDistrictUser, setSelectedDistrictUser] = useState<string>("");
  const [selectedDistrictRole, setSelectedDistrictRole] = useState<string>("");
  
  // Chapter officer assignment state (per chapter)
  const [chapterAssignments, setChapterAssignments] = useState<Record<number, { userId: string; role: string }>>({});

  // Officer Positions state
  const { data: officerPositions = [] } = useOfficerPositions();
  const { mutateAsync: createPosition, isPending: isCreatingPosition } = useCreateOfficerPosition();
  const { mutateAsync: updatePosition } = useUpdateOfficerPosition();
  const { mutateAsync: deletePosition } = useDeleteOfficerPosition();
  const [isAddingPosition, setIsAddingPosition] = useState(false);
  const [newPosition, setNewPosition] = useState({ code: "", name: "", type: "chapter", sortOrder: 0 });
  const [editingPosition, setEditingPosition] = useState<OfficerPosition | null>(null);

  // District management state
  const [isAddingDistrict, setIsAddingDistrict] = useState(false);
  const [newDistrictName, setNewDistrictName] = useState("");
  const [newDistrictSlug, setNewDistrictSlug] = useState("");
  const [expandedDistricts, setExpandedDistricts] = useState<Set<number>>(new Set());
  const [editingDistrictId, setEditingDistrictId] = useState<number | null>(null);
  const [editingDistrictName, setEditingDistrictName] = useState("");
  const [editingDistrictSlug, setEditingDistrictSlug] = useState("");
  const [editingDistrictCalendarUrl, setEditingDistrictCalendarUrl] = useState("");
  const [editingDistrictMeetingLink, setEditingDistrictMeetingLink] = useState("");
  const [recreatingDistrictId, setRecreatingDistrictId] = useState<number | null>(null);
  const [isReprovisioningAllDistricts, setIsReprovisioningAllDistricts] = useState(false);
  const [districtProvisioningResult, setDistrictProvisioningResult] = useState<{
    message: string;
    results: Array<{ districtId: number; name: string; success: boolean; error?: string }>;
  } | null>(null);

  // Derive officer role lists from database positions
  const districtOfficerRoles = officerPositions
    .filter(p => p.type === "district" && p.isActive)
    .map(p => ({ value: p.code, label: `${p.code} - ${p.name}` }));
  const secOfficerRoles = officerPositions
    .filter(p => p.type === "sec" && p.isActive)
    .map(p => ({ value: p.code, label: `${p.code} - ${p.name}` }));
  const chapterOfficerRoles = officerPositions
    .filter(p => p.type === "chapter" && p.isActive)
    .map(p => ({ value: p.code, label: `${p.code} - ${p.name}` }));
  const commissionerOfficerRoles = officerPositions
    .filter(p => p.type === "commissioner" && p.isActive)
    .map(p => ({ value: p.code, label: `${p.code} - ${p.name}` }));

  const dgmAllowedPositionCodes = ["ADGM", "AA", "AAA"];
  const commAllowedPositionCodes = ["DCOMM", "CMEM"];

  const allowedDistrictVolunteerRoles = (isAdmin || isSEC)
    ? districtOfficerRoles
    : isDGM
      ? officerPositions
          .filter(p => dgmAllowedPositionCodes.includes(p.code) && p.isActive)
          .map(p => ({ value: p.code, label: `${p.code} - ${p.name}` }))
      : [];

  const allowedCommissionerRoles = (isAdmin || isSEC)
    ? commissionerOfficerRoles
    : isCommissioner
      ? officerPositions
          .filter(p => commAllowedPositionCodes.includes(p.code) && p.isActive)
          .map(p => ({ value: p.code, label: `${p.code} - ${p.name}` }))
      : [];
  const districtPositionOrder = officerPositions
    .filter(p => p.type === "district")
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map(p => p.code);
  const secPositionOrder = officerPositions
    .filter(p => p.type === "sec")
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map(p => p.code);
  const secPositionCodes = new Set(secPositionOrder);
  const districtPositionCodes = new Set(districtPositionOrder);
  
  // Filter officers by type (district vs SEC)
  const districtOnlyOfficers = (districtOfficersList as DistrictOfficer[]).filter(o => districtPositionCodes.has(o.position));
  const secOnlyOfficers = (districtOfficersList as DistrictOfficer[]).filter(o => secPositionCodes.has(o.position));
  
  // SEC Officer management state
  const [isAddingSECOfficer, setIsAddingSECOfficer] = useState(false);
  const [newSECOfficer, setNewSECOfficer] = useState({ name: "", position: "", districtRole: "", phone: "", email: "" });
  const [editingSECOfficer, setEditingSECOfficer] = useState<DistrictOfficer | null>(null);
  
  // Commissioner management state
  const [isAddingCommissioner, setIsAddingCommissioner] = useState(false);
  const [newCommissioner, setNewCommissioner] = useState({ name: "", position: "", phone: "", email: "", commissionId: "" });

  // Commission management state
  const [isAddingCommission, setIsAddingCommission] = useState(false);
  const [newCommission, setNewCommission] = useState({ name: "", slug: "", description: "", meetingLink: "" });
  const [editingCommission, setEditingCommission] = useState<Commission | null>(null);
  const [isCreatingCommission, setIsCreatingCommission] = useState(false);
  
  // Commission member management state
  const [addingMemberToCommission, setAddingMemberToCommission] = useState<number | null>(null);
  const [newMemberOfficerId, setNewMemberOfficerId] = useState("");
  const [newMemberRole, setNewMemberRole] = useState("member");
  const [expandedCommissions, setExpandedCommissions] = useState<number[]>([]);
  const [commMemberMode, setCommMemberMode] = useState<"existing" | "new">("existing");
  const [newCommMember, setNewCommMember] = useState({ name: "", phone: "", email: "" });
  
  // DGM management state (for adding DGMs from SEC section)
  const [isAddingDGM, setIsAddingDGM] = useState(false);
  const [newDGM, setNewDGM] = useState({ name: "", position: "DGM", districtRole: "", phone: "", email: "", districtId: "" });

  // Fetch available Google Calendars - disabled by default to improve page load time
  // Enable when needed by setting enabled: true
  const { data: googleCalendars, isLoading: isLoadingCalendars, refetch: refetchCalendars } = useQuery<Array<{
    id: string;
    summary: string;
    description?: string;
    backgroundColor?: string;
    primary: boolean;
  }>>({
    queryKey: ["/api/google-calendars"],
    retry: false,
    enabled: false,
  });

  useEffect(() => {
    if (portalSettings?.name) {
      setPortalName(portalSettings.name);
    }
  }, [portalSettings]);

  useEffect(() => {
    if (district?.name) {
      setDistrictName(district.name);
    }
    if (district?.googleCalendarEmbedUrl) {
      setDistrictCalendarUrl(district.googleCalendarEmbedUrl);
    }
    if (district?.googleCalendarId) {
      setSelectedGoogleCalendarId(district.googleCalendarId);
    }
  }, [district]);

  const handleSavePortal = async () => {
    try {
      await updatePortalSettings({ name: portalName });
      toast({ title: "Saved", description: "Portal settings updated successfully." });
    } catch (e) {
      toast({ title: "Error", description: "Failed to update portal settings.", variant: "destructive" });
    }
  };

  const handleCheckConnectivity = async () => {
    if (!districtCalendarUrl) {
      toast({ title: "Error", description: "Please enter a calendar URL first.", variant: "destructive" });
      return;
    }
    
    setIsCheckingConnectivity(true);
    setConnectivityResult(null);
    
    try {
      const response = await fetch(`/api/google-calendars/check?embedUrl=${encodeURIComponent(districtCalendarUrl)}`);
      const result = await response.json();
      setConnectivityResult(result);
      
      if (result.hasAccess) {
        if (result.accessRole === 'owner' || result.accessRole === 'writer') {
          toast({ 
            title: "Write Access Confirmed", 
            description: `You have ${result.accessRole} access to "${result.summary || 'this calendar'}".` 
          });
          // Auto-select this calendar for syncing
          if (result.calendarId) {
            setSelectedGoogleCalendarId(result.calendarId);
          }
        } else {
          toast({ 
            title: "Read-Only Access", 
            description: `You have ${result.accessRole} access. You need writer or owner access to sync events.`,
            variant: "destructive"
          });
        }
      } else {
        toast({ 
          title: "No Access", 
          description: result.error || "The connected Google account cannot access this calendar.",
          variant: "destructive"
        });
      }
    } catch (error) {
      toast({ 
        title: "Error", 
        description: "Failed to check calendar connectivity.",
        variant: "destructive"
      });
    } finally {
      setIsCheckingConnectivity(false);
    }
  };

  const handleAssignDistrictOfficer = async () => {
    if (!selectedDistrictUser || !selectedDistrictRole) {
      toast({ title: "Error", description: "Please select both a user and a role.", variant: "destructive" });
      return;
    }
    try {
      await updateUserRole({ 
        id: Number(selectedDistrictUser), 
        officerRole: selectedDistrictRole, 
        chapterId: null,
        role: "admin"
      });
      toast({ title: "Updated", description: "District officer assigned." });
      setSelectedDistrictUser("");
      setSelectedDistrictRole("");
    } catch (e) {
      toast({ title: "Error", description: "Failed to assign role.", variant: "destructive" });
    }
  };

  const handleRemoveOfficerRole = async (userId: number) => {
    try {
      await updateUserRole({ id: userId, officerRole: null, chapterId: null });
      toast({ title: "Updated", description: "Officer role removed." });
    } catch (e) {
      toast({ title: "Error", description: "Failed to remove role.", variant: "destructive" });
    }
  };

  const handleAddDistrictOfficer = async () => {
    if (!newDistrictOfficer.name || !newDistrictOfficer.position || !newDistrictOfficer.districtId) {
      toast({ title: "Error", description: "District, name, and position are required.", variant: "destructive" });
      return;
    }
    try {
      const { commissionId, ...officerData } = newDistrictOfficer;
      const created: any = await createDistrictOfficer({
        ...officerData,
        districtId: parseInt(officerData.districtId),
      });
      if (commissionId && created?.id) {
        const positionMap: Record<string, string> = { COMM: "commissioner", DCOMM: "deputy_commissioner" };
        const commRole = positionMap[officerData.position] || "member";
        try {
          await apiRequest("POST", `/api/commissions/${commissionId}/members`, {
            districtOfficerId: created.id,
            role: commRole,
          });
          await queryClient.invalidateQueries({ queryKey: ['/api/commission-members/all'] });
        } catch {
          toast({ title: "Warning", description: "Volunteer created but could not be assigned to the commission.", variant: "destructive" });
        }
      }
      toast({ title: "Added", description: "District volunteer added successfully." });
      setNewDistrictOfficer({ name: "", position: "", districtRole: "", phone: "", email: "", districtId: "", commissionId: "" });
      setIsAddingDistrictOfficer(false);
    } catch {
      toast({ title: "Error", description: "Failed to add district volunteer.", variant: "destructive" });
    }
  };

  const handleUpdateDistrictOfficer = async () => {
    if (!editingDistrictOfficer) return;
    try {
      await updateDistrictOfficer({
        id: editingDistrictOfficer.id,
        name: editingDistrictOfficer.name,
        position: editingDistrictOfficer.position,
        additionalPositions: editingDistrictOfficer.additionalPositions || [],
        districtRole: editingDistrictOfficer.districtRole || undefined,
        phone: editingDistrictOfficer.phone || undefined,
        email: editingDistrictOfficer.email || undefined,
      });
      toast({ title: "Updated", description: "District officer updated successfully." });
      setEditingDistrictOfficer(null);
    } catch {
      toast({ title: "Error", description: "Failed to update district officer.", variant: "destructive" });
    }
  };

  const handleDeleteDistrictOfficer = async (id: number) => {
    try {
      await deleteDistrictOfficer(id);
      toast({ title: "Removed", description: "District officer removed successfully." });
    } catch {
      toast({ title: "Error", description: "Failed to remove district officer.", variant: "destructive" });
    }
  };

  // SEC Officer handlers (reuse district officer API since they're stored in same table)
  const handleAddSECOfficer = async () => {
    if (!newSECOfficer.name || !newSECOfficer.position) {
      toast({ title: "Error", description: "Name and position are required.", variant: "destructive" });
      return;
    }
    try {
      await createDistrictOfficer(newSECOfficer);
      toast({ title: "Added", description: "SEC officer added successfully." });
      setNewSECOfficer({ name: "", position: "", districtRole: "", phone: "", email: "" });
      setIsAddingSECOfficer(false);
    } catch {
      toast({ title: "Error", description: "Failed to add SEC officer.", variant: "destructive" });
    }
  };

  const handleAddDGM = async () => {
    if (!newDGM.name || !newDGM.position || !newDGM.districtId) {
      toast({ title: "Error", description: "Name, position, and district are required.", variant: "destructive" });
      return;
    }
    try {
      await createDistrictOfficer({
        name: newDGM.name,
        position: newDGM.position,
        districtRole: newDGM.districtRole,
        phone: newDGM.phone,
        email: newDGM.email,
        districtId: newDGM.districtId,
      });
      toast({ title: "Added", description: "DGM/ADGM added successfully." });
      setNewDGM({ name: "", position: "DGM", districtRole: "", phone: "", email: "", districtId: "" });
      setIsAddingDGM(false);
    } catch {
      toast({ title: "Error", description: "Failed to add DGM/ADGM.", variant: "destructive" });
    }
  };

  const handleAddCommissioner = async () => {
    if (!newCommissioner.name || !newCommissioner.position || !newCommissioner.commissionId) {
      toast({ title: "Error", description: "Name, position, and commission are required.", variant: "destructive" });
      return;
    }
    try {
      const created: any = await createDistrictOfficer({
        name: newCommissioner.name,
        position: newCommissioner.position,
        phone: newCommissioner.phone,
        email: newCommissioner.email,
      });
      if (newCommissioner.commissionId && created?.id) {
        const commRole = newCommissioner.position === "COMM" ? "commissioner" : newCommissioner.position === "DCOMM" ? "deputy_commissioner" : "member";
        try {
          await apiRequest("POST", `/api/commissions/${newCommissioner.commissionId}/members`, {
            districtOfficerId: created.id,
            role: commRole,
          });
          await queryClient.invalidateQueries({ queryKey: ['/api/commission-members/all'] });
        } catch {
          toast({ title: "Warning", description: "Commissioner created but could not be assigned to the commission.", variant: "destructive" });
        }
      }
      toast({ title: "Added", description: "Commissioner added successfully." });
      setNewCommissioner({ name: "", position: "", phone: "", email: "", commissionId: "" });
      setIsAddingCommissioner(false);
    } catch {
      toast({ title: "Error", description: "Failed to add Commissioner.", variant: "destructive" });
    }
  };

  // Commission handlers
  const handleAddCommission = async () => {
    if (!newCommission.name || !newCommission.slug) {
      toast({ title: "Error", description: "Name and slug are required.", variant: "destructive" });
      return;
    }
    setIsCreatingCommission(true);
    try {
      await apiRequest("POST", "/api/commissions", newCommission);
      await queryClient.invalidateQueries({ queryKey: ['/api/commissions'] });
      toast({ title: "Created", description: "Commission created successfully." });
      setNewCommission({ name: "", slug: "", description: "", meetingLink: "" });
      setIsAddingCommission(false);
    } catch {
      toast({ title: "Error", description: "Failed to create commission.", variant: "destructive" });
    } finally {
      setIsCreatingCommission(false);
    }
  };

  const handleUpdateCommission = async () => {
    if (!editingCommission) return;
    try {
      await apiRequest("PUT", `/api/commissions/${editingCommission.id}`, {
        name: editingCommission.name,
        slug: editingCommission.slug,
        description: editingCommission.description,
        meetingLink: editingCommission.meetingLink,
      });
      await queryClient.invalidateQueries({ queryKey: ['/api/commissions'] });
      toast({ title: "Updated", description: "Commission updated successfully." });
      setEditingCommission(null);
    } catch {
      toast({ title: "Error", description: "Failed to update commission.", variant: "destructive" });
    }
  };

  const handleDeleteCommission = async (id: number) => {
    try {
      await apiRequest("DELETE", `/api/commissions/${id}`);
      await queryClient.invalidateQueries({ queryKey: ['/api/commissions'] });
      toast({ title: "Deleted", description: "Commission deleted successfully." });
    } catch {
      toast({ title: "Error", description: "Failed to delete commission.", variant: "destructive" });
    }
  };

  // Commission members data
  const { data: allCommissionMembers = [] } = useQuery<CommissionMember[]>({
    queryKey: ['/api/commission-members/all'],
  });

  const getMembersForCommission = (commissionId: number) => {
    return allCommissionMembers.filter(m => m.commissionId === commissionId);
  };

  const getOfficerName = (officerId: number) => {
    const officer = (districtOfficersList as DistrictOfficer[]).find(o => o.id === officerId);
    return officer?.name || `Officer #${officerId}`;
  };

  const getOfficerDetails = (officerId: number) => {
    return (districtOfficersList as DistrictOfficer[]).find(o => o.id === officerId);
  };

  const getRoleLabel = (role: string) => {
    switch (role) {
      case "commissioner": return "Commissioner";
      case "deputy_commissioner": return "Deputy Commissioner";
      case "member": return "Commission Member";
      default: return role;
    }
  };

  const getRoleBadgeVariant = (role: string) => {
    switch (role) {
      case "commissioner": return "bg-amber-100 text-amber-700";
      case "deputy_commissioner": return "bg-blue-100 text-blue-700";
      case "member": return "bg-slate-100 text-slate-700";
      default: return "bg-slate-100 text-slate-700";
    }
  };

  const handleAddCommissionMember = async (commissionId: number) => {
    if (commMemberMode === "existing") {
      if (!newMemberOfficerId || !newMemberRole) {
        toast({ title: "Error", description: "Please select a person and role.", variant: "destructive" });
        return;
      }
      try {
        await apiRequest("POST", `/api/commissions/${commissionId}/members`, {
          districtOfficerId: parseInt(newMemberOfficerId),
          role: newMemberRole,
        });
        await queryClient.invalidateQueries({ queryKey: ['/api/commission-members/all'] });
        toast({ title: "Added", description: "Member assigned to commission." });
        setAddingMemberToCommission(null);
        setNewMemberOfficerId("");
        setNewMemberRole("member");
      } catch {
        toast({ title: "Error", description: "Failed to add member to commission.", variant: "destructive" });
      }
    } else {
      if (!newCommMember.name || !newMemberRole) {
        toast({ title: "Error", description: "Name and role are required.", variant: "destructive" });
        return;
      }
      try {
        const positionMap: Record<string, string> = { commissioner: "COMM", deputy_commissioner: "DCOMM", member: "CMEM" };
        const created: any = await createDistrictOfficer({
          name: newCommMember.name,
          position: positionMap[newMemberRole] || "CMEM",
          phone: newCommMember.phone,
          email: newCommMember.email,
        });
        if (created?.id) {
          await apiRequest("POST", `/api/commissions/${commissionId}/members`, {
            districtOfficerId: created.id,
            role: newMemberRole,
          });
          await queryClient.invalidateQueries({ queryKey: ['/api/commission-members/all'] });
        }
        toast({ title: "Added", description: "New volunteer created and assigned to commission." });
        setAddingMemberToCommission(null);
        setNewCommMember({ name: "", phone: "", email: "" });
        setNewMemberRole("member");
        setCommMemberMode("existing");
      } catch {
        toast({ title: "Error", description: "Failed to create and add member.", variant: "destructive" });
      }
    }
  };

  const handleRemoveCommissionMember = async (membershipId: number) => {
    try {
      await apiRequest("DELETE", `/api/commission-members/${membershipId}`);
      await queryClient.invalidateQueries({ queryKey: ['/api/commission-members/all'] });
      toast({ title: "Removed", description: "Member removed from commission." });
    } catch {
      toast({ title: "Error", description: "Failed to remove member.", variant: "destructive" });
    }
  };

  const handleUpdateCommissionMemberRole = async (membershipId: number, newRole: string) => {
    try {
      await apiRequest("PUT", `/api/commission-members/${membershipId}`, { role: newRole });
      await queryClient.invalidateQueries({ queryKey: ['/api/commission-members/all'] });
      toast({ title: "Updated", description: "Member role updated." });
    } catch {
      toast({ title: "Error", description: "Failed to update member role.", variant: "destructive" });
    }
  };

  const toggleCommissionExpanded = (id: number) => {
    setExpandedCommissions(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  };

  const handleUpdateSECOfficer = async () => {
    if (!editingSECOfficer) return;
    try {
      await updateDistrictOfficer({
        id: editingSECOfficer.id,
        name: editingSECOfficer.name,
        position: editingSECOfficer.position,
        districtRole: editingSECOfficer.districtRole || undefined,
        phone: editingSECOfficer.phone || undefined,
        email: editingSECOfficer.email || undefined,
      });
      toast({ title: "Updated", description: "SEC officer updated successfully." });
      setEditingSECOfficer(null);
    } catch {
      toast({ title: "Error", description: "Failed to update SEC officer.", variant: "destructive" });
    }
  };

  const handleDeleteSECOfficer = async (id: number) => {
    try {
      await deleteDistrictOfficer(id);
      toast({ title: "Removed", description: "SEC officer removed successfully." });
    } catch {
      toast({ title: "Error", description: "Failed to remove SEC officer.", variant: "destructive" });
    }
  };

  const handleProvisionAllLeadership = async () => {
    setIsProvisioningAllLeadership(true);
    
    try {
      const response = await apiRequest("POST", "/api/leadership/provision-all", {});
      const result = await response.json();
      
      // Invalidate portal settings cache to refresh
      queryClient.invalidateQueries({ queryKey: ["/api/district"] });
      
      toast({ 
        title: "Leadership Resources Created", 
        description: `Created ${result.summary.created} calendars and meeting rooms.`
      });
    } catch (error) {
      toast({ 
        title: "Error", 
        description: "Failed to create leadership resources. Please try again.",
        variant: "destructive"
      });
    } finally {
      setIsProvisioningAllLeadership(false);
    }
  };

  const handleProvisionLeadership = async (level: 'portal' | 'sec' | 'commissioner' | 'districtLeadership') => {
    setProvisioningLevel(level);
    
    try {
      const response = await apiRequest("POST", "/api/leadership/provision", { level });
      const result = await response.json();
      
      // Invalidate portal settings cache to refresh
      queryClient.invalidateQueries({ queryKey: ["/api/district"] });
      
      const levelNames = {
        portal: "General Fraternity",
        sec: "SEC",
        commissioner: "Commissioner",
        districtLeadership: "District Leadership"
      };
      
      toast({ 
        title: `${levelNames[level]} Resources Created`, 
        description: `Calendar and meeting room have been created for ${levelNames[level]}.`
      });
    } catch (error) {
      toast({ 
        title: "Error", 
        description: "Failed to create leadership resources. Please try again.",
        variant: "destructive"
      });
    } finally {
      setProvisioningLevel(null);
    }
  };

  const handleProvisionChapters = async (forceRecreate = false) => {
    setIsProvisioningChapters(true);
    setProvisioningResult(null);
    
    try {
      const response = await apiRequest("POST", "/api/chapters/provision-google-resources", { forceRecreate });
      const result = await response.json();
      setProvisioningResult(result);
      
      // Invalidate chapters cache to refresh the list
      queryClient.invalidateQueries({ queryKey: ["/api/chapters"] });
      
      if (result.summary.errors === 0) {
        toast({ 
          title: "Provisioning Complete", 
          description: `Created ${result.summary.calendarsCreated} calendars, reused ${result.summary.calendarsReused}, set ${result.summary.iCalUrlsSet} iCal URLs.` 
        });
      } else {
        toast({ 
          title: "Provisioning Complete with Errors", 
          description: `${result.summary.errors} chapters had errors. Check the results below.`,
          variant: "destructive"
        });
      }
    } catch (error) {
      toast({ 
        title: "Error", 
        description: "Failed to provision Google resources.",
        variant: "destructive"
      });
    } finally {
      setIsProvisioningChapters(false);
    }
  };

  const handleAssignChapterOfficer = async (chapterId: number) => {
    const assignment = chapterAssignments[chapterId];
    if (!assignment?.userId || !assignment?.role) {
      toast({ title: "Error", description: "Please select both a user and a role.", variant: "destructive" });
      return;
    }
    try {
      await updateUserRole({ 
        id: Number(assignment.userId), 
        officerRole: assignment.role, 
        chapterId: chapterId,
        role: "chapter_lead"
      });
      toast({ title: "Updated", description: "Chapter officer assigned." });
      setChapterAssignments(prev => ({ ...prev, [chapterId]: { userId: "", role: "" } }));
    } catch (e) {
      toast({ title: "Error", description: "Failed to assign role.", variant: "destructive" });
    }
  };

  const districtOfficers = users?.filter(u => u.officerRole && ["DGM", "ADGM"].includes(u.officerRole)) || [];
  const availableUsersForDistrict = users?.filter(u => !u.officerRole) || [];

  // District management handlers
  const generateSlug = (name: string) => {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  };

  const handleCreateDistrict = async () => {
    if (!newDistrictName.trim()) {
      toast({ title: "Error", description: "District name is required.", variant: "destructive" });
      return;
    }
    const slug = newDistrictSlug.trim() || generateSlug(newDistrictName);
    try {
      await createDistrict({ name: newDistrictName.trim(), slug });
      toast({ title: "Created", description: "District created successfully." });
      setNewDistrictName("");
      setNewDistrictSlug("");
      setIsAddingDistrict(false);
    } catch {
      toast({ title: "Error", description: "Failed to create district.", variant: "destructive" });
    }
  };

  const handleUpdateDistrictInfo = async () => {
    if (!editingDistrictId || !editingDistrictName.trim()) {
      toast({ title: "Error", description: "District name is required.", variant: "destructive" });
      return;
    }
    try {
      await updateDistrict({ 
        id: editingDistrictId, 
        data: { 
          name: editingDistrictName.trim(), 
          slug: editingDistrictSlug.trim() || generateSlug(editingDistrictName),
          googleCalendarEmbedUrl: editingDistrictCalendarUrl.trim() || undefined,
          meetingLink: editingDistrictMeetingLink.trim() || undefined,
        } 
      });
      toast({ title: "Updated", description: "District updated successfully." });
      setEditingDistrictId(null);
      setEditingDistrictName("");
      setEditingDistrictSlug("");
      setEditingDistrictCalendarUrl("");
      setEditingDistrictMeetingLink("");
    } catch {
      toast({ title: "Error", description: "Failed to update district.", variant: "destructive" });
    }
  };

  const handleDeleteDistrict = async (id: number) => {
    const districtToDelete = districts.find(d => d.id === id);
    const chapterCount = chapters?.filter(c => c.districtId === id).length || 0;
    if (chapterCount > 0) {
      toast({ 
        title: "Cannot Delete", 
        description: `${districtToDelete?.name} has ${chapterCount} chapter(s). Remove all chapters first.`, 
        variant: "destructive" 
      });
      return;
    }
    try {
      await deleteDistrict(id);
      toast({ title: "Deleted", description: "District deleted successfully." });
    } catch {
      toast({ title: "Error", description: "Failed to delete district.", variant: "destructive" });
    }
  };

  const handleRecreateDistrictCalendar = async (districtId: number, districtName: string) => {
    if (!confirm(`This will delete the existing calendar for "${districtName}" and create a new one. Continue?`)) {
      return;
    }
    
    setRecreatingDistrictId(districtId);
    try {
      const res = await fetch(`/api/districts/${districtId}/recreate-calendar`, {
        method: "POST",
        credentials: "include",
      });
      
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.message || "Failed to recreate calendar");
      }
      
      toast({ title: "Success", description: `Calendar recreated for ${districtName}` });
      queryClient.invalidateQueries({ queryKey: ["/api/districts"] });
    } catch (error: any) {
      toast({ 
        title: "Error", 
        description: error.message || "Failed to recreate calendar", 
        variant: "destructive" 
      });
    } finally {
      setRecreatingDistrictId(null);
    }
  };

  const handleReprovisionAllDistrictCalendars = async (forceRecreate: boolean = false) => {
    const action = forceRecreate ? "recreate" : "provision";
    if (!confirm(`This will ${forceRecreate ? 'delete and recreate' : 'create missing'} Google Calendars for all districts. Continue?`)) {
      return;
    }
    
    setIsReprovisioningAllDistricts(true);
    setDistrictProvisioningResult(null);
    
    const results: Array<{ districtId: number; name: string; success: boolean; error?: string }> = [];
    
    try {
      for (const dist of districts) {
        // Skip if already has calendar and not force recreating
        if ((dist as any).googleCalendarId && !forceRecreate) {
          results.push({ districtId: dist.id, name: dist.name, success: true });
          continue;
        }
        
        try {
          const res = await fetch(`/api/districts/${dist.id}/recreate-calendar`, {
            method: "POST",
            credentials: "include",
          });
          
          if (!res.ok) {
            const data = await res.json();
            results.push({ districtId: dist.id, name: dist.name, success: false, error: data.message || "Failed" });
          } else {
            results.push({ districtId: dist.id, name: dist.name, success: true });
          }
        } catch (error: any) {
          results.push({ districtId: dist.id, name: dist.name, success: false, error: error.message });
        }
      }
      
      const successCount = results.filter(r => r.success).length;
      const errorCount = results.filter(r => !r.success).length;
      
      setDistrictProvisioningResult({
        message: `${forceRecreate ? 'Recreated' : 'Provisioned'} ${successCount} district calendars${errorCount > 0 ? `, ${errorCount} errors` : ''}`,
        results,
      });
      
      toast({ 
        title: "Complete", 
        description: `${successCount} calendars ${forceRecreate ? 'recreated' : 'provisioned'}${errorCount > 0 ? `, ${errorCount} failed` : ''}` 
      });
      
      queryClient.invalidateQueries({ queryKey: ["/api/districts"] });
    } catch (error: any) {
      toast({ 
        title: "Error", 
        description: error.message || "Failed to provision district calendars", 
        variant: "destructive" 
      });
    } finally {
      setIsReprovisioningAllDistricts(false);
    }
  };

  const startEditingDistrict = (d: { id: number; name: string; slug?: string | null; googleCalendarEmbedUrl?: string | null; meetingLink?: string | null }) => {
    setEditingDistrictId(d.id);
    setEditingDistrictName(d.name);
    setEditingDistrictSlug(d.slug || "");
    setEditingDistrictCalendarUrl(d.googleCalendarEmbedUrl || "");
    setEditingDistrictMeetingLink(d.meetingLink || "");
  };

  return (
    <div className="flex min-h-screen bg-slate-50/50">
      <Sidebar />
      
      <main className="flex-1 md:ml-64 p-4 md:p-8 space-y-8">
        <div className="flex items-center gap-3 mb-8">
          <div className="bg-indigo-100 p-3 rounded-xl">
            <SettingsIcon className="w-6 h-6 text-indigo-600" />
          </div>
          <div>
            <h1 className="text-3xl font-display font-bold text-slate-900">Portal Settings</h1>
            <p className="text-slate-500">Manage portal information and officer assignments</p>
          </div>
        </div>

        {isAdmin && (
          <Card className="border-amber-200 bg-amber-50/50 dark:bg-amber-950/20 dark:border-amber-800">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-amber-700 dark:text-amber-400">
                <Shield className="w-5 h-5" />
                Impersonate User
              </CardTitle>
              <CardDescription>
                Test the portal as another user to verify security and visibility. Enter their email address to view the portal from their perspective.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (impersonateEmail.trim()) {
                    impersonateMutation.mutate(impersonateEmail.trim());
                  }
                }}
                className="flex gap-3 items-end flex-wrap"
              >
                <div className="flex-1 min-w-[250px] space-y-2">
                  <Label htmlFor="impersonate-email">Email Address</Label>
                  <Input
                    id="impersonate-email"
                    type="email"
                    placeholder="officer@example.com"
                    value={impersonateEmail}
                    onChange={(e) => setImpersonateEmail(e.target.value)}
                    data-testid="input-impersonate-email"
                  />
                </div>
                <Button
                  type="submit"
                  disabled={!impersonateEmail.trim() || impersonateMutation.isPending}
                  className="bg-amber-600 hover:bg-amber-700 text-white"
                  data-testid="button-impersonate"
                >
                  {impersonateMutation.isPending ? (
                    <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Impersonating...</>
                  ) : (
                    <><User className="w-4 h-4 mr-2" /> Impersonate</>
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>
        )}

        <Tabs defaultValue="general" className="space-y-6">
          <TabsList className="bg-white border border-slate-200 p-1 rounded-xl shadow-sm flex-wrap h-auto">
            <TabsTrigger value="general" className="data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-600 rounded-lg">
              <Building2 className="w-4 h-4 mr-2" /> General
            </TabsTrigger>
            {(isAdmin || isSEC) && (
              <TabsTrigger value="sec-officers" className="data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-600 rounded-lg">
                <Shield className="w-4 h-4 mr-2" /> SEC Officers
              </TabsTrigger>
            )}
            {(isAdmin || isSEC || isCommissioner) && (
              <TabsTrigger value="commissions" className="data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-600 rounded-lg">
                <Crown className="w-4 h-4 mr-2" /> Manage Commissions
              </TabsTrigger>
            )}
            <TabsTrigger value="districts" className="data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-600 rounded-lg">
              <MapPin className="w-4 h-4 mr-2" /> Manage Districts
            </TabsTrigger>
            <Link href="/manage-chapters">
              <div className="inline-flex items-center justify-center whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium ring-offset-background transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 hover:bg-indigo-50 hover:text-indigo-600 cursor-pointer">
                <Users className="w-4 h-4 mr-2" /> Manage Chapters
              </div>
            </Link>
            <TabsTrigger value="positions" className="data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-600 rounded-lg">
              <BadgeCheck className="w-4 h-4 mr-2" /> Officer Positions
            </TabsTrigger>
            <TabsTrigger value="provision" className="data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-600 rounded-lg">
              <RefreshCw className="w-4 h-4 mr-2" /> Provision
            </TabsTrigger>
            {isAdmin && (
              <TabsTrigger value="system-admins" className="data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-600 rounded-lg">
                <Shield className="w-4 h-4 mr-2" /> System Admins
              </TabsTrigger>
            )}
            {isAdmin && (
              <TabsTrigger value="data-cleanup" className="data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-600 rounded-lg">
                <Shield className="w-4 h-4 mr-2" /> Data Cleanup
              </TabsTrigger>
            )}
            {isAdmin && (
              <TabsTrigger value="ai-sources" className="data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-600 rounded-lg" data-testid="tab-ai-sources">
                <Sparkles className="w-4 h-4 mr-2" /> AI Knowledge Base
              </TabsTrigger>
            )}
          </TabsList>

          <TabsContent value="general">
            <Card>
              <CardHeader>
                <CardTitle>Portal Information</CardTitle>
                <CardDescription>Update the portal name displayed across the application</CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="space-y-2">
                  <Label htmlFor="portalName">Portal Name</Label>
                  <Input
                    id="portalName"
                    value={portalName}
                    onChange={(e) => setPortalName(e.target.value)}
                    placeholder="Enter portal name"
                    data-testid="input-portal-name"
                  />
                  <p className="text-sm text-slate-500">
                    This name appears in the header and throughout the portal. Individual district settings (calendar, meeting links) can be configured in the Manage Districts tab.
                  </p>
                </div>
                
                <Button onClick={handleSavePortal} data-testid="button-save-portal">
                  Save Portal Name
                </Button>
              </CardContent>
            </Card>

            <KappaSigLoginCard />

            <Card className="mt-6">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Video className="w-5 h-5 text-indigo-500" />
                  Leadership Resources Status
                </CardTitle>
                <CardDescription>
                  Quick overview of SEC, Commissioner, and District Leadership resources
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between p-3 bg-slate-50 rounded-lg">
                    <div className="flex items-center gap-2">
                      <Shield className="w-4 h-4 text-indigo-600" />
                      <span className="font-medium">SEC</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {portalSettings?.googleCalendarId ? (
                        <Badge variant="secondary"><Calendar className="w-3 h-3 mr-1" /> Calendar</Badge>
                      ) : (
                        <Badge variant="outline" className="text-amber-600 border-amber-200">No Calendar</Badge>
                      )}
                      {portalSettings?.meetingLink ? (
                        <Badge variant="secondary"><Video className="w-3 h-3 mr-1" /> Meet</Badge>
                      ) : (
                        <Badge variant="outline" className="text-amber-600 border-amber-200">No Meet</Badge>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-between p-3 bg-slate-50 rounded-lg">
                    <div className="flex items-center gap-2">
                      <Crown className="w-4 h-4 text-purple-600" />
                      <span className="font-medium">Commissioners</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {(portalSettings as any)?.commissionerCalendarId ? (
                        <Badge variant="secondary"><Calendar className="w-3 h-3 mr-1" /> Calendar</Badge>
                      ) : (
                        <Badge variant="outline" className="text-amber-600 border-amber-200">No Calendar</Badge>
                      )}
                      {(portalSettings as any)?.commissionerMeetingLink ? (
                        <Badge variant="secondary"><Video className="w-3 h-3 mr-1" /> Meet</Badge>
                      ) : (
                        <Badge variant="outline" className="text-amber-600 border-amber-200">No Meet</Badge>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-between p-3 bg-slate-50 rounded-lg">
                    <div className="flex items-center gap-2">
                      <Users className="w-4 h-4 text-emerald-600" />
                      <span className="font-medium">District Leadership</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {(portalSettings as any)?.districtLeadershipCalendarId ? (
                        <Badge variant="secondary"><Calendar className="w-3 h-3 mr-1" /> Calendar</Badge>
                      ) : (
                        <Badge variant="outline" className="text-amber-600 border-amber-200">No Calendar</Badge>
                      )}
                      {(portalSettings as any)?.districtLeadershipMeetingLink ? (
                        <Badge variant="secondary"><Video className="w-3 h-3 mr-1" /> Meet</Badge>
                      ) : (
                        <Badge variant="outline" className="text-amber-600 border-amber-200">No Meet</Badge>
                      )}
                    </div>
                  </div>
                </div>
                <p className="text-sm text-slate-500">
                  To create or manage leadership calendars and meeting rooms, go to the Provision tab.
                </p>
              </CardContent>
            </Card>
            
          </TabsContent>


          <TabsContent value="sec-officers">
            <Card className="overflow-visible">
              <CardHeader className="flex flex-row items-center justify-between gap-4 flex-wrap space-y-0">
                <div className="min-w-0">
                  <CardTitle className="flex items-center gap-2">
                    <Shield className="w-5 h-5 text-indigo-500" />
                    SEC Officers
                  </CardTitle>
                  <CardDescription>
                    Scholarship, Education & Counseling officers (WGM, WGP, WGMC, WGS, WGT, COMM, DC, CM)
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  {(isAdmin || isSEC) && (
                  <Dialog open={isAddingSECOfficer} onOpenChange={setIsAddingSECOfficer}>
                    <DialogTrigger asChild>
                      <Button data-testid="button-add-sec-officer">
                        <Plus className="w-4 h-4 mr-2" /> Add SEC Officer
                      </Button>
                    </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Add SEC Officer</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-4 py-4">
                      <div className="space-y-2">
                        <Label>Name</Label>
                        <Input
                          value={newSECOfficer.name}
                          onChange={(e) => setNewSECOfficer(prev => ({ ...prev, name: e.target.value }))}
                          placeholder="Officer name"
                          data-testid="input-new-sec-officer-name"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>Position</Label>
                        <Select
                          value={newSECOfficer.position}
                          onValueChange={(val) => setNewSECOfficer(prev => ({ ...prev, position: val }))}
                        >
                          <SelectTrigger data-testid="select-new-sec-officer-position">
                            <SelectValue placeholder="Select position" />
                          </SelectTrigger>
                          <SelectContent>
                            {secOfficerRoles.map(role => (
                              <SelectItem key={role.value} value={role.value}>{role.label}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <Label>Phone</Label>
                        <Input
                          value={newSECOfficer.phone}
                          onChange={(e) => setNewSECOfficer(prev => ({ ...prev, phone: e.target.value }))}
                          placeholder="Phone number"
                          data-testid="input-new-sec-officer-phone"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>Email</Label>
                        <Input
                          type="email"
                          value={newSECOfficer.email}
                          onChange={(e) => setNewSECOfficer(prev => ({ ...prev, email: e.target.value }))}
                          placeholder="Email address"
                          data-testid="input-new-sec-officer-email"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>Role Description</Label>
                        <Input
                          value={newSECOfficer.districtRole}
                          onChange={(e) => setNewSECOfficer(prev => ({ ...prev, districtRole: e.target.value }))}
                          placeholder="e.g. Scholarship Chairman, Ritual Advisor"
                          data-testid="input-new-sec-officer-role"
                        />
                      </div>
                    </div>
                    <DialogFooter>
                      <DialogClose asChild>
                        <Button variant="outline">Cancel</Button>
                      </DialogClose>
                      <Button onClick={handleAddSECOfficer} disabled={isCreatingOfficer} data-testid="button-save-new-sec-officer">
                        Add Officer
                      </Button>
                    </DialogFooter>
                  </DialogContent>
                  </Dialog>
                  )}
                  {(isAdmin || isSEC) && (
                  <Dialog open={isAddingDGM} onOpenChange={setIsAddingDGM}>
                    <DialogTrigger asChild>
                      <Button variant="outline" data-testid="button-add-dgm">
                        <Plus className="w-4 h-4 mr-2" /> Add DGM
                      </Button>
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle>Add DGM/ADGM</DialogTitle>
                      </DialogHeader>
                      <div className="space-y-4 py-4">
                        <div className="space-y-2">
                          <Label>District *</Label>
                          <Select
                            value={newDGM.districtId}
                            onValueChange={(val) => setNewDGM(prev => ({ ...prev, districtId: val }))}
                          >
                            <SelectTrigger data-testid="select-new-dgm-district">
                              <SelectValue placeholder="Select district" />
                            </SelectTrigger>
                            <SelectContent>
                              {districts.map(d => (
                                <SelectItem key={d.id} value={d.id.toString()}>{d.name}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-2">
                          <Label>Name *</Label>
                          <Input
                            value={newDGM.name}
                            onChange={(e) => setNewDGM(prev => ({ ...prev, name: e.target.value }))}
                            placeholder="Officer name"
                            data-testid="input-new-dgm-name"
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>Position *</Label>
                          <Select
                            value={newDGM.position}
                            onValueChange={(val) => setNewDGM(prev => ({ ...prev, position: val }))}
                          >
                            <SelectTrigger data-testid="select-new-dgm-position">
                              <SelectValue placeholder="Select position" />
                            </SelectTrigger>
                            <SelectContent>
                              {districtOfficerRoles.map(role => (
                                <SelectItem key={role.value} value={role.value}>{role.label}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-2">
                          <Label>Phone</Label>
                          <Input
                            value={newDGM.phone}
                            onChange={(e) => setNewDGM(prev => ({ ...prev, phone: e.target.value }))}
                            placeholder="Phone number"
                            data-testid="input-new-dgm-phone"
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>Email</Label>
                          <Input
                            type="email"
                            value={newDGM.email}
                            onChange={(e) => setNewDGM(prev => ({ ...prev, email: e.target.value }))}
                            placeholder="Email address"
                            data-testid="input-new-dgm-email"
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>Role Description</Label>
                          <Input
                            value={newDGM.districtRole}
                            onChange={(e) => setNewDGM(prev => ({ ...prev, districtRole: e.target.value }))}
                            placeholder="e.g. Chapter Advisor"
                            data-testid="input-new-dgm-role"
                          />
                        </div>
                      </div>
                      <DialogFooter>
                        <DialogClose asChild>
                          <Button variant="outline">Cancel</Button>
                        </DialogClose>
                        <Button onClick={handleAddDGM} disabled={isCreatingOfficer} data-testid="button-save-new-dgm">
                          Add DGM
                        </Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                  )}
                </div>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {secOnlyOfficers.length > 0 ? (
                    <div className="grid gap-3">
                      {sortDistrictOfficers(secOnlyOfficers, secPositionOrder).map((officer: DistrictOfficer) => {
                        const nameParts = officer.name.trim().split(/\s+/);
                        const initials = nameParts.length >= 2
                          ? (nameParts[0][0] + nameParts[nameParts.length - 1][0]).toUpperCase()
                          : officer.name.substring(0, 2).toUpperCase();
                        return (
                        <div key={officer.id} className="flex items-center justify-between p-4 bg-slate-50 rounded-xl border">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-indigo-500 to-purple-500 flex items-center justify-center text-white font-bold">
                              {initials}
                            </div>
                            <div>
                              <p className="font-medium">{officer.name}</p>
                              <div className="flex flex-wrap items-center gap-2 mt-1">
                                <Badge variant="secondary">
                                  {secOfficerRoles.find(r => r.value === officer.position)?.label || officer.position}
                                </Badge>
                                {officer.districtRole && (
                                  <Badge variant="outline">{officer.districtRole}</Badge>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-3 mt-2 text-sm text-slate-500">
                                {officer.phone && (
                                  <a href={`tel:${officer.phone.replace(/\D/g, '')}`} className="flex items-center gap-1 hover:text-foreground">
                                    <Phone className="w-3 h-3" /> {formatPhoneNumber(officer.phone)}
                                  </a>
                                )}
                                {officer.email && (
                                  <a href={`mailto:${officer.email}`} className="flex items-center gap-1 hover:text-foreground">
                                    <Mail className="w-3 h-3" /> {officer.email}
                                  </a>
                                )}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <Dialog open={editingSECOfficer?.id === officer.id} onOpenChange={(open) => !open && setEditingSECOfficer(null)}>
                              <DialogTrigger asChild>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  onClick={() => setEditingSECOfficer(officer)}
                                  data-testid={`button-edit-sec-officer-${officer.id}`}
                                >
                                  <Pencil className="w-4 h-4" />
                                </Button>
                              </DialogTrigger>
                              <DialogContent>
                                <DialogHeader>
                                  <DialogTitle>Edit SEC Officer</DialogTitle>
                                </DialogHeader>
                                {editingSECOfficer && (
                                  <div className="space-y-4 py-4">
                                    <div className="space-y-2">
                                      <Label>Name</Label>
                                      <Input
                                        value={editingSECOfficer.name}
                                        onChange={(e) => setEditingSECOfficer(prev => prev ? { ...prev, name: e.target.value } : null)}
                                        data-testid="input-edit-sec-officer-name"
                                      />
                                    </div>
                                    <div className="space-y-2">
                                      <Label>Position</Label>
                                      <Select
                                        value={editingSECOfficer.position}
                                        onValueChange={(val) => setEditingSECOfficer(prev => prev ? { ...prev, position: val } : null)}
                                      >
                                        <SelectTrigger>
                                          <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                          {secOfficerRoles.map(role => (
                                            <SelectItem key={role.value} value={role.value}>{role.label}</SelectItem>
                                          ))}
                                        </SelectContent>
                                      </Select>
                                    </div>
                                    <div className="space-y-2">
                                      <Label>Phone</Label>
                                      <Input
                                        value={editingSECOfficer.phone || ""}
                                        onChange={(e) => setEditingSECOfficer(prev => prev ? { ...prev, phone: e.target.value } : null)}
                                        data-testid="input-edit-sec-officer-phone"
                                      />
                                    </div>
                                    <div className="space-y-2">
                                      <Label>Email</Label>
                                      <Input
                                        type="email"
                                        value={editingSECOfficer.email || ""}
                                        onChange={(e) => setEditingSECOfficer(prev => prev ? { ...prev, email: e.target.value } : null)}
                                        data-testid="input-edit-sec-officer-email"
                                      />
                                    </div>
                                    <div className="space-y-2">
                                      <Label>Role Description</Label>
                                      <Input
                                        value={editingSECOfficer.districtRole || ""}
                                        onChange={(e) => setEditingSECOfficer(prev => prev ? { ...prev, districtRole: e.target.value } : null)}
                                        placeholder="e.g. Scholarship Chairman, Ritual Advisor"
                                        data-testid="input-edit-sec-officer-role"
                                      />
                                    </div>
                                  </div>
                                )}
                                <DialogFooter>
                                  <DialogClose asChild>
                                    <Button variant="outline">Cancel</Button>
                                  </DialogClose>
                                  <Button onClick={handleUpdateSECOfficer} data-testid="button-save-edit-sec-officer">
                                    Save Changes
                                  </Button>
                                </DialogFooter>
                              </DialogContent>
                            </Dialog>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="text-red-500 hover:text-red-600"
                              onClick={() => handleDeleteSECOfficer(officer.id)}
                              data-testid={`button-delete-sec-officer-${officer.id}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          </div>
                        </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="text-center py-8 text-slate-500 border-2 border-dashed rounded-xl">
                      <Shield className="w-12 h-12 mx-auto mb-3 text-slate-300" />
                      <p>No SEC officers added yet.</p>
                      <p className="text-sm mt-1">Click "Add SEC Officer" to add Scholarship, Education & Counseling officers.</p>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Commissions Section - mirrors District Leadership */}
            <Card className="mt-6 overflow-visible">
              <CardHeader className="flex flex-row items-center justify-between gap-4 flex-wrap space-y-0">
                <div className="min-w-0">
                  <CardTitle className="flex items-center gap-2">
                    <Crown className="w-5 h-5 text-purple-500" />
                    Manage Commissions
                  </CardTitle>
                  <CardDescription>
                    Manage commissions and their teams
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {(isAdmin || isSEC || isCommissioner) && (
                  <Dialog open={isAddingCommissioner} onOpenChange={setIsAddingCommissioner}>
                    <DialogTrigger asChild>
                      <Button variant="outline" data-testid="button-add-commissioner">
                        <Plus className="w-4 h-4 mr-2" /> Add Commissioner
                      </Button>
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle>Add Commissioner</DialogTitle>
                      </DialogHeader>
                      <div className="space-y-4 py-4">
                        <div className="space-y-2">
                          <Label>Name *</Label>
                          <Input
                            value={newCommissioner.name}
                            onChange={(e) => setNewCommissioner(prev => ({ ...prev, name: e.target.value }))}
                            placeholder="Commissioner name"
                            data-testid="input-new-commissioner-name"
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>Position *</Label>
                          <Select
                            value={newCommissioner.position}
                            onValueChange={(val) => setNewCommissioner(prev => ({ ...prev, position: val }))}
                          >
                            <SelectTrigger data-testid="select-new-commissioner-position">
                              <SelectValue placeholder="Select position" />
                            </SelectTrigger>
                            <SelectContent>
                              {allowedCommissionerRoles.map(role => (
                                <SelectItem key={role.value} value={role.value}>{role.label}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-2">
                          <Label>Phone</Label>
                          <Input
                            value={newCommissioner.phone}
                            onChange={(e) => setNewCommissioner(prev => ({ ...prev, phone: e.target.value }))}
                            placeholder="Phone number"
                            data-testid="input-new-commissioner-phone"
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>Email</Label>
                          <Input
                            type="email"
                            value={newCommissioner.email}
                            onChange={(e) => setNewCommissioner(prev => ({ ...prev, email: e.target.value }))}
                            placeholder="Email address"
                            data-testid="input-new-commissioner-email"
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>Commission *</Label>
                          <Select
                            value={newCommissioner.commissionId}
                            onValueChange={(val) => setNewCommissioner(prev => ({ ...prev, commissionId: val }))}
                          >
                            <SelectTrigger data-testid="select-new-commissioner-commission">
                              <SelectValue placeholder="Select a commission" />
                            </SelectTrigger>
                            <SelectContent>
                              {commissions.map((c: Commission) => (
                                <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                      <DialogFooter>
                        <DialogClose asChild>
                          <Button variant="outline">Cancel</Button>
                        </DialogClose>
                        <Button onClick={handleAddCommissioner} disabled={isCreatingOfficer} data-testid="button-save-new-commissioner">
                          Add Commissioner
                        </Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                  )}
                </div>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {commissions.length === 0 ? (
                    <div className="text-center py-8 text-slate-500 border-2 border-dashed rounded-xl">
                      <Crown className="w-12 h-12 mx-auto mb-3 text-slate-300" />
                      <p>No commissions yet.</p>
                      <p className="text-sm mt-1">Create commissions in the Commissions tab, then add team members here.</p>
                    </div>
                  ) : (
                    commissions.sort((a: Commission, b: Commission) => a.name.localeCompare(b.name)).map((commission: Commission) => {
                      const members = getMembersForCommission(commission.id);
                      const commissioners = members.filter(m => m.role === "commissioner");
                      const deputies = members.filter(m => m.role === "deputy_commissioner");
                      const regularMembers = members.filter(m => m.role === "member");
                      const isExpanded = expandedCommissions.includes(commission.id);

                      const getOfficerForMember = (m: CommissionMember) => {
                        return (districtOfficersList as DistrictOfficer[]).find(o => o.id === m.districtOfficerId);
                      };

                      const renderMemberRow = (m: CommissionMember) => {
                        const officer = getOfficerForMember(m);
                        if (!officer) return null;
                        const nameParts = officer.name.trim().split(/\s+/);
                        const initials = nameParts.length >= 2
                          ? (nameParts[0][0] + nameParts[nameParts.length - 1][0]).toUpperCase()
                          : officer.name.substring(0, 2).toUpperCase();
                        return (
                          <div key={m.id} className="flex items-center justify-between p-3 bg-white rounded-lg border">
                            <div className="flex items-center gap-3">
                              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-purple-500 to-indigo-500 flex items-center justify-center text-white font-bold text-sm">
                                {initials}
                              </div>
                              <div>
                                <p className="font-medium text-sm">{officer.name}</p>
                                <div className="flex flex-wrap items-center gap-1 mt-0.5">
                                  <Badge variant="secondary" className="text-xs">
                                    {commissionerOfficerRoles.find(r => r.value === officer.position)?.label || officer.position}
                                  </Badge>
                                  <Badge variant="outline" className="text-xs">
                                    {getRoleLabel(m.role)}
                                  </Badge>
                                </div>
                                <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-slate-500">
                                  {officer.phone && (
                                    <a href={`tel:${officer.phone.replace(/\D/g, '')}`} className="flex items-center gap-1 hover:text-foreground">
                                      <Phone className="w-3 h-3" /> {formatPhoneNumber(officer.phone)}
                                    </a>
                                  )}
                                  {officer.email && (
                                    <a href={`mailto:${officer.email}`} className="flex items-center gap-1 hover:text-foreground">
                                      <Mail className="w-3 h-3" /> {officer.email}
                                    </a>
                                  )}
                                </div>
                              </div>
                            </div>
                            {(isAdmin || isSEC) && (
                              <div className="flex items-center gap-1">
                                <Select defaultValue={m.role} onValueChange={(val) => handleUpdateCommissionMemberRole(m.id, val)}>
                                  <SelectTrigger className="w-[140px] h-8 text-xs" data-testid={`select-role-${m.id}`}>
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="commissioner">Commissioner</SelectItem>
                                    <SelectItem value="deputy_commissioner">Deputy Commissioner</SelectItem>
                                    <SelectItem value="member">Member</SelectItem>
                                  </SelectContent>
                                </Select>
                                <Button variant="ghost" size="icon" className="text-red-500" onClick={() => handleRemoveCommissionMember(m.id)} data-testid={`button-remove-member-${m.id}`}>
                                  <Trash2 className="w-3 h-3" />
                                </Button>
                              </div>
                            )}
                          </div>
                        );
                      };

                      return (
                        <Collapsible
                          key={commission.id}
                          open={isExpanded}
                          onOpenChange={() => toggleCommissionExpanded(commission.id)}
                          className="border rounded-xl overflow-hidden"
                          data-testid={`commission-card-${commission.id}`}
                        >
                          <div className="bg-gradient-to-r from-purple-600 to-indigo-700 px-4 py-3">
                            <div className="flex items-center justify-between">
                              <CollapsibleTrigger asChild>
                                <button className="flex items-center gap-3 cursor-pointer hover:opacity-90 flex-1 text-left" data-testid={`button-toggle-commission-${commission.id}`}>
                                  {isExpanded ? (
                                    <ChevronUp className="w-5 h-5 text-white" />
                                  ) : (
                                    <ChevronDown className="w-5 h-5 text-white" />
                                  )}
                                  <Crown className="w-5 h-5 text-white" />
                                  <div>
                                    <p className="font-semibold text-white">{commission.name}</p>
                                    <p className="text-sm text-white/70">
                                      {members.length} member{members.length !== 1 ? 's' : ''}
                                      {commission.slug && <span className="ml-2 text-xs bg-white/20 px-2 py-0.5 rounded">/{commission.slug}</span>}
                                    </p>
                                  </div>
                                </button>
                              </CollapsibleTrigger>
                            </div>
                          </div>

                          <CollapsibleContent>
                            <div className="p-4 bg-slate-50">
                              {/* Manage Team Section */}
                              <div className="flex items-center justify-between mb-3">
                                <h5 className="font-medium text-slate-700 flex items-center gap-2">
                                  <Users className="w-4 h-4 text-purple-500" />
                                  Manage Team
                                  <Badge variant="secondary" className="ml-1">
                                    {members.length}
                                  </Badge>
                                </h5>
                              </div>

                              {members.length > 0 ? (
                                <div className="space-y-2">
                                  {commissioners.length > 0 && (
                                    <div className="mb-3">
                                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Commissioners</p>
                                      <div className="space-y-2">
                                        {commissioners.map(m => renderMemberRow(m))}
                                      </div>
                                    </div>
                                  )}
                                  {deputies.length > 0 && (
                                    <div className="mb-3">
                                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Deputy Commissioners</p>
                                      <div className="space-y-2">
                                        {deputies.map(m => renderMemberRow(m))}
                                      </div>
                                    </div>
                                  )}
                                  {regularMembers.length > 0 && (
                                    <div className="mb-3">
                                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Members</p>
                                      <div className="space-y-2">
                                        {regularMembers.map(m => renderMemberRow(m))}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <p className="text-sm text-muted-foreground text-center py-4">No team members assigned yet.</p>
                              )}

                              {/* Add Member */}
                              {(isAdmin || isSEC) && (
                                <>
                                  {addingMemberToCommission === commission.id ? (
                                    <div className="border rounded-lg p-4 space-y-3 bg-white mt-3">
                                      <p className="font-medium text-sm">Add Team Member</p>
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <Button
                                          variant={commMemberMode === "existing" ? "default" : "outline"}
                                          size="sm"
                                          onClick={() => setCommMemberMode("existing")}
                                          data-testid="button-mode-existing"
                                        >
                                          Existing Volunteer
                                        </Button>
                                        <Button
                                          variant={commMemberMode === "new" ? "default" : "outline"}
                                          size="sm"
                                          onClick={() => setCommMemberMode("new")}
                                          data-testid="button-mode-new"
                                        >
                                          New Volunteer
                                        </Button>
                                      </div>
                                      {commMemberMode === "existing" ? (
                                        <div className="space-y-2">
                                          <Label>Person</Label>
                                          <Select value={newMemberOfficerId} onValueChange={setNewMemberOfficerId}>
                                            <SelectTrigger data-testid="select-new-member-officer">
                                              <SelectValue placeholder="Select a person..." />
                                            </SelectTrigger>
                                            <SelectContent>
                                              {(districtOfficersList as DistrictOfficer[])
                                                .filter(o => !members.some(m => m.districtOfficerId === o.id))
                                                .sort((a, b) => a.name.localeCompare(b.name))
                                                .map(o => (
                                                  <SelectItem key={o.id} value={String(o.id)}>
                                                    {o.name} ({o.position})
                                                  </SelectItem>
                                                ))}
                                            </SelectContent>
                                          </Select>
                                        </div>
                                      ) : (
                                        <div className="space-y-3">
                                          <div className="space-y-2">
                                            <Label>Name *</Label>
                                            <Input
                                              value={newCommMember.name}
                                              onChange={(e) => setNewCommMember(prev => ({ ...prev, name: e.target.value }))}
                                              placeholder="Full name"
                                              data-testid="input-new-comm-member-name"
                                            />
                                          </div>
                                          <div className="space-y-2">
                                            <Label>Phone</Label>
                                            <Input
                                              value={newCommMember.phone}
                                              onChange={(e) => setNewCommMember(prev => ({ ...prev, phone: e.target.value }))}
                                              placeholder="Phone number"
                                              data-testid="input-new-comm-member-phone"
                                            />
                                          </div>
                                          <div className="space-y-2">
                                            <Label>Email</Label>
                                            <Input
                                              type="email"
                                              value={newCommMember.email}
                                              onChange={(e) => setNewCommMember(prev => ({ ...prev, email: e.target.value }))}
                                              placeholder="Email address"
                                              data-testid="input-new-comm-member-email"
                                            />
                                          </div>
                                        </div>
                                      )}
                                      <div className="space-y-2">
                                        <Label>Role</Label>
                                        <Select value={newMemberRole} onValueChange={setNewMemberRole}>
                                          <SelectTrigger data-testid="select-new-member-role">
                                            <SelectValue />
                                          </SelectTrigger>
                                          <SelectContent>
                                            <SelectItem value="commissioner">Commissioner</SelectItem>
                                            <SelectItem value="deputy_commissioner">Deputy Commissioner</SelectItem>
                                            <SelectItem value="member">Commission Member</SelectItem>
                                          </SelectContent>
                                        </Select>
                                      </div>
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <Button onClick={() => handleAddCommissionMember(commission.id)} data-testid="button-save-new-member">
                                          <Plus className="w-4 h-4 mr-2" /> Add
                                        </Button>
                                        <Button variant="outline" onClick={() => { setAddingMemberToCommission(null); setNewMemberOfficerId(""); setNewMemberRole("member"); setCommMemberMode("existing"); setNewCommMember({ name: "", phone: "", email: "" }); }}>
                                          Cancel
                                        </Button>
                                      </div>
                                    </div>
                                  ) : (
                                    <Button variant="outline" className="w-full mt-3" onClick={() => { setAddingMemberToCommission(commission.id); setNewMemberOfficerId(""); setNewMemberRole("member"); }} data-testid={`button-add-member-${commission.id}`}>
                                      <Plus className="w-4 h-4 mr-2" /> Add Team Member
                                    </Button>
                                  )}
                                </>
                              )}
                            </div>
                          </CollapsibleContent>
                        </Collapsible>
                      );
                    })
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="positions">
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-4 flex-wrap">
                  <div>
                    <CardTitle>Officer Positions</CardTitle>
                    <CardDescription>Manage officer position codes and titles used throughout the system</CardDescription>
                  </div>
                  <Dialog open={isAddingPosition} onOpenChange={setIsAddingPosition}>
                    <DialogTrigger asChild>
                      <Button data-testid="button-add-position">
                        <Plus className="w-4 h-4 mr-2" /> Add Position
                      </Button>
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle>Add Officer Position</DialogTitle>
                      </DialogHeader>
                      <div className="space-y-4">
                        <div className="space-y-2">
                          <Label htmlFor="position-code">Position Code</Label>
                          <Input
                            id="position-code"
                            value={newPosition.code}
                            onChange={(e) => setNewPosition({ ...newPosition, code: e.target.value.toUpperCase() })}
                            placeholder="e.g., GM, GT, AA"
                            data-testid="input-position-code"
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="position-name">Full Name</Label>
                          <Input
                            id="position-name"
                            value={newPosition.name}
                            onChange={(e) => setNewPosition({ ...newPosition, name: e.target.value })}
                            placeholder="e.g., Grand Master"
                            data-testid="input-position-name"
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="position-type">Type</Label>
                          <Select
                            value={newPosition.type}
                            onValueChange={(value) => setNewPosition({ ...newPosition, type: value })}
                          >
                            <SelectTrigger data-testid="select-position-type">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="chapter">Chapter Position</SelectItem>
                              <SelectItem value="district">District Position</SelectItem>
                              <SelectItem value="sec">SEC Position</SelectItem>
                              <SelectItem value="commissioner">Commissioner Position</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="position-order">Sort Order</Label>
                          <Input
                            id="position-order"
                            type="number"
                            value={newPosition.sortOrder}
                            onChange={(e) => setNewPosition({ ...newPosition, sortOrder: Number(e.target.value) })}
                            data-testid="input-position-order"
                          />
                        </div>
                      </div>
                      <DialogFooter>
                        <DialogClose asChild>
                          <Button variant="outline">Cancel</Button>
                        </DialogClose>
                        <Button
                          onClick={async () => {
                            if (!newPosition.code || !newPosition.name) {
                              toast({ title: "Error", description: "Code and name are required", variant: "destructive" });
                              return;
                            }
                            try {
                              await createPosition(newPosition);
                              toast({ title: "Success", description: "Position added successfully" });
                              setIsAddingPosition(false);
                              setNewPosition({ code: "", name: "", type: "chapter", sortOrder: 0 });
                            } catch (e: any) {
                              toast({ title: "Error", description: e?.message || "Failed to add position", variant: "destructive" });
                            }
                          }}
                          disabled={isCreatingPosition}
                          data-testid="button-save-position"
                        >
                          {isCreatingPosition ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                          Add Position
                        </Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                </div>
              </CardHeader>
              <CardContent>
                <div className="space-y-6">
                  <div>
                    <h3 className="font-semibold text-lg mb-3">District Positions</h3>
                    <div className="space-y-2">
                      {officerPositions.filter(p => p.type === "district").length === 0 ? (
                        <p className="text-muted-foreground text-sm">No district positions defined.</p>
                      ) : (
                        officerPositions.filter(p => p.type === "district").map((position) => (
                          <div key={position.id} className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
                            <div className="flex items-center gap-3">
                              <Badge variant="secondary" className="font-mono">{position.code}</Badge>
                              <span className="font-medium">{position.name}</span>
                              <span className="text-xs text-muted-foreground">Order: {position.sortOrder}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <Dialog open={editingPosition?.id === position.id} onOpenChange={(open) => !open && setEditingPosition(null)}>
                                <DialogTrigger asChild>
                                  <Button size="icon" variant="ghost" onClick={() => setEditingPosition(position)} data-testid={`button-edit-position-${position.id}`}>
                                    <Pencil className="w-4 h-4" />
                                  </Button>
                                </DialogTrigger>
                                <DialogContent>
                                  <DialogHeader>
                                    <DialogTitle>Edit Position</DialogTitle>
                                  </DialogHeader>
                                  <div className="space-y-4">
                                    <div className="space-y-2">
                                      <Label>Position Code</Label>
                                      <Input
                                        value={editingPosition?.code || ""}
                                        onChange={(e) => setEditingPosition(editingPosition ? { ...editingPosition, code: e.target.value.toUpperCase() } : null)}
                                        data-testid="input-edit-position-code"
                                      />
                                    </div>
                                    <div className="space-y-2">
                                      <Label>Full Name</Label>
                                      <Input
                                        value={editingPosition?.name || ""}
                                        onChange={(e) => setEditingPosition(editingPosition ? { ...editingPosition, name: e.target.value } : null)}
                                        data-testid="input-edit-position-name"
                                      />
                                    </div>
                                    <div className="space-y-2">
                                      <Label>Sort Order</Label>
                                      <Input
                                        type="number"
                                        value={editingPosition?.sortOrder || 0}
                                        onChange={(e) => setEditingPosition(editingPosition ? { ...editingPosition, sortOrder: Number(e.target.value) } : null)}
                                        data-testid="input-edit-position-order"
                                      />
                                    </div>
                                  </div>
                                  <DialogFooter>
                                    <DialogClose asChild>
                                      <Button variant="outline">Cancel</Button>
                                    </DialogClose>
                                    <Button
                                      onClick={async () => {
                                        if (!editingPosition) return;
                                        try {
                                          await updatePosition({
                                            id: editingPosition.id,
                                            code: editingPosition.code,
                                            name: editingPosition.name,
                                            sortOrder: editingPosition.sortOrder,
                                          });
                                          toast({ title: "Success", description: "Position updated" });
                                          setEditingPosition(null);
                                        } catch (e: any) {
                                          toast({ title: "Error", description: e?.message || "Failed to update", variant: "destructive" });
                                        }
                                      }}
                                      data-testid="button-update-position"
                                    >
                                      Save Changes
                                    </Button>
                                  </DialogFooter>
                                </DialogContent>
                              </Dialog>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="text-destructive hover:text-destructive"
                                onClick={async () => {
                                  if (confirm(`Delete position "${position.code} - ${position.name}"?`)) {
                                    try {
                                      await deletePosition(position.id);
                                      toast({ title: "Deleted", description: "Position removed" });
                                    } catch (e) {
                                      toast({ title: "Error", description: "Failed to delete", variant: "destructive" });
                                    }
                                  }
                                }}
                                data-testid={`button-delete-position-${position.id}`}
                              >
                                <Trash2 className="w-4 h-4" />
                              </Button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div>
                    <h3 className="font-semibold text-lg mb-3">Chapter Positions</h3>
                    <div className="space-y-2">
                      {officerPositions.filter(p => p.type === "chapter").length === 0 ? (
                        <p className="text-muted-foreground text-sm">No chapter positions defined.</p>
                      ) : (
                        officerPositions.filter(p => p.type === "chapter").map((position) => (
                          <div key={position.id} className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
                            <div className="flex items-center gap-3">
                              <Badge variant="secondary" className="font-mono">{position.code}</Badge>
                              <span className="font-medium">{position.name}</span>
                              <span className="text-xs text-muted-foreground">Order: {position.sortOrder}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <Dialog open={editingPosition?.id === position.id} onOpenChange={(open) => !open && setEditingPosition(null)}>
                                <DialogTrigger asChild>
                                  <Button size="icon" variant="ghost" onClick={() => setEditingPosition(position)} data-testid={`button-edit-position-${position.id}`}>
                                    <Pencil className="w-4 h-4" />
                                  </Button>
                                </DialogTrigger>
                                <DialogContent>
                                  <DialogHeader>
                                    <DialogTitle>Edit Position</DialogTitle>
                                  </DialogHeader>
                                  <div className="space-y-4">
                                    <div className="space-y-2">
                                      <Label>Position Code</Label>
                                      <Input
                                        value={editingPosition?.code || ""}
                                        onChange={(e) => setEditingPosition(editingPosition ? { ...editingPosition, code: e.target.value.toUpperCase() } : null)}
                                      />
                                    </div>
                                    <div className="space-y-2">
                                      <Label>Full Name</Label>
                                      <Input
                                        value={editingPosition?.name || ""}
                                        onChange={(e) => setEditingPosition(editingPosition ? { ...editingPosition, name: e.target.value } : null)}
                                      />
                                    </div>
                                    <div className="space-y-2">
                                      <Label>Sort Order</Label>
                                      <Input
                                        type="number"
                                        value={editingPosition?.sortOrder || 0}
                                        onChange={(e) => setEditingPosition(editingPosition ? { ...editingPosition, sortOrder: Number(e.target.value) } : null)}
                                      />
                                    </div>
                                  </div>
                                  <DialogFooter>
                                    <DialogClose asChild>
                                      <Button variant="outline">Cancel</Button>
                                    </DialogClose>
                                    <Button
                                      onClick={async () => {
                                        if (!editingPosition) return;
                                        try {
                                          await updatePosition({
                                            id: editingPosition.id,
                                            code: editingPosition.code,
                                            name: editingPosition.name,
                                            sortOrder: editingPosition.sortOrder,
                                          });
                                          toast({ title: "Success", description: "Position updated" });
                                          setEditingPosition(null);
                                        } catch (e: any) {
                                          toast({ title: "Error", description: e?.message || "Failed to update", variant: "destructive" });
                                        }
                                      }}
                                    >
                                      Save Changes
                                    </Button>
                                  </DialogFooter>
                                </DialogContent>
                              </Dialog>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="text-destructive hover:text-destructive"
                                onClick={async () => {
                                  if (confirm(`Delete position "${position.code} - ${position.name}"?`)) {
                                    try {
                                      await deletePosition(position.id);
                                      toast({ title: "Deleted", description: "Position removed" });
                                    } catch (e) {
                                      toast({ title: "Error", description: "Failed to delete", variant: "destructive" });
                                    }
                                  }
                                }}
                                data-testid={`button-delete-position-${position.id}`}
                              >
                                <Trash2 className="w-4 h-4" />
                              </Button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div>
                    <h3 className="font-semibold text-lg mb-3">SEC Positions</h3>
                    <div className="space-y-2">
                      {officerPositions.filter(p => p.type === "sec").length === 0 ? (
                        <p className="text-muted-foreground text-sm">No SEC positions defined.</p>
                      ) : (
                        officerPositions.filter(p => p.type === "sec").map((position) => (
                          <div key={position.id} className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
                            <div className="flex items-center gap-3">
                              <Badge variant="secondary" className="font-mono">{position.code}</Badge>
                              <span className="font-medium">{position.name}</span>
                              <span className="text-xs text-muted-foreground">Order: {position.sortOrder}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <Dialog open={editingPosition?.id === position.id} onOpenChange={(open) => !open && setEditingPosition(null)}>
                                <DialogTrigger asChild>
                                  <Button size="icon" variant="ghost" onClick={() => setEditingPosition(position)} data-testid={`button-edit-position-${position.id}`}>
                                    <Pencil className="w-4 h-4" />
                                  </Button>
                                </DialogTrigger>
                                <DialogContent>
                                  <DialogHeader>
                                    <DialogTitle>Edit Position</DialogTitle>
                                  </DialogHeader>
                                  <div className="space-y-4">
                                    <div className="space-y-2">
                                      <Label>Position Code</Label>
                                      <Input
                                        value={editingPosition?.code || ""}
                                        onChange={(e) => setEditingPosition(editingPosition ? { ...editingPosition, code: e.target.value.toUpperCase() } : null)}
                                      />
                                    </div>
                                    <div className="space-y-2">
                                      <Label>Full Name</Label>
                                      <Input
                                        value={editingPosition?.name || ""}
                                        onChange={(e) => setEditingPosition(editingPosition ? { ...editingPosition, name: e.target.value } : null)}
                                      />
                                    </div>
                                    <div className="space-y-2">
                                      <Label>Sort Order</Label>
                                      <Input
                                        type="number"
                                        value={editingPosition?.sortOrder || 0}
                                        onChange={(e) => setEditingPosition(editingPosition ? { ...editingPosition, sortOrder: Number(e.target.value) } : null)}
                                      />
                                    </div>
                                  </div>
                                  <DialogFooter>
                                    <DialogClose asChild>
                                      <Button variant="outline">Cancel</Button>
                                    </DialogClose>
                                    <Button
                                      onClick={async () => {
                                        if (!editingPosition) return;
                                        try {
                                          await updatePosition({
                                            id: editingPosition.id,
                                            code: editingPosition.code,
                                            name: editingPosition.name,
                                            sortOrder: editingPosition.sortOrder,
                                          });
                                          toast({ title: "Success", description: "Position updated" });
                                          setEditingPosition(null);
                                        } catch (e: any) {
                                          toast({ title: "Error", description: e?.message || "Failed to update", variant: "destructive" });
                                        }
                                      }}
                                    >
                                      Save Changes
                                    </Button>
                                  </DialogFooter>
                                </DialogContent>
                              </Dialog>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="text-destructive hover:text-destructive"
                                onClick={async () => {
                                  if (confirm(`Delete position "${position.code} - ${position.name}"?`)) {
                                    try {
                                      await deletePosition(position.id);
                                      toast({ title: "Deleted", description: "Position removed" });
                                    } catch (e) {
                                      toast({ title: "Error", description: "Failed to delete", variant: "destructive" });
                                    }
                                  }
                                }}
                                data-testid={`button-delete-position-${position.id}`}
                              >
                                <Trash2 className="w-4 h-4" />
                              </Button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div>
                    <h3 className="font-semibold text-lg mb-3">Commissioner Positions</h3>
                    <div className="space-y-2">
                      {officerPositions.filter(p => p.type === "commissioner").length === 0 ? (
                        <p className="text-muted-foreground text-sm">No Commissioner positions defined.</p>
                      ) : (
                        officerPositions.filter(p => p.type === "commissioner").map((position) => (
                          <div key={position.id} className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
                            <div className="flex items-center gap-3">
                              <Badge variant="secondary" className="font-mono">{position.code}</Badge>
                              <span className="font-medium">{position.name}</span>
                              <span className="text-xs text-muted-foreground">Order: {position.sortOrder}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <Dialog open={editingPosition?.id === position.id} onOpenChange={(open) => !open && setEditingPosition(null)}>
                                <DialogTrigger asChild>
                                  <Button size="icon" variant="ghost" onClick={() => setEditingPosition(position)} data-testid={`button-edit-position-${position.id}`}>
                                    <Pencil className="w-4 h-4" />
                                  </Button>
                                </DialogTrigger>
                                <DialogContent>
                                  <DialogHeader>
                                    <DialogTitle>Edit Position</DialogTitle>
                                  </DialogHeader>
                                  <div className="space-y-4">
                                    <div className="space-y-2">
                                      <Label>Position Code</Label>
                                      <Input
                                        value={editingPosition?.code || ""}
                                        onChange={(e) => setEditingPosition(editingPosition ? { ...editingPosition, code: e.target.value.toUpperCase() } : null)}
                                      />
                                    </div>
                                    <div className="space-y-2">
                                      <Label>Full Name</Label>
                                      <Input
                                        value={editingPosition?.name || ""}
                                        onChange={(e) => setEditingPosition(editingPosition ? { ...editingPosition, name: e.target.value } : null)}
                                      />
                                    </div>
                                    <div className="space-y-2">
                                      <Label>Sort Order</Label>
                                      <Input
                                        type="number"
                                        value={editingPosition?.sortOrder || 0}
                                        onChange={(e) => setEditingPosition(editingPosition ? { ...editingPosition, sortOrder: Number(e.target.value) } : null)}
                                      />
                                    </div>
                                  </div>
                                  <DialogFooter>
                                    <DialogClose asChild>
                                      <Button variant="outline">Cancel</Button>
                                    </DialogClose>
                                    <Button
                                      onClick={async () => {
                                        if (!editingPosition) return;
                                        try {
                                          await updatePosition({
                                            id: editingPosition.id,
                                            code: editingPosition.code,
                                            name: editingPosition.name,
                                            sortOrder: editingPosition.sortOrder,
                                          });
                                          toast({ title: "Success", description: "Position updated" });
                                          setEditingPosition(null);
                                        } catch (e: any) {
                                          toast({ title: "Error", description: e?.message || "Failed to update", variant: "destructive" });
                                        }
                                      }}
                                    >
                                      Save Changes
                                    </Button>
                                  </DialogFooter>
                                </DialogContent>
                              </Dialog>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="text-destructive hover:text-destructive"
                                onClick={async () => {
                                  if (confirm(`Delete position "${position.code} - ${position.name}"?`)) {
                                    try {
                                      await deletePosition(position.id);
                                      toast({ title: "Deleted", description: "Position removed" });
                                    } catch (e) {
                                      toast({ title: "Error", description: "Failed to delete", variant: "destructive" });
                                    }
                                  }
                                }}
                                data-testid={`button-delete-position-${position.id}`}
                              >
                                <Trash2 className="w-4 h-4" />
                              </Button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Districts Management Tab */}
          <TabsContent value="districts">
            <div className="space-y-6">
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-4 flex-wrap">
                  <div>
                    <CardTitle>Manage Districts</CardTitle>
                    <CardDescription>Create and manage districts and their volunteers</CardDescription>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {districtOnlyOfficers.length > 0 && (
                      <Link href="/volunteer-communications">
                        <Button variant="outline" data-testid="button-message-district-volunteers">
                          <MessageSquare className="w-4 h-4 mr-2" /> Message Volunteers
                        </Button>
                      </Link>
                    )}
                    {(isAdmin || isSEC || isDGM) && (
                    <Link href="/import-volunteers">
                      <Button variant="outline" data-testid="button-import-district-volunteers">
                        <Upload className="w-4 h-4 mr-2" /> Import Volunteers
                      </Button>
                    </Link>
                    )}
                    {(isAdmin || isSEC || isDGM) && (
                    <Dialog open={isAddingDistrictOfficer} onOpenChange={setIsAddingDistrictOfficer}>
                      <DialogTrigger asChild>
                        <Button variant="outline" data-testid="button-add-district-volunteer">
                          <Plus className="w-4 h-4 mr-2" /> Add Volunteer
                        </Button>
                      </DialogTrigger>
                      <DialogContent>
                        <DialogHeader>
                          <DialogTitle>Add District Volunteer</DialogTitle>
                        </DialogHeader>
                        <div className="space-y-4 py-4">
                          <div className="space-y-2">
                            <Label>District *</Label>
                            <Select
                              value={newDistrictOfficer.districtId}
                              onValueChange={(val) => setNewDistrictOfficer(prev => ({ ...prev, districtId: val }))}
                            >
                              <SelectTrigger data-testid="select-new-district-officer-district">
                                <SelectValue placeholder="Select district" />
                              </SelectTrigger>
                              <SelectContent>
                                {districts.map(d => (
                                  <SelectItem key={d.id} value={d.id.toString()}>{d.name}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-2">
                            <Label>Name *</Label>
                            <Input
                              value={newDistrictOfficer.name}
                              onChange={(e) => setNewDistrictOfficer(prev => ({ ...prev, name: e.target.value }))}
                              placeholder="Officer name"
                              data-testid="input-new-district-officer-name"
                            />
                          </div>
                          <div className="space-y-2">
                            <Label>Position *</Label>
                            <Select
                              value={newDistrictOfficer.position}
                              onValueChange={(val) => setNewDistrictOfficer(prev => ({ ...prev, position: val }))}
                            >
                              <SelectTrigger data-testid="select-new-district-officer-position">
                                <SelectValue placeholder="Select position" />
                              </SelectTrigger>
                              <SelectContent>
                                {allowedDistrictVolunteerRoles.map(role => (
                                  <SelectItem key={role.value} value={role.value}>{role.label}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-2">
                            <Label>Phone</Label>
                            <Input
                              value={newDistrictOfficer.phone}
                              onChange={(e) => setNewDistrictOfficer(prev => ({ ...prev, phone: e.target.value }))}
                              placeholder="Phone number"
                              data-testid="input-new-district-officer-phone"
                            />
                          </div>
                          <div className="space-y-2">
                            <Label>Email</Label>
                            <Input
                              type="email"
                              value={newDistrictOfficer.email}
                              onChange={(e) => setNewDistrictOfficer(prev => ({ ...prev, email: e.target.value }))}
                              placeholder="Email address"
                              data-testid="input-new-district-officer-email"
                            />
                          </div>
                          <div className="space-y-2">
                            <Label>District Role</Label>
                            <Input
                              value={newDistrictOfficer.districtRole}
                              onChange={(e) => setNewDistrictOfficer(prev => ({ ...prev, districtRole: e.target.value }))}
                              placeholder="e.g. Chapter Advisor, Event Coordinator"
                              data-testid="input-new-district-officer-role"
                            />
                          </div>
                          <div className="space-y-2">
                            <Label>Assign to Commission</Label>
                            <Select
                              value={newDistrictOfficer.commissionId}
                              onValueChange={(val) => setNewDistrictOfficer(prev => ({ ...prev, commissionId: val }))}
                            >
                              <SelectTrigger data-testid="select-new-district-officer-commission">
                                <SelectValue placeholder="Select a commission (optional)" />
                              </SelectTrigger>
                              <SelectContent>
                                {commissions.map((c: Commission) => (
                                  <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        </div>
                        <DialogFooter>
                          <DialogClose asChild>
                            <Button variant="outline">Cancel</Button>
                          </DialogClose>
                          <Button onClick={handleAddDistrictOfficer} disabled={isCreatingOfficer} data-testid="button-save-new-district-officer">
                            Add Volunteer
                          </Button>
                        </DialogFooter>
                      </DialogContent>
                    </Dialog>
                    )}
                    {(isAdmin || isSEC) && (
                    <Dialog open={isAddingDistrict} onOpenChange={setIsAddingDistrict}>
                      <DialogTrigger asChild>
                        <Button data-testid="button-add-district">
                          <Plus className="w-4 h-4 mr-2" /> Add District
                        </Button>
                      </DialogTrigger>
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle>Add New District</DialogTitle>
                      </DialogHeader>
                      <div className="space-y-4">
                        <div className="space-y-2">
                          <Label htmlFor="new-district-name">District Name</Label>
                          <Input
                            id="new-district-name"
                            value={newDistrictName}
                            onChange={(e) => {
                              setNewDistrictName(e.target.value);
                              if (!newDistrictSlug) {
                                setNewDistrictSlug(generateSlug(e.target.value));
                              }
                            }}
                            placeholder="e.g. Bayou District"
                            data-testid="input-new-district-name"
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="new-district-slug">URL Slug (optional)</Label>
                          <Input
                            id="new-district-slug"
                            value={newDistrictSlug}
                            onChange={(e) => setNewDistrictSlug(e.target.value)}
                            placeholder="e.g. bayou"
                            data-testid="input-new-district-slug"
                          />
                          <p className="text-xs text-slate-500">Used in URLs. Auto-generated if left blank.</p>
                        </div>
                        <DialogFooter>
                          <DialogClose asChild>
                            <Button variant="outline">Cancel</Button>
                          </DialogClose>
                          <Button 
                            onClick={handleCreateDistrict} 
                            disabled={isCreatingDistrict}
                            data-testid="button-submit-district"
                          >
                            {isCreatingDistrict ? "Creating..." : "Create District"}
                          </Button>
                        </DialogFooter>
                      </div>
                    </DialogContent>
                  </Dialog>
                  )}
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {districts.length === 0 ? (
                    <div className="text-center py-8 text-slate-500">
                      <MapPin className="w-12 h-12 mx-auto mb-3 text-slate-300" />
                      <p>No districts yet. Create your first district to get started.</p>
                    </div>
                  ) : (
                    districts.sort((a, b) => a.name.localeCompare(b.name)).map((d) => {
                      const chapterCount = chapters?.filter(c => c.districtId === d.id).length || 0;
                      const volunteersInDistrict = sortDistrictOfficers(
                        districtOnlyOfficers.filter((o: DistrictOfficer) => o.districtId === d.id),
                        districtPositionOrder
                      );
                      const isEditing = editingDistrictId === d.id;
                      
                      const isExpanded = expandedDistricts.has(d.id);
                      const toggleExpanded = () => {
                        setExpandedDistricts(prev => {
                          const next = new Set(prev);
                          if (next.has(d.id)) {
                            next.delete(d.id);
                          } else {
                            next.add(d.id);
                          }
                          return next;
                        });
                      };
                      
                      return (
                        <Collapsible
                          key={d.id} 
                          open={isExpanded}
                          onOpenChange={toggleExpanded}
                          className="border rounded-xl overflow-hidden"
                          data-testid={`district-row-${d.id}`}
                        >
                          {/* District Header */}
                          <div className="bg-gradient-to-r from-emerald-600 to-emerald-700 px-4 py-3">
                            {isEditing ? (
                              <div className="space-y-3">
                                <div className="flex items-center gap-3">
                                  <Input
                                    value={editingDistrictName}
                                    onChange={(e) => setEditingDistrictName(e.target.value)}
                                    placeholder="District name"
                                    className="flex-1 bg-white"
                                    data-testid="input-edit-district-name"
                                  />
                                  <Input
                                    value={editingDistrictSlug}
                                    onChange={(e) => setEditingDistrictSlug(e.target.value)}
                                    placeholder="Slug"
                                    className="w-32 bg-white"
                                    data-testid="input-edit-district-slug"
                                  />
                                </div>
                                <div className="flex items-center gap-3">
                                  <Input
                                    value={editingDistrictCalendarUrl}
                                    onChange={(e) => setEditingDistrictCalendarUrl(e.target.value)}
                                    placeholder="Google Calendar Embed URL"
                                    className="flex-1 bg-white"
                                    data-testid="input-edit-district-calendar"
                                  />
                                </div>
                                <div className="flex items-center gap-3">
                                  <Input
                                    value={editingDistrictMeetingLink}
                                    onChange={(e) => setEditingDistrictMeetingLink(e.target.value)}
                                    placeholder="Meeting Link (Google Meet, Zoom, etc.)"
                                    className="flex-1 bg-white"
                                    data-testid="input-edit-district-meeting"
                                  />
                                </div>
                                <div className="flex items-center gap-2">
                                  <Button size="sm" variant="secondary" onClick={handleUpdateDistrictInfo} data-testid="button-save-district">
                                    Save
                                  </Button>
                                  <Button 
                                    size="sm" 
                                    variant="outline"
                                    className="bg-white"
                                    onClick={() => {
                                      setEditingDistrictId(null);
                                      setEditingDistrictName("");
                                      setEditingDistrictSlug("");
                                      setEditingDistrictCalendarUrl("");
                                      setEditingDistrictMeetingLink("");
                                    }}
                                  >
                                    Cancel
                                  </Button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-center justify-between">
                                <CollapsibleTrigger asChild>
                                  <button className="flex items-center gap-3 cursor-pointer hover:opacity-90 flex-1 text-left" data-testid={`button-toggle-district-${d.id}`}>
                                    {isExpanded ? (
                                      <ChevronUp className="w-5 h-5 text-white" />
                                    ) : (
                                      <ChevronDown className="w-5 h-5 text-white" />
                                    )}
                                    <MapPin className="w-5 h-5 text-white" />
                                    <div>
                                      <p className="font-semibold text-white">{d.name}</p>
                                      <p className="text-sm text-white/70">
                                        {chapterCount} chapter{chapterCount !== 1 ? 's' : ''}, {volunteersInDistrict.length} volunteer{volunteersInDistrict.length !== 1 ? 's' : ''}
                                        {d.slug && <span className="ml-2 text-xs bg-white/20 px-2 py-0.5 rounded">/{d.slug}</span>}
                                      </p>
                                    </div>
                                  </button>
                                </CollapsibleTrigger>
                                <div className="flex items-center gap-2">
                                  <KappaSigChapterSearchButton
                                    chapterId={d.id}
                                    chapterName={d.name}
                                    currentSalesforceId={(d as any).salesforceId}
                                    entityType="district"
                                  />
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    className="text-white hover:bg-white/20"
                                    onClick={() => startEditingDistrict(d)}
                                    data-testid={`button-edit-district-${d.id}`}
                                  >
                                    <Pencil className="w-4 h-4" />
                                  </Button>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    className="text-white hover:bg-white/20"
                                    onClick={() => {
                                      if (confirm(`Delete district "${d.name}"? This cannot be undone.`)) {
                                        handleDeleteDistrict(d.id);
                                      }
                                    }}
                                    data-testid={`button-delete-district-${d.id}`}
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </Button>
                                </div>
                              </div>
                            )}
                          </div>
                          
                          <CollapsibleContent>
                          {/* District Volunteers Section */}
                          <div className="p-4 bg-slate-50">
                            <div className="flex items-center justify-between mb-3">
                              <h5 className="font-medium text-slate-700 flex items-center gap-2">
                                <Crown className="w-4 h-4 text-amber-500" />
                                District Volunteers
                                <Badge variant="secondary" className="ml-1">
                                  {volunteersInDistrict.length}
                                </Badge>
                              </h5>
                            </div>
                            {volunteersInDistrict.length > 0 ? (
                              <div className="space-y-2">
                                {volunteersInDistrict.map((officer: DistrictOfficer) => {
                                  const nameParts = officer.name.trim().split(/\s+/);
                                  const initials = nameParts.length >= 2
                                    ? (nameParts[0][0] + nameParts[nameParts.length - 1][0]).toUpperCase()
                                    : officer.name.substring(0, 2).toUpperCase();
                                  return (
                                    <div key={officer.id} className="flex items-center justify-between p-3 bg-white rounded-lg border">
                                      <div className="flex items-center gap-3">
                                        <div className="w-8 h-8 rounded-full bg-gradient-to-br from-amber-500 to-orange-500 flex items-center justify-center text-white font-bold text-sm">
                                          {initials}
                                        </div>
                                        <div>
                                          <p className="font-medium text-sm">{officer.name}</p>
                                          <div className="flex flex-wrap items-center gap-1 mt-0.5">
                                            <Badge variant="secondary" className="text-xs">
                                              {districtOfficerRoles.find(r => r.value === officer.position)?.label || officer.position}
                                            </Badge>
                                            {(officer.additionalPositions || []).map(pos => {
                                              const posInfo = officerPositions.find(p => p.code === pos);
                                              return (
                                                <Badge key={pos} variant="outline" className="text-xs bg-indigo-50 text-indigo-700 border-indigo-200">
                                                  {posInfo ? `${pos} - ${posInfo.name}` : pos}
                                                </Badge>
                                              );
                                            })}
                                            {officer.districtRole && (
                                              <Badge variant="outline" className="text-xs">{officer.districtRole}</Badge>
                                            )}
                                          </div>
                                          <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-slate-500">
                                            {officer.phone && (
                                              <a href={`tel:${officer.phone.replace(/\D/g, '')}`} className="flex items-center gap-1 hover:text-foreground">
                                                <Phone className="w-3 h-3" /> {formatPhoneNumber(officer.phone)}
                                              </a>
                                            )}
                                            {officer.email && (
                                              <a href={`mailto:${officer.email}`} className="flex items-center gap-1 hover:text-foreground">
                                                <Mail className="w-3 h-3" /> {officer.email}
                                              </a>
                                            )}
                                          </div>
                                        </div>
                                      </div>
                                      <div className="flex items-center gap-1">
                                        <Dialog open={editingDistrictOfficer?.id === officer.id} onOpenChange={(open) => !open && setEditingDistrictOfficer(null)}>
                                          <DialogTrigger asChild>
                                            <Button
                                              size="icon"
                                              variant="ghost"
                                              onClick={() => setEditingDistrictOfficer(officer)}
                                              data-testid={`button-edit-district-officer-${officer.id}`}
                                            >
                                              <Pencil className="w-3 h-3" />
                                            </Button>
                                          </DialogTrigger>
                                          <DialogContent className="max-h-[85vh] overflow-y-auto">
                                            <DialogHeader>
                                              <DialogTitle>Edit District Volunteer</DialogTitle>
                                            </DialogHeader>
                                            {editingDistrictOfficer && (
                                              <div className="space-y-4 py-4">
                                                <div className="space-y-2">
                                                  <Label>Name</Label>
                                                  <Input
                                                    value={editingDistrictOfficer.name}
                                                    onChange={(e) => setEditingDistrictOfficer(prev => prev ? { ...prev, name: e.target.value } : null)}
                                                    data-testid="input-edit-district-officer-name"
                                                  />
                                                </div>
                                                <div className="space-y-2">
                                                  <Label>Position</Label>
                                                  <Select
                                                    value={editingDistrictOfficer.position}
                                                    onValueChange={(val) => setEditingDistrictOfficer(prev => prev ? { ...prev, position: val } : null)}
                                                  >
                                                    <SelectTrigger>
                                                      <SelectValue />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                      {districtOfficerRoles.map(role => (
                                                        <SelectItem key={role.value} value={role.value}>{role.label}</SelectItem>
                                                      ))}
                                                    </SelectContent>
                                                  </Select>
                                                </div>
                                                <div className="space-y-2">
                                                  <Label>Phone</Label>
                                                  <Input
                                                    value={editingDistrictOfficer.phone || ""}
                                                    onChange={(e) => setEditingDistrictOfficer(prev => prev ? { ...prev, phone: e.target.value } : null)}
                                                    data-testid="input-edit-district-officer-phone"
                                                  />
                                                </div>
                                                <div className="space-y-2">
                                                  <Label>Email</Label>
                                                  <Input
                                                    type="email"
                                                    value={editingDistrictOfficer.email || ""}
                                                    onChange={(e) => setEditingDistrictOfficer(prev => prev ? { ...prev, email: e.target.value } : null)}
                                                    data-testid="input-edit-district-officer-email"
                                                  />
                                                </div>
                                                {(isAdmin || isSEC || isDGM) && (
                                                <div className="space-y-2">
                                                  <Label>Additional Positions</Label>
                                                  <p className="text-xs text-muted-foreground">Select any additional roles this volunteer holds</p>
                                                  <div className="max-h-48 overflow-y-auto border rounded-md p-3 space-y-2" data-testid="additional-positions-list">
                                                    {officerPositions
                                                      .filter(p => {
                                                        if (!p.isActive || p.code === editingDistrictOfficer.position) return false;
                                                        if (isAdmin || isSEC) return true;
                                                        if (isDGM) return [...dgmAllowedPositionCodes, "DGM", "COMM", "DCOMM", "CMEM"].includes(p.code);
                                                        return false;
                                                      })
                                                      .sort((a, b) => {
                                                        const typeOrder = ["sec", "commissioner", "district", "chapter"];
                                                        const typeA = typeOrder.indexOf(a.type);
                                                        const typeB = typeOrder.indexOf(b.type);
                                                        if (typeA !== typeB) return typeA - typeB;
                                                        return a.sortOrder - b.sortOrder;
                                                      })
                                                      .map(p => {
                                                        const checked = (editingDistrictOfficer.additionalPositions || []).includes(p.code);
                                                        return (
                                                          <div key={p.code} className="flex items-center gap-2">
                                                            <Checkbox
                                                              id={`addpos-${p.code}`}
                                                              checked={checked}
                                                              onCheckedChange={(val) => {
                                                                if (val === "indeterminate") return;
                                                                setEditingDistrictOfficer(prev => {
                                                                  if (!prev) return null;
                                                                  const current = prev.additionalPositions || [];
                                                                  const updated = val === true
                                                                    ? [...current, p.code]
                                                                    : current.filter(c => c !== p.code);
                                                                  return { ...prev, additionalPositions: updated };
                                                                });
                                                              }}
                                                              data-testid={`checkbox-addpos-${p.code}`}
                                                            />
                                                            <label htmlFor={`addpos-${p.code}`} className="text-sm cursor-pointer">
                                                              {p.code} - {p.name}
                                                              <span className="text-xs text-muted-foreground ml-1">({p.type})</span>
                                                            </label>
                                                          </div>
                                                        );
                                                      })}
                                                  </div>
                                                </div>
                                                )}
                                                <div className="space-y-2">
                                                  <Label>District Role</Label>
                                                  <Input
                                                    value={editingDistrictOfficer.districtRole || ""}
                                                    onChange={(e) => setEditingDistrictOfficer(prev => prev ? { ...prev, districtRole: e.target.value } : null)}
                                                    placeholder="e.g. Chapter Advisor, Event Coordinator"
                                                    data-testid="input-edit-district-officer-role"
                                                  />
                                                </div>
                                              </div>
                                            )}
                                            <DialogFooter>
                                              <DialogClose asChild>
                                                <Button variant="outline">Cancel</Button>
                                              </DialogClose>
                                              <Button onClick={handleUpdateDistrictOfficer} data-testid="button-save-edit-district-officer">
                                                Save Changes
                                              </Button>
                                            </DialogFooter>
                                          </DialogContent>
                                        </Dialog>
                                        <Button
                                          size="icon"
                                          variant="ghost"
                                          className="text-red-500 hover:text-red-600"
                                          onClick={() => handleDeleteDistrictOfficer(officer.id)}
                                          data-testid={`button-delete-district-officer-${officer.id}`}
                                        >
                                          <Trash2 className="w-3 h-3" />
                                        </Button>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            ) : (
                              <div className="text-center py-4 text-slate-400 text-sm border-2 border-dashed rounded-lg">
                                No volunteers assigned to this district yet.
                              </div>
                            )}
                          </div>
                          
                          {/* Chapters in this District Section */}
                          <div className="p-4 bg-white border-t">
                            <div className="flex items-center justify-between mb-3">
                              <h5 className="font-medium text-slate-700 flex items-center gap-2">
                                <Building2 className="w-4 h-4 text-emerald-500" />
                                Chapters in this District
                                <Badge variant="secondary" className="ml-1">
                                  {chapters?.filter(c => c.districtId === d.id).length || 0}
                                </Badge>
                              </h5>
                              <Link href={`/manage-chapters?districtId=${d.id}`}>
                                <Button size="sm" variant="outline" data-testid={`button-manage-chapters-${d.id}`}>
                                  <Plus className="w-3 h-3 mr-1" /> Add/Manage Chapters
                                </Button>
                              </Link>
                            </div>
                            {(chapters?.filter(c => c.districtId === d.id).length || 0) > 0 ? (
                              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                                {chapters?.filter(c => c.districtId === d.id).map(chapter => (
                                  <Link key={chapter.id} href={`/manage-chapters?districtId=${d.id}&chapterId=${chapter.id}`}>
                                    <div className="flex items-center gap-2 p-2 rounded-lg border hover:bg-slate-50 cursor-pointer transition-colors">
                                      <Building2 className="w-4 h-4 text-slate-400" />
                                      <span className="text-sm font-medium truncate">{chapter.name}</span>
                                    </div>
                                  </Link>
                                ))}
                              </div>
                            ) : (
                              <div className="text-center py-4 text-slate-400 text-sm border-2 border-dashed rounded-lg">
                                No chapters in this district yet.
                              </div>
                            )}
                          </div>
                          
                          {/* Calendar Maintenance Section */}
                          <div className="p-4 bg-slate-50 border-t">
                            <div className="flex items-center justify-between">
                              <div>
                                <h5 className="font-medium text-slate-700 flex items-center gap-2">
                                  <Calendar className="w-4 h-4 text-orange-500" />
                                  Calendar Maintenance
                                </h5>
                                <p className="text-xs text-slate-500 mt-1">
                                  If the calendar is corrupted, recreate it to fix issues
                                </p>
                              </div>
                              <Button
                                size="sm"
                                variant="outline"
                                className="text-orange-600 border-orange-300 hover:bg-orange-50"
                                onClick={() => handleRecreateDistrictCalendar(d.id, d.name)}
                                disabled={recreatingDistrictId === d.id}
                                data-testid={`button-recreate-calendar-${d.id}`}
                              >
                                {recreatingDistrictId === d.id ? (
                                  <><Loader2 className="w-3 h-3 mr-1 animate-spin" /> Recreating...</>
                                ) : (
                                  <><RefreshCw className="w-3 h-3 mr-1" /> Recreate Calendar</>
                                )}
                              </Button>
                            </div>
                          </div>
                          </CollapsibleContent>
                        </Collapsible>
                      );
                    })
                  )}
                </div>
              </CardContent>
            </Card>

            </div>
          </TabsContent>

          <TabsContent value="commissions">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-4 flex-wrap">
                <div className="min-w-0">
                  <CardTitle className="flex items-center gap-2">
                    <Crown className="w-5 h-5 text-amber-500" />
                    Manage Commissions
                  </CardTitle>
                  <CardDescription>
                    Manage commissions and assign Commissioners, Deputy Commissioners, and Members
                  </CardDescription>
                </div>
                {(isAdmin || isSEC) && (
                <Dialog open={isAddingCommission} onOpenChange={setIsAddingCommission}>
                  <DialogTrigger asChild>
                    <Button data-testid="button-add-commission">
                      <Plus className="w-4 h-4 mr-2" /> Add Commission
                    </Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Add Commission</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-4 py-4">
                      <div className="space-y-2">
                        <Label>Name *</Label>
                        <Input
                          value={newCommission.name}
                          onChange={(e) => setNewCommission(prev => ({ ...prev, name: e.target.value }))}
                          placeholder="Commission name"
                          data-testid="input-new-commission-name"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>Slug *</Label>
                        <Input
                          value={newCommission.slug}
                          onChange={(e) => setNewCommission(prev => ({ ...prev, slug: e.target.value.toLowerCase().replace(/\s+/g, '-') }))}
                          placeholder="commission-slug"
                          data-testid="input-new-commission-slug"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>Description</Label>
                        <Input
                          value={newCommission.description}
                          onChange={(e) => setNewCommission(prev => ({ ...prev, description: e.target.value }))}
                          placeholder="Brief description"
                          data-testid="input-new-commission-description"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>Meeting Link</Label>
                        <Input
                          value={newCommission.meetingLink}
                          onChange={(e) => setNewCommission(prev => ({ ...prev, meetingLink: e.target.value }))}
                          placeholder="https://meet.google.com/..."
                          data-testid="input-new-commission-meeting-link"
                        />
                      </div>
                    </div>
                    <DialogFooter>
                      <DialogClose asChild>
                        <Button variant="outline">Cancel</Button>
                      </DialogClose>
                      <Button onClick={handleAddCommission} disabled={isCreatingCommission} data-testid="button-save-new-commission">
                        {isCreatingCommission ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
                        Add Commission
                      </Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
                )}
              </CardHeader>
              <CardContent>
                {isLoadingCommissions ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="w-6 h-6 animate-spin" />
                  </div>
                ) : commissions.length > 0 ? (
                  <div className="space-y-4">
                    {commissions.map((commission) => {
                      const members = getMembersForCommission(commission.id);
                      const isExpanded = expandedCommissions.includes(commission.id);
                      const commissioners = members.filter(m => m.role === "commissioner");
                      const deputies = members.filter(m => m.role === "deputy_commissioner");
                      const regularMembers = members.filter(m => m.role === "member");

                      return (
                        <Collapsible key={commission.id} open={isExpanded} onOpenChange={() => toggleCommissionExpanded(commission.id)}>
                          <div className="border rounded-xl overflow-visible" data-testid={`card-commission-${commission.id}`}>
                            <div className="flex items-center justify-between gap-4 p-4 flex-wrap">
                              <CollapsibleTrigger asChild>
                                <div className="flex items-center gap-3 cursor-pointer flex-1 min-w-0">
                                  <div className="w-10 h-10 rounded-full bg-gradient-to-br from-amber-500 to-orange-500 flex items-center justify-center text-white font-bold shrink-0">
                                    <Crown className="w-5 h-5" />
                                  </div>
                                  <div className="min-w-0">
                                    <p className="font-medium" data-testid={`text-commission-name-${commission.id}`}>{commission.name}</p>
                                    <div className="flex flex-wrap items-center gap-2 mt-1">
                                      <Badge variant="secondary" className="text-xs">{commission.slug}</Badge>
                                      <span className="text-xs text-muted-foreground">{members.length} member{members.length !== 1 ? "s" : ""}</span>
                                      {commission.description && (
                                        <span className="text-xs text-muted-foreground hidden sm:inline">- {commission.description}</span>
                                      )}
                                    </div>
                                  </div>
                                  {isExpanded ? <ChevronUp className="w-4 h-4 text-muted-foreground shrink-0" /> : <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />}
                                </div>
                              </CollapsibleTrigger>
                              {(isAdmin || isSEC) && (
                              <div className="flex items-center gap-2">
                                <Dialog open={editingCommission?.id === commission.id} onOpenChange={(open) => !open && setEditingCommission(null)}>
                                  <DialogTrigger asChild>
                                    <Button variant="ghost" size="icon" onClick={() => setEditingCommission(commission)} data-testid={`button-edit-commission-${commission.id}`}>
                                      <Pencil className="w-4 h-4" />
                                    </Button>
                                  </DialogTrigger>
                                  <DialogContent>
                                    <DialogHeader>
                                      <DialogTitle>Edit Commission</DialogTitle>
                                    </DialogHeader>
                                    <div className="space-y-4 py-4">
                                      <div className="space-y-2">
                                        <Label>Name</Label>
                                        <Input value={editingCommission?.name || ""} onChange={(e) => setEditingCommission(prev => prev ? { ...prev, name: e.target.value } : null)} data-testid="input-edit-commission-name" />
                                      </div>
                                      <div className="space-y-2">
                                        <Label>Slug</Label>
                                        <Input value={editingCommission?.slug || ""} onChange={(e) => setEditingCommission(prev => prev ? { ...prev, slug: e.target.value.toLowerCase().replace(/\s+/g, '-') } : null)} data-testid="input-edit-commission-slug" />
                                      </div>
                                      <div className="space-y-2">
                                        <Label>Description</Label>
                                        <Input value={editingCommission?.description || ""} onChange={(e) => setEditingCommission(prev => prev ? { ...prev, description: e.target.value } : null)} data-testid="input-edit-commission-description" />
                                      </div>
                                      <div className="space-y-2">
                                        <Label>Meeting Link</Label>
                                        <Input value={editingCommission?.meetingLink || ""} onChange={(e) => setEditingCommission(prev => prev ? { ...prev, meetingLink: e.target.value } : null)} data-testid="input-edit-commission-meeting-link" />
                                      </div>
                                    </div>
                                    <DialogFooter>
                                      <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
                                      <Button onClick={handleUpdateCommission} data-testid="button-save-edit-commission">Save Changes</Button>
                                    </DialogFooter>
                                  </DialogContent>
                                </Dialog>
                                <Button variant="ghost" size="icon" className="text-red-500" onClick={() => handleDeleteCommission(commission.id)} data-testid={`button-delete-commission-${commission.id}`}>
                                  <Trash2 className="w-4 h-4" />
                                </Button>
                              </div>
                              )}
                            </div>

                            <CollapsibleContent>
                              <div className="border-t px-4 pb-4 pt-3 space-y-4">
                                {/* Commissioners */}
                                {commissioners.length > 0 && (
                                  <div>
                                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Commissioners</p>
                                    <div className="space-y-2">
                                      {commissioners.map((m) => {
                                        const officer = getOfficerDetails(m.districtOfficerId);
                                        return (
                                          <div key={m.id} className="flex items-center justify-between gap-4 p-3 bg-amber-50 rounded-lg border border-amber-100 flex-wrap" data-testid={`member-${m.id}`}>
                                            <div className="flex items-center gap-3 min-w-0">
                                              <div className="w-8 h-8 rounded-full bg-amber-500 flex items-center justify-center text-white text-xs font-bold shrink-0">
                                                {getOfficerName(m.districtOfficerId).substring(0, 2).toUpperCase()}
                                              </div>
                                              <div className="min-w-0">
                                                <p className="font-medium text-sm">{getOfficerName(m.districtOfficerId)}</p>
                                                <div className="flex flex-wrap items-center gap-2">
                                                  <Badge variant="secondary" className={`text-xs ${getRoleBadgeVariant(m.role)}`}>{getRoleLabel(m.role)}</Badge>
                                                  {officer?.email && <span className="text-xs text-muted-foreground">{officer.email}</span>}
                                                </div>
                                              </div>
                                            </div>
                                            {(isAdmin || isSEC) && (
                                              <div className="flex items-center gap-2">
                                                <Select defaultValue={m.role} onValueChange={(val) => handleUpdateCommissionMemberRole(m.id, val)}>
                                                  <SelectTrigger className="w-[180px]" data-testid={`select-role-${m.id}`}>
                                                    <SelectValue />
                                                  </SelectTrigger>
                                                  <SelectContent>
                                                    <SelectItem value="commissioner">Commissioner</SelectItem>
                                                    <SelectItem value="deputy_commissioner">Deputy Commissioner</SelectItem>
                                                    <SelectItem value="member">Commission Member</SelectItem>
                                                  </SelectContent>
                                                </Select>
                                                <Button variant="ghost" size="icon" className="text-red-500" onClick={() => handleRemoveCommissionMember(m.id)} data-testid={`button-remove-member-${m.id}`}>
                                                  <Trash2 className="w-4 h-4" />
                                                </Button>
                                              </div>
                                            )}
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}

                                {/* Deputy Commissioners */}
                                {deputies.length > 0 && (
                                  <div>
                                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Deputy Commissioners</p>
                                    <div className="space-y-2">
                                      {deputies.map((m) => {
                                        const officer = getOfficerDetails(m.districtOfficerId);
                                        return (
                                          <div key={m.id} className="flex items-center justify-between gap-4 p-3 bg-blue-50 rounded-lg border border-blue-100 flex-wrap" data-testid={`member-${m.id}`}>
                                            <div className="flex items-center gap-3 min-w-0">
                                              <div className="w-8 h-8 rounded-full bg-blue-500 flex items-center justify-center text-white text-xs font-bold shrink-0">
                                                {getOfficerName(m.districtOfficerId).substring(0, 2).toUpperCase()}
                                              </div>
                                              <div className="min-w-0">
                                                <p className="font-medium text-sm">{getOfficerName(m.districtOfficerId)}</p>
                                                <div className="flex flex-wrap items-center gap-2">
                                                  <Badge variant="secondary" className={`text-xs ${getRoleBadgeVariant(m.role)}`}>{getRoleLabel(m.role)}</Badge>
                                                  {officer?.email && <span className="text-xs text-muted-foreground">{officer.email}</span>}
                                                </div>
                                              </div>
                                            </div>
                                            {(isAdmin || isSEC) && (
                                              <div className="flex items-center gap-2">
                                                <Select defaultValue={m.role} onValueChange={(val) => handleUpdateCommissionMemberRole(m.id, val)}>
                                                  <SelectTrigger className="w-[180px]" data-testid={`select-role-${m.id}`}>
                                                    <SelectValue />
                                                  </SelectTrigger>
                                                  <SelectContent>
                                                    <SelectItem value="commissioner">Commissioner</SelectItem>
                                                    <SelectItem value="deputy_commissioner">Deputy Commissioner</SelectItem>
                                                    <SelectItem value="member">Commission Member</SelectItem>
                                                  </SelectContent>
                                                </Select>
                                                <Button variant="ghost" size="icon" className="text-red-500" onClick={() => handleRemoveCommissionMember(m.id)} data-testid={`button-remove-member-${m.id}`}>
                                                  <Trash2 className="w-4 h-4" />
                                                </Button>
                                              </div>
                                            )}
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}

                                {/* Commission Members */}
                                {regularMembers.length > 0 && (
                                  <div>
                                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Commission Members</p>
                                    <div className="space-y-2">
                                      {regularMembers.map((m) => {
                                        const officer = getOfficerDetails(m.districtOfficerId);
                                        return (
                                          <div key={m.id} className="flex items-center justify-between gap-4 p-3 bg-slate-50 rounded-lg border flex-wrap" data-testid={`member-${m.id}`}>
                                            <div className="flex items-center gap-3 min-w-0">
                                              <div className="w-8 h-8 rounded-full bg-slate-400 flex items-center justify-center text-white text-xs font-bold shrink-0">
                                                {getOfficerName(m.districtOfficerId).substring(0, 2).toUpperCase()}
                                              </div>
                                              <div className="min-w-0">
                                                <p className="font-medium text-sm">{getOfficerName(m.districtOfficerId)}</p>
                                                <div className="flex flex-wrap items-center gap-2">
                                                  <Badge variant="secondary" className={`text-xs ${getRoleBadgeVariant(m.role)}`}>{getRoleLabel(m.role)}</Badge>
                                                  {officer?.email && <span className="text-xs text-muted-foreground">{officer.email}</span>}
                                                </div>
                                              </div>
                                            </div>
                                            {(isAdmin || isSEC) && (
                                              <div className="flex items-center gap-2">
                                                <Select defaultValue={m.role} onValueChange={(val) => handleUpdateCommissionMemberRole(m.id, val)}>
                                                  <SelectTrigger className="w-[180px]" data-testid={`select-role-${m.id}`}>
                                                    <SelectValue />
                                                  </SelectTrigger>
                                                  <SelectContent>
                                                    <SelectItem value="commissioner">Commissioner</SelectItem>
                                                    <SelectItem value="deputy_commissioner">Deputy Commissioner</SelectItem>
                                                    <SelectItem value="member">Commission Member</SelectItem>
                                                  </SelectContent>
                                                </Select>
                                                <Button variant="ghost" size="icon" className="text-red-500" onClick={() => handleRemoveCommissionMember(m.id)} data-testid={`button-remove-member-${m.id}`}>
                                                  <Trash2 className="w-4 h-4" />
                                                </Button>
                                              </div>
                                            )}
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}

                                {members.length === 0 && (
                                  <p className="text-sm text-muted-foreground text-center py-4">No members assigned to this commission yet.</p>
                                )}

                                {/* Add Member Button / Form */}
                                {(isAdmin || isSEC) && (
                                  <>
                                    {addingMemberToCommission === commission.id ? (
                                      <div className="border rounded-lg p-4 space-y-3 bg-slate-50">
                                        <p className="font-medium text-sm">Add Member to {commission.name}</p>
                                        <div className="flex items-center gap-2 flex-wrap">
                                          <Button
                                            variant={commMemberMode === "existing" ? "default" : "outline"}
                                            size="sm"
                                            onClick={() => setCommMemberMode("existing")}
                                            data-testid="button-mode-existing"
                                          >
                                            Existing Volunteer
                                          </Button>
                                          <Button
                                            variant={commMemberMode === "new" ? "default" : "outline"}
                                            size="sm"
                                            onClick={() => setCommMemberMode("new")}
                                            data-testid="button-mode-new"
                                          >
                                            New Volunteer
                                          </Button>
                                        </div>
                                        {commMemberMode === "existing" ? (
                                          <div className="space-y-2">
                                            <Label>Person</Label>
                                            <Select value={newMemberOfficerId} onValueChange={setNewMemberOfficerId}>
                                              <SelectTrigger data-testid="select-new-member-officer">
                                                <SelectValue placeholder="Select a person..." />
                                              </SelectTrigger>
                                              <SelectContent>
                                                {(districtOfficersList as DistrictOfficer[])
                                                  .filter(o => !members.some(m => m.districtOfficerId === o.id))
                                                  .sort((a, b) => a.name.localeCompare(b.name))
                                                  .map(o => (
                                                    <SelectItem key={o.id} value={String(o.id)}>
                                                      {o.name} ({o.position})
                                                    </SelectItem>
                                                  ))}
                                              </SelectContent>
                                            </Select>
                                          </div>
                                        ) : (
                                          <div className="space-y-3">
                                            <div className="space-y-2">
                                              <Label>Name *</Label>
                                              <Input
                                                value={newCommMember.name}
                                                onChange={(e) => setNewCommMember(prev => ({ ...prev, name: e.target.value }))}
                                                placeholder="Full name"
                                                data-testid="input-new-comm-member-name"
                                              />
                                            </div>
                                            <div className="space-y-2">
                                              <Label>Phone</Label>
                                              <Input
                                                value={newCommMember.phone}
                                                onChange={(e) => setNewCommMember(prev => ({ ...prev, phone: e.target.value }))}
                                                placeholder="Phone number"
                                                data-testid="input-new-comm-member-phone"
                                              />
                                            </div>
                                            <div className="space-y-2">
                                              <Label>Email</Label>
                                              <Input
                                                type="email"
                                                value={newCommMember.email}
                                                onChange={(e) => setNewCommMember(prev => ({ ...prev, email: e.target.value }))}
                                                placeholder="Email address"
                                                data-testid="input-new-comm-member-email"
                                              />
                                            </div>
                                          </div>
                                        )}
                                        <div className="space-y-2">
                                          <Label>Role</Label>
                                          <Select value={newMemberRole} onValueChange={setNewMemberRole}>
                                            <SelectTrigger data-testid="select-new-member-role">
                                              <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                              <SelectItem value="commissioner">Commissioner</SelectItem>
                                              <SelectItem value="deputy_commissioner">Deputy Commissioner</SelectItem>
                                              <SelectItem value="member">Commission Member</SelectItem>
                                            </SelectContent>
                                          </Select>
                                        </div>
                                        <div className="flex items-center gap-2 flex-wrap">
                                          <Button onClick={() => handleAddCommissionMember(commission.id)} data-testid="button-save-new-member">
                                            <Plus className="w-4 h-4 mr-2" /> Add
                                          </Button>
                                          <Button variant="outline" onClick={() => { setAddingMemberToCommission(null); setNewMemberOfficerId(""); setNewMemberRole("member"); setCommMemberMode("existing"); setNewCommMember({ name: "", phone: "", email: "" }); }}>
                                            Cancel
                                          </Button>
                                        </div>
                                      </div>
                                    ) : (
                                      <Button variant="outline" className="w-full" onClick={() => { setAddingMemberToCommission(commission.id); setNewMemberOfficerId(""); setNewMemberRole("member"); }} data-testid={`button-add-member-${commission.id}`}>
                                        <Plus className="w-4 h-4 mr-2" /> Add Commissioner / Deputy / Member
                                      </Button>
                                    )}
                                  </>
                                )}
                              </div>
                            </CollapsibleContent>
                          </div>
                        </Collapsible>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-center py-8 text-muted-foreground">
                    <Crown className="w-12 h-12 mx-auto mb-4 opacity-50" />
                    <p>No commissions created yet.</p>
                    {(isAdmin || isSEC) && <p className="text-sm">Click "Add Commission" to create your first commission.</p>}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="provision">
            <div className="space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Shield className="w-5 h-5 text-indigo-500" />
                    Leadership Google Resources
                  </CardTitle>
                  <CardDescription>
                    Create Google Calendars and Meet links for SEC, Commissioners, and District Leadership
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex items-center justify-between">
                    <p className="text-sm text-slate-600">
                      These resources provide dedicated calendars and meeting spaces for leadership coordination 
                      at each organizational level, separate from individual district or chapter resources.
                    </p>
                    <Button 
                      onClick={handleProvisionAllLeadership}
                      disabled={isProvisioningAllLeadership}
                      data-testid="button-provision-all-leadership"
                    >
                      {isProvisioningAllLeadership ? (
                        <Loader2 className="w-4 h-4 animate-spin mr-2" />
                      ) : (
                        <Plus className="w-4 h-4 mr-2" />
                      )}
                      Provision All
                    </Button>
                  </div>
                  
                  <div className="space-y-4">
                    {/* Portal/General Fraternity Resources */}
                    <div className="flex items-center justify-between p-4 bg-slate-50 rounded-lg border border-slate-200">
                      <div className="flex items-center gap-3">
                        <Home className="w-5 h-5 text-slate-600" />
                        <div>
                          <span className="font-medium text-slate-900">General Fraternity (Welcome Page)</span>
                          <p className="text-xs text-slate-600">Portal-wide calendar shown on welcome page</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="flex items-center gap-2">
                          {(portalSettings as any)?.portalCalendarId ? (
                            <Badge variant="secondary"><Calendar className="w-3 h-3 mr-1" /> Calendar</Badge>
                          ) : (
                            <Badge variant="outline" className="text-amber-600 border-amber-200">No Calendar</Badge>
                          )}
                          {(portalSettings as any)?.portalMeetingLink ? (
                            <Badge variant="secondary"><Video className="w-3 h-3 mr-1" /> Meet</Badge>
                          ) : (
                            <Badge variant="outline" className="text-amber-600 border-amber-200">No Meet</Badge>
                          )}
                        </div>
                        {!(portalSettings as any)?.portalCalendarId && (
                          <Button 
                            size="sm"
                            onClick={() => handleProvisionLeadership('portal')}
                            disabled={provisioningLevel === 'portal'}
                            data-testid="button-provision-portal"
                          >
                            {provisioningLevel === 'portal' ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Plus className="w-4 h-4 mr-1" />
                            )}
                            Create
                          </Button>
                        )}
                      </div>
                    </div>
                    
                    {/* SEC Resources */}
                    <div className="flex items-center justify-between p-4 bg-indigo-50 rounded-lg border border-indigo-100">
                      <div className="flex items-center gap-3">
                        <Shield className="w-5 h-5 text-indigo-600" />
                        <div>
                          <span className="font-medium text-indigo-900">SEC (Organization)</span>
                          <p className="text-xs text-indigo-600">Top-level leadership coordination</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="flex items-center gap-2">
                          {portalSettings?.googleCalendarId ? (
                            <Badge variant="secondary"><Calendar className="w-3 h-3 mr-1" /> Calendar</Badge>
                          ) : (
                            <Badge variant="outline" className="text-amber-600 border-amber-200">No Calendar</Badge>
                          )}
                          {portalSettings?.meetingLink ? (
                            <Badge variant="secondary"><Video className="w-3 h-3 mr-1" /> Meet</Badge>
                          ) : (
                            <Badge variant="outline" className="text-amber-600 border-amber-200">No Meet</Badge>
                          )}
                        </div>
                        {!portalSettings?.googleCalendarId && (
                          <Button 
                            size="sm"
                            onClick={() => handleProvisionLeadership('sec')}
                            disabled={provisioningLevel === 'sec'}
                            data-testid="button-provision-sec"
                          >
                            {provisioningLevel === 'sec' ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Plus className="w-4 h-4 mr-1" />
                            )}
                            Create
                          </Button>
                        )}
                      </div>
                    </div>
                    
                    {/* Commissioner Resources */}
                    <div className="flex items-center justify-between p-4 bg-purple-50 rounded-lg border border-purple-100">
                      <div className="flex items-center gap-3">
                        <Crown className="w-5 h-5 text-purple-600" />
                        <div>
                          <span className="font-medium text-purple-900">Commissioners</span>
                          <p className="text-xs text-purple-600">Regional oversight coordination</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="flex items-center gap-2">
                          {(portalSettings as any)?.commissionerCalendarId ? (
                            <Badge variant="secondary"><Calendar className="w-3 h-3 mr-1" /> Calendar</Badge>
                          ) : (
                            <Badge variant="outline" className="text-amber-600 border-amber-200">No Calendar</Badge>
                          )}
                          {(portalSettings as any)?.commissionerMeetingLink ? (
                            <Badge variant="secondary"><Video className="w-3 h-3 mr-1" /> Meet</Badge>
                          ) : (
                            <Badge variant="outline" className="text-amber-600 border-amber-200">No Meet</Badge>
                          )}
                        </div>
                        {!(portalSettings as any)?.commissionerCalendarId && (
                          <Button 
                            size="sm"
                            onClick={() => handleProvisionLeadership('commissioner')}
                            disabled={provisioningLevel === 'commissioner'}
                            data-testid="button-provision-commissioner"
                          >
                            {provisioningLevel === 'commissioner' ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Plus className="w-4 h-4 mr-1" />
                            )}
                            Create
                          </Button>
                        )}
                      </div>
                    </div>
                    
                    {/* District Leadership Resources */}
                    <div className="flex items-center justify-between p-4 bg-emerald-50 rounded-lg border border-emerald-100">
                      <div className="flex items-center gap-3">
                        <Users className="w-5 h-5 text-emerald-600" />
                        <div>
                          <span className="font-medium text-emerald-900">District Leadership</span>
                          <p className="text-xs text-emerald-600">DGM/ADGM coordination (all districts)</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="flex items-center gap-2">
                          {(portalSettings as any)?.districtLeadershipCalendarId ? (
                            <Badge variant="secondary"><Calendar className="w-3 h-3 mr-1" /> Calendar</Badge>
                          ) : (
                            <Badge variant="outline" className="text-amber-600 border-amber-200">No Calendar</Badge>
                          )}
                          {(portalSettings as any)?.districtLeadershipMeetingLink ? (
                            <Badge variant="secondary"><Video className="w-3 h-3 mr-1" /> Meet</Badge>
                          ) : (
                            <Badge variant="outline" className="text-amber-600 border-amber-200">No Meet</Badge>
                          )}
                        </div>
                        {!(portalSettings as any)?.districtLeadershipCalendarId && (
                          <Button 
                            size="sm"
                            onClick={() => handleProvisionLeadership('districtLeadership')}
                            disabled={provisioningLevel === 'districtLeadership'}
                            data-testid="button-provision-district-leadership"
                          >
                            {provisioningLevel === 'districtLeadership' ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Plus className="w-4 h-4 mr-1" />
                            )}
                            Create
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <MapPin className="w-5 h-5 text-emerald-500" />
                    District Google Resources
                  </CardTitle>
                  <CardDescription>
                    Configure Google Calendars and Meet links for all districts
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <p className="text-sm text-slate-600">
                    Each district can have its own Google Calendar and virtual meeting room. 
                    These resources help coordinate district-wide events and meetings.
                  </p>
                  
                  <div className="space-y-4">
                    {districts.map((dist) => {
                      const hasCalendar = !!(dist as any).googleCalendarId;
                      const hasMeetLink = !!(dist as any).meetingLink;
                      return (
                        <div key={dist.id} className="flex items-center justify-between p-3 bg-slate-50 rounded-lg">
                          <div className="flex items-center gap-3">
                            <MapPin className="w-4 h-4 text-emerald-600" />
                            <span className="font-medium">{dist.name}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            {hasCalendar ? (
                              <Badge variant="secondary">
                                <Calendar className="w-3 h-3 mr-1" /> Calendar
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="text-amber-600 border-amber-200">
                                No Calendar
                              </Badge>
                            )}
                            {hasMeetLink ? (
                              <Badge variant="secondary">
                                <Video className="w-3 h-3 mr-1" /> Meet
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="text-amber-600 border-amber-200">
                                No Meet Link
                              </Badge>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  
                  <div className="flex gap-2 flex-wrap">
                    <Button 
                      onClick={() => handleReprovisionAllDistrictCalendars(false)}
                      disabled={isReprovisioningAllDistricts}
                      data-testid="button-provision-district-calendars"
                    >
                      {isReprovisioningAllDistricts ? (
                        <>
                          <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                          Provisioning...
                        </>
                      ) : (
                        <>
                          <Calendar className="w-4 h-4 mr-2" />
                          Provision Missing Calendars
                        </>
                      )}
                    </Button>
                    <Button 
                      onClick={() => handleReprovisionAllDistrictCalendars(true)}
                      disabled={isReprovisioningAllDistricts}
                      variant="outline"
                      data-testid="button-force-recreate-district-calendars"
                    >
                      {isReprovisioningAllDistricts ? (
                        <>
                          <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                          Recreating...
                        </>
                      ) : (
                        <>
                          <RefreshCw className="w-4 h-4 mr-2" />
                          Force Recreate All Calendars
                        </>
                      )}
                    </Button>
                  </div>
                  
                  {districtProvisioningResult && (
                    <div className="mt-4 p-3 bg-slate-50 rounded-lg">
                      <p className="text-sm font-medium mb-2">{districtProvisioningResult.message}</p>
                      <div className="space-y-1">
                        {districtProvisioningResult.results.map((r) => (
                          <div key={r.districtId} className="flex items-center gap-2 text-xs">
                            {r.success ? (
                              <Check className="w-3 h-3 text-green-600" />
                            ) : (
                              <X className="w-3 h-3 text-red-600" />
                            )}
                            <span>{r.name}</span>
                            {r.error && <span className="text-red-500">({r.error})</span>}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  
                  <p className="text-sm text-slate-500">
                    To configure a district's calendar and meeting link, go to the Manage Districts tab and edit the district settings.
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Building2 className="w-5 h-5 text-blue-500" />
                    Chapter Google Resources
                  </CardTitle>
                  <CardDescription>
                    Create Google Calendars and Meet links for all chapters across all districts
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <p className="text-sm text-slate-600">
                    This will create a dedicated Google Calendar and Google Meet virtual room for each chapter 
                    that doesn't already have one. New chapters automatically get these resources when created.
                  </p>
                  
                  <div className="flex gap-2 flex-wrap">
                    <Button 
                      onClick={() => handleProvisionChapters(false)}
                      disabled={isProvisioningChapters}
                      data-testid="button-provision-chapters"
                    >
                      {isProvisioningChapters ? (
                        <>
                          <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                          Provisioning...
                        </>
                      ) : (
                        <>
                          <Calendar className="w-4 h-4 mr-2" />
                          Provision All Chapters
                        </>
                      )}
                    </Button>
                    <Button 
                      onClick={() => handleProvisionChapters(true)}
                      disabled={isProvisioningChapters}
                      variant="outline"
                      data-testid="button-force-recreate-calendars"
                    >
                      {isProvisioningChapters ? (
                        <>
                          <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                          Recreating...
                        </>
                      ) : (
                        <>
                          <RefreshCw className="w-4 h-4 mr-2" />
                          Force Recreate Calendars
                        </>
                      )}
                    </Button>
                  </div>
                  
                  {provisioningResult && (
                    <div className="mt-4 space-y-3">
                      <div className="p-3 bg-slate-50 rounded-lg">
                        <h4 className="font-medium text-slate-900">Summary</h4>
                        <div className="flex gap-4 mt-2 text-sm flex-wrap">
                          <span className="text-green-600">
                            {provisioningResult.summary.calendarsCreated} calendars created
                          </span>
                          <span className="text-blue-600">
                            {provisioningResult.summary.calendarsReused} calendars verified
                          </span>
                          <span className="text-purple-600">
                            {provisioningResult.summary.iCalUrlsSet} iCal URLs set
                          </span>
                          <span className="text-cyan-600">
                            {provisioningResult.summary.meetLinksCreated} Meet links created
                          </span>
                          {provisioningResult.summary.errors > 0 && (
                            <span className="text-red-600">
                              {provisioningResult.summary.errors} errors
                            </span>
                          )}
                        </div>
                      </div>
                      
                      <div className="max-h-48 overflow-y-auto space-y-1">
                        {provisioningResult.results.map((result) => (
                          <div 
                            key={result.chapterId}
                            className={`flex items-center justify-between text-sm p-2 rounded ${
                              result.error ? 'bg-red-50' : 'bg-green-50'
                            }`}
                          >
                            <span className="font-medium">{result.name}</span>
                            <div className="flex gap-2">
                              {result.calendarCreated && (
                                <Badge variant="secondary">
                                  <Calendar className="w-3 h-3 mr-1" /> Calendar
                                </Badge>
                              )}
                              {result.meetLinkCreated && (
                                <Badge variant="secondary">
                                  <Video className="w-3 h-3 mr-1" /> Meet
                                </Badge>
                              )}
                              {result.error && (
                                <Badge variant="destructive">{result.error}</Badge>
                              )}
                              {!result.calendarCreated && !result.meetLinkCreated && !result.error && (
                                <span className="text-slate-500">Already configured</span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          {isAdmin && (
            <TabsContent value="system-admins">
              <SystemAdminsTab />
            </TabsContent>
          )}

          {isAdmin && (
            <TabsContent value="data-cleanup">
              <DataCleanupTab />
            </TabsContent>
          )}

          {isAdmin && (
            <TabsContent value="ai-sources">
              <AiSourcesTab />
            </TabsContent>
          )}

        </Tabs>
      </main>
    </div>
  );
}

interface DupMember {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  memberType: string;
  status: string | null;
  attendanceCount: number;
  voteResponseCount: number;
}
interface DupGroup {
  chapterId: number;
  chapterName: string;
  normalizedName: string;
  canonicalId: number;
  members: DupMember[];
}
interface DupChapter {
  id: number;
  name: string;
  districtId: number | null;
  districtName: string | null;
  salesforceId: string | null;
  memberCount: number;
  officerCount: number;
  eventCount: number;
}
interface DupChapterGroup {
  key: string;
  reason: "salesforceId" | "name";
  chapters: DupChapter[];
}

function DataCleanupTab() {
  const { toast } = useToast();
  const { data, isLoading, refetch } = useQuery<{ groups: DupGroup[]; count: number }>({
    queryKey: ['/api/admin/duplicate-members'],
  });

  const mergeMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/merge-duplicate-members");
      return res.json() as Promise<{ groupsMerged: number; membersDeleted: number; attendanceReassigned: number; voteResponsesReassigned: number }>;
    },
    onSuccess: (r) => {
      toast({
        title: "Merge complete",
        description: `Merged ${r.groupsMerged} duplicate group${r.groupsMerged === 1 ? "" : "s"}, deleted ${r.membersDeleted} extra record${r.membersDeleted === 1 ? "" : "s"}, reassigned ${r.attendanceReassigned} attendance and ${r.voteResponsesReassigned} vote rows.`,
      });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/duplicate-members'] });
    },
    onError: (e: Error) => toast({ title: "Merge failed", description: e.message, variant: "destructive" }),
  });

  const groups = data?.groups || [];
  const totalExtras = groups.reduce((sum, g) => sum + Math.max(0, g.members.length - 1), 0);

  const { data: chapterDupData, isLoading: chapterDupLoading, refetch: refetchChapterDup } = useQuery<{ groups: DupChapterGroup[]; count: number }>({
    queryKey: ['/api/admin/duplicate-chapters'],
  });
  const chapterGroups = chapterDupData?.groups || [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Shield className="w-5 h-5" /> Data Cleanup
        </CardTitle>
        <CardDescription>
          Find chapter members that were imported as duplicates (same chapter, same name) and merge them into a single record.
          The merge keeps the row with the most complete info (email, phone, attendance, votes) and repoints any attendance and vote responses onto it before deleting the extras.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" onClick={() => refetch()} disabled={isLoading} data-testid="button-refresh-duplicates">
            {isLoading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <RefreshCw className="w-4 h-4 mr-2" />}
            Refresh
          </Button>
          <Button
            onClick={() => mergeMutation.mutate()}
            disabled={isLoading || mergeMutation.isPending || groups.length === 0}
            data-testid="button-merge-duplicates"
          >
            {mergeMutation.isPending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <CheckCircle className="w-4 h-4 mr-2" />}
            Merge all {groups.length > 0 ? `(${groups.length} groups, ${totalExtras} extras)` : ""}
          </Button>
        </div>

        {isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin" /> Scanning…
          </div>
        ) : groups.length === 0 ? (
          <div className="flex items-center gap-2 p-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-md text-sm text-emerald-800 dark:text-emerald-200">
            <CheckCircle className="w-4 h-4 flex-shrink-0" />
            <span>No duplicate chapter members found.</span>
          </div>
        ) : (
          <div className="space-y-3 max-h-[60vh] overflow-y-auto" data-testid="list-duplicate-groups">
            {groups.map((g) => (
              <div key={`mgrp-${g.chapterId}-${g.normalizedName}`} className="border rounded-md p-3" data-testid={`group-duplicate-${g.chapterId}-${g.canonicalId}`}>
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <div className="font-medium">{g.members[0]?.name}</div>
                    <div className="text-xs text-muted-foreground">{g.chapterName} · {g.members.length} records</div>
                  </div>
                  <Badge variant="outline">keep id {g.canonicalId}</Badge>
                </div>
                <div className="space-y-1">
                  {g.members.map((m) => (
                    <div
                      key={m.id}
                      className={`flex items-center justify-between gap-2 px-2 py-1 rounded text-xs ${m.id === g.canonicalId ? "bg-emerald-50 dark:bg-emerald-950/20" : "bg-muted/50"}`}
                      data-testid={`row-duplicate-member-${m.id}`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {m.id === g.canonicalId ? (
                          <Badge variant="secondary" className="text-[10px]">canonical</Badge>
                        ) : (
                          <Badge variant="destructive" className="text-[10px]">will delete</Badge>
                        )}
                        <code className="text-xs font-mono">{m.id}</code>
                        <span className="truncate">{m.email || <em className="text-muted-foreground">no email</em>}</span>
                        <span className="text-muted-foreground">{m.phone || ""}</span>
                      </div>
                      <div className="text-muted-foreground whitespace-nowrap">
                        {m.memberType} · {m.attendanceCount}A / {m.voteResponseCount}V
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="pt-6 border-t mt-2">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-base font-semibold">Duplicate Chapters</h3>
              <p className="text-xs text-muted-foreground">
                Chapters that share a Salesforce ID or have the same name within a district. These are flagged for review — deleting a chapter row also removes its officers, members, events, etc., so use Manage Chapters to delete whichever copy you don't want to keep.
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => refetchChapterDup()} disabled={chapterDupLoading} data-testid="button-refresh-duplicate-chapters">
              {chapterDupLoading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <RefreshCw className="w-4 h-4 mr-2" />}
              Refresh
            </Button>
          </div>

          {chapterDupLoading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin" /> Scanning…
            </div>
          ) : chapterGroups.length === 0 ? (
            <div className="flex items-center gap-2 p-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-md text-sm text-emerald-800 dark:text-emerald-200">
              <CheckCircle className="w-4 h-4 flex-shrink-0" />
              <span>No duplicate chapters found.</span>
            </div>
          ) : (
            <div className="space-y-3" data-testid="list-duplicate-chapters">
              {chapterGroups.map((g, gi) => {
                const keep = g.chapters[0];
                return (
                  <div key={`cgrp-${g.reason}-${g.key}-${gi}`} className="border rounded-md p-3" data-testid={`group-duplicate-chapter-${gi}`}>
                    <div className="flex items-center justify-between mb-2 gap-2 flex-wrap">
                      <div className="min-w-0">
                        <div className="font-medium">{g.chapters[0]?.name}</div>
                        <div className="text-xs text-muted-foreground">
                          duplicate by <strong>{g.reason === "salesforceId" ? "Salesforce ID" : "name"}</strong> — <code className="font-mono">{g.key}</code>
                        </div>
                      </div>
                      <Badge variant="outline">{g.chapters.length} rows · keep id {keep?.id}</Badge>
                    </div>
                    <div className="space-y-1">
                      {g.chapters.map((c, i) => (
                        <div
                          key={c.id}
                          className={`flex items-center justify-between gap-2 px-2 py-1 rounded text-xs ${i === 0 ? "bg-emerald-50 dark:bg-emerald-950/20" : "bg-amber-50 dark:bg-amber-950/20"}`}
                          data-testid={`row-duplicate-chapter-${c.id}`}
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-wrap">
                            {i === 0 ? (
                              <Badge variant="secondary" className="text-[10px]">most populated</Badge>
                            ) : (
                              <Badge variant="outline" className="text-[10px]">review</Badge>
                            )}
                            <code className="text-xs font-mono">{c.id}</code>
                            <span className="truncate font-medium">{c.name}</span>
                            <span className="text-muted-foreground">
                              {c.districtName ? `district: ${c.districtName}` : c.districtId == null ? "no district" : `district ${c.districtId}`}
                            </span>
                          </div>
                          <div className="text-muted-foreground whitespace-nowrap">
                            {c.memberCount}M / {c.officerCount}O / {c.eventCount}E
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function SystemAdminsTab() {
  const { toast } = useToast();
  const [newEmail, setNewEmail] = useState("");
  const [newName, setNewName] = useState("");

  const { data: systemAdmins = [], isLoading } = useQuery<{ id: number; email: string; name: string | null; addedBy: string | null; createdAt: string }[]>({
    queryKey: ['/api/system-admins'],
  });

  const addMutation = useMutation({
    mutationFn: async (data: { email: string; name: string }) => {
      const res = await apiRequest("POST", "/api/system-admins", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/system-admins'] });
      setNewEmail("");
      setNewName("");
      toast({ title: "Added", description: "System admin added successfully. They will need to log out and back in for changes to take effect." });
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const removeMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await apiRequest("DELETE", `/api/system-admins/${id}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/system-admins'] });
      toast({ title: "Removed", description: "System admin removed. They will need to log out and back in for changes to take effect." });
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const hardcodedAdmins = [
    { email: "michaelkgriffiths@gmail.com", label: "Built-in" },
    { email: "isaac.lipscomb@hq.kappasigma.org", label: "Built-in" },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Shield className="w-5 h-5" />
          System Administrators
        </CardTitle>
        <CardDescription>
          Manage accounts with full system administrator access. System admins can access all features, districts, and settings.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-700">Add New System Admin</h3>
          <div className="flex gap-3 flex-wrap">
            <Input
              data-testid="input-admin-email"
              placeholder="Email address"
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              className="max-w-xs"
            />
            <Input
              data-testid="input-admin-name"
              placeholder="Name (optional)"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="max-w-xs"
            />
            <Button
              data-testid="button-add-admin"
              onClick={() => {
                if (!newEmail.trim()) return;
                addMutation.mutate({ email: newEmail.trim(), name: newName.trim() });
              }}
              disabled={!newEmail.trim() || addMutation.isPending}
            >
              {addMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Plus className="w-4 h-4 mr-2" />}
              Add Admin
            </Button>
          </div>
        </div>

        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-700">Built-in Admins</h3>
          <p className="text-xs text-slate-500">These accounts always have admin access and cannot be removed.</p>
          <div className="space-y-2">
            {hardcodedAdmins.map((admin) => (
              <div key={admin.email} className="flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-200">
                <div className="flex items-center gap-3">
                  <Mail className="w-4 h-4 text-slate-400" />
                  <span className="text-sm font-medium">{admin.email}</span>
                </div>
                <Badge variant="secondary">{admin.label}</Badge>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-700">Additional Admins</h3>
          {isLoading ? (
            <div className="flex items-center gap-2 text-sm text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading...
            </div>
          ) : systemAdmins.length === 0 ? (
            <p className="text-sm text-slate-500">No additional system admins have been added yet.</p>
          ) : (
            <div className="space-y-2">
              {systemAdmins.map((admin) => (
                <div key={admin.id} data-testid={`row-admin-${admin.id}`} className="flex items-center justify-between p-3 bg-white rounded-lg border border-slate-200">
                  <div className="flex items-center gap-3">
                    <Mail className="w-4 h-4 text-slate-400" />
                    <div>
                      <span className="text-sm font-medium">{admin.email}</span>
                      {admin.name && <span className="text-xs text-slate-500 ml-2">({admin.name})</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {admin.addedBy && (
                      <span className="text-xs text-slate-400">Added by {admin.addedBy}</span>
                    )}
                    <Button
                      data-testid={`button-remove-admin-${admin.id}`}
                      variant="ghost"
                      size="sm"
                      onClick={() => removeMutation.mutate(admin.id)}
                      disabled={removeMutation.isPending}
                      className="text-red-500 hover:text-red-700 hover:bg-red-50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}


function KappaSigLoginCard() {
  const { toast } = useToast();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [isUpdating, setIsUpdating] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  const { data: status, isLoading } = useQuery<{ hasSaved: boolean; username: string | null }>({
    queryKey: ["/api/salesforce/credentials/status"],
  });

  const saveMutation = useMutation({
    mutationFn: () => apiRequest("POST", "/api/salesforce/credentials", { username, password }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/salesforce/credentials/status"] });
      toast({ title: "Credentials saved", description: "Your kappasig.net login was updated." });
      setPassword("");
      setUsername("");
      setIsUpdating(false);
      setTestResult(null);
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const removeMutation = useMutation({
    mutationFn: () => apiRequest("DELETE", "/api/salesforce/credentials"),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/salesforce/credentials/status"] });
      toast({ title: "Credentials removed" });
      setTestResult(null);
    },
  });

  const testMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/kappasig/test-connection");
      return res.json();
    },
    onSuccess: (data: { ok: boolean; username?: string; message?: string }) => {
      setTestResult({ ok: !!data.ok, message: data.ok ? `Login successful for ${data.username}` : (data.message || "Login failed") });
    },
    onError: (e: any) => {
      const msg = e?.message || "Login failed";
      setTestResult({ ok: false, message: msg });
    },
  });

  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Shield className="w-5 h-5 text-indigo-500" />
          My KappaSig.net Login
        </CardTitle>
        <CardDescription>
          Your personal kappasig.net credentials are used to pull chapter rosters, invoices, dashboards, and resources. Stored AES-encrypted; only used to log in on your behalf.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading…
          </div>
        ) : status?.hasSaved && !isUpdating ? (
          <div className="space-y-3">
            <div className="flex items-center gap-3 p-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-lg">
              <CheckCircle className="w-5 h-5 text-emerald-600 flex-shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-emerald-800 dark:text-emerald-200">Credentials saved</p>
                <p className="text-xs text-emerald-700 dark:text-emerald-300 truncate" data-testid="text-ks-username">{status.username}</p>
              </div>
            </div>

            {testResult && (
              <div
                className={`flex items-start gap-2 p-3 rounded-lg border text-sm ${
                  testResult.ok
                    ? "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
                    : "bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200"
                }`}
                data-testid="text-ks-test-result"
              >
                {testResult.ok ? <CheckCircle className="w-4 h-4 mt-0.5 flex-shrink-0" /> : <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />}
                <span>{testResult.message}</span>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => { setTestResult(null); testMutation.mutate(); }}
                disabled={testMutation.isPending}
                data-testid="button-test-ks-connection"
              >
                {testMutation.isPending ? (
                  <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Testing… (15–30s)</>
                ) : (
                  <><CheckCircle className="w-4 h-4 mr-2" /> Test Connection</>
                )}
              </Button>
              <Button
                variant="outline"
                onClick={() => { setIsUpdating(true); setUsername(status.username || ""); setPassword(""); setTestResult(null); }}
                data-testid="button-update-ks-creds"
              >
                <RefreshCw className="w-4 h-4 mr-2" /> Re-authenticate
              </Button>
              <Button
                variant="ghost"
                className="text-red-600 hover:text-red-700 hover:bg-red-50"
                onClick={() => removeMutation.mutate()}
                disabled={removeMutation.isPending}
                data-testid="button-remove-ks-creds-settings"
              >
                <Trash2 className="w-4 h-4 mr-2" /> Remove
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {!status?.hasSaved && (
              <div className="flex items-start gap-2 p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg text-sm text-amber-800 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                <span>No kappasig.net login is saved yet. Add it here to enable roster/invoice/dashboard data pulls.</span>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="ks-settings-username">kappasig.net username (email)</Label>
              <Input
                id="ks-settings-username"
                type="email"
                placeholder="you@example.com"
                value={username}
                onChange={e => setUsername(e.target.value)}
                data-testid="input-ks-settings-username"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ks-settings-password">Password</Label>
              <Input
                id="ks-settings-password"
                type="password"
                placeholder="••••••••"
                value={password}
                onChange={e => setPassword(e.target.value)}
                data-testid="input-ks-settings-password"
              />
              <p className="text-xs text-muted-foreground">Encrypted at rest. Never displayed again after saving.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => saveMutation.mutate()}
                disabled={!username.trim() || !password.trim() || saveMutation.isPending}
                data-testid="button-save-ks-creds-settings"
              >
                {saveMutation.isPending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                Save Credentials
              </Button>
              {isUpdating && (
                <Button variant="ghost" onClick={() => { setIsUpdating(false); setUsername(""); setPassword(""); }}>
                  Cancel
                </Button>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
