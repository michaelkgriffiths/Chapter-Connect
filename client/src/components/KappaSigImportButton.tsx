import { useState, useEffect, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useToast } from "@/hooks/use-toast";
import { Globe, Trash2, AlertCircle, CheckCircle2, Loader2, Link as LinkIcon, UserPlus, UserMinus } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { buildRosterUrl, isValidSalesforceId } from "@shared/kappaSigUrls";

interface KappaSigImportButtonProps {
  chapterId: number;
  label?: string;
}

type Step = "idle" | "creds" | "ready" | "scraping" | "preview" | "applying" | "done";

interface ChapterInfo {
  id: number;
  name: string;
  salesforceId: string | null;
}

interface AddItem {
  name: string;
  email: string | null;
  phone: string | null;
  role: string | null;
  memberType: "active" | "pledge";
  codeOfConductComplete?: boolean | null;
  ritualCertificates?: number | null;
}
interface UpdateItem {
  id: number;
  codeOfConductComplete?: boolean | null;
  ritualCertificates?: number | null;
}
interface DeleteItem {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  memberType: string;
}
interface UnchangedItem {
  id: number;
  name: string;
  email: string | null;
  memberType: string;
}
interface PreviewData {
  toAdd: AddItem[];
  toUpdate?: UpdateItem[];
  toDelete: DeleteItem[];
  unchanged: UnchangedItem[];
  totalScraped: number;
}

export function KappaSigImportButton({ chapterId, label = "Import from KappaSig.net" }: KappaSigImportButtonProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>("idle");
  const [sfUsername, setSfUsername] = useState("");
  const [sfPassword, setSfPassword] = useState("");
  const [overrideInput, setOverrideInput] = useState("");
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [selectedAdd, setSelectedAdd] = useState<Set<number>>(new Set());
  const [selectedDelete, setSelectedDelete] = useState<Set<number>>(new Set());
  const [applyResult, setApplyResult] = useState<{ added: number; addedActive: number; addedPledge: number; deleted: number } | null>(null);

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
  const derivedRosterUrl = hasSfId ? buildRosterUrl(salesforceId!) : null;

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

  const removeCreds = useMutation({
    mutationFn: async () => apiRequest("DELETE", "/api/salesforce/credentials"),
    onSuccess: () => { refetchCreds(); setStep("creds"); },
  });

  const scrapeRoster = useMutation({
    mutationFn: async (body: { url?: string }) => {
      const res = await apiRequest("POST", `/api/kappasig/scrape-roster/${chapterId}`, body);
      return res.json();
    },
    onSuccess: (data) => {
      if (data.message && !Array.isArray(data.toAdd)) {
        toast({ title: "Import failed", description: data.message, variant: "destructive" });
        setStep("ready");
        return;
      }
      const p = data as PreviewData;
      setPreview(p);
      setSelectedAdd(new Set(p.toAdd.map((_, i) => i)));
      setSelectedDelete(new Set(p.toDelete.map(d => d.id)));
      setStep("preview");
      queryClient.invalidateQueries({ queryKey: ["/api/chapters"] });
    },
    onError: (e: any) => {
      toast({ title: "Scrape failed", description: e.message, variant: "destructive" });
      setStep("ready");
    },
  });

  const applyChanges = useMutation({
    mutationFn: async () => {
      if (!preview) throw new Error("No preview");
      const toAdd = Array.from(selectedAdd).map(i => preview.toAdd[i]);
      const toDelete = Array.from(selectedDelete).map(id => ({ id }));
      const toUpdate = preview.toUpdate ?? [];
      const res = await apiRequest("POST", `/api/kappasig/apply-roster/${chapterId}`, { toAdd, toUpdate, toDelete });
      return res.json();
    },
    onSuccess: (data) => {
      setApplyResult(data);
      setStep("done");
      queryClient.invalidateQueries({ queryKey: ["/api/chapters/:chapterId/members", chapterId] });
    },
    onError: (e: any) => {
      toast({ title: "Apply failed", description: e.message, variant: "destructive" });
      setStep("preview");
    },
  });

  const handleOpen = () => {
    setOpen(true);
    setPreview(null);
    setApplyResult(null);
    setOverrideInput("");
    setSelectedAdd(new Set());
    setSelectedDelete(new Set());
    setStep("idle");
  };

  const handleClose = () => {
    if (scrapeRoster.isPending || saveCreds.isPending || applyChanges.isPending) return;
    setOpen(false);
    setStep("idle");
  };

  const handleCredsSubmit = () => {
    if (!sfUsername.trim() || !sfPassword.trim()) return;
    saveCreds.mutate();
  };

  const handleStartScrape = () => {
    const input = overrideInput.trim();
    if (!hasSfId && !input) {
      toast({ title: "Chapter ID needed", description: "Set this chapter's Salesforce ID in Manage Chapters, or paste the roster URL/ID below.", variant: "destructive" });
      return;
    }
    setStep("scraping");
    scrapeRoster.mutate(input ? { url: input } : {});
  };

  const toggleAddItem = (i: number) => {
    setSelectedAdd(s => { const n = new Set(s); n.has(i) ? n.delete(i) : n.add(i); return n; });
  };
  const toggleDeleteItem = (id: number) => {
    setSelectedDelete(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  };

  const addSummary = useMemo(() => {
    if (!preview) return { active: 0, pledge: 0 };
    let a = 0, p = 0;
    selectedAdd.forEach(i => { if (preview.toAdd[i]?.memberType === "pledge") p++; else a++; });
    return { active: a, pledge: p };
  }, [preview, selectedAdd]);

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={handleOpen}
        data-testid="button-kappasig-import"
        className="gap-1.5"
      >
        <Globe className="w-4 h-4" />
        {label}
      </Button>

      <Dialog open={open} onOpenChange={v => v ? handleOpen() : handleClose()}>
        <DialogContent className={step === "preview" ? "max-w-3xl max-h-[90vh] flex flex-col" : "max-w-md max-h-[90vh] overflow-y-auto"}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Globe className="w-5 h-5 text-[#aa182c]" />
              Import from KappaSig.net
            </DialogTitle>
            <DialogDescription>
              {step === "preview"
                ? "Review the proposed changes. Uncheck anything you don't want to apply."
                : "Pulls all members from your chapter's roster page on kappasig.net."}
            </DialogDescription>
          </DialogHeader>

          {/* Step: Credentials */}
          {step === "creds" && (
            <div className="space-y-4">
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="ks-username">KappaSig.net username (email)</Label>
                  <Input id="ks-username" placeholder="your@email.com" value={sfUsername} onChange={e => setSfUsername(e.target.value)} data-testid="input-ks-username" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ks-password">Password</Label>
                  <Input id="ks-password" type="password" placeholder="••••••••" value={sfPassword} onChange={e => setSfPassword(e.target.value)} onKeyDown={e => e.key === "Enter" && handleCredsSubmit()} data-testid="input-ks-password" />
                </div>
              </div>
              <div className="flex items-start gap-2 p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-md text-xs text-amber-700 dark:text-amber-300">
                <AlertCircle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                <span>Your credentials are encrypted (AES-256) and used only to access kappasig.net on your behalf.</span>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={handleClose}>Cancel</Button>
                <Button onClick={handleCredsSubmit} disabled={!sfUsername.trim() || !sfPassword.trim() || saveCreds.isPending} data-testid="button-save-ks-creds">
                  {saveCreds.isPending ? <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" />Saving…</> : "Save & Continue"}
                </Button>
              </DialogFooter>
            </div>
          )}

          {/* Step: Ready */}
          {step === "ready" && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 p-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-md text-sm">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                <span className="text-emerald-700 dark:text-emerald-300 flex-1 truncate">
                  Logged in as <strong>{credStatus?.username}</strong>
                </span>
                <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive flex-shrink-0" onClick={() => removeCreds.mutate()} title="Remove saved credentials" data-testid="button-remove-ks-creds">
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>

              <div className="flex items-start gap-2 p-3 bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-md text-xs text-blue-800 dark:text-blue-200">
                <AlertCircle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                <span>We'll scrape the roster and show you a preview of who to <strong>add</strong> and who to <strong>remove</strong>. You'll choose what to apply.</span>
              </div>

              {hasSfId ? (
                <div className="space-y-2">
                  <Label className="text-xs uppercase tracking-wide text-muted-foreground">Chapter Salesforce ID</Label>
                  <div className="p-2.5 bg-muted/40 border rounded-md flex items-start gap-2">
                    <LinkIcon className="w-3.5 h-3.5 mt-0.5 text-muted-foreground flex-shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="font-mono text-xs text-foreground" data-testid="text-ks-sfid">{salesforceId}</p>
                      <p className="font-mono text-[11px] text-muted-foreground break-all leading-relaxed mt-1">{derivedRosterUrl}</p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-2 p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-md text-xs text-amber-800 dark:text-amber-200">
                  <AlertCircle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                  <span>This chapter has no Salesforce ID. Set it from <strong>Manage Chapters</strong> (use the search button), or paste the roster URL/ID below as a one-off.</span>
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="ks-override">{hasSfId ? "Override URL or Salesforce ID (optional)" : "Roster URL or Salesforce ID"}</Label>
                <Input id="ks-override" placeholder="https://www.kappasig.net/s/sfdcpage/... or 001Pj00000XxxxxIAA" value={overrideInput} onChange={e => setOverrideInput(e.target.value)} data-testid="input-ks-chapter-url" />
              </div>

              <DialogFooter>
                <Button variant="outline" onClick={handleClose}>Cancel</Button>
                <Button onClick={handleStartScrape} disabled={!hasSfId && !overrideInput.trim()} data-testid="button-ks-import">
                  <Globe className="w-4 h-4 mr-1.5" />
                  Scrape & Preview
                </Button>
              </DialogFooter>
            </div>
          )}

          {/* Step: Scraping */}
          {step === "scraping" && (
            <div className="flex flex-col items-center gap-4 py-8">
              <Loader2 className="w-10 h-10 animate-spin text-[#1a5632]" />
              <div className="text-center">
                <p className="font-medium">Scraping roster from kappasig.net…</p>
                <p className="text-sm text-muted-foreground mt-1">Logging in, opening your chapter page, and walking through every page of members. This may take 30–60 seconds.</p>
              </div>
            </div>
          )}

          {/* Step: Preview / Diff */}
          {step === "preview" && preview && (
            <div className="flex flex-col min-h-0 flex-1 gap-4">
              <div className="flex flex-col min-h-0 flex-1 overflow-y-auto gap-4 pr-1 -mr-1">
              <div className="grid grid-cols-3 gap-3 text-center text-sm">
                <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/30 rounded-md border border-emerald-200 dark:border-emerald-800">
                  <div className="text-xl font-bold text-emerald-700 dark:text-emerald-300">{preview.toAdd.length}</div>
                  <div className="text-xs text-muted-foreground">To add</div>
                </div>
                <div className="p-2.5 bg-rose-50 dark:bg-rose-950/30 rounded-md border border-rose-200 dark:border-rose-800">
                  <div className="text-xl font-bold text-rose-700 dark:text-rose-300">{preview.toDelete.length}</div>
                  <div className="text-xs text-muted-foreground">To remove</div>
                </div>
                <div className="p-2.5 bg-muted rounded-md border">
                  <div className="text-xl font-bold">{preview.unchanged.length}</div>
                  <div className="text-xs text-muted-foreground">Already matching</div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="border rounded-md overflow-hidden flex flex-col">
                  <div className="flex items-center justify-between px-3 py-2 bg-emerald-50 dark:bg-emerald-950/30 border-b">
                    <div className="flex items-center gap-2 text-sm font-medium text-emerald-800 dark:text-emerald-200">
                      <UserPlus className="w-4 h-4" />
                      Add ({selectedAdd.size}/{preview.toAdd.length})
                    </div>
                    {preview.toAdd.length > 0 && (
                      <Button variant="ghost" size="sm" className="h-6 text-xs px-1.5"
                        onClick={() => setSelectedAdd(s => s.size === preview.toAdd.length ? new Set() : new Set(preview.toAdd.map((_, i) => i)))}
                      >
                        {selectedAdd.size === preview.toAdd.length ? "None" : "All"}
                      </Button>
                    )}
                  </div>
                  <ScrollArea className="h-64">
                    {preview.toAdd.length === 0 ? (
                      <div className="p-6 text-center text-xs text-muted-foreground">No new members to add.</div>
                    ) : (
                      <div className="divide-y">
                        {preview.toAdd.map((m, i) => (
                          <label key={i} className="flex items-start gap-2 p-2 hover-elevate cursor-pointer" data-testid={`row-add-${i}`}>
                            <Checkbox checked={selectedAdd.has(i)} onCheckedChange={() => toggleAddItem(i)} className="mt-0.5" />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1.5">
                                <p className="text-sm font-medium truncate">{m.name}</p>
                                <Badge variant={m.memberType === "pledge" ? "secondary" : "default"} className="text-[10px] h-4 px-1.5">
                                  {m.memberType === "pledge" ? "Pledge" : "Initiate"}
                                </Badge>
                              </div>
                              {m.email && <p className="text-xs text-muted-foreground truncate">{m.email}</p>}
                              {m.role && <p className="text-[10px] text-muted-foreground truncate italic">{m.role}</p>}
                              {(m.codeOfConductComplete != null || m.ritualCertificates != null) && (
                                <p className="text-[10px] text-muted-foreground truncate">
                                  {m.codeOfConductComplete != null && <>CoC: <strong>{m.codeOfConductComplete ? "✓" : "✗"}</strong></>}
                                  {m.codeOfConductComplete != null && m.ritualCertificates != null && " · "}
                                  {m.ritualCertificates != null && <>Ritual Certs: <strong>{m.ritualCertificates}</strong></>}
                                </p>
                              )}
                            </div>
                          </label>
                        ))}
                      </div>
                    )}
                  </ScrollArea>
                </div>

                <div className="border rounded-md overflow-hidden flex flex-col">
                  <div className="flex items-center justify-between px-3 py-2 bg-rose-50 dark:bg-rose-950/30 border-b">
                    <div className="flex items-center gap-2 text-sm font-medium text-rose-800 dark:text-rose-200">
                      <UserMinus className="w-4 h-4" />
                      Remove ({selectedDelete.size}/{preview.toDelete.length})
                    </div>
                    {preview.toDelete.length > 0 && (
                      <Button variant="ghost" size="sm" className="h-6 text-xs px-1.5"
                        onClick={() => setSelectedDelete(s => s.size === preview.toDelete.length ? new Set() : new Set(preview.toDelete.map(d => d.id)))}
                      >
                        {selectedDelete.size === preview.toDelete.length ? "None" : "All"}
                      </Button>
                    )}
                  </div>
                  <ScrollArea className="h-64">
                    {preview.toDelete.length === 0 ? (
                      <div className="p-6 text-center text-xs text-muted-foreground">No members to remove.</div>
                    ) : (
                      <div className="divide-y">
                        {preview.toDelete.map(m => (
                          <label key={m.id} className="flex items-start gap-2 p-2 hover-elevate cursor-pointer" data-testid={`row-delete-${m.id}`}>
                            <Checkbox checked={selectedDelete.has(m.id)} onCheckedChange={() => toggleDeleteItem(m.id)} className="mt-0.5" />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1.5">
                                <p className="text-sm font-medium truncate">{m.name}</p>
                                <Badge variant="outline" className="text-[10px] h-4 px-1.5">
                                  {m.memberType === "pledge" ? "Pledge" : "Active"}
                                </Badge>
                              </div>
                              {m.email && <p className="text-xs text-muted-foreground truncate">{m.email}</p>}
                            </div>
                          </label>
                        ))}
                      </div>
                    )}
                  </ScrollArea>
                </div>
              </div>

              <div className="text-xs text-muted-foreground text-center">
                Applying: <strong>+{addSummary.active}</strong> initiates, <strong>+{addSummary.pledge}</strong> pledges, <strong>−{selectedDelete.size}</strong> removed.
              </div>
              </div>

              <DialogFooter className="flex-shrink-0">
                <Button variant="outline" onClick={() => setStep("ready")}>Back</Button>
                <Button
                  onClick={() => { setStep("applying"); applyChanges.mutate(); }}
                  disabled={selectedAdd.size === 0 && selectedDelete.size === 0 && (preview.toUpdate?.length ?? 0) === 0}
                  data-testid="button-ks-apply"
                >
                  Apply Changes
                </Button>
              </DialogFooter>
            </div>
          )}

          {step === "applying" && (
            <div className="flex flex-col items-center gap-3 py-6">
              <Loader2 className="w-8 h-8 animate-spin text-[#1a5632]" />
              <p className="text-sm">Applying changes…</p>
            </div>
          )}

          {step === "done" && applyResult && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="p-3 bg-emerald-50 dark:bg-emerald-950/30 rounded-md border border-emerald-200 dark:border-emerald-800">
                  <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-300" data-testid="text-ks-active">{applyResult.addedActive}</div>
                  <div className="text-xs text-muted-foreground mt-1">Initiates added</div>
                </div>
                <div className="p-3 bg-blue-50 dark:bg-blue-950/30 rounded-md border border-blue-200 dark:border-blue-800">
                  <div className="text-2xl font-bold text-blue-700 dark:text-blue-300" data-testid="text-ks-pledge">{applyResult.addedPledge}</div>
                  <div className="text-xs text-muted-foreground mt-1">Pledges added</div>
                </div>
                <div className="p-3 bg-rose-50 dark:bg-rose-950/30 rounded-md border border-rose-200 dark:border-rose-800">
                  <div className="text-2xl font-bold text-rose-700 dark:text-rose-300" data-testid="text-ks-deleted">{applyResult.deleted}</div>
                  <div className="text-xs text-muted-foreground mt-1">Removed</div>
                </div>
              </div>
              <p className="text-sm text-center text-muted-foreground">Roster updated successfully.</p>
              <DialogFooter>
                <Button onClick={handleClose} data-testid="button-ks-done">Done</Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
