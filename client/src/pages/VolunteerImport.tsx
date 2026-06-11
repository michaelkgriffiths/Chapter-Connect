import { Sidebar } from "@/components/Sidebar";
import { useState } from "react";
import { useLocation } from "wouter";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Upload, CheckCircle, AlertCircle, Users } from "lucide-react";
import { Link } from "wouter";
import { formatPhoneNumber } from "@/lib/formatters";
import type { District } from "@shared/schema";

interface ParsedVolunteer {
  name: string;
  email: string;
  phone: string;
  position: string;
  positionCode: string;
}

interface ExistingOfficer {
  id: number;
  name: string;
  email: string;
  phone: string;
  position: string;
}

function parseVolunteerTSV(tsv: string): ParsedVolunteer[] {
  const lines = tsv.trim().split('\n');
  const volunteers: ParsedVolunteer[] = [];
  
  for (const line of lines) {
    const parts = line.split('\t').map(p => p.trim());
    if (parts.length >= 4) {
      const [name, email, phone, title] = parts;
      
      const lowerTitle = title.toLowerCase();
      let positionCode = "";
      
      // SEC positions (hierarchy level 1)
      if (lowerTitle.includes("worthy grand master") && !lowerTitle.includes("ceremonies")) {
        positionCode = "WGM";
      } else if (lowerTitle.includes("worthy grand procurator")) {
        positionCode = "WGP";
      } else if (lowerTitle.includes("worthy grand master of ceremonies")) {
        positionCode = "WGMC";
      } else if (lowerTitle.includes("worthy grand scribe")) {
        positionCode = "WGS";
      } else if (lowerTitle.includes("worthy grand treasurer")) {
        positionCode = "WGT";
      }
      // Commissioner positions (hierarchy level 2)
      else if (lowerTitle.includes("commissioner") && !lowerTitle.includes("district") && !lowerTitle.includes("deputy")) {
        positionCode = "COMM";
      } else if (lowerTitle.includes("deputy commissioner")) {
        positionCode = "DCOMM";
      } else if (lowerTitle.includes("commission member")) {
        positionCode = "CMEM";
      }
      // District positions (hierarchy level 3)
      else if (lowerTitle.includes("assistant district grand master") || lowerTitle === "adgm") {
        positionCode = "ADGM";
      } else if ((lowerTitle.includes("district grand master") && !lowerTitle.includes("assistant")) || lowerTitle === "dgm") {
        positionCode = "DGM";
      }
      
      if (positionCode && name) {
        volunteers.push({
          name,
          email: email || "",
          phone: phone || "",
          position: title,
          positionCode
        });
      }
    }
  }
  
  return volunteers;
}

export default function VolunteerImport() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  
  const [tsvData, setTsvData] = useState("");
  const [selectedDistrictId, setSelectedDistrictId] = useState<string>("");
  const [parsedVolunteers, setParsedVolunteers] = useState<ParsedVolunteer[]>([]);
  const [importResults, setImportResults] = useState<{ success: number; failed: number; updated: number } | null>(null);
  const [updateExisting, setUpdateExisting] = useState(false);

  const { data: districts } = useQuery<District[]>({
    queryKey: ["/api/districts"],
  });

  const createDistrictOfficerMutation = useMutation({
    mutationFn: async (officer: { districtId: number; name: string; position: string; phone?: string; email?: string; updateIfExists?: boolean }) => {
      const res = await fetch("/api/district/officers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(officer),
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409) {
          throw { type: "duplicate", existingOfficer: data.existingOfficer };
        }
        throw new Error(data.message || "Failed to create officer");
      }
      return data;
    },
  });

  const handleParse = () => {
    const volunteers = parseVolunteerTSV(tsvData);
    setParsedVolunteers(volunteers);
    setImportResults(null);
    
    if (volunteers.length === 0) {
      toast({
        title: "No volunteers found",
        description: "Please check your data format. Expected: Name, Email, Phone, Title (tab-separated)",
        variant: "destructive",
      });
    }
  };

  const handleImport = async () => {
    const districtId = selectedDistrictId && selectedDistrictId !== "none" ? parseInt(selectedDistrictId) : null;
    
    // Check if any DGM/ADGM volunteers need a district
    const districtPositions = ["DGM", "ADGM"];
    const needsDistrict = parsedVolunteers.some(v => districtPositions.includes(v.positionCode));
    
    if (needsDistrict && !districtId) {
      toast({
        title: "Select a district",
        description: "DGM and ADGM volunteers require a district to be selected.",
        variant: "destructive",
      });
      return;
    }

    let success = 0;
    let failed = 0;
    let updated = 0;

    for (const volunteer of parsedVolunteers) {
      try {
        // Only include districtId for positions that need it (DGM, ADGM)
        const volunteerDistrictId = districtPositions.includes(volunteer.positionCode) ? districtId : (districtId || undefined);
        
        const result = await createDistrictOfficerMutation.mutateAsync({
          districtId: volunteerDistrictId as number,
          name: volunteer.name,
          position: volunteer.positionCode,
          phone: volunteer.phone || undefined,
          email: volunteer.email || undefined,
          updateIfExists: updateExisting,
        });
        
        if (result.wasUpdated) {
          updated++;
        } else {
          success++;
        }
      } catch (error: any) {
        if (error?.type === "duplicate") {
          console.log("Duplicate found:", volunteer.name, error.existingOfficer);
        } else {
          console.error("Failed to import volunteer:", volunteer.name, error);
        }
        failed++;
      }
    }

    setImportResults({ success, failed, updated });
    
    queryClient.invalidateQueries({ queryKey: ["/api/district-officers"] });
    queryClient.invalidateQueries({ queryKey: ["/api/district/officers"] });
    queryClient.invalidateQueries({ queryKey: ["/api/district-officers/with-positions"] });
    
    const messages: string[] = [];
    if (success > 0) messages.push(`${success} new`);
    if (updated > 0) messages.push(`${updated} updated`);
    if (failed > 0) messages.push(`${failed} skipped (duplicates)`);
    
    if (success > 0 || updated > 0) {
      toast({
        title: "Import complete",
        description: messages.join(", "),
      });
    } else if (failed > 0 && !updateExisting) {
      toast({
        title: "Duplicates found",
        description: "All volunteers already exist. Enable 'Update existing volunteers' to update them.",
        variant: "destructive",
      });
    } else {
      toast({
        title: "Import failed",
        description: "No volunteers were imported. Please check the data and try again.",
        variant: "destructive",
      });
    }
  };

  return (
    <div className="flex min-h-screen bg-background">
      <Sidebar />
      <main className="flex-1 overflow-auto">
        <div className="p-4 md:p-6 lg:p-8 max-w-4xl mx-auto">
          <div className="mb-6">
            <Link href="/settings">
              <Button variant="ghost" size="sm" className="mb-4" data-testid="button-back-settings">
                <ArrowLeft className="w-4 h-4 mr-2" />
                Back to Settings
              </Button>
            </Link>
            <h1 className="text-2xl md:text-3xl font-bold text-foreground flex items-center gap-3">
              <Users className="w-8 h-8 text-primary" />
              Import Volunteers
            </h1>
            <p className="text-muted-foreground mt-2">
              Import volunteers from tab-separated data (SEC, Commissioners, DGMs, ADGMs)
            </p>
          </div>

          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Select District (Optional)</CardTitle>
                <CardDescription>
                  Choose a district for DGM/ADGM volunteers. SEC and Commissioner positions don't require a district.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Select value={selectedDistrictId} onValueChange={setSelectedDistrictId}>
                  <SelectTrigger className="w-full md:w-[300px]" data-testid="select-district">
                    <SelectValue placeholder="Select a district (optional)..." />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No district</SelectItem>
                    {districts?.map((district) => (
                      <SelectItem key={district.id} value={String(district.id)}>
                        {district.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Paste Volunteer Data</CardTitle>
                <CardDescription>
                  Paste tab-separated data with columns: Name, Email, Phone, Title
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <Label htmlFor="tsv-data">Volunteer Data (TSV format)</Label>
                  <Textarea
                    id="tsv-data"
                    placeholder="Kristian B. Griffiths  kristianbgriffiths@gmail.com    (337) 377-9423  District Grand Master"
                    value={tsvData}
                    onChange={(e) => setTsvData(e.target.value)}
                    className="min-h-[200px] font-mono text-sm mt-2"
                    data-testid="textarea-volunteer-data"
                  />
                </div>
                <Button onClick={handleParse} variant="outline" data-testid="button-parse-volunteers">
                  <Upload className="w-4 h-4 mr-2" />
                  Parse Data
                </Button>
              </CardContent>
            </Card>

            {parsedVolunteers.length > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle>Preview ({parsedVolunteers.length} volunteers)</CardTitle>
                  <CardDescription>
                    Review the parsed data before importing
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="rounded-md border overflow-hidden">
                    <table className="w-full text-sm">
                      <thead className="bg-muted">
                        <tr>
                          <th className="px-4 py-2 text-left font-medium">Name</th>
                          <th className="px-4 py-2 text-left font-medium">Position</th>
                          <th className="px-4 py-2 text-left font-medium">Email</th>
                          <th className="px-4 py-2 text-left font-medium">Phone</th>
                        </tr>
                      </thead>
                      <tbody>
                        {parsedVolunteers.map((volunteer, index) => (
                          <tr key={index} className="border-t">
                            <td className="px-4 py-2">{volunteer.name}</td>
                            <td className="px-4 py-2">
                              <span className={`inline-flex items-center px-2 py-1 rounded text-xs font-medium ${
                                volunteer.positionCode === "DGM" 
                                  ? "bg-primary/10 text-primary" 
                                  : "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300"
                              }`}>
                                {volunteer.positionCode}
                              </span>
                            </td>
                            <td className="px-4 py-2 text-muted-foreground">{volunteer.email}</td>
                            <td className="px-4 py-2 text-muted-foreground">{formatPhoneNumber(volunteer.phone)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  
                  <div className="mt-4 space-y-4">
                    <div className="flex items-center space-x-2">
                      <Checkbox 
                        id="update-existing" 
                        checked={updateExisting}
                        onCheckedChange={(checked) => setUpdateExisting(checked === true)}
                        data-testid="checkbox-update-existing"
                      />
                      <Label htmlFor="update-existing" className="text-sm font-normal cursor-pointer">
                        Update existing volunteers if they already exist (based on email or phone)
                      </Label>
                    </div>
                    
                    <div className="flex items-center gap-4">
                      <Button 
                        onClick={handleImport} 
                        disabled={!selectedDistrictId || selectedDistrictId === "none" || createDistrictOfficerMutation.isPending}
                        data-testid="button-import-volunteers"
                      >
                        {createDistrictOfficerMutation.isPending ? (
                          "Importing..."
                        ) : (
                          <>
                            <CheckCircle className="w-4 h-4 mr-2" />
                            Import {parsedVolunteers.length} Volunteer{parsedVolunteers.length !== 1 ? 's' : ''}
                          </>
                        )}
                      </Button>
                      
                      {importResults && (
                        <div className="flex items-center gap-2 text-sm flex-wrap">
                          {importResults.success > 0 && (
                            <span className="text-green-600 dark:text-green-400 flex items-center gap-1">
                              <CheckCircle className="w-4 h-4" />
                              {importResults.success} new
                            </span>
                          )}
                          {importResults.updated > 0 && (
                            <span className="text-blue-600 dark:text-blue-400 flex items-center gap-1">
                              <CheckCircle className="w-4 h-4" />
                              {importResults.updated} updated
                            </span>
                          )}
                          {importResults.failed > 0 && (
                            <span className="text-amber-600 dark:text-amber-400 flex items-center gap-1">
                              <AlertCircle className="w-4 h-4" />
                              {importResults.failed} skipped
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
