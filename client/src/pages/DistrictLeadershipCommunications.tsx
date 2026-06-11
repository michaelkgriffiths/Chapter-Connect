import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Sidebar } from "@/components/Sidebar";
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
import { useDistrict } from "@/contexts/DistrictContext";
import { MessageSquare, Send, Crown, Mail, ArrowLeft, Users } from "lucide-react";
import { Link } from "wouter";
import type { DistrictOfficer, District } from "@shared/schema";

const LEADERSHIP_POSITIONS = ["DGM", "ADGM"];

export default function DistrictLeadershipCommunications() {
  const { toast } = useToast();
  const { districts } = useDistrict();
  
  const { data: allDistrictOfficers = [] } = useQuery<DistrictOfficer[]>({
    queryKey: ["/api/district/officers"],
  });
  
  const [selectedDistrictIds, setSelectedDistrictIds] = useState<number[]>([]);
  const [selectedRecipients, setSelectedRecipients] = useState<string[]>([]);
  const [subject, setSubject] = useState("");
  const [messageContent, setMessageContent] = useState("");
  const [sendEmail, setSendEmail] = useState(true);
  
  const leadershipOfficers = allDistrictOfficers.filter(
    officer => LEADERSHIP_POSITIONS.includes(officer.position)
  );
  
  const filteredLeaders = (() => {
    if (selectedDistrictIds.length === 0) {
      return leadershipOfficers;
    }
    return leadershipOfficers.filter(o => 
      o.districtId && selectedDistrictIds.includes(o.districtId)
    );
  })();
  
  const toggleDistrict = (districtId: number) => {
    setSelectedDistrictIds(prev => 
      prev.includes(districtId) 
        ? prev.filter(id => id !== districtId)
        : [...prev, districtId]
    );
    setSelectedRecipients([]);
  };
  
  const selectAllDistricts = () => {
    setSelectedDistrictIds(districts.map(d => d.id));
    setSelectedRecipients([]);
  };
  
  const clearDistrictSelection = () => {
    setSelectedDistrictIds([]);
    setSelectedRecipients([]);
  };
  
  const toggleRecipient = (recipientId: string) => {
    setSelectedRecipients(prev =>
      prev.includes(recipientId)
        ? prev.filter(id => id !== recipientId)
        : [...prev, recipientId]
    );
  };
  
  const selectAllFiltered = () => {
    const allIds = filteredLeaders.map(v => `district-${v.id}`);
    setSelectedRecipients(allIds);
  };
  
  const clearSelection = () => {
    setSelectedRecipients([]);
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
      toast({ title: "Success", description: "Message sent to district leadership!" });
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
  
  const getPositionLabel = (code: string) => {
    const labels: Record<string, string> = {
      DGM: "District Grand Master",
      ADGM: "Assistant DGM",
    };
    return labels[code] || code;
  };

  const getDistrictName = (districtId: number | null) => {
    if (!districtId) return "Unknown";
    const district = districts.find(d => d.id === districtId);
    return district?.name || "Unknown";
  };

  return (
    <div className="flex min-h-screen bg-background">
      <Sidebar />
      
      <main className="flex-1 md:ml-64 p-4 md:p-8">
        <div className="max-w-6xl mx-auto space-y-6">
          <div className="flex items-center gap-4">
            <Link href="/volunteers/dgm">
              <Button variant="ghost" size="icon" data-testid="button-back-to-leadership">
                <ArrowLeft className="w-5 h-5" />
              </Button>
            </Link>
            <div className="flex items-center gap-4">
              <div className="p-3 bg-amber-100 dark:bg-amber-900 rounded-xl text-amber-600 dark:text-amber-300">
                <Crown className="w-8 h-8" />
              </div>
              <div>
                <h1 className="text-3xl font-display font-bold text-foreground" data-testid="text-leadership-communications-title">
                  Message District Leadership
                </h1>
                <p className="text-muted-foreground">
                  Send messages to DGMs and ADGMs
                </p>
              </div>
            </div>
          </div>
          
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-1 space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg flex items-center gap-2">
                    <Users className="w-4 h-4" />
                    Select Districts
                  </CardTitle>
                  <CardDescription>Choose which districts to message</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="flex gap-2 mb-3">
                    <Button 
                      variant="outline" 
                      size="sm" 
                      onClick={selectAllDistricts}
                      data-testid="button-select-all-districts"
                    >
                      All Districts
                    </Button>
                    <Button 
                      variant="ghost" 
                      size="sm" 
                      onClick={clearDistrictSelection}
                      data-testid="button-clear-districts"
                    >
                      Clear
                    </Button>
                  </div>
                  <ScrollArea className="h-48">
                    <div className="space-y-2">
                      {districts.map(district => (
                        <div key={district.id} className="flex items-center gap-2">
                          <Checkbox
                            id={`district-filter-${district.id}`}
                            checked={selectedDistrictIds.includes(district.id)}
                            onCheckedChange={() => toggleDistrict(district.id)}
                            data-testid={`checkbox-district-${district.id}`}
                          />
                          <Label htmlFor={`district-filter-${district.id}`} className="cursor-pointer flex-1">
                            {district.name}
                          </Label>
                          <Badge variant="secondary" className="text-xs">
                            {leadershipOfficers.filter(o => o.districtId === district.id).length}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  </ScrollArea>
                </CardContent>
              </Card>
              
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Recipients</CardTitle>
                  <CardDescription>
                    {selectedDistrictIds.length === 0 
                      ? "All DGMs and ADGMs" 
                      : `${filteredLeaders.length} leader${filteredLeaders.length !== 1 ? 's' : ''} in selected district${selectedDistrictIds.length !== 1 ? 's' : ''}`
                    }
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="flex gap-2 mb-3">
                    <Button 
                      variant="outline" 
                      size="sm" 
                      onClick={selectAllFiltered}
                      data-testid="button-select-all-recipients"
                    >
                      Select All
                    </Button>
                    <Button 
                      variant="ghost" 
                      size="sm" 
                      onClick={clearSelection}
                      data-testid="button-clear-recipients"
                    >
                      Clear
                    </Button>
                  </div>
                  <ScrollArea className="h-64">
                    <div className="space-y-2">
                      {filteredLeaders.length === 0 ? (
                        <p className="text-sm text-muted-foreground text-center py-4">
                          No DGMs or ADGMs found
                        </p>
                      ) : (
                        filteredLeaders.map(leader => {
                          const recipientId = `district-${leader.id}`;
                          const isSelected = selectedRecipients.includes(recipientId);
                          return (
                            <div 
                              key={leader.id} 
                              className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer transition-colors ${
                                isSelected ? 'bg-amber-50 dark:bg-amber-950 border-amber-200 dark:border-amber-800' : 'hover:bg-muted'
                              }`}
                              onClick={() => toggleRecipient(recipientId)}
                              data-testid={`recipient-${leader.id}`}
                            >
                              <Checkbox
                                checked={isSelected}
                                onCheckedChange={() => toggleRecipient(recipientId)}
                              />
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="font-medium truncate">{leader.name}</span>
                                  <Badge variant="outline" className="shrink-0 text-xs">
                                    {leader.position}
                                  </Badge>
                                </div>
                                <div className="text-xs text-muted-foreground">
                                  {getDistrictName(leader.districtId)}
                                </div>
                                <div className="flex items-center gap-3 mt-1 text-xs text-muted-foreground">
                                  {leader.email && (
                                    <a 
                                      href={`mailto:${leader.email}`} 
                                      className="flex items-center gap-1 hover:text-foreground"
                                      onClick={e => e.stopPropagation()}
                                    >
                                      <Mail className="w-3 h-3" />
                                      <span className="truncate max-w-[150px]">{leader.email}</span>
                                    </a>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </ScrollArea>
                </CardContent>
              </Card>
            </div>
            
            <div className="lg:col-span-2">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <MessageSquare className="w-5 h-5" />
                    Compose Message
                  </CardTitle>
                  <CardDescription>
                    Send email to selected DGMs and ADGMs
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex items-center gap-4">
                    <div className="flex items-center gap-2">
                      <Checkbox
                        id="send-email"
                        checked={sendEmail}
                        onCheckedChange={(checked) => setSendEmail(checked as boolean)}
                        data-testid="checkbox-send-email"
                      />
                      <Label htmlFor="send-email" className="flex items-center gap-1 cursor-pointer">
                        <Mail className="w-4 h-4" />
                        Email
                      </Label>
                    </div>
                  </div>
                  
                  <div className="space-y-2">
                    <Label htmlFor="subject">Subject</Label>
                    <Input
                      id="subject"
                      placeholder="Enter message subject..."
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      data-testid="input-subject"
                    />
                  </div>
                  
                  <div className="space-y-2">
                    <Label htmlFor="message">Message</Label>
                    <Textarea
                      id="message"
                      placeholder="Type your message here..."
                      value={messageContent}
                      onChange={(e) => setMessageContent(e.target.value)}
                      className="min-h-[200px]"
                      data-testid="input-message"
                    />
                  </div>
                  
                  <div className="flex items-center justify-between pt-4 border-t">
                    <div className="text-sm text-muted-foreground">
                      {selectedRecipients.length} recipient{selectedRecipients.length !== 1 ? 's' : ''} selected
                    </div>
                    <Button 
                      onClick={handleSend}
                      disabled={sendMessageMutation.isPending || selectedRecipients.length === 0}
                      data-testid="button-send-message"
                    >
                      <Send className="w-4 h-4 mr-2" />
                      {sendMessageMutation.isPending ? "Sending..." : "Send Message"}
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
