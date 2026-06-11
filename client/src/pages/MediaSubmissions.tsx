import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Link } from "wouter";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Sidebar } from "@/components/Sidebar";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Megaphone, Loader2, Calendar, ExternalLink, Star, ShieldAlert } from "lucide-react";
import type { ChapterNews, MediaDestination, MediaStatus } from "@shared/schema";
import {
  MEDIA_STATUSES,
  MEDIA_STATUS_LABELS,
  MEDIA_DESTINATION_LABELS,
} from "@shared/schema";

type MediaSubmission = ChapterNews & { chapterName: string; districtId: number | null };

const STATUS_BADGE: Record<MediaStatus, string> = {
  pending: "bg-amber-100 text-amber-700 hover:bg-amber-100",
  approved: "bg-blue-100 text-blue-700 hover:bg-blue-100",
  published: "bg-emerald-100 text-emerald-700 hover:bg-emerald-100",
  declined: "bg-rose-100 text-rose-700 hover:bg-rose-100",
};

function formatEventDate(value: string | null): string | null {
  if (!value) return null;
  const parts = value.split("-");
  if (parts.length !== 3) return value;
  const [y, m, d] = parts.map(Number);
  if (!y || !m || !d) return value;
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function SubmissionCard({ item }: { item: MediaSubmission }) {
  const { toast } = useToast();
  const [status, setStatus] = useState<MediaStatus>((item.mediaStatus as MediaStatus | null) ?? "pending");
  const [reviewNote, setReviewNote] = useState(item.mediaReviewNote ?? "");
  const eventDate = formatEventDate(item.eventDate);
  const destinations = (item.mediaDestinations as MediaDestination[] | null) ?? [];
  const currentStatus = (item.mediaStatus as MediaStatus | null) ?? "pending";

  const mutation = useMutation({
    mutationFn: async () =>
      apiRequest("PATCH", `/api/media/submissions/${item.id}`, { status, reviewNote }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/media/submissions"] });
      toast({ title: "Review saved", description: "The submission status has been updated." });
    },
    onError: (err: any) => {
      toast({ title: "Could not save", description: err?.message || "Please try again.", variant: "destructive" });
    },
  });

  const dirty = status !== currentStatus || (reviewNote || "") !== (item.mediaReviewNote || "");

  return (
    <Card className="overflow-hidden" data-testid={`card-submission-${item.id}`}>
      <CardContent className="p-5 space-y-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              {item.isFeatured && (
                <Badge className="bg-amber-100 text-amber-700 hover:bg-amber-100 gap-1">
                  <Star className="w-3 h-3 fill-amber-500 text-amber-500" /> Featured
                </Badge>
              )}
              <Badge className={`${STATUS_BADGE[currentStatus]} gap-1`} data-testid={`badge-status-${item.id}`}>
                <Megaphone className="w-3 h-3" /> {MEDIA_STATUS_LABELS[currentStatus]}
              </Badge>
              <h3 className="text-lg font-bold font-display" data-testid={`text-submission-title-${item.id}`}>
                {item.title}
              </h3>
            </div>
            <p className="text-sm text-muted-foreground">
              {item.chapterName}
              {eventDate ? (
                <span className="inline-flex items-center gap-1 ml-2">
                  <Calendar className="w-3.5 h-3.5" /> {eventDate}
                </span>
              ) : null}
            </p>
          </div>
          <Link href={`/chapters/${item.chapterId}`}>
            <Button variant="outline" size="sm" className="gap-1" data-testid={`button-open-chapter-${item.id}`}>
              <ExternalLink className="w-4 h-4" /> Open chapter
            </Button>
          </Link>
        </div>

        {item.imageUrl && (
          <img
            src={item.imageUrl}
            alt={item.title}
            className="w-full max-h-72 object-cover rounded-lg"
            onError={e => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
            data-testid={`img-submission-${item.id}`}
          />
        )}

        <p className="text-sm whitespace-pre-wrap text-slate-700 dark:text-slate-300" data-testid={`text-submission-content-${item.id}`}>
          {item.content}
        </p>

        <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
          <span className="font-medium">Requested for:</span>
          {destinations.length > 0
            ? destinations.map(d => (
                <Badge key={d} variant="secondary" className="text-xs">{MEDIA_DESTINATION_LABELS[d]}</Badge>
              ))
            : <span>—</span>}
        </div>

        <div className="grid gap-3 sm:grid-cols-[200px_1fr] items-start pt-2 border-t">
          <div className="space-y-2">
            <Label>Status</Label>
            <Select value={status} onValueChange={(v) => setStatus(v as MediaStatus)}>
              <SelectTrigger data-testid={`select-status-${item.id}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MEDIA_STATUSES.map(s => (
                  <SelectItem key={s} value={s} data-testid={`option-status-${s}-${item.id}`}>
                    {MEDIA_STATUS_LABELS[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Note to chapter (optional)</Label>
            <Textarea
              value={reviewNote}
              onChange={(e) => setReviewNote(e.target.value)}
              placeholder="Add a note the chapter will see…"
              rows={2}
              data-testid={`textarea-note-${item.id}`}
            />
          </div>
        </div>

        <div className="flex justify-end">
          <Button
            onClick={() => mutation.mutate()}
            disabled={!dirty || mutation.isPending}
            data-testid={`button-save-review-${item.id}`}
          >
            {mutation.isPending ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
            Save review
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export default function MediaSubmissions() {
  const { data: submissions = [], isLoading, isError, error } = useQuery<MediaSubmission[]>({
    queryKey: ["/api/media/submissions"],
    retry: false,
  });

  const denied = isError && /^403/.test((error as Error)?.message || "");

  return (
    <div className="flex min-h-screen bg-slate-50">
      <Sidebar />
      <main className="flex-1 lg:ml-72 p-4 md:p-8">
        <div className="max-w-4xl mx-auto space-y-6">
          <div>
            <h1 className="text-3xl font-display font-bold text-slate-900 flex items-center gap-2" data-testid="text-page-title">
              <Megaphone className="w-7 h-7 text-indigo-500" /> Media Submissions
            </h1>
            <p className="text-slate-500">Chapter Spotlight posts submitted for Fraternity Social Media and the Caduceus magazine.</p>
          </div>

          {denied ? (
            <Card>
              <CardContent className="text-center py-16 text-muted-foreground">
                <ShieldAlert className="w-12 h-12 mx-auto mb-4 text-rose-400" />
                <p className="font-medium text-slate-700">Access denied</p>
                <p className="text-sm">Only fraternity media reviewers can view submissions.</p>
              </CardContent>
            </Card>
          ) : isLoading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="w-8 h-8 animate-spin text-primary" />
            </div>
          ) : submissions.length > 0 ? (
            <div className="space-y-4">
              {submissions.map(item => (
                <SubmissionCard key={item.id} item={item} />
              ))}
            </div>
          ) : (
            <Card>
              <CardContent className="text-center py-16 text-muted-foreground">
                <Megaphone className="w-12 h-12 mx-auto mb-4 opacity-50" />
                <p>No submissions yet.</p>
                <p className="text-sm">Chapter Spotlight posts submitted to fraternity media will appear here.</p>
              </CardContent>
            </Card>
          )}
        </div>
      </main>
    </div>
  );
}
