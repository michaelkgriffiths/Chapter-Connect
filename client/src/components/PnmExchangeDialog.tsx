import { useState, useMemo, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogDescription } from "@/components/ui/dialog";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { QRCodeSVG } from "qrcode.react";
import { UserPlus, Copy, Check, Loader2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";

interface ChapterMember {
  id: number;
  name: string;
  email: string | null;
  memberType: string;
}

interface ChapterLite {
  id: number;
  name: string;
  districtId: number | null;
}

interface DistrictLite {
  id: number;
  name: string;
}

interface Props {
  chapterId?: number; // optional — when omitted, district officers can pick any chapter
  trigger?: React.ReactNode;
}

/**
 * "Exchange Contact with PNM" — opens a dialog with a QR code pointing at the
 * public /pnm-exchange/:chapterId/:memberId page. The PNM scans, fills in
 * their info on their own phone, and is added to the PNM list automatically.
 *
 * Two modes:
 *  - Member mode (default): logged-in user is on the chapter roster as
 *    active/pledge. QR carries their member id; PNM gets their vCard.
 *  - Officer mode: logged-in user is a district officer (SEC/DGM/AA/ADGM/AAA)
 *    or System Admin who is also a district officer. They can pick which
 *    chapter to add the PNM to; PNM gets the officer's vCard.
 */
export function PnmExchangeDialog({ chapterId, trigger }: Props) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pickedChapterId, setPickedChapterId] = useState<number | null>(chapterId ?? null);
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { user } = useAuth();

  const u = user as any;
  const isDistrictOfficer = u?.officerType === "district" || (u?.allTypes || []).includes("district");
  const officerId: number | null = isDistrictOfficer && typeof u?.id === "number" ? u.id : null;

  // Always look up the user's chapter membership for the targeted chapter so
  // we can prefer member-mode when it's available (e.g. an officer who is
  // also on the chapter's roster).
  const memberLookupChapter = pickedChapterId ?? chapterId ?? null;
  const { data: me, isLoading: meLoading } = useQuery<ChapterMember | null>({
    queryKey: ["/api/chapters", memberLookupChapter, "my-member"],
    queryFn: async () => {
      const res = await fetch(`/api/chapters/${memberLookupChapter}/my-member`, { credentials: "include" });
      if (!res.ok) return null;
      return res.json();
    },
    enabled: open && memberLookupChapter !== null,
  });

  // Officer mode needs the full chapter list (grouped by district) so the
  // officer can pick a target.
  const needChapters = open && isDistrictOfficer && !me;
  const { data: chapters = [] } = useQuery<ChapterLite[]>({
    queryKey: ["/api/chapters"],
    enabled: needChapters,
  });
  const { data: districts = [] } = useQuery<DistrictLite[]>({
    queryKey: ["/api/districts"],
    enabled: needChapters,
  });

  // Role-aware chapter picker. Higher roles see more:
  //  - System Admin / SEC / Commissioner ("staff"): every chapter, all districts.
  //  - DGM / ADGM: every chapter, but their own district's chapters first.
  //  - Other district officers: limited to their own district only.
  const userDistrictId: number | null =
    typeof u?.districtId === "number" ? u.districtId : null;
  const seesAllDistricts =
    !!u?.isSystemAdmin ||
    (u?.allTypes || []).includes("sec") ||
    (u?.allTypes || []).includes("commissioner");
  const isDgm = (u?.allRoles || []).some((r: string) => r === "DGM" || r === "ADGM");

  const chapterGroups = useMemo(() => {
    if (chapters.length === 0) return [] as Array<{ districtId: number | null; districtName: string; chapters: ChapterLite[] }>;

    // Decide which chapters this user is allowed to pick from.
    // District-limited officers (not staff, not DGM/ADGM) only ever see their
    // own district — and fail closed (see nothing) if we can't determine it,
    // rather than exposing the full list.
    let visible = chapters;
    if (!seesAllDistricts && !isDgm) {
      visible = userDistrictId !== null ? chapters.filter((c) => c.districtId === userDistrictId) : [];
    }

    const districtNameById = new Map(districts.map((d) => [d.id, d.name]));
    const byDistrict = new Map<number | null, ChapterLite[]>();
    for (const c of visible) {
      const key = c.districtId ?? null;
      if (!byDistrict.has(key)) byDistrict.set(key, []);
      byDistrict.get(key)!.push(c);
    }
    Array.from(byDistrict.values()).forEach((list) => {
      list.sort((a: ChapterLite, b: ChapterLite) => a.name.localeCompare(b.name));
    });

    let groups = Array.from(byDistrict.entries()).map(([districtId, list]) => ({
      districtId,
      districtName: districtId !== null ? (districtNameById.get(districtId) ?? "Other") : "Other",
      chapters: list,
    }));
    groups.sort((a, b) => a.districtName.localeCompare(b.districtName));

    // DGM/ADGM: float their own district to the top.
    if (isDgm && userDistrictId !== null) {
      groups = [
        ...groups.filter((g) => g.districtId === userDistrictId),
        ...groups.filter((g) => g.districtId !== userDistrictId),
      ];
    }
    return groups;
  }, [chapters, districts, seesAllDistricts, isDgm, userDistrictId]);

  // Reset picked chapter whenever the dialog reopens or the prop changes.
  // Default to the user's own chapter when they have one.
  useEffect(() => {
    if (open) setPickedChapterId(chapterId ?? (typeof u?.chapterId === "number" ? u.chapterId : null));
  }, [open, chapterId, u?.chapterId]);

  // Decide which mode to render.
  const mode: "member" | "officer" | "none" = (() => {
    if (me) return "member";
    if (isDistrictOfficer && officerId !== null) return "officer";
    return "none";
  })();

  const exchangeUrl = useMemo(() => {
    if (mode === "member" && me && memberLookupChapter) {
      return `${window.location.origin}/pnm-exchange/${memberLookupChapter}/${me.id}`;
    }
    if (mode === "officer" && pickedChapterId && officerId) {
      return `${window.location.origin}/pnm-exchange/o/${pickedChapterId}/${officerId}`;
    }
    return null;
  }, [mode, me, memberLookupChapter, pickedChapterId, officerId]);

  // Refresh the targeted chapter's PNM list while open so a newly added PNM
  // shows up without manual refresh.
  useEffect(() => {
    if (!open) return;
    const target = pickedChapterId ?? chapterId;
    if (!target) return;
    const interval = setInterval(() => {
      queryClient.invalidateQueries({ queryKey: ["/api/chapters", target, "members", "pnm"] });
    }, 4000);
    return () => clearInterval(interval);
  }, [open, pickedChapterId, chapterId, queryClient]);

  const copyLink = async () => {
    if (!exchangeUrl) return;
    try {
      await navigator.clipboard.writeText(exchangeUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      toast({ title: "Link copied" });
    } catch {
      toast({ title: "Copy failed", variant: "destructive" });
    }
  };

  const referrerName = mode === "member" ? me?.name : (u?.name || u?.officerName);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="outline" size="sm" data-testid="button-pnm-exchange-open">
            <UserPlus className="w-4 h-4 mr-2" />
            Exchange Contact with PNM
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Exchange Contact with a PNM</DialogTitle>
          <DialogDescription>
            Have the PNM scan this code with their phone camera. They'll add their info and get yours back — they'll show up on the PNM list automatically.
          </DialogDescription>
        </DialogHeader>

        {meLoading ? (
          <div className="flex flex-col items-center gap-2 py-10 text-muted-foreground">
            <Loader2 className="w-6 h-6 animate-spin" />
            <span className="text-sm">Loading your member record…</span>
          </div>
        ) : mode === "none" ? (
          <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground" data-testid="text-pnm-not-on-roster">
            We couldn't find you on the chapter roster, so you can't share your contact yet. Ask an officer to add you to the roster with your portal email.
          </div>
        ) : (
          <div className="space-y-4">
            {mode === "officer" && (
              <div className="space-y-1.5">
                <Label htmlFor="pnm-chapter-picker">Add PNM to chapter</Label>
                <Select
                  value={pickedChapterId ? String(pickedChapterId) : ""}
                  onValueChange={(v) => setPickedChapterId(parseInt(v))}
                >
                  <SelectTrigger id="pnm-chapter-picker" data-testid="select-pnm-chapter">
                    <SelectValue placeholder="Choose a chapter…" />
                  </SelectTrigger>
                  <SelectContent>
                    {chapterGroups.length === 0 && (
                      <div className="px-2 py-3 text-xs text-muted-foreground" data-testid="text-pnm-no-chapters">
                        No chapters available for your district. Try logging out and back in, or contact an admin.
                      </div>
                    )}
                    {chapterGroups.map(group => (
                      <SelectGroup key={group.districtId ?? "none"}>
                        <SelectLabel data-testid={`label-pnm-district-${group.districtId ?? "none"}`}>
                          {group.districtName}
                        </SelectLabel>
                        {group.chapters.map(c => (
                          <SelectItem key={c.id} value={String(c.id)} data-testid={`option-pnm-chapter-${c.id}`}>
                            {c.name}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-[11px] text-muted-foreground">
                  The PNM will receive your officer contact info.
                </p>
              </div>
            )}

            {exchangeUrl ? (
              <>
                <div className="flex justify-center p-6 bg-white rounded-lg">
                  <QRCodeSVG value={exchangeUrl} size={220} level="M" data-testid="qr-pnm-exchange" />
                </div>
                <div className="text-center">
                  <p className="text-sm font-medium" data-testid="text-pnm-referrer-name">{referrerName}</p>
                  <p className="text-xs text-muted-foreground">
                    {mode === "officer" ? "Sharing your officer contact with this PNM" : "Sharing your contact with this PNM"}
                  </p>
                </div>
                <Button variant="outline" className="w-full" onClick={copyLink} data-testid="button-pnm-copy-link">
                  {copied ? <Check className="w-4 h-4 mr-2 text-emerald-600" /> : <Copy className="w-4 h-4 mr-2" />}
                  {copied ? "Copied!" : "Copy link instead"}
                </Button>
              </>
            ) : (
              <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
                Pick a chapter above to generate the QR code.
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
