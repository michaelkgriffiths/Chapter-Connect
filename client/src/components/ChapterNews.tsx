import { useState } from "react";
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
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { Newspaper, Plus, Trash2, Pencil, Star, Calendar, Megaphone } from "lucide-react";
import type { ChapterNews as ChapterNewsItem, MediaDestination, MediaStatus } from "@shared/schema";
import { MEDIA_DESTINATIONS, MEDIA_DESTINATION_LABELS, MEDIA_STATUS_LABELS } from "@shared/schema";

const MEDIA_STATUS_BADGE: Record<MediaStatus, string> = {
  pending: "bg-amber-100 text-amber-700 hover:bg-amber-100",
  approved: "bg-blue-100 text-blue-700 hover:bg-blue-100",
  published: "bg-emerald-100 text-emerald-700 hover:bg-emerald-100",
  declined: "bg-rose-100 text-rose-700 hover:bg-rose-100",
};

interface ChapterNewsProps {
  chapterId: number;
  canManage: boolean;
  currentUserEmail: string | null;
}

interface NewsFormState {
  title: string;
  content: string;
  imageUrl: string;
  eventDate: string;
  isFeatured: boolean;
}

const emptyForm: NewsFormState = {
  title: "",
  content: "",
  imageUrl: "",
  eventDate: "",
  isFeatured: false,
};

function formatEventDate(value: string | null): string | null {
  if (!value) return null;
  const d = new Date(`${value}T00:00:00`);
  if (isNaN(d.getTime())) return value;
  return d.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
}

function NewsDialog({
  chapterId,
  existing,
  trigger,
}: {
  chapterId: number;
  existing?: ChapterNewsItem;
  trigger: React.ReactNode;
}) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<NewsFormState>(
    existing
      ? {
          title: existing.title,
          content: existing.content,
          imageUrl: existing.imageUrl || "",
          eventDate: existing.eventDate || "",
          isFeatured: existing.isFeatured,
        }
      : emptyForm,
  );

  const mutation = useMutation({
    mutationFn: async () => {
      const payload = {
        title: form.title.trim(),
        content: form.content.trim(),
        imageUrl: form.imageUrl.trim() || null,
        eventDate: form.eventDate || null,
        isFeatured: form.isFeatured,
      };
      if (existing) {
        return apiRequest("PATCH", `/api/chapters/${chapterId}/news/${existing.id}`, payload);
      }
      return apiRequest("POST", `/api/chapters/${chapterId}/news`, payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/chapters", chapterId, "news"] });
      toast({ title: existing ? "Spotlight updated" : "Spotlight posted" });
      setOpen(false);
      if (!existing) setForm(emptyForm);
    },
    onError: (err: any) => {
      toast({ title: "Something went wrong", description: err?.message || "Please try again.", variant: "destructive" });
    },
  });

  const canSubmit = form.title.trim().length > 0 && form.content.trim().length > 0;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{existing ? "Edit Spotlight" : "New Spotlight"}</DialogTitle>
          <DialogDescription>
            Share a chapter event or accomplishment. Featured posts appear at the top.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="news-title">Title</Label>
            <Input
              id="news-title"
              value={form.title}
              onChange={e => setForm(p => ({ ...p, title: e.target.value }))}
              placeholder="e.g. Fall Rush Kickoff"
              data-testid="input-news-title"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="news-content">Story</Label>
            <Textarea
              id="news-content"
              value={form.content}
              onChange={e => setForm(p => ({ ...p, content: e.target.value }))}
              placeholder="What happened? Why does it matter?"
              rows={5}
              data-testid="input-news-content"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="news-image">Photo URL (optional)</Label>
            <Input
              id="news-image"
              value={form.imageUrl}
              onChange={e => setForm(p => ({ ...p, imageUrl: e.target.value }))}
              placeholder="https://..."
              data-testid="input-news-image"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="news-date">Event date (optional)</Label>
            <Input
              id="news-date"
              type="date"
              value={form.eventDate}
              onChange={e => setForm(p => ({ ...p, eventDate: e.target.value }))}
              data-testid="input-news-date"
            />
          </div>
          <div className="flex items-center gap-2">
            <Checkbox
              id="news-featured"
              checked={form.isFeatured}
              onCheckedChange={v => setForm(p => ({ ...p, isFeatured: !!v }))}
              data-testid="checkbox-news-featured"
            />
            <Label htmlFor="news-featured" className="cursor-pointer">Feature this post (pin to top)</Label>
          </div>
        </div>
        <DialogFooter>
          <Button
            onClick={() => mutation.mutate()}
            disabled={!canSubmit || mutation.isPending}
            data-testid="button-save-news"
          >
            {mutation.isPending ? "Saving..." : existing ? "Save changes" : "Post spotlight"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SubmitMediaDialog({
  chapterId,
  item,
  trigger,
}: {
  chapterId: number;
  item: ChapterNewsItem;
  trigger: React.ReactNode;
}) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<MediaDestination[]>(
    (item.mediaDestinations as MediaDestination[] | null) ?? [],
  );

  const toggle = (dest: MediaDestination, on: boolean) => {
    setSelected(prev => (on ? Array.from(new Set([...prev, dest])) : prev.filter(d => d !== dest)));
  };

  const mutation = useMutation({
    mutationFn: async () =>
      apiRequest("POST", `/api/chapters/${chapterId}/news/${item.id}/submit-media`, { destinations: selected }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/chapters", chapterId, "news"] });
      queryClient.invalidateQueries({ queryKey: ["/api/media/submissions"] });
      toast({ title: "Sent to fraternity media", description: "A reviewer will take it from here." });
      setOpen(false);
    },
    onError: (err: any) => {
      toast({ title: "Could not submit", description: err?.message || "Please try again.", variant: "destructive" });
    },
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Submit to Fraternity Media</DialogTitle>
          <DialogDescription>
            Send this spotlight to the fraternity's media team. Choose where it should be considered.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-2">
          {MEDIA_DESTINATIONS.map(dest => (
            <div key={dest} className="flex items-center gap-2">
              <Checkbox
                id={`media-dest-${item.id}-${dest}`}
                checked={selected.includes(dest)}
                onCheckedChange={v => toggle(dest, !!v)}
                data-testid={`checkbox-media-dest-${dest}-${item.id}`}
              />
              <Label htmlFor={`media-dest-${item.id}-${dest}`} className="cursor-pointer">
                {MEDIA_DESTINATION_LABELS[dest]}
              </Label>
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button
            onClick={() => mutation.mutate()}
            disabled={selected.length === 0 || mutation.isPending}
            data-testid={`button-confirm-submit-media-${item.id}`}
          >
            {mutation.isPending ? "Submitting..." : "Submit"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NewsCard({
  item,
  chapterId,
  canEdit,
}: {
  item: ChapterNewsItem;
  chapterId: number;
  canEdit: boolean;
}) {
  const { toast } = useToast();
  const eventDate = formatEventDate(item.eventDate);
  const mediaStatus = (item.mediaStatus as MediaStatus | null) ?? null;
  const mediaDestinations = (item.mediaDestinations as MediaDestination[] | null) ?? [];

  const deleteMutation = useMutation({
    mutationFn: async () => apiRequest("DELETE", `/api/chapters/${chapterId}/news/${item.id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/chapters", chapterId, "news"] });
      toast({ title: "Spotlight removed" });
    },
    onError: (err: any) => {
      toast({ title: "Could not delete", description: err?.message || "Please try again.", variant: "destructive" });
    },
  });

  return (
    <Card className="overflow-hidden" data-testid={`card-news-${item.id}`}>
      {item.imageUrl && (
        <img
          src={item.imageUrl}
          alt={item.title}
          className="w-full max-h-72 object-cover"
          onError={e => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
          data-testid={`img-news-${item.id}`}
        />
      )}
      <CardContent className="p-5 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              {item.isFeatured && (
                <Badge className="bg-amber-100 text-amber-700 hover:bg-amber-100 gap-1">
                  <Star className="w-3 h-3 fill-amber-500 text-amber-500" /> Featured
                </Badge>
              )}
              {item.submittedForMedia && mediaStatus && (
                <Badge
                  className={`${MEDIA_STATUS_BADGE[mediaStatus]} gap-1`}
                  data-testid={`badge-media-status-${item.id}`}
                >
                  <Megaphone className="w-3 h-3" /> Media: {MEDIA_STATUS_LABELS[mediaStatus]}
                </Badge>
              )}
              <h4 className="text-lg font-bold font-display" data-testid={`text-news-title-${item.id}`}>{item.title}</h4>
            </div>
            {eventDate && (
              <p className="text-sm text-muted-foreground flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5" /> {eventDate}
              </p>
            )}
          </div>
          {canEdit && (
            <div className="flex items-center gap-1 flex-shrink-0">
              <NewsDialog
                chapterId={chapterId}
                existing={item}
                trigger={
                  <Button variant="ghost" size="icon" data-testid={`button-edit-news-${item.id}`}>
                    <Pencil className="w-4 h-4" />
                  </Button>
                }
              />
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="ghost" size="icon" data-testid={`button-delete-news-${item.id}`}>
                    <Trash2 className="w-4 h-4 text-red-500" />
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Delete this spotlight?</AlertDialogTitle>
                    <AlertDialogDescription>This cannot be undone.</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={() => deleteMutation.mutate()} data-testid={`button-confirm-delete-news-${item.id}`}>
                      Delete
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          )}
        </div>
        <p className="text-sm whitespace-pre-wrap text-slate-700 dark:text-slate-300" data-testid={`text-news-content-${item.id}`}>
          {item.content}
        </p>
        {item.submittedForMedia && mediaDestinations.length > 0 && (
          <p className="text-xs text-muted-foreground" data-testid={`text-media-destinations-${item.id}`}>
            Submitted to: {mediaDestinations.map(d => MEDIA_DESTINATION_LABELS[d]).join(", ")}
            {item.mediaReviewNote ? ` — “${item.mediaReviewNote}”` : ""}
          </p>
        )}
        {canEdit && (
          <SubmitMediaDialog
            chapterId={chapterId}
            item={item}
            trigger={
              <Button variant="outline" size="sm" className="gap-1" data-testid={`button-submit-media-${item.id}`}>
                <Megaphone className="w-4 h-4" />
                {item.submittedForMedia ? "Update media submission" : "Submit to Fraternity Media"}
              </Button>
            }
          />
        )}
      </CardContent>
    </Card>
  );
}

export default function ChapterNews({ chapterId, canManage, currentUserEmail }: ChapterNewsProps) {
  const { data: news = [], isLoading } = useQuery<ChapterNewsItem[]>({
    queryKey: ["/api/chapters", chapterId, "news"],
  });

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center gap-4 flex-wrap">
        <div>
          <h3 className="text-xl font-bold font-display flex items-center gap-2">
            <Newspaper className="w-5 h-5 text-indigo-600" /> Chapter Spotlight
          </h3>
          <p className="text-sm text-muted-foreground">Highlights of what the chapter is up to right now.</p>
        </div>
        {canManage && (
          <NewsDialog
            chapterId={chapterId}
            trigger={
              <Button data-testid="button-new-news">
                <Plus className="w-4 h-4 mr-2" /> New Spotlight
              </Button>
            }
          />
        )}
      </div>

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {[0, 1].map(i => (
            <div key={i} className="h-48 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
          ))}
        </div>
      ) : news.length === 0 ? (
        <Card>
          <CardContent className="p-10 text-center text-muted-foreground">
            <Newspaper className="w-10 h-10 mx-auto mb-3 opacity-40" />
            <p>No spotlights yet.</p>
            {canManage && <p className="text-sm mt-1">Post your first one to start building the chapter profile.</p>}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {news.map(item => {
            const isAuthor = !!currentUserEmail && item.createdBy === currentUserEmail;
            return (
              <NewsCard key={item.id} item={item} chapterId={chapterId} canEdit={canManage || isAuthor} />
            );
          })}
        </div>
      )}
    </div>
  );
}
