import { useQuery } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ListChecks } from "lucide-react";
import type { MonthlyPriority } from "@shared/schema";

export function MonthlyPrioritiesSection() {
  const { data: priorities = [], isLoading } = useQuery<MonthlyPriority[]>({
    queryKey: ["/api/monthly-priorities?activeOnly=true"],
  });

  if (isLoading || priorities.length === 0) {
    return null;
  }

  return (
    <section data-testid="section-monthly-priorities">
      <div className="flex items-center gap-2 mb-4">
        <ListChecks className="w-6 h-6 text-[#1a5632]" />
        <h2 className="text-2xl font-display font-bold">Monthly Priorities</h2>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {priorities.map((p) => (
          <Card key={p.id} data-testid={`card-priority-${p.id}`} className="hover-elevate">
            <CardContent className="p-5 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-semibold leading-snug" data-testid={`text-priority-title-${p.id}`}>{p.title}</h3>
                {p.monthLabel && <Badge variant="outline" className="shrink-0">{p.monthLabel}</Badge>}
              </div>
              {p.description && (
                <p className="text-sm text-muted-foreground whitespace-pre-wrap break-words">{p.description}</p>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </section>
  );
}
