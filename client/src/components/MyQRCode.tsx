import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogDescription } from "@/components/ui/dialog";
import { QrCode } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useState } from "react";

interface ChapterMember {
  id: number;
  name: string;
  email: string | null;
  memberType: string;
}

interface ChapterEvent {
  id: number;
  title: string;
  startDate: string;
  endDate: string;
  scope: string;
  chapterId: number | null;
}

interface MyQRCodeDialogProps {
  chapterId: number;
  preselectedEventId?: number;
  trigger?: React.ReactNode;
}

export function MyQRCodeDialog({ chapterId, preselectedEventId, trigger }: MyQRCodeDialogProps) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [selectedEventId, setSelectedEventId] = useState<string>(preselectedEventId?.toString() || "");

  const { data: myMember } = useQuery<ChapterMember>({
    queryKey: ['/api/chapters', chapterId, 'my-member'],
    queryFn: async () => {
      const res = await fetch(`/api/chapters/${chapterId}/my-member`, { credentials: 'include' });
      if (!res.ok) return null;
      return res.json();
    },
    enabled: !!user && open,
  });

  const { data: events = [] } = useQuery<ChapterEvent[]>({
    queryKey: ['/api/events', { chapterIds: [chapterId] }],
    queryFn: async () => {
      const res = await fetch(`/api/events?chapterIds=${chapterId}`, { credentials: 'include' });
      if (!res.ok) return [];
      return res.json();
    },
    enabled: !!myMember && open,
  });

  const chapterEvents = events.filter(e => e.scope === "chapter" && e.chapterId === chapterId);
  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  if (!user) return null;

  const selectedEvent = chapterEvents.find(e => e.id.toString() === selectedEventId);
  const qrValue = selectedEventId && myMember
    ? `${origin}/api/attend/${selectedEventId}/${myMember.id}`
    : "";

  const handleOpenChange = (isOpen: boolean) => {
    setOpen(isOpen);
    if (isOpen && preselectedEventId) {
      setSelectedEventId(preselectedEventId.toString());
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        {trigger || (
          <Button size="sm" variant="ghost" className="w-full text-white/80 hover:text-white hover:bg-[#2a6642]" data-testid="button-my-qr-code">
            <QrCode className="w-4 h-4 mr-2" />
            My QR Code
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <QrCode className="w-5 h-5" />
            My QR Code
          </DialogTitle>
          <DialogDescription>
            Show this QR code to the attendance taker to check in
          </DialogDescription>
        </DialogHeader>
        {!myMember ? (
          <div className="text-center py-6 text-muted-foreground">
            <p className="text-sm">You are not on the chapter roster.</p>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-4">
            <div className="flex items-center gap-2 justify-center">
              <span className="text-sm font-medium">{myMember.name}</span>
              <Badge variant="outline" className="text-xs capitalize">{myMember.memberType}</Badge>
            </div>

            {!preselectedEventId && (
              <div className="w-full max-w-xs">
                <Select value={selectedEventId} onValueChange={setSelectedEventId}>
                  <SelectTrigger data-testid="select-event-qr">
                    <SelectValue placeholder="Select an event" />
                  </SelectTrigger>
                  <SelectContent>
                    {chapterEvents.length === 0 ? (
                      <SelectItem value="none" disabled>No chapter events available</SelectItem>
                    ) : (
                      chapterEvents.map(event => (
                        <SelectItem key={event.id} value={event.id.toString()} data-testid={`option-event-${event.id}`}>
                          {event.title}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
              </div>
            )}

            {selectedEvent && qrValue ? (
              <div className="flex flex-col items-center gap-3">
                <div className="bg-white p-3 rounded-lg">
                  <QRCodeSVG
                    value={qrValue}
                    size={200}
                    level="M"
                    includeMargin
                  />
                </div>
                <p className="text-xs text-muted-foreground text-center max-w-xs">
                  Checking in for <strong>{selectedEvent.title}</strong>. Hold your screen up to the attendance taker's camera to be scanned.
                </p>
              </div>
            ) : (
              <div className="text-center py-6 text-muted-foreground">
                <QrCode className="w-12 h-12 mx-auto mb-2 opacity-30" />
                <p className="text-sm">Select an event to generate your QR code</p>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
