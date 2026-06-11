import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  UserCircle,
  Mail,
  Phone,
  Building2,
  HeartHandshake,
  Clock,
  DollarSign,
  Shield,
  ShieldCheck,
  ShieldOff,
  ScrollText,
} from "lucide-react";
import type { ChapterMember } from "@shared/schema";

type MeResponse = {
  member: ChapterMember;
  chapter: { id: number; name: string; districtId: number | null } | null;
};

function formatMemberType(t: string | null): string {
  switch ((t || "").toLowerCase()) {
    case "active":
      return "Active";
    case "pledge":
      return "Pledge";
    case "pnm":
      return "PNM";
    default:
      return t || "Member";
  }
}

function StatTile({
  icon: Icon,
  label,
  value,
  testId,
}: {
  icon: React.ElementType;
  label: string;
  value: React.ReactNode;
  testId: string;
}) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Icon className="w-3.5 h-3.5" />
        {label}
      </div>
      <div className="mt-1 text-2xl font-bold tabular-nums" data-testid={testId}>
        {value}
      </div>
    </div>
  );
}

export default function Profile() {
  const { data, isLoading, isError, error } = useQuery<MeResponse>({
    queryKey: ["/api/me/member"],
    queryFn: async () => {
      const res = await fetch("/api/me/member", { credentials: "include" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || "Failed to load your profile");
      }
      return res.json();
    },
    retry: false,
  });

  if (isLoading) {
    return (
      <div className="p-6 max-w-4xl mx-auto">
        <div className="h-8 w-48 bg-muted rounded animate-pulse mb-6" />
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-24 bg-muted rounded-lg animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="p-6 max-w-4xl mx-auto">
        <Card>
          <CardContent className="p-8 text-center text-muted-foreground">
            <UserCircle className="w-12 h-12 mx-auto mb-3 opacity-50" />
            <p data-testid="text-profile-error">
              {(error as Error)?.message || "We couldn't find you on a chapter roster yet."}
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const m = data.member;
  const agcFetched = m.agcDataFetchedAt ? new Date(m.agcDataFetchedAt) : null;

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">
      {/* Identity header */}
      <div className="flex items-center gap-4">
        <div className="w-14 h-14 rounded-full bg-[#1a5632]/10 flex items-center justify-center shrink-0">
          <UserCircle className="w-8 h-8 text-[#1a5632]" />
        </div>
        <div className="min-w-0">
          <h1 className="text-2xl font-bold truncate" data-testid="text-profile-name">
            {m.name}
          </h1>
          <div className="flex items-center gap-2 text-sm text-muted-foreground flex-wrap">
            <Badge variant="outline" data-testid="badge-member-type">
              {formatMemberType(m.memberType)}
            </Badge>
            {data.chapter && (
              <span className="inline-flex items-center gap-1" data-testid="text-chapter-name">
                <Building2 className="w-3.5 h-3.5" />
                {data.chapter.name}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* AGC summary */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <HeartHandshake className="w-5 h-5 text-[#1a5632]" />
            A Greater Cause (since May 1)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <StatTile
              icon={Clock}
              label="AGC Hours"
              value={(m.agcHours ?? 0).toLocaleString()}
              testId="stat-agc-hours"
            />
            <StatTile
              icon={DollarSign}
              label="AGC Dollars"
              value={`$${(m.agcDollars ?? 0).toLocaleString()}`}
              testId="stat-agc-dollars"
            />
            <StatTile
              icon={Shield}
              label="MHC Dollars"
              value={`$${(m.mhcDollars ?? 0).toLocaleString()}`}
              testId="stat-mhc-dollars"
            />
          </div>
          <p className="text-xs text-muted-foreground">
            {agcFetched
              ? `Last updated ${agcFetched.toLocaleDateString()} ${agcFetched.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.`
              : "Not pulled from KappaSig.net yet — totals update automatically when an officer's credentials are available."}
          </p>
        </CardContent>
      </Card>

      {/* Compliance */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Compliance</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-lg border bg-card p-4">
              <div className="text-xs text-muted-foreground mb-1">Code of Conduct Verification</div>
              {m.codeOfConductComplete === true ? (
                <span
                  className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 font-medium"
                  data-testid="text-coc-status"
                >
                  <ShieldCheck className="w-4 h-4" /> Complete
                </span>
              ) : m.codeOfConductComplete === false ? (
                <span
                  className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-300 font-medium"
                  data-testid="text-coc-status"
                >
                  <ShieldOff className="w-4 h-4" /> Not yet completed
                </span>
              ) : (
                <span className="text-muted-foreground" data-testid="text-coc-status">
                  Not on file
                </span>
              )}
            </div>
            <div className="rounded-lg border bg-card p-4">
              <div className="text-xs text-muted-foreground mb-1"># Ritual Certificates</div>
              <span
                className="inline-flex items-center gap-1.5 font-medium"
                data-testid="text-ritual-certs"
              >
                <ScrollText className="w-4 h-4 text-amber-600" />
                {m.ritualCertificates != null ? m.ritualCertificates : "Not on file"}
              </span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Contact info */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Profile Info</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-muted-foreground flex items-center gap-1 mb-0.5">
                <Mail className="w-3.5 h-3.5" /> Email
              </dt>
              <dd data-testid="text-profile-email">
                {m.email ? (
                  <a href={`mailto:${m.email}`} className="hover:underline">
                    {m.email}
                  </a>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground flex items-center gap-1 mb-0.5">
                <Phone className="w-3.5 h-3.5" /> Phone
              </dt>
              <dd data-testid="text-profile-phone">
                {m.phone ? (
                  <a href={`tel:${m.phone.replace(/\D/g, "")}`} className="hover:underline">
                    {m.phone}
                  </a>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </dd>
            </div>
            {m.status && (
              <div>
                <dt className="text-muted-foreground mb-0.5">Status</dt>
                <dd data-testid="text-profile-status">{m.status}</dd>
              </div>
            )}
          </dl>
        </CardContent>
      </Card>
    </div>
  );
}
