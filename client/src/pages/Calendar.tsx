import { Sidebar } from "@/components/Sidebar";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogClose } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar as CalendarComponent } from "@/components/ui/calendar";
import { useToast } from "@/hooks/use-toast";
import { Calendar as CalendarIcon, Plus, Pencil, Trash2, Building2, Crown, Clock, MapPin } from "lucide-react";
import { useDistrict, useDistrictSettings } from "@/hooks/use-district";
import { useChapters } from "@/hooks/use-chapters";
import { useEvents, useCreateEvent, useUpdateEvent, useDeleteEvent } from "@/hooks/use-events";
import { useAuth } from "@/hooks/use-auth";
import { useOfficerPositions } from "@/hooks/use-officer-positions";
import { useState, useMemo } from "react";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import type { Event, Chapter } from "@shared/schema";

interface CalendarProps {
  view?: "fraternity" | "district";
}

export default function Calendar({ view = "fraternity" }: CalendarProps) {
  const { data: district } = useDistrict();
  const { data: portalSettings } = useDistrictSettings();
  const { data: chapters = [] } = useChapters();
  const { user: authUser } = useAuth();
  const { data: officerPositions = [] } = useOfficerPositions();
  const { toast } = useToast();

  const districtName = district?.name || "District";

  // Fraternity (portal) calendar comes from districtSettings.portalCalendarId;
  // District calendar comes from the current district's embed URL.
  const fraternityCalendarId = (portalSettings as any)?.portalCalendarId as string | undefined;
  const fraternityCalendarUrl = fraternityCalendarId
    ? `https://calendar.google.com/calendar/embed?src=${encodeURIComponent(fraternityCalendarId)}&ctz=America%2FNew_York`
    : "https://calendar.google.com/calendar/embed?src=en.usa%23holiday%40group.v.calendar.google.com&ctz=America%2FNew_York";
  const districtCalendarUrl = district?.googleCalendarEmbedUrl
    || (district?.googleCalendarId
      ? `https://calendar.google.com/calendar/embed?src=${encodeURIComponent(district.googleCalendarId)}&ctz=America%2FNew_York`
      : "https://calendar.google.com/calendar/embed?src=en.usa%23holiday%40group.v.calendar.google.com&ctz=America%2FNew_York");

  const isDistrictView = view === "district";
  const pageTitle = isDistrictView ? `${districtName} Calendar` : "Fraternity Calendar";
  const pageSubtitle = isDistrictView
    ? `Events and schedule for ${districtName}`
    : "Master schedule for all chapters and fraternity events";
  const embedCalendarUrl = isDistrictView ? districtCalendarUrl : fraternityCalendarUrl;

  const userAllRoles = (authUser as any)?.allRoles || [(authUser as any)?.officerRole].filter(Boolean);
  const userAllTypes = (authUser as any)?.allTypes || [(authUser as any)?.officerType].filter(Boolean);
  const userChapterId = (authUser as any)?.chapterId || null;
  const isSystemAdmin = (authUser as any)?.isSystemAdmin || false;
  
  // Get chapter officer roles from database positions
  const chapterOfficerRoles = officerPositions.filter(p => p.type === "chapter" && p.isActive).map(p => p.code);
  // Get SEC officer roles from database positions
  const secOfficerRoles = officerPositions.filter(p => p.type === "sec" && p.isActive).map(p => p.code);
  
  // Permission checks
  // Fraternity Calendar events can only be added by SEC officers, Staff, or System Administrator
  const isSECOfficer = userAllTypes.includes("sec") || userAllRoles.some((r: string) => secOfficerRoles.includes(r));
  const canManageDistrictEvents = isSystemAdmin || isSECOfficer;
  const canManageChapterEvents = userChapterId && userAllRoles.some((r: string) => chapterOfficerRoles.includes(r));

  // Filters
  const [showDistrictEvents, setShowDistrictEvents] = useState(true);
  const [showAllChapters, setShowAllChapters] = useState(true);
  const [selectedChapterIds, setSelectedChapterIds] = useState<number[]>([]);

  // Build filter object for API
  // Returns null when both toggles are off (show nothing), undefined for all events
  const filters = useMemo(() => {
    // Both off with no specific chapters = show nothing
    if (!showDistrictEvents && !showAllChapters && selectedChapterIds.length === 0) {
      return { scope: "none" as const }; // Special case: show no events
    }
    if (showDistrictEvents && showAllChapters) {
      return undefined; // Get all events
    }
    if (showDistrictEvents && !showAllChapters && selectedChapterIds.length === 0) {
      return { scope: "district" };
    }
    if (!showDistrictEvents && showAllChapters) {
      return { scope: "chapter", chapterIds: chapters.map(c => c.id) };
    }
    if (!showDistrictEvents && !showAllChapters && selectedChapterIds.length > 0) {
      return { scope: "chapter", chapterIds: selectedChapterIds };
    }
    if (showDistrictEvents && !showAllChapters && selectedChapterIds.length > 0) {
      return { chapterIds: selectedChapterIds }; // District + selected chapters
    }
    return undefined;
  }, [showDistrictEvents, showAllChapters, selectedChapterIds, chapters]);

  // Skip API call when showing nothing
  const shouldFetchEvents = filters?.scope !== "none";

  const { data: events = [], isLoading: isLoadingEvents } = useEvents(
    shouldFetchEvents ? filters : undefined, 
    shouldFetchEvents
  );
  const { mutateAsync: createEvent, isPending: isCreating } = useCreateEvent();
  const { mutateAsync: updateEvent, isPending: isUpdating } = useUpdateEvent();
  const { mutateAsync: deleteEvent, isPending: isDeleting } = useDeleteEvent();

  // Dialog state
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<Event | null>(null);
  const [eventForm, setEventForm] = useState({
    title: "",
    description: "",
    startDate: null as Date | null,
    endDate: null as Date | null,
    startTime: "09:00",
    endTime: "10:00",
    allDay: false,
    scope: "chapter" as "district" | "chapter",
    chapterId: userChapterId || 0,
  });

  const resetForm = () => {
    setEventForm({
      title: "",
      description: "",
      startDate: null,
      endDate: null,
      startTime: "09:00",
      endTime: "10:00",
      allDay: false,
      scope: "chapter", // Fraternity events are added from SEC section
      chapterId: userChapterId || 0,
    });
  };

  const handleOpenAddDialog = () => {
    resetForm();
    setEditingEvent(null);
    setIsAddDialogOpen(true);
  };

  const handleOpenEditDialog = (event: Event) => {
    setEditingEvent(event);
    const start = new Date(event.startDate);
    const end = new Date(event.endDate);
    setEventForm({
      title: event.title,
      description: event.description || "",
      startDate: start,
      endDate: end,
      startTime: format(start, "HH:mm"),
      endTime: format(end, "HH:mm"),
      allDay: event.allDay || false,
      scope: event.scope as "district" | "chapter",
      chapterId: event.chapterId || 0,
    });
    setIsAddDialogOpen(true);
  };

  const combineDateAndTime = (date: Date | null, time: string): Date | null => {
    if (!date) return null;
    const [hours, minutes] = time.split(":").map(Number);
    const combined = new Date(date);
    combined.setHours(hours, minutes, 0, 0);
    return combined;
  };

  const handleSaveEvent = async () => {
    if (!eventForm.title || !eventForm.startDate || (!eventForm.allDay && !eventForm.endDate)) {
      toast({ title: "Error", description: "Please fill in all required fields.", variant: "destructive" });
      return;
    }

    const startDateTime = eventForm.allDay 
      ? eventForm.startDate 
      : combineDateAndTime(eventForm.startDate, eventForm.startTime);
    const endDateTime = eventForm.allDay 
      ? (eventForm.endDate || eventForm.startDate)
      : combineDateAndTime(eventForm.endDate, eventForm.endTime);

    if (!startDateTime || !endDateTime) {
      toast({ title: "Error", description: "Invalid date/time selection.", variant: "destructive" });
      return;
    }

    try {
      const eventData = {
        title: eventForm.title,
        description: eventForm.description || null,
        startDate: startDateTime,
        endDate: endDateTime,
        allDay: eventForm.allDay,
        scope: eventForm.scope,
        chapterId: eventForm.scope === "district" ? null : eventForm.chapterId,
      };

      if (editingEvent) {
        await updateEvent({ id: editingEvent.id, ...eventData });
        toast({ title: "Updated", description: "Event updated successfully." });
      } else {
        await createEvent(eventData);
        toast({ title: "Created", description: "Event created successfully." });
      }
      setIsAddDialogOpen(false);
      resetForm();
      setEditingEvent(null);
    } catch (err: any) {
      toast({ 
        title: "Error", 
        description: err?.message || "Failed to save event. Check your permissions.", 
        variant: "destructive" 
      });
    }
  };

  const handleDeleteEvent = async (event: Event) => {
    try {
      await deleteEvent(event.id);
      toast({ title: "Deleted", description: "Event deleted successfully." });
    } catch (err: any) {
      toast({ 
        title: "Error", 
        description: err?.message || "Failed to delete event. Check your permissions.", 
        variant: "destructive" 
      });
    }
  };

  const toggleChapterFilter = (chapterId: number) => {
    setSelectedChapterIds(prev => 
      prev.includes(chapterId) 
        ? prev.filter(id => id !== chapterId)
        : [...prev, chapterId]
    );
  };

  const getChapterName = (chapterId: number | null) => {
    if (!chapterId) return districtName;
    const chapter = chapters.find(c => c.id === chapterId);
    return chapter?.name || "Unknown Chapter";
  };

  const canEditEvent = (event: Event) => {
    if (event.scope === "district") {
      return canManageDistrictEvents;
    }
    return event.chapterId === userChapterId && canManageChapterEvents;
  };

  // Group events by date
  const groupedEvents = useMemo(() => {
    const groups: Record<string, Event[]> = {};
    events.forEach(event => {
      const dateKey = format(new Date(event.startDate), "yyyy-MM-dd");
      if (!groups[dateKey]) {
        groups[dateKey] = [];
      }
      groups[dateKey].push(event);
    });
    return Object.entries(groups).sort(([a], [b]) => a.localeCompare(b));
  }, [events]);

  return (
    <div className="flex min-h-screen bg-slate-50/50 dark:bg-slate-900">
      <Sidebar />
      
      <main className="flex-1 md:ml-64 p-4 md:p-8 space-y-6">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-4">
            <div className="p-3 bg-indigo-100 dark:bg-indigo-900 rounded-xl text-indigo-600 dark:text-indigo-300">
              <CalendarIcon className="w-8 h-8" />
            </div>
            <div>
              <h1 className="text-3xl font-display font-bold text-slate-900 dark:text-white" data-testid="text-calendar-title">
                {pageTitle}
              </h1>
              <p className="text-slate-500 dark:text-slate-400">
                {pageSubtitle}
              </p>
            </div>
          </div>
          
          {canManageChapterEvents && (
            <Button onClick={handleOpenAddDialog} data-testid="button-add-event">
              <Plus className="w-4 h-4 mr-2" />
              Add Chapter Event
            </Button>
          )}
        </div>

        <Tabs defaultValue="embedded" className="w-full">
          <TabsList className="mb-4">
            <TabsTrigger value="embedded" data-testid="tab-embedded">Calendar View</TabsTrigger>
            <TabsTrigger value="events" data-testid="tab-events">Event List</TabsTrigger>
          </TabsList>

          <TabsContent value="events" className="space-y-6">
            {/* Filters */}
            <Card className="border-0 shadow-md">
              <CardHeader className="pb-3">
                <CardTitle className="text-lg">Filter Events</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-wrap gap-6">
                  <div className="flex items-center gap-2">
                    <Checkbox 
                      id="show-district" 
                      checked={showDistrictEvents}
                      onCheckedChange={(checked) => setShowDistrictEvents(checked === true)}
                      data-testid="checkbox-filter-district"
                    />
                    <Label htmlFor="show-district" className="flex items-center gap-2 cursor-pointer">
                      <Crown className="w-4 h-4 text-amber-600" />
                      {districtName} Events
                    </Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <Checkbox 
                      id="show-all-chapters" 
                      checked={showAllChapters}
                      onCheckedChange={(checked) => {
                        setShowAllChapters(checked === true);
                        if (checked) setSelectedChapterIds([]);
                      }}
                      data-testid="checkbox-filter-all-chapters"
                    />
                    <Label htmlFor="show-all-chapters" className="flex items-center gap-2 cursor-pointer">
                      <Building2 className="w-4 h-4 text-blue-600" />
                      All Chapter Events
                    </Label>
                  </div>
                </div>
                
                {!showAllChapters && (
                  <div className="pt-2 border-t">
                    <Label className="text-sm text-muted-foreground mb-2 block">Select specific chapters:</Label>
                    <div className="flex flex-wrap gap-2">
                      {chapters.map(chapter => (
                        <Badge 
                          key={chapter.id}
                          variant={selectedChapterIds.includes(chapter.id) ? "default" : "outline"}
                          className="cursor-pointer"
                          onClick={() => toggleChapterFilter(chapter.id)}
                          data-testid={`badge-filter-chapter-${chapter.id}`}
                        >
                          {chapter.name}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Event List */}
            {isLoadingEvents ? (
              <Card className="border-0 shadow-md">
                <CardContent className="py-12 text-center text-muted-foreground">
                  Loading events...
                </CardContent>
              </Card>
            ) : events.length === 0 ? (
              <Card className="border-0 shadow-md">
                <CardContent className="py-12 text-center text-muted-foreground">
                  No events found. {canManageChapterEvents && "Click 'Add Chapter Event' to create one."}
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-6">
                {groupedEvents.map(([dateKey, dateEvents]) => (
                  <div key={dateKey}>
                    <h3 className="text-sm font-semibold text-muted-foreground mb-3 uppercase tracking-wide">
                      {format(new Date(dateKey), "EEEE, MMMM d, yyyy")}
                    </h3>
                    <div className="space-y-3">
                      {dateEvents.map(event => (
                        <Card 
                          key={event.id} 
                          className="border-0 shadow-sm hover-elevate"
                          data-testid={`card-event-${event.id}`}
                        >
                          <CardContent className="p-4">
                            <div className="flex items-start justify-between gap-4">
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 mb-1">
                                  <h4 className="font-semibold text-foreground truncate" data-testid={`text-event-title-${event.id}`}>
                                    {event.title}
                                  </h4>
                                  <Badge 
                                    variant={event.scope === "district" ? "default" : "secondary"}
                                    className="shrink-0"
                                  >
                                    {event.scope === "district" ? (
                                      <><Crown className="w-3 h-3 mr-1" />{districtName}</>
                                    ) : (
                                      <><Building2 className="w-3 h-3 mr-1" />{getChapterName(event.chapterId)}</>
                                    )}
                                  </Badge>
                                </div>
                                {event.description && (
                                  <p className="text-sm text-muted-foreground mb-2 line-clamp-2">
                                    {event.description}
                                  </p>
                                )}
                                <div className="flex items-center gap-4 text-xs text-muted-foreground">
                                  <span className="flex items-center gap-1">
                                    <Clock className="w-3 h-3" />
                                    {event.allDay ? "All Day" : (
                                      <>
                                        {format(new Date(event.startDate), "h:mm a")} - {format(new Date(event.endDate), "h:mm a")}
                                      </>
                                    )}
                                  </span>
                                </div>
                              </div>
                              {canEditEvent(event) && (
                                <div className="flex items-center gap-1 shrink-0">
                                  <Button 
                                    size="icon" 
                                    variant="ghost"
                                    onClick={() => handleOpenEditDialog(event)}
                                    data-testid={`button-edit-event-${event.id}`}
                                  >
                                    <Pencil className="w-4 h-4" />
                                  </Button>
                                  <Button 
                                    size="icon" 
                                    variant="ghost"
                                    onClick={() => handleDeleteEvent(event)}
                                    disabled={isDeleting}
                                    data-testid={`button-delete-event-${event.id}`}
                                  >
                                    <Trash2 className="w-4 h-4 text-destructive" />
                                  </Button>
                                </div>
                              )}
                            </div>
                          </CardContent>
                        </Card>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </TabsContent>

          <TabsContent value="embedded">
            <Card className="border-0 shadow-xl shadow-slate-200/50 ring-1 ring-slate-200 dark:ring-slate-700">
              <CardContent className="p-0 overflow-hidden rounded-xl bg-white dark:bg-slate-800 min-h-[700px]">
                <iframe 
                  src={embedCalendarUrl} 
                  style={{ borderWidth: 0 }} 
                  width="100%" 
                  height="700" 
                  frameBorder="0" 
                  scrolling="no"
                  className="w-full h-[700px]"
                  data-testid="iframe-google-calendar"
                ></iframe>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        {/* Add/Edit Event Dialog */}
        <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle data-testid="dialog-event-title">
                {editingEvent ? "Edit Event" : "Add New Event"}
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="event-title">Title *</Label>
                <Input
                  id="event-title"
                  value={eventForm.title}
                  onChange={(e) => setEventForm(prev => ({ ...prev, title: e.target.value }))}
                  placeholder="Event title"
                  data-testid="input-event-title"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="event-description">Description</Label>
                <Textarea
                  id="event-description"
                  value={eventForm.description}
                  onChange={(e) => setEventForm(prev => ({ ...prev, description: e.target.value }))}
                  placeholder="Optional description"
                  rows={3}
                  data-testid="input-event-description"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Start Date *</Label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        className={cn(
                          "w-full justify-start text-left font-normal",
                          !eventForm.startDate && "text-muted-foreground"
                        )}
                        data-testid="button-event-start-date"
                      >
                        <CalendarIcon className="mr-2 h-4 w-4" />
                        {eventForm.startDate ? format(eventForm.startDate, "PPP") : "Pick a date"}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <CalendarComponent
                        mode="single"
                        selected={eventForm.startDate || undefined}
                        onSelect={(date) => setEventForm(prev => ({ ...prev, startDate: date || null }))}
                        initialFocus
                      />
                    </PopoverContent>
                  </Popover>
                </div>
                <div className="space-y-2">
                  <Label>End Date{eventForm.allDay ? " (optional)" : " *"}</Label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        className={cn(
                          "w-full justify-start text-left font-normal",
                          !eventForm.endDate && "text-muted-foreground"
                        )}
                        data-testid="button-event-end-date"
                      >
                        <CalendarIcon className="mr-2 h-4 w-4" />
                        {eventForm.endDate ? format(eventForm.endDate, "PPP") : "Pick a date"}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <CalendarComponent
                        mode="single"
                        selected={eventForm.endDate || undefined}
                        onSelect={(date) => setEventForm(prev => ({ ...prev, endDate: date || null }))}
                        initialFocus
                      />
                    </PopoverContent>
                  </Popover>
                </div>
              </div>

              {!eventForm.allDay && (
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="event-start-time">Start Time</Label>
                    <Input
                      id="event-start-time"
                      type="time"
                      value={eventForm.startTime}
                      onChange={(e) => setEventForm(prev => ({ ...prev, startTime: e.target.value }))}
                      data-testid="input-event-start-time"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="event-end-time">End Time</Label>
                    <Input
                      id="event-end-time"
                      type="time"
                      value={eventForm.endTime}
                      onChange={(e) => setEventForm(prev => ({ ...prev, endTime: e.target.value }))}
                      data-testid="input-event-end-time"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2">
                <Switch
                  id="event-allday"
                  checked={eventForm.allDay}
                  onCheckedChange={(checked) => setEventForm(prev => ({ ...prev, allDay: checked }))}
                  data-testid="switch-event-allday"
                />
                <Label htmlFor="event-allday">All day event</Label>
              </div>

              {/* Note: Fraternity Calendar events can only be added from the SEC section. 
                  This form is for chapter events only. */}
              <input type="hidden" value="chapter" />
              <p className="text-sm text-muted-foreground">
                This will create a chapter event. To add a Fraternity Calendar event, go to SEC &amp; Staff → Events.
              </p>

              {eventForm.scope === "chapter" && canManageChapterEvents && (
                <div className="space-y-2">
                  <Label>Chapter</Label>
                  <Select
                    value={String(eventForm.chapterId)}
                    onValueChange={(value) => setEventForm(prev => ({ ...prev, chapterId: Number(value) }))}
                    disabled
                  >
                    <SelectTrigger data-testid="select-event-chapter">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {userChapterId && (
                        <SelectItem value={String(userChapterId)}>
                          {getChapterName(userChapterId)}
                        </SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">You can only create events for your own chapter.</p>
                </div>
              )}
            </div>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="outline" data-testid="button-cancel-event">Cancel</Button>
              </DialogClose>
              <Button 
                onClick={handleSaveEvent} 
                disabled={isCreating || isUpdating}
                data-testid="button-save-event"
              >
                {editingEvent ? "Update Event" : "Create Event"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </main>
    </div>
  );
}
