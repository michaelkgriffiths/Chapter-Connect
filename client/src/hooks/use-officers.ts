import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { Officer, InsertOfficer } from "@shared/schema";

export function useOfficers(chapterId: number) {
  return useQuery<Officer[]>({
    queryKey: ["/api/chapters", chapterId, "officers"],
    queryFn: async () => {
      const res = await fetch(`/api/chapters/${chapterId}/officers`);
      if (!res.ok) throw new Error("Failed to fetch officers");
      return res.json();
    },
    enabled: !!chapterId,
  });
}

export function useCreateOfficer(chapterId: number) {
  return useMutation({
    mutationFn: async (officer: Omit<InsertOfficer, "chapterId">) => {
      const res = await apiRequest("POST", `/api/chapters/${chapterId}/officers`, officer);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/chapters", chapterId, "officers"] });
    },
  });
}

export function useUpdateOfficer(chapterId: number) {
  return useMutation({
    mutationFn: async ({ id, ...updates }: { id: number } & Partial<Omit<InsertOfficer, "chapterId">>) => {
      const res = await apiRequest("PUT", `/api/officers/${id}`, updates);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/chapters", chapterId, "officers"] });
    },
  });
}

export function useDeleteOfficer(chapterId: number) {
  return useMutation({
    mutationFn: async (id: number) => {
      await apiRequest("DELETE", `/api/officers/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/chapters", chapterId, "officers"] });
    },
  });
}
