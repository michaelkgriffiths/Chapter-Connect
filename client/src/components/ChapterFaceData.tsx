import { useState, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Activity,
  ExternalLink,
  Loader2,
  RefreshCw,
  Users,
  GraduationCap,
  HandHeart,
  UserPlus,
  Trophy,
  CheckCircle2,
  XCircle,
  Rows,
  Columns,
} from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { KappaSigFaceDataButton } from "@/components/KappaSigFaceDataButton";

interface Props {
  chapterId: number;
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
  currentLabel: string;
  lastLabel: string;
  currentDetails: FaceDashboardDetail[];
  lastDetails: FaceDashboardDetail[];
  current: { name: string; url: string | null }[];
  last: { name: string; url: string | null }[];
}

interface ChapterInfo {
  id: number;
  salesforceId: string | null;
}

// ── Field grouping for the summary card ────────────────────────────────────
type FieldKey = string | RegExp;

interface SummarySection {
  title: string;
  fields: FieldKey[];
}

const SECTIONS: SummarySection[] = [
  {
    title: "Overview",
    fields: ["Account", "University", "Parent Account", "District", "District Grand Master", "Academic Year (Ending In)"],
  },
  {
    title: "Membership",
    fields: [
      "Total Undergraduate Membership",
      "April 1 Undergrads",
      "April 1 Initiates",
      "April 1 Pledges",
      "# of Current Alumni Dues",
    ],
  },
  {
    title: "Recruitment & CQ",
    fields: [
      "Fall Recruitment Actual",
      "Spring Recruitment Actual",
      "Total Pledges This Year",
      "CQ Goal",
      "CQ Minimum Standard",
      "CQ Goal Points",
      "CQ Minimum Standard Points",
    ],
  },
  {
    title: "Academics",
    fields: [
      "Chapter GPA Points",
      "Fall FACE GPA",
      "Fall FACE AMA",
      "Spring FACE GPA",
      "Spring FACE AMA",
    ],
  },
  {
    title: "Ritual",
    fields: [
      "Ritual Proficiency Points",
      "# of UG Ritual Certs",
      "Average Certs Per Initiate",
      "Average 1.5 Cert per Brother",
      "Average 2.0 Certs per Brother",
      "Average 2.5 Certs per Brother",
    ],
  },
  {
    title: "AGC Service",
    fields: [
      "AGC Hours Points",
      "AGC Hours per Man",
      "AGC Hours Actual (Since May 1)",
      "AGC Dollars Points",
      "AGC Dollars per Man",
      "AGC Dollars Actual (Since May 1)",
    ],
  },
  {
    title: "Philanthropy & SAJ",
    fields: [
      "MHC Donation Points",
      "MHC Dollars per man",
      "MHC Donations",
      "EF Participation Points",
      "SAJ Goal Met?",
      "SAJ Day of Giving Total",
      "SAJ Day of Giving Goal",
      "Saj Total",
    ],
  },
  {
    title: "Conference & Awards",
    fields: [
      "Conference Points",
      "registered_for_Conference",
      "Jackson's Chapter Points",
      "FACE Jackson's Chapter Status",
      "Jackson's Men Points",
      "# of UG Jackson's Men",
      "100% Proficiency Points",
      "Largest on Campus",
      "Largest on Campus Points",
      "# of UG Masters",
      "MoR Points",
      "Eligible for Awards",
    ],
  },
  {
    title: "Deductions",
    fields: [
      "Payment Deduction",
      "# of Missed Payments",
      "Reporting Deduction",
      "# of Missed Reporting Deadlines",
    ],
  },
];

const PRETTY_LABEL_OVERRIDES: Record<string, string> = {
  "registered_for_Conference": "Registered for Conference",
  "Saj Total": "SAJ Total",
  "# of UG Ritual Certs": "UG Ritual Certs",
  "# of UG Jackson's Men": "UG Jackson's Men",
  "# of UG Masters": "UG Masters",
  "# of Current Alumni Dues": "Current Alumni Dues",
  "# of Missed Payments": "Missed Payments",
  "# of Missed Reporting Deadlines": "Missed Reporting Deadlines",
  "Average 1.5 Cert per Brother": "Avg 1.5 Certs / Brother",
  "Average 2.0 Certs per Brother": "Avg 2.0 Certs / Brother",
  "Average 2.5 Certs per Brother": "Avg 2.5 Certs / Brother",
  "Average Certs Per Initiate": "Avg Certs / Initiate",
  "AGC Hours Actual (Since May 1)": "AGC Hours (Since May 1)",
  "AGC Dollars Actual (Since May 1)": "AGC $ (Since May 1)",
};

const normLabel = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
const matchesKey = (label: string, key: FieldKey) =>
  typeof key === "string" ? normLabel(label) === normLabel(key) : key.test(label);

const findField = (fields: FaceFieldPair[], key: FieldKey) =>
  fields.find(f => matchesKey(f.label, key));

const cleanValue = (raw: string): string => {
  // Lightning sometimes renders booleans as "TrueLargest on Campus" (value + label echo).
  // Strip any trailing word characters that duplicate the label.
  const v = raw.replace(/\s+/g, " ").trim();
  if (/^true\b/i.test(v)) return "Yes";
  if (/^false\b/i.test(v)) return "No";
  return v;
};

// Some FACE fields encode boolean-ish status as freeform text.
// Map them to Yes/No so ValueChip renders a green-check / red-X pill.
const cleanValueForLabel = (label: string, raw: string): string => {
  const cv = cleanValue(raw);
  if (/jackson.?s\s+chapter\s+status/i.test(label)) {
    if (!cv) return cv;
    return /current\s+active\s+pledge/i.test(cv) ? "Yes" : "No";
  }
  return cv;
};

const prettyLabel = (raw: string) => PRETTY_LABEL_OVERRIDES[raw] ?? raw;

// Render a value with smart formatting: booleans as colored chips,
// numbers as tabular numerals, currency/percent kept verbatim.
const ValueChip = ({ value }: { value: string }) => {
  const v = value.trim();
  if (/^yes$/i.test(v)) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200">
        <CheckCircle2 className="w-3 h-3" /> Yes
      </span>
    );
  }
  if (/^no$/i.test(v)) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200">
        <XCircle className="w-3 h-3" /> No
      </span>
    );
  }
  return <span className="text-sm font-semibold tabular-nums">{v}</span>;
};

// Mini KPI tile for the top of the card
const KpiTile = ({
  icon: Icon,
  label,
  value,
  valueNode,
  sub,
  accent,
}: {
  icon: any;
  label: string;
  value?: string;
  valueNode?: React.ReactNode;
  sub?: string;
  accent: "current" | "last";
}) => {
  const ring = accent === "current" ? "border-emerald-200 dark:border-emerald-900" : "border-sky-200 dark:border-sky-900";
  const iconColor = accent === "current" ? "text-emerald-600 dark:text-emerald-400" : "text-sky-600 dark:text-sky-400";
  return (
    <div className={`border ${ring} rounded-lg p-3 bg-white/60 dark:bg-slate-950/40`}>
      <div className="flex items-center gap-2">
        <Icon className={`w-4 h-4 ${iconColor}`} />
        <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium whitespace-pre-line leading-tight">{label}</p>
      </div>
      <div className="mt-1 text-2xl font-bold leading-none tabular-nums">
        {valueNode ?? value}
      </div>
      {sub && <p className="mt-1 text-[11px] text-muted-foreground">{sub}</p>}
    </div>
  );
};

// Parse "86 points out of 88 needed" → { actual: 86, goal: 88 }
const parseScoreGoal = (raw: string | undefined): { actual: number; goal: number } | null => {
  if (!raw) return null;
  const m = raw.match(/([\d,.]+)\s*(?:points?)?\s*(?:out of|\/|of)\s*([\d,.]+)/i);
  if (!m) return null;
  const actual = parseFloat(m[1].replace(/,/g, ""));
  const goal = parseFloat(m[2].replace(/,/g, ""));
  if (!Number.isFinite(actual) || !Number.isFinite(goal) || goal <= 0) return null;
  return { actual, goal };
};

const SummaryCard = ({ detail, yearLabel, accent }: { detail: FaceDashboardDetail; yearLabel: string; accent: "current" | "last" }) => {
  const accentRing = accent === "current"
    ? "border-emerald-300 dark:border-emerald-800"
    : "border-sky-300 dark:border-sky-800";
  const accentHeader = accent === "current"
    ? "bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-100"
    : "bg-sky-50 dark:bg-sky-950/30 text-sky-900 dark:text-sky-100";
  const accentBadge = accent === "current"
    ? "border-emerald-400 text-emerald-700 dark:text-emerald-300"
    : "border-sky-400 text-sky-700 dark:text-sky-300";
  const accentBar = accent === "current"
    ? "bg-emerald-500 dark:bg-emerald-400"
    : "bg-sky-500 dark:bg-sky-400";

  const academicYear = findField(detail.fields, "Academic Year")?.value ?? yearLabel;
  const faceTotal = findField(detail.fields, "FACE Total")?.value;
  const faceGoal = findField(detail.fields, "FACE Goal")?.value;
  const faceScoreGoal = findField(detail.fields, /^face\s*score\s*\/\s*goal$/i)?.value;
  const sg = parseScoreGoal(faceScoreGoal) ?? (
    faceTotal && faceGoal
      ? parseScoreGoal(`${faceTotal} out of ${faceGoal}`)
      : null
  );
  const pct = sg ? Math.max(0, Math.min(100, (sg.actual / sg.goal) * 100)) : null;

  // Hero KPI tiles — the 4 most-asked-about numbers
  const totalMembers = findField(detail.fields, "Total Undergraduate Membership")?.value
    ?? findField(detail.fields, "April 1 Undergrads")?.value;
  const gpa = findField(detail.fields, "Spring FACE GPA")?.value
    ?? findField(detail.fields, "Fall FACE GPA")?.value;
  const agcHours = findField(detail.fields, "AGC Hours per Man")?.value
    ?? findField(detail.fields, "AGC Hours Actual (Since May 1)")?.value;
  const pledges = findField(detail.fields, "Total Pledges This Year")?.value;
  const kpis: Array<{ icon: any; label: string; value?: string; valueNode?: React.ReactNode; sub?: string }> = [];
  if (totalMembers) kpis.push({ icon: Users, label: "Undergrads", value: cleanValue(totalMembers) });
  if (gpa) kpis.push({ icon: GraduationCap, label: "GPA", value: cleanValue(gpa) });
  if (agcHours) kpis.push({ icon: HandHeart, label: "AGC Hrs / Man", value: cleanValue(agcHours) });
  if (pledges) kpis.push({ icon: UserPlus, label: "Pledges\n/ Year", value: cleanValue(pledges) });
  const jacksonStatus = findField(detail.fields, /face\s+jackson.?s\s+chapter\s+status/i)?.value
    ?? findField(detail.fields, /jackson.?s\s+chapter\s+status/i)?.value;
  if (jacksonStatus) {
    const isActive = /current\s+active\s+pledge/i.test(cleanValue(jacksonStatus));
    kpis.push({
      icon: Trophy,
      label: "Jackson's Chapter",
      valueNode: isActive ? (
        <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400" data-testid="kpi-jacksons-yes">
          <CheckCircle2 className="w-7 h-7" />
          <span className="text-2xl font-bold">Yes</span>
        </span>
      ) : (
        <span className="inline-flex items-center gap-1.5 text-rose-600 dark:text-rose-400" data-testid="kpi-jacksons-no">
          <XCircle className="w-7 h-7" />
          <span className="text-2xl font-bold">No</span>
        </span>
      ),
    });
  }

  return (
    <div className={`border ${accentRing} rounded-lg overflow-hidden bg-white dark:bg-slate-950/40`} data-testid={`card-face-summary-${accent}`}>
      {/* Header */}
      <div className={`px-4 py-3 ${accentHeader} border-b flex flex-wrap items-start justify-between gap-3`}>
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <Badge variant="outline" className={accentBadge} data-testid={`badge-face-year-${accent}`}>
              Academic Year {academicYear}
            </Badge>
            {accent === "current" && (
              <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white">Current</Badge>
            )}
          </div>
          <p className="mt-1 text-base font-semibold truncate" data-testid={`text-face-title-${accent}`}>
            FACE Data for Academic Year {academicYear}
          </p>
        </div>
      </div>

      {/* Headline score */}
      {sg && (
        <div className="px-4 py-4 border-b bg-slate-50/60 dark:bg-slate-900/40">
          <div className="flex items-baseline justify-between gap-3">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground">FACE Score</p>
              <p className="text-3xl font-bold" data-testid={`text-face-score-${accent}`}>
                {sg.actual.toLocaleString()}
                <span className="text-lg font-medium text-muted-foreground"> / {sg.goal.toLocaleString()}</span>
              </p>
            </div>
            <div className="text-right">
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Progress</p>
              <p className="text-2xl font-semibold" data-testid={`text-face-pct-${accent}`}>
                {pct !== null ? `${pct.toFixed(0)}%` : "—"}
              </p>
            </div>
          </div>
          {pct !== null && (
            <div className="mt-3 h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div className={`h-full ${accentBar} transition-all`} style={{ width: `${pct}%` }} />
            </div>
          )}
          {faceScoreGoal && (
            <p className="mt-2 text-xs text-muted-foreground">{faceScoreGoal}</p>
          )}
        </div>
      )}

      {/* Hero KPI tiles */}
      {kpis.length > 0 && (
        <div className="px-4 py-4 border-b grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 bg-slate-50/40 dark:bg-slate-900/20">
          {kpis.map((k, i) => (
            <KpiTile key={i} icon={k.icon} label={k.label} value={k.value} valueNode={k.valueNode} sub={k.sub} accent={accent} />
          ))}
        </div>
      )}

      {detail.error && (
        <div className="px-4 py-3 text-sm text-red-600 border-b">{detail.error}</div>
      )}

      {/* Raw — every label/value pair returned by the scraper, in source order */}
      {detail.fields.length > 0 && (
        <div className="px-4 py-3 border-b bg-white dark:bg-slate-950/40">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">
            All Fields ({detail.fields.length})
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1">
            {detail.fields.map((f, i) => (
              <div
                key={i}
                className="flex items-start justify-between gap-3 border-b border-dashed border-slate-200 dark:border-slate-800 py-1"
                data-testid={`row-face-raw-${accent}-${i}`}
              >
                <span className="text-xs text-muted-foreground truncate" title={f.label}>
                  {prettyLabel(f.label)}
                </span>
                <span className="text-xs font-medium tabular-nums text-right break-words">
                  {(() => {
                    const cv = cleanValueForLabel(f.label, f.value);
                    if (!cv) return <span className="text-slate-400">—</span>;
                    if (cv === "Yes" || cv === "No") return <ValueChip value={cv} />;
                    return cv;
                  })()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {detail.fields.length === 0 && !detail.error && (
        <div className="px-4 py-6 text-center text-sm text-muted-foreground border-b">
          The scraper returned no field/value pairs for this dashboard page.
          The page may not have finished loading inside the Salesforce Lightning shell.
          Try clicking Refresh again, or check the server logs for
          <code className="mx-1 px-1 rounded bg-slate-100 dark:bg-slate-800 text-[11px]">
            [kappasig-face][detail]
          </code>
          entries.
        </div>
      )}

      {/* Sectioned key/value grids */}
      <div className="divide-y">
        {SECTIONS.map(section => {
          const items = section.fields
            .map(key => {
              const f = detail.fields.find(ff => matchesKey(ff.label, key));
              if (!f) return null;
              const cv = cleanValueForLabel(f.label, f.value);
              if (!cv) return null;
              return { label: prettyLabel(f.label), value: cv };
            })
            .filter((x): x is { label: string; value: string } => x !== null);

          if (items.length === 0) return null;

          return (
            <div key={section.title} className="px-4 py-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                {section.title}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-2">
                {items.map((it, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between gap-3 border-b border-dashed border-slate-200 dark:border-slate-800 py-1.5"
                  >
                    <span className="text-xs text-muted-foreground truncate" title={it.label}>
                      {it.label}
                    </span>
                    <ValueChip value={it.value} />
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

type LayoutMode = "stacked" | "sxs";
const LAYOUT_STORAGE_KEY = "chapter-face-data:layout";

export function ChapterFaceData({ chapterId }: Props) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [result, setResult] = useState<FaceResult | null>(null);

  // Persisted layout preference (defaults to stacked — the "Refresh Data" look).
  const [layout, setLayout] = useState<LayoutMode>(() => {
    if (typeof window === "undefined") return "stacked";
    const stored = window.localStorage.getItem(LAYOUT_STORAGE_KEY);
    return stored === "sxs" ? "sxs" : "stacked";
  });
  useEffect(() => {
    if (typeof window !== "undefined") window.localStorage.setItem(LAYOUT_STORAGE_KEY, layout);
  }, [layout]);

  const { data: chapters } = useQuery<ChapterInfo[]>({ queryKey: ["/api/chapters"] });
  const chapter = chapters?.find(c => c.id === chapterId);
  const hasSfId = !!chapter?.salesforceId && /^[A-Za-z0-9]{15,18}$/.test(chapter.salesforceId);

  // Hydrate from the cached server snapshot on mount so users don't need to
  // re-scrape on every visit.
  const { data: cached } = useQuery<{ data: FaceResult | null; fetchedAt: string | null }>({
    queryKey: ["/api/chapters", chapterId, "face-data"],
  });
  useEffect(() => {
    if (cached?.data && !result) setResult(cached.data);
  }, [cached, result]);

  const scrape = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/kappasig/scrape-face/${chapterId}`, {});
      return res.json();
    },
    onSuccess: (data) => {
      setResult(data as FaceResult);
      queryClient.invalidateQueries({ queryKey: ["/api/chapters"] });
      queryClient.invalidateQueries({ queryKey: ["/api/chapters", chapterId, "face-data"] });
      toast({
        title: "FACE data refreshed",
        description: `Loaded ${data.currentDetails.length} current + ${data.lastDetails.length} last year records.`,
      });
    },
    onError: (e: any) => toast({ title: "Refresh failed", description: e.message, variant: "destructive" }),
  });

  const lastFetched = cached?.fetchedAt ? new Date(cached.fetchedAt) : null;

  return (
    <Card data-testid="card-face-data">
      <CardHeader className="flex flex-row items-start justify-between gap-3 flex-wrap">
        <div>
          <CardTitle className="text-lg font-display flex items-center gap-2">
            <Activity className="w-5 h-5 text-[#1a5632]" />
            FACE Data
          </CardTitle>
          <CardDescription>
            {hasSfId
              ? "Live FACE dashboard summary pulled from kappasig.net. Cached snapshot loads instantly; Refresh re-scrapes."
              : "Set this chapter's Salesforce ID (Manage Chapters) to enable FACE data, or use the Pull FACE Data button to paste one-off dashboard URLs."}
          </CardDescription>
          {lastFetched && (
            <p className="text-[11px] text-muted-foreground mt-1" data-testid="text-face-last-fetched">
              Last refreshed {lastFetched.toLocaleString()}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {result && result.currentDetails.length + result.lastDetails.length > 1 && (
            <ToggleGroup
              type="single"
              value={layout}
              onValueChange={(v) => v && setLayout(v as LayoutMode)}
              size="sm"
              className="border rounded-md"
            >
              <ToggleGroupItem value="stacked" aria-label="Stacked view" data-testid="toggle-face-stacked" className="px-2 h-8">
                <Rows className="w-4 h-4 mr-1" />
                <span className="text-xs hidden sm:inline">Stacked</span>
              </ToggleGroupItem>
              <ToggleGroupItem value="sxs" aria-label="Side-by-side view" data-testid="toggle-face-sxs" className="px-2 h-8">
                <Columns className="w-4 h-4 mr-1" />
                <span className="text-xs hidden sm:inline">Side-by-side</span>
              </ToggleGroupItem>
            </ToggleGroup>
          )}
          <KappaSigFaceDataButton chapterId={chapterId} label="Pull FACE Data from KappaSig.net" />
          <Button
            variant="outline"
            size="sm"
            onClick={() => scrape.mutate()}
            disabled={!hasSfId || scrape.isPending}
            data-testid="button-face-refresh"
          >
            {scrape.isPending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <RefreshCw className="w-4 h-4 mr-2" />}
            {scrape.isPending ? "Refreshing…" : result ? "Refresh" : "Load FACE Data"}
          </Button>
        </div>
      </CardHeader>

      <CardContent>
        {scrape.isPending && !result && (
          <div className="flex flex-col items-center gap-2 py-10">
            <Loader2 className="w-6 h-6 animate-spin text-[#1a5632]" />
            <p className="text-sm text-muted-foreground">Signing in to kappasig.net and pulling dashboards…</p>
            <p className="text-xs text-muted-foreground">This can take 15–60 seconds.</p>
          </div>
        )}

        {!result && !scrape.isPending && (
          <div className="p-10 text-center border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
            <Activity className="w-10 h-10 mx-auto text-slate-300 mb-3" />
            <p className="text-sm text-slate-500">
              {hasSfId
                ? "No data loaded yet. Click \"Load FACE Data\" to pull the latest from kappasig.net."
                : "No Salesforce ID set for this chapter."}
            </p>
          </div>
        )}

        {result && (
          result.currentDetails.length === 0 && result.lastDetails.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground border border-dashed rounded-md">
              No FACE detail records returned for the current or last academic year.
            </div>
          ) : layout === "sxs" ? (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-5" data-testid="container-face-sxs">
              <div className="space-y-5">
                {result.currentDetails.map((d, i) => (
                  <SummaryCard key={`cur-${i}`} detail={d} yearLabel={result.currentLabel} accent="current" />
                ))}
              </div>
              <div className="space-y-5">
                {result.lastDetails.map((d, i) => (
                  <SummaryCard key={`last-${i}`} detail={d} yearLabel={result.lastLabel} accent="last" />
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-5" data-testid="container-face-stacked">
              {result.currentDetails.map((d, i) => (
                <SummaryCard key={`cur-${i}`} detail={d} yearLabel={result.currentLabel} accent="current" />
              ))}
              {result.lastDetails.map((d, i) => (
                <SummaryCard key={`last-${i}`} detail={d} yearLabel={result.lastLabel} accent="last" />
              ))}
            </div>
          )
        )}
      </CardContent>
    </Card>
  );
}
