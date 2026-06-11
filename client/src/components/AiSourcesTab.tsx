import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RefreshCw, Loader2, AlertCircle, CheckCircle2, Info, Plus } from "lucide-react";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { AiSource } from "@shared/schema";
import { formatDistanceToNow } from "date-fns";

type NewSourceKind = "page" | "file" | "resource-list";

interface AiJobState {
  sourceId: number;
  status: "queued" | "running" | "done" | "error";
  step: string;
  startedAt: number;
  finishedAt: number | null;
  documentsFound: number;
  documentsProcessed: number;
  error: string | null;
  log: string[];
}

export function AiSourcesTab() {
  const { toast } = useToast();

  const { data: sources = [] } = useQuery<AiSource[]>({
    queryKey: ["/api/ai/sources"],
  });

  const { data: jobs = [] } = useQuery<AiJobState[]>({
    queryKey: ["/api/ai/jobs"],
    refetchInterval: (q) => {
      const data = q.state.data as AiJobState[] | undefined;
      const anyActive = (data || []).some((j) => j.status === "running" || j.status === "queued");
      return anyActive ? 2000 : 15000;
    },
  });

  const jobBySource = new Map(jobs.map((j) => [j.sourceId, j]));
  const anyActive = jobs.some((j) => j.status === "running" || j.status === "queued");
  const totalDocs = sources.reduce((sum, s) => sum + (s.documentCount || 0), 0);

  const refreshOne = useMutation({
    mutationFn: async (sourceId: number) => {
      await apiRequest("POST", `/api/ai/sources/${sourceId}/refresh`);
    },
    onSuccess: () => {
      toast({ title: "Refresh started", description: "This runs in the background — watch the progress below." });
      queryClient.invalidateQueries({ queryKey: ["/api/ai/jobs"] });
    },
    onError: (err: any) => {
      toast({ title: "Could not start refresh", description: err?.message || "Unknown error", variant: "destructive" });
    },
    onSettled: () => {
      setTimeout(() => queryClient.invalidateQueries({ queryKey: ["/api/ai/sources"] }), 1000);
    },
  });

  const refreshAll = useMutation({
    mutationFn: async () => {
      await apiRequest("POST", "/api/ai/refresh-all");
    },
    onSuccess: () => {
      toast({ title: "Full refresh started", description: "Indexing every source — this may take 30+ minutes." });
      queryClient.invalidateQueries({ queryKey: ["/api/ai/jobs"] });
    },
    onError: (err: any) => {
      toast({ title: "Could not start refresh", description: err?.message || "Unknown error", variant: "destructive" });
    },
  });

  const [newUrl, setNewUrl] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newKind, setNewKind] = useState<NewSourceKind>("page");

  const addSource = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/ai/sources", {
        url: newUrl.trim(),
        title: newTitle.trim(),
        kind: newKind,
      });
      return (await res.json()) as AiSource;
    },
    onSuccess: (created) => {
      setNewUrl("");
      setNewTitle("");
      setNewKind("page");
      queryClient.invalidateQueries({ queryKey: ["/api/ai/sources"] });
      // Kick off ingestion right away so "Import Information" actually imports.
      // refreshOne handles its own toast/credential errors; if another refresh
      // is already running it'll surface a "try later" message and the source
      // stays added so the admin can refresh it manually.
      toast({ title: "Resource added", description: "Importing now — watch the progress below." });
      refreshOne.mutate(created.id);
    },
    onError: (err: any) => {
      toast({ title: "Could not add resource", description: err?.message || "Unknown error", variant: "destructive" });
    },
  });

  const canAdd = newUrl.trim().length > 0 && newTitle.trim().length > 0;

  return (
    <div className="space-y-3">
      <Card className="border-0 shadow-md">
        <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm text-muted-foreground">
            {sources.length} source{sources.length === 1 ? "" : "s"} configured ·{" "}
            <span data-testid="text-total-docs">{totalDocs}</span> document
            {totalDocs === 1 ? "" : "s"} indexed
          </div>
          <Button
            onClick={() => refreshAll.mutate()}
            disabled={anyActive || refreshAll.isPending}
            data-testid="button-refresh-all"
          >
            {anyActive ? (
              <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Refreshing…</>
            ) : (
              <><RefreshCw className="w-4 h-4 mr-2" /> Refresh All</>
            )}
          </Button>
        </CardContent>
      </Card>

      <Card className="border-0 shadow-md">
        <CardContent className="p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Plus className="w-4 h-4" /> Import Information
          </div>
          <p className="text-xs text-muted-foreground">
            Paste a link to a web page, a document (PDF/Word), or a page full of resource links, then
            import it into the knowledge base so the AI can answer questions about it.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="new-source-url">URL</Label>
              <Input
                id="new-source-url"
                type="url"
                placeholder="https://example.com/handbook.pdf"
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
                data-testid="input-new-source-url"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="new-source-title">Title</Label>
              <Input
                id="new-source-title"
                placeholder="e.g. 2024 Member Handbook"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                data-testid="input-new-source-title"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="new-source-kind">Type</Label>
              <Select value={newKind} onValueChange={(v) => setNewKind(v as NewSourceKind)}>
                <SelectTrigger id="new-source-kind" data-testid="select-new-source-kind">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="page">A single web page</SelectItem>
                  <SelectItem value="file">A direct file link (PDF / Word)</SelectItem>
                  <SelectItem value="resource-list">A page with links to many documents</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="flex justify-end">
            <Button
              onClick={() => addSource.mutate()}
              disabled={!canAdd || addSource.isPending}
              data-testid="button-add-source"
            >
              {addSource.isPending ? (
                <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Adding…</>
              ) : (
                <><Plus className="w-4 h-4 mr-2" /> Import Information</>
              )}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="border-blue-200 bg-blue-50/60 dark:bg-blue-950/20">
        <CardContent className="p-3 flex items-start gap-2 text-xs text-blue-900 dark:text-blue-200">
          <Info className="w-4 h-4 mt-0.5 flex-shrink-0" />
          <div>
            A full refresh logs into kappasig.net as you, downloads every PDF/Word doc, and transcribes
            every training video via Whisper. Expect 30–60 minutes and roughly $5–10 in OpenAI usage for
            the initial pull. You can leave this page and come back — progress keeps running.
            <span className="block mt-1 font-medium">
              Note: "Refresh All" skips the Kappa Sigma Public Website because it's so large — refresh it
              on its own using its individual Refresh button at the bottom of the list.
            </span>
          </div>
        </CardContent>
      </Card>

      {sources.map((s) => {
        const job = jobBySource.get(s.id);
        const active = job && (job.status === "running" || job.status === "queued");
        return (
          <Card key={s.id} className="border-0 shadow-sm" data-testid={`card-source-${s.id}`}>
            <CardContent className="p-4 space-y-2">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold truncate" data-testid={`text-source-title-${s.id}`}>
                    {s.title}
                  </div>
                  <a
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-blue-600 hover:underline break-all"
                  >
                    {s.url}
                  </a>
                  <div className="mt-1 text-xs text-muted-foreground flex flex-wrap gap-x-4 gap-y-1">
                    <span>Kind: {s.kind}</span>
                    <span>Documents: {s.documentCount}</span>
                    <span>
                      Last refreshed:{" "}
                      {s.lastScrapedAt
                        ? formatDistanceToNow(new Date(s.lastScrapedAt), { addSuffix: true })
                        : "never"}
                    </span>
                    {s.lastStatus === "ok" && (
                      <span className="flex items-center gap-1 text-emerald-600">
                        <CheckCircle2 className="w-3 h-3" /> ok
                      </span>
                    )}
                    {s.lastStatus === "error" && (
                      <span className="flex items-center gap-1 text-destructive">
                        <AlertCircle className="w-3 h-3" /> error
                      </span>
                    )}
                  </div>
                  {s.lastError && (
                    <div className="mt-1 text-xs text-destructive break-words">{s.lastError}</div>
                  )}
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => refreshOne.mutate(s.id)}
                  disabled={!!active || refreshOne.isPending || anyActive}
                  data-testid={`button-refresh-source-${s.id}`}
                >
                  {active ? (
                    <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Running</>
                  ) : (
                    <><RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Refresh</>
                  )}
                </Button>
              </div>

              {job && (
                <div className="border-t pt-2 mt-2 space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      {job.status === "running" && <Loader2 className="w-3 h-3 animate-spin text-blue-600" />}
                      {job.status === "done" && <CheckCircle2 className="w-3 h-3 text-emerald-600" />}
                      {job.status === "error" && <AlertCircle className="w-3 h-3 text-destructive" />}
                      <span className="font-medium capitalize">{job.status}</span>
                      <span className="text-muted-foreground">— {job.step}</span>
                    </div>
                    {job.documentsFound > 0 && (
                      <span className="text-muted-foreground">
                        {job.documentsProcessed} / {job.documentsFound}
                      </span>
                    )}
                  </div>
                  {job.documentsFound > 0 && (
                    <div className="h-1.5 bg-slate-200 dark:bg-slate-700 rounded overflow-hidden">
                      <div
                        className="h-full bg-blue-500 transition-all"
                        style={{
                          width: `${Math.min(100, (job.documentsProcessed / Math.max(1, job.documentsFound)) * 100)}%`,
                        }}
                      />
                    </div>
                  )}
                  {job.error && (
                    <div className="text-xs text-destructive break-words">{job.error}</div>
                  )}
                  {job.log.length > 0 && (
                    <details className="text-xs">
                      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
                        Show log ({job.log.length} lines)
                      </summary>
                      <pre className="mt-1 p-2 bg-slate-50 dark:bg-slate-800 rounded text-[10px] leading-relaxed max-h-64 overflow-auto whitespace-pre-wrap break-words">
                        {job.log.slice(-50).join("\n")}
                      </pre>
                    </details>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
