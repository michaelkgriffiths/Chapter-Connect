import { Sidebar } from "@/components/Sidebar";
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Link } from "wouter";
import { ArrowRight, Users, Crown, Shield } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";

interface DistrictOfficer {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  positionCode: string;
  positionName?: string;
  positionType?: string;
}

export default function Volunteers() {
  const { user } = useAuth();
  const userAllTypes = (user as any)?.allTypes || [(user as any)?.officerType].filter(Boolean);
  const userAllRoles = (user as any)?.allRoles || [(user as any)?.officerRole].filter(Boolean);
  const isRosterMember = userAllTypes.includes("member") && userAllTypes.length === 1;
  const isAdmin = (user as any)?.isSystemAdmin === true;
  const isSEC = userAllTypes.includes("sec");
  const isCommissioner = userAllRoles.includes("COMM");
  // District Leadership card is for the district leaders themselves — hide
  // from undergraduates (chapter officers + roster members). DGMs/ADGMs see it;
  // SEC/Commissioners/Admins also see it since they oversee district leadership.
  const isDGM = userAllRoles.includes("DGM") || userAllRoles.includes("ADGM");

  const { data: districtOfficers, isLoading } = useQuery<DistrictOfficer[]>({
    queryKey: ["/api/district-officers"],
  });

  // SEC & Staff: SEC officers (excluding COMM) and any staff positions
  const secAndStaff = districtOfficers?.filter(o => 
    (o.positionType === "sec" && o.positionCode !== "COMM") || o.positionCode === "STAFF"
  ) || [];
  
  // Commissioners: Officers with commissioner position type
  const commissionersGroup = districtOfficers?.filter(o => 
    o.positionType === "commissioner"
  ) || [];
  
  // DGMs: SEC, Commissioners, DGMs, and ADGMs (all district officers)
  const dgmGroup = districtOfficers?.filter(o => 
    o.positionType === "sec" || o.positionType === "commissioner" || o.positionType === "district"
  ) || [];

  const allVolunteerGroups = [
    {
      id: "sec",
      name: "SEC & Staff",
      description: "Scholarship, Education & Counseling officers and staff who support chapter development and member growth.",
      icon: Shield,
      color: "bg-indigo-500",
      count: secAndStaff.length,
      visible: isAdmin || isSEC,
    },
    {
      id: "commissioners",
      name: "Commissioners",
      description: "SEC officers and Commissioners who oversee chapter operations and provide guidance to chapter leadership.",
      icon: Users,
      color: "bg-purple-500",
      count: commissionersGroup.length,
      visible: isAdmin || isSEC || isCommissioner,
    },
    {
      id: "dgm",
      name: "District Leadership",
      description: "SEC officers, Commissioners, District Grand Master, and Assistant District Grand Master who lead the district.",
      icon: Crown,
      color: "bg-amber-500",
      count: dgmGroup.length,
      visible: isAdmin || isSEC || isCommissioner || isDGM,
    },
  ];

  const volunteerGroups = allVolunteerGroups.filter(g => g.visible);

  if (isRosterMember) {
    return (
      <div className="flex min-h-screen bg-slate-50/50">
        <Sidebar />
        <main className="flex-1 md:ml-64 p-4 md:p-8">
          <div className="max-w-md mx-auto mt-20 text-center">
            <div className="w-20 h-20 bg-indigo-100 rounded-full flex items-center justify-center mx-auto mb-6">
              <Users className="w-10 h-10 text-indigo-500" />
            </div>
            <h1 className="text-2xl font-display font-bold text-slate-900 mb-3">Volunteer Information</h1>
            <p className="text-slate-500 mb-6">
              Contact your chapter officers to learn more about volunteer opportunities.
            </p>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-slate-50/50">
      <Sidebar />
      
      <main className="flex-1 md:ml-64 p-4 md:p-8 space-y-8">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-display font-bold text-slate-900">Volunteers</h1>
            <p className="text-slate-500 mt-1">District leadership and volunteer officers</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {isLoading ? (
            Array(3).fill(0).map((_, i) => (
              <Card key={i} className="overflow-hidden border-slate-100">
                <CardHeader className="pb-2">
                  <Skeleton className="h-8 w-3/4" />
                </CardHeader>
                <CardContent>
                  <Skeleton className="h-4 w-full mb-2" />
                  <Skeleton className="h-4 w-2/3" />
                </CardContent>
              </Card>
            ))
          ) : (
            volunteerGroups.map((group) => {
              const Icon = group.icon;
              return (
                <Link key={group.id} href={`/volunteers/${group.id}`}>
                  <Card className="group cursor-pointer hover:shadow-xl transition-all duration-300 border-slate-200 hover:border-primary/20 h-full flex flex-col overflow-hidden bg-white">
                    <CardHeader className="pb-2">
                      <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-lg ${group.color} flex items-center justify-center`}>
                          <Icon className="w-5 h-5 text-white" />
                        </div>
                        <div>
                          <CardTitle className="text-xl font-display group-hover:text-primary transition-colors">
                            {group.name}
                          </CardTitle>
                          <p className="text-sm text-slate-500">{group.count} {group.count === 1 ? 'member' : 'members'}</p>
                        </div>
                      </div>
                    </CardHeader>
                    
                    <CardContent className="flex-1">
                      <p className="text-slate-500 text-sm leading-relaxed line-clamp-3">
                        {group.description}
                      </p>
                    </CardContent>
                    
                    <CardFooter className="border-t border-slate-50 pt-4 bg-slate-50/50 group-hover:bg-white transition-colors">
                      <div className="flex items-center text-sm font-medium text-indigo-600 group-hover:translate-x-1 transition-transform">
                        View Details <ArrowRight className="w-4 h-4 ml-1" />
                      </div>
                    </CardFooter>
                  </Card>
                </Link>
              );
            })
          )}
        </div>
      </main>
    </div>
  );
}
