import { useState, useMemo } from "react";
import { Sidebar } from "@/components/Sidebar";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription, DialogClose } from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import {
  Search, Users, Pencil, ArrowRightLeft, Shield, Crown, UserCheck, Mail, Phone,
  Filter, X, ChevronDown, ChevronUp, Plus, Trash2, Building2
} from "lucide-react";

interface CommissionAssignment {
  membershipId: number;
  commissionId: number;
  commissionName: string;
  role: string;
}

interface ManagedVolunteer {
  id: number;
  districtId: number | null;
  name: string;
  position: string;
  additionalPositions: string[] | null;
  districtRole: string | null;
  phone: string | null;
  email: string | null;
  canAccessSettings: boolean | null;
  positionCode: string;
  positionName: string | null;
  positionType: string | null;
  districtName: string | null;
  commissions: CommissionAssignment[];
}

interface OfficerPosition {
  id: number;
  code: string;
  name: string;
  type: string;
  hierarchyLevel: number;
  isActive: boolean;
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

function getPositionTypeColor(type: string | null): string {
  switch (type) {
    case "sec": return "bg-indigo-100 text-indigo-700 dark:bg-indigo-900 dark:text-indigo-300";
    case "commissioner": return "bg-purple-100 text-purple-700 dark:bg-purple-900 dark:text-purple-300";
    case "district": return "bg-amber-100 text-amber-700 dark:bg-amber-900 dark:text-amber-300";
    case "chapter": return "bg-emerald-100 text-emerald-700 dark:bg-emerald-900 dark:text-emerald-300";
    default: return "bg-muted text-muted-foreground";
  }
}

function getPositionTypeIcon(type: string | null) {
  switch (type) {
    case "sec": return Shield;
    case "commissioner": return UserCheck;
    case "district": return Crown;
    case "chapter": return Building2;
    default: return Users;
  }
}

function EditVolunteerDialog({
  volunteer,
  isOpen,
  onClose,
  officerPositions,
  districts,
  commissions,
}: {
  volunteer: ManagedVolunteer;
  isOpen: boolean;
  onClose: () => void;
  officerPositions: OfficerPosition[];
  districts: District[];
  commissions: Commission[];
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [name, setName] = useState(volunteer.name);
  const [email, setEmail] = useState(volunteer.email || "");
  const [phone, setPhone] = useState(volunteer.phone || "");
  const [position, setPosition] = useState(volunteer.positionCode);
  const [districtId, setDistrictId] = useState(volunteer.districtId ? String(volunteer.districtId) : "none");
  const [additionalPositions, setAdditionalPositions] = useState<string[]>(volunteer.additionalPositions || []);
  const [showAdditionalRoles, setShowAdditionalRoles] = useState(false);

  const activePositions = officerPositions.filter(p => p.isActive);

  const updateMutation = useMutation({
    mutationFn: async () => {
      return apiRequest("PATCH", `/api/volunteers/${volunteer.id}/assignments`, {
        name,
        email: email || null,
        phone: phone || null,
        position,
        districtId: districtId === "none" ? null : Number(districtId),
        additionalPositions,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/volunteers/managed"] });
      queryClient.invalidateQueries({ queryKey: ["/api/district-officers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/district-officers/with-positions"] });
      toast({ title: "Success", description: `${name} has been updated` });
      onClose();
    },
    onError: (err: any) => {
      const msg = err?.message || "Failed to update volunteer";
      toast({ title: "Error", description: msg, variant: "destructive" });
    },
  });

  const toggleAdditionalPosition = (code: string) => {
    setAdditionalPositions(prev =>
      prev.includes(code) ? prev.filter(c => c !== code) : [...prev, code]
    );
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit Volunteer</DialogTitle>
          <DialogDescription>Update volunteer details, position, district assignment, and additional roles</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label>Name</Label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              data-testid="input-edit-volunteer-name"
            />
          </div>
          <div className="space-y-2">
            <Label>Email</Label>
            <Input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              type="email"
              data-testid="input-edit-volunteer-email"
            />
          </div>
          <div className="space-y-2">
            <Label>Phone</Label>
            <Input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              data-testid="input-edit-volunteer-phone"
            />
          </div>
          <div className="space-y-2">
            <Label>Primary Position</Label>
            <Select value={position} onValueChange={setPosition}>
              <SelectTrigger data-testid="select-edit-volunteer-position">
                <SelectValue placeholder="Select position" />
              </SelectTrigger>
              <SelectContent>
                {activePositions.map(p => (
                  <SelectItem key={p.code} value={p.code}>{p.name} ({p.code})</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>District Assignment</Label>
            <Select value={districtId} onValueChange={setDistrictId}>
              <SelectTrigger data-testid="select-edit-volunteer-district">
                <SelectValue placeholder="Select district" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No District</SelectItem>
                {districts.map(d => (
                  <SelectItem key={d.id} value={String(d.id)}>{d.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Button
              variant="outline"
              className="w-full justify-between"
              onClick={() => setShowAdditionalRoles(!showAdditionalRoles)}
              data-testid="button-toggle-additional-roles"
            >
              <span>Additional Roles ({additionalPositions.length})</span>
              {showAdditionalRoles ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </Button>
            {showAdditionalRoles && (
              <div className="border rounded-md p-3 space-y-2 max-h-48 overflow-y-auto">
                {activePositions
                  .filter(p => p.code !== position)
                  .map(p => (
                    <div key={p.code} className="flex items-center gap-2">
                      <Checkbox
                        id={`add-role-${p.code}`}
                        checked={additionalPositions.includes(p.code)}
                        onCheckedChange={() => toggleAdditionalPosition(p.code)}
                        data-testid={`checkbox-additional-role-${p.code}`}
                      />
                      <label htmlFor={`add-role-${p.code}`} className="text-sm cursor-pointer flex-1">
                        {p.name} ({p.code})
                      </label>
                      <Badge variant="outline" className={`text-xs ${getPositionTypeColor(p.type)}`}>
                        {p.type}
                      </Badge>
                    </div>
                  ))}
              </div>
            )}
          </div>

          {volunteer.commissions.length > 0 && (
            <div className="space-y-2">
              <Label>Commission Assignments</Label>
              <div className="space-y-1">
                {volunteer.commissions.map(c => (
                  <div key={c.membershipId} className="flex items-center justify-between gap-2 p-2 border rounded-md">
                    <div>
                      <span className="text-sm font-medium">{c.commissionName}</span>
                      <Badge variant="outline" className="ml-2 text-xs">{c.role.replace(/_/g, ' ')}</Badge>
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">Commission assignments can be managed from the Commissioners page</p>
            </div>
          )}
        </div>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button
            onClick={() => updateMutation.mutate()}
            disabled={updateMutation.isPending || !name.trim()}
            data-testid="button-save-volunteer"
          >
            {updateMutation.isPending ? "Saving..." : "Save Changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReassignDialog({
  volunteers,
  isOpen,
  onClose,
  districts,
}: {
  volunteers: ManagedVolunteer[];
  isOpen: boolean;
  onClose: () => void;
  districts: District[];
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [targetDistrictId, setTargetDistrictId] = useState<string>("none");

  const reassignMutation = useMutation({
    mutationFn: async () => {
      const newDistrictId = targetDistrictId === "none" ? null : Number(targetDistrictId);
      const promises = volunteers.map(v =>
        apiRequest("PATCH", `/api/volunteers/${v.id}/assignments`, { districtId: newDistrictId })
      );
      await Promise.all(promises);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/volunteers/managed"] });
      queryClient.invalidateQueries({ queryKey: ["/api/district-officers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/district-officers/with-positions"] });
      toast({ title: "Success", description: `${volunteers.length} volunteer(s) reassigned` });
      onClose();
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to reassign volunteers", variant: "destructive" });
    },
  });

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reassign Volunteers</DialogTitle>
          <DialogDescription>Move {volunteers.length} selected volunteer(s) to a different district</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <Label>Selected Volunteers</Label>
            <div className="border rounded-md p-3 max-h-32 overflow-y-auto space-y-1">
              {volunteers.map(v => (
                <div key={v.id} className="text-sm">{v.name} ({v.positionName || v.positionCode})</div>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <Label>Target District</Label>
            <Select value={targetDistrictId} onValueChange={setTargetDistrictId}>
              <SelectTrigger data-testid="select-reassign-district">
                <SelectValue placeholder="Select target district" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No District (Unassign)</SelectItem>
                {districts.map(d => (
                  <SelectItem key={d.id} value={String(d.id)}>{d.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button
            onClick={() => reassignMutation.mutate()}
            disabled={reassignMutation.isPending}
            data-testid="button-confirm-reassign"
          >
            {reassignMutation.isPending ? "Reassigning..." : "Reassign"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function VolunteerManagement() {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [searchQuery, setSearchQuery] = useState("");
  const [filterType, setFilterType] = useState<string>("all");
  const [filterDistrict, setFilterDistrict] = useState<string>("all");
  const [showFilters, setShowFilters] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [editingVolunteer, setEditingVolunteer] = useState<ManagedVolunteer | null>(null);
  const [showReassignDialog, setShowReassignDialog] = useState(false);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const { data: volunteers = [], isLoading } = useQuery<ManagedVolunteer[]>({
    queryKey: ["/api/volunteers/managed"],
  });

  const { data: officerPositions = [] } = useQuery<OfficerPosition[]>({
    queryKey: ["/api/officer-positions"],
  });

  const { data: districts = [] } = useQuery<District[]>({
    queryKey: ["/api/districts"],
  });

  const { data: commissions = [] } = useQuery<Commission[]>({
    queryKey: ["/api/commissions"],
  });

  const filteredVolunteers = useMemo(() => {
    let list = volunteers;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(v =>
        v.name.toLowerCase().includes(q) ||
        (v.email && v.email.toLowerCase().includes(q)) ||
        (v.phone && v.phone.includes(q)) ||
        (v.positionName && v.positionName.toLowerCase().includes(q)) ||
        v.positionCode.toLowerCase().includes(q)
      );
    }

    if (filterType !== "all") {
      list = list.filter(v => v.positionType === filterType);
    }

    if (filterDistrict !== "all") {
      if (filterDistrict === "unassigned") {
        list = list.filter(v => !v.districtId);
      } else {
        list = list.filter(v => v.districtId === Number(filterDistrict));
      }
    }

    return list.sort((a, b) => a.name.localeCompare(b.name));
  }, [volunteers, searchQuery, filterType, filterDistrict]);

  const positionTypes = useMemo(() => {
    const types = new Set(volunteers.map(v => v.positionType).filter(Boolean));
    return Array.from(types) as string[];
  }, [volunteers]);

  const toggleSelection = (id: number) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === filteredVolunteers.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredVolunteers.map(v => v.id)));
    }
  };

  const selectedVolunteers = volunteers.filter(v => selectedIds.has(v.id));

  const deleteOfficerMutation = useMutation({
    mutationFn: async (id: number) => {
      return apiRequest("DELETE", `/api/district/officers/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/volunteers/managed"] });
      queryClient.invalidateQueries({ queryKey: ["/api/district-officers"] });
      toast({ title: "Success", description: "Volunteer removed" });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to remove volunteer", variant: "destructive" });
    },
  });

  const isSystemAdmin = (user as any)?.isSystemAdmin === true;

  return (
    <div className="flex min-h-screen bg-background">
      <Sidebar />
      <main className="flex-1 md:ml-64 p-4 md:p-6 overflow-y-auto">
        <div className="max-w-6xl mx-auto space-y-6">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2" data-testid="heading-volunteer-management">
              <Users className="w-6 h-6" />
              Volunteer Management
            </h1>
            <p className="text-muted-foreground mt-1">
              Search, edit roles, and reassign volunteers across districts and commissions
            </p>
          </div>

          <Card>
            <CardContent className="p-4 space-y-4">
              <div className="flex items-center gap-2 flex-wrap">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input
                    placeholder="Search by name, email, phone, or position..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-9"
                    data-testid="input-search-volunteers"
                  />
                </div>
                <Button
                  variant="outline"
                  onClick={() => setShowFilters(!showFilters)}
                  className="toggle-elevate"
                  data-testid="button-toggle-filters"
                >
                  <Filter className="w-4 h-4 mr-2" />
                  Filters
                  {(filterType !== "all" || filterDistrict !== "all") && (
                    <Badge variant="secondary" className="ml-2">{
                      [filterType !== "all", filterDistrict !== "all"].filter(Boolean).length
                    }</Badge>
                  )}
                </Button>
                {selectedIds.size > 0 && (
                  <Button
                    variant="outline"
                    onClick={() => setShowReassignDialog(true)}
                    data-testid="button-bulk-reassign"
                  >
                    <ArrowRightLeft className="w-4 h-4 mr-2" />
                    Reassign ({selectedIds.size})
                  </Button>
                )}
              </div>

              {showFilters && (
                <div className="flex items-center gap-3 flex-wrap p-3 border rounded-md bg-muted/30">
                  <div className="space-y-1 min-w-[160px]">
                    <Label className="text-xs text-muted-foreground">Position Type</Label>
                    <Select value={filterType} onValueChange={setFilterType}>
                      <SelectTrigger data-testid="select-filter-type">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Types</SelectItem>
                        {positionTypes.map(t => (
                          <SelectItem key={t} value={t}>{t.charAt(0).toUpperCase() + t.slice(1)}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1 min-w-[160px]">
                    <Label className="text-xs text-muted-foreground">District</Label>
                    <Select value={filterDistrict} onValueChange={setFilterDistrict}>
                      <SelectTrigger data-testid="select-filter-district">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Districts</SelectItem>
                        <SelectItem value="unassigned">Unassigned</SelectItem>
                        {districts.map(d => (
                          <SelectItem key={d.id} value={String(d.id)}>{d.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {(filterType !== "all" || filterDistrict !== "all") && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="self-end"
                      onClick={() => { setFilterType("all"); setFilterDistrict("all"); }}
                      data-testid="button-clear-filters"
                    >
                      <X className="w-4 h-4 mr-1" /> Clear
                    </Button>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-4 flex-wrap pb-3">
              <div>
                <CardTitle className="text-lg">
                  Volunteers ({filteredVolunteers.length})
                </CardTitle>
                <CardDescription>
                  {selectedIds.size > 0 ? `${selectedIds.size} selected` : "Click to expand details, use checkboxes for bulk actions"}
                </CardDescription>
              </div>
              {filteredVolunteers.length > 0 && (
                <div className="flex items-center gap-2">
                  <Checkbox
                    checked={selectedIds.size === filteredVolunteers.length && filteredVolunteers.length > 0}
                    onCheckedChange={toggleSelectAll}
                    data-testid="checkbox-select-all"
                  />
                  <Label className="text-sm text-muted-foreground cursor-pointer" onClick={toggleSelectAll}>
                    Select All
                  </Label>
                </div>
              )}
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <div className="space-y-3">
                  {[1,2,3,4,5].map(i => (
                    <Skeleton key={i} className="h-16 w-full rounded-lg" />
                  ))}
                </div>
              ) : filteredVolunteers.length === 0 ? (
                <div className="text-center py-12 text-muted-foreground">
                  <Users className="w-12 h-12 mx-auto mb-4 opacity-50" />
                  <p className="font-medium">No volunteers found</p>
                  <p className="text-sm">Try adjusting your search or filters</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredVolunteers.map((volunteer) => {
                    const isExpanded = expandedId === volunteer.id;
                    const TypeIcon = getPositionTypeIcon(volunteer.positionType);

                    return (
                      <div
                        key={volunteer.id}
                        className="border rounded-lg transition-colors"
                        data-testid={`volunteer-row-${volunteer.id}`}
                      >
                        <div className="flex items-center gap-3 p-3">
                          <Checkbox
                            checked={selectedIds.has(volunteer.id)}
                            onCheckedChange={() => toggleSelection(volunteer.id)}
                            onClick={(e) => e.stopPropagation()}
                            data-testid={`checkbox-volunteer-${volunteer.id}`}
                          />
                          <button
                            className="flex-1 flex items-center gap-3 text-left min-w-0"
                            onClick={() => setExpandedId(isExpanded ? null : volunteer.id)}
                            data-testid={`button-expand-volunteer-${volunteer.id}`}
                          >
                            <div className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${getPositionTypeColor(volunteer.positionType)}`}>
                              <TypeIcon className="w-4 h-4" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-medium truncate">{volunteer.name}</span>
                                <Badge variant="secondary" className="text-xs">
                                  {volunteer.positionName || volunteer.positionCode}
                                </Badge>
                                {(volunteer.additionalPositions?.length ?? 0) > 0 && (
                                  <Badge variant="outline" className="text-xs">
                                    +{volunteer.additionalPositions!.length} role{volunteer.additionalPositions!.length > 1 ? 's' : ''}
                                  </Badge>
                                )}
                              </div>
                              <div className="flex items-center gap-3 text-sm text-muted-foreground mt-0.5 flex-wrap">
                                {volunteer.districtName && (
                                  <span className="truncate">{volunteer.districtName}</span>
                                )}
                                {volunteer.commissions.length > 0 && (
                                  <span>{volunteer.commissions.length} commission{volunteer.commissions.length > 1 ? 's' : ''}</span>
                                )}
                                {!volunteer.districtName && volunteer.commissions.length === 0 && (
                                  <span className="text-orange-500 dark:text-orange-400">Unassigned</span>
                                )}
                              </div>
                            </div>
                            {isExpanded ? <ChevronUp className="w-4 h-4 flex-shrink-0 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 flex-shrink-0 text-muted-foreground" />}
                          </button>
                          <div className="flex items-center gap-1 flex-shrink-0">
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => setEditingVolunteer(volunteer)}
                              data-testid={`button-edit-volunteer-${volunteer.id}`}
                            >
                              <Pencil className="w-4 h-4" />
                            </Button>
                            {isSystemAdmin && (
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => {
                                  if (confirm(`Are you sure you want to remove ${volunteer.name}? This cannot be undone.`)) {
                                    deleteOfficerMutation.mutate(volunteer.id);
                                  }
                                }}
                                data-testid={`button-delete-volunteer-${volunteer.id}`}
                              >
                                <Trash2 className="w-4 h-4 text-destructive" />
                              </Button>
                            )}
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="px-3 pb-3 border-t pt-3 space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                              <div className="space-y-2">
                                <Label className="text-xs text-muted-foreground">Contact</Label>
                                <div className="space-y-1">
                                  {volunteer.email ? (
                                    <a href={`mailto:${volunteer.email}`} className="flex items-center gap-2 text-sm hover:text-foreground text-muted-foreground" data-testid={`link-email-${volunteer.id}`}>
                                      <Mail className="w-3.5 h-3.5" /> {volunteer.email}
                                    </a>
                                  ) : (
                                    <span className="text-sm text-muted-foreground flex items-center gap-2"><Mail className="w-3.5 h-3.5" /> No email</span>
                                  )}
                                  {volunteer.phone ? (
                                    <a href={`tel:${volunteer.phone.replace(/\D/g, '')}`} className="flex items-center gap-2 text-sm hover:text-foreground text-muted-foreground" data-testid={`link-phone-${volunteer.id}`}>
                                      <Phone className="w-3.5 h-3.5" /> {formatPhoneNumber(volunteer.phone)}
                                    </a>
                                  ) : (
                                    <span className="text-sm text-muted-foreground flex items-center gap-2"><Phone className="w-3.5 h-3.5" /> No phone</span>
                                  )}
                                </div>
                              </div>
                              <div className="space-y-2">
                                <Label className="text-xs text-muted-foreground">District</Label>
                                <p className="text-sm">
                                  {volunteer.districtName || <span className="text-orange-500 dark:text-orange-400">Not assigned to a district</span>}
                                </p>
                              </div>
                            </div>

                            {(volunteer.additionalPositions?.length ?? 0) > 0 && (
                              <div className="space-y-2">
                                <Label className="text-xs text-muted-foreground">Additional Roles</Label>
                                <div className="flex flex-wrap gap-1">
                                  {volunteer.additionalPositions!.map(code => {
                                    const pos = officerPositions.find(p => p.code === code);
                                    return (
                                      <Badge key={code} variant="outline" className="text-xs">
                                        {pos?.name || code}
                                      </Badge>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            {volunteer.commissions.length > 0 && (
                              <div className="space-y-2">
                                <Label className="text-xs text-muted-foreground">Commission Assignments</Label>
                                <div className="flex flex-wrap gap-2">
                                  {volunteer.commissions.map(c => (
                                    <Badge key={c.membershipId} variant="secondary" className="text-xs">
                                      {c.commissionName} ({c.role.replace(/_/g, ' ')})
                                    </Badge>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </main>

      {editingVolunteer && (
        <EditVolunteerDialog
          volunteer={editingVolunteer}
          isOpen={true}
          onClose={() => setEditingVolunteer(null)}
          officerPositions={officerPositions}
          districts={districts}
          commissions={commissions}
        />
      )}

      {showReassignDialog && selectedVolunteers.length > 0 && (
        <ReassignDialog
          volunteers={selectedVolunteers}
          isOpen={true}
          onClose={() => { setShowReassignDialog(false); setSelectedIds(new Set()); }}
          districts={districts}
        />
      )}
    </div>
  );
}
