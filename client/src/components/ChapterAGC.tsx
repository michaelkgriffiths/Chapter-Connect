import { useMemo, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useToast } from "@/hooks/use-toast";
import { HeartHandshake, Plus, Trash2, Users, Clock, DollarSign, Shield, Lock, ListChecks, Download, RefreshCw, ChevronDown } from "lucide-react";
import { downloadFromUrl } from "@/lib/utils";
import type { AgcFundraiser, ChapterMember, AgcScrapedEntry } from "@shared/schema";

interface ChapterAGCProps {
  chapterId: number;
  canManage: boolean;
  currentUserEmail: string | null;
}

type FundraiserWithTotals = AgcFundraiser & {
  totalHours: number;
  totalAmount: number;
  contributorCount: number;
  contributionCount: number;
};

type EnrichedContribution = {
  id: number;
  fundraiserId: number;
  chapterMemberId: number;
  hours: number;
  amountRaised: number;
  note: string | null;
  recordedBy: string | null;
  createdAt: string;
  memberName: string;
  memberType: string | null;
};

// Minimal shape of the cached FACE snapshot we read for the AGC scoreboard.
type FaceFieldPair = { label: string; value: string };
type FaceSnapshot = { currentDetails?: { fields?: FaceFieldPair[] }[] } | null;

function formatMoney(n: number) {
  return `$${n.toLocaleString()}`;
}

function CreateFundraiserDialog({ chapterId }: { chapterId: number }) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    name: "",
    description: "",
    isMilitaryHeroes: false,
    goalHours: "",
    goalAmount: "",
  });

  const mutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/chapters/${chapterId}/agc/fundraisers`, {
        name: form.name.trim(),
        description: form.description.trim() || null,
        isMilitaryHeroes: form.isMilitaryHeroes,
        goalHours: form.goalHours ? parseInt(form.goalHours) : null,
        goalAmount: form.goalAmount ? parseInt(form.goalAmount) : null,
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/chapters", chapterId, "agc", "fundraisers"] });
      toast({ title: "Fundraiser created" });
      setOpen(false);
      setForm({ name: "", description: "", isMilitaryHeroes: false, goalHours: "", goalAmount: "" });
    },
    onError: (e: any) => toast({ title: "Could not create fundraiser", description: e?.message, variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" data-testid="button-create-fundraiser">
          <Plus className="w-4 h-4 mr-1" />
          New Fundraiser
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New AGC Fundraiser</DialogTitle>
          <DialogDescription>Create a fundraiser or service project for the chapter.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="agc-name">Name</Label>
            <Input
              id="agc-name"
              value={form.name}
              onChange={(e) => setForm(f => ({ ...f, name: e.target.value }))}
              placeholder="e.g. Salute to the Seals"
              data-testid="input-fundraiser-name"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="agc-desc">Description</Label>
            <Textarea
              id="agc-desc"
              value={form.description}
              onChange={(e) => setForm(f => ({ ...f, description: e.target.value }))}
              placeholder="What's this fundraiser for?"
              rows={3}
              data-testid="input-fundraiser-description"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="agc-goal-hours">Hours goal (optional)</Label>
              <Input
                id="agc-goal-hours"
                type="number"
                min={0}
                value={form.goalHours}
                onChange={(e) => setForm(f => ({ ...f, goalHours: e.target.value }))}
                placeholder="e.g. 200"
                data-testid="input-fundraiser-goal-hours"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="agc-goal-amount">$ goal (optional)</Label>
              <Input
                id="agc-goal-amount"
                type="number"
                min={0}
                value={form.goalAmount}
                onChange={(e) => setForm(f => ({ ...f, goalAmount: e.target.value }))}
                placeholder="e.g. 5000"
                data-testid="input-fundraiser-goal-amount"
              />
            </div>
          </div>
          <label className="flex items-start gap-2 cursor-pointer p-3 rounded-md border bg-muted/30" data-testid="checkbox-military-heroes-wrap">
            <Checkbox
              checked={form.isMilitaryHeroes}
              onCheckedChange={(v) => setForm(f => ({ ...f, isMilitaryHeroes: !!v }))}
              data-testid="checkbox-military-heroes"
            />
            <div>
              <div className="flex items-center gap-2 font-medium">
                <Shield className="w-4 h-4 text-blue-700" />
                Military Heroes
              </div>
              <p className="text-xs text-muted-foreground">Tag this fundraiser as benefiting Military Heroes.</p>
            </div>
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button
            disabled={!form.name.trim() || mutation.isPending}
            onClick={() => mutation.mutate()}
            data-testid="button-submit-fundraiser"
          >
            Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function LogContributionDialog({ chapterId, fundraiser, canLog }: { chapterId: number; fundraiser: AgcFundraiser; canLog: boolean }) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ hours: "", amountRaised: "", note: "" });

  const mutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/chapters/${chapterId}/agc/fundraisers/${fundraiser.id}/contributions`, {
        hours: form.hours ? parseInt(form.hours) : 0,
        amountRaised: form.amountRaised ? parseInt(form.amountRaised) : 0,
        note: form.note.trim() || null,
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/chapters", chapterId, "agc", "fundraisers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/chapters", chapterId, "agc", "fundraisers", fundraiser.id, "contributions"] });
      toast({ title: "Contribution logged" });
      setOpen(false);
      setForm({ hours: "", amountRaised: "", note: "" });
    },
    onError: (e: any) => toast({ title: "Could not log contribution", description: e?.message, variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" disabled={!canLog || !fundraiser.isActive} data-testid={`button-log-contribution-${fundraiser.id}`}>
          <Plus className="w-4 h-4 mr-1" />
          Log My Contribution
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Log Contribution · {fundraiser.name}</DialogTitle>
          <DialogDescription>Record the hours you served and/or the money you raised.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor={`log-hours-${fundraiser.id}`}>Hours</Label>
              <Input
                id={`log-hours-${fundraiser.id}`}
                type="number"
                min={0}
                value={form.hours}
                onChange={(e) => setForm(f => ({ ...f, hours: e.target.value }))}
                data-testid={`input-contribution-hours-${fundraiser.id}`}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`log-amount-${fundraiser.id}`}>$ raised</Label>
              <Input
                id={`log-amount-${fundraiser.id}`}
                type="number"
                min={0}
                value={form.amountRaised}
                onChange={(e) => setForm(f => ({ ...f, amountRaised: e.target.value }))}
                data-testid={`input-contribution-amount-${fundraiser.id}`}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`log-note-${fundraiser.id}`}>Note (optional)</Label>
            <Textarea
              id={`log-note-${fundraiser.id}`}
              value={form.note}
              onChange={(e) => setForm(f => ({ ...f, note: e.target.value }))}
              rows={2}
              placeholder="e.g. Volunteered at the food pantry"
              data-testid={`input-contribution-note-${fundraiser.id}`}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button
            disabled={mutation.isPending || (!form.hours && !form.amountRaised)}
            onClick={() => mutation.mutate()}
            data-testid={`button-submit-contribution-${fundraiser.id}`}
          >
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function BulkAddDialog({ chapterId, fundraiser, members }: { chapterId: number; fundraiser: AgcFundraiser; members: ChapterMember[] }) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<"all" | "active" | "pledge">("all");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [form, setForm] = useState({ hours: "", amountRaised: "", note: "" });

  const activesAndPledges = useMemo(
    () => members.filter(m => m.memberType === "active" || m.memberType === "pledge"),
    [members],
  );
  const filtered = useMemo(() => {
    if (filter === "all") return activesAndPledges;
    return activesAndPledges.filter(m => m.memberType === filter);
  }, [activesAndPledges, filter]);

  const mutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/chapters/${chapterId}/agc/fundraisers/${fundraiser.id}/bulk-contributions`, {
        chapterMemberIds: Array.from(selected),
        hours: form.hours ? parseInt(form.hours) : 0,
        amountRaised: form.amountRaised ? parseInt(form.amountRaised) : 0,
        note: form.note.trim() || null,
      });
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/chapters", chapterId, "agc", "fundraisers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/chapters", chapterId, "agc", "fundraisers", fundraiser.id, "contributions"] });
      toast({ title: "Logged for selected members", description: `${data.created} entries recorded.` });
      setOpen(false);
      setSelected(new Set());
      setForm({ hours: "", amountRaised: "", note: "" });
    },
    onError: (e: any) => toast({ title: "Bulk add failed", description: e?.message, variant: "destructive" }),
  });

  const toggleAll = (checked: boolean) => {
    setSelected(checked ? new Set(filtered.map(m => m.id)) : new Set());
  };
  const allSelected = filtered.length > 0 && filtered.every(m => selected.has(m.id));

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="secondary" disabled={!fundraiser.isActive} data-testid={`button-bulk-add-${fundraiser.id}`}>
          <Users className="w-4 h-4 mr-1" />
          Bulk Add (Officers)
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Bulk Record · {fundraiser.name}</DialogTitle>
          <DialogDescription>
            Add the same hours and/or amount to many members at once (e.g. "8 hours for all actives").
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor={`bulk-hours-${fundraiser.id}`}>Hours per member</Label>
              <Input
                id={`bulk-hours-${fundraiser.id}`}
                type="number"
                min={0}
                value={form.hours}
                onChange={(e) => setForm(f => ({ ...f, hours: e.target.value }))}
                data-testid={`input-bulk-hours-${fundraiser.id}`}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`bulk-amount-${fundraiser.id}`}>$ per member (optional)</Label>
              <Input
                id={`bulk-amount-${fundraiser.id}`}
                type="number"
                min={0}
                value={form.amountRaised}
                onChange={(e) => setForm(f => ({ ...f, amountRaised: e.target.value }))}
                data-testid={`input-bulk-amount-${fundraiser.id}`}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`bulk-note-${fundraiser.id}`}>Note (optional)</Label>
            <Input
              id={`bulk-note-${fundraiser.id}`}
              value={form.note}
              onChange={(e) => setForm(f => ({ ...f, note: e.target.value }))}
              placeholder="e.g. Saturday cleanup"
              data-testid={`input-bulk-note-${fundraiser.id}`}
            />
          </div>
          <div>
            <Tabs value={filter} onValueChange={(v) => { setFilter(v as any); setSelected(new Set()); }}>
              <TabsList className="grid grid-cols-3 w-full">
                <TabsTrigger value="all" data-testid="tab-bulk-all">All ({activesAndPledges.length})</TabsTrigger>
                <TabsTrigger value="active" data-testid="tab-bulk-actives">Actives ({activesAndPledges.filter(m => m.memberType === "active").length})</TabsTrigger>
                <TabsTrigger value="pledge" data-testid="tab-bulk-pledges">Pledges ({activesAndPledges.filter(m => m.memberType === "pledge").length})</TabsTrigger>
              </TabsList>
            </Tabs>
            <div className="mt-2 max-h-64 overflow-y-auto rounded-md border divide-y">
              <label className="flex items-center gap-2 p-2 bg-muted/40 cursor-pointer">
                <Checkbox checked={allSelected} onCheckedChange={(v) => toggleAll(!!v)} data-testid="checkbox-bulk-select-all" />
                <span className="text-sm font-medium">Select all visible</span>
                <span className="ml-auto text-xs text-muted-foreground">{selected.size} selected</span>
              </label>
              {filtered.map(m => (
                <label key={m.id} className="flex items-center gap-2 p-2 cursor-pointer hover:bg-muted/40">
                  <Checkbox
                    checked={selected.has(m.id)}
                    onCheckedChange={(v) => {
                      setSelected(prev => {
                        const next = new Set(prev);
                        if (v) next.add(m.id); else next.delete(m.id);
                        return next;
                      });
                    }}
                    data-testid={`checkbox-bulk-member-${m.id}`}
                  />
                  <span className="text-sm flex-1">{m.name}</span>
                  <Badge variant="outline" className="text-[10px]">{m.memberType}</Badge>
                </label>
              ))}
              {filtered.length === 0 && (
                <p className="p-3 text-sm text-muted-foreground text-center">No members in this group.</p>
              )}
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button
            disabled={mutation.isPending || selected.size === 0 || (!form.hours && !form.amountRaised)}
            onClick={() => mutation.mutate()}
            data-testid={`button-submit-bulk-${fundraiser.id}`}
          >
            Record for {selected.size} {selected.size === 1 ? "member" : "members"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function FundraiserCard({
  fundraiser,
  chapterId,
  members,
  canManage,
  isOnRoster,
  currentMemberId,
}: {
  fundraiser: FundraiserWithTotals;
  chapterId: number;
  members: ChapterMember[];
  canManage: boolean;
  isOnRoster: boolean;
  currentMemberId: number | null;
}) {
  const { toast } = useToast();
  const [showContribs, setShowContribs] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const { data: contributions = [] } = useQuery<EnrichedContribution[]>({
    queryKey: ["/api/chapters", chapterId, "agc", "fundraisers", fundraiser.id, "contributions"],
    queryFn: async () => {
      const res = await fetch(`/api/chapters/${chapterId}/agc/fundraisers/${fundraiser.id}/contributions`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load contributions");
      return res.json();
    },
    enabled: showContribs,
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("DELETE", `/api/chapters/${chapterId}/agc/fundraisers/${fundraiser.id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/chapters", chapterId, "agc", "fundraisers"] });
      toast({ title: "Fundraiser deleted" });
    },
  });

  const toggleActiveMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("PATCH", `/api/chapters/${chapterId}/agc/fundraisers/${fundraiser.id}`, {
        isActive: !fundraiser.isActive,
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/chapters", chapterId, "agc", "fundraisers"] });
    },
  });

  const deleteContribMutation = useMutation({
    mutationFn: async (id: number) => {
      await apiRequest("DELETE", `/api/chapters/${chapterId}/agc/contributions/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/chapters", chapterId, "agc", "fundraisers", fundraiser.id, "contributions"] });
      queryClient.invalidateQueries({ queryKey: ["/api/chapters", chapterId, "agc", "fundraisers"] });
    },
  });

  const hoursPct = fundraiser.goalHours && fundraiser.goalHours > 0
    ? Math.min(100, Math.round((fundraiser.totalHours / fundraiser.goalHours) * 100))
    : null;
  const amountPct = fundraiser.goalAmount && fundraiser.goalAmount > 0
    ? Math.min(100, Math.round((fundraiser.totalAmount / fundraiser.goalAmount) * 100))
    : null;

  return (
    <Card data-testid={`agc-card-${fundraiser.id}`}>
      <div className={`h-1.5 w-full ${fundraiser.isActive ? "bg-[#1a5632]" : "bg-muted"}`} />
      <CardContent className="p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h4 className="font-bold text-lg" data-testid={`text-fundraiser-name-${fundraiser.id}`}>{fundraiser.name}</h4>
              {fundraiser.isMilitaryHeroes && (
                <Badge className="bg-blue-700 hover:bg-blue-800 text-xs" data-testid={`badge-military-heroes-${fundraiser.id}`}>
                  <Shield className="w-3 h-3 mr-1" />
                  Military Heroes
                </Badge>
              )}
              {!fundraiser.isActive && <Badge variant="secondary" className="text-xs">Closed</Badge>}
            </div>
            {fundraiser.description && (
              <p className="text-sm text-muted-foreground mt-1">{fundraiser.description}</p>
            )}
          </div>
          {canManage && (
            <div className="flex gap-1 shrink-0">
              <Button
                size="icon"
                variant="ghost"
                onClick={() => toggleActiveMutation.mutate()}
                title={fundraiser.isActive ? "Close fundraiser" : "Reopen fundraiser"}
                data-testid={`button-toggle-fundraiser-${fundraiser.id}`}
              >
                <Lock className="w-4 h-4" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="text-red-500"
                onClick={() => setConfirmDelete(true)}
                data-testid={`button-delete-fundraiser-${fundraiser.id}`}
              >
                <Trash2 className="w-4 h-4" />
              </Button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-3 gap-3 text-sm">
          <div className="rounded-md border bg-muted/30 p-2">
            <div className="flex items-center gap-1 text-muted-foreground text-xs"><Clock className="w-3.5 h-3.5" /> Hours</div>
            <div className="font-bold text-lg" data-testid={`text-fundraiser-hours-${fundraiser.id}`}>{fundraiser.totalHours}</div>
            {fundraiser.goalHours && (
              <div className="text-[11px] text-muted-foreground">of {fundraiser.goalHours} ({hoursPct}%)</div>
            )}
          </div>
          <div className="rounded-md border bg-muted/30 p-2">
            <div className="flex items-center gap-1 text-muted-foreground text-xs"><DollarSign className="w-3.5 h-3.5" /> Raised</div>
            <div className="font-bold text-lg" data-testid={`text-fundraiser-amount-${fundraiser.id}`}>{formatMoney(fundraiser.totalAmount)}</div>
            {fundraiser.goalAmount && (
              <div className="text-[11px] text-muted-foreground">of {formatMoney(fundraiser.goalAmount)} ({amountPct}%)</div>
            )}
          </div>
          <div className="rounded-md border bg-muted/30 p-2">
            <div className="flex items-center gap-1 text-muted-foreground text-xs"><Users className="w-3.5 h-3.5" /> Contributors</div>
            <div className="font-bold text-lg">{fundraiser.contributorCount}</div>
            <div className="text-[11px] text-muted-foreground">{fundraiser.contributionCount} entries</div>
          </div>
        </div>

        {(hoursPct !== null || amountPct !== null) && (
          <div className="space-y-1.5">
            {hoursPct !== null && (
              <div>
                <div className="h-2 rounded-full bg-muted overflow-hidden">
                  <div className="h-full bg-[#1a5632]" style={{ width: `${hoursPct}%` }} />
                </div>
              </div>
            )}
            {amountPct !== null && (
              <div>
                <div className="h-2 rounded-full bg-muted overflow-hidden">
                  <div className="h-full bg-amber-500" style={{ width: `${amountPct}%` }} />
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap gap-2 pt-1">
          <LogContributionDialog chapterId={chapterId} fundraiser={fundraiser} canLog={isOnRoster} />
          {canManage && <BulkAddDialog chapterId={chapterId} fundraiser={fundraiser} members={members} />}
          <Button size="sm" variant="ghost" onClick={() => setShowContribs(v => !v)} data-testid={`button-toggle-contribs-${fundraiser.id}`}>
            <ListChecks className="w-4 h-4 mr-1" />
            {showContribs ? "Hide" : "View"} entries
          </Button>
        </div>

        {showContribs && (
          <div className="rounded-md border divide-y" data-testid={`list-contribs-${fundraiser.id}`}>
            {contributions.length === 0 ? (
              <p className="p-3 text-sm text-muted-foreground text-center">No contributions logged yet.</p>
            ) : contributions.map(c => {
              const canDelete = canManage || (currentMemberId !== null && c.chapterMemberId === currentMemberId);
              return (
                <div key={c.id} className="flex items-center gap-3 p-2 text-sm" data-testid={`contrib-row-${c.id}`}>
                  <div className="flex-1 min-w-0">
                    <div className="font-medium truncate">{c.memberName}</div>
                    {c.note && <div className="text-xs text-muted-foreground truncate">{c.note}</div>}
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    {c.hours > 0 && <Badge variant="outline"><Clock className="w-3 h-3 mr-1" />{c.hours}h</Badge>}
                    {c.amountRaised > 0 && <Badge variant="outline"><DollarSign className="w-3 h-3 mr-1" />{c.amountRaised}</Badge>}
                  </div>
                  {canDelete && (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 text-red-500"
                      onClick={() => deleteContribMutation.mutate(c.id)}
                      data-testid={`button-delete-contrib-${c.id}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </CardContent>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this fundraiser?</AlertDialogTitle>
            <AlertDialogDescription>
              All logged contributions for "{fundraiser.name}" will also be deleted. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteMutation.mutate()}
              className="bg-red-600 hover:bg-red-700"
              data-testid={`button-confirm-delete-fundraiser-${fundraiser.id}`}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

// Collapsible card listing the INDIVIDUAL AGC entries pulled from KappaSig.net,
// so officers can reconcile each line against hours from the chapter's events.
function AgcEntriesCard({ chapterId }: { chapterId: number }) {
  const [open, setOpen] = useState(false);
  const { data, isLoading } = useQuery<{ entries: AgcScrapedEntry[]; fetchedAt: string | null }>({
    queryKey: ["/api/chapters", chapterId, "agc", "entries"],
    queryFn: async () => {
      const res = await fetch(`/api/chapters/${chapterId}/agc/entries`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load AGC entries");
      return res.json();
    },
  });

  const entries = data?.entries ?? [];
  const totals = useMemo(() => entries.reduce(
    (acc, e) => ({ hours: acc.hours + (e.hours || 0), dollars: acc.dollars + (e.dollars || 0), mhc: acc.mhc + (e.mhcDollars || 0) }),
    { hours: 0, dollars: 0, mhc: 0 },
  ), [entries]);

  const fetchedLabel = data?.fetchedAt ? new Date(data.fetchedAt).toLocaleString() : null;

  return (
    <Card data-testid="card-agc-entries">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="w-full flex items-center justify-between gap-3 p-4 text-left hover-elevate active-elevate-2 rounded-md"
            data-testid="button-toggle-agc-entries"
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-[#1a5632]/10 flex items-center justify-center shrink-0">
                <ListChecks className="w-5 h-5 text-[#1a5632]" />
              </div>
              <div>
                <h3 className="font-bold text-base">KappaSig.net AGC Entries</h3>
                <p className="text-sm text-muted-foreground">
                  {entries.length} entr{entries.length === 1 ? "y" : "ies"} since May 1 · reconcile against your chapter's events
                </p>
              </div>
            </div>
            <ChevronDown className={`w-5 h-5 text-muted-foreground transition-transform shrink-0 ${open ? "rotate-180" : ""}`} />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <CardContent className="p-4 pt-0 space-y-3">
            {isLoading ? (
              <p className="text-sm text-muted-foreground py-4 text-center">Loading entries…</p>
            ) : entries.length === 0 ? (
              <p className="text-sm text-muted-foreground bg-muted/40 border rounded-md p-3" data-testid="text-no-agc-entries">
                No AGC entries loaded yet. Use the <span className="font-medium">Refresh AGC</span> button above to pull them from KappaSig.net.
              </p>
            ) : (
              <>
                <div className="overflow-x-auto rounded-md border">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                        <th className="p-2 font-medium">Date</th>
                        <th className="p-2 font-medium">Member</th>
                        <th className="p-2 font-medium">Activity</th>
                        <th className="p-2 font-medium text-right">Hours</th>
                        <th className="p-2 font-medium text-right">$ Raised</th>
                        <th className="p-2 font-medium text-right">MHC $</th>
                      </tr>
                    </thead>
                    <tbody>
                      {entries.map((e) => (
                        <tr key={e.id} className="border-b last:border-0" data-testid={`row-agc-entry-${e.id}`}>
                          <td className="p-2 whitespace-nowrap text-muted-foreground" data-testid={`text-entry-date-${e.id}`}>{e.entryDate || "—"}</td>
                          <td className="p-2" data-testid={`text-entry-member-${e.id}`}>
                            {e.memberName}
                            {!e.chapterMemberId && (
                              <span className="ml-1 text-xs text-amber-600" title="This entry's member isn't matched to your roster">(unmatched)</span>
                            )}
                          </td>
                          <td className="p-2 text-muted-foreground">{e.description || "—"}</td>
                          <td className="p-2 text-right tabular-nums">{e.hours || 0}</td>
                          <td className="p-2 text-right tabular-nums">{e.dollars ? `$${e.dollars.toLocaleString()}` : "—"}</td>
                          <td className="p-2 text-right tabular-nums">{e.mhcDollars ? `$${e.mhcDollars.toLocaleString()}` : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t bg-muted/40 font-semibold">
                        <td className="p-2" colSpan={3}>Total</td>
                        <td className="p-2 text-right tabular-nums" data-testid="text-entries-total-hours">{totals.hours}</td>
                        <td className="p-2 text-right tabular-nums" data-testid="text-entries-total-dollars">${totals.dollars.toLocaleString()}</td>
                        <td className="p-2 text-right tabular-nums" data-testid="text-entries-total-mhc">${totals.mhc.toLocaleString()}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
                {fetchedLabel && (
                  <p className="text-xs text-muted-foreground" data-testid="text-entries-fetched-at">Last pulled from KappaSig.net: {fetchedLabel}</p>
                )}
              </>
            )}
          </CardContent>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}

export function ChapterAGC({ chapterId, canManage, currentUserEmail }: ChapterAGCProps) {
  const { data: fundraisers = [], isLoading } = useQuery<FundraiserWithTotals[]>({
    queryKey: ["/api/chapters", chapterId, "agc", "fundraisers"],
    queryFn: async () => {
      const res = await fetch(`/api/chapters/${chapterId}/agc/fundraisers`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load fundraisers");
      return res.json();
    },
  });

  const { data: members = [] } = useQuery<ChapterMember[]>({
    queryKey: ["/api/chapters", chapterId, "members"],
    queryFn: async () => {
      const res = await fetch(`/api/chapters/${chapterId}/members`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load members");
      return res.json();
    },
  });

  const currentMember = useMemo(() => {
    if (!currentUserEmail) return null;
    return members.find(m => (m.email || "").toLowerCase() === currentUserEmail.toLowerCase()) || null;
  }, [members, currentUserEmail]);

  const isOnRoster = !!currentMember;
  const { toast } = useToast();

  // Officer one-click pull of each member's AGC hours/dollars from KappaSig.net.
  const refreshAgc = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/chapters/${chapterId}/agc/refresh-members`);
      return res.json() as Promise<{ matched: number; unmatched: string[]; total: number }>;
    },
    onSuccess: (r) => {
      queryClient.invalidateQueries({ queryKey: ["/api/chapters", chapterId, "members"] });
      queryClient.invalidateQueries({ queryKey: ["/api/chapters", chapterId, "agc", "entries"] });
      const unmatchedNote = r.unmatched.length ? ` ${r.unmatched.length} entry name(s) didn't match the roster.` : "";
      toast({ title: "AGC data refreshed", description: `Updated ${r.matched} member(s) from ${r.total} entries.${unmatchedNote}` });
    },
    onError: (err: any) => {
      toast({ title: "Refresh failed", description: err?.message || "Could not refresh AGC data", variant: "destructive" });
    },
  });

  // The AGC scoreboard pulls its headline totals straight from the chapter's
  // CURRENT FACE data (the same cached snapshot the FACE Data tab shows), so the
  // numbers match kappasig.net exactly rather than being recomputed locally.
  const { data: faceCache } = useQuery<{ data: FaceSnapshot; fetchedAt: string | null }>({
    queryKey: ["/api/chapters", chapterId, "face-data"],
  });

  const faceStats = useMemo(() => {
    const all: { label: string; value: string }[] = [];
    for (const d of faceCache?.data?.currentDetails ?? []) {
      for (const f of d.fields ?? []) all.push(f);
    }
    const find = (re: RegExp): string | null => {
      const match = all.find(f => re.test((f.label || "").replace(/\s+/g, " ").trim()));
      const v = (match?.value ?? "").replace(/\s+/g, " ").trim();
      return v || null;
    };
    return {
      hasData: all.length > 0,
      agcDollarsActual: find(/agc\s*dollars\s*actual/i),
      agcHoursActual: find(/agc\s*hours\s*actual/i),
      agcDollarsPoints: find(/^agc\s*dollars\s*points$/i),
      mhcDollarsPerMan: find(/mhc\s*dollars\s*per\s*man/i),
      mhcDonations: find(/^mhc\s*donations$/i),
    };
  }, [faceCache]);

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="p-4">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-[#1a5632]/10 flex items-center justify-center">
                <HeartHandshake className="w-5 h-5 text-[#1a5632]" />
              </div>
              <div>
                <h3 className="font-bold text-lg">A Greater Cause</h3>
                <p className="text-sm text-muted-foreground">Chapter philanthropy & service tracking</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {canManage && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={refreshAgc.isPending}
                  onClick={() => refreshAgc.mutate()}
                  data-testid="button-refresh-agc-members"
                  title="Pull each member's AGC hours & dollars from KappaSig.net"
                >
                  <RefreshCw className={`w-4 h-4 mr-2 ${refreshAgc.isPending ? "animate-spin" : ""}`} />
                  {refreshAgc.isPending ? "Refreshing…" : "Refresh AGC"}
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  try {
                    await downloadFromUrl(`/api/chapters/${chapterId}/export/agc.xlsx`, "agc.xlsx");
                  } catch (err: any) {
                    toast({ title: "Export failed", description: err?.message || "Could not export AGC data", variant: "destructive" });
                  }
                }}
                data-testid="button-export-agc"
              >
                <Download className="w-4 h-4 mr-2" />
                Export Excel
              </Button>
              {(canManage || isOnRoster) && <CreateFundraiserDialog chapterId={chapterId} />}
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 mt-4">
            <div className="rounded-md bg-muted/40 p-3">
              <div className="text-xs text-muted-foreground">AGC $ Actual</div>
              <div className="font-bold text-xl tabular-nums" data-testid="text-agc-dollars-actual">{faceStats.agcDollarsActual ?? "—"}</div>
            </div>
            <div className="rounded-md bg-muted/40 p-3">
              <div className="text-xs text-muted-foreground">AGC Hours Actual</div>
              <div className="font-bold text-xl tabular-nums" data-testid="text-agc-hours-actual">{faceStats.agcHoursActual ?? "—"}</div>
            </div>
            <div className="rounded-md bg-muted/40 p-3">
              <div className="text-xs text-muted-foreground">AGC Dollars Points</div>
              <div className="font-bold text-xl tabular-nums" data-testid="text-agc-dollars-points">{faceStats.agcDollarsPoints ?? "—"}</div>
            </div>
            <div className="rounded-md bg-muted/40 p-3">
              <div className="text-xs text-muted-foreground">MHC $ / Man</div>
              <div className="font-bold text-xl tabular-nums" data-testid="text-mhc-dollars-per-man">{faceStats.mhcDollarsPerMan ?? "—"}</div>
            </div>
            <div className="rounded-md bg-muted/40 p-3">
              <div className="text-xs text-muted-foreground">MHC Donations</div>
              <div className="font-bold text-xl tabular-nums" data-testid="text-mhc-donations">{faceStats.mhcDonations ?? "—"}</div>
            </div>
          </div>
          {!faceStats.hasData && (
            <p className="mt-3 text-xs text-muted-foreground bg-muted/40 border rounded-md p-2" data-testid="text-face-missing-hint">
              These totals come from the chapter's current FACE data. Open the <span className="font-medium">FACE Data</span> tab and load/refresh it to populate these numbers.
            </p>
          )}
          {!isOnRoster && !canManage && (
            <p className="mt-3 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-md p-2">
              You're not on this chapter's roster, so you can't log contributions yet.
            </p>
          )}
        </CardContent>
      </Card>

      <AgcEntriesCard chapterId={chapterId} />

      {isLoading ? (
        <Card><CardContent className="p-6 text-center text-muted-foreground">Loading…</CardContent></Card>
      ) : fundraisers.length === 0 ? (
        <Card><CardContent className="p-8 text-center text-muted-foreground">
          No fundraisers yet. {canManage || isOnRoster ? "Create the first one above." : ""}
        </CardContent></Card>
      ) : (
        <div className="space-y-3">
          {fundraisers.map(f => (
            <FundraiserCard
              key={f.id}
              fundraiser={f}
              chapterId={chapterId}
              members={members}
              canManage={canManage}
              isOnRoster={isOnRoster}
              currentMemberId={currentMember?.id ?? null}
            />
          ))}
        </div>
      )}
    </div>
  );
}
