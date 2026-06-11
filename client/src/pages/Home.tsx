import { Sidebar } from "@/components/Sidebar";
import { Button } from "@/components/ui/button";
import { MonthlyPrioritiesSection } from "@/components/MonthlyPrioritiesSection";
import { Video, CalendarPlus } from "lucide-react";
import { Link } from "wouter";
import { useDistrict, useDistrictSettings } from "@/hooks/use-district";
import ksCrestHorizontal from "@assets/logos/ks_crest_horizontal_transparent.png";

export default function Home() {
  const { data: district } = useDistrict();
  const { data: portalSettings } = useDistrictSettings();
  const portalName = portalSettings?.name || "Portal";

  return (
    <div className="flex min-h-screen bg-background">
      <Sidebar />
      
      <main className="flex-1 md:ml-64 p-4 sm:p-6 lg:p-8 space-y-8">
        {/* Hero Section */}
        <section className="relative overflow-hidden rounded-2xl sm:rounded-3xl bg-[#1a5632] text-white p-6 sm:p-8 lg:p-12 shadow-2xl">
          <div className="absolute top-0 right-0 w-96 h-96 bg-[#2a6642] rounded-full blur-3xl opacity-40 -mr-20 -mt-20"></div>
          <div className="absolute bottom-0 left-0 w-72 h-72 bg-[#0f3d22] rounded-full blur-3xl opacity-40 -ml-20 -mb-20"></div>
          
          <div className="relative z-10 flex flex-col lg:flex-row items-center gap-6 lg:gap-8">
            <div className="flex-shrink-0">
              <img src={ksCrestHorizontal} alt="Kappa Sigma Fraternity" className="w-48 sm:w-64 lg:w-72 h-auto" />
            </div>
            <div className="flex-1 min-w-0 text-center lg:text-left">
              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-display font-bold mb-4 tracking-tight text-white break-words">
                Welcome to the{" "}
                <span className="text-white">
                  {portalName} Portal
                </span>
              </h1>
              <p className="text-white/80 text-base sm:text-lg mb-8 max-w-xl mx-auto lg:mx-0">
                Coordinate activities, manage meetings, and stay connected across all chapters in our district.
              </p>
              <div className="flex flex-wrap justify-center lg:justify-start gap-4">
                {(district as any)?.portalMeetingLink && (
                  <a href={(district as any).portalMeetingLink} target="_blank" rel="noopener noreferrer">
                    <Button size="lg" className="bg-indigo-600 hover:bg-indigo-700 text-white border-0 shadow-lg" data-testid="button-join-portal-meeting">
                      <Video className="w-4 h-4 mr-2" /> Join Meeting Room
                    </Button>
                  </a>
                )}
                <div className="flex flex-col gap-2">
                  <Link href="/calendar">
                    <Button size="lg" variant="outline" className="border-white/30 text-white hover:bg-white/10 w-full">
                      Fraternity Calendar
                    </Button>
                  </Link>
                  {(district as any)?.portalCalendarId && (
                    <a href="/api/calendar/portal/feed.ics" data-testid="link-portal-ical-subscribe">
                      <Button size="lg" variant="outline" className="border-white/30 text-white hover:bg-white/10 w-full">
                        <CalendarPlus className="w-4 h-4 mr-2" /> Subscribe to Calendar
                      </Button>
                    </a>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Monthly Priorities */}
        <MonthlyPrioritiesSection />
      </main>
    </div>
  );
}
