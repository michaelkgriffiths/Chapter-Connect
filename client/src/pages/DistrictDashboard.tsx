import { useState } from "react";
import { useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { useAnnouncements, useCreateAnnouncement } from "@/hooks/use-announcements";
import { useAuth } from "@/hooks/use-auth";
import { Sidebar } from "@/components/Sidebar";
import { AnnouncementCard } from "@/components/AnnouncementCard";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogClose } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { Megaphone, Video, Plus, CalendarPlus } from "lucide-react";
import { Link } from "wouter";
import { useChapters } from "@/hooks/use-chapters";
import { useCreateDistrictOfficer } from "@/hooks/use-district-officers";
import { MessagingPanel } from "@/components/MessagingPanel";
import ksCrestHorizontal from "@assets/logos/ks_crest_horizontal_transparent.png";
import type { District, Chapter, DistrictOfficer } from "@shared/schema";

export default function DistrictDashboard() {
  const { id } = useParams<{ id: string }>();
  const districtId = Number(id);
  
  const { data: district, isLoading: isLoadingDistrict } = useQuery<District>({
    queryKey: ["/api/districts", districtId],
    enabled: !!districtId,
  });
  
  const { data: allChapters = [] } = useChapters();
  const chapters = (allChapters as Chapter[]).filter(c => c.districtId === districtId);
  
  const { data: allAnnouncements, isLoading: isLoadingAnnouncements } = useAnnouncements();
  const announcements = allAnnouncements?.filter(a => a.districtId === districtId);
  
  const { data: districtOfficers = [] } = useQuery<DistrictOfficer[]>({
    queryKey: ["/api/district-officers", districtId],
    queryFn: async () => {
      const res = await fetch(`/api/district-officers?districtId=${districtId}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch district officers");
      return res.json();
    },
    enabled: !!districtId,
  });
  
  const { user } = useAuth();
  const { mutateAsync: createAnnouncement } = useCreateAnnouncement();
  const { mutateAsync: createDistrictOfficer, isPending: isCreatingOfficer } = useCreateDistrictOfficer();
  const { toast } = useToast();
  const districtName = district?.name || "District";

  const [isAnnouncementOpen, setIsAnnouncementOpen] = useState(false);
  const [announcementTitle, setAnnouncementTitle] = useState("");
  const [announcementContent, setAnnouncementContent] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  

  const userAllRoles = (user as any)?.allRoles || [user?.officerRole].filter(Boolean);
  const userAllTypes = (user as any)?.allTypes || [user?.officerType].filter(Boolean);
  const isDistrictOfficer = userAllTypes.includes("district") || userAllRoles.includes("DGM") || userAllRoles.includes("ADGM");
  const isDGM = userAllRoles.includes("DGM");

  const handleCreateAnnouncement = async () => {
    if (!announcementTitle.trim() || !announcementContent.trim()) {
      toast({ title: "Error", description: "Please fill in all fields", variant: "destructive" });
      return;
    }
    setIsSubmitting(true);
    try {
      await createAnnouncement({
        title: announcementTitle.trim(),
        content: announcementContent.trim(),
        chapterId: null,
      });
      toast({ title: "Success", description: "District announcement posted!" });
      setIsAnnouncementOpen(false);
      setAnnouncementTitle("");
      setAnnouncementContent("");
    } catch (e) {
      toast({ title: "Error", description: "Failed to post announcement", variant: "destructive" });
    } finally {
      setIsSubmitting(false);
    }
  };


  if (isLoadingDistrict) {
    return (
      <div className="flex min-h-screen bg-background">
        <Sidebar />
        <main className="flex-1 md:ml-64 p-4 md:p-8">
          <Skeleton className="h-64 w-full rounded-3xl" />
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-background">
      <Sidebar />
      
      <main className="flex-1 md:ml-64 p-4 md:p-8 space-y-8">
        {/* Hero Section */}
        <section className="relative overflow-hidden rounded-3xl bg-[#1a5632] text-white p-8 md:p-12 shadow-2xl">
          <div className="absolute top-0 right-0 w-96 h-96 bg-[#2a6642] rounded-full blur-3xl opacity-40 -mr-20 -mt-20"></div>
          <div className="absolute bottom-0 left-0 w-72 h-72 bg-[#0f3d22] rounded-full blur-3xl opacity-40 -ml-20 -mb-20"></div>
          
          <div className="relative z-10 flex flex-col md:flex-row items-center gap-8">
            <div className="flex-shrink-0">
              <img src={ksCrestHorizontal} alt="Kappa Sigma Fraternity" className="w-64 md:w-80 h-auto" />
            </div>
            <div className="flex-1 text-center md:text-left">
              <h1 className="text-4xl md:text-5xl font-display font-bold mb-4 tracking-tight text-white">
                Welcome to the <br/>
                <span className="text-white">
                  {districtName} Portal
                </span>
              </h1>
              <p className="text-white/80 text-lg mb-8 max-w-xl">
                Coordinate activities, manage meetings, and stay connected across all {chapters.length} chapters in this district.
              </p>
              <div className="flex flex-wrap justify-center md:justify-start gap-4">
                {district?.meetingLink && (
                  <a href={district.meetingLink} target="_blank" rel="noopener noreferrer">
                    <Button size="lg" className="bg-indigo-600 hover:bg-indigo-700 text-white border-0 shadow-lg" data-testid="button-join-district-meeting">
                      <Video className="w-4 h-4 mr-2" /> Join {districtName} Meeting
                    </Button>
                  </a>
                )}
                <div className="flex flex-col gap-2">
                  <Link href="/district-calendar">
                    <Button size="lg" variant="outline" className="border-white/30 text-white hover:bg-white/10 w-full" data-testid="button-district-calendar">
                      {districtName} Calendar
                    </Button>
                  </Link>
                  {district?.googleCalendarId && (
                    <a href={`/api/calendar/district/${districtId}/feed.ics`} data-testid="link-district-ical-subscribe">
                      <Button size="lg" variant="outline" className="border-white/30 text-white hover:bg-white/10 w-full">
                        <CalendarPlus className="w-4 h-4 mr-2" /> Subscribe to Calendar
                      </Button>
                    </a>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Tabs */}
        <Tabs defaultValue="announcements" className="space-y-6">
          <TabsList className="bg-white border border-slate-200 p-1 rounded-xl shadow-sm flex-wrap">
            <TabsTrigger value="announcements" className="data-[state=active]:bg-emerald-50 data-[state=active]:text-emerald-600 rounded-lg">Announcements</TabsTrigger>
            <TabsTrigger value="communications" className="data-[state=active]:bg-emerald-50 data-[state=active]:text-emerald-600 rounded-lg">Communications</TabsTrigger>
          </TabsList>

          {/* ANNOUNCEMENTS TAB */}
          <TabsContent value="announcements" className="space-y-6">
            <section>
              <div className="flex items-center justify-between gap-4 mb-6">
                <h2 className="text-2xl font-bold text-foreground font-display">Recent Updates</h2>
                {isDistrictOfficer && (
                  <Dialog open={isAnnouncementOpen} onOpenChange={setIsAnnouncementOpen}>
                    <DialogTrigger asChild>
                      <Button data-testid="button-create-district-announcement">
                        <Plus className="w-4 h-4 mr-2" />
                        Post Announcement
                      </Button>
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle>Post {districtName} Announcement</DialogTitle>
                      </DialogHeader>
                      <div className="space-y-4">
                        <div className="space-y-2">
                          <Label htmlFor="announcement-title">Title</Label>
                          <Input
                            id="announcement-title"
                            value={announcementTitle}
                            onChange={(e) => setAnnouncementTitle(e.target.value)}
                            placeholder="Announcement title..."
                            data-testid="input-announcement-title"
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="announcement-content">Content</Label>
                          <Textarea
                            id="announcement-content"
                            value={announcementContent}
                            onChange={(e) => setAnnouncementContent(e.target.value)}
                            placeholder="Write your announcement..."
                            rows={4}
                            data-testid="input-announcement-content"
                          />
                        </div>
                        <Button
                          onClick={handleCreateAnnouncement}
                          disabled={isSubmitting}
                          className="w-full"
                          data-testid="button-submit-announcement"
                        >
                          {isSubmitting ? "Posting..." : "Post Announcement"}
                        </Button>
                      </div>
                    </DialogContent>
                  </Dialog>
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {isLoadingAnnouncements ? (
                  Array(4).fill(0).map((_, i) => (
                    <div key={i} className="h-48 rounded-xl bg-card border border-border p-6 space-y-4">
                      <Skeleton className="h-6 w-3/4" />
                      <Skeleton className="h-4 w-1/4" />
                      <Skeleton className="h-20 w-full" />
                    </div>
                  ))
                ) : announcements?.length === 0 ? (
                  <div className="col-span-full py-12 text-center bg-card rounded-2xl border border-dashed border-border">
                    <Megaphone className="w-12 h-12 text-muted-foreground mx-auto mb-3" />
                    <h3 className="text-lg font-medium text-foreground">No updates yet</h3>
                    <p className="text-muted-foreground">Check back later for {districtName.toLowerCase()} announcements.</p>
                  </div>
                ) : (
                  announcements?.map((announcement) => {
                    const chapter = chapters?.find(c => c.id === announcement.chapterId);
                    const createdAtStr = typeof announcement.createdAt === 'string' 
                      ? announcement.createdAt 
                      : (announcement.createdAt as Date)?.toISOString() || new Date().toISOString();
                    return (
                      <AnnouncementCard 
                        key={announcement.id}
                        title={announcement.title}
                        content={announcement.content}
                        createdAt={createdAtStr}
                        chapterName={chapter?.name}
                      />
                    );
                  })
                )}
              </div>
            </section>
          </TabsContent>

          {/* COMMUNICATIONS TAB */}
          <TabsContent value="communications" className="space-y-6">
            <MessagingPanel
              recipients={districtOfficers.map(o => ({
                id: o.id,
                name: o.name,
                email: o.email,
                phone: o.phone,
                position: o.position || undefined,
                type: "district" as const,
              }))}
              title={`Message ${districtName} Officers`}
              description={`Send email or in-app message to ${districtName} officers`}
              accentColor="emerald"
            />
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
