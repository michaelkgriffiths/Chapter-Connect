import { useState } from "react";
import { Sidebar } from "@/components/Sidebar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { useDistrict } from "@/contexts/DistrictContext";
import { useDistrictSettings } from "@/hooks/use-district";
import { Megaphone, CalendarDays, ListChecks, Trash2, Plus, ShieldAlert } from "lucide-react";
import type { Announcement, MonthlyPriority } from "@shared/schema";

export default function AdminPage() {
  const { user } = useAuth();
  const isSystemAdmin = (user as any)?.isSystemAdmin === true;
  const userAllTypes: string[] = ((user as any)?.allTypes as string[]) || [];
  const userAllRoles: string[] = ((user as any)?.allRoles as string[]) || [];
  const isSEC = userAllTypes.includes("sec");
  const isCommissioner = userAllRoles.includes("COMM") || userAllTypes.includes("commissioner");
  const canAccessAdmin = isSEC || isCommissioner || isSystemAdmin;

  if (!canAccessAdmin) {
    return (
      <div className="flex min-h-screen bg-background">
        <Sidebar />
        <main className="flex-1 md:ml-64 p-4 sm:p-6 lg:p-8">
          <div className="max-w-md mx-auto mt-20 text-center space-y-4">
            <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto">
              <ShieldAlert className="w-8 h-8 text-red-600" />
            </div>
            <h1 className="text-2xl font-bold">Access Restricted</h1>
            <p className="text-muted-foreground">
              The Admin area is available to SEC, staff, and commissioners only.
            </p>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-background">
      <Sidebar />
      <main className="flex-1 md:ml-64 p-4 sm:p-6 lg:p-8 space-y-6">
        <div>
          <h1 className="text-3xl font-display font-bold" data-testid="text-admin-title">Admin</h1>
          <p className="text-muted-foreground mt-1">
            Manage fraternity-wide announcements, the Fraternity Calendar, and Monthly Priorities.
          </p>
        </div>

        <Tabs defaultValue="announcements" className="w-full">
          <TabsList>
            <TabsTrigger value="announcements" data-testid="tab-admin-announcements">
              <Megaphone className="w-4 h-4 mr-2" /> Announcements
            </TabsTrigger>
            <TabsTrigger value="calendar" data-testid="tab-admin-calendar">
              <CalendarDays className="w-4 h-4 mr-2" /> Fraternity Calendar
            </TabsTrigger>
            <TabsTrigger value="priorities" data-testid="tab-admin-priorities">
              <ListChecks className="w-4 h-4 mr-2" /> Monthly Priorities
            </TabsTrigger>
          </TabsList>

          <TabsContent value="announcements" className="mt-4">
            <GlobalAnnouncements />
          </TabsContent>
          <TabsContent value="calendar" className="mt-4">
            <FraternityCalendarTab canCreate={isSEC || isSystemAdmin} />
          </TabsContent>
          <TabsContent value="priorities" className="mt-4">
            <MonthlyPrioritiesAdmin />
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}

function GlobalAnnouncements() {
  const { toast } = useToast();
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");

  const { data: all = [], isLoading } = useQuery<Announcement[]>({
    queryKey: ["/api/announcements"],
  });
  const globalAnnouncements = all.filter((a) => a.isGlobal);

  const createMutation = useMutation({
    mutationFn: async () => {
      return apiRequest("POST", "/api/announcements", {
        title,
        content,
        isGlobal: true,
        districtId: null,
        chapterId: null,
        volunteerGroup: null,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/announcements"] });
      setTitle("");
      setContent("");
      toast({ title: "Announcement posted", description: "It is now visible to every district and chapter." });
    },
    onError: (err: any) => {
      toast({ title: "Could not post announcement", description: err?.message || "Please try again.", variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => apiRequest("DELETE", `/api/announcements/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/announcements"] });
      toast({ title: "Announcement deleted" });
    },
    onError: (err: any) => {
      toast({ title: "Could not delete", description: err?.message || "Please try again.", variant: "destructive" });
    },
  });

  const canSubmit = title.trim().length > 0 && content.trim().length > 0 && !createMutation.isPending;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>New Fraternity-wide Announcement</CardTitle>
          <CardDescription>This posts to every district and chapter at once.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="ann-title">Title</Label>
            <Input
              id="ann-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. National Convention Registration Open"
              data-testid="input-announcement-title"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="ann-content">Message</Label>
            <Textarea
              id="ann-content"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Write the announcement..."
              rows={5}
              data-testid="input-announcement-content"
            />
          </div>
          <Button
            onClick={() => createMutation.mutate()}
            disabled={!canSubmit}
            data-testid="button-post-announcement"
          >
            <Plus className="w-4 h-4 mr-2" /> Post to All Districts
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Posted Fraternity-wide Announcements</CardTitle>
          <CardDescription>These show up across the whole fraternity.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {isLoading ? (
            <p className="text-sm text-muted-foreground">Loading...</p>
          ) : globalAnnouncements.length === 0 ? (
            <p className="text-sm text-muted-foreground" data-testid="text-no-global-announcements">
              No fraternity-wide announcements yet.
            </p>
          ) : (
            globalAnnouncements.map((a) => (
              <div
                key={a.id}
                className="flex items-start justify-between gap-3 rounded-lg border p-3"
                data-testid={`row-announcement-${a.id}`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="font-semibold truncate" data-testid={`text-announcement-title-${a.id}`}>{a.title}</p>
                    <Badge variant="secondary">Fraternity-wide</Badge>
                  </div>
                  <p className="text-sm text-muted-foreground whitespace-pre-wrap break-words">{a.content}</p>
                </div>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="ghost" size="icon" className="text-destructive shrink-0" data-testid={`button-delete-announcement-${a.id}`}>
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Delete this announcement?</AlertDialogTitle>
                      <AlertDialogDescription>
                        It will be removed from every district and chapter. This cannot be undone.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction onClick={() => deleteMutation.mutate(a.id)}>Delete</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function FraternityCalendarTab({ canCreate }: { canCreate: boolean }) {
  const { toast } = useToast();
  const { currentDistrict } = useDistrict();
  const { data: portalSettings } = useDistrictSettings();
  // District-scope events sync to googleCalendarId (the SEC/Fraternity calendar) on the
  // backend, so embed that same calendar here; fall back to the portal calendar id.
  const fraternityCalendarId = ((portalSettings as any)?.googleCalendarId || (portalSettings as any)?.portalCalendarId) as string | undefined;
  const embedUrl = fraternityCalendarId
    ? `https://calendar.google.com/calendar/embed?src=${encodeURIComponent(fraternityCalendarId)}&ctz=America%2FNew_York`
    : "https://calendar.google.com/calendar/embed?src=en.usa%23holiday%40group.v.calendar.google.com&ctz=America%2FNew_York";

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [allDay, setAllDay] = useState(false);

  const createMutation = useMutation({
    mutationFn: async () => {
      const startStr = allDay && startDate.length === 10 ? `${startDate}T00:00` : startDate;
      const endRaw = endDate || startDate;
      const endStr = allDay && endRaw.length === 10 ? `${endRaw}T23:59` : endRaw;
      return apiRequest("POST", "/api/events", {
        title,
        description: description || null,
        startDate: startStr,
        endDate: endStr,
        allDay,
        scope: "district",
        chapterId: null,
        districtId: currentDistrict?.id ?? null,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/events"] });
      setTitle("");
      setDescription("");
      setStartDate("");
      setEndDate("");
      setAllDay(false);
      toast({ title: "Fraternity event added", description: "It will sync to the Fraternity Calendar." });
    },
    onError: (err: any) => {
      toast({ title: "Could not add event", description: err?.message || "Please try again.", variant: "destructive" });
    },
  });

  const canSubmit = title.trim().length > 0 && startDate.length > 0 && !createMutation.isPending;

  return (
    <div className="space-y-6">
      {canCreate && (
        <Card>
          <CardHeader>
            <CardTitle>Add a Fraternity Event</CardTitle>
            <CardDescription>Adds an event to the fraternity-wide calendar.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="event-title">Title</Label>
                <Input id="event-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Event name" data-testid="input-event-title" />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="event-desc">Description</Label>
                <Textarea id="event-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} data-testid="input-event-description" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="event-start">{allDay ? "Start Date" : "Start"}</Label>
                <Input id="event-start" type={allDay ? "date" : "datetime-local"} value={allDay ? startDate.slice(0, 10) : startDate} onChange={(e) => setStartDate(e.target.value)} data-testid="input-event-start" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="event-end">{allDay ? "End Date (optional)" : "End"}</Label>
                <Input id="event-end" type={allDay ? "date" : "datetime-local"} value={allDay ? endDate.slice(0, 10) : endDate} onChange={(e) => setEndDate(e.target.value)} data-testid="input-event-end" />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Switch id="event-allday" checked={allDay} onCheckedChange={setAllDay} data-testid="switch-event-allday" />
              <Label htmlFor="event-allday">All day event</Label>
            </div>
            <Button onClick={() => createMutation.mutate()} disabled={!canSubmit} data-testid="button-add-fraternity-event">
              <Plus className="w-4 h-4 mr-2" /> Add Event
            </Button>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Fraternity Calendar</CardTitle>
          <CardDescription>The shared fraternity-wide calendar.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-hidden rounded-lg border">
            <iframe
              src={embedUrl}
              className="w-full"
              style={{ height: 600, border: 0 }}
              title="Fraternity Calendar"
              data-testid="iframe-fraternity-calendar"
            />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function MonthlyPrioritiesAdmin() {
  const { toast } = useToast();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [monthLabel, setMonthLabel] = useState("");

  const { data: priorities = [], isLoading } = useQuery<MonthlyPriority[]>({
    queryKey: ["/api/monthly-priorities"],
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      return apiRequest("POST", "/api/monthly-priorities", {
        title,
        description: description || null,
        monthLabel: monthLabel || null,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/monthly-priorities"] });
      setTitle("");
      setDescription("");
      setMonthLabel("");
      toast({ title: "Priority added" });
    },
    onError: (err: any) => {
      toast({ title: "Could not add priority", description: err?.message || "Please try again.", variant: "destructive" });
    },
  });

  const toggleMutation = useMutation({
    mutationFn: async ({ id, isActive }: { id: number; isActive: boolean }) =>
      apiRequest("PATCH", `/api/monthly-priorities/${id}`, { isActive }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/monthly-priorities"] }),
    onError: (err: any) => {
      toast({ title: "Could not update", description: err?.message || "Please try again.", variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => apiRequest("DELETE", `/api/monthly-priorities/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/monthly-priorities"] });
      toast({ title: "Priority deleted" });
    },
    onError: (err: any) => {
      toast({ title: "Could not delete", description: err?.message || "Please try again.", variant: "destructive" });
    },
  });

  const canSubmit = title.trim().length > 0 && !createMutation.isPending;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>New Monthly Priority</CardTitle>
          <CardDescription>Monthly reminders shown to everyone on the home page.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="pri-title">Title</Label>
            <Input id="pri-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Submit FACE report" data-testid="input-priority-title" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="pri-month">Month (optional)</Label>
            <Input id="pri-month" value={monthLabel} onChange={(e) => setMonthLabel(e.target.value)} placeholder="e.g. June 2026" data-testid="input-priority-month" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="pri-desc">Details (optional)</Label>
            <Textarea id="pri-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={4} data-testid="input-priority-description" />
          </div>
          <Button onClick={() => createMutation.mutate()} disabled={!canSubmit} data-testid="button-add-priority">
            <Plus className="w-4 h-4 mr-2" /> Add Priority
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Current Priorities</CardTitle>
          <CardDescription>Toggle off to hide from the home page without deleting.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {isLoading ? (
            <p className="text-sm text-muted-foreground">Loading...</p>
          ) : priorities.length === 0 ? (
            <p className="text-sm text-muted-foreground" data-testid="text-no-priorities">No priorities yet.</p>
          ) : (
            priorities.map((p) => (
              <div key={p.id} className="flex items-start justify-between gap-3 rounded-lg border p-3" data-testid={`row-priority-${p.id}`}>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="font-semibold" data-testid={`text-priority-title-${p.id}`}>{p.title}</p>
                    {p.monthLabel && <Badge variant="outline">{p.monthLabel}</Badge>}
                    {!p.isActive && <Badge variant="secondary">Hidden</Badge>}
                  </div>
                  {p.description && <p className="text-sm text-muted-foreground whitespace-pre-wrap break-words">{p.description}</p>}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Switch
                    checked={!!p.isActive}
                    onCheckedChange={(checked) => toggleMutation.mutate({ id: p.id, isActive: checked })}
                    data-testid={`switch-priority-${p.id}`}
                  />
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="ghost" size="icon" className="text-destructive" data-testid={`button-delete-priority-${p.id}`}>
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Delete this priority?</AlertDialogTitle>
                        <AlertDialogDescription>This cannot be undone.</AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={() => deleteMutation.mutate(p.id)}>Delete</AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
