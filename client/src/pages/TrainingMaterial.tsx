import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Sidebar } from "@/components/Sidebar";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogClose, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest } from "@/lib/queryClient";
import {
  BookOpen,
  Plus,
  ExternalLink,
  FileText,
  Video,
  Link2,
  Trash2,
  Search,
  Loader2,
  GraduationCap,
  RefreshCw,
  Maximize2,
} from "lucide-react";

function VolunteerTrainingVideosSection() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const videosKey = ["/api/kappasig/training-videos", "Volunteer_Video"] as const;
  const { data, isLoading, isError, error, isFetching } = useQuery<{
    videos: { title: string; embedUrl: string }[];
    cachedAt?: number;
  }>({
    queryKey: videosKey,
    queryFn: async () => {
      const res = await fetch("/api/kappasig/training-videos?category=Volunteer_Video", { credentials: "include" });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.message || `Failed (${res.status})`);
      }
      return res.json();
    },
    staleTime: 6 * 60 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  // Refresh re-scrapes kappasig.net (refresh=1) and can take up to a minute.
  // Run it through a mutation so the button shows a spinner, is disabled while
  // working, and surfaces any scrape error instead of silently doing nothing.
  const refresh = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/kappasig/training-videos?category=Volunteer_Video&refresh=1", { credentials: "include" });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.message || `Refresh failed (${res.status})`);
      }
      return res.json();
    },
    onSuccess: (fresh) => {
      queryClient.setQueryData(videosKey, fresh);
      toast({ title: "Training videos refreshed", description: `Loaded ${fresh?.videos?.length ?? 0} video(s) from kappasig.net.` });
    },
    onError: (e: any) => toast({ title: "Refresh failed", description: e?.message || "Could not refresh training videos.", variant: "destructive" }),
  });
  const busy = isFetching || refresh.isPending;

  return (
    <Card data-testid="card-volunteer-training-videos">
      <CardContent className="p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
              <Video className="w-5 h-5 text-emerald-600" />
              KappaSig.net Volunteer Training Videos
            </h2>
            <p className="text-sm text-muted-foreground mt-1">
              Official volunteer training webinars pulled from kappasig.net
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => refresh.mutate()}
            disabled={busy}
            data-testid="button-refresh-training-videos"
          >
            <RefreshCw className={`w-4 h-4 mr-2 ${busy ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center py-12 text-muted-foreground">
            <Loader2 className="w-5 h-5 animate-spin mr-2" />
            Loading videos from kappasig.net (this may take up to a minute on first load)…
          </div>
        ) : isError ? (
          <div className="text-sm text-red-600 dark:text-red-400 py-4" data-testid="text-training-videos-error">
            Could not load training videos: {(error as Error)?.message}
          </div>
        ) : !data || data.videos.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4">No videos available.</p>
        ) : (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {data.videos.map((v, i) => {
              const src = /vimeo\.com/.test(v.embedUrl)
                ? v.embedUrl + (v.embedUrl.includes("?") ? "&" : "?") + "title=0&byline=0&portrait=0"
                : v.embedUrl;
              return (
                <div key={`${v.embedUrl}-${i}`} className="space-y-2" data-testid={`video-card-${i}`}>
                  <div
                    id={`video-wrap-${i}`}
                    className="group relative w-full overflow-hidden rounded-lg border bg-black"
                    style={{ paddingBottom: "56.25%" }}
                  >
                    <iframe
                      id={`iframe-video-${i}`}
                      src={src}
                      className="absolute inset-0 w-full h-full"
                      title={v.title}
                      frameBorder={0}
                      allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
                      allowFullScreen
                      data-testid={`iframe-video-${i}`}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const wrap = document.getElementById(`video-wrap-${i}`);
                        const ifr = document.getElementById(`iframe-video-${i}`);
                        const target: any = ifr || wrap;
                        if (!target) return;
                        const req = target.requestFullscreen || target.webkitRequestFullscreen || target.mozRequestFullScreen || target.msRequestFullscreen;
                        if (req) req.call(target);
                      }}
                      className="absolute top-2 right-2 z-10 inline-flex items-center gap-1 rounded-md bg-black/60 hover:bg-black/80 text-white text-xs px-2 py-1 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                      aria-label="View fullscreen"
                      data-testid={`button-fullscreen-${i}`}
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                      Fullscreen
                    </button>
                  </div>
                  <p className="text-sm font-medium text-foreground line-clamp-2" data-testid={`text-video-title-${i}`}>{v.title}</p>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

interface TrainingItem {
  id: number;
  title: string;
  description: string | null;
  category: string;
  type: string;
  url: string;
  createdBy: string;
  createdAt: string;
}

const categoryLabels: Record<string, string> = {
  onboarding: "Onboarding",
  leadership: "Leadership",
  operations: "Operations",
  recruitment: "Recruitment",
  rush: "Rush",
  agc: "AGC",
  presentations: "Presentations",
  manuals: "Manuals",
  ritual: "Ritual & Ceremony",
  compliance: "Compliance",
  general: "General",
};

const typeIcons: Record<string, typeof FileText> = {
  document: FileText,
  video: Video,
  link: Link2,
};

export default function TrainingMaterial() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const isAdmin = (user as any)?.isSystemAdmin === true;
  // KappaSig.net Volunteer Training Videos are for district volunteers, not
  // undergraduates — gate to admins, SEC, Commissioners, and DGM/ADGM.
  const userAllTypes: string[] = (user as any)?.allTypes || [(user as any)?.officerType].filter(Boolean);
  const userAllRoles: string[] = (user as any)?.allRoles || [(user as any)?.officerRole].filter(Boolean);
  const canSeeVolunteerVideos =
    isAdmin ||
    userAllTypes.includes("sec") ||
    userAllRoles.includes("COMM") ||
    userAllRoles.includes("DGM") ||
    userAllRoles.includes("ADGM");

  const [createDialog, setCreateDialog] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterCategory, setFilterCategory] = useState("all");
  const [form, setForm] = useState({ title: "", description: "", category: "general", type: "link", url: "" });

  const { data: items = [], isLoading } = useQuery<TrainingItem[]>({
    queryKey: ["/api/training-materials"],
    queryFn: async () => {
      const res = await fetch("/api/training-materials", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch training materials");
      return res.json();
    },
  });

  const createMutation = useMutation({
    mutationFn: (data: any) => apiRequest("POST", "/api/training-materials", data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/training-materials"] });
      setCreateDialog(false);
      setForm({ title: "", description: "", category: "general", type: "link", url: "" });
      toast({ title: "Training material added" });
    },
    onError: () => toast({ title: "Failed to add training material", variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => apiRequest("DELETE", `/api/training-materials/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/training-materials"] });
      toast({ title: "Training material removed" });
    },
    onError: () => toast({ title: "Failed to delete", variant: "destructive" }),
  });

  const filtered = items.filter(item => {
    const matchesSearch = !searchQuery ||
      item.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.description?.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCategory = filterCategory === "all" || item.category === filterCategory;
    return matchesSearch && matchesCategory;
  });

  const grouped = Object.entries(categoryLabels).reduce((acc, [key, label]) => {
    const categoryItems = filtered.filter(i => i.category === key);
    if (categoryItems.length > 0) acc.push({ key, label, items: categoryItems });
    return acc;
  }, [] as { key: string; label: string; items: TrainingItem[] }[]);

  return (
    <div className="flex min-h-screen bg-background">
      <Sidebar />
      <main className="flex-1 md:ml-64 p-4 md:p-8 space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl md:text-3xl font-display font-bold text-foreground" data-testid="text-training-title">
              Training Material
            </h1>
            <p className="text-muted-foreground mt-1">
              Educational resources, guides, and training content
            </p>
          </div>
          {isAdmin && (
            <Dialog open={createDialog} onOpenChange={setCreateDialog}>
              <DialogTrigger asChild>
                <Button data-testid="button-add-training">
                  <Plus className="w-4 h-4 mr-2" /> Add Material
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-lg">
                <DialogHeader>
                  <DialogTitle>Add Training Material</DialogTitle>
                  <DialogDescription>Add a link to training content for volunteers and officers.</DialogDescription>
                </DialogHeader>
                <div className="space-y-4 py-4">
                  <div className="space-y-2">
                    <Label>Title *</Label>
                    <Input value={form.title} onChange={e => setForm(p => ({ ...p, title: e.target.value }))} placeholder="Officer Onboarding Guide" data-testid="input-training-title" />
                  </div>
                  <div className="space-y-2">
                    <Label>Description</Label>
                    <Textarea value={form.description} onChange={e => setForm(p => ({ ...p, description: e.target.value }))} placeholder="Brief description of this training resource..." className="resize-none" data-testid="input-training-description" />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label>Category</Label>
                      <Select value={form.category} onValueChange={v => setForm(p => ({ ...p, category: v }))}>
                        <SelectTrigger data-testid="select-training-category">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {Object.entries(categoryLabels).map(([value, label]) => (
                            <SelectItem key={value} value={value}>{label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label>Type</Label>
                      <Select value={form.type} onValueChange={v => setForm(p => ({ ...p, type: v }))}>
                        <SelectTrigger data-testid="select-training-type">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="link">Link</SelectItem>
                          <SelectItem value="document">Document</SelectItem>
                          <SelectItem value="video">Video</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label>URL *</Label>
                    <Input value={form.url} onChange={e => setForm(p => ({ ...p, url: e.target.value }))} placeholder="https://..." data-testid="input-training-url" />
                  </div>
                </div>
                <DialogFooter>
                  <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
                  <Button
                    onClick={() => createMutation.mutate(form)}
                    disabled={createMutation.isPending || !form.title.trim() || !form.url.trim()}
                    data-testid="button-submit-training"
                  >
                    {createMutation.isPending ? "Adding..." : "Add Material"}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-4">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              placeholder="Search training materials..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9"
              data-testid="input-search-training"
            />
          </div>
          <Select value={filterCategory} onValueChange={setFilterCategory}>
            <SelectTrigger className="w-full sm:w-48" data-testid="select-filter-category">
              <SelectValue placeholder="All Categories" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Categories</SelectItem>
              {Object.entries(categoryLabels).map(([value, label]) => (
                <SelectItem key={value} value={value}>{label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {canSeeVolunteerVideos && <VolunteerTrainingVideosSection />}

        {isLoading ? (
          <div className="flex justify-center py-12">
            <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
          </div>
        ) : filtered.length === 0 ? (
          <Card>
            <CardContent className="py-12">
              <div className="text-center">
                <GraduationCap className="w-12 h-12 mx-auto mb-4 text-muted-foreground opacity-50" />
                <h3 className="text-lg font-semibold mb-2">No Training Materials Yet</h3>
                <p className="text-muted-foreground">
                  {isAdmin ? "Add training resources for your team using the button above." : "Training materials will appear here once added by an administrator."}
                </p>
              </div>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-8">
            {grouped.map(group => (
              <div key={group.key} className="space-y-3">
                <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
                  <BookOpen className="w-5 h-5 text-emerald-600" />
                  {group.label}
                </h2>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {group.items.map(item => {
                    const TypeIcon = typeIcons[item.type] || Link2;
                    return (
                      <Card key={item.id} className="overflow-visible" data-testid={`card-training-${item.id}`}>
                        <CardContent className="p-4">
                          <div className="flex items-start gap-3">
                            <div className="p-2 rounded-lg bg-emerald-50 text-emerald-600 shrink-0">
                              <TypeIcon className="w-5 h-5" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <a
                                href={item.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-medium text-foreground hover:text-emerald-700 transition-colors inline-flex items-center gap-1.5"
                                data-testid={`link-training-${item.id}`}
                              >
                                {item.title}
                                <ExternalLink className="w-3.5 h-3.5 opacity-50" />
                              </a>
                              {item.description && (
                                <p className="text-sm text-muted-foreground mt-1 line-clamp-2">{item.description}</p>
                              )}
                              <div className="flex items-center gap-2 mt-2 flex-wrap">
                                <Badge variant="secondary" className="text-xs">{item.type}</Badge>
                              </div>
                            </div>
                            {isAdmin && (
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => { if (confirm("Remove this training material?")) deleteMutation.mutate(item.id); }}
                                data-testid={`button-delete-training-${item.id}`}
                              >
                                <Trash2 className="w-4 h-4 text-muted-foreground" />
                              </Button>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
