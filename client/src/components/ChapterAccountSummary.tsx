import { useState, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Building2, Loader2, RefreshCw, ExternalLink, MapPin } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { api } from "@shared/routes";
import { useToast } from "@/hooks/use-toast";

interface Props {
  chapterId: number;
}

interface SummaryField { label: string; value: string }
interface AccountSummary {
  accountUrl?: string;
  fields: SummaryField[];
}

interface ChapterInfo {
  id: number;
  name: string;
  salesforceId: string | null;
}

const norm = (s: string) => (s || "").replace(/\s+/g, " ").trim().toLowerCase();

const looksLikeSfId = (v?: string) => !!v && /^[A-Za-z0-9]{15,18}$/.test(v.trim());

const SOCIAL_LABELS = ["Website", "Facebook", "Instagram", "Twitter"] as const;
const SOCIAL_DOMAIN: Record<string, string> = {
  facebook: "facebook.com",
  instagram: "instagram.com",
  twitter: "twitter.com",
};
const ensureProtocol = (u: string) => (/^https?:\/\//i.test(u) ? u : `https://${u}`);
// Turn a stored social/website value into a clickable URL. Values come in as
// full URLs, bare domains ("thetarho.org"), or handles ("@mcneesekappasig").
const buildSocialUrl = (label: string, value?: string): string | null => {
  const t = (value || "").trim();
  if (!t) return null;
  if (label === "Website") return ensureProtocol(t.replace(/^@/, ""));
  if (/https?:\/\//i.test(t) || /\.[a-z]{2,}(\/|$)/i.test(t)) return ensureProtocol(t);
  const domain = SOCIAL_DOMAIN[label.toLowerCase()];
  if (!domain) return null;
  const handle = t.replace(/^@/, "").replace(/\s+/g, "");
  if (!handle) return null;
  return `https://${domain}/${encodeURIComponent(handle)}`;
};

const findValue = (fields: SummaryField[], matchers: RegExp[]): string | undefined => {
  // First pass: prefer a real, human-readable value. A lookup field (University,
  // Parent Organization) can appear twice — once as a raw Salesforce ID and once
  // as the name — so skip ID-looking values and keep searching.
  for (const m of matchers) {
    const hit = fields.find(f => m.test(f.label) && f.value?.trim() && !looksLikeSfId(f.value));
    if (hit) return hit.value.trim();
  }
  // Fallback: any non-empty match, even if it's an ID (caller hides IDs anyway).
  for (const m of matchers) {
    const hit = fields.find(f => m.test(f.label) && f.value?.trim());
    if (hit) return hit.value.trim();
  }
  return undefined;
};

// Break a one-line address into stacked lines (street / city, ST zip / country)
// when the scraper didn't already preserve line breaks.
const formatAddressLines = (addr?: string): string | undefined => {
  if (!addr) return undefined;
  if (addr.includes("\n")) {
    return addr.split("\n").map(s => s.trim()).filter(Boolean).join("\n");
  }
  let s = addr.replace(/\s+/g, " ").trim();
  s = s.replace(/\s+(USA|United States(?: of America)?)$/i, "\n$1");
  s = s.replace(/\s+([A-Za-z][A-Za-z.'\- ]*,\s*[A-Z]{2}\s+\d{5}(?:-\d{4})?)/, "\n$1");
  return s;
};

// Reassemble a Salesforce compound address from its component fields.
const buildAddress = (fields: SummaryField[], prefix: "billing" | "shipping"): string | undefined => {
  const get = (part: RegExp) => {
    const hit = fields.find(f => new RegExp(`${prefix}`, "i").test(f.label) && part.test(f.label));
    return hit?.value?.trim() || "";
  };
  // First, prefer a single ready-made address field if the scraper returned one.
  const whole = findValue(fields, [new RegExp(`^${prefix}\\s*address$`, "i")]);
  if (whole) return whole;
  const street = get(/street|address\s*line|^.*address$/i);
  const city = get(/city/i);
  const state = get(/state|province/i);
  const zip = get(/zip|postal/i);
  const country = get(/country/i);
  const line2 = [city, state].filter(Boolean).join(", ");
  const parts = [street, [line2, zip].filter(Boolean).join(" "), country].filter(Boolean);
  const joined = parts.join("\n").trim();
  return joined || undefined;
};

// The consolidated items the user asked to surface, in display order.
// Each is matched against the scraped account-page labels with tolerant regexes.
interface SummaryItem {
  label: string;
  matchers: RegExp[];
  address?: "billing" | "shipping";
  special?: "csf-latest";
  combine?: { left: RegExp[]; right: RegExp[] };
}

const ITEMS: SummaryItem[] = [
  { label: "Chapter Code", matchers: [/^chapter\s*code$/i, /chapter\s*code/i] },
  { label: "District", matchers: [/^parent\s*organization$/i, /parent\s*(organization|account)/i, /^parent$/i, /^district(\s*name)?$/i] },
  { label: "University", matchers: [/^university$/i] },
  { label: "Website", matchers: [/^website$/i] },
  { label: "Founded On", matchers: [/^founded\s*on$/i, /founded\s*on/i, /^founded$/i] },
  { label: "Number of Undergraduates", matchers: [/^number\s*of\s*undergraduates$/i, /number\s*of\s*undergrad/i, /total\s*undergrad/i] },
  { label: "Number of Initiates (All Time)", matchers: [/^number\s*of\s*initiates.*all\s*time/i, /number\s*of\s*initiates/i, /initiates.*all\s*time/i] },
  { label: "Enrollment Size", matchers: [/^enrollment\s*size$/i, /enrollment\s*size/i] },
  { label: "Facebook", matchers: [/^facebook$/i] },
  { label: "Instagram", matchers: [/^instagram$/i] },
  { label: "Twitter", matchers: [/^twitter$/i] },
  { label: "Billing Address", matchers: [], address: "billing" },
  { label: "Shipping Address", matchers: [], address: "shipping" },
  { label: "CSF (Most Recent)", matchers: [], special: "csf-latest" },
  { label: "Jackson's (Level / Status)", matchers: [], combine: { left: [/jackson.?s\s*chapter\s*level/i], right: [/jackson.?s\s*chapter\s*(pledge\s*)?status/i] } },
  { label: "5 Year Pledge Avg (Fall / Spring)", matchers: [], combine: { left: [/5\s*year\s*fall\s*pledge\s*average/i], right: [/5\s*year\s*spring\s*pledge\s*average/i] } },
  { label: "CQ Goal", matchers: [/^cq\s*goal$/i, /champion\s*quest\s*goal/i] },
  { label: "Federal Tax Key", matchers: [/^federal\s*tax\s*key$/i, /federal\s*tax\s*key/i] },
  { label: "Pledge Count (Fall 25 / Spring 26)", matchers: [], combine: { left: [/pledge\s*count\s*[-–]?\s*fall\s*25\b/i], right: [/pledge\s*count\s*[-–]?\s*spring\s*26\b/i] } },
];

// CSF is stored as many dated snapshots ("CSF 5/31/2025", "CSF 5/31/2024", …).
// Pick the one with the most recent date and surface its date in the label.
const findLatestCsf = (fields: SummaryField[]): { label: string; value: string } | undefined => {
  let best: { t: number; date: string; value: string } | undefined;
  for (const f of fields) {
    const m = f.label.match(/^csf\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/i);
    if (!m || !f.value?.trim()) continue;
    const t = new Date(+m[3], +m[1] - 1, +m[2]).getTime();
    if (!best || t > best.t) best = { t, date: `${m[1]}/${m[2]}/${m[3]}`, value: f.value.trim() };
  }
  return best ? { label: `CSF (${best.date})`, value: best.value } : undefined;
};

const cleanValue = (raw: string): string => {
  let v = (raw || "").replace(/\s+/g, " ").trim();
  // Strip Lightning lookup assistive text ("Open <name> Preview") and any
  // resulting duplicated name (e.g. "McNeese McNeese" -> "McNeese").
  v = v.replace(/\bOpen\b.*?\bPreview\b/gi, " ").replace(/\s+/g, " ").trim();
  const half = v.length / 2;
  if (v.length > 0 && Number.isInteger(half)) {
    const a = v.slice(0, half).trim();
    const b = v.slice(half).trim();
    if (a && a.toLowerCase() === b.toLowerCase()) v = a;
  }
  if (/^true$/i.test(v)) return "Yes";
  if (/^false$/i.test(v)) return "No";
  return v;
};

export function ChapterAccountSummary({ chapterId }: Props) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [result, setResult] = useState<AccountSummary | null>(null);
  const [showAll, setShowAll] = useState(false);

  const { data: chapters } = useQuery<ChapterInfo[]>({ queryKey: ["/api/chapters"] });
  const chapter = chapters?.find(c => c.id === chapterId);
  const hasSfId = !!chapter?.salesforceId && /^[A-Za-z0-9]{15,18}$/.test(chapter.salesforceId);

  const { data: cached } = useQuery<{ data: AccountSummary | null; fetchedAt: string | null }>({
    queryKey: ["/api/chapters", chapterId, "account-summary"],
  });
  useEffect(() => {
    if (cached?.data && !result) setResult(cached.data);
  }, [cached, result]);

  const scrape = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/kappasig/scrape-summary/${chapterId}`, {});
      return res.json();
    },
    onSuccess: (data) => {
      setResult(data as AccountSummary);
      queryClient.invalidateQueries({ queryKey: ["/api/chapters", chapterId, "account-summary"] });
      // The scrape may have updated the chapter's record type (e.g. Colony), so
      // refresh the chapter record that powers the Overview tab's Colony banner.
      queryClient.invalidateQueries({ queryKey: [api.chapters.get.path, chapterId] });
      toast({ title: "Chapter summary refreshed", description: `Loaded ${(data as AccountSummary).fields?.length ?? 0} fields from kappasig.net.` });
    },
    onError: (e: any) => toast({ title: "Refresh failed", description: e.message, variant: "destructive" }),
  });

  const lastFetched = cached?.fetchedAt ? new Date(cached.fetchedAt) : null;
  const fields = result?.fields ?? [];

  // Build the consolidated rows. Lookup fields (University, District) sometimes
  // come back as a raw Salesforce record ID — never show those.
  const isSfId = (v?: string) => !!v && /^[A-Za-z0-9]{15,18}$/.test(v.trim());
  const rows = ITEMS.map(item => {
    let value: string | undefined;
    let label = item.label;
    if (item.address) {
      value = formatAddressLines(buildAddress(fields, item.address));
      if (isSfId(value)) value = undefined;
      return { label, value: value || undefined, address: item.address };
    }
    if (item.special === "csf-latest") {
      const csf = findLatestCsf(fields);
      if (csf) { value = csf.value; label = csf.label; }
    } else if (item.combine) {
      const lRaw = findValue(fields, item.combine.left);
      const rRaw = findValue(fields, item.combine.right);
      const lv = lRaw && !isSfId(lRaw) ? cleanValue(lRaw) : undefined;
      const rv = rRaw && !isSfId(rRaw) ? cleanValue(rRaw) : undefined;
      if (lv || rv) value = `${lv ?? "—"} / ${rv ?? "—"}`;
    } else {
      value = findValue(fields, item.matchers);
    }
    if (isSfId(value)) value = undefined;
    return { label, value: value ? cleanValue(value) : undefined, address: item.address };
  });
  const foundCount = rows.filter(r => r.value).length;

  const STAT_LABELS = new Set([
    "CQ Goal",
    "5 Year Pledge Avg (Fall / Spring)",
    "Pledge Count (Fall 25 / Spring 26)",
  ]);
  const socialSet = new Set<string>(SOCIAL_LABELS);
  const addressRows = rows.filter(r => r.address);
  const statRows = rows.filter(r => STAT_LABELS.has(r.label));
  const socialRows = rows.filter(r => socialSet.has(r.label));
  const otherRows = rows.filter(r => !r.address && !STAT_LABELS.has(r.label) && !socialSet.has(r.label));

  const renderRow = (r: (typeof rows)[number], i: number) => (
    <div
      key={i}
      className="flex flex-col border-b border-dashed border-slate-200 dark:border-slate-800 pb-1"
      data-testid={`row-summary-${i}`}
    >
      <span className="text-[10px] uppercase tracking-wide text-muted-foreground leading-tight">{r.label}</span>
      <span className="text-[13px] font-semibold whitespace-pre-line break-words leading-snug" data-testid={`value-summary-${i}`}>
        {r.value ?? <span className="text-slate-400 font-normal">—</span>}
      </span>
      {r.address && r.value && (
        <a
          href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(r.value.replace(/\n/g, ", "))}`}
          target="_blank"
          rel="noreferrer"
          className="text-[11px] text-indigo-600 hover:underline inline-flex items-center gap-1 w-fit"
          data-testid={`link-directions-${r.address}`}
        >
          <MapPin className="w-3 h-3" /> Directions
        </a>
      )}
    </div>
  );

  return (
    <Card data-testid="card-account-summary">
      <CardHeader className="flex flex-row items-start justify-between gap-3 flex-wrap">
        <div>
          <CardTitle className="text-lg font-display flex items-center gap-2">
            <Building2 className="w-5 h-5 text-[#1a5632]" />
            Chapter Summary
          </CardTitle>
          <CardDescription>
            {hasSfId
              ? "Key chapter details pulled from this chapter's kappasig.net account page. Cached snapshot loads instantly; Refresh re-scrapes."
              : "Set this chapter's Salesforce ID (Manage Chapters) to enable the account summary."}
          </CardDescription>
          {lastFetched && (
            <p className="text-[11px] text-muted-foreground mt-1" data-testid="text-summary-last-fetched">
              Last refreshed {lastFetched.toLocaleString()}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          {result?.accountUrl && (
            <a
              href={result.accountUrl}
              target="_blank"
              rel="noreferrer"
              className="text-xs text-indigo-600 hover:underline inline-flex items-center gap-1"
              data-testid="link-summary-source"
            >
              View on KappaSig.net <ExternalLink className="w-3 h-3" />
            </a>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => scrape.mutate()}
            disabled={!hasSfId || scrape.isPending}
            data-testid="button-summary-refresh"
          >
            {scrape.isPending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <RefreshCw className="w-4 h-4 mr-2" />}
            {scrape.isPending ? "Refreshing…" : result ? "Refresh" : "Load Summary"}
          </Button>
        </div>
      </CardHeader>

      <CardContent>
        {scrape.isPending && !result && (
          <div className="flex flex-col items-center gap-2 py-10">
            <Loader2 className="w-6 h-6 animate-spin text-[#1a5632]" />
            <p className="text-sm text-muted-foreground">Signing in to kappasig.net and pulling the account page…</p>
          </div>
        )}

        {!result && !scrape.isPending && (
          <div className="py-8 text-center text-sm text-muted-foreground border-2 border-dashed border-slate-100 dark:border-slate-800 rounded-xl">
            <Building2 className="w-8 h-8 mx-auto mb-2 opacity-50" />
            <p>{hasSfId ? "Click \"Load Summary\" to pull this chapter's key details from kappasig.net." : "No Salesforce ID set for this chapter yet."}</p>
          </div>
        )}

        {result && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-1.5">
              {otherRows.map((r, i) => renderRow(r, i))}
            </div>

            {addressRows.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 mt-1.5">
                {addressRows.map((r, i) => renderRow(r, 1000 + i))}
              </div>
            )}

            {statRows.length > 0 && (
              <div className="grid grid-cols-3 gap-x-4 gap-y-1.5 mt-1.5">
                {statRows.map((r, i) => renderRow(r, 2000 + i))}
              </div>
            )}

            {socialRows.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-1.5 mt-1.5">
                {socialRows.map((r, i) => {
                  const url = buildSocialUrl(r.label, r.value);
                  return (
                    <div
                      key={3000 + i}
                      className="flex flex-col border-b border-dashed border-slate-200 dark:border-slate-800 pb-1"
                      data-testid={`row-summary-social-${r.label.toLowerCase()}`}
                    >
                      <span className="text-[10px] uppercase tracking-wide text-muted-foreground leading-tight">{r.label}</span>
                      {r.value && url ? (
                        <a
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[13px] font-semibold text-indigo-600 hover:underline break-words leading-snug inline-flex items-center gap-1 w-fit"
                          data-testid={`link-social-${r.label.toLowerCase()}`}
                        >
                          {r.value} <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      ) : (
                        <span className="text-[13px] font-semibold whitespace-pre-line break-words leading-snug">
                          {r.value ?? <span className="text-slate-400 font-normal">—</span>}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <div className="mt-3 flex items-center justify-between gap-3 flex-wrap">
              <p className="text-[11px] text-muted-foreground">
                Showing {foundCount} of {rows.length} summary fields{fields.length ? ` · ${fields.length} fields scraped` : ""}.
              </p>
              {fields.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowAll(s => !s)}
                  className="text-xs text-indigo-600 hover:underline"
                  data-testid="button-summary-toggle-all"
                >
                  {showAll ? "Hide all account fields" : `Show all account fields (${fields.length})`}
                </button>
              )}
            </div>

            {showAll && fields.length > 0 && (
              <div className="mt-3 border rounded-md p-3 bg-slate-50/60 dark:bg-slate-900/40">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1">
                  {fields.map((f, i) => (
                    <div
                      key={i}
                      className="flex items-start justify-between gap-3 border-b border-dashed border-slate-200 dark:border-slate-800 py-1"
                      data-testid={`row-summary-raw-${i}`}
                    >
                      <span className="text-xs text-muted-foreground truncate" title={f.label}>{f.label}</span>
                      <span className="text-xs font-medium text-right break-words">{cleanValue(f.value) || <span className="text-slate-400">—</span>}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
