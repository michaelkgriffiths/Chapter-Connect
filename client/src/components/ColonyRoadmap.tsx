import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useUpload } from "@/hooks/use-upload";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  COLONY_ROADMAP_CATEGORY_ORDER,
  COLONY_ROADMAP_CATEGORY_LABELS,
  OPERATIONAL_PROGRAMS,
  LETTERS_OF_RECOMMENDATION,
  type ColonyRoadmapCategory,
} from "@shared/colonyRoadmap";
import type { ColonyRoadmapItem, ColonyFile, ColonyTemplate } from "@shared/schema";
import { Textarea } from "@/components/ui/textarea";
import { FileText, Upload, Trash2, Download, Loader2, CheckCircle2, CalendarDays, Map, BookOpen, ChevronDown, ChevronRight, FileStack, FileDown, Pencil } from "lucide-react";

interface PetitionSettings {
  coverLetterBody: string;
  colonyName: string;
  universityName: string;
  signerName: string;
  signerTitle: string;
  workshopCompletions: string;
  includeRoster: boolean;
  includeWorkshops: boolean;
  isSaved?: boolean;
}

interface Props {
  chapterId: number;
  canManage: boolean;
  // Staff / commission (System Admin, SEC, or district officer). May "accept"
  // operational-program submissions and upload example/template documents.
  canAccept: boolean;
  // The colony's Alumnus Advisor (AA), a DGM/ADGM, or a System Admin. May
  // "approve" Educational Workshop items.
  canApproveWorkshops: boolean;
  currentUserEmail: string | null;
}

function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return "";
  const units = ["B", "KB", "MB", "GB"];
  let i = 0;
  let n = bytes;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toFixed(n >= 10 || i === 0 ? 0 : 1)} ${units[i]}`;
}

function formatUploadDate(d?: string | Date | null): string {
  if (!d) return "";
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return "";
  return dt.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

// An operational-program item is "done" when staff have accepted it, and an
// educational-workshop item is "done" when AA/DGM have approved it (both use the
// isAccepted flag). All other roadmap items use the simple isComplete checkbox.
function isItemDone(item: ColonyRoadmapItem): boolean {
  return item.category === "operational" || item.category === "workshop"
    ? item.isAccepted
    : item.isComplete;
}

export default function ColonyRoadmap({ chapterId, canManage, canAccept, canApproveWorkshops, currentUserEmail }: Props) {
  const { toast } = useToast();

  const [uploadOpen, setUploadOpen] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [uploadProgram, setUploadProgram] = useState<string>("");

  const [templateOpen, setTemplateOpen] = useState(false);
  const [pendingTemplate, setPendingTemplate] = useState<File | null>(null);
  const [templateProgram, setTemplateProgram] = useState<string>("");

  // Collapsible state for the two document groups (collapsed by default).
  const [templatesExpanded, setTemplatesExpanded] = useState(false);
  const [filesExpanded, setFilesExpanded] = useState(false);

  // Final Petition builder state.
  const [petitionOpen, setPetitionOpen] = useState(false);
  const [petitionForm, setPetitionForm] = useState<PetitionSettings | null>(null);
  const [buildingPdf, setBuildingPdf] = useState(false);
  // Letters of Recommendation (merged into the petition after the cover letter).
  const [recFile, setRecFile] = useState<File | null>(null);
  const [recUploading, setRecUploading] = useState(false);
  const [recInputKey, setRecInputKey] = useState(0);

  const roadmapKey = ["/api/chapters", chapterId, "colony", "roadmap"] as const;
  const filesKey = ["/api/chapters", chapterId, "colony", "files"] as const;
  // Templates are GLOBAL (shared by every colony), so the key is not chapter-scoped.
  const templatesKey = ["/api/colony/templates"] as const;

  const { data: items = [], isLoading: loadingItems } = useQuery<ColonyRoadmapItem[]>({
    queryKey: roadmapKey,
  });
  const { data: files = [], isLoading: loadingFiles } = useQuery<ColonyFile[]>({
    queryKey: filesKey,
  });
  const { data: templates = [], isLoading: loadingTemplates } = useQuery<ColonyTemplate[]>({
    queryKey: templatesKey,
  });
  const petitionKey = ["/api/chapters", chapterId, "colony", "petition"] as const;
  const { data: petition } = useQuery<PetitionSettings>({
    queryKey: petitionKey,
  });

  // Letters of Recommendation are stored as colony files with a sentinel tag, so
  // they stay out of the Operational Program grouping but feed the petition.
  // Shown oldest-first to match the order they're merged into the petition PDF.
  const recLetters = files
    .filter((f) => f.operationalProgram === LETTERS_OF_RECOMMENDATION)
    .sort((a, b) => {
      const ta = a.uploadedAt ? new Date(a.uploadedAt).getTime() : 0;
      const tb = b.uploadedAt ? new Date(b.uploadedAt).getTime() : 0;
      return ta !== tb ? ta - tb : a.id - b.id;
    });

  const savePetition = useMutation({
    mutationFn: async (data: PetitionSettings) => {
      const res = await apiRequest("PUT", `/api/chapters/${chapterId}/colony/petition`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: petitionKey });
      toast({ title: "Petition details saved" });
      setPetitionOpen(false);
    },
    onError: (e: any) => toast({ title: "Save failed", description: e.message, variant: "destructive" }),
  });

  const patchItem = useMutation({
    mutationFn: async ({ id, ...body }: { id: number } & Record<string, unknown>) => {
      const res = await apiRequest("PATCH", `/api/chapters/${chapterId}/colony/roadmap/${id}`, body);
      return res.json();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: roadmapKey }),
    onError: (e: any) => toast({ title: "Update failed", description: e.message, variant: "destructive" }),
  });

  const saveFile = useMutation({
    mutationFn: async (data: {
      name: string;
      objectPath: string;
      mimeType: string;
      size: number;
      operationalProgram: string | null;
    }) => {
      const res = await apiRequest("POST", `/api/chapters/${chapterId}/colony/files`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: filesKey });
      toast({ title: "File uploaded" });
    },
    onError: (e: any) => toast({ title: "Upload failed", description: e.message, variant: "destructive" }),
  });

  const deleteFile = useMutation({
    mutationFn: async (id: number) => {
      await apiRequest("DELETE", `/api/chapters/${chapterId}/colony/files/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: filesKey });
      toast({ title: "File removed" });
    },
    onError: (e: any) => toast({ title: "Delete failed", description: e.message, variant: "destructive" }),
  });

  const saveTemplate = useMutation({
    mutationFn: async (data: {
      name: string;
      objectPath: string;
      mimeType: string;
      size: number;
      operationalProgram: string;
    }) => {
      const res = await apiRequest("POST", `/api/colony/templates`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: templatesKey });
      toast({ title: "Template uploaded" });
    },
    onError: (e: any) => toast({ title: "Upload failed", description: e.message, variant: "destructive" }),
  });

  const deleteTemplate = useMutation({
    mutationFn: async (id: number) => {
      await apiRequest("DELETE", `/api/colony/templates/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: templatesKey });
      toast({ title: "Template removed" });
    },
    onError: (e: any) => toast({ title: "Delete failed", description: e.message, variant: "destructive" }),
  });

  const { uploadFile, isUploading } = useUpload({
    onError: (e) => toast({ title: "Upload failed", description: e.message, variant: "destructive" }),
  });

  const openUploadDialog = () => {
    setPendingFile(null);
    setUploadProgram("");
    setUploadOpen(true);
  };

  const handleUploadSubmit = async () => {
    if (!pendingFile) {
      toast({ title: "Choose a file first", variant: "destructive" });
      return;
    }
    if (!uploadProgram) {
      toast({ title: "Choose an Operational Program", variant: "destructive" });
      return;
    }
    const uploaded = await uploadFile(pendingFile);
    if (uploaded) {
      await saveFile.mutateAsync({
        name: pendingFile.name,
        objectPath: uploaded.objectPath,
        mimeType: pendingFile.type || "application/octet-stream",
        size: pendingFile.size,
        operationalProgram: uploadProgram,
      });
      setUploadOpen(false);
    }
  };

  const handleUploadRecLetter = async () => {
    if (!recFile) {
      toast({ title: "Choose a file first", variant: "destructive" });
      return;
    }
    setRecUploading(true);
    try {
      const uploaded = await uploadFile(recFile);
      if (uploaded) {
        await saveFile.mutateAsync({
          name: recFile.name,
          objectPath: uploaded.objectPath,
          mimeType: recFile.type || "application/octet-stream",
          size: recFile.size,
          operationalProgram: LETTERS_OF_RECOMMENDATION,
        });
        setRecFile(null);
        setRecInputKey((k) => k + 1);
      }
    } finally {
      setRecUploading(false);
    }
  };

  const openTemplateDialog = () => {
    setPendingTemplate(null);
    setTemplateProgram("");
    setTemplateOpen(true);
  };

  const handleTemplateSubmit = async () => {
    if (!pendingTemplate) {
      toast({ title: "Choose a file first", variant: "destructive" });
      return;
    }
    if (!templateProgram) {
      toast({ title: "Choose an Operational Program", variant: "destructive" });
      return;
    }
    const uploaded = await uploadFile(pendingTemplate);
    if (uploaded) {
      await saveTemplate.mutateAsync({
        name: pendingTemplate.name,
        objectPath: uploaded.objectPath,
        mimeType: pendingTemplate.type || "application/octet-stream",
        size: pendingTemplate.size,
        operationalProgram: templateProgram,
      });
      setTemplateOpen(false);
    }
  };

  const openPetitionDialog = () => {
    setPetitionForm(
      petition ?? {
        coverLetterBody: "",
        colonyName: "",
        universityName: "",
        signerName: "",
        signerTitle: "Grand Master",
        workshopCompletions: "",
        includeRoster: true,
        includeWorkshops: true,
      },
    );
    setPetitionOpen(true);
  };

  const handleBuildPetition = async () => {
    setBuildingPdf(true);
    try {
      const res = await fetch(`/api/chapters/${chapterId}/colony/petition.pdf`, {
        credentials: "include",
      });
      if (!res.ok) {
        let message = "Failed to build the petition PDF";
        try {
          message = (await res.json()).message || message;
        } catch {}
        throw new Error(message);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const cd = res.headers.get("Content-Disposition") || "";
      const match = cd.match(/filename="?([^"]+)"?/);
      a.download = match?.[1] || "final-petition.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast({ title: "Final Petition built", description: "Your combined PDF has been downloaded." });
    } catch (e: any) {
      toast({ title: "Build failed", description: e.message, variant: "destructive" });
    } finally {
      setBuildingPdf(false);
    }
  };

  const completed = items.filter(isItemDone).length;
  const total = items.length;
  const pct = total > 0 ? Math.round((completed / total) * 100) : 0;

  const uploadBusy = isUploading || saveFile.isPending;
  const templateBusy = isUploading || saveTemplate.isPending;

  const renderTemplateRow = (t: ColonyTemplate) => (
    <li key={t.id} className="flex items-center gap-3 py-2" data-testid={`row-colony-template-${t.id}`}>
      <FileText className="w-4 h-4 text-slate-400 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-slate-800 truncate" data-testid={`text-colony-template-name-${t.id}`}>
          {t.name}
        </p>
        <div className="flex items-center gap-2 flex-wrap">
          <Badge variant="secondary" className="text-[10px]" data-testid={`badge-colony-template-program-${t.id}`}>
            {t.operationalProgram}
          </Badge>
          <span className="text-xs text-slate-400">{formatBytes(t.size)}</span>
        </div>
      </div>
      <a href={t.objectPath} target="_blank" rel="noopener noreferrer" download>
        <Button size="icon" variant="ghost" data-testid={`button-download-colony-template-${t.id}`}>
          <Download className="w-4 h-4" />
        </Button>
      </a>
      {canAccept && (
        <Button
          size="icon"
          variant="ghost"
          className="text-red-500 hover:text-red-600"
          onClick={() => deleteTemplate.mutate(t.id)}
          disabled={deleteTemplate.isPending}
          data-testid={`button-delete-colony-template-${t.id}`}
        >
          <Trash2 className="w-4 h-4" />
        </Button>
      )}
    </li>
  );

  const renderFileRow = (f: ColonyFile) => {
    const canDelete = canManage || (currentUserEmail && f.uploadedBy === currentUserEmail);
    return (
      <li key={f.id} className="flex items-center gap-3 py-2" data-testid={`row-colony-file-${f.id}`}>
        <FileText className="w-4 h-4 text-slate-400 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-slate-800 truncate" data-testid={`text-colony-file-name-${f.id}`}>
            {f.name}
          </p>
          <div className="flex items-center gap-2 flex-wrap">
            {f.operationalProgram && (
              <Badge variant="secondary" className="text-[10px]" data-testid={`badge-colony-file-program-${f.id}`}>
                {f.operationalProgram}
              </Badge>
            )}
            <span className="text-xs text-slate-400">{formatBytes(f.size)}</span>
            {f.uploadedAt && (
              <span className="text-xs text-slate-400" data-testid={`text-colony-file-date-${f.id}`}>
                · Uploaded {formatUploadDate(f.uploadedAt)}
              </span>
            )}
          </div>
        </div>
        <a href={f.objectPath} target="_blank" rel="noopener noreferrer" download>
          <Button size="icon" variant="ghost" data-testid={`button-download-colony-file-${f.id}`}>
            <Download className="w-4 h-4" />
          </Button>
        </a>
        {canDelete && (
          <Button
            size="icon"
            variant="ghost"
            className="text-red-500 hover:text-red-600"
            onClick={() => deleteFile.mutate(f.id)}
            disabled={deleteFile.isPending}
            data-testid={`button-delete-colony-file-${f.id}`}
          >
            <Trash2 className="w-4 h-4" />
          </Button>
        )}
      </li>
    );
  };

  return (
    <div className="space-y-6" data-testid="colony-roadmap">
      {/* Scoreboard */}
      <Card className="border-amber-200">
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <div className="bg-amber-100 p-2 rounded-lg text-amber-700">
              <Map className="w-5 h-5" />
            </div>
            <div>
              <CardTitle className="text-lg font-display">Colony Roadmap</CardTitle>
              <CardDescription>
                Track the steps this colony must complete to be considered for a charter.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm font-medium text-slate-700" data-testid="text-roadmap-progress">
              {completed} of {total} steps complete
            </span>
            <span className="text-sm font-semibold text-amber-700">{pct}%</span>
          </div>
          <Progress value={pct} className="h-2" />
        </CardContent>
      </Card>

      {/* Example & Template Documents (global — shared by every colony) */}
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4 flex-wrap pb-3">
          <div
            role="button"
            tabIndex={0}
            onClick={() => setTemplatesExpanded((v) => !v)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setTemplatesExpanded((v) => !v);
              }
            }}
            className="flex items-center gap-2 text-left flex-1 min-w-0 cursor-pointer rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            data-testid="button-toggle-templates"
            aria-expanded={templatesExpanded}
            aria-controls="colony-templates-content"
          >
            <div className="bg-sky-100 p-2 rounded-lg text-sky-700 shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <CardTitle className="text-lg font-display flex items-center gap-1.5">
                {templatesExpanded ? (
                  <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                )}
                Example & Template Documents
              </CardTitle>
              <CardDescription>
                Download these examples, fill them in for your colony, then upload your version below.
              </CardDescription>
            </div>
          </div>
          {canAccept && (
            <Button
              size="sm"
              variant="outline"
              onClick={openTemplateDialog}
              disabled={templateBusy}
              data-testid="button-upload-colony-template"
            >
              {templateBusy ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <Upload className="w-4 h-4 mr-2" />
              )}
              Add Template
            </Button>
          )}
        </CardHeader>
        {templatesExpanded && (
          <CardContent id="colony-templates-content">
            {loadingTemplates ? (
              <Skeleton className="h-10 w-full" />
            ) : templates.length === 0 ? (
              <p className="text-sm text-slate-500" data-testid="text-no-template-files">
                No example documents available yet.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">{templates.map(renderTemplateRow)}</ul>
            )}
          </CardContent>
        )}
      </Card>

      {/* Colony Files (submissions) */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4 flex-wrap pb-3">
          <div
            role="button"
            tabIndex={0}
            onClick={() => setFilesExpanded((v) => !v)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setFilesExpanded((v) => !v);
              }
            }}
            className="text-left flex-1 min-w-0 cursor-pointer rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            data-testid="button-toggle-files"
            aria-expanded={filesExpanded}
            aria-controls="colony-files-content"
          >
            <CardTitle className="text-lg font-display flex items-center gap-1.5">
              {filesExpanded ? (
                <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
              ) : (
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              )}
              Colony Files
            </CardTitle>
            <CardDescription>Upload your programs, workshop confirmations, and petition documents.</CardDescription>
          </div>
          <Button
            size="sm"
            onClick={openUploadDialog}
            disabled={uploadBusy}
            data-testid="button-upload-colony-file"
          >
            {uploadBusy ? (
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            ) : (
              <Upload className="w-4 h-4 mr-2" />
            )}
            Upload File
          </Button>
        </CardHeader>
        {filesExpanded && (
          <CardContent id="colony-files-content">
            {loadingFiles ? (
              <div className="space-y-2">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : files.length === 0 ? (
              <p className="text-sm text-slate-500" data-testid="text-no-colony-files">
                No files uploaded yet.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">{files.map(renderFileRow)}</ul>
            )}
          </CardContent>
        )}
      </Card>

      {/* Final Petition builder — combine cover letter + additional pages + the
          7 Operational Program documents into one PDF. */}
      <Card className="border-emerald-200">
        <CardHeader className="flex flex-row items-start justify-between gap-4 flex-wrap pb-3">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <div className="bg-emerald-100 p-2 rounded-lg text-emerald-700 shrink-0">
              <FileStack className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <CardTitle className="text-lg font-display">Final Petition</CardTitle>
              <CardDescription>
                Build one combined PDF — a cover letter, title page, letters of recommendation,
                workshop completion dates, member roster, and all of your Operational Program documents.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={handleBuildPetition}
              disabled={buildingPdf}
              data-testid="button-build-final-petition"
            >
              {buildingPdf ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <FileDown className="w-4 h-4 mr-2" />
              )}
              {buildingPdf ? "Building PDF…" : "Build & Download Final Petition (PDF)"}
            </Button>
            {canManage && (
              <Button
                variant="outline"
                onClick={openPetitionDialog}
                data-testid="button-edit-petition"
              >
                <Pencil className="w-4 h-4 mr-2" />
                Edit Cover Letter & Pages
              </Button>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-3">
            Upload each Operational Program document (Word .docx) under <span className="font-medium">Colony Files</span> above,
            tag it with its program, then build the petition. Building the PDF can take up to a minute.
          </p>

          {/* Letters of Recommendation — merged into the petition after the cover letter. */}
          <div className="mt-4 border-t border-slate-100 pt-4">
            <div className="flex items-center gap-2 mb-1">
              <FileText className="w-4 h-4 text-emerald-600" />
              <h4 className="text-sm font-medium text-slate-800">Letters of Recommendation</h4>
            </div>
            <p className="text-xs text-slate-500 mb-3">
              Upload your letters of recommendation (Word .docx or PDF). They are merged into the
              petition right after the cover letter.
            </p>

            {recLetters.length > 0 ? (
              <ul className="space-y-1.5 mb-3" data-testid="list-rec-letters">
                {recLetters.map((f) => (
                  <li
                    key={f.id}
                    className="flex items-center gap-2 text-sm flex-wrap"
                    data-testid={`rec-letter-${f.id}`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-green-600 shrink-0" />
                    <a
                      href={f.objectPath}
                      target="_blank"
                      rel="noopener noreferrer"
                      download
                      className="text-sky-600 hover:underline font-medium"
                      data-testid={`link-rec-letter-${f.id}`}
                    >
                      {f.name}
                    </a>
                    {f.uploadedAt && (
                      <span className="text-slate-400 text-xs">· {formatUploadDate(f.uploadedAt)}</span>
                    )}
                    {canManage && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2 text-red-600 hover:text-red-700"
                        onClick={() => deleteFile.mutate(f.id)}
                        disabled={deleteFile.isPending}
                        data-testid={`button-delete-rec-letter-${f.id}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-slate-400 mb-3" data-testid="text-no-rec-letters">
                No letters of recommendation uploaded yet.
              </p>
            )}

            {canManage && (
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  key={recInputKey}
                  type="file"
                  accept=".pdf,.docx"
                  className="max-w-xs text-xs"
                  onChange={(e) => setRecFile(e.target.files?.[0] || null)}
                  data-testid="input-rec-letter"
                />
                <Button
                  size="sm"
                  onClick={handleUploadRecLetter}
                  disabled={recUploading || !recFile}
                  data-testid="button-upload-rec-letter"
                >
                  {recUploading ? (
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  ) : (
                    <Upload className="w-4 h-4 mr-2" />
                  )}
                  Upload Letter
                </Button>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Roadmap checklist by category */}
      {loadingItems ? (
        <div className="space-y-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : (
        COLONY_ROADMAP_CATEGORY_ORDER.map((category) => {
          const catItems = items.filter((i) => i.category === category);
          if (catItems.length === 0) return null;
          const isOperational = category === "operational";
          const isWorkshop = category === "workshop";
          const catDone = catItems.filter(isItemDone).length;
          return (
            <Card key={category} data-testid={`card-roadmap-category-${category}`}>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base font-display">
                    {COLONY_ROADMAP_CATEGORY_LABELS[category as ColonyRoadmapCategory]}
                  </CardTitle>
                  <Badge variant="outline" className="text-xs">
                    {catDone}/{catItems.length}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-1">
                {catItems.map((item) => {
                  const done = isItemDone(item);
                  return (
                    <div
                      key={item.id}
                      className="flex items-start gap-3 py-2 border-b border-slate-50 last:border-0"
                      data-testid={`row-roadmap-item-${item.id}`}
                    >
                      {!isOperational && !isWorkshop && (
                        <Checkbox
                          checked={item.isComplete}
                          disabled={!canManage || patchItem.isPending}
                          onCheckedChange={(v) => patchItem.mutate({ id: item.id, isComplete: !!v })}
                          className="mt-1"
                          data-testid={`checkbox-roadmap-item-${item.id}`}
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`text-sm font-medium ${done ? "text-slate-400 line-through" : "text-slate-800"}`}
                          >
                            {item.title}
                          </span>
                          {done && <CheckCircle2 className="w-4 h-4 text-green-500" />}
                        </div>
                        {item.description && (
                          <p className="text-xs text-slate-500 mt-0.5">{item.description}</p>
                        )}

                        {/* Operational Programs: two-step Submit for Review → Accepted */}
                        {isOperational && (
                          <div className="flex flex-col gap-2 mt-2 sm:flex-row sm:items-center sm:gap-6">
                            <label className="flex items-center gap-2" data-testid={`label-submit-review-${item.id}`}>
                              <Checkbox
                                checked={item.submittedForReview}
                                disabled={!canManage || patchItem.isPending}
                                onCheckedChange={(v) =>
                                  patchItem.mutate({ id: item.id, submittedForReview: !!v })
                                }
                                data-testid={`checkbox-submit-review-${item.id}`}
                              />
                              <span className="text-xs font-medium text-slate-700">Submit for Review</span>
                            </label>
                            <label className="flex items-center gap-2" data-testid={`label-accepted-${item.id}`}>
                              <Checkbox
                                checked={item.isAccepted}
                                disabled={!canAccept || patchItem.isPending}
                                onCheckedChange={(v) => patchItem.mutate({ id: item.id, isAccepted: !!v })}
                                data-testid={`checkbox-accepted-${item.id}`}
                              />
                              <span className="text-xs font-medium text-slate-700">Accepted</span>
                            </label>
                          </div>
                        )}
                        {isOperational && item.isAccepted && item.acceptedBy && (
                          <p className="text-[11px] text-green-600 mt-1" data-testid={`text-accepted-by-${item.id}`}>
                            Accepted by {item.acceptedBy}
                          </p>
                        )}

                        {/* Educational Workshops: AA/DGM approve attendance */}
                        {isWorkshop && (
                          <div className="flex flex-col gap-2 mt-2 sm:flex-row sm:items-center sm:gap-6">
                            <label className="flex items-center gap-2" data-testid={`label-approved-${item.id}`}>
                              <Checkbox
                                checked={item.isAccepted}
                                disabled={!canApproveWorkshops || patchItem.isPending}
                                onCheckedChange={(v) => patchItem.mutate({ id: item.id, isAccepted: !!v })}
                                data-testid={`checkbox-approved-${item.id}`}
                              />
                              <span className="text-xs font-medium text-slate-700">Approved</span>
                            </label>
                          </div>
                        )}
                        {isWorkshop && item.isAccepted && item.acceptedBy && (
                          <p className="text-[11px] text-green-600 mt-1" data-testid={`text-approved-by-${item.id}`}>
                            Approved by {item.acceptedBy}
                          </p>
                        )}

                        {/* Uploaded document(s) for this Operational Program */}
                        {isOperational && (() => {
                          const itemFiles = files.filter((f) => f.operationalProgram === item.title);
                          if (itemFiles.length === 0) return null;
                          return (
                            <div className="mt-2 space-y-1" data-testid={`docs-uploaded-${item.id}`}>
                              {itemFiles.map((f) => (
                                <div
                                  key={f.id}
                                  className="flex items-center gap-1.5 text-xs flex-wrap"
                                  data-testid={`doc-uploaded-${item.id}-${f.id}`}
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5 text-green-600 shrink-0" />
                                  <span className="text-slate-600">Document Uploaded:</span>
                                  <a
                                    href={f.objectPath}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    download
                                    className="text-sky-600 hover:underline font-medium"
                                    data-testid={`link-doc-uploaded-${f.id}`}
                                  >
                                    {f.name}
                                  </a>
                                  {f.uploadedAt && (
                                    <span className="text-slate-400">· {formatUploadDate(f.uploadedAt)}</span>
                                  )}
                                </div>
                              ))}
                            </div>
                          );
                        })()}

                        <div className="flex items-center gap-2 mt-1.5">
                          <CalendarDays className="w-3.5 h-3.5 text-slate-400" />
                          {canManage ? (
                            <Input
                              type="date"
                              value={item.dueDate || ""}
                              onChange={(e) => patchItem.mutate({ id: item.id, dueDate: e.target.value })}
                              className="h-7 w-40 text-xs"
                              data-testid={`input-due-date-${item.id}`}
                            />
                          ) : (
                            <span className="text-xs text-slate-500">
                              {item.dueDate ? `Due ${item.dueDate}` : "No due date"}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          );
        })
      )}

      {/* Upload dialog */}
      <Dialog open={uploadOpen} onOpenChange={(o) => !uploadBusy && setUploadOpen(o)}>
        <DialogContent data-testid="dialog-upload-colony-file">
          <DialogHeader>
            <DialogTitle>Upload Colony File</DialogTitle>
            <DialogDescription>
              Choose a file and tell us which Operational Program it belongs to.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="colony-file-input">File</Label>
              <Input
                id="colony-file-input"
                type="file"
                onChange={(e) => setPendingFile(e.target.files?.[0] || null)}
                data-testid="input-colony-file"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Operational Program</Label>
              <Select value={uploadProgram} onValueChange={setUploadProgram}>
                <SelectTrigger data-testid="select-operational-program">
                  <SelectValue placeholder="Select a program" />
                </SelectTrigger>
                <SelectContent>
                  {OPERATIONAL_PROGRAMS.map((p) => (
                    <SelectItem key={p} value={p} data-testid={`option-program-${p}`}>
                      {p}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setUploadOpen(false)} disabled={uploadBusy}>
              Cancel
            </Button>
            <Button onClick={handleUploadSubmit} disabled={uploadBusy} data-testid="button-confirm-upload">
              {uploadBusy ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Upload className="w-4 h-4 mr-2" />}
              Upload
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add Template dialog (staff only) — uploads a GLOBAL example document */}
      <Dialog open={templateOpen} onOpenChange={(o) => !templateBusy && setTemplateOpen(o)}>
        <DialogContent data-testid="dialog-upload-colony-template">
          <DialogHeader>
            <DialogTitle>Add Example / Template Document</DialogTitle>
            <DialogDescription>
              This document will be shared with every colony to download. Choose which Operational Program it belongs to.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="colony-template-input">File</Label>
              <Input
                id="colony-template-input"
                type="file"
                onChange={(e) => setPendingTemplate(e.target.files?.[0] || null)}
                data-testid="input-colony-template"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Operational Program</Label>
              <Select value={templateProgram} onValueChange={setTemplateProgram}>
                <SelectTrigger data-testid="select-template-program">
                  <SelectValue placeholder="Select a program" />
                </SelectTrigger>
                <SelectContent>
                  {OPERATIONAL_PROGRAMS.map((p) => (
                    <SelectItem key={p} value={p} data-testid={`option-template-program-${p}`}>
                      {p}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTemplateOpen(false)} disabled={templateBusy}>
              Cancel
            </Button>
            <Button onClick={handleTemplateSubmit} disabled={templateBusy} data-testid="button-confirm-template-upload">
              {templateBusy ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Upload className="w-4 h-4 mr-2" />}
              Upload
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Final Petition edit dialog (officers only) */}
      <Dialog open={petitionOpen} onOpenChange={(o) => !savePetition.isPending && setPetitionOpen(o)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto" data-testid="dialog-edit-petition">
          <DialogHeader>
            <DialogTitle>Edit Final Petition</DialogTitle>
            <DialogDescription>
              Customize the cover letter and the additional pages that go at the front of the combined PDF.
            </DialogDescription>
          </DialogHeader>
          {petitionForm && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="petition-colony">Colony Name</Label>
                  <Input
                    id="petition-colony"
                    value={petitionForm.colonyName}
                    onChange={(e) => setPetitionForm({ ...petitionForm, colonyName: e.target.value })}
                    placeholder="e.g. Epsilon-Chi"
                    data-testid="input-petition-colony"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="petition-university">University / Campus Name</Label>
                  <Input
                    id="petition-university"
                    value={petitionForm.universityName}
                    onChange={(e) => setPetitionForm({ ...petitionForm, universityName: e.target.value })}
                    data-testid="input-petition-university"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="petition-signer">Signer Name</Label>
                  <Input
                    id="petition-signer"
                    value={petitionForm.signerName}
                    onChange={(e) => setPetitionForm({ ...petitionForm, signerName: e.target.value })}
                    data-testid="input-petition-signer"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="petition-signer-title">Signer Title</Label>
                  <Input
                    id="petition-signer-title"
                    value={petitionForm.signerTitle}
                    onChange={(e) => setPetitionForm({ ...petitionForm, signerTitle: e.target.value })}
                    data-testid="input-petition-signer-title"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="petition-cover">Cover Letter</Label>
                <Textarea
                  id="petition-cover"
                  rows={10}
                  value={petitionForm.coverLetterBody}
                  onChange={(e) => setPetitionForm({ ...petitionForm, coverLetterBody: e.target.value })}
                  data-testid="textarea-petition-cover"
                />
                <p className="text-xs text-slate-500">
                  This is the narrative letter to the SEC. Write it as plain text — paragraphs are separated by blank lines.
                  Type <span className="font-mono">[Colony Name]</span> anywhere and it will be replaced with the Colony Name field above when the PDF is built.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="petition-workshops">Workshop Completion Dates</Label>
                <Textarea
                  id="petition-workshops"
                  rows={6}
                  value={petitionForm.workshopCompletions}
                  onChange={(e) => setPetitionForm({ ...petitionForm, workshopCompletions: e.target.value })}
                  data-testid="textarea-petition-workshops"
                />
                <p className="text-xs text-slate-500">
                  One workshop per line, e.g. "Ritual Workshop — March 3, 2026".
                </p>
              </div>
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-sm" data-testid="check-petition-workshops">
                  <Checkbox
                    checked={petitionForm.includeWorkshops}
                    onCheckedChange={(v) => setPetitionForm({ ...petitionForm, includeWorkshops: !!v })}
                  />
                  Include the workshop completion dates page
                </label>
                <label className="flex items-center gap-2 text-sm" data-testid="check-petition-roster">
                  <Checkbox
                    checked={petitionForm.includeRoster}
                    onCheckedChange={(v) => setPetitionForm({ ...petitionForm, includeRoster: !!v })}
                  />
                  Include the member roster page
                </label>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPetitionOpen(false)} disabled={savePetition.isPending}>
              Cancel
            </Button>
            <Button
              onClick={() => petitionForm && savePetition.mutate(petitionForm)}
              disabled={savePetition.isPending}
              data-testid="button-save-petition"
            >
              {savePetition.isPending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
