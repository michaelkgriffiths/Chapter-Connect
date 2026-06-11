import { useState, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { useChapterMembers, useDeleteMember, useUpdateMember } from "@/hooks/use-members";
import { AddMemberDialog } from "@/components/AddMemberDialog";
import { ContactImportButton } from "@/components/ContactImportButton";
import { KappaSigImportButton } from "@/components/KappaSigImportButton";
import { PnmExchangeDialog } from "@/components/PnmExchangeDialog";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { Users, UserCheck, UserPlus, Star, Trash2, Mail, Phone, ArrowUpRight, ShieldCheck, ShieldOff, ScrollText, Download, Search, X } from "lucide-react";
import { downloadFromUrl } from "@/lib/utils";
import type { ChapterMember } from "@shared/schema";
import { MEMBER_STATUS_OPTIONS, getStatusValue, getStatusLabel } from "@/lib/member-status";
import { formatPhoneNumber } from "@/lib/formatters";

interface MemberRosterProps {
  chapterId: number;
  canManage: boolean;
  salesforceId?: string | null;
}

function EditableStatus({ member, canManage }: { member: ChapterMember; canManage: boolean }) {
  const { mutateAsync: updateMember, isPending } = useUpdateMember();

  const handleStatusChange = async (newStatus: string) => {
    const status = getStatusLabel(newStatus);
    await updateMember({ id: member.id, updates: { status } });
  };

  const currentValue = getStatusValue(member.status);

  if (!canManage) {
    return member.status ? (
      <Badge variant="outline" className="text-xs">{member.status}</Badge>
    ) : (
      <span className="text-muted-foreground">-</span>
    );
  }

  return (
    <Select
      value={currentValue}
      onValueChange={handleStatusChange}
      disabled={isPending}
    >
      <SelectTrigger 
        className="w-[160px] h-8"
        data-testid={`select-status-${member.id}`}
      >
        <SelectValue placeholder="Set status" />
      </SelectTrigger>
      <SelectContent>
        {MEMBER_STATUS_OPTIONS.map((option) => (
          <SelectItem 
            key={option.value} 
            value={option.value}
            data-testid={`option-status-${option.value}-${member.id}`}
          >
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * EditableProbability — PNM-only 1-5 likelihood selector (5 = most likely to
 * pledge). Replaces the generic Status column on the PNM tab so officers can
 * triage their recruiting pipeline at a glance.
 */
function EditableProbability({ member, canManage }: { member: ChapterMember; canManage: boolean }) {
  const { mutateAsync: updateMember, isPending } = useUpdateMember();
  const value = (member as any).pnmProbability as number | null | undefined;

  const handleChange = async (next: string) => {
    const n = parseInt(next, 10);
    await updateMember({ id: member.id, updates: { pnmProbability: Number.isFinite(n) ? n : null } as any });
  };

  const renderBadge = (n: number | null | undefined) => {
    if (n == null) return <span className="text-muted-foreground text-xs">—</span>;
    const tone =
      n >= 4 ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
      : n === 3 ? "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300"
      : "bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300";
    return (
      <span
        className={`inline-flex items-center justify-center min-w-[2rem] px-2 py-0.5 rounded-md text-xs font-semibold tabular-nums ${tone}`}
        data-testid={`text-probability-${member.id}`}
        title="Probability to pledge (1 = least, 5 = most)"
      >
        {n}/5
      </span>
    );
  };

  if (!canManage) return renderBadge(value);

  return (
    <Select
      value={value != null ? String(value) : ""}
      onValueChange={handleChange}
      disabled={isPending}
    >
      <SelectTrigger
        className="w-[110px] h-8"
        data-testid={`select-probability-${member.id}`}
      >
        <SelectValue placeholder="—" />
      </SelectTrigger>
      <SelectContent>
        {[1, 2, 3, 4, 5].map(n => (
          <SelectItem
            key={n}
            value={String(n)}
            data-testid={`option-probability-${n}-${member.id}`}
          >
            {n} — {n === 5 ? "Most likely" : n === 1 ? "Least likely" : `Level ${n}`}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function MemberRoster({ chapterId, canManage, salesforceId }: MemberRosterProps) {
  const [activeTab, setActiveTab] = useState("active");
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [isConverting, setIsConverting] = useState(false);
  const [search, setSearch] = useState("");
  // Compliance filter for the Actives/Pledges tabs: show everyone, only those
  // missing Code of Conduct, or only those with no Ritual Certificates. Lets
  // officers zero in on members who still owe a required task.
  const [complianceFilter, setComplianceFilter] = useState<"all" | "no-coc" | "no-ritual">("all");
  // Sort order for the Actives/Pledges tables. "default" keeps the server order;
  // the ritual options sort by # of Ritual Certificates (descending by default).
  const [sortMode, setSortMode] = useState<"default" | "ritual-desc" | "ritual-asc">("default");
  const { toast } = useToast();
  
  const { data: actives, isLoading: loadingActives } = useChapterMembers(chapterId, "active");
  const { data: pledges, isLoading: loadingPledges } = useChapterMembers(chapterId, "pledge");
  const { data: pnms, isLoading: loadingPnms } = useChapterMembers(chapterId, "pnm");
  const { mutateAsync: deleteMember } = useDeleteMember();
  const { mutateAsync: updateMember } = useUpdateMember();

  const toggleSelected = (id: number) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllInList = (members: ChapterMember[]) => {
    const allSelected = members.every(m => selectedIds.has(m.id));
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (allSelected) {
        members.forEach(m => next.delete(m.id));
      } else {
        members.forEach(m => next.add(m.id));
      }
      return next;
    });
  };

  const handleBulkConvert = async (targetType: "active" | "pledge") => {
    if (selectedIds.size === 0) return;
    setIsConverting(true);
    try {
      const promises = Array.from(selectedIds).map(id =>
        updateMember({ id, updates: { memberType: targetType } })
      );
      await Promise.all(promises);
      const label = targetType === "active" ? "Active Members" : "Pledges";
      toast({ title: `Converted ${selectedIds.size} member(s) to ${label}` });
      setSelectedIds(new Set());
    } catch {
      toast({ title: "Failed to convert some members", variant: "destructive" });
    } finally {
      setIsConverting(false);
    }
  };

  const handleSingleConvert = async (member: ChapterMember, targetType: "active" | "pledge") => {
    try {
      await updateMember({ id: member.id, updates: { memberType: targetType } });
      const label = targetType === "active" ? "Active Member" : "Pledge";
      toast({ title: `${member.name} converted to ${label}` });
    } catch {
      toast({ title: "Failed to convert member", variant: "destructive" });
    }
  };

  // Download a single member's contact as a vCard. Navigating directly to the
  // server URL (which responds with text/x-vcard + attachment) lets iOS open it
  // straight in Contacts. A single card has none of the multi-contact iOS quirks,
  // so no extra instructions are needed.
  const handleDownloadMember = (member: ChapterMember) => {
    window.location.href = `/api/chapters/${chapterId}/members/${member.id}/contact.vcf`;
  };

  // Quick search: filter members by name, email, or phone (case-insensitive).
  const filterMembers = (members?: ChapterMember[]) => {
    const q = search.trim().toLowerCase();
    if (!q || !members) return members;
    return members.filter(m =>
      [m.name, m.email, m.phone].some(v => (v || "").toLowerCase().includes(q))
    );
  };
  const filteredActives = useMemo(() => filterMembers(actives), [actives, search]);
  const filteredPledges = useMemo(() => filterMembers(pledges), [pledges, search]);
  const filteredPnms = useMemo(() => filterMembers(pnms), [pnms, search]);

  // Map of memberId → name for resolving "Referred by" on the PNM tab. Active
  // and pledge members are the only ones allowed to refer.
  const referrerLookup = useMemo(() => {
    const map = new Map<number, string>();
    (actives || []).forEach(m => map.set(m.id, m.name));
    (pledges || []).forEach(m => map.set(m.id, m.name));
    return map;
  }, [actives, pledges]);

  const MemberTable = ({ members, isLoading, type }: { members?: ChapterMember[]; isLoading: boolean; type: string }) => {
    if (isLoading) {
      return (
        <div className="space-y-2">
          {[1, 2, 3].map(i => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      );
    }

    if (!members || members.length === 0) {
      return (
        <div className="text-center py-8 text-muted-foreground">
          <Users className="w-12 h-12 mx-auto mb-3 opacity-50" />
          <p>No {type} found</p>
          {canManage && (
            <p className="text-sm mt-2">Use the Import button to add members</p>
          )}
        </div>
      );
    }

    const canConvert = canManage && (type === "pledges" || type === "PNMs");
    const targetType = type === "pledges" ? "active" : "pledge";
    const targetLabel = type === "pledges" ? "Active" : "Pledge";

    const showCompliance = type !== "PNMs";
    const isNoCoc = (m: ChapterMember) => m.codeOfConductComplete !== true;
    const isNoRitual = (m: ChapterMember) => !m.ritualCertificates || m.ritualCertificates <= 0;
    const cocIncomplete = members.filter(isNoCoc).length;
    const noRitualCerts = members.filter(isNoRitual).length;
    // Roster-wide ritual certificate totals (Actives/Pledges only).
    const totalRitualCerts = members.reduce((sum, m) => sum + (m.ritualCertificates ?? 0), 0);
    const avgCertsPerInitiate = members.length > 0 ? totalRitualCerts / members.length : 0;

    // Apply the compliance filter (Actives/Pledges only) on top of the search.
    const baseMembers = !showCompliance || complianceFilter === "all"
      ? members
      : members.filter(complianceFilter === "no-coc" ? isNoCoc : isNoRitual);

    // Optional sort by # of Ritual Certificates (Actives/Pledges only).
    const displayMembers = !showCompliance || sortMode === "default"
      ? baseMembers
      : [...baseMembers].sort((a, b) => {
          const av = a.ritualCertificates ?? 0;
          const bv = b.ritualCertificates ?? 0;
          return sortMode === "ritual-desc" ? bv - av : av - bv;
        });

    const allSelected = displayMembers.length > 0 && displayMembers.every(m => selectedIds.has(m.id));

    return (
      <>
        {showCompliance && (
          <div className="flex flex-wrap items-center gap-2 mb-3" data-testid={`compliance-summary-${type}`}>
            <button
              type="button"
              onClick={() => { setComplianceFilter(complianceFilter === "no-coc" ? "all" : "no-coc"); setSelectedIds(new Set()); }}
              aria-pressed={complianceFilter === "no-coc"}
              title="Show only members not Code of Conduct verified"
              data-testid={`filter-coc-incomplete-${type}`}
              className={`flex items-center gap-2 rounded-md border px-3 py-1.5 transition-colors hover-elevate active-elevate-2 border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 ${complianceFilter === "no-coc" ? "ring-2 ring-amber-500 ring-offset-1 ring-offset-background" : ""}`}
            >
              <ShieldOff className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="text-sm text-amber-800 dark:text-amber-200">
                <span className="font-semibold tabular-nums" data-testid={`count-coc-incomplete-${type}`}>{cocIncomplete}</span> not Code of Conduct verified
              </span>
            </button>
            <button
              type="button"
              onClick={() => { setComplianceFilter(complianceFilter === "no-ritual" ? "all" : "no-ritual"); setSelectedIds(new Set()); }}
              aria-pressed={complianceFilter === "no-ritual"}
              title="Show only members with no Ritual Certificates"
              data-testid={`filter-no-ritual-certs-${type}`}
              className={`flex items-center gap-2 rounded-md border px-3 py-1.5 transition-colors hover-elevate active-elevate-2 border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 ${complianceFilter === "no-ritual" ? "ring-2 ring-rose-500 ring-offset-1 ring-offset-background" : ""}`}
            >
              <ScrollText className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
              <span className="text-sm text-rose-800 dark:text-rose-200">
                <span className="font-semibold tabular-nums" data-testid={`count-no-ritual-certs-${type}`}>{noRitualCerts}</span> with no Ritual Certificates
              </span>
            </button>
            {complianceFilter !== "all" && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => { setComplianceFilter("all"); setSelectedIds(new Set()); }}
                data-testid={`button-clear-compliance-filter-${type}`}
              >
                <X className="w-4 h-4 mr-1" />
                Show all
              </Button>
            )}
            <div className="flex flex-wrap items-center gap-2 ml-auto">
              <div className="flex items-center gap-2 rounded-md border px-3 py-1.5 bg-muted/40" data-testid={`stat-ug-ritual-certs-${type}`}>
                <ScrollText className="w-4 h-4 text-muted-foreground shrink-0" />
                <span className="text-sm text-muted-foreground">
                  <span className="font-semibold text-foreground tabular-nums" data-testid={`count-ug-ritual-certs-${type}`}>{totalRitualCerts}</span> UG Ritual Certs
                </span>
              </div>
              <div className="flex items-center gap-2 rounded-md border px-3 py-1.5 bg-muted/40" data-testid={`stat-avg-certs-initiate-${type}`}>
                <span className="text-sm text-muted-foreground">
                  <span className="font-semibold text-foreground tabular-nums" data-testid={`text-avg-certs-initiate-${type}`}>{avgCertsPerInitiate.toFixed(2)}</span> Avg Certs / Initiate
                </span>
              </div>
              <ScrollText className="w-4 h-4 text-muted-foreground shrink-0" />
              <Select value={sortMode} onValueChange={(v) => setSortMode(v as typeof sortMode)}>
                <SelectTrigger className="w-[200px] h-9" data-testid={`select-sort-${type}`}>
                  <SelectValue placeholder="Sort" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="default" data-testid={`sort-default-${type}`}>Default order</SelectItem>
                  <SelectItem value="ritual-desc" data-testid={`sort-ritual-desc-${type}`}>Ritual Certs (high → low)</SelectItem>
                  <SelectItem value="ritual-asc" data-testid={`sort-ritual-asc-${type}`}>Ritual Certs (low → high)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        )}
        {showCompliance && complianceFilter !== "all" && displayMembers.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground" data-testid={`compliance-empty-${type}`}>
            <ShieldCheck className="w-12 h-12 mx-auto mb-3 opacity-50" />
            <p>No {type} match this filter — everyone's covered here.</p>
          </div>
        ) : (
        <Table>
        <TableHeader>
          <TableRow>
            {canConvert && (
              <TableHead className="w-10">
                <Checkbox
                  checked={allSelected}
                  onCheckedChange={() => toggleAllInList(displayMembers)}
                  data-testid={`checkbox-select-all-${type}`}
                />
              </TableHead>
            )}
            <TableHead>
              Name
              <span className="block text-[10px] font-normal normal-case text-muted-foreground">Click name to download contact</span>
            </TableHead>
            <TableHead className="hidden md:table-cell">Email</TableHead>
            <TableHead className="hidden md:table-cell">Phone</TableHead>
            <TableHead className="md:hidden">Contact</TableHead>
            <TableHead className="hidden lg:table-cell whitespace-nowrap">Code of Conduct</TableHead>
            <TableHead className="hidden lg:table-cell whitespace-nowrap">Ritual Certs</TableHead>
            {type !== "PNMs" && (
              <TableHead className="hidden sm:table-cell whitespace-nowrap">AGC Hrs / $</TableHead>
            )}
            {type === "PNMs" && (
              <TableHead className="hidden md:table-cell whitespace-nowrap">Referred By</TableHead>
            )}
            <TableHead>{type === "PNMs" ? "Probability" : "Status"}</TableHead>
            <TableHead className="w-28 text-right"><span className="sr-only">Actions</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {displayMembers.map((member) => (
            <TableRow key={member.id} data-testid={`row-member-${member.id}`}>
              {canConvert && (
                <TableCell>
                  <Checkbox
                    checked={selectedIds.has(member.id)}
                    onCheckedChange={() => toggleSelected(member.id)}
                    data-testid={`checkbox-select-member-${member.id}`}
                  />
                </TableCell>
              )}
              <TableCell className="font-medium">
                <button
                  type="button"
                  onClick={() => handleDownloadMember(member)}
                  title={`Download ${member.name}'s contact`}
                  className="text-left text-primary hover:underline focus:underline focus:outline-none"
                  data-testid={`button-download-member-${member.id}`}
                >
                  {member.name}
                </button>
              </TableCell>
              <TableCell className="hidden md:table-cell">
                {member.email ? (
                  <a href={`mailto:${member.email}`} className="flex items-center gap-1 text-muted-foreground hover:text-foreground">
                    <Mail className="w-3 h-3" />
                    <span className="text-sm">{member.email}</span>
                  </a>
                ) : (
                  <span className="text-muted-foreground">-</span>
                )}
              </TableCell>
              <TableCell className="hidden md:table-cell">
                {member.phone ? (
                  <a href={`tel:${member.phone.replace(/\D/g, '')}`} className="flex items-center gap-1 text-muted-foreground hover:text-foreground">
                    <Phone className="w-3 h-3" />
                    <span className="text-sm whitespace-nowrap">{formatPhoneNumber(member.phone)}</span>
                  </a>
                ) : (
                  <span className="text-muted-foreground">-</span>
                )}
              </TableCell>
              <TableCell className="md:hidden">
                <div className="flex flex-col gap-1">
                  {member.email && (
                    <a href={`mailto:${member.email}`} className="flex items-center gap-1 text-muted-foreground hover:text-foreground">
                      <Mail className="w-3 h-3 flex-shrink-0" />
                      <span className="text-xs truncate max-w-[120px]">{member.email}</span>
                    </a>
                  )}
                  {member.phone && (
                    <a href={`tel:${member.phone.replace(/\D/g, '')}`} className="flex items-center gap-1 text-muted-foreground hover:text-foreground whitespace-nowrap">
                      <Phone className="w-3 h-3 flex-shrink-0" />
                      <span className="text-xs">{formatPhoneNumber(member.phone)}</span>
                    </a>
                  )}
                  {!member.email && !member.phone && (
                    <span className="text-muted-foreground text-xs">-</span>
                  )}
                </div>
              </TableCell>
              <TableCell className="hidden lg:table-cell">
                {member.codeOfConductComplete === true ? (
                  <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-300" data-testid={`text-coc-${member.id}`} title="Code of Conduct Verification Completed">
                    <ShieldCheck className="w-4 h-4" />
                    Complete
                  </span>
                ) : member.codeOfConductComplete === false ? (
                  <span className="inline-flex items-center gap-1 text-xs text-rose-600 dark:text-rose-300" data-testid={`text-coc-${member.id}`} title="Code of Conduct Verification not completed">
                    <ShieldOff className="w-4 h-4" />
                    Not yet
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground" data-testid={`text-coc-empty-${member.id}`}>—</span>
                )}
              </TableCell>
              <TableCell className="hidden lg:table-cell">
                {member.ritualCertificates != null ? (
                  <span className="inline-flex items-center gap-1 text-xs" data-testid={`text-ritual-${member.id}`} title="# of Ritual Certificates">
                    <ScrollText className="w-3.5 h-3.5 text-amber-600" />
                    <Badge variant={member.ritualCertificates > 0 ? "default" : "outline"} className="text-[10px] h-5 px-1.5 tabular-nums">{member.ritualCertificates}</Badge>
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground" data-testid={`text-ritual-empty-${member.id}`}>—</span>
                )}
              </TableCell>
              {type !== "PNMs" && (
                <TableCell className="hidden sm:table-cell">
                  {(member.agcHours != null || member.agcDollars != null) ? (
                    <span className="text-xs tabular-nums whitespace-nowrap" data-testid={`text-agc-${member.id}`} title="A Greater Cause hours / dollars since May 1">
                      {member.agcHours ?? 0} hrs / ${(member.agcDollars ?? 0).toLocaleString()}
                    </span>
                  ) : (
                    <span className="text-xs text-muted-foreground" data-testid={`text-agc-empty-${member.id}`}>—</span>
                  )}
                </TableCell>
              )}
              {type === "PNMs" && (
                <TableCell className="hidden md:table-cell">
                  {member.referredByMemberId && referrerLookup.get(member.referredByMemberId) ? (
                    <span className="text-xs text-muted-foreground" data-testid={`text-referred-by-${member.id}`}>
                      {referrerLookup.get(member.referredByMemberId)}
                    </span>
                  ) : (
                    <span className="text-xs text-muted-foreground">—</span>
                  )}
                </TableCell>
              )}
              <TableCell>
                {type === "PNMs" ? (
                  <EditableProbability member={member} canManage={canManage} />
                ) : (
                  <EditableStatus member={member} canManage={canManage} />
                )}
              </TableCell>
              <TableCell>
                <div className="flex items-center justify-end gap-1">
                  {canManage && (
                    <>
                    {canConvert && (
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            title={`Convert to ${targetLabel}`}
                            data-testid={`button-convert-member-${member.id}`}
                          >
                            <ArrowUpRight className="w-4 h-4 text-emerald-600" />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Convert to {targetLabel}</AlertDialogTitle>
                            <AlertDialogDescription>
                              Move {member.name} from {type === "pledges" ? "Pledges" : "PNMs"} to {targetLabel === "Active" ? "Active Members" : "Pledges"}?
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction
                              onClick={() => handleSingleConvert(member, targetType as "active" | "pledge")}
                              data-testid={`button-confirm-convert-${member.id}`}
                            >
                              Convert
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    )}
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          data-testid={`button-delete-member-${member.id}`}
                        >
                          <Trash2 className="w-4 h-4 text-muted-foreground hover:text-destructive" />
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Remove Member</AlertDialogTitle>
                          <AlertDialogDescription>
                            Are you sure you want to remove {member.name} from the roster?
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel data-testid={`button-cancel-delete-${member.id}`}>Cancel</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={() => deleteMember(member.id)}
                            data-testid={`button-confirm-delete-${member.id}`}
                          >
                            Remove
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                    </>
                  )}
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
        </Table>
        )}
      </>
    );
  };

  const totalMembers = (actives?.length || 0) + (pledges?.length || 0) + (pnms?.length || 0);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-4 flex-wrap space-y-0 pb-4">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Users className="w-5 h-5" />
            Chapter Roster
          </CardTitle>
          <p className="text-sm text-muted-foreground mt-1">
            {totalMembers} total members
          </p>
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <AddMemberDialog chapterId={chapterId} />
            <ContactImportButton chapterId={chapterId} />
            <KappaSigImportButton chapterId={chapterId} />
          </div>
        )}
      </CardHeader>
      <CardContent>
        <div className="relative mb-4">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          <Input
            value={search}
            onChange={(e) => { setSearch(e.target.value); setSelectedIds(new Set()); }}
            placeholder="Search members by name, email, or phone..."
            className="pl-9 pr-9"
            data-testid="input-search-members"
          />
          {search && (
            <button
              type="button"
              onClick={() => { setSearch(""); setSelectedIds(new Set()); }}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              data-testid="button-clear-search"
              aria-label="Clear search"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        <Tabs value={activeTab} onValueChange={(v) => { setActiveTab(v); setSelectedIds(new Set()); }}>
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="active" className="flex items-center gap-2" data-testid="tab-actives">
              <UserCheck className="w-4 h-4" />
              Actives ({actives?.length || 0})
            </TabsTrigger>
            <TabsTrigger value="pledge" className="flex items-center gap-2" data-testid="tab-pledges">
              <Star className="w-4 h-4" />
              Pledges ({pledges?.length || 0})
            </TabsTrigger>
            <TabsTrigger value="pnm" className="flex items-center gap-2" data-testid="tab-pnms">
              <UserPlus className="w-4 h-4" />
              PNMs ({pnms?.length || 0})
            </TabsTrigger>
          </TabsList>

          <TabsContent value="active" className="mt-4">
            <MemberTable members={filteredActives} isLoading={loadingActives} type="actives" />
          </TabsContent>

          <TabsContent value="pledge" className="mt-4">
            {canManage && pledges && pledges.length > 0 && (
              <div className="flex items-center justify-between gap-4 flex-wrap mb-3 p-3 bg-muted/50 rounded-md">
                <p className="text-sm text-muted-foreground">
                  {selectedIds.size > 0
                    ? `${Array.from(selectedIds).filter(id => pledges.some(p => p.id === id)).length} pledge(s) selected`
                    : "Select pledges to convert to Active Members"}
                </p>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      size="sm"
                      disabled={isConverting || !pledges.some(p => selectedIds.has(p.id))}
                      data-testid="button-bulk-convert-pledges"
                    >
                      <ArrowUpRight className="w-4 h-4 mr-1" />
                      Convert to Active
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Convert Pledges to Active Members</AlertDialogTitle>
                      <AlertDialogDescription>
                        Move {Array.from(selectedIds).filter(id => pledges.some(p => p.id === id)).length} selected pledge(s) to Active Members? This action cannot be undone.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={() => handleBulkConvert("active")}
                        data-testid="button-confirm-bulk-convert-pledges"
                      >
                        Convert All Selected
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            )}
            <MemberTable members={filteredPledges} isLoading={loadingPledges} type="pledges" />
          </TabsContent>

          <TabsContent value="pnm" className="mt-4">
            <div className="mb-3 flex items-center justify-between gap-3 flex-wrap">
              <p className="text-sm text-muted-foreground">
                Add a PNM in seconds: tap below and have them scan the QR.
              </p>
              <div className="flex items-center gap-2">
                {canManage && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={async () => {
                      try {
                        await downloadFromUrl(`/api/chapters/${chapterId}/export/pnms.xlsx`, "pnms.xlsx");
                      } catch (err: any) {
                        toast({ title: "Export failed", description: err?.message || "Could not export PNMs", variant: "destructive" });
                      }
                    }}
                    data-testid="button-export-pnms"
                  >
                    <Download className="w-4 h-4 mr-2" />
                    Export Excel
                  </Button>
                )}
                <PnmExchangeDialog chapterId={chapterId} />
              </div>
            </div>
            {canManage && pnms && pnms.length > 0 && (
              <div className="flex items-center justify-between gap-4 flex-wrap mb-3 p-3 bg-muted/50 rounded-md">
                <p className="text-sm text-muted-foreground">
                  {selectedIds.size > 0
                    ? `${Array.from(selectedIds).filter(id => pnms.some(p => p.id === id)).length} PNM(s) selected`
                    : "Select PNMs to convert to Pledges"}
                </p>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      size="sm"
                      disabled={isConverting || !pnms.some(p => selectedIds.has(p.id))}
                      data-testid="button-bulk-convert-pnms"
                    >
                      <ArrowUpRight className="w-4 h-4 mr-1" />
                      Convert to Pledge
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Convert PNMs to Pledges</AlertDialogTitle>
                      <AlertDialogDescription>
                        Move {Array.from(selectedIds).filter(id => pnms.some(p => p.id === id)).length} selected PNM(s) to Pledges? This action cannot be undone.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={() => handleBulkConvert("pledge")}
                        data-testid="button-confirm-bulk-convert-pnms"
                      >
                        Convert All Selected
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            )}
            <MemberTable members={filteredPnms} isLoading={loadingPnms} type="PNMs" />
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}
