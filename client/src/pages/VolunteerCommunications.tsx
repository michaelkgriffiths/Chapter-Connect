import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Sidebar } from "@/components/Sidebar";
import { useAuth } from "@/hooks/use-auth";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useChapters } from "@/hooks/use-chapters";
import { useDistrict } from "@/contexts/DistrictContext";
import { MessageSquare, Send, Users, Mail, ChevronDown, ChevronRight, ArrowLeft } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Link } from "wouter";
import type { Chapter, Officer, DistrictOfficer, District } from "@shared/schema";

const VOLUNTEER_POSITIONS = ["DGM", "ADGM", "AA", "AAA"];

export default function VolunteerCommunications() {
  const { toast } = useToast();
  const { data: chapters = [] } = useChapters();
  const { districts } = useDistrict();
  const { user } = useAuth();
  
  const { data: allDistrictOfficers = [] } = useQuery<DistrictOfficer[]>({
    queryKey: ["/api/district/officers"],
  });
  
  const { data: allChapterOfficers = [] } = useQuery<Officer[]>({
    queryKey: ["/api/officers"],
  });
  
  const [selectedDistrictIds, setSelectedDistrictIds] = useState<number[]>([]);
  const [selectedPositions, setSelectedPositions] = useState<string[]>([]);
  const [selectedRecipients, setSelectedRecipients] = useState<string[]>([]);
  const [subject, setSubject] = useState("");
  const [messageContent, setMessageContent] = useState("");
  const [sendEmail, setSendEmail] = useState(true);
  const [expandedDistricts, setExpandedDistricts] = useState<Set<number>>(new Set());
  
  const volunteerDistrictOfficers = allDistrictOfficers.filter(
    officer => VOLUNTEER_POSITIONS.includes(officer.position)
  );
  
  const volunteerChapterOfficers = allChapterOfficers.filter(
    officer => VOLUNTEER_POSITIONS.includes(officer.position)
  );
  
  const getVolunteersByDistrict = (districtId: number) => {
    const districtVolunteers = volunteerDistrictOfficers.filter(o => o.districtId === districtId);
    const districtChapters = chapters.filter(c => c.districtId === districtId);
    const chapterVolunteers = volunteerChapterOfficers.filter(o => 
      districtChapters.some(c => c.id === o.chapterId)
    );
    return [...districtVolunteers, ...chapterVolunteers];
  };
  
  const filteredVolunteers = (() => {
    let volunteers: (DistrictOfficer | Officer)[] = [];
    
    if (selectedDistrictIds.length === 0) {
      volunteers = [...volunteerDistrictOfficers, ...volunteerChapterOfficers];
    } else {
      selectedDistrictIds.forEach(districtId => {
        volunteers = [...volunteers, ...getVolunteersByDistrict(districtId)];
      });
    }
    
    if (selectedPositions.length > 0) {
      volunteers = volunteers.filter(v => selectedPositions.includes(v.position));
    }
    
    return volunteers;
  })();
  
  const toggleDistrict = (districtId: number) => {
    setSelectedDistrictIds(prev => 
      prev.includes(districtId) 
        ? prev.filter(id => id !== districtId)
        : [...prev, districtId]
    );
  };
  
  const togglePosition = (position: string) => {
    setSelectedPositions(prev =>
      prev.includes(position)
        ? prev.filter(p => p !== position)
        : [...prev, position]
    );
  };
  
  const toggleRecipient = (recipientId: string) => {
    setSelectedRecipients(prev =>
      prev.includes(recipientId)
        ? prev.filter(id => id !== recipientId)
        : [...prev, recipientId]
    );
  };
  
  const selectAllFiltered = () => {
    const allIds = filteredVolunteers.map(v => 
      'districtId' in v && !('chapterId' in v) ? `district-${v.id}` : `chapter-${v.id}`
    );
    setSelectedRecipients(allIds);
  };
  
  const clearSelection = () => {
    setSelectedRecipients([]);
  };
  
  const toggleDistrictExpand = (districtId: number) => {
    setExpandedDistricts(prev => {
      const newSet = new Set(prev);
      if (newSet.has(districtId)) {
        newSet.delete(districtId);
      } else {
        newSet.add(districtId);
      }
      return newSet;
    });
  };
  
  const sendMessageMutation = useMutation({
    mutationFn: async (data: {
      subject: string;
      content: string;
      sendEmail: boolean;
      recipientIds: string[];
    }) => {
      return apiRequest("POST", "/api/messages/volunteers", data);
    },
    onSuccess: () => {
      toast({ title: "Success", description: "Message sent to volunteers!" });
      setSubject("");
      setMessageContent("");
      setSelectedRecipients([]);
      queryClient.invalidateQueries({ queryKey: ["/api/messages"] });
    },
    onError: (error: Error) => {
      toast({ title: "Error", description: error.message || "Failed to send message", variant: "destructive" });
    },
  });
  
  const handleSend = () => {
    if (!subject.trim() || !messageContent.trim()) {
      toast({ title: "Error", description: "Please enter a subject and message", variant: "destructive" });
      return;
    }
    if (selectedRecipients.length === 0) {
      toast({ title: "Error", description: "Please select at least one recipient", variant: "destructive" });
      return;
    }
    if (!sendEmail) {
      toast({ title: "Error", description: "Please select at least one delivery method", variant: "destructive" });
      return;
    }
    
    sendMessageMutation.mutate({
      subject: subject.trim(),
      content: messageContent.trim(),
      sendEmail,
      recipientIds: selectedRecipients,
    });
  };
  
  const getRecipientName = (volunteer: DistrictOfficer | Officer) => {
    return volunteer.name;
  };
  
  const getPositionLabel = (code: string) => {
    const labels: Record<string, string> = {
      DGM: "District Grand Master",
      ADGM: "Assistant DGM",
      AA: "Alumnus Advisor",
      AAA: "Assistant AA",
    };
    return labels[code] || code;
  };

  return (
    <div className="flex min-h-screen bg-background">
      <Sidebar />
      
      <main className="flex-1 md:ml-64 p-4 md:p-8">
        <div className="max-w-6xl mx-auto space-y-6">
          <div className="flex items-center gap-4">
            <Link href="/settings">
              <Button variant="ghost" size="icon" data-testid="button-back-to-settings">
                <ArrowLeft className="w-5 h-5" />
              </Button>
            </Link>
            <div className="flex items-center gap-4">
              <div className="p-3 bg-emerald-100 dark:bg-emerald-900 rounded-xl text-emerald-600 dark:text-emerald-300">
                <MessageSquare className="w-8 h-8" />
              </div>
              <div>
                <h1 className="text-3xl font-display font-bold text-foreground" data-testid="text-volunteer-communications-title">
                  Message Volunteers
                </h1>
                <p className="text-muted-foreground">
                  Send messages to DGMs, ADGMs, AAs, and AAAs
                </p>
              </div>
            </div>
          </div>
          
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-1 space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Filter by District</CardTitle>
                  <CardDescription>Select districts to filter recipients</CardDescription>
                </CardHeader>
                <CardContent>
                  <ScrollArea className="h-48">
                    <div className="space-y-2">
                      {districts.map(district => (
                        <div key={district.id} className="flex items-center gap-2">
                          <Checkbox
                            id={`district-filter-${district.id}`}
                            checked={selectedDistrictIds.includes(district.id)}
                            onCheckedChange={() => toggleDistrict(district.id)}
                            data-testid={`checkbox-filter-district-${district.id}`}
                          />
                          <Label htmlFor={`district-filter-${district.id}`} className="cursor-pointer">
                            {district.name}
                          </Label>
                        </div>
                      ))}
                    </div>
                  </ScrollArea>
                </CardContent>
              </Card>
              
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Filter by Position</CardTitle>
                  <CardDescription>Select position types to filter</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="space-y-2">
                    {VOLUNTEER_POSITIONS.map(position => (
                      <div key={position} className="flex items-center gap-2">
                        <Checkbox
                          id={`position-filter-${position}`}
                          checked={selectedPositions.includes(position)}
                          onCheckedChange={() => togglePosition(position)}
                          data-testid={`checkbox-filter-position-${position}`}
                        />
                        <Label htmlFor={`position-filter-${position}`} className="cursor-pointer">
                          {getPositionLabel(position)}
                        </Label>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
              
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg flex items-center justify-between">
                    <span>Recipients</span>
                    <Badge variant="secondary">{selectedRecipients.length} selected</Badge>
                  </CardTitle>
                  <div className="flex gap-2 mt-2">
                    <Button variant="outline" size="sm" onClick={selectAllFiltered} data-testid="button-select-all-volunteers">
                      Select All
                    </Button>
                    <Button variant="outline" size="sm" onClick={clearSelection} data-testid="button-clear-selection">
                      Clear
                    </Button>
                  </div>
                </CardHeader>
                <CardContent>
                  <ScrollArea className="h-64">
                    <div className="space-y-3">
                      {districts.map(district => {
                        const volunteersInDistrict = getVolunteersByDistrict(district.id).filter(v => {
                          if (selectedPositions.length === 0) return true;
                          return selectedPositions.includes(v.position);
                        });
                        
                        if (volunteersInDistrict.length === 0) return null;
                        
                        const isExpanded = expandedDistricts.has(district.id);
                        
                        return (
                          <Collapsible key={district.id} open={isExpanded} onOpenChange={() => toggleDistrictExpand(district.id)}>
                            <CollapsibleTrigger className="flex items-center gap-2 w-full text-left font-medium hover:bg-muted/50 p-2 rounded-md">
                              {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                              {district.name}
                              <Badge variant="outline" className="ml-auto">{volunteersInDistrict.length}</Badge>
                            </CollapsibleTrigger>
                            <CollapsibleContent className="pl-6 space-y-1 mt-1">
                              {volunteersInDistrict.map(volunteer => {
                                const recipientId = 'districtId' in volunteer && !('chapterId' in volunteer) 
                                  ? `district-${volunteer.id}` 
                                  : `chapter-${volunteer.id}`;
                                const isSelected = selectedRecipients.includes(recipientId);
                                
                                return (
                                  <div key={recipientId} className="flex items-center gap-2 py-1">
                                    <Checkbox
                                      id={`recipient-${recipientId}`}
                                      checked={isSelected}
                                      onCheckedChange={() => toggleRecipient(recipientId)}
                                      data-testid={`checkbox-recipient-${recipientId}`}
                                    />
                                    <Label htmlFor={`recipient-${recipientId}`} className="cursor-pointer text-sm flex-1">
                                      <span>{getRecipientName(volunteer)}</span>
                                      <Badge variant="secondary" className="ml-2 text-xs">
                                        {volunteer.position}
                                      </Badge>
                                    </Label>
                                  </div>
                                );
                              })}
                            </CollapsibleContent>
                          </Collapsible>
                        );
                      })}
                    </div>
                  </ScrollArea>
                </CardContent>
              </Card>
            </div>
            
            <div className="lg:col-span-2">
              <Card>
                <CardHeader>
                  <CardTitle>Compose Message</CardTitle>
                  <CardDescription>Send email to selected volunteers</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex items-center gap-4">
                    <div className="flex items-center gap-2">
                      <Checkbox
                        id="send-email"
                        checked={sendEmail}
                        onCheckedChange={(checked) => setSendEmail(!!checked)}
                        data-testid="checkbox-send-email"
                      />
                      <Label htmlFor="send-email" className="flex items-center gap-1 cursor-pointer">
                        <Mail className="w-4 h-4" /> Email
                      </Label>
                    </div>
                  </div>
                  
                  <div className="space-y-2">
                    <Label htmlFor="subject">Subject</Label>
                    <Input
                      id="subject"
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="Message subject..."
                      data-testid="input-message-subject"
                    />
                  </div>
                  
                  <div className="space-y-2">
                    <Label htmlFor="message-content">Message</Label>
                    <Textarea
                      id="message-content"
                      value={messageContent}
                      onChange={(e) => setMessageContent(e.target.value)}
                      placeholder="Type your message here..."
                      rows={8}
                      data-testid="input-message-content"
                    />
                  </div>
                  
                  <div className="flex justify-between items-center pt-4">
                    <p className="text-sm text-muted-foreground">
                      {selectedRecipients.length} recipient{selectedRecipients.length !== 1 ? 's' : ''} selected
                    </p>
                    <Button 
                      onClick={handleSend}
                      disabled={sendMessageMutation.isPending || selectedRecipients.length === 0}
                      data-testid="button-send-message"
                    >
                      {sendMessageMutation.isPending ? (
                        "Sending..."
                      ) : (
                        <>
                          <Send className="w-4 h-4 mr-2" /> Send Message
                        </>
                      )}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
