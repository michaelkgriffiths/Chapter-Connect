import { useState, useEffect, useRef } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { UserCheck, Camera, X, Search, ClipboardList, ChevronDown, ChevronUp } from "lucide-react";
import { Html5Qrcode } from "html5-qrcode";

interface AttendanceRecord {
  id: number;
  eventId: number;
  chapterMemberId: number;
  checkedInAt: string;
  checkedInBy: string;
  memberName: string;
  memberType: string;
}

interface ChapterMember {
  id: number;
  name: string;
  memberType: string;
}

interface EventAttendanceProps {
  eventId: number;
  chapterId: number;
  eventTitle: string;
}

export function EventAttendance({ eventId, chapterId, eventTitle }: EventAttendanceProps) {
  const { toast } = useToast();
  const [isExpanded, setIsExpanded] = useState(false);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isManualOpen, setIsManualOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const scannerContainerId = `qr-scanner-${eventId}`;

  const { data: attendance = [], isLoading: isLoadingAttendance } = useQuery<AttendanceRecord[]>({
    queryKey: ['/api/events', eventId, 'attendance'],
    queryFn: async () => {
      const res = await fetch(`/api/events/${eventId}/attendance`, { credentials: 'include' });
      if (!res.ok) throw new Error('Failed to fetch attendance');
      return res.json();
    },
  });

  const { data: members = [] } = useQuery<ChapterMember[]>({
    queryKey: ['/api/chapters', chapterId, 'members'],
    queryFn: async () => {
      const res = await fetch(`/api/chapters/${chapterId}/members`, { credentials: 'include' });
      if (!res.ok) throw new Error('Failed to fetch members');
      return res.json();
    },
    enabled: isExpanded,
  });

  const checkInMutation = useMutation({
    mutationFn: async (chapterMemberId: number) => {
      const res = await apiRequest("POST", `/api/events/${eventId}/attendance`, { chapterMemberId });
      return res.json();
    },
    onSuccess: (data, memberId) => {
      queryClient.invalidateQueries({ queryKey: ['/api/events', eventId, 'attendance'] });
      const memberName = data?.memberName || members.find(m => m.id === memberId)?.name || 'Member';
      toast({ title: "Checked In", description: `${memberName} has been checked in.` });
    },
    onError: (error: any) => {
      if (error.message?.includes("409") || error.message?.includes("already")) {
        toast({ title: "Already Checked In", description: "This member has already been checked in.", variant: "destructive" });
      } else {
        toast({ title: "Error", description: "Failed to check in member.", variant: "destructive" });
      }
    },
  });

  const deleteAttendanceMutation = useMutation({
    mutationFn: async (attendanceId: number) => {
      await apiRequest("DELETE", `/api/events/${eventId}/attendance/${attendanceId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/events', eventId, 'attendance'] });
      toast({ title: "Removed", description: "Attendance record removed." });
    },
  });

  const startScanner = async () => {
    try {
      const scanner = new Html5Qrcode(scannerContainerId);
      scannerRef.current = scanner;
      await scanner.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 250, height: 250 } },
        (decodedText) => {
          const urlMatch = decodedText.match(/\/api\/attend\/(\d+)\/(\d+)/);
          if (urlMatch) {
            const scannedEventId = parseInt(urlMatch[1]);
            const memberId = parseInt(urlMatch[2]);
            if (scannedEventId === eventId) {
              checkInMutation.mutate(memberId);
            } else {
              toast({ title: "Wrong Event", description: "This QR code is for a different event.", variant: "destructive" });
            }
            return;
          }
          const legacyMatch = decodedText.match(/^ks:member:(\d+)$/);
          if (legacyMatch) {
            const memberId = parseInt(legacyMatch[1]);
            checkInMutation.mutate(memberId);
            return;
          }
          toast({ title: "Invalid QR Code", description: "This QR code is not a valid attendance code.", variant: "destructive" });
        },
        () => {}
      );
    } catch (err) {
      console.error("Scanner error:", err);
      toast({ title: "Camera Error", description: "Could not access camera. Please check permissions.", variant: "destructive" });
    }
  };

  const stopScanner = async () => {
    if (scannerRef.current) {
      try {
        await scannerRef.current.stop();
        scannerRef.current.clear();
      } catch (e) {}
      scannerRef.current = null;
    }
  };

  useEffect(() => {
    return () => { stopScanner(); };
  }, []);

  const handleScannerOpen = (open: boolean) => {
    setIsScannerOpen(open);
    if (!open) {
      stopScanner();
    }
  };

  const checkedInIds = new Set(attendance.map(a => a.chapterMemberId));
  const activeMembers = members.filter(m => m.memberType === "active" || m.memberType === "pledge");
  const notCheckedIn = activeMembers.filter(m => !checkedInIds.has(m.id));
  const filteredNotCheckedIn = notCheckedIn.filter(m =>
    m.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="mt-3 border-t pt-3">
      <button
        onClick={() => setIsExpanded(!isExpanded)}
        className="flex items-center justify-between w-full text-left group"
        data-testid={`button-event-attendance-${eventId}`}
      >
        <div className="flex items-center gap-2">
          <ClipboardList className="w-4 h-4 text-muted-foreground" />
          <span className="text-sm font-medium">Event Attendance</span>
          {attendance.length > 0 && (
            <Badge variant="outline" className="text-xs">
              {attendance.length} checked in
            </Badge>
          )}
        </div>
        {isExpanded ? (
          <ChevronUp className="w-4 h-4 text-muted-foreground" />
        ) : (
          <ChevronDown className="w-4 h-4 text-muted-foreground" />
        )}
      </button>

      {attendance.length > 0 && (
        <div className="mt-2 max-h-40 overflow-y-auto rounded-md border bg-muted/30 p-2 space-y-1" data-testid={`attendance-list-${eventId}`}>
          {attendance.map(record => (
            <div
              key={record.id}
              className="flex items-center justify-between px-2 py-1 rounded text-sm"
              data-testid={`attendance-record-${record.id}`}
            >
              <div className="flex items-center gap-2">
                <UserCheck className="w-3.5 h-3.5 text-green-600 shrink-0" />
                <span className="truncate">{record.memberName}</span>
              </div>
              <span className="text-xs text-muted-foreground shrink-0 ml-2">
                {new Date(record.checkedInAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>
          ))}
        </div>
      )}

      {isExpanded && (
        <div className="mt-3 space-y-3">
          <div className="flex gap-2 flex-wrap">
            <Dialog open={isScannerOpen} onOpenChange={handleScannerOpen}>
              <DialogTrigger asChild>
                <Button size="sm" data-testid={`button-take-attendance-${eventId}`}>
                  <Camera className="w-4 h-4 mr-1" /> Scan QR Code
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-md">
                <DialogHeader>
                  <DialogTitle>Take Attendance - {eventTitle}</DialogTitle>
                </DialogHeader>
                <div className="space-y-4">
                  <div id={scannerContainerId} className="w-full rounded-lg overflow-hidden" />
                  {!scannerRef.current && (
                    <Button onClick={startScanner} className="w-full" data-testid="button-start-scanner">
                      <Camera className="w-4 h-4 mr-2" /> Start Camera
                    </Button>
                  )}
                  <div className="rounded-md border bg-muted/40 p-3" data-testid={`qr-instructions-${eventId}`}>
                    <p className="text-xs font-medium mb-1">How members show their QR code</p>
                    <ol className="text-xs text-muted-foreground list-decimal list-inside space-y-0.5">
                      <li>Open this portal on their phone and tap <strong>My QR Code</strong> in the menu.</li>
                      <li>Choose <strong>{eventTitle}</strong> from the event list.</li>
                      <li>Hold their screen up to this camera to check in.</li>
                    </ol>
                  </div>
                </div>
              </DialogContent>
            </Dialog>

            <Dialog open={isManualOpen} onOpenChange={setIsManualOpen}>
              <DialogTrigger asChild>
                <Button size="sm" variant="outline" data-testid={`button-manual-checkin-${eventId}`}>
                  <UserCheck className="w-4 h-4 mr-1" /> Manual Check-In
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-md">
                <DialogHeader>
                  <DialogTitle>Manual Check-In</DialogTitle>
                </DialogHeader>
                <div className="space-y-3">
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <Input
                      placeholder="Search members..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="pl-9"
                      data-testid="input-search-member"
                    />
                  </div>
                  <div className="max-h-64 overflow-y-auto space-y-1">
                    {filteredNotCheckedIn.length === 0 ? (
                      <p className="text-sm text-muted-foreground text-center py-4">
                        {notCheckedIn.length === 0 ? "All members checked in" : "No matching members"}
                      </p>
                    ) : (
                      filteredNotCheckedIn.map(member => (
                        <div
                          key={member.id}
                          className="flex items-center justify-between p-2 rounded-md hover-elevate"
                        >
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium">{member.name}</span>
                            <Badge variant="outline" className="text-xs capitalize">{member.memberType}</Badge>
                          </div>
                          <Button
                            size="sm"
                            onClick={() => checkInMutation.mutate(member.id)}
                            disabled={checkInMutation.isPending}
                            data-testid={`button-checkin-member-${member.id}`}
                          >
                            Check In
                          </Button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </DialogContent>
            </Dialog>
          </div>

          {isLoadingAttendance ? (
            <p className="text-sm text-muted-foreground">Loading attendance...</p>
          ) : attendance.length === 0 ? (
            <p className="text-sm text-muted-foreground py-2">
              No members checked in yet. Use "Scan QR Code" or "Manual Check-In" to take attendance.
            </p>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                  Checked In
                </span>
                {activeMembers.length > 0 && (
                  <Badge variant="outline" className="text-xs">
                    {attendance.length}/{activeMembers.length} ({Math.round((attendance.length / activeMembers.length) * 100)}%)
                  </Badge>
                )}
              </div>
              <div className="max-h-48 overflow-y-auto space-y-1 rounded-md border bg-muted/30 p-2">
                {attendance.map(record => (
                  <div
                    key={record.id}
                    className="flex items-center justify-between px-2 py-1 rounded text-sm"
                    data-testid={`attendance-manage-${record.id}`}
                  >
                    <div className="flex items-center gap-2">
                      <UserCheck className="w-3.5 h-3.5 text-green-600 shrink-0" />
                      <span className="truncate">{record.memberName}</span>
                      <Badge variant="outline" className="text-xs capitalize">{record.memberType}</Badge>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground shrink-0">
                        {new Date(record.checkedInAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="text-destructive"
                        onClick={() => deleteAttendanceMutation.mutate(record.id)}
                        data-testid={`button-remove-attendance-${record.id}`}
                      >
                        <X className="w-3 h-3" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
