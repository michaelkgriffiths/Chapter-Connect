import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Sidebar } from "@/components/Sidebar";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogClose, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest } from "@/lib/queryClient";
import {
  Star,
  Users,
  Briefcase,
  Plus,
  Mail,
  ExternalLink,
  MapPin,
  Building2,
  GraduationCap,
  Clock,
  CheckCircle2,
  XCircle,
  Pencil,
  Trash2,
  Search,
  Loader2,
} from "lucide-react";
import { SiLinkedin } from "react-icons/si";
import type { AlumniSpotlight, MentorProfile, JobPost } from "@shared/schema";

export default function JobBoard() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const isAdmin = (user as any)?.isSystemAdmin === true;

  const [activeTab, setActiveTab] = useState("spotlights");
  const [spotlightDialog, setSpotlightDialog] = useState(false);
  const [mentorDialog, setMentorDialog] = useState(false);
  const [jobDialog, setJobDialog] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const [spotlightForm, setSpotlightForm] = useState({ name: "", bio: "", company: "", jobTitle: "", graduationYear: "", chapterName: "", linkedInUrl: "", photoUrl: "" });
  const [mentorForm, setMentorForm] = useState({ name: "", bio: "", company: "", jobTitle: "", graduationYear: "", chapterName: "", contactEmail: "", linkedInUrl: "", photoUrl: "", availability: "", expertiseAreas: "" });
  const [jobForm, setJobForm] = useState({ title: "", company: "", location: "", description: "", employmentType: "full-time", applicationUrl: "", contactEmail: "", salaryRange: "" });

  const { data: spotlights = [], isLoading: loadingSpotlights } = useQuery<AlumniSpotlight[]>({
    queryKey: ["/api/job-board/spotlights", isAdmin ? "all" : "approved"],
    queryFn: async () => {
      const res = await fetch(`/api/job-board/spotlights${isAdmin ? "?all=true" : ""}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch spotlights");
      return res.json();
    },
  });

  const { data: mentors = [], isLoading: loadingMentors } = useQuery<MentorProfile[]>({
    queryKey: ["/api/job-board/mentors", isAdmin ? "all" : "approved"],
    queryFn: async () => {
      const res = await fetch(`/api/job-board/mentors${isAdmin ? "?all=true" : ""}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch mentors");
      return res.json();
    },
  });

  const { data: jobs = [], isLoading: loadingJobs } = useQuery<JobPost[]>({
    queryKey: ["/api/job-board/jobs", isAdmin ? "all" : "approved"],
    queryFn: async () => {
      const res = await fetch(`/api/job-board/jobs${isAdmin ? "?all=true" : ""}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch jobs");
      return res.json();
    },
  });

  const createSpotlightMutation = useMutation({
    mutationFn: (data: any) => apiRequest("POST", "/api/job-board/spotlights", data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/job-board/spotlights"] });
      setSpotlightDialog(false);
      setSpotlightForm({ name: "", bio: "", company: "", jobTitle: "", graduationYear: "", chapterName: "", linkedInUrl: "", photoUrl: "" });
      toast({ title: isAdmin ? "Spotlight added" : "Spotlight submitted for review" });
    },
    onError: () => toast({ title: "Failed to submit spotlight", variant: "destructive" }),
  });

  const createMentorMutation = useMutation({
    mutationFn: (data: any) => apiRequest("POST", "/api/job-board/mentors", data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/job-board/mentors"] });
      setMentorDialog(false);
      setMentorForm({ name: "", bio: "", company: "", jobTitle: "", graduationYear: "", chapterName: "", contactEmail: "", linkedInUrl: "", photoUrl: "", availability: "", expertiseAreas: "" });
      toast({ title: isAdmin ? "Mentor profile added" : "Mentor profile submitted for review" });
    },
    onError: () => toast({ title: "Failed to submit mentor profile", variant: "destructive" }),
  });

  const createJobMutation = useMutation({
    mutationFn: (data: any) => apiRequest("POST", "/api/job-board/jobs", data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/job-board/jobs"] });
      setJobDialog(false);
      setJobForm({ title: "", company: "", location: "", description: "", employmentType: "full-time", applicationUrl: "", contactEmail: "", salaryRange: "" });
      toast({ title: isAdmin ? "Job posted" : "Job submitted for review" });
    },
    onError: () => toast({ title: "Failed to submit job post", variant: "destructive" }),
  });

  const approveMutation = useMutation({
    mutationFn: ({ type, id }: { type: string; id: number }) =>
      apiRequest("PATCH", `/api/job-board/${type}/${id}`, { isApproved: true }),
    onSuccess: (_, { type }) => {
      queryClient.invalidateQueries({ queryKey: [`/api/job-board/${type}`] });
      toast({ title: "Approved" });
    },
    onError: () => toast({ title: "Failed to approve", variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: ({ type, id }: { type: string; id: number }) =>
      apiRequest("DELETE", `/api/job-board/${type}/${id}`),
    onSuccess: (_, { type }) => {
      queryClient.invalidateQueries({ queryKey: [`/api/job-board/${type}`] });
      toast({ title: "Deleted" });
    },
    onError: () => toast({ title: "Failed to delete", variant: "destructive" }),
  });

  const getInitials = (name: string) => name.split(" ").map(n => n[0]).join("").substring(0, 2).toUpperCase();

  const filteredSpotlights = spotlights.filter(s =>
    !searchQuery || s.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    s.company?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    s.chapterName?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const filteredMentors = mentors.filter(m =>
    !searchQuery || m.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    m.company?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    m.expertiseAreas?.some(a => a.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  const filteredJobs = jobs.filter(j =>
    !searchQuery || j.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
    j.company.toLowerCase().includes(searchQuery.toLowerCase()) ||
    j.location?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const employmentTypeLabels: Record<string, string> = {
    "full-time": "Full-Time",
    "part-time": "Part-Time",
    "internship": "Internship",
    "contract": "Contract",
    "freelance": "Freelance",
  };

  return (
    <div className="flex min-h-screen bg-background">
      <Sidebar />
      <main className="flex-1 md:ml-64 p-4 md:p-8 space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-display font-bold text-foreground" data-testid="text-job-board-title">
              Job Board & Alumni Network
            </h1>
            <p className="text-muted-foreground mt-1">
              Connect with alumni, find mentors, and explore career opportunities
            </p>
          </div>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 justify-between">
            <TabsList className="bg-white border border-slate-200 p-1 rounded-xl shadow-sm h-auto flex-wrap">
              <TabsTrigger value="spotlights" className="data-[state=active]:bg-amber-500 data-[state=active]:text-white rounded-lg gap-1.5" data-testid="tab-spotlights">
                <Star className="w-4 h-4" /> Alumni Spotlights
              </TabsTrigger>
              <TabsTrigger value="mentors" className="data-[state=active]:bg-emerald-600 data-[state=active]:text-white rounded-lg gap-1.5" data-testid="tab-mentors">
                <Users className="w-4 h-4" /> Mentors
              </TabsTrigger>
              <TabsTrigger value="jobs" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white rounded-lg gap-1.5" data-testid="tab-jobs">
                <Briefcase className="w-4 h-4" /> Job Board
              </TabsTrigger>
            </TabsList>
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                placeholder="Search..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9"
                data-testid="input-search-job-board"
              />
            </div>
          </div>

          {/* Alumni Spotlights Tab */}
          <TabsContent value="spotlights" className="space-y-6">
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <div>
                <h2 className="text-xl font-semibold">Featured Alumni</h2>
                <p className="text-sm text-muted-foreground">Celebrating the achievements of our brothers</p>
              </div>
              <Dialog open={spotlightDialog} onOpenChange={setSpotlightDialog}>
                <DialogTrigger asChild>
                  <Button className="bg-amber-500" data-testid="button-add-spotlight">
                    <Plus className="w-4 h-4 mr-2" /> Nominate Alumni
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
                  <DialogHeader>
                    <DialogTitle>Nominate Alumni for Spotlight</DialogTitle>
                    <DialogDescription>Submit an alumni to be featured. {!isAdmin && "Submissions require admin approval."}</DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4 py-4">
                    <div className="space-y-2">
                      <Label>Full Name *</Label>
                      <Input value={spotlightForm.name} onChange={e => setSpotlightForm(p => ({ ...p, name: e.target.value }))} placeholder="John Smith" data-testid="input-spotlight-name" />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label>Company</Label>
                        <Input value={spotlightForm.company} onChange={e => setSpotlightForm(p => ({ ...p, company: e.target.value }))} placeholder="Acme Corp" data-testid="input-spotlight-company" />
                      </div>
                      <div className="space-y-2">
                        <Label>Job Title</Label>
                        <Input value={spotlightForm.jobTitle} onChange={e => setSpotlightForm(p => ({ ...p, jobTitle: e.target.value }))} placeholder="Software Engineer" data-testid="input-spotlight-job-title" />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label>Graduation Year</Label>
                        <Input value={spotlightForm.graduationYear} onChange={e => setSpotlightForm(p => ({ ...p, graduationYear: e.target.value }))} placeholder="2020" type="number" data-testid="input-spotlight-grad-year" />
                      </div>
                      <div className="space-y-2">
                        <Label>Chapter</Label>
                        <Input value={spotlightForm.chapterName} onChange={e => setSpotlightForm(p => ({ ...p, chapterName: e.target.value }))} placeholder="Epsilon" data-testid="input-spotlight-chapter" />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label>Bio</Label>
                      <Textarea value={spotlightForm.bio} onChange={e => setSpotlightForm(p => ({ ...p, bio: e.target.value }))} placeholder="Tell us about this alumnus..." className="resize-none" data-testid="input-spotlight-bio" />
                    </div>
                    <div className="space-y-2">
                      <Label>Photo URL</Label>
                      <Input value={spotlightForm.photoUrl} onChange={e => setSpotlightForm(p => ({ ...p, photoUrl: e.target.value }))} placeholder="https://..." data-testid="input-spotlight-photo" />
                    </div>
                    <div className="space-y-2">
                      <Label>LinkedIn URL</Label>
                      <Input value={spotlightForm.linkedInUrl} onChange={e => setSpotlightForm(p => ({ ...p, linkedInUrl: e.target.value }))} placeholder="https://linkedin.com/in/..." data-testid="input-spotlight-linkedin" />
                    </div>
                  </div>
                  <DialogFooter>
                    <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
                    <Button
                      onClick={() => createSpotlightMutation.mutate({
                        ...spotlightForm,
                        graduationYear: spotlightForm.graduationYear ? parseInt(spotlightForm.graduationYear) : null,
                      })}
                      disabled={createSpotlightMutation.isPending || !spotlightForm.name.trim()}
                      data-testid="button-submit-spotlight"
                    >
                      {createSpotlightMutation.isPending ? "Submitting..." : "Submit"}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </div>

            {loadingSpotlights ? (
              <div className="flex justify-center py-12"><Loader2 className="w-8 h-8 animate-spin text-muted-foreground" /></div>
            ) : filteredSpotlights.length === 0 ? (
              <Card>
                <CardContent className="py-12">
                  <div className="text-center">
                    <Star className="w-12 h-12 mx-auto mb-4 text-amber-400 opacity-50" />
                    <h3 className="text-lg font-semibold mb-2">No Alumni Spotlights Yet</h3>
                    <p className="text-muted-foreground">Be the first to nominate a distinguished alumnus!</p>
                  </div>
                </CardContent>
              </Card>
            ) : (
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {filteredSpotlights.map(spotlight => (
                  <Card key={spotlight.id} className="overflow-visible" data-testid={`card-spotlight-${spotlight.id}`}>
                    {isAdmin && !spotlight.isApproved && (
                      <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 flex items-center justify-between gap-2 rounded-t-md">
                        <Badge variant="outline" className="text-amber-700 border-amber-300 bg-amber-100 text-xs">Pending Approval</Badge>
                        <div className="flex gap-1">
                          <Button size="icon" variant="ghost" onClick={() => approveMutation.mutate({ type: "spotlights", id: spotlight.id })} data-testid={`button-approve-spotlight-${spotlight.id}`}>
                            <CheckCircle2 className="w-4 h-4 text-green-600" />
                          </Button>
                          <Button size="icon" variant="ghost" onClick={() => { if (confirm("Delete this spotlight?")) deleteMutation.mutate({ type: "spotlights", id: spotlight.id }); }} data-testid={`button-delete-spotlight-${spotlight.id}`}>
                            <Trash2 className="w-4 h-4 text-red-500" />
                          </Button>
                        </div>
                      </div>
                    )}
                    <CardContent className="p-6">
                      <div className="flex items-start gap-4">
                        <Avatar className="w-16 h-16 border-2 border-amber-200">
                          <AvatarImage src={spotlight.photoUrl || undefined} />
                          <AvatarFallback className="bg-amber-100 text-amber-700 text-lg font-bold">{getInitials(spotlight.name)}</AvatarFallback>
                        </Avatar>
                        <div className="flex-1 min-w-0">
                          <h3 className="font-semibold text-lg" data-testid={`text-spotlight-name-${spotlight.id}`}>{spotlight.name}</h3>
                          {spotlight.jobTitle && <p className="text-sm text-muted-foreground">{spotlight.jobTitle}</p>}
                          {spotlight.company && (
                            <div className="flex items-center gap-1 text-sm text-muted-foreground mt-0.5">
                              <Building2 className="w-3 h-3" /> {spotlight.company}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2 mt-3">
                        {spotlight.chapterName && (
                          <Badge variant="secondary" className="text-xs">
                            <GraduationCap className="w-3 h-3 mr-1" /> {spotlight.chapterName}
                          </Badge>
                        )}
                        {spotlight.graduationYear && (
                          <Badge variant="secondary" className="text-xs">Class of {spotlight.graduationYear}</Badge>
                        )}
                      </div>
                      {spotlight.bio && <p className="text-sm text-muted-foreground mt-3 line-clamp-3">{spotlight.bio}</p>}
                      {spotlight.linkedInUrl && (
                        <a href={spotlight.linkedInUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm text-blue-600 hover:text-blue-800 mt-3">
                          <SiLinkedin className="w-4 h-4" /> View LinkedIn
                        </a>
                      )}
                      {isAdmin && spotlight.isApproved && (
                        <div className="flex justify-end mt-3 pt-3 border-t">
                          <Button size="icon" variant="ghost" onClick={() => { if (confirm("Delete this spotlight?")) deleteMutation.mutate({ type: "spotlights", id: spotlight.id }); }} data-testid={`button-delete-approved-spotlight-${spotlight.id}`}>
                            <Trash2 className="w-4 h-4 text-muted-foreground" />
                          </Button>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </TabsContent>

          {/* Mentors Tab */}
          <TabsContent value="mentors" className="space-y-6">
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <div>
                <h2 className="text-xl font-semibold">Available Mentors</h2>
                <p className="text-sm text-muted-foreground">Connect with experienced alumni for guidance and support</p>
              </div>
              <Dialog open={mentorDialog} onOpenChange={setMentorDialog}>
                <DialogTrigger asChild>
                  <Button className="bg-emerald-600" data-testid="button-add-mentor">
                    <Plus className="w-4 h-4 mr-2" /> Offer to Mentor
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
                  <DialogHeader>
                    <DialogTitle>Offer to Mentor</DialogTitle>
                    <DialogDescription>Share your expertise and help guide the next generation. {!isAdmin && "Submissions require admin approval."}</DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4 py-4">
                    <div className="space-y-2">
                      <Label>Full Name *</Label>
                      <Input value={mentorForm.name} onChange={e => setMentorForm(p => ({ ...p, name: e.target.value }))} placeholder="John Smith" data-testid="input-mentor-name" />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label>Company</Label>
                        <Input value={mentorForm.company} onChange={e => setMentorForm(p => ({ ...p, company: e.target.value }))} placeholder="Acme Corp" data-testid="input-mentor-company" />
                      </div>
                      <div className="space-y-2">
                        <Label>Job Title</Label>
                        <Input value={mentorForm.jobTitle} onChange={e => setMentorForm(p => ({ ...p, jobTitle: e.target.value }))} placeholder="Senior Engineer" data-testid="input-mentor-job-title" />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label>Graduation Year</Label>
                        <Input value={mentorForm.graduationYear} onChange={e => setMentorForm(p => ({ ...p, graduationYear: e.target.value }))} placeholder="2018" type="number" data-testid="input-mentor-grad-year" />
                      </div>
                      <div className="space-y-2">
                        <Label>Chapter</Label>
                        <Input value={mentorForm.chapterName} onChange={e => setMentorForm(p => ({ ...p, chapterName: e.target.value }))} placeholder="Epsilon" data-testid="input-mentor-chapter" />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label>Contact Email *</Label>
                      <Input value={mentorForm.contactEmail} onChange={e => setMentorForm(p => ({ ...p, contactEmail: e.target.value }))} placeholder="mentor@example.com" type="email" data-testid="input-mentor-email" />
                    </div>
                    <div className="space-y-2">
                      <Label>Areas of Expertise</Label>
                      <Input value={mentorForm.expertiseAreas} onChange={e => setMentorForm(p => ({ ...p, expertiseAreas: e.target.value }))} placeholder="Engineering, Finance, Marketing (comma-separated)" data-testid="input-mentor-expertise" />
                    </div>
                    <div className="space-y-2">
                      <Label>Availability</Label>
                      <Input value={mentorForm.availability} onChange={e => setMentorForm(p => ({ ...p, availability: e.target.value }))} placeholder="e.g., Weekday evenings, 2 hrs/month" data-testid="input-mentor-availability" />
                    </div>
                    <div className="space-y-2">
                      <Label>Bio</Label>
                      <Textarea value={mentorForm.bio} onChange={e => setMentorForm(p => ({ ...p, bio: e.target.value }))} placeholder="Tell us about your background and what you can offer..." className="resize-none" data-testid="input-mentor-bio" />
                    </div>
                    <div className="space-y-2">
                      <Label>Photo URL</Label>
                      <Input value={mentorForm.photoUrl} onChange={e => setMentorForm(p => ({ ...p, photoUrl: e.target.value }))} placeholder="https://..." data-testid="input-mentor-photo" />
                    </div>
                    <div className="space-y-2">
                      <Label>LinkedIn URL</Label>
                      <Input value={mentorForm.linkedInUrl} onChange={e => setMentorForm(p => ({ ...p, linkedInUrl: e.target.value }))} placeholder="https://linkedin.com/in/..." data-testid="input-mentor-linkedin" />
                    </div>
                  </div>
                  <DialogFooter>
                    <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
                    <Button
                      onClick={() => createMentorMutation.mutate({
                        ...mentorForm,
                        graduationYear: mentorForm.graduationYear ? parseInt(mentorForm.graduationYear) : null,
                        expertiseAreas: mentorForm.expertiseAreas ? mentorForm.expertiseAreas.split(",").map(s => s.trim()).filter(Boolean) : [],
                      })}
                      disabled={createMentorMutation.isPending || !mentorForm.name.trim() || !mentorForm.contactEmail.trim()}
                      data-testid="button-submit-mentor"
                    >
                      {createMentorMutation.isPending ? "Submitting..." : "Submit"}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </div>

            {loadingMentors ? (
              <div className="flex justify-center py-12"><Loader2 className="w-8 h-8 animate-spin text-muted-foreground" /></div>
            ) : filteredMentors.length === 0 ? (
              <Card>
                <CardContent className="py-12">
                  <div className="text-center">
                    <Users className="w-12 h-12 mx-auto mb-4 text-emerald-400 opacity-50" />
                    <h3 className="text-lg font-semibold mb-2">No Mentors Available Yet</h3>
                    <p className="text-muted-foreground">Be the first to offer mentorship to our undergraduates!</p>
                  </div>
                </CardContent>
              </Card>
            ) : (
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {filteredMentors.map(mentor => (
                  <Card key={mentor.id} className="overflow-visible" data-testid={`card-mentor-${mentor.id}`}>
                    {isAdmin && !mentor.isApproved && (
                      <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 flex items-center justify-between gap-2 rounded-t-md">
                        <Badge variant="outline" className="text-amber-700 border-amber-300 bg-amber-100 text-xs">Pending Approval</Badge>
                        <div className="flex gap-1">
                          <Button size="icon" variant="ghost" onClick={() => approveMutation.mutate({ type: "mentors", id: mentor.id })} data-testid={`button-approve-mentor-${mentor.id}`}>
                            <CheckCircle2 className="w-4 h-4 text-green-600" />
                          </Button>
                          <Button size="icon" variant="ghost" onClick={() => { if (confirm("Delete this mentor?")) deleteMutation.mutate({ type: "mentors", id: mentor.id }); }} data-testid={`button-delete-mentor-${mentor.id}`}>
                            <Trash2 className="w-4 h-4 text-red-500" />
                          </Button>
                        </div>
                      </div>
                    )}
                    <CardContent className="p-6">
                      <div className="flex items-start gap-4">
                        <Avatar className="w-16 h-16 border-2 border-emerald-200">
                          <AvatarImage src={mentor.photoUrl || undefined} />
                          <AvatarFallback className="bg-emerald-100 text-emerald-700 text-lg font-bold">{getInitials(mentor.name)}</AvatarFallback>
                        </Avatar>
                        <div className="flex-1 min-w-0">
                          <h3 className="font-semibold text-lg" data-testid={`text-mentor-name-${mentor.id}`}>{mentor.name}</h3>
                          {mentor.jobTitle && <p className="text-sm text-muted-foreground">{mentor.jobTitle}</p>}
                          {mentor.company && (
                            <div className="flex items-center gap-1 text-sm text-muted-foreground mt-0.5">
                              <Building2 className="w-3 h-3" /> {mentor.company}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2 mt-3">
                        {mentor.chapterName && (
                          <Badge variant="secondary" className="text-xs">
                            <GraduationCap className="w-3 h-3 mr-1" /> {mentor.chapterName}
                          </Badge>
                        )}
                        {mentor.graduationYear && (
                          <Badge variant="secondary" className="text-xs">Class of {mentor.graduationYear}</Badge>
                        )}
                        {mentor.availability && (
                          <Badge variant="outline" className="text-xs">
                            <Clock className="w-3 h-3 mr-1" /> {mentor.availability}
                          </Badge>
                        )}
                      </div>
                      {mentor.expertiseAreas && mentor.expertiseAreas.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mt-3">
                          {mentor.expertiseAreas.map((area, i) => (
                            <Badge key={i} variant="outline" className="text-xs bg-emerald-50 text-emerald-700 border-emerald-200">{area}</Badge>
                          ))}
                        </div>
                      )}
                      {mentor.bio && <p className="text-sm text-muted-foreground mt-3 line-clamp-3">{mentor.bio}</p>}
                      <div className="flex items-center gap-2 mt-4 flex-wrap">
                        {mentor.contactEmail && (
                          <a href={`mailto:${mentor.contactEmail}?subject=Mentorship%20Request%20-%20Kappa%20Sigma`}>
                            <Button size="sm" variant="outline" data-testid={`button-contact-mentor-${mentor.id}`}>
                              <Mail className="w-3 h-3 mr-1.5" /> Request Mentorship
                            </Button>
                          </a>
                        )}
                        {mentor.linkedInUrl && (
                          <a href={mentor.linkedInUrl} target="_blank" rel="noopener noreferrer">
                            <Button size="sm" variant="ghost"><SiLinkedin className="w-3 h-3 mr-1.5" /> LinkedIn</Button>
                          </a>
                        )}
                      </div>
                      {isAdmin && mentor.isApproved && (
                        <div className="flex justify-end mt-3 pt-3 border-t">
                          <Button size="icon" variant="ghost" onClick={() => { if (confirm("Delete this mentor?")) deleteMutation.mutate({ type: "mentors", id: mentor.id }); }} data-testid={`button-delete-approved-mentor-${mentor.id}`}>
                            <Trash2 className="w-4 h-4 text-muted-foreground" />
                          </Button>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </TabsContent>

          {/* Jobs Tab */}
          <TabsContent value="jobs" className="space-y-6">
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <div>
                <h2 className="text-xl font-semibold">Job Opportunities</h2>
                <p className="text-sm text-muted-foreground">Career opportunities shared by brothers for brothers</p>
              </div>
              <Dialog open={jobDialog} onOpenChange={setJobDialog}>
                <DialogTrigger asChild>
                  <Button className="bg-blue-600" data-testid="button-add-job">
                    <Plus className="w-4 h-4 mr-2" /> Post a Job
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
                  <DialogHeader>
                    <DialogTitle>Post a Job</DialogTitle>
                    <DialogDescription>Share a career opportunity with the brotherhood. {!isAdmin && "Submissions require admin approval."}</DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4 py-4">
                    <div className="space-y-2">
                      <Label>Job Title *</Label>
                      <Input value={jobForm.title} onChange={e => setJobForm(p => ({ ...p, title: e.target.value }))} placeholder="Software Engineer" data-testid="input-job-title" />
                    </div>
                    <div className="space-y-2">
                      <Label>Company *</Label>
                      <Input value={jobForm.company} onChange={e => setJobForm(p => ({ ...p, company: e.target.value }))} placeholder="Acme Corp" data-testid="input-job-company" />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label>Location</Label>
                        <Input value={jobForm.location} onChange={e => setJobForm(p => ({ ...p, location: e.target.value }))} placeholder="New York, NY / Remote" data-testid="input-job-location" />
                      </div>
                      <div className="space-y-2">
                        <Label>Employment Type</Label>
                        <Select value={jobForm.employmentType} onValueChange={v => setJobForm(p => ({ ...p, employmentType: v }))}>
                          <SelectTrigger data-testid="select-job-type"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="full-time">Full-Time</SelectItem>
                            <SelectItem value="part-time">Part-Time</SelectItem>
                            <SelectItem value="internship">Internship</SelectItem>
                            <SelectItem value="contract">Contract</SelectItem>
                            <SelectItem value="freelance">Freelance</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label>Salary Range</Label>
                      <Input value={jobForm.salaryRange} onChange={e => setJobForm(p => ({ ...p, salaryRange: e.target.value }))} placeholder="$60,000 - $80,000" data-testid="input-job-salary" />
                    </div>
                    <div className="space-y-2">
                      <Label>Description</Label>
                      <Textarea value={jobForm.description} onChange={e => setJobForm(p => ({ ...p, description: e.target.value }))} placeholder="Describe the role, responsibilities, and requirements..." className="resize-none min-h-[100px]" data-testid="input-job-description" />
                    </div>
                    <div className="space-y-2">
                      <Label>Application URL</Label>
                      <Input value={jobForm.applicationUrl} onChange={e => setJobForm(p => ({ ...p, applicationUrl: e.target.value }))} placeholder="https://company.com/careers/apply" data-testid="input-job-url" />
                    </div>
                    <div className="space-y-2">
                      <Label>Contact Email</Label>
                      <Input value={jobForm.contactEmail} onChange={e => setJobForm(p => ({ ...p, contactEmail: e.target.value }))} placeholder="hiring@company.com" type="email" data-testid="input-job-contact-email" />
                    </div>
                  </div>
                  <DialogFooter>
                    <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
                    <Button
                      onClick={() => createJobMutation.mutate(jobForm)}
                      disabled={createJobMutation.isPending || !jobForm.title.trim() || !jobForm.company.trim()}
                      data-testid="button-submit-job"
                    >
                      {createJobMutation.isPending ? "Posting..." : "Post Job"}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </div>

            {loadingJobs ? (
              <div className="flex justify-center py-12"><Loader2 className="w-8 h-8 animate-spin text-muted-foreground" /></div>
            ) : filteredJobs.length === 0 ? (
              <Card>
                <CardContent className="py-12">
                  <div className="text-center">
                    <Briefcase className="w-12 h-12 mx-auto mb-4 text-blue-400 opacity-50" />
                    <h3 className="text-lg font-semibold mb-2">No Job Postings Yet</h3>
                    <p className="text-muted-foreground">Post a job opportunity to help brothers find careers!</p>
                  </div>
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-4">
                {filteredJobs.map(job => (
                  <Card key={job.id} data-testid={`card-job-${job.id}`}>
                    {isAdmin && !job.isApproved && (
                      <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 flex items-center justify-between gap-2 rounded-t-md">
                        <Badge variant="outline" className="text-amber-700 border-amber-300 bg-amber-100 text-xs">Pending Approval</Badge>
                        <div className="flex gap-1">
                          <Button size="icon" variant="ghost" onClick={() => approveMutation.mutate({ type: "jobs", id: job.id })} data-testid={`button-approve-job-${job.id}`}>
                            <CheckCircle2 className="w-4 h-4 text-green-600" />
                          </Button>
                          <Button size="icon" variant="ghost" onClick={() => { if (confirm("Delete this job posting?")) deleteMutation.mutate({ type: "jobs", id: job.id }); }} data-testid={`button-delete-job-${job.id}`}>
                            <Trash2 className="w-4 h-4 text-red-500" />
                          </Button>
                        </div>
                      </div>
                    )}
                    <CardContent className="p-6">
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-start gap-3">
                            <div className="w-12 h-12 rounded-md bg-blue-100 flex items-center justify-center flex-shrink-0">
                              <Briefcase className="w-6 h-6 text-blue-600" />
                            </div>
                            <div className="min-w-0">
                              <h3 className="font-semibold text-lg" data-testid={`text-job-title-${job.id}`}>{job.title}</h3>
                              <div className="flex items-center gap-1 text-sm text-muted-foreground">
                                <Building2 className="w-3 h-3" /> {job.company}
                              </div>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-2 mt-3">
                            {job.location && (
                              <Badge variant="secondary" className="text-xs">
                                <MapPin className="w-3 h-3 mr-1" /> {job.location}
                              </Badge>
                            )}
                            <Badge variant="outline" className="text-xs bg-blue-50 text-blue-700 border-blue-200">
                              {employmentTypeLabels[job.employmentType] || job.employmentType}
                            </Badge>
                            {job.salaryRange && (
                              <Badge variant="secondary" className="text-xs">{job.salaryRange}</Badge>
                            )}
                          </div>
                          {job.description && <p className="text-sm text-muted-foreground mt-3 line-clamp-3">{job.description}</p>}
                        </div>
                        <div className="flex flex-col gap-2 flex-shrink-0">
                          {job.applicationUrl && (
                            <a href={job.applicationUrl} target="_blank" rel="noopener noreferrer">
                              <Button size="sm" className="bg-blue-600 w-full" data-testid={`button-apply-job-${job.id}`}>
                                <ExternalLink className="w-3 h-3 mr-1.5" /> Apply Now
                              </Button>
                            </a>
                          )}
                          {job.contactEmail && (
                            <a href={`mailto:${job.contactEmail}?subject=Application%20-%20${encodeURIComponent(job.title)}`}>
                              <Button size="sm" variant="outline" className="w-full" data-testid={`button-email-job-${job.id}`}>
                                <Mail className="w-3 h-3 mr-1.5" /> Email
                              </Button>
                            </a>
                          )}
                          {isAdmin && job.isApproved && (
                            <Button size="icon" variant="ghost" className="self-end" onClick={() => { if (confirm("Delete this job posting?")) deleteMutation.mutate({ type: "jobs", id: job.id }); }} data-testid={`button-delete-approved-job-${job.id}`}>
                              <Trash2 className="w-4 h-4 text-muted-foreground" />
                            </Button>
                          )}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
