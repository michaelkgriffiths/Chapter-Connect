import { Sidebar } from "@/components/Sidebar";
import { useAllChapters, useUpdateChapter, useDeleteChapter, useCreateChapter } from "@/hooks/use-chapters";
import { useOfficers, useCreateOfficer, useUpdateOfficer, useDeleteOfficer } from "@/hooks/use-officers";
import { useDistrict } from "@/hooks/use-district";
import { useDistrict as useDistrictContext } from "@/contexts/DistrictContext";
import { useOfficerPositions } from "@/hooks/use-officer-positions";
import { useSearch, Link } from "wouter";
import { ArrowLeft, ChevronDown, ChevronRight } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogClose, DialogDescription } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { useState, useMemo } from "react";
import { Building2, Users, Plus, Pencil, Trash2, Phone, Mail, User, Upload, AlertCircle, CheckCircle } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Chapter, Officer } from "@shared/schema";
import { parseOfficerTSV, normalizeChapterName, type ParsedOfficerRow } from "@shared/officerImport";
import { formatPhoneNumber } from "@/lib/formatters";
import { KappaSigChapterSearchButton } from "@/components/KappaSigChapterSearchButton";
import { KappaSigOfficerImportButton } from "@/components/KappaSigOfficerImportButton";

const CHAPTER_POSITION_ORDER = ["AA", "GM", "GP", "GMC", "GS", "GT", "AAA", "COND", "GUARD", "FACE", "AGC", "CQ", "RUSH", "AGS", "AGT"];
const DISTRICT_POSITION_ORDER = ["DGM", "ADGM"];

function sortOfficers(officers: Officer[], isDistrict: boolean = false): Officer[] {
  const priorityOrder = isDistrict ? DISTRICT_POSITION_ORDER : CHAPTER_POSITION_ORDER;
  
  return [...officers].sort((a, b) => {
    const aIndex = priorityOrder.indexOf(a.position);
    const bIndex = priorityOrder.indexOf(b.position);
    
    // Both have priority positions - sort by their order
    if (aIndex !== -1 && bIndex !== -1) {
      return aIndex - bIndex;
    }
    // Only a has priority - a comes first
    if (aIndex !== -1) return -1;
    // Only b has priority - b comes first
    if (bIndex !== -1) return 1;
    // Neither has priority - sort alphabetically by position
    return a.position.localeCompare(b.position);
  });
}

interface PositionOption {
  value: string;
  label: string;
}

interface District {
  id: number;
  name: string;
  slug: string;
}

function ChapterCard({ chapter, districtName, chapterPositions, districts }: { chapter: Chapter; districtName: string; chapterPositions: PositionOption[]; districts: District[] }) {
  const { toast } = useToast();
  const { data: officers = [], isLoading: isLoadingOfficers } = useOfficers(chapter.id);
  const { mutateAsync: updateChapter } = useUpdateChapter();
  const { mutateAsync: createOfficer, isPending: isCreating } = useCreateOfficer(chapter.id);
  const { mutateAsync: updateOfficer } = useUpdateOfficer(chapter.id);
  const { mutateAsync: deleteOfficer } = useDeleteOfficer(chapter.id);
  const { mutateAsync: deleteChapter, isPending: isDeleting } = useDeleteChapter();

  const [isEditingChapter, setIsEditingChapter] = useState(false);
  const [chapterName, setChapterName] = useState(chapter.name);
  const [chapterDistrictId, setChapterDistrictId] = useState(String(chapter.districtId || ""));
  const [isAddingOfficer, setIsAddingOfficer] = useState(false);
  const [newOfficer, setNewOfficer] = useState({ name: "", position: "", phone: "", email: "" });
  const [editingOfficer, setEditingOfficer] = useState<Officer | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const canDeleteChapter = officers.length === 0 && !isLoadingOfficers;
  const [isOfficersOpen, setIsOfficersOpen] = useState(false);
  const [hasInitialized, setHasInitialized] = useState(false);

  // Auto-collapse when officers are loaded and populated
  if (!hasInitialized && !isLoadingOfficers) {
    setHasInitialized(true);
    if (officers.length === 0) {
      setIsOfficersOpen(true);
    }
  }

  const handleDeleteChapter = async () => {
    try {
      await deleteChapter(chapter.id);
      toast({ title: "Deleted", description: "Chapter deleted successfully." });
      setShowDeleteConfirm(false);
    } catch (error) {
      toast({ title: "Error", description: error instanceof Error ? error.message : "Failed to delete chapter.", variant: "destructive" });
    }
  };

  const handleSaveChapter = async () => {
    if (!chapterDistrictId) {
      toast({ title: "Error", description: "District is required.", variant: "destructive" });
      return;
    }
    try {
      await updateChapter({ id: chapter.id, name: chapterName, districtId: parseInt(chapterDistrictId) });
      toast({ title: "Saved", description: "Chapter updated." });
      setIsEditingChapter(false);
    } catch {
      toast({ title: "Error", description: "Failed to update chapter.", variant: "destructive" });
    }
  };

  const handleAddOfficer = async () => {
    if (!newOfficer.name || !newOfficer.position) {
      toast({ title: "Error", description: "Name and position are required.", variant: "destructive" });
      return;
    }
    try {
      await createOfficer(newOfficer);
      toast({ title: "Added", description: "Officer added successfully." });
      setNewOfficer({ name: "", position: "", phone: "", email: "" });
      setIsAddingOfficer(false);
    } catch {
      toast({ title: "Error", description: "Failed to add officer.", variant: "destructive" });
    }
  };

  const handleUpdateOfficer = async () => {
    if (!editingOfficer) return;
    try {
      await updateOfficer({
        id: editingOfficer.id,
        name: editingOfficer.name,
        position: editingOfficer.position,
        phone: editingOfficer.phone || undefined,
        email: editingOfficer.email || undefined,
      });
      toast({ title: "Updated", description: "Officer updated successfully." });
      setEditingOfficer(null);
    } catch {
      toast({ title: "Error", description: "Failed to update officer.", variant: "destructive" });
    }
  };

  const handleDeleteOfficer = async (id: number) => {
    try {
      await deleteOfficer(id);
      toast({ title: "Removed", description: "Officer removed successfully." });
    } catch {
      toast({ title: "Error", description: "Failed to remove officer.", variant: "destructive" });
    }
  };

  const currentDistrictName = districts.find(d => d.id === chapter.districtId)?.name || districtName;

  return (
    <Card className="overflow-visible">
      <CardHeader className="flex flex-row items-center justify-between gap-4 flex-wrap space-y-0 pb-2">
        <div className="flex-1">
          {isEditingChapter ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">District</Label>
                  <Select
                    value={chapterDistrictId}
                    onValueChange={setChapterDistrictId}
                  >
                    <SelectTrigger className="w-[180px]" data-testid={`select-chapter-district-${chapter.id}`}>
                      <SelectValue placeholder="Select district" />
                    </SelectTrigger>
                    <SelectContent>
                      {districts.map((d) => (
                        <SelectItem key={d.id} value={String(d.id)}>
                          {d.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1 flex-1 min-w-[200px]">
                  <Label className="text-xs text-muted-foreground">Chapter Name</Label>
                  <Input
                    value={chapterName}
                    onChange={(e) => setChapterName(e.target.value)}
                    data-testid={`input-chapter-name-${chapter.id}`}
                  />
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" onClick={handleSaveChapter} data-testid={`button-save-chapter-${chapter.id}`}>
                  Save
                </Button>
                <Button size="sm" variant="outline" onClick={() => { 
                  setIsEditingChapter(false); 
                  setChapterName(chapter.name); 
                  setChapterDistrictId(String(chapter.districtId || ""));
                }}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <div>
                <CardTitle className="text-lg">{chapter.name}</CardTitle>
                <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                  {districts.length > 1 && (
                    <p className="text-xs text-muted-foreground">{currentDistrictName}</p>
                  )}
                  {chapter.salesforceId ? (
                    <code className="text-xs text-muted-foreground font-mono" data-testid={`text-chapter-sfid-${chapter.id}`}>
                      ID: {chapter.salesforceId}
                    </code>
                  ) : (
                    <span className="text-xs text-amber-600 dark:text-amber-400">No kappasig.net ID linked</span>
                  )}
                </div>
              </div>
              <Button
                size="icon"
                variant="ghost"
                onClick={() => setIsEditingChapter(true)}
                data-testid={`button-edit-chapter-${chapter.id}`}
              >
                <Pencil className="w-4 h-4" />
              </Button>
              <KappaSigChapterSearchButton
                chapterId={chapter.id}
                chapterName={chapter.name}
                currentSalesforceId={chapter.salesforceId}
              />
              {canDeleteChapter && (
                <Dialog open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
                  <DialogTrigger asChild>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="text-destructive"
                      data-testid={`button-delete-chapter-${chapter.id}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Delete Chapter</DialogTitle>
                      <DialogDescription>
                        Are you sure you want to delete "{chapter.name}"? This action cannot be undone.
                      </DialogDescription>
                    </DialogHeader>
                    <DialogFooter className="gap-2">
                      <DialogClose asChild>
                        <Button variant="outline">Cancel</Button>
                      </DialogClose>
                      <Button
                        variant="destructive"
                        onClick={handleDeleteChapter}
                        disabled={isDeleting}
                        data-testid={`button-confirm-delete-chapter-${chapter.id}`}
                      >
                        {isDeleting ? "Deleting..." : "Delete"}
                      </Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
              )}
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent>
        <Collapsible open={isOfficersOpen} onOpenChange={setIsOfficersOpen}>
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <CollapsibleTrigger asChild>
              <button className="flex items-center gap-2 text-sm font-medium text-muted-foreground cursor-pointer hover:text-foreground transition-colors" data-testid={`button-toggle-officers-${chapter.id}`}>
                {isOfficersOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                <Users className="w-4 h-4" /> Officers ({officers.length})
              </button>
            </CollapsibleTrigger>
            <div className="flex items-center gap-2">
              <KappaSigOfficerImportButton chapterId={chapter.id} />
              <Dialog open={isAddingOfficer} onOpenChange={setIsAddingOfficer}>
                <DialogTrigger asChild>
                  <Button size="sm" variant="outline" data-testid={`button-add-officer-${chapter.id}`}>
                    <Plus className="w-4 h-4 mr-1" /> Add Officer
                  </Button>
                </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Add Officer to {chapter.name}</DialogTitle>
                </DialogHeader>
                <div className="space-y-4 py-4">
                  <div className="space-y-2">
                    <Label htmlFor="officer-name">Name *</Label>
                    <Input
                      id="officer-name"
                      value={newOfficer.name}
                      onChange={(e) => setNewOfficer({ ...newOfficer, name: e.target.value })}
                      placeholder="Enter officer name"
                      data-testid="input-new-officer-name"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="officer-position">Position *</Label>
                    <Select
                      value={newOfficer.position}
                      onValueChange={(val) => setNewOfficer({ ...newOfficer, position: val })}
                    >
                      <SelectTrigger data-testid="select-new-officer-position">
                        <SelectValue placeholder="Select position" />
                      </SelectTrigger>
                      <SelectContent>
                        {chapterPositions.map((pos) => (
                          <SelectItem key={pos.value} value={pos.value}>
                            {pos.value} - {pos.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="officer-phone">Phone</Label>
                    <Input
                      id="officer-phone"
                      value={newOfficer.phone}
                      onChange={(e) => setNewOfficer({ ...newOfficer, phone: e.target.value })}
                      placeholder="Enter phone number"
                      data-testid="input-new-officer-phone"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="officer-email">Email</Label>
                    <Input
                      id="officer-email"
                      type="email"
                      value={newOfficer.email}
                      onChange={(e) => setNewOfficer({ ...newOfficer, email: e.target.value })}
                      placeholder="Enter email address"
                      data-testid="input-new-officer-email"
                    />
                  </div>
                </div>
                <DialogFooter>
                  <DialogClose asChild>
                    <Button variant="outline">Cancel</Button>
                  </DialogClose>
                  <Button onClick={handleAddOfficer} disabled={isCreating} data-testid="button-confirm-add-officer">
                    Add Officer
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
            </div>
          </div>

          <CollapsibleContent>
          {isLoadingOfficers ? (
            <p className="text-sm text-muted-foreground">Loading officers...</p>
          ) : officers.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4 text-center border-2 border-dashed rounded-lg">
              No officers assigned yet
            </p>
          ) : (
            <div className="space-y-2">
              {sortOfficers(officers).map((officer) => (
                <div
                  key={officer.id}
                  className="flex items-center justify-between p-3 bg-muted/50 rounded-lg"
                  data-testid={`officer-card-${officer.id}`}
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <User className="w-4 h-4 text-muted-foreground" />
                      <span className="font-medium">{officer.name}</span>
                      <span className="text-sm text-muted-foreground">({officer.position})</span>
                    </div>
                    <div className="flex items-center gap-4 mt-1 text-sm text-muted-foreground">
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
                  <div className="flex items-center gap-1">
                    <Dialog open={editingOfficer?.id === officer.id} onOpenChange={(open) => !open && setEditingOfficer(null)}>
                      <DialogTrigger asChild>
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => setEditingOfficer(officer)}
                          data-testid={`button-edit-officer-${officer.id}`}
                        >
                          <Pencil className="w-4 h-4" />
                        </Button>
                      </DialogTrigger>
                      <DialogContent>
                        <DialogHeader>
                          <DialogTitle>Edit Officer</DialogTitle>
                        </DialogHeader>
                        {editingOfficer && (
                          <div className="space-y-4 py-4">
                            <div className="space-y-2">
                              <Label>Name *</Label>
                              <Input
                                value={editingOfficer.name}
                                onChange={(e) => setEditingOfficer({ ...editingOfficer, name: e.target.value })}
                                data-testid="input-edit-officer-name"
                              />
                            </div>
                            <div className="space-y-2">
                              <Label>Position *</Label>
                              <Select
                                value={editingOfficer.position}
                                onValueChange={(val) => setEditingOfficer({ ...editingOfficer, position: val })}
                              >
                                <SelectTrigger data-testid="select-edit-officer-position">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {chapterPositions.map((pos) => (
                                    <SelectItem key={pos.value} value={pos.value}>
                                      {pos.value} - {pos.label}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                            <div className="space-y-2">
                              <Label>Phone</Label>
                              <Input
                                value={editingOfficer.phone || ""}
                                onChange={(e) => setEditingOfficer({ ...editingOfficer, phone: e.target.value })}
                                data-testid="input-edit-officer-phone"
                              />
                            </div>
                            <div className="space-y-2">
                              <Label>Email</Label>
                              <Input
                                type="email"
                                value={editingOfficer.email || ""}
                                onChange={(e) => setEditingOfficer({ ...editingOfficer, email: e.target.value })}
                                data-testid="input-edit-officer-email"
                              />
                            </div>
                          </div>
                        )}
                        <DialogFooter>
                          <DialogClose asChild>
                            <Button variant="outline">Cancel</Button>
                          </DialogClose>
                          <Button onClick={handleUpdateOfficer} data-testid="button-confirm-edit-officer">
                            Save Changes
                          </Button>
                        </DialogFooter>
                      </DialogContent>
                    </Dialog>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => handleDeleteOfficer(officer.id)}
                      data-testid={`button-delete-officer-${officer.id}`}
                    >
                      <Trash2 className="w-4 h-4 text-destructive" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
          </CollapsibleContent>
        </div>
        </Collapsible>
      </CardContent>
    </Card>
  );
}

export default function ChapterManagement() {
  const { data: chapters, isLoading } = useAllChapters();
  const { data: district } = useDistrict();
  const { districts } = useDistrictContext();
  const { data: officerPositions = [] } = useOfficerPositions();
  const searchString = useSearch();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  
  // Parse URL parameters for district filtering
  const params = new URLSearchParams(searchString);
  const filterDistrictId = params.get("districtId") ? parseInt(params.get("districtId")!) : null;
  const selectedDistrict = filterDistrictId ? districts.find(d => d.id === filterDistrictId) : null;
  const districtName = selectedDistrict?.name || district?.name || "District";
  
  // Filter chapters by selected district
  const filteredChapters = filterDistrictId 
    ? chapters?.filter(c => c.districtId === filterDistrictId)
    : chapters;
  
  const chapterPositions: PositionOption[] = officerPositions
    .filter(p => p.type === "chapter" && p.isActive)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map(p => ({ value: p.code, label: p.name }));
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [parsedRows, setParsedRows] = useState<(ParsedOfficerRow & { selectedChapterId?: number; selectedDistrictId?: number })[]>([]);
  const [importStep, setImportStep] = useState<"input" | "preview">("input");
  const [updateDuplicates, setUpdateDuplicates] = useState(false);
  
  const [isAddingChapter, setIsAddingChapter] = useState(false);
  const [newChapter, setNewChapter] = useState({ name: "", description: "", districtId: filterDistrictId ? String(filterDistrictId) : "" });
  const { mutateAsync: createChapter, isPending: isCreatingChapter } = useCreateChapter();
  
  // State for expanded districts (all collapsed by default)
  const [expandedDistricts, setExpandedDistricts] = useState<Set<number>>(new Set());
  
  // Group chapters by district
  const chaptersByDistrict = useMemo(() => {
    if (!filteredChapters) return new Map<number, Chapter[]>();
    
    const grouped = new Map<number, Chapter[]>();
    for (const chapter of filteredChapters) {
      const districtId = chapter.districtId || 0;
      if (!grouped.has(districtId)) {
        grouped.set(districtId, []);
      }
      grouped.get(districtId)!.push(chapter);
    }
    
    // Sort chapters within each district alphabetically
    grouped.forEach((chapters) => {
      chapters.sort((a: Chapter, b: Chapter) => a.name.localeCompare(b.name));
    });
    
    return grouped;
  }, [filteredChapters]);
  
  const toggleDistrict = (districtId: number) => {
    setExpandedDistricts(prev => {
      const next = new Set(prev);
      if (next.has(districtId)) {
        next.delete(districtId);
      } else {
        next.add(districtId);
      }
      return next;
    });
  };

  const handleCreateChapter = async () => {
    if (!newChapter.name.trim()) {
      toast({ title: "Error", description: "Chapter name is required.", variant: "destructive" });
      return;
    }
    if (!newChapter.districtId) {
      toast({ title: "Error", description: "District is required.", variant: "destructive" });
      return;
    }
    try {
      await createChapter({
        name: newChapter.name,
        description: newChapter.description || undefined,
        districtId: parseInt(newChapter.districtId),
      });
      toast({ title: "Created", description: "New chapter has been added. A Google Calendar and Meet link will be created automatically." });
      setNewChapter({ name: "", description: "", districtId: filterDistrictId ? String(filterDistrictId) : "" });
      setIsAddingChapter(false);
    } catch {
      toast({ title: "Error", description: "Failed to create chapter.", variant: "destructive" });
    }
  };

  const importMutation = useMutation({
    mutationFn: async (data: { officers: Array<{ name: string; email: string; phone: string; position: string; chapterId?: number; districtId?: number; isDistrictOfficer: boolean }>; updateDuplicates: boolean }) => {
      const res = await fetch("/api/officers/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
        credentials: "include",
      });
      if (!res.ok) throw new Error("Import failed");
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/chapters"] });
      queryClient.invalidateQueries({ queryKey: ["/api/chapters", "all"] });
      queryClient.invalidateQueries({ queryKey: ["/api/district-officers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/district/officers"] });
      chapters?.forEach(ch => {
        queryClient.invalidateQueries({ queryKey: ["/api/chapters", ch.id, "officers"] });
      });
      
      let description = `Imported ${data.chapterOfficers} chapter officers and ${data.districtOfficers} district officers.`;
      if (data.updated > 0) {
        description += ` Updated ${data.updated} existing officers.`;
      }
      if (data.skippedDuplicates > 0) {
        description += ` Skipped ${data.skippedDuplicates} duplicates.`;
      }
      if (data.errors?.length) {
        description += ` ${data.errors.length} errors.`;
      }
      
      toast({ title: "Import Complete", description });
      setIsImportOpen(false);
      setImportText("");
      setParsedRows([]);
      setImportStep("input");
      setUpdateDuplicates(false);
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to import officers.", variant: "destructive" });
    },
  });

  const handleParseImport = () => {
    const rows = parseOfficerTSV(importText);
    const rowsWithChapters = rows.map(row => {
      const normalizedOrg = normalizeChapterName(row.organization);
      const matchedChapter = chapters?.find(ch => 
        normalizeChapterName(ch.name) === normalizedOrg
      );
      return { ...row, selectedChapterId: matchedChapter?.id };
    });
    setParsedRows(rowsWithChapters);
    setImportStep("preview");
  };

  const handleConfirmImport = () => {
    // District officers need selectedDistrictId, chapter officers need selectedChapterId
    const validRows = parsedRows.filter(row => 
      row.mappedPosition && 
      (row.isDistrictOfficer ? row.selectedDistrictId : row.selectedChapterId)
    );
    const officersToImport = validRows.map(row => ({
      name: row.name,
      email: row.email,
      phone: row.phone,
      position: row.mappedPosition!,
      chapterId: row.selectedChapterId,
      districtId: row.selectedDistrictId,
      isDistrictOfficer: row.isDistrictOfficer,
    }));
    importMutation.mutate({ officers: officersToImport, updateDuplicates });
  };

  const updateRowChapter = (index: number, chapterId: number) => {
    setParsedRows(prev => prev.map((row, i) => 
      i === index ? { ...row, selectedChapterId: chapterId, error: undefined } : row
    ));
  };

  const updateRowDistrict = (index: number, districtId: number) => {
    setParsedRows(prev => prev.map((row, i) => 
      i === index ? { ...row, selectedDistrictId: districtId, error: undefined } : row
    ));
  };

  const validCount = parsedRows.filter(r => 
    r.mappedPosition && 
    (r.isDistrictOfficer ? r.selectedDistrictId : r.selectedChapterId)
  ).length;
  const errorCount = parsedRows.filter(r => 
    r.error || 
    (r.isDistrictOfficer ? !r.selectedDistrictId : !r.selectedChapterId)
  ).length;

  return (
    <div className="flex min-h-screen bg-background">
      <Sidebar />
      
      <main className="flex-1 md:ml-64 p-4 md:p-8 space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
          <div className="flex items-center gap-3">
            {filterDistrictId && (
              <Link href="/settings">
                <Button variant="ghost" size="icon" data-testid="button-back-to-settings">
                  <ArrowLeft className="w-5 h-5" />
                </Button>
              </Link>
            )}
            <div className="bg-primary/10 p-3 rounded-xl">
              <Building2 className="w-6 h-6 text-primary" />
            </div>
            <div>
              <h1 className="text-3xl font-bold" data-testid="text-page-title">
                {filterDistrictId ? `${districtName} Chapters` : "Chapter Management"}
              </h1>
              <p className="text-muted-foreground">
                {filterDistrictId 
                  ? `Manage chapters and officers in ${districtName}`
                  : "Manage chapter names and assign officers"
                }
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Dialog open={isAddingChapter} onOpenChange={setIsAddingChapter}>
              <DialogTrigger asChild>
                <Button data-testid="button-add-chapter">
                  <Plus className="w-4 h-4 mr-2" /> Add Chapter
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Add New Chapter</DialogTitle>
                </DialogHeader>
                <div className="space-y-4 py-4">
                  <div className="space-y-2">
                    <Label>District *</Label>
                    <Select
                      value={newChapter.districtId}
                      onValueChange={(value) => setNewChapter(prev => ({ ...prev, districtId: value }))}
                    >
                      <SelectTrigger data-testid="select-new-chapter-district">
                        <SelectValue placeholder="Select a district" />
                      </SelectTrigger>
                      <SelectContent>
                        {districts.map((d) => (
                          <SelectItem key={d.id} value={String(d.id)}>
                            {d.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>Chapter Name *</Label>
                    <Input
                      value={newChapter.name}
                      onChange={(e) => setNewChapter(prev => ({ ...prev, name: e.target.value }))}
                      placeholder="Enter chapter name"
                      data-testid="input-new-chapter-name"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Description</Label>
                    <Textarea
                      value={newChapter.description}
                      onChange={(e) => setNewChapter(prev => ({ ...prev, description: e.target.value }))}
                      placeholder="Brief description of the chapter"
                      data-testid="input-new-chapter-description"
                    />
                  </div>
                  <p className="text-sm text-muted-foreground">
                    A Google Calendar and Meet link will be created automatically for the new chapter.
                  </p>
                </div>
                <DialogFooter>
                  <DialogClose asChild>
                    <Button variant="outline">Cancel</Button>
                  </DialogClose>
                  <Button onClick={handleCreateChapter} disabled={isCreatingChapter} data-testid="button-save-new-chapter">
                    Create Chapter
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
            <Dialog open={isImportOpen} onOpenChange={(open) => { setIsImportOpen(open); if (!open) { setImportStep("input"); setImportText(""); setParsedRows([]); } }}>
              <DialogTrigger asChild>
                <Button variant="outline" data-testid="button-import-officers">
                  <Upload className="w-4 h-4 mr-2" /> Import Officers
                </Button>
              </DialogTrigger>
            <DialogContent className="max-w-3xl max-h-[80vh] !grid-rows-[auto_1fr_auto] overflow-hidden">
              <DialogHeader className="flex-shrink-0">
                <DialogTitle>Import Officers</DialogTitle>
                <DialogDescription>
                  {importStep === "input" 
                    ? "Paste tab-separated data with columns: Name, Email, Phone, Office, Districts" 
                    : `Preview: ${validCount} valid, ${errorCount} need attention`}
                </DialogDescription>
              </DialogHeader>
              {importStep === "input" ? (
                <div className="space-y-4 py-4 overflow-auto">
                  <Textarea
                    placeholder="Paste your officer data here..."
                    className="min-h-[200px] font-mono text-sm"
                    value={importText}
                    onChange={(e) => setImportText(e.target.value)}
                    data-testid="textarea-import-data"
                  />
                  <p className="text-sm text-muted-foreground">
                    Expected format: Name, Email, Phone, Office (position title), Districts (chapter name)
                  </p>
                </div>
              ) : (
                <div className="overflow-auto bg-background border rounded-md">
                  <div className="space-y-2 p-4">
                    {parsedRows.map((row, index) => {
                      const hasError = row.error || (!row.isDistrictOfficer && !row.selectedChapterId);
                      return (
                        <div key={index} className={`p-3 rounded-md border bg-card ${hasError ? "border-destructive/50" : "border-border"}`}>
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="flex-1 min-w-[200px]">
                              <div className="font-medium">{row.name}</div>
                              <div className="text-sm text-muted-foreground flex items-center gap-2 flex-wrap">
                                <a href={`mailto:${row.email}`} className="hover:text-foreground">{row.email}</a>
                                <span>|</span>
                                <a href={`tel:${row.phone.replace(/\D/g, '')}`} className="hover:text-foreground">{formatPhoneNumber(row.phone)}</a>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 mt-1">
                                {row.mappedPosition ? (
                                  <Badge variant="secondary">{row.mappedPosition}</Badge>
                                ) : (
                                  <Badge variant="destructive">Unknown: {row.office}</Badge>
                                )}
                                {row.isDistrictOfficer && <Badge variant="outline">District Volunteer</Badge>}
                              </div>
                            </div>
                            {row.isDistrictOfficer ? (
                              <div className="flex items-center gap-2">
                                <Select
                                  value={row.selectedDistrictId?.toString() || ""}
                                  onValueChange={(val) => updateRowDistrict(index, Number(val))}
                                >
                                  <SelectTrigger className="w-[180px]" data-testid={`select-import-district-${index}`}>
                                    <SelectValue placeholder="Select district" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {districts.map((d) => (
                                      <SelectItem key={d.id} value={d.id.toString()}>
                                        {d.name}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                                {row.selectedDistrictId ? (
                                  <CheckCircle className="w-5 h-5 text-green-500" />
                                ) : (
                                  <AlertCircle className="w-5 h-5 text-destructive" />
                                )}
                              </div>
                            ) : (
                              <div className="flex items-center gap-2">
                                <Select
                                  value={row.selectedChapterId?.toString() || ""}
                                  onValueChange={(val) => updateRowChapter(index, Number(val))}
                                >
                                  <SelectTrigger className="w-[180px]" data-testid={`select-import-chapter-${index}`}>
                                    <SelectValue placeholder="Select chapter" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {[...(chapters || [])].sort((a, b) => a.name.localeCompare(b.name)).map((ch) => (
                                      <SelectItem key={ch.id} value={ch.id.toString()}>
                                        {ch.name}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                                {row.selectedChapterId ? (
                                  <CheckCircle className="w-5 h-5 text-green-500" />
                                ) : (
                                  <AlertCircle className="w-5 h-5 text-destructive" />
                                )}
                              </div>
                            )}
                          </div>
                          {row.error && <p className="text-sm text-destructive mt-1">{row.error}</p>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              <div className="flex-shrink-0 space-y-4">
                {importStep === "preview" && (
                  <div className="flex items-center gap-2 py-2 border-t">
                    <Checkbox
                      id="updateDuplicates"
                      checked={updateDuplicates}
                      onCheckedChange={(checked) => setUpdateDuplicates(checked === true)}
                      data-testid="checkbox-update-duplicates"
                    />
                    <label htmlFor="updateDuplicates" className="text-sm cursor-pointer">
                      Update existing officers if duplicate phone or email found
                    </label>
                  </div>
                )}
                <DialogFooter className="gap-2">
                  {importStep === "preview" && (
                    <Button variant="outline" onClick={() => setImportStep("input")}>
                      Back
                    </Button>
                  )}
                  <DialogClose asChild>
                    <Button variant="outline">Cancel</Button>
                  </DialogClose>
                  {importStep === "input" ? (
                    <Button onClick={handleParseImport} disabled={!importText.trim()} data-testid="button-parse-import">
                      Preview Import
                    </Button>
                  ) : (
                    <Button onClick={handleConfirmImport} disabled={validCount === 0 || importMutation.isPending} data-testid="button-confirm-import">
                      Import {validCount} Officers
                    </Button>
                  )}
                </DialogFooter>
              </div>
            </DialogContent>
          </Dialog>
          </div>
        </div>

        {isLoading ? (
          <div className="text-muted-foreground">Loading chapters...</div>
        ) : districts.length > 1 && !filterDistrictId ? (
          // Show collapsible district groups when viewing all districts
          <div className="space-y-4">
            {districts
              .filter(d => chaptersByDistrict.has(d.id))
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((d) => {
                const districtChapters = chaptersByDistrict.get(d.id) || [];
                const isExpanded = expandedDistricts.has(d.id);
                
                return (
                  <Collapsible key={d.id} open={isExpanded} onOpenChange={() => toggleDistrict(d.id)}>
                    <CollapsibleTrigger asChild>
                      <Card className="cursor-pointer hover-elevate">
                        <CardHeader className="flex flex-row items-center justify-between gap-4 py-4">
                          <div className="flex items-center gap-3">
                            {isExpanded ? (
                              <ChevronDown className="w-5 h-5 text-muted-foreground" />
                            ) : (
                              <ChevronRight className="w-5 h-5 text-muted-foreground" />
                            )}
                            <div>
                              <CardTitle className="text-lg">{d.name}</CardTitle>
                              <CardDescription>{districtChapters.length} chapter{districtChapters.length !== 1 ? 's' : ''}</CardDescription>
                            </div>
                          </div>
                          <Badge variant="secondary">{d.slug}</Badge>
                        </CardHeader>
                      </Card>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className="grid gap-4 mt-4 ml-6">
                        {districtChapters.map((chapter) => (
                          <ChapterCard key={chapter.id} chapter={chapter} districtName={d.name} chapterPositions={chapterPositions} districts={districts} />
                        ))}
                      </div>
                    </CollapsibleContent>
                  </Collapsible>
                );
              })}
          </div>
        ) : (
          // Show flat list when filtering by single district or only one district exists
          <div className="grid gap-6">
            {[...(filteredChapters || [])].sort((a, b) => a.name.localeCompare(b.name)).map((chapter) => (
              <ChapterCard key={chapter.id} chapter={chapter} districtName={districtName} chapterPositions={chapterPositions} districts={districts} />
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
