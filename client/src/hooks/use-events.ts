import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { Event, InsertEvent } from "@shared/schema";
import { useDistrict as useDistrictContext } from "@/contexts/DistrictContext";

export function useEvents(filters?: { scope?: string; chapterIds?: number[] }, enabled: boolean = true) {
  const { currentDistrict } = useDistrictContext();
  const districtId = currentDistrict?.id;
  
  const params = new URLSearchParams();
  if (districtId) params.append("districtId", String(districtId));
  if (filters?.scope && filters.scope !== "none") {
    params.append("scope", filters.scope);
  }
  if (filters?.chapterIds?.length) {
    params.append("chapterIds", filters.chapterIds.join(","));
  }
  
  const path = params.toString() ? `/api/events?${params.toString()}` : "/api/events";
  
  return useQuery<Event[]>({
    queryKey: ["/api/events", districtId, filters],
    queryFn: async () => {
      const res = await fetch(path, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch events");
      return res.json();
    },
    enabled: enabled && !!districtId,
  });
}

export function useEvent(id: number | undefined) {
  return useQuery<Event>({
    queryKey: ["/api/events", id],
    queryFn: async () => {
      const res = await fetch(`/api/events/${id}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch event");
      return res.json();
    },
    enabled: !!id,
  });
}

export function useCreateEvent() {
  return useMutation({
    mutationFn: async (data: InsertEvent) => {
      return apiRequest("POST", "/api/events", data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/events"] });
    },
  });
}

export function useUpdateEvent() {
  return useMutation({
    mutationFn: async ({ id, ...data }: { id: number } & Partial<InsertEvent>) => {
      return apiRequest("PUT", `/api/events/${id}`, data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/events"] });
    },
  });
}

export function useDeleteEvent() {
  return useMutation({
    mutationFn: async (id: number) => {
      return apiRequest("DELETE", `/api/events/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/events"] });
    },
  });
}
