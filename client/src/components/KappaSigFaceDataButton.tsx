import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useToast } from "@/hooks/use-toast";
import { Activity, AlertCircle, Loader2 } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { buildDashboardListUrl, isValidSalesforceId } from "@shared/kappaSigUrls";

interface Props {
  chapterId: number;
  label?: string;
}

interface ChapterInfo {
  id: number;
  name: string;
  salesforceId: string | null;
}

interface DashboardRow {
  name: string;
  cells: string[];
  url: string | null;
}

interface FaceFieldPair { label: string; value: string }
interface FaceTable { caption?: string; headers: string[]; rows: string[][] }
interface FaceDashboardDetail {
  url: string;
  rowName: string;
  pageTitle?: string;
  fields: FaceFieldPair[];
  tables: FaceTable[];
  highlights: FaceFieldPair[];
  error?: string;
}

interface FaceResult {
  dashboardUrl: string;
  pageTitle?: string;
  totalRows: number;
  faceCount: number;
  currentLabel: string;
  lastLabel: string;
  current: DashboardRow[];
  last: DashboardRow[];
  currentDetails: FaceDashboardDetail[];
  lastDetails: FaceDashboardDetail[];
  allFace: DashboardRow[];
  allRows: DashboardRow[];
}

type Step = "idle" | "creds" | "ready" | "scraping" | "results";

export function KappaSigFaceDataButton({ chapterId, label = "Pull FACE Data from KappaSig.net" }: Props) {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>("idle");
  const [sfUsername, setSfUsername] = useState("");
  const [sfPassword, setSfPassword] = useState("");
  const [overrideInput, setOverrideInput] = useState("");
  const [result, setResult] = useState<FaceResult | null>(null);

  const { data: credStatus, refetch: refetchCreds } = useQuery<{ hasSaved: boolean; username: string | null }>({
    queryKey: ["/api/salesforce/credentials/status"],
    enabled: open,
  });

  const { data: chapters } = useQuery<ChapterInfo[]>({
    queryKey: ["/api/chapters"],
    enabled: open,
  });
  const chapter = chapters?.find(c => c.id === chapterId);
  const salesforceId = chapter?.salesforceId || null;
  const hasSfId = isValidSalesforceId(salesforceId);
  const derivedDashboardUrl = hasSfId ? buildDashboardListUrl(salesforceId!) : null;

  useEffect(() => {
    if (open && step === "idle" && credStatus) {
      setStep(credStatus.hasSaved ? "ready" : "creds");
    }
  }, [open, step, credStatus]);

  const saveCreds = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/salesforce/credentials", { username: sfUsername, password: sfPassword }),
    onSuccess: () => {
      refetchCreds();
      toast({ title: "Login saved", description: "Your kappasig.net credentials are stored securely." });
      setSfPassword("");
      setStep("ready");
    },
    onError: (e: any) => toast({ title: "Error saving credentials", description: e.message, variant: "destructive" }),
  });

  const scrape = useMutation({
    mutationFn: async (body: { url?: string }) => {
      const res = await apiRequest("POST", `/api/kappasig/scrape-face/${chapterId}`, body);
      return res.json();
    },
    onSuccess: (data) => {
      setResult(data as FaceResult);
      setStep("results");
      queryClient.invalidateQueries({ queryKey: ["/api/chapters"] });
      // Keep the inline ChapterFaceData component on the Overview / FACE tab
      // in sync with the snapshot we just persisted server-side.
      queryClient.invalidateQueries({ queryKey: ["/api/chapters", chapterId, "face-data"] });
    },
    onError: (e: any) => {
      toast({ title: "Scrape failed", description: e.message, variant: "destructive" });
      setStep("ready");
    },
  });

  const handleOpen = () => {
    setOpen(true);
    setResult(null);
    setOverrideInput("");
    setStep("idle");
  };

  const handleClose = () => {
    if (scrape.isPending || saveCreds.isPending) return;
    setOpen(false);
    setStep("idle");
  };

  const renderDetail = (d: FaceDashboardDetail, idx: number, accent: "current" | "last") => {
    const tone = accent === "current"
      ? "border-emerald-200 dark:border-emerald-800"
      : "border-sky-200 dark:border-sky-800";
    return (
      <div key={`${d.url}-${idx}`} className={`border ${tone} rounded-md bg-white dark:bg-slate-950/40 overflow-hidden`} data-testid={`detail-face-${accent}-${idx}`}>
        <div className="flex items-start justify-between gap-3 px-3 py-2 border-b bg-slate-50 dark:bg-slate-900/40">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold truncate">{d.rowName}</p>
            {d.pageTitle && d.pageTitle !== d.rowName && (
              <p className="text-[11px] text-muted-foreground truncate">{d.pageTitle}</p>
            )}
          </div>
        </div>

        {d.error && (
          <div className="px-3 py-2 text-xs text-red-600">{d.error}</div>
        )}

        {d.highlights.length > 0 && (
          <div className="px-3 py-2 grid grid-cols-2 sm:grid-cols-3 gap-2 border-b">
            {d.highlights.map((h, i) => (
              <div key={i} className="p-2 rounded bg-slate-50 dark:bg-slate-900/40">
                <div className="text-[10px] uppercase tracking-wide text-muted-foreground truncate">{h.label}</div>
                <div className="text-sm font-semibold truncate" data-testid={`highlight-${accent}-${idx}-${i}`}>{h.value}</div>
              </div>
            ))}
          </div>
        )}

        {d.fields.length > 0 && (
          <div className="px-3 py-2 border-b">
            <div className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1">Fields</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1">
              {d.fields.slice(0, 30).map((f, i) => (
                <div key={i} className="flex justify-between gap-2 text-xs border-b border-dashed py-1">
                  <span className="text-muted-foreground truncate">{f.label}</span>
                  <span className="font-medium text-right truncate">{f.value}</span>
                </div>
              ))}
            </div>
            {d.fields.length > 30 && (
              <div className="text-[11px] text-muted-foreground mt-1">…and {d.fields.length - 30} more</div>
            )}
          </div>
        )}

        {d.tables.map((t, ti) => (
          <div key={ti} className="px-3 py-2 border-b last:border-b-0">
            {t.caption && <div className="text-xs font-medium mb-1">{t.caption}</div>}
            <div className="overflow-x-auto">
              <table className="w-full text-[11px]">
                {t.headers.length > 0 && (
                  <thead>
                    <tr className="text-left text-muted-foreground border-b">
                      {t.headers.map((h, i) => <th key={i} className="py-1 pr-2 font-medium">{h}</th>)}
                    </tr>
                  </thead>
                )}
                <tbody>
                  {t.rows.slice(0, 20).map((r, ri) => (
                    <tr key={ri} className="border-b last:border-b-0">
                      {r.map((c, ci) => <td key={ci} className="py-1 pr-2">{c}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
              {t.rows.length > 20 && (
                <div className="text-[11px] text-muted-foreground mt-1">…and {t.rows.length - 20} more rows</div>
              )}
            </div>
          </div>
        ))}

        {d.fields.length === 0 && d.tables.length === 0 && !d.error && (
          <div className="px-3 py-3 text-xs text-muted-foreground">No structured FACE data detected on this page.</div>
        )}
      </div>
    );
  };

  const renderListRow = (row: DashboardRow, idx: number) => (
    <div
      key={`${row.name}-${idx}`}
      className="flex items-start justify-between gap-3 p-2 border rounded bg-slate-50 dark:bg-slate-900/40"
    >
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium truncate">{row.name}</p>
      </div>
    </div>
  );

  return (
    <>
      <Button variant="outline" size="sm" onClick={handleOpen} data-testid="button-kfd-open">
        <Activity className="w-4 h-4 mr-2" />
        {label}
      </Button>

      <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : handleClose())}>
        <DialogContent className="max-w-6xl max-h-[90vh] overflow-y-auto" data-testid="dialog-kfd">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Activity className="w-5 h-5 text-[#1a5632]" />
              FACE Data — {chapter?.name || "Chapter"}
            </DialogTitle>
            <DialogDescription>
              {step === "creds"
                ? "Sign in to kappasig.net to pull FACE data. Your credentials are encrypted and reused for future imports."
                : step === "ready"
                ? "Pull FACE data for the current and last academic year. The dashboard URL is derived from this chapter's Salesforce ID."
                : step === "results"
                ? `Showing FACE dashboards for ${result?.currentLabel} (current) and ${result?.lastLabel} (last year).`
                : "Pulling dashboards from kappasig.net…"}
            </DialogDescription>
          </DialogHeader>

          {step === "creds" && (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="kfd-user">kappasig.net username</Label>
                <Input id="kfd-user" value={sfUsername} onChange={e => setSfUsername(e.target.value)} data-testid="input-kfd-user" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="kfd-pass">Password</Label>
                <Input id="kfd-pass" type="password" value={sfPassword} onChange={e => setSfPassword(e.target.value)} data-testid="input-kfd-pass" />
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={handleClose}>Cancel</Button>
                <Button
                  onClick={() => saveCreds.mutate()}
                  disabled={!sfUsername || !sfPassword || saveCreds.isPending}
                  data-testid="button-kfd-save-creds"
                >
                  {saveCreds.isPending ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
                  Save & Continue
                </Button>
              </DialogFooter>
            </div>
          )}

          {step === "ready" && (
            <div className="space-y-4">
              {hasSfId ? (
                <div className="space-y-1.5">
                  <Label className="text-xs uppercase tracking-wide text-muted-foreground">Chapter Salesforce ID</Label>
                  <div className="p-2 border rounded-md bg-slate-50 dark:bg-slate-900/40">
                    <p className="font-mono text-xs" data-testid="text-kfd-sfid">{salesforceId}</p>
                    <p className="font-mono text-[11px] text-muted-foreground break-all leading-relaxed mt-1">{derivedDashboardUrl}</p>
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-2 p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-md text-xs text-amber-800 dark:text-amber-200">
                  <AlertCircle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                  <span>This chapter has no Salesforce ID. Set it from <strong>Manage Chapters</strong>, or paste one or more dashboard URLs below as a one-off.</span>
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="kfd-override">{hasSfId ? "Override with detail URLs (optional)" : "Dashboard URL(s)"}</Label>
                <p className="text-[11px] text-muted-foreground">
                  Paste the related-list URL (<code>/s/account/related/&lt;id&gt;/Chapter_Dashboards__r</code>) <em>or</em> one or more dashboard detail URLs (<code>/s/detail/&lt;id&gt;</code>), one per line. Detail URLs are most reliable.
                </p>
                <Textarea
                  id="kfd-override"
                  value={overrideInput}
                  onChange={e => setOverrideInput(e.target.value)}
                  placeholder={"https://www.kappasig.net/s/detail/a1tPj00000HUDuPIAX\nhttps://www.kappasig.net/s/detail/a1tPj00000AqyipIAB"}
                  className="font-mono text-xs min-h-[88px]"
                  data-testid="input-kfd-url"
                />
              </div>

              <DialogFooter>
                <Button variant="outline" onClick={handleClose}>Cancel</Button>
                <Button
                  onClick={() => { setStep("scraping"); scrape.mutate({ url: overrideInput.trim() || undefined }); }}
                  disabled={!hasSfId && !overrideInput.trim()}
                  data-testid="button-kfd-scrape"
                >
                  Pull FACE Data
                </Button>
              </DialogFooter>
            </div>
          )}

          {step === "scraping" && (
            <div className="flex flex-col items-center gap-3 py-10">
              <Loader2 className="w-8 h-8 animate-spin text-[#1a5632]" />
              <p className="text-sm">Signing in and pulling dashboards…</p>
              <p className="text-xs text-muted-foreground">This can take 15–45 seconds.</p>
            </div>
          )}

          {step === "results" && result && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3 text-center text-sm">
                <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/30 rounded-md border border-emerald-200 dark:border-emerald-800">
                  <div className="text-xl font-bold text-emerald-700 dark:text-emerald-300" data-testid="text-kfd-current-count">{result.current.length}</div>
                  <div className="text-xs text-muted-foreground">Current ({result.currentLabel})</div>
                </div>
                <div className="p-2.5 bg-sky-50 dark:bg-sky-950/30 rounded-md border border-sky-200 dark:border-sky-800">
                  <div className="text-xl font-bold text-sky-700 dark:text-sky-300" data-testid="text-kfd-last-count">{result.last.length}</div>
                  <div className="text-xs text-muted-foreground">Last year ({result.lastLabel})</div>
                </div>
                <div className="p-2.5 bg-muted rounded-md border">
                  <div className="text-xl font-bold" data-testid="text-kfd-total-count">{result.faceCount}</div>
                  <div className="text-xs text-muted-foreground">All FACE rows ({result.totalRows} total)</div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="border rounded-md overflow-hidden flex flex-col">
                  <div className="px-3 py-2 bg-emerald-50 dark:bg-emerald-950/30 border-b text-sm font-medium text-emerald-800 dark:text-emerald-200">
                    Current Year — {result.currentLabel}
                  </div>
                  <ScrollArea className="h-[28rem]">
                    {result.currentDetails.length === 0 && result.current.length === 0 ? (
                      <div className="p-6 text-center text-xs text-muted-foreground">No FACE dashboards for {result.currentLabel}.</div>
                    ) : (
                      <div className="p-2 space-y-2">
                        {result.currentDetails.length > 0
                          ? result.currentDetails.map((d, i) => renderDetail(d, i, "current"))
                          : result.current.map((r, i) => renderListRow(r, i))}
                      </div>
                    )}
                  </ScrollArea>
                </div>
                <div className="border rounded-md overflow-hidden flex flex-col">
                  <div className="px-3 py-2 bg-sky-50 dark:bg-sky-950/30 border-b text-sm font-medium text-sky-800 dark:text-sky-200">
                    Last Year — {result.lastLabel}
                  </div>
                  <ScrollArea className="h-[28rem]">
                    {result.lastDetails.length === 0 && result.last.length === 0 ? (
                      <div className="p-6 text-center text-xs text-muted-foreground">No FACE dashboards for {result.lastLabel}.</div>
                    ) : (
                      <div className="p-2 space-y-2">
                        {result.lastDetails.length > 0
                          ? result.lastDetails.map((d, i) => renderDetail(d, i, "last"))
                          : result.last.map((r, i) => renderListRow(r, i))}
                      </div>
                    )}
                  </ScrollArea>
                </div>
              </div>

              {result.faceCount === 0 && result.totalRows > 0 && (
                <details className="text-xs">
                  <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
                    No FACE rows matched — show all {result.totalRows} dashboard rows
                  </summary>
                  <div className="mt-2 max-h-60 overflow-auto border rounded-md p-2 space-y-1">
                    {result.allRows.map((r, i) => (
                      <div key={i} className="text-xs">{r.name} <span className="text-muted-foreground">{r.cells.slice(1).filter(Boolean).join(" • ")}</span></div>
                    ))}
                  </div>
                </details>
              )}

              <DialogFooter>
                <Button variant="outline" onClick={() => setStep("ready")} data-testid="button-kfd-back">Back</Button>
                <Button onClick={handleClose} data-testid="button-kfd-done">Done</Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
