import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { useBulkCreateMembers } from "@/hooks/use-members";
import { Upload, Users, AlertCircle, Check } from "lucide-react";
import { MEMBER_STATUS_OPTIONS, getStatusValue, getStatusLabel, normalizeImportedStatus } from "@/lib/member-status";
import { formatPhoneNumber } from "@/lib/formatters";

interface ParsedMember {
  name: string;
  email: string;
  phone: string;
  status?: string;
}

interface MemberImportDialogProps {
  chapterId: number;
  trigger?: React.ReactNode;
  defaultMemberType?: "active" | "pledge" | "pnm";
}

export function MemberImportDialog({ chapterId, trigger, defaultMemberType = "active" }: MemberImportDialogProps) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"paste" | "preview">("paste");
  const [rawData, setRawData] = useState("");
  const [memberType, setMemberType] = useState<"active" | "pledge" | "pnm">(defaultMemberType);
  const [parsedMembers, setParsedMembers] = useState<ParsedMember[]>([]);

  useEffect(() => {
    if (open) {
      setMemberType(defaultMemberType);
    }
  }, [open, defaultMemberType]);
  const [parseError, setParseError] = useState<string | null>(null);

  const { mutateAsync: bulkCreate, isPending } = useBulkCreateMembers(chapterId);
  const { toast } = useToast();

  const isSingleColumnHeader = (line: string): boolean => {
    const lower = line.toLowerCase().trim();
    return ["name", "email", "mobile", "phone", "status", "# of ritual certificates", "code of conduct"].some(h => lower.startsWith(h));
  };

  const parseData = () => {
    setParseError(null);
    const allLines = rawData.trim().split("\n").filter(line => line.trim());
    
    if (allLines.length === 0) {
      setParseError("Please paste some data to import");
      return;
    }

    // Find first data line (contains tabs = multiple columns of actual data)
    let firstDataIdx = -1;
    for (let i = 0; i < allLines.length; i++) {
      const line = allLines[i];
      // Data lines have tabs and the first part looks like a name (contains a space, not a header keyword)
      if (line.includes("\t")) {
        const firstCol = line.split("\t")[0].trim().toLowerCase();
        if (!isSingleColumnHeader(firstCol) && firstCol.includes(" ")) {
          firstDataIdx = i;
          break;
        }
      }
    }

    if (firstDataIdx === -1) {
      setParseError("Could not find any data rows. Make sure your data is tab-separated.");
      return;
    }

    // Data format from Salesforce: Name, Email, Mobile, Status, (other columns...)
    // Columns are in fixed order: 0=Name, 1=Email, 2=Mobile, 3=Status
    const dataLines = allLines.slice(firstDataIdx);
    
    const members: ParsedMember[] = [];
    for (const line of dataLines) {
      const cols = line.split("\t").map(c => c.trim());
      if (cols.length < 1) continue;
      
      const name = cols[0] || "";
      if (!name || isSingleColumnHeader(name)) continue;

      members.push({
        name,
        email: cols[1] || "",
        phone: cols[2] || "",
        status: normalizeImportedStatus(cols[3]),
      });
    }

    if (members.length === 0) {
      setParseError("No valid members found in the pasted data");
      return;
    }

    setParsedMembers(members);
    setStep("preview");
  };

  const handleImport = async () => {
    try {
      const membersToImport = parsedMembers.map(m => ({
        name: m.name,
        email: m.email || null,
        phone: m.phone ? formatPhoneNumber(m.phone) : null,
        memberType,
        status: m.status ? getStatusLabel(m.status) : null,
      }));

      const result = await bulkCreate({ members: membersToImport });
      
      toast({
        title: "Import successful",
        description: `Added ${result.created} new, updated ${result.updated} existing ${getMemberTypeLabel(memberType).toLowerCase()}`,
      });

      resetDialog();
      setOpen(false);
    } catch (e) {
      toast({
        title: "Import failed",
        description: "Failed to import members. Please try again.",
        variant: "destructive",
      });
    }
  };

  const resetDialog = () => {
    setStep("paste");
    setRawData("");
    setParsedMembers([]);
    setParseError(null);
  };

  const getMemberTypeLabel = (type: string) => {
    switch (type) {
      case "active": return "Actives";
      case "pledge": return "Pledges";
      case "pnm": return "PNMs";
      default: return type;
    }
  };

  return (
    <Dialog open={open} onOpenChange={(newOpen) => {
      setOpen(newOpen);
      if (!newOpen) resetDialog();
    }}>
      <DialogTrigger asChild>
        {trigger || (
          <Button data-testid="button-import-members">
            <Upload className="w-4 h-4 mr-2" />
            Import Members
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-w-3xl max-h-[80vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Users className="w-5 h-5" />
            Import Chapter Roster
          </DialogTitle>
        </DialogHeader>

        {step === "paste" && (
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Member Type</Label>
              <Select value={memberType} onValueChange={(v) => setMemberType(v as any)}>
                <SelectTrigger data-testid="select-member-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Actives (Initiated Members)</SelectItem>
                  <SelectItem value="pledge">Pledges</SelectItem>
                  <SelectItem value="pnm">PNMs (Potential New Members)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Paste Roster Data</Label>
              <p className="text-sm text-muted-foreground">
                Copy your roster from Salesforce or a spreadsheet and paste it below. 
                The data should include columns for Name, Email, and Mobile/Phone.
              </p>
              <Textarea
                value={rawData}
                onChange={(e) => setRawData(e.target.value)}
                placeholder="Name       Email   Mobile  Status
John Smith      john@example.com        (555) 123-4567  Initiate, Good Standing
..."
                className="font-mono text-sm min-h-[200px]"
                data-testid="textarea-member-import"
              />
            </div>

            {parseError && (
              <div className="flex items-center gap-2 text-destructive text-sm">
                <AlertCircle className="w-4 h-4" />
                {parseError}
              </div>
            )}

            <Button onClick={parseData} disabled={!rawData.trim()} className="w-full" data-testid="button-parse-data">
              Parse Data
            </Button>
          </div>
        )}

        {step === "preview" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <Badge variant="secondary">{parsedMembers.length} members found</Badge>
                <Badge>{getMemberTypeLabel(memberType)}</Badge>
              </div>
              <Button variant="outline" onClick={() => setStep("paste")} data-testid="button-back-to-paste">
                Back
              </Button>
            </div>

            <div className="border rounded-md h-[300px] overflow-auto">
              <Table>
                <TableHeader className="sticky top-0 bg-background">
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Phone</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {parsedMembers.map((member, idx) => (
                    <TableRow key={idx} data-testid={`row-preview-member-${idx}`}>
                      <TableCell className="font-medium">{member.name}</TableCell>
                      <TableCell className="text-muted-foreground">{member.email || "-"}</TableCell>
                      <TableCell className="text-muted-foreground">{member.phone ? formatPhoneNumber(member.phone) : "-"}</TableCell>
                      <TableCell>
                        <Select
                          value={member.status || ""}
                          onValueChange={(val) => {
                            const updated = [...parsedMembers];
                            updated[idx] = { ...member, status: val || undefined };
                            setParsedMembers(updated);
                          }}
                        >
                          <SelectTrigger className="w-[140px] h-8" data-testid={`select-import-status-${idx}`}>
                            <SelectValue placeholder="Set status" />
                          </SelectTrigger>
                          <SelectContent>
                            {MEMBER_STATUS_OPTIONS.map((option) => (
                              <SelectItem key={option.value} value={option.value}>
                                {option.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <Button onClick={handleImport} disabled={isPending} className="w-full" data-testid="button-confirm-import">
              <Check className="w-4 h-4 mr-2" />
              {isPending ? "Importing..." : `Import ${parsedMembers.length} ${getMemberTypeLabel(memberType)}`}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
