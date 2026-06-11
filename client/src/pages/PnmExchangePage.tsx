import { useEffect, useMemo, useState } from "react";
import { useRoute, useLocation } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, UserCheck, Download, Mail, Phone, ArrowLeft } from "lucide-react";

interface ExchangeInfo {
  member: { id: number; name: string; email: string | null; phone: string | null };
  chapter: { id: number; name: string };
}

function buildVCard(name: string, email: string | null, phone: string | null, org: string) {
  const [first, ...rest] = name.trim().split(/\s+/);
  const last = rest.join(" ");
  const lines = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `FN:${name}`,
    `N:${last};${first};;;`,
    `ORG:Kappa Sigma - ${org}`,
  ];
  if (email) lines.push(`EMAIL;TYPE=INTERNET:${email}`);
  if (phone) lines.push(`TEL;TYPE=CELL:${phone}`);
  lines.push("END:VCARD");
  return lines.join("\r\n");
}

export default function PnmExchangePage() {
  const [, memberParams] = useRoute<{ chapterId: string; memberId: string }>("/pnm-exchange/:chapterId/:memberId");
  const [, officerParams] = useRoute<{ chapterId: string; officerId: string }>("/pnm-exchange/o/:chapterId/:officerId");
  const isOfficerMode = !!officerParams;
  const params = officerParams ?? memberParams;
  const [, navigate] = useLocation();
  const chapterId = params ? parseInt(params.chapterId) : NaN;
  const refId = params
    ? parseInt(isOfficerMode ? (officerParams as any).officerId : (memberParams as any).memberId)
    : NaN;
  const apiBase = isOfficerMode ? "/api/pnm-exchange-officer" : "/api/pnm-exchange";

  const [form, setForm] = useState({ name: "", email: "", phone: "" });
  const [submittedReferrer, setSubmittedReferrer] = useState<{ name: string; email: string | null; phone: string | null } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: info, isLoading, error } = useQuery<ExchangeInfo>({
    queryKey: [apiBase, chapterId, refId],
    queryFn: async () => {
      const res = await fetch(`${apiBase}/${chapterId}/${refId}`);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || "Invalid link");
      const data = await res.json();
      // Normalize officer-mode response (`officer` field) into the member shape.
      return { member: data.member ?? data.officer, chapter: data.chapter } as ExchangeInfo;
    },
    enabled: Number.isFinite(chapterId) && Number.isFinite(refId),
    retry: false,
  });

  const submit = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `${apiBase}/${chapterId}/${refId}`, {
        name: form.name.trim(),
        email: form.email.trim() || undefined,
        phone: form.phone.trim() || undefined,
      });
      return res.json();
    },
    onSuccess: (data) => {
      setSubmittedReferrer(data.referrer);
      setErrorMsg(null);
    },
    onError: (e: any) => setErrorMsg(e?.message || "Submission failed"),
  });

  const vcardUrl = useMemo(() => {
    const ref = submittedReferrer ?? info?.member;
    if (!ref || !info) return null;
    const card = buildVCard(ref.name, ref.email, ref.phone, info.chapter.name);
    return `data:text/vcard;charset=utf-8,${encodeURIComponent(card)}`;
  }, [submittedReferrer, info]);

  useEffect(() => {
    document.title = info ? `Exchange Contact · ${info.chapter.name}` : "PNM Contact Exchange";
  }, [info]);

  if (Number.isNaN(chapterId) || Number.isNaN(refId)) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-gradient-to-b from-[#1a5632] to-[#0f3d22]">
        <Card className="max-w-md w-full">
          <CardHeader><CardTitle>Invalid Link</CardTitle></CardHeader>
          <CardContent>This contact exchange link isn't valid.</CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-b from-[#1a5632] to-[#0f3d22]">
      <Card className="max-w-md w-full" data-testid="card-pnm-exchange">
        {isLoading ? (
          <CardContent className="py-16 flex flex-col items-center gap-3 text-muted-foreground">
            <Loader2 className="w-6 h-6 animate-spin" />
            <span className="text-sm">Loading…</span>
          </CardContent>
        ) : error || !info ? (
          <>
            <CardHeader>
              <CardTitle className="text-rose-600">Link Not Valid</CardTitle>
              <CardDescription>{(error as any)?.message || "We couldn't find that member."}</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">
                Ask the brother to open a fresh QR code and try again.
              </p>
            </CardContent>
          </>
        ) : submittedReferrer ? (
          <>
            <CardHeader className="text-center">
              <div className="mx-auto w-12 h-12 rounded-full bg-emerald-100 dark:bg-emerald-900 flex items-center justify-center mb-2">
                <UserCheck className="w-7 h-7 text-emerald-700 dark:text-emerald-300" />
              </div>
              <CardTitle data-testid="text-pnm-success">You're on the list!</CardTitle>
              <CardDescription>
                {info.chapter.name} now has your info. Save {submittedReferrer.name}'s contact below to stay in touch.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-lg border p-4 space-y-2">
                <p className="font-semibold" data-testid="text-referrer-name">{submittedReferrer.name}</p>
                {submittedReferrer.email && (
                  <a href={`mailto:${submittedReferrer.email}`} className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
                    <Mail className="w-4 h-4" />
                    {submittedReferrer.email}
                  </a>
                )}
                {submittedReferrer.phone && (
                  <a href={`tel:${submittedReferrer.phone.replace(/\D/g, "")}`} className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
                    <Phone className="w-4 h-4" />
                    {submittedReferrer.phone}
                  </a>
                )}
              </div>
              {vcardUrl && (
                <a href={vcardUrl} download={`${submittedReferrer.name.replace(/\s+/g, "_")}.vcf`} className="block">
                  <Button className="w-full bg-[#1a5632] hover:bg-[#0f3d22]" data-testid="button-download-vcard">
                    <Download className="w-4 h-4 mr-2" />
                    Save to Contacts
                  </Button>
                </a>
              )}
              <p className="text-xs text-center text-muted-foreground">
                Tap "Save to Contacts" to add {submittedReferrer.name} to your phone.
              </p>
            </CardContent>
          </>
        ) : (
          <>
            <CardHeader>
              <p className="text-xs uppercase tracking-wider text-muted-foreground">Kappa Sigma · {info.chapter.name}</p>
              <CardTitle data-testid="text-referrer-greeting">Exchange contact with {info.member.name}</CardTitle>
              <CardDescription>
                Add your info below. {info.member.name.split(/\s+/)[0]} will get your contact, and you'll be added to {info.chapter.name}'s prospect list. You'll get their contact back on the next screen.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  setErrorMsg(null);
                  if (!form.name.trim()) return setErrorMsg("Please enter your name");
                  if (!form.email.trim() && !form.phone.trim()) return setErrorMsg("Please enter an email or phone number");
                  submit.mutate();
                }}
              >
                <div className="space-y-1.5">
                  <Label htmlFor="pnm-name">Your name</Label>
                  <Input
                    id="pnm-name"
                    value={form.name}
                    onChange={(e) => setForm(f => ({ ...f, name: e.target.value }))}
                    placeholder="First Last"
                    autoComplete="name"
                    required
                    data-testid="input-pnm-name"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pnm-email">Email</Label>
                  <Input
                    id="pnm-email"
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm(f => ({ ...f, email: e.target.value }))}
                    placeholder="you@school.edu"
                    autoComplete="email"
                    data-testid="input-pnm-email"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pnm-phone">Phone</Label>
                  <Input
                    id="pnm-phone"
                    type="tel"
                    value={form.phone}
                    onChange={(e) => setForm(f => ({ ...f, phone: e.target.value }))}
                    placeholder="(555) 123-4567"
                    autoComplete="tel"
                    data-testid="input-pnm-phone"
                  />
                </div>
                {errorMsg && (
                  <p className="text-sm text-rose-600" data-testid="text-pnm-error">{errorMsg}</p>
                )}
                <Button
                  type="submit"
                  className="w-full bg-[#1a5632] hover:bg-[#0f3d22]"
                  disabled={submit.isPending}
                  data-testid="button-pnm-submit"
                >
                  {submit.isPending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                  Share & Continue
                </Button>
                <p className="text-[11px] text-center text-muted-foreground pt-1">
                  By submitting, you agree the chapter may contact you about Kappa Sigma.
                </p>
              </form>
            </CardContent>
          </>
        )}
      </Card>
    </div>
  );
}
