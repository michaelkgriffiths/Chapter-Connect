import { Sidebar } from "@/components/Sidebar";
import { useChapters } from "@/hooks/use-chapters";
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Link } from "wouter";
import { Search, ArrowRight, Building2, Plus, MapPin, ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { useDistrict } from "@/contexts/DistrictContext";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

export default function Chapters() {
  const { data: chapters, isLoading } = useChapters();
  const { districts } = useDistrict();
  const [search, setSearch] = useState("");
  const [expandedDistricts, setExpandedDistricts] = useState<Set<number>>(new Set(districts.map(d => d.id)));
  const { user } = useAuth();
  const userRole = (user as any)?.officerRole;
  const userOfficerType = (user as any)?.officerType;
  const isDGM = userRole === "DGM";
  const isRosterMember = userOfficerType === "member";
  const userChapterId = user?.chapterId;

  // Filter chapters by search
  const filteredChapters = chapters?.filter(chapter => 
    chapter.name.toLowerCase().includes(search.toLowerCase()) || 
    chapter.description?.toLowerCase().includes(search.toLowerCase())
  ) || [];

  // Group chapters by district
  const chaptersByDistrict = districts.map(district => ({
    district,
    chapters: filteredChapters
      .filter(chapter => chapter.districtId === district.id)
      .sort((a, b) => a.name.localeCompare(b.name))
  })).filter(group => group.chapters.length > 0 || !search);

  // Sort districts by name
  chaptersByDistrict.sort((a, b) => a.district.name.localeCompare(b.district.name));

  const toggleDistrict = (districtId: number) => {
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

  const expandAll = () => {
    setExpandedDistricts(new Set(districts.map(d => d.id)));
  };

  const collapseAll = () => {
    setExpandedDistricts(new Set());
  };

  if (isRosterMember && userChapterId) {
    return (
      <div className="flex min-h-screen bg-slate-50/50">
        <Sidebar />
        <main className="flex-1 md:ml-64 p-4 md:p-8">
          <div className="max-w-md mx-auto mt-20 text-center">
            <div className="w-20 h-20 bg-blue-100 rounded-full flex items-center justify-center mx-auto mb-6">
              <Building2 className="w-10 h-10 text-blue-500" />
            </div>
            <h1 className="text-2xl font-display font-bold text-slate-900 mb-3">Access Your Chapter</h1>
            <p className="text-slate-500 mb-6">
              As a roster member, you have access to your chapter dashboard.
            </p>
            <Link href={`/chapters/${userChapterId}`}>
              <Button>Go to My Chapter</Button>
            </Link>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-slate-50/50">
      <Sidebar />
      
      <main className="flex-1 md:ml-64 p-4 md:p-8 space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-display font-bold text-slate-900">Chapters</h1>
            <p className="text-slate-500 mt-1">Browse and manage chapters by district</p>
          </div>
          
          <div className="flex items-center gap-3">
            <div className="relative w-full md:w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <Input 
                placeholder="Search chapters..." 
                className="pl-10 bg-white border-slate-200 focus:border-primary focus:ring-primary/20"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                data-testid="input-search-chapters"
              />
            </div>
            {districts.length > 1 && (
              <div className="flex gap-1">
                <Button variant="outline" size="sm" onClick={expandAll} data-testid="button-expand-all">
                  Expand
                </Button>
                <Button variant="outline" size="sm" onClick={collapseAll} data-testid="button-collapse-all">
                  Collapse
                </Button>
              </div>
            )}
          </div>
        </div>

        {!isLoading && (!chapters || chapters.length === 0) ? (
          <Card className="border-dashed border-2 border-slate-300 bg-slate-50/50">
            <CardContent className="flex flex-col items-center justify-center py-16 text-center">
              <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mb-4">
                <Building2 className="w-8 h-8 text-primary" />
              </div>
              <h3 className="text-xl font-semibold text-slate-900 mb-2">No Chapters Yet</h3>
              <p className="text-slate-500 mb-6 max-w-md">
                Get started by adding your first chapter to the district.
              </p>
              {isDGM ? (
                <Link href="/settings">
                  <Button data-testid="button-add-first-chapter">
                    <Plus className="w-4 h-4 mr-2" />
                    Add Chapter in Settings
                  </Button>
                </Link>
              ) : (
                <p className="text-sm text-slate-400">
                  Contact your District Grand Master to add chapters.
                </p>
              )}
            </CardContent>
          </Card>
        ) : isLoading ? (
          <div className="space-y-6">
            {Array(2).fill(0).map((_, i) => (
              <Card key={i}>
                <CardHeader>
                  <Skeleton className="h-8 w-1/3" />
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {Array(3).fill(0).map((_, j) => (
                      <div key={j} className="p-4 border rounded-lg">
                        <Skeleton className="h-6 w-3/4 mb-2" />
                        <Skeleton className="h-4 w-full" />
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : (
          <div className="space-y-4">
            {chaptersByDistrict.map(({ district, chapters: districtChapters }) => (
              <Collapsible
                key={district.id}
                open={expandedDistricts.has(district.id)}
                onOpenChange={() => toggleDistrict(district.id)}
              >
                <Card className="overflow-hidden">
                  <CollapsibleTrigger asChild>
                    <CardHeader className="cursor-pointer hover-elevate bg-slate-50 border-b">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-3">
                          {expandedDistricts.has(district.id) ? (
                            <ChevronDown className="w-5 h-5 text-slate-500" />
                          ) : (
                            <ChevronRight className="w-5 h-5 text-slate-500" />
                          )}
                          <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
                            <MapPin className="w-5 h-5 text-primary" />
                          </div>
                          <div>
                            <CardTitle className="text-xl font-display">{district.name}</CardTitle>
                            <p className="text-sm text-slate-500">
                              {districtChapters.length} {districtChapters.length === 1 ? 'chapter' : 'chapters'}
                            </p>
                          </div>
                        </div>
                        <Badge variant="secondary" className="text-xs">
                          District
                        </Badge>
                      </div>
                    </CardHeader>
                  </CollapsibleTrigger>
                  
                  <CollapsibleContent>
                    <CardContent className="pt-4">
                      {districtChapters.length === 0 ? (
                        <div className="text-center py-8 text-slate-500">
                          <Building2 className="w-8 h-8 mx-auto mb-2 text-slate-300" />
                          <p>No chapters in this district</p>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                          {districtChapters.map((chapter) => (
                            <Link key={chapter.id} href={`/chapters/${chapter.id}`}>
                              <div 
                                className="group p-4 border rounded-lg bg-white hover:shadow-lg hover:border-primary/30 transition-all cursor-pointer"
                                data-testid={`chapter-card-${chapter.id}`}
                              >
                                <div className="flex items-start gap-3">
                                  <div className="w-10 h-10 rounded-lg bg-blue-100 flex items-center justify-center flex-shrink-0">
                                    <Building2 className="w-5 h-5 text-blue-600" />
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    <h3 className="font-semibold text-slate-900 group-hover:text-primary transition-colors truncate">
                                      {chapter.name}
                                    </h3>
                                    <p className="text-sm text-slate-500 line-clamp-2 mt-1">
                                      {chapter.description || "No description"}
                                    </p>
                                  </div>
                                </div>
                                <div className="flex items-center justify-end mt-3 pt-3 border-t border-slate-100">
                                  <span className="text-xs font-medium text-indigo-600 flex items-center gap-1 group-hover:translate-x-1 transition-transform">
                                    View Dashboard <ArrowRight className="w-3 h-3" />
                                  </span>
                                </div>
                              </div>
                            </Link>
                          ))}
                        </div>
                      )}
                    </CardContent>
                  </CollapsibleContent>
                </Card>
              </Collapsible>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
