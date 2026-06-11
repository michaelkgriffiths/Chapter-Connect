import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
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
import { MessageSquare, Send, Mail, Bell } from "lucide-react";

export interface Recipient {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  position?: string;
  subtitle?: string;
  type: "district" | "chapter" | "member";
}

interface MessagingPanelProps {
  recipients: Recipient[];
  title?: string;
  description?: string;
  accentColor?: string;
  endpoint?: string;
}

export function MessagingPanel({
  recipients,
  title = "Send Message",
  description = "Send email or in-app message to recipients",
  accentColor = "emerald",
  endpoint = "/api/messages/volunteers",
}: MessagingPanelProps) {
  const { toast } = useToast();
  
  const [selectedRecipients, setSelectedRecipients] = useState<string[]>([]);
  const [subject, setSubject] = useState("");
  const [messageContent, setMessageContent] = useState("");
  const [sendEmail, setSendEmail] = useState(true);
  const [sendInApp, setSendInApp] = useState(true);
  
  const toggleRecipient = (recipientId: string) => {
    setSelectedRecipients(prev =>
      prev.includes(recipientId)
        ? prev.filter(id => id !== recipientId)
        : [...prev, recipientId]
    );
  };
  
  const selectAll = () => {
    setSelectedRecipients(recipients.map(r => `${r.type}-${r.id}`));
  };
  
  const clearSelection = () => {
    setSelectedRecipients([]);
  };
  
  const sendMessageMutation = useMutation({
    mutationFn: async (data: {
      subject: string;
      content: string;
      sendEmail: boolean;
      sendInApp: boolean;
      recipientIds: string[];
    }) => {
      return apiRequest("POST", endpoint, data);
    },
    onSuccess: () => {
      toast({ title: "Success", description: "Message sent!" });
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
    if (!sendEmail && !sendInApp) {
      toast({ title: "Error", description: "Please select at least one delivery method", variant: "destructive" });
      return;
    }
    
    sendMessageMutation.mutate({
      subject: subject.trim(),
      content: messageContent.trim(),
      sendEmail,
      sendInApp,
      recipientIds: selectedRecipients,
    });
  };

  const colorClasses: Record<string, { bg: string; border: string }> = {
    emerald: { bg: "bg-emerald-50 dark:bg-emerald-950", border: "border-emerald-200 dark:border-emerald-800" },
    indigo: { bg: "bg-indigo-50 dark:bg-indigo-950", border: "border-indigo-200 dark:border-indigo-800" },
    purple: { bg: "bg-purple-50 dark:bg-purple-950", border: "border-purple-200 dark:border-purple-800" },
    amber: { bg: "bg-amber-50 dark:bg-amber-950", border: "border-amber-200 dark:border-amber-800" },
    blue: { bg: "bg-blue-50 dark:bg-blue-950", border: "border-blue-200 dark:border-blue-800" },
  };
  const selectedColor = colorClasses[accentColor] || colorClasses.emerald;
  const bgClass = selectedColor.bg;
  const borderClass = selectedColor.border;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div className="lg:col-span-1">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Recipients</CardTitle>
            <CardDescription>
              {recipients.length} available recipient{recipients.length !== 1 ? 's' : ''}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex gap-2 mb-3">
              <Button 
                variant="outline" 
                size="sm" 
                onClick={selectAll}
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
            <ScrollArea className="h-80">
              <div className="space-y-2">
                {recipients.length === 0 ? (
                  <p className="text-sm text-muted-foreground text-center py-4">
                    No recipients available
                  </p>
                ) : (
                  recipients.map(recipient => {
                    const recipientId = `${recipient.type}-${recipient.id}`;
                    const isSelected = selectedRecipients.includes(recipientId);
                    return (
                      <div 
                        key={recipientId} 
                        className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer transition-colors ${
                          isSelected ? `${bgClass} ${borderClass}` : 'hover:bg-muted'
                        }`}
                        onClick={() => toggleRecipient(recipientId)}
                        data-testid={`recipient-${recipient.id}`}
                      >
                        <Checkbox
                          checked={isSelected}
                          onCheckedChange={() => toggleRecipient(recipientId)}
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-medium truncate">{recipient.name}</span>
                            {recipient.position && (
                              <Badge variant="outline" className="shrink-0 text-xs">
                                {recipient.position}
                              </Badge>
                            )}
                          </div>
                          {recipient.subtitle && (
                            <div className="text-xs text-muted-foreground">
                              {recipient.subtitle}
                            </div>
                          )}
                          <div className="flex items-center gap-3 mt-1 text-xs text-muted-foreground">
                            {recipient.email && (
                              <a 
                                href={`mailto:${recipient.email}`} 
                                className="flex items-center gap-1 hover:text-foreground"
                                onClick={e => e.stopPropagation()}
                              >
                                <Mail className="w-3 h-3" />
                                <span className="truncate max-w-[120px]">{recipient.email}</span>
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
              {title}
            </CardTitle>
            <CardDescription>{description}</CardDescription>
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
              <div className="flex items-center gap-2">
                <Checkbox
                  id="send-inapp"
                  checked={sendInApp}
                  onCheckedChange={(checked) => setSendInApp(checked as boolean)}
                  data-testid="checkbox-send-inapp"
                />
                <Label htmlFor="send-inapp" className="flex items-center gap-1 cursor-pointer">
                  <Bell className="w-4 h-4" />
                  In-App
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
                className="min-h-[180px]"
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
  );
}
