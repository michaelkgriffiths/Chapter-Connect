import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Sidebar } from "@/components/Sidebar";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogClose } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useUpload } from "@/hooks/use-upload";
import type { RepositoryFile, District, Chapter } from "@shared/schema";
import {
  FolderOpen,
  Upload,
  Search,
  FileText,
  FileImage,
  FileSpreadsheet,
  File as FileIcon,
  Download,
  Trash2,
  Tag,
  Shield,
  Clock,
  User,
  X,
  Plus,
  Filter,
  Edit,
  ExternalLink,
  Loader2,
  RefreshCw,
  Link2,
} from "lucide-react";

function KappaSigResourcesSection({
  endpoint = "/api/kappasig/resources",
  title = "KappaSig.net Resources",
  description = "Official Fraternity documents pulled from kappasig.net",
  testIdKey = "kappasig-resources",
}: {
  endpoint?: string;
  title?: string;
  description?: string;
  testIdKey?: string;
} = {}) {
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery<{
    links: { title: string; url: string; section?: string }[];
    cachedAt?: number;
  }>({
    queryKey: [endpoint],
    queryFn: async () => {
      const res = await fetch(endpoint, { credentials: "include" });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.message || `Failed (${res.status})`);
      }
      return res.json();
    },
    staleTime: 6 * 60 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const grouped = (data?.links || []).reduce<Record<string, { title: string; url: string }[]>>((acc, l) => {
    const k = l.section || "Resources";
    (acc[k] ||= []).push({ title: l.title, url: l.url });
    return acc;
  }, {});

  return (
    <Card data-testid={`card-${testIdKey}`}>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div>
          <CardTitle className="flex items-center gap-2">
            <FolderOpen className="w-5 h-5 text-emerald-600" />
            {title}
          </CardTitle>
          <p className="text-sm text-muted-foreground mt-1">
            {description}
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => fetch(`${endpoint}?refresh=1`, { credentials: "include" }).then(() => refetch())}
          disabled={isFetching}
          data-testid={`button-refresh-${testIdKey}`}
        >
          <RefreshCw className={`w-4 h-4 mr-2 ${isFetching ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="flex items-center justify-center py-8 text-muted-foreground">
            <Loader2 className="w-5 h-5 animate-spin mr-2" />
            Loading resources from kappasig.net…
          </div>
        ) : isError ? (
          <div className="text-sm text-red-600 dark:text-red-400 py-4" data-testid={`text-${testIdKey}-error`}>
            Could not load resources: {(error as Error)?.message}
          </div>
        ) : !data || data.links.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4">No resources found.</p>
        ) : (
          <div className="space-y-6">
            {Object.entries(grouped).map(([section, links]) => (
              <div key={section} className="space-y-2">
                {Object.keys(grouped).length > 1 && (
                  <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-wide">{section}</h3>
                )}
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {links.map((l, i) => (
                    <a
                      key={`${l.url}-${i}`}
                      href={l.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2 p-3 rounded-lg border bg-card hover:bg-emerald-50/60 hover:border-emerald-300 transition-colors text-sm"
                      data-testid={`link-${testIdKey}-${i}`}
                    >
                      <Link2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span className="flex-1 truncate">{l.title}</span>
                      <ExternalLink className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                    </a>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
import { format } from "date-fns";

function getFileIcon(mimeType: string) {
  if (mimeType.startsWith("image/")) return FileImage;
  if (mimeType.includes("spreadsheet") || mimeType.includes("csv") || mimeType.includes("excel")) return FileSpreadsheet;
  if (mimeType.includes("pdf") || mimeType.includes("document") || mimeType.includes("word")) return FileText;
  return FileIcon;
}

function formatFileSize(bytes: number): string {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
}

const ACCESS_LABELS: Record<string, string> = {
  all: "Everyone",
  sec: "SEC Only",
  commissioner: "Commissioners+",
  district: "District Leadership+",
  chapter: "Specific Chapter/District",
};

export default function FileRepository() {
  const { toast } = useToast();
  const { user } = useAuth();
  const [searchQuery, setSearchQuery] = useState("");
  const [filterTag, setFilterTag] = useState<string>("");
  const [filterAccess, setFilterAccess] = useState<string>("");
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [editingFile, setEditingFile] = useState<RepositoryFile | null>(null);

  const [uploadDescription, setUploadDescription] = useState("");
  const [uploadAccessLevel, setUploadAccessLevel] = useState("all");
  const [uploadDistrictId, setUploadDistrictId] = useState<string>("");
  const [uploadChapterId, setUploadChapterId] = useState<string>("");
  const [uploadTags, setUploadTags] = useState<string[]>([]);
  const [newTag, setNewTag] = useState("");
  const [pendingFile, setPendingFile] = useState<{ objectPath: string; name: string; size: number; type: string } | null>(null);

  const [editDescription, setEditDescription] = useState("");
  const [editAccessLevel, setEditAccessLevel] = useState("all");
  const [editDistrictId, setEditDistrictId] = useState<string>("");
  const [editChapterId, setEditChapterId] = useState<string>("");
  const [editTags, setEditTags] = useState<string[]>([]);
  const [editNewTag, setEditNewTag] = useState("");

  const { data: files = [], isLoading } = useQuery<RepositoryFile[]>({
    queryKey: ["/api/repository/files"],
  });

  const { data: allTags = [] } = useQuery<string[]>({
    queryKey: ["/api/repository/tags"],
  });

  const { data: districts = [] } = useQuery<District[]>({
    queryKey: ["/api/districts"],
  });

  const { data: chapters = [] } = useQuery<Chapter[]>({
    queryKey: ["/api/chapters"],
  });

  const { uploadFile, isUploading } = useUpload({
    onSuccess: (response) => {
      setPendingFile({
        objectPath: response.objectPath,
        name: response.metadata.name,
        size: response.metadata.size,
        type: response.metadata.contentType,
      });
    },
    onError: (error) => {
      toast({ title: "Upload Failed", description: error.message, variant: "destructive" });
    },
  });

  const saveFileMutation = useMutation({
    mutationFn: async (data: {
      fileName: string;
      originalName: string;
      mimeType: string;
      fileSize: number;
      objectPath: string;
      description?: string;
      accessLevel: string;
      districtId?: number;
      chapterId?: number;
      tags: string[];
    }) => {
      const response = await apiRequest("POST", "/api/repository/files", data);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/repository/files"] });
      queryClient.invalidateQueries({ queryKey: ["/api/repository/tags"] });
      toast({ title: "File Saved", description: "File has been added to the repository." });
      resetUploadForm();
      setIsUploadOpen(false);
    },
    onError: (error: Error) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const updateFileMutation = useMutation({
    mutationFn: async ({ id, ...data }: { id: number; description?: string; accessLevel?: string; districtId?: number | null; chapterId?: number | null; tags?: string[] }) => {
      const response = await apiRequest("PATCH", `/api/repository/files/${id}`, data);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/repository/files"] });
      queryClient.invalidateQueries({ queryKey: ["/api/repository/tags"] });
      toast({ title: "Updated", description: "File details updated." });
      setEditingFile(null);
    },
    onError: (error: Error) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const deleteFileMutation = useMutation({
    mutationFn: async (id: number) => {
      await apiRequest("DELETE", `/api/repository/files/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/repository/files"] });
      queryClient.invalidateQueries({ queryKey: ["/api/repository/tags"] });
      toast({ title: "Deleted", description: "File removed from repository." });
    },
    onError: (error: Error) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const resetUploadForm = () => {
    setUploadDescription("");
    setUploadAccessLevel("all");
    setUploadDistrictId("");
    setUploadChapterId("");
    setUploadTags([]);
    setNewTag("");
    setPendingFile(null);
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      await uploadFile(file);
    }
  };

  const handleSaveFile = () => {
    if (!pendingFile) return;
    saveFileMutation.mutate({
      fileName: pendingFile.name,
      originalName: pendingFile.name,
      mimeType: pendingFile.type,
      fileSize: pendingFile.size,
      objectPath: pendingFile.objectPath,
      description: uploadDescription || undefined,
      accessLevel: uploadAccessLevel,
      districtId: uploadDistrictId ? Number(uploadDistrictId) : undefined,
      chapterId: uploadChapterId ? Number(uploadChapterId) : undefined,
      tags: uploadTags,
    });
  };

  const handleAddTag = (tag: string, isEdit = false) => {
    const trimmed = tag.trim().toLowerCase();
    if (!trimmed) return;
    if (isEdit) {
      if (!editTags.includes(trimmed)) {
        setEditTags([...editTags, trimmed]);
      }
      setEditNewTag("");
    } else {
      if (!uploadTags.includes(trimmed)) {
        setUploadTags([...uploadTags, trimmed]);
      }
      setNewTag("");
    }
  };

  const handleEditFile = (file: RepositoryFile) => {
    setEditingFile(file);
    setEditDescription(file.description || "");
    setEditAccessLevel(file.accessLevel);
    setEditDistrictId(file.districtId ? String(file.districtId) : "");
    setEditChapterId(file.chapterId ? String(file.chapterId) : "");
    setEditTags(file.tags || []);
    setEditNewTag("");
  };

  const handleSaveEdit = () => {
    if (!editingFile) return;
    updateFileMutation.mutate({
      id: editingFile.id,
      description: editDescription,
      accessLevel: editAccessLevel,
      districtId: editDistrictId ? Number(editDistrictId) : null,
      chapterId: editChapterId ? Number(editChapterId) : null,
      tags: editTags,
    });
  };

  const userHierarchy = user?.officerHierarchyLevel ?? 6;
  const isSystemAdmin = (user as any)?.isSystemAdmin === true;
  const canUpload = userHierarchy <= 4 || isSystemAdmin;

  const filteredFiles = files.filter(file => {
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const matchesName = file.originalName.toLowerCase().includes(q);
      const matchesDesc = file.description?.toLowerCase().includes(q);
      const matchesTags = file.tags?.some(t => t.toLowerCase().includes(q));
      const matchesUploader = file.uploadedBy.toLowerCase().includes(q);
      if (!matchesName && !matchesDesc && !matchesTags && !matchesUploader) return false;
    }
    if (filterTag && !file.tags?.includes(filterTag)) return false;
    if (filterAccess && file.accessLevel !== filterAccess) return false;
    return true;
  });

  return (
    <div className="flex min-h-screen bg-slate-50/50">
      <Sidebar />
      <main className="flex-1 md:ml-64 p-4 md:p-8">
        <div className="max-w-6xl mx-auto space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h1 className="text-2xl md:text-3xl font-display font-bold text-slate-900" data-testid="text-page-title">
                Resources
              </h1>
              <p className="text-slate-500 mt-1">Shared documents and resources for all groups</p>
            </div>
            {canUpload && (
              <Dialog open={isUploadOpen} onOpenChange={(open) => { setIsUploadOpen(open); if (!open) resetUploadForm(); }}>
                <DialogTrigger asChild>
                  <Button data-testid="button-upload-file">
                    <Upload className="w-4 h-4 mr-2" />
                    Upload File
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-w-lg">
                  <DialogHeader>
                    <DialogTitle>Upload File</DialogTitle>
                  </DialogHeader>
                  <div className="space-y-4">
                    {!pendingFile ? (
                      <div className="space-y-2">
                        <Label>Select File</Label>
                        <div className="border-2 border-dashed rounded-lg p-6 text-center">
                          <input
                            type="file"
                            onChange={handleFileSelect}
                            disabled={isUploading}
                            className="hidden"
                            id="file-upload-input"
                            data-testid="input-file-upload"
                          />
                          <label htmlFor="file-upload-input" className="cursor-pointer">
                            <Upload className="w-8 h-8 mx-auto text-muted-foreground mb-2" />
                            <p className="text-sm text-muted-foreground">
                              {isUploading ? "Uploading..." : "Click to select a file"}
                            </p>
                            <p className="text-xs text-muted-foreground mt-1">PDF, DOC, XLS, images, and more (max 10MB)</p>
                          </label>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-3 p-3 bg-green-50 dark:bg-green-950 border border-green-200 dark:border-green-800 rounded-lg">
                          <FileText className="w-5 h-5 text-green-600" />
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium truncate">{pendingFile.name}</p>
                            <p className="text-xs text-muted-foreground">{formatFileSize(pendingFile.size)}</p>
                          </div>
                          <Button size="icon" variant="ghost" onClick={() => setPendingFile(null)} data-testid="button-remove-file">
                            <X className="w-4 h-4" />
                          </Button>
                        </div>

                        <div className="space-y-2">
                          <Label htmlFor="upload-desc">Description</Label>
                          <Textarea
                            id="upload-desc"
                            value={uploadDescription}
                            onChange={(e) => setUploadDescription(e.target.value)}
                            placeholder="Brief description of the file..."
                            className="min-h-[80px]"
                            data-testid="input-file-description"
                          />
                        </div>

                        <div className="space-y-2">
                          <Label>Access Level</Label>
                          <Select value={uploadAccessLevel} onValueChange={setUploadAccessLevel}>
                            <SelectTrigger data-testid="select-access-level">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="all">Everyone</SelectItem>
                              <SelectItem value="sec">SEC Only</SelectItem>
                              <SelectItem value="commissioner">Commissioners+</SelectItem>
                              <SelectItem value="district">District Leadership+</SelectItem>
                              <SelectItem value="chapter">Specific Chapter/District</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>

                        {uploadAccessLevel === "chapter" && (
                          <div className="grid grid-cols-2 gap-3">
                            <div className="space-y-2">
                              <Label>District</Label>
                              <Select value={uploadDistrictId} onValueChange={setUploadDistrictId}>
                                <SelectTrigger data-testid="select-district">
                                  <SelectValue placeholder="All districts" />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="none">All Districts</SelectItem>
                                  {districts.map(d => (
                                    <SelectItem key={d.id} value={String(d.id)}>{d.name}</SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                            <div className="space-y-2">
                              <Label>Chapter</Label>
                              <Select value={uploadChapterId} onValueChange={setUploadChapterId}>
                                <SelectTrigger data-testid="select-chapter">
                                  <SelectValue placeholder="All chapters" />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="none">All Chapters</SelectItem>
                                  {chapters
                                    .filter(c => !uploadDistrictId || c.districtId === Number(uploadDistrictId))
                                    .map(c => (
                                      <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>
                                    ))}
                                </SelectContent>
                              </Select>
                            </div>
                          </div>
                        )}

                        <div className="space-y-2">
                          <Label>Tags</Label>
                          <div className="flex gap-2">
                            <Input
                              value={newTag}
                              onChange={(e) => setNewTag(e.target.value)}
                              placeholder="Add a tag..."
                              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleAddTag(newTag); } }}
                              data-testid="input-new-tag"
                            />
                            <Button size="icon" variant="outline" onClick={() => handleAddTag(newTag)} data-testid="button-add-tag">
                              <Plus className="w-4 h-4" />
                            </Button>
                          </div>
                          {uploadTags.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-2">
                              {uploadTags.map(tag => (
                                <Badge key={tag} variant="secondary" className="gap-1">
                                  {tag}
                                  <X className="w-3 h-3 cursor-pointer" onClick={() => setUploadTags(uploadTags.filter(t => t !== tag))} />
                                </Badge>
                              ))}
                            </div>
                          )}
                          {allTags.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1">
                              <span className="text-xs text-muted-foreground mr-1">Existing:</span>
                              {allTags.filter(t => !uploadTags.includes(t)).slice(0, 10).map(tag => (
                                <Badge
                                  key={tag}
                                  variant="outline"
                                  className="cursor-pointer text-xs"
                                  onClick={() => handleAddTag(tag)}
                                  data-testid={`tag-suggestion-${tag}`}
                                >
                                  + {tag}
                                </Badge>
                              ))}
                            </div>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                  {pendingFile && (
                    <DialogFooter>
                      <DialogClose asChild>
                        <Button variant="outline" data-testid="button-cancel-upload">Cancel</Button>
                      </DialogClose>
                      <Button onClick={handleSaveFile} disabled={saveFileMutation.isPending} data-testid="button-save-file">
                        {saveFileMutation.isPending ? "Saving..." : "Save to Repository"}
                      </Button>
                    </DialogFooter>
                  )}
                </DialogContent>
              </Dialog>
            )}
          </div>

          <Card>
            <CardContent className="pt-6">
              <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search files by name, description, tags, or uploader..."
                    className="pl-9"
                    data-testid="input-search-files"
                  />
                </div>
                <Select value={filterTag} onValueChange={(v) => setFilterTag(v === "all" ? "" : v)}>
                  <SelectTrigger className="w-[180px]" data-testid="select-filter-tag">
                    <Tag className="w-4 h-4 mr-2" />
                    <SelectValue placeholder="Filter by tag" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Tags</SelectItem>
                    {allTags.map(tag => (
                      <SelectItem key={tag} value={tag}>{tag}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={filterAccess} onValueChange={(v) => setFilterAccess(v === "all" ? "" : v)}>
                  <SelectTrigger className="w-[180px]" data-testid="select-filter-access">
                    <Filter className="w-4 h-4 mr-2" />
                    <SelectValue placeholder="Access level" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Levels</SelectItem>
                    <SelectItem value="all-level">Everyone</SelectItem>
                    <SelectItem value="sec">SEC Only</SelectItem>
                    <SelectItem value="commissioner">Commissioners+</SelectItem>
                    <SelectItem value="district">District Leadership+</SelectItem>
                    <SelectItem value="chapter">Chapter Specific</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </CardContent>
          </Card>

          <KappaSigResourcesSection />

          <KappaSigResourcesSection
            endpoint="/api/kappasig/volunteer-resources"
            title="Volunteer Resources"
            description="Volunteer training resources pulled from kappasig.net"
            testIdKey="kappasig-volunteer-resources"
          />

          {isLoading ? (
            <div className="text-center py-12 text-muted-foreground">Loading files...</div>
          ) : filteredFiles.length === 0 ? (
            <Card>
              <CardContent className="py-12 text-center">
                <FolderOpen className="w-12 h-12 mx-auto text-muted-foreground mb-4" />
                <h3 className="text-lg font-semibold text-slate-700 mb-1">No files found</h3>
                <p className="text-muted-foreground text-sm">
                  {files.length === 0 ? "No files have been uploaded yet." : "No files match your search criteria."}
                </p>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {filteredFiles.map(file => {
                const Icon = getFileIcon(file.mimeType);
                const canModify = isSystemAdmin
                  || (file.uploadedByEmail === (user?.officerEmail || user?.email))
                  || userHierarchy <= 3;

                return (
                  <Card key={file.id} data-testid={`file-card-${file.id}`}>
                    <CardContent className="py-4">
                      <div className="flex items-start gap-4">
                        <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                          <Icon className="w-5 h-5 text-primary" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <h3 className="font-semibold text-slate-900 truncate" data-testid={`text-filename-${file.id}`}>
                                {file.originalName}
                              </h3>
                              {file.description && (
                                <p className="text-sm text-muted-foreground mt-0.5 line-clamp-2">{file.description}</p>
                              )}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <a href={file.objectPath} target="_blank" rel="noopener noreferrer">
                                <Button size="icon" variant="ghost" data-testid={`button-download-${file.id}`}>
                                  <Download className="w-4 h-4" />
                                </Button>
                              </a>
                              {canModify && (
                                <>
                                  <Button size="icon" variant="ghost" onClick={() => handleEditFile(file)} data-testid={`button-edit-${file.id}`}>
                                    <Edit className="w-4 h-4" />
                                  </Button>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    onClick={() => {
                                      if (confirm("Are you sure you want to delete this file?")) {
                                        deleteFileMutation.mutate(file.id);
                                      }
                                    }}
                                    data-testid={`button-delete-${file.id}`}
                                  >
                                    <Trash2 className="w-4 h-4 text-red-500" />
                                  </Button>
                                </>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-3 mt-2 flex-wrap text-xs text-muted-foreground">
                            <span className="flex items-center gap-1">
                              <Shield className="w-3 h-3" />
                              {ACCESS_LABELS[file.accessLevel] || file.accessLevel}
                            </span>
                            <span className="flex items-center gap-1">
                              <User className="w-3 h-3" />
                              {file.uploadedBy}
                            </span>
                            <span className="flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {file.createdAt ? format(new Date(file.createdAt), "MMM d, yyyy") : "Unknown"}
                            </span>
                            <span>{formatFileSize(file.fileSize)}</span>
                          </div>
                          {file.tags && file.tags.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-2">
                              {file.tags.map(tag => (
                                <Badge
                                  key={tag}
                                  variant="outline"
                                  className="text-xs cursor-pointer"
                                  onClick={() => setFilterTag(tag)}
                                  data-testid={`badge-tag-${file.id}-${tag}`}
                                >
                                  <Tag className="w-3 h-3 mr-1" />
                                  {tag}
                                </Badge>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>

        <Dialog open={!!editingFile} onOpenChange={(open) => { if (!open) setEditingFile(null); }}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>Edit File Details</DialogTitle>
            </DialogHeader>
            {editingFile && (
              <div className="space-y-4">
                <div className="flex items-center gap-3 p-3 bg-muted rounded-lg">
                  <FileText className="w-5 h-5 text-muted-foreground" />
                  <span className="text-sm font-medium truncate">{editingFile.originalName}</span>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="edit-desc">Description</Label>
                  <Textarea
                    id="edit-desc"
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    placeholder="Brief description..."
                    className="min-h-[80px]"
                    data-testid="input-edit-description"
                  />
                </div>

                <div className="space-y-2">
                  <Label>Access Level</Label>
                  <Select value={editAccessLevel} onValueChange={setEditAccessLevel}>
                    <SelectTrigger data-testid="select-edit-access-level">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Everyone</SelectItem>
                      <SelectItem value="sec">SEC Only</SelectItem>
                      <SelectItem value="commissioner">Commissioners+</SelectItem>
                      <SelectItem value="district">District Leadership+</SelectItem>
                      <SelectItem value="chapter">Specific Chapter/District</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {editAccessLevel === "chapter" && (
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-2">
                      <Label>District</Label>
                      <Select value={editDistrictId} onValueChange={setEditDistrictId}>
                        <SelectTrigger>
                          <SelectValue placeholder="All districts" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">All Districts</SelectItem>
                          {districts.map(d => (
                            <SelectItem key={d.id} value={String(d.id)}>{d.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label>Chapter</Label>
                      <Select value={editChapterId} onValueChange={setEditChapterId}>
                        <SelectTrigger>
                          <SelectValue placeholder="All chapters" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">All Chapters</SelectItem>
                          {chapters
                            .filter(c => !editDistrictId || c.districtId === Number(editDistrictId))
                            .map(c => (
                              <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <Label>Tags</Label>
                  <div className="flex gap-2">
                    <Input
                      value={editNewTag}
                      onChange={(e) => setEditNewTag(e.target.value)}
                      placeholder="Add a tag..."
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleAddTag(editNewTag, true); } }}
                      data-testid="input-edit-tag"
                    />
                    <Button size="icon" variant="outline" onClick={() => handleAddTag(editNewTag, true)}>
                      <Plus className="w-4 h-4" />
                    </Button>
                  </div>
                  {editTags.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-2">
                      {editTags.map(tag => (
                        <Badge key={tag} variant="secondary" className="gap-1">
                          {tag}
                          <X className="w-3 h-3 cursor-pointer" onClick={() => setEditTags(editTags.filter(t => t !== tag))} />
                        </Badge>
                      ))}
                    </div>
                  )}
                  {allTags.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-1">
                      <span className="text-xs text-muted-foreground mr-1">Existing:</span>
                      {allTags.filter(t => !editTags.includes(t)).slice(0, 10).map(tag => (
                        <Badge
                          key={tag}
                          variant="outline"
                          className="cursor-pointer text-xs"
                          onClick={() => handleAddTag(tag, true)}
                        >
                          + {tag}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setEditingFile(null)} data-testid="button-cancel-edit">Cancel</Button>
              <Button onClick={handleSaveEdit} disabled={updateFileMutation.isPending} data-testid="button-save-edit">
                {updateFileMutation.isPending ? "Saving..." : "Save Changes"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </main>
    </div>
  );
}
