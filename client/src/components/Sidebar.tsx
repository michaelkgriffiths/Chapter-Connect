import { useState } from "react";
import { Link, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import {
  LayoutDashboard,
  CalendarDays,
  Building2,
  Menu,
  Settings,
  MessageSquare,
  LogIn,
  LogOut,
  Users,
  ChevronDown,
  ChevronRight,
  MapPin,
  Inbox,
  FolderOpen,
  Briefcase,
  ExternalLink,
  DollarSign,
  BookOpen,
  Heart,
  Sparkles,
  Shield,
  UserCircle,
  Megaphone,
} from "lucide-react";
import { Button } from "./ui/button";
import { Sheet, SheetContent, SheetTrigger } from "./ui/sheet";
import { Badge } from "./ui/badge";
import { useAuth } from "@/hooks/use-auth";
import { useDistrictSettings } from "@/hooks/use-district";
import { useDistrict as useDistrictContext } from "@/contexts/DistrictContext";
import { useAllChapters } from "@/hooks/use-chapters";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "./ui/collapsible";
import ksCrestSidebar from "@assets/logos/ks_crest_sidebar2.png";
import { MyQRCodeDialog } from "@/components/MyQRCode";
import { PnmExchangeDialog } from "@/components/PnmExchangeDialog";

interface SidebarProps {
  className?: string;
}

interface Chapter {
  id: number;
  name: string;
  districtId: number;
}

interface NavContentProps {
  location: string;
  portalName: string;
  navItems: { label: string; href: string; icon: React.ElementType }[];
  isAuthenticated: boolean;
  displayName: string;
  initials: string;
  user: { email?: string } | null | undefined;
  logout: () => void;
  isLoggingOut: boolean;
  handleLogin: () => void;
  districts: { id: number; name: string }[];
  chapters: Chapter[];
  showChaptersNav: boolean;
  unreadMessageCount: number;
  showSettings: boolean;
  canAccessAdmin: boolean;
  isChapterUser: boolean;
  userChapterId: number | null;
  canUsePnmExchange: boolean;
}

function NavContent({
  location,
  portalName,
  navItems,
  isAuthenticated,
  displayName,
  initials,
  user,
  logout,
  isLoggingOut,
  handleLogin,
  districts,
  chapters,
  showChaptersNav,
  unreadMessageCount,
  showSettings,
  canAccessAdmin,
  isChapterUser,
  userChapterId,
  canUsePnmExchange,
}: NavContentProps) {
  const [expandedDistricts, setExpandedDistricts] = useState<number[]>([]);

  const toggleDistrict = (districtId: number) => {
    setExpandedDistricts(prev =>
      prev.includes(districtId) ? prev.filter(id => id !== districtId) : [...prev, districtId]
    );
  };

  // Group chapters by district
  const chaptersByDistrict = districts.reduce((acc, district) => {
    acc[district.id] = chapters.filter(c => c.districtId === district.id).sort((a, b) => a.name.localeCompare(b.name));
    return acc;
  }, {} as Record<number, Chapter[]>);

  return (
    <div className="flex flex-col h-full bg-[#1a5632] text-white">
      <Link href={isChapterUser ? "/welcome" : "/"}>
        <div className="p-6 border-b border-[#2a6642] cursor-pointer hover:bg-[#2a6642]/50 transition-colors">
          <div className="flex items-center gap-3">
            <img src={ksCrestSidebar} alt="Kappa Sigma" className="h-12 w-auto" />
            <div className="flex-1 min-w-0">
              <h1 className="text-xl font-display font-bold text-white">
                Kappa Sigma
              </h1>
              <p className="text-xs text-white/70 font-medium truncate">{portalName}</p>
            </div>
          </div>
        </div>
      </Link>

      <nav className="flex-1 p-4 space-y-2 overflow-y-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = location === item.href;
          
          return (
            <Link key={item.href} href={item.href}>
              <div
                className={cn(
                  "flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-200 group cursor-pointer",
                  isActive
                    ? "bg-[#aa182c] text-white shadow-lg" 
                    : "hover:bg-[#2a6642] text-white/80 hover:text-white"
                )}
              >
                <Icon className="w-5 h-5" />
                <span className="font-medium">{item.label}</span>
              </div>
            </Link>
          );
        })}

        {/* GCM External Link */}
        <a
          href="https://next.greekcapitalmanagement.com/login"
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-200 group cursor-pointer hover:bg-[#2a6642] text-white/80 hover:text-white"
          data-testid="nav-gcm"
        >
          <DollarSign className="w-5 h-5" />
          <span className="font-medium">GCM Finances</span>
          <ExternalLink className="w-3.5 h-3.5 ml-auto opacity-60" />
        </a>

        {/* SAJ Donations External Link */}
        <a
          href="https://donate.sajgiving.com/"
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-200 group cursor-pointer hover:bg-[#2a6642] text-white/80 hover:text-white"
          data-testid="nav-saj-donations"
        >
          <Heart className="w-5 h-5" />
          <span className="font-medium">SAJ Donations</span>
          <ExternalLink className="w-3.5 h-3.5 ml-auto opacity-60" />
        </a>

        {/* Resources */}
        <Link href="/files">
          <div
            className={cn(
              "flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-200 group cursor-pointer",
              location === "/files"
                ? "bg-[#aa182c] text-white shadow-lg"
                : "hover:bg-[#2a6642] text-white/80 hover:text-white"
            )}
            data-testid="nav-resources"
          >
            <FolderOpen className="w-5 h-5" />
            <span className="font-medium">Resources</span>
          </div>
        </Link>

        {/* Training Material */}
        <Link href="/training">
          <div
            className={cn(
              "flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-200 group cursor-pointer",
              location === "/training"
                ? "bg-[#aa182c] text-white shadow-lg"
                : "hover:bg-[#2a6642] text-white/80 hover:text-white"
            )}
            data-testid="nav-training"
          >
            <BookOpen className="w-5 h-5" />
            <span className="font-medium">Training Material</span>
          </div>
        </Link>

        {/* Inbox with Unread Badge */}
        {isAuthenticated && (
          <Link href="/communications?tab=inbox">
            <div
              className={cn(
                "flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-200 group cursor-pointer relative",
                location.startsWith("/communications")
                  ? "bg-[#aa182c] text-white shadow-lg" 
                  : "hover:bg-[#2a6642] text-white/80 hover:text-white"
              )}
              data-testid="nav-inbox"
            >
              <Inbox className="w-5 h-5" />
              <span className="font-medium">Inbox</span>
              {unreadMessageCount > 0 && (
                <Badge 
                  variant="destructive" 
                  className="ml-auto h-5 min-w-5 p-0 flex items-center justify-center text-xs bg-red-500"
                >
                  {unreadMessageCount > 99 ? "99+" : unreadMessageCount}
                </Badge>
              )}
            </div>
          </Link>
        )}

        {/* Hierarchical Districts & Chapters Menu */}
        {showChaptersNav && districts.length > 0 && (
          <div className="pt-2 border-t border-[#2a6642] mt-2">
            <p className="px-4 py-2 text-xs font-semibold text-white/50 uppercase tracking-wider">
              Districts & Chapters
            </p>
            {districts.sort((a, b) => a.name.localeCompare(b.name)).map((district) => {
              const districtChapters = chaptersByDistrict[district.id] || [];
              const isExpanded = expandedDistricts.includes(district.id);
              const hasActiveChapter = districtChapters.some(c => location === `/chapters/${c.id}`);

              return (
                <Collapsible
                  key={district.id}
                  open={isExpanded}
                  onOpenChange={() => toggleDistrict(district.id)}
                >
                  <CollapsibleTrigger asChild>
                    <div
                      className={cn(
                        "flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all duration-200 cursor-pointer",
                        hasActiveChapter || location === `/districts/${district.id}`
                          ? "bg-[#2a6642] text-white"
                          : "hover:bg-[#2a6642] text-white/80 hover:text-white"
                      )}
                      data-testid={`nav-district-${district.id}`}
                    >
                      <MapPin className="w-4 h-4" />
                      <span className="flex-1 font-medium text-sm">{district.name}</span>
                      <span className="text-xs text-white/50 mr-1">{districtChapters.length}</span>
                      {isExpanded ? (
                        <ChevronDown className="w-4 h-4 text-white/50" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-white/50" />
                      )}
                    </div>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <div className="ml-4 pl-4 border-l border-[#2a6642] space-y-1 py-1">
                      {/* District Dashboard Link */}
                      <Link href={`/districts/${district.id}`}>
                        <div
                          className={cn(
                            "flex items-center gap-2 px-3 py-2 rounded-lg transition-all duration-200 cursor-pointer",
                            location === `/districts/${district.id}`
                              ? "bg-[#aa182c] text-white shadow-md"
                              : "hover:bg-[#2a6642] text-white/70 hover:text-white"
                          )}
                          data-testid={`nav-district-dashboard-${district.id}`}
                        >
                          <LayoutDashboard className="w-3.5 h-3.5" />
                          <span className="text-sm">Dashboard</span>
                        </div>
                      </Link>
                      {/* Chapter Links */}
                      {districtChapters.map((chapter) => {
                        const isChapterActive = location === `/chapters/${chapter.id}`;
                        return (
                          <Link key={chapter.id} href={`/chapters/${chapter.id}`}>
                            <div
                              className={cn(
                                "flex items-center gap-2 px-3 py-2 rounded-lg transition-all duration-200 cursor-pointer",
                                isChapterActive
                                  ? "bg-[#aa182c] text-white shadow-md"
                                  : "hover:bg-[#2a6642] text-white/70 hover:text-white"
                              )}
                              data-testid={`nav-chapter-${chapter.id}`}
                            >
                              <Building2 className="w-3.5 h-3.5" />
                              <span className="text-sm truncate">{chapter.name}</span>
                            </div>
                          </Link>
                        );
                      })}
                      {districtChapters.length === 0 && (
                        <p className="px-3 py-2 text-xs text-white/40">No chapters</p>
                      )}
                    </div>
                  </CollapsibleContent>
                </Collapsible>
              );
            })}
          </div>
        )}
        
        {/* Admin + Settings section */}
        {(canAccessAdmin || showSettings) && (
          <div className="mt-auto pt-4 border-t border-[#2a6642]/50 space-y-1">
            {canAccessAdmin && (
              <Link href="/admin">
                <div
                  className={cn(
                    "flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-200 group cursor-pointer",
                    location === "/admin"
                      ? "bg-[#aa182c] text-white shadow-lg"
                      : "hover:bg-[#2a6642] text-white/80 hover:text-white"
                  )}
                  data-testid="nav-admin"
                >
                  <Shield className="w-5 h-5" />
                  <span className="font-medium">Admin</span>
                </div>
              </Link>
            )}
            {showSettings && (
            <Link href="/settings">
              <div
                className={cn(
                  "flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-200 group cursor-pointer",
                  location === "/settings" || location === "/manage-commissions"
                    ? "bg-[#aa182c] text-white shadow-lg" 
                    : "hover:bg-[#2a6642] text-white/80 hover:text-white"
                )}
                data-testid="nav-settings"
              >
                <Settings className="w-5 h-5" />
                <span className="font-medium">Settings</span>
              </div>
            </Link>
            )}
          </div>
        )}
      </nav>

      <div className="p-4 border-t border-[#2a6642]">
        {isAuthenticated ? (
          <div className="bg-[#0f3d22] rounded-xl p-4">
            <p className="text-xs font-semibold text-white/70 uppercase tracking-wider mb-2">Logged in as</p>
            {userChapterId ? (
              <MyQRCodeDialog
                chapterId={userChapterId}
                trigger={
                  <button className="flex items-center gap-3 w-full text-left cursor-pointer rounded-lg p-1 -m-1 hover:bg-[#2a6642]/60 transition-colors" data-testid="button-user-qr-code">
                    <div className="w-8 h-8 rounded-full bg-white flex items-center justify-center text-xs font-bold text-[#1a5632] shrink-0">
                      {initials}
                    </div>
                    <div className="overflow-hidden flex-1">
                      <p className="text-sm font-medium truncate text-white">{displayName}</p>
                      <p className="text-xs text-white/60 truncate">{user?.email}</p>
                    </div>
                  </button>
                }
              />
            ) : (
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-white flex items-center justify-center text-xs font-bold text-[#1a5632]">
                  {initials}
                </div>
                <div className="overflow-hidden flex-1">
                  <p className="text-sm font-medium truncate text-white">{displayName}</p>
                  <p className="text-xs text-white/60 truncate">{user?.email}</p>
                </div>
              </div>
            )}
            {canUsePnmExchange && (
              <PnmExchangeDialog
                chapterId={userChapterId ?? undefined}
                trigger={
                  <button
                    className="mt-3 w-full text-xs font-medium text-white/80 hover:text-white bg-[#2a6642]/40 hover:bg-[#2a6642]/70 rounded-md py-2 px-3 transition-colors"
                    data-testid="button-sidebar-pnm-exchange"
                  >
                    + Exchange Contact with PNM
                  </button>
                }
              />
            )}
            <Button 
              onClick={() => logout()} 
              disabled={isLoggingOut}
              variant="ghost" 
              size="sm" 
              className="w-full mt-3 text-white/80 hover:text-white hover:bg-[#2a6642]"
              data-testid="button-logout"
            >
              <LogOut className="w-4 h-4 mr-2" />
              {isLoggingOut ? "Logging out..." : "Logout"}
            </Button>
          </div>
        ) : (
          <div className="bg-[#0f3d22] rounded-xl p-4">
            <p className="text-xs font-semibold text-white/70 uppercase tracking-wider mb-2">Welcome</p>
            <p className="text-sm text-white/80 mb-3">Sign in to access all features</p>
            <Button 
              onClick={handleLogin}
              className="w-full bg-white text-[#1a5632] hover:bg-white/90"
              data-testid="button-login"
            >
              <LogIn className="w-4 h-4 mr-2" />
              Sign In
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

export function Sidebar({ className }: SidebarProps) {
  const [location] = useLocation();
  const { user, isAuthenticated, logout, isLoggingOut } = useAuth();
  const { data: portalSettings } = useDistrictSettings();
  const { districts } = useDistrictContext();
  const { data: allChapters = [] } = useAllChapters();
  const { data: mediaAccess = { canReview: false } } = useQuery<{ canReview: boolean }>({
    queryKey: ["/api/media/can-review"],
    enabled: isAuthenticated,
  });
  const { data: unreadCount = { count: 0 } } = useQuery<{ count: number }>({
    queryKey: ["/api/portal-messages/unread-count"],
    enabled: isAuthenticated,
    refetchInterval: 30000,
  });
  const portalName = portalSettings?.name || "Portal";
  const displayName = user?.name || user?.email?.split('@')[0] || 'Guest';
  const initials = isAuthenticated ? displayName.substring(0, 2).toUpperCase() : 'G';

  const handleLogin = () => {
    window.location.href = "/login";
  };

  const userAllTypes = (user as any)?.allTypes || [(user as any)?.officerType].filter(Boolean);
  const userAllRoles = (user as any)?.allRoles || [(user as any)?.officerRole].filter(Boolean);
  const userOfficerType = (user as any)?.officerType;
  const isDGM = userAllRoles.includes("DGM") || userAllRoles.includes("ADGM");
  const isSystemAdmin = (user as any)?.isSystemAdmin === true;
  const isSEC = userAllTypes.includes("sec");
  const isCommissioner = userAllRoles.includes("COMM");
  const canAccessSettings = (user as any)?.canAccessSettings === true;
  const isChapterUser = userOfficerType === "member" || userOfficerType === "chapter";

  const userChapterId = user?.chapterId;
  const userDistrictId = (user as any)?.districtId;

  // District-only users: DGMs/ADGMs who are NOT SEC officers and NOT admins
  // They should only see their own district and its chapters
  const isDistrictOnly = isDGM && !isSEC && !isSystemAdmin;

  // Filter districts and chapters based on role
  const visibleDistricts = isDistrictOnly && userDistrictId
    ? districts.filter(d => d.id === userDistrictId)
    : districts;

  const visibleChapters = isDistrictOnly && userDistrictId
    ? (allChapters as Chapter[]).filter(c => c.districtId === userDistrictId)
    : (allChapters as Chapter[]);

  // Show full districts/chapters tree only for non-chapter users
  const showChaptersNav = !isChapterUser;
  
  // Settings access: DGMs, System Admins, or officers with explicit canAccessSettings permission
  const showSettings = isDGM || isSystemAdmin || canAccessSettings;
  // Admin area: SEC, staff (system admins), and commissioners.
  const canAccessAdmin = isSEC || isCommissioner || isSystemAdmin;

  const navItems = [
    ...(isChapterUser && userDistrictId ? [{ label: "My District", href: `/districts/${userDistrictId}`, icon: MapPin }] : []),
    ...(isChapterUser && userChapterId ? [{ label: "My Chapter", href: `/chapters/${userChapterId}`, icon: Building2 }] : []),
    ...(!isChapterUser ? [{ label: "Volunteers", href: "/volunteers", icon: Users }] : []),
    ...(isChapterUser ? [{ label: "Fraternity", href: "/volunteers", icon: Users }] : []),
    ...(isChapterUser ? [{ label: "My Profile", href: "/profile", icon: UserCircle }] : []),
    { label: "Calendar", href: "/calendar", icon: CalendarDays },
    ...(mediaAccess.canReview ? [{ label: "Media Submissions", href: "/media-submissions", icon: Megaphone }] : []),
    { label: "AI Assistant", href: "/ai-assistant", icon: Sparkles },
    { label: "Job Board", href: "/job-board", icon: Briefcase },
  ];

  const navContentProps = {
    location,
    portalName,
    navItems,
    isAuthenticated,
    displayName,
    initials,
    user,
    logout,
    isLoggingOut,
    handleLogin,
    districts: visibleDistricts,
    chapters: visibleChapters,
    showChaptersNav,
    unreadMessageCount: unreadCount.count,
    showSettings,
    canAccessAdmin,
    isChapterUser,
    userChapterId: userChapterId ? Number(userChapterId) : null,
    canUsePnmExchange: !!(userChapterId || isDGM || isSEC || userAllRoles.includes("AA") || userAllRoles.includes("AAA")),
  };

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className={cn("hidden md:block w-64 fixed inset-y-0 z-50", className)}>
        <NavContent {...navContentProps} />
      </aside>

      {/* Mobile Trigger */}
      <div className="md:hidden fixed top-4 left-4 z-50">
        <Sheet>
          <SheetTrigger asChild>
            <Button size="icon" variant="outline" className="bg-[#1a5632] border-[#2a6642] text-white">
              <Menu className="w-5 h-5" />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="p-0 w-64 bg-[#1a5632] border-r-[#2a6642]">
            <NavContent {...navContentProps} />
          </SheetContent>
        </Sheet>
      </div>
    </>
  );
}
