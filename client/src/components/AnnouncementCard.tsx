import { format } from "date-fns";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Megaphone, CalendarDays } from "lucide-react";

interface AnnouncementCardProps {
  title: string;
  content: string;
  createdAt: string;
  chapterName?: string; // If undefined, it's a district announcement
}

export function AnnouncementCard({ title, content, createdAt, chapterName }: AnnouncementCardProps) {
  const isDistrict = !chapterName;

  return (
    <Card className="group overflow-hidden border border-border hover:shadow-lg transition-all duration-300">
      <div className={`h-1.5 w-full ${isDistrict ? "bg-[#aa182c]" : "bg-[#1a5632]"}`} />
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 mb-2">
              <Badge 
                variant={isDistrict ? "default" : "secondary"}
                className={isDistrict ? "bg-[#aa182c] hover:bg-[#8a1424]" : "bg-[#1a5632]/10 text-[#1a5632] hover:bg-[#1a5632]/20"}
              >
                {isDistrict ? (
                  <><Megaphone className="w-3 h-3 mr-1" /> District Announcement</>
                ) : (
                  <>{chapterName}</>
                )}
              </Badge>
              <span className="text-xs text-muted-foreground flex items-center gap-1">
                <CalendarDays className="w-3 h-3" />
                {format(new Date(createdAt), "MMM d, yyyy")}
              </span>
            </div>
            <CardTitle className="text-xl font-display leading-tight group-hover:text-primary transition-colors">
              {title}
            </CardTitle>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <p className="text-muted-foreground text-sm leading-relaxed line-clamp-3">
          {content}
        </p>
      </CardContent>
    </Card>
  );
}
