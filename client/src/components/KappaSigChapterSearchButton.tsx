import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { Search, Loader2, ExternalLink, CheckCircle2, AlertTriangle } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { normalizeChapterQuery } from "@shared/kappaSigUrls";

interface KappaSigChapterSearchButtonProps {
  chapterId: number;
  chapterName: string;
  currentSalesforceId?: string | null;
  entityType?: "chapter" | "district";
}

interface SearchHit {
  id: string;
  slug: string;
  url: string;
  label: string;
}

export function KappaSigChapterSearchButton({ chapterId, chapterName, currentSalesforceId, entityType = "chapter" }: KappaSigChapterSearchButtonProps) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(normalizeChapterQuery(chapterName));
  const [results, setResults] = useState<SearchHit[] | null>(null);
  const entityLabel = entityType === "district" ? "District" : "Chapter";
  const patchUrl = entityType === "district"
    ? `/api/districts/${chapterId}/salesforce-id`
    : `/api/chapters/${chapterId}/salesforce-id`;
  const invalidationKey = entityType === "district" ? ["/api/districts"] : ["/api/chapters"];

  const normalizedQuery = normalizeChapterQuery(query);
  const wasNormalized = normalizedQuery !== query.trim();

  const search = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/kappasig/search-chapter", { query: normalizedQuery });
      return (await res.json()) as { ok: boolean; results?: SearchHit[]; message?: string };
    },
    onSuccess: (data) => {
      if (data.ok) setResults(data.results || []);
      else toast({ title: "Search failed", description: data.message, variant: "destructive" });
    },
    onError: (e: any) => toast({ title: "Search failed", description: e.message, variant: "destructive" }),
  });

  const save = useMutation({
    mutationFn: async (sfId: string) =>
      apiRequest("PATCH", patchUrl, { salesforceId: sfId }),
    onSuccess: (_res, sfId) => {
      queryClient.invalidateQueries({ queryKey: invalidationKey });
      queryClient.invalidateQueries({ queryKey: [...invalidationKey, chapterId] });
      toast({ title: `${entityLabel} ID saved`, description: `Set to ${sfId}` });
      setOpen(false);
    },
    onError: (e: any) => toast({ title: "Save failed", description: e.message, variant: "destructive" }),
  });

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) {
      setQuery(normalizeChapterQuery(chapterName));
      setResults(null);
    }
  };

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => handleOpenChange(true)}
        data-testid={`button-search-kappasig-${entityType}`}
      >
        <Search className="w-4 h-4 mr-2" />
        {currentSalesforceId ? "Re-link kappasig.net ID" : "Find on kappasig.net"}
      </Button>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Search className="w-5 h-5" /> Find {entityLabel} on kappasig.net
            </DialogTitle>
            <DialogDescription>
              Search the kappasig.net global directory and pick the matching {entityLabel.toLowerCase()}. The 18-character Salesforce Account ID will be saved as this {entityLabel.toLowerCase()}'s <strong>{entityLabel} ID</strong>.
            </DialogDescription>
          </DialogHeader>

          {currentSalesforceId && (
            <div className="flex items-center gap-2 p-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-md text-sm text-emerald-800 dark:text-emerald-200">
              <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
              <span>Currently linked: <code className="font-mono">{currentSalesforceId}</code></span>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="ks-chapter-search-query">Search query</Label>
            <div className="flex gap-2">
              <Input
                id="ks-chapter-search-query"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && query.trim()) search.mutate(); }}
                placeholder="Theta Rho"
                data-testid="input-ks-chapter-search-query"
              />
              <Button
                onClick={() => search.mutate()}
                disabled={!query.trim() || search.isPending}
                data-testid="button-run-ks-chapter-search"
              >
                {search.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : "Search"}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Searches the same global search used on kappasig.net. Greek-letter names are automatically hyphenated (e.g. <code>Theta Rho</code> → <code>Theta-Rho</code>). First login can take 15–30s.
              {wasNormalized && (
                <> Searching as <code className="font-mono">{normalizedQuery}</code>.</>
              )}
            </p>
          </div>

          {results !== null && (
            <div className="space-y-2 max-h-[40vh] overflow-y-auto">
              {results.length === 0 ? (
                <div className="flex items-start gap-2 p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-md text-sm text-amber-800 dark:text-amber-200">
                  <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                  <span>No matching chapter accounts found. Try a different query (e.g., the Greek-letter name without spaces, or the school name).</span>
                </div>
              ) : (
                results.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between gap-3 p-3 border rounded-md hover:bg-muted/50"
                    data-testid={`row-ks-chapter-result-${r.id}`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-medium truncate" data-testid={`text-ks-chapter-label-${r.id}`}>{r.label}</div>
                      <div className="flex items-center gap-2 mt-1">
                        <code className="text-xs text-muted-foreground font-mono">{r.id}</code>
                        <a
                          href={r.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs text-blue-600 hover:underline inline-flex items-center gap-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          view <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      onClick={() => save.mutate(r.id)}
                      disabled={save.isPending || r.id === currentSalesforceId}
                      data-testid={`button-select-ks-chapter-${r.id}`}
                    >
                      {r.id === currentSalesforceId ? <Badge variant="secondary">Linked</Badge> : "Use this"}
                    </Button>
                  </div>
                ))
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
