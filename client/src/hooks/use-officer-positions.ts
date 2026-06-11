import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { OfficerPosition } from "@shared/schema";

export function useOfficerPositions(type?: string) {
  return useQuery<OfficerPosition[]>({
    queryKey: ["/api/officer-positions", type],
    queryFn: async () => {
      const url = type ? `/api/officer-positions?type=${type}` : "/api/officer-positions";
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch positions");
      return res.json();
    },
  });
}

export function useCreateOfficerPosition() {
  return useMutation({
    mutationFn: async (data: { code: string; name: string; type: string; sortOrder?: number }) => {
      const res = await apiRequest("POST", "/api/officer-positions", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/officer-positions"] });
    },
  });
}

export function useUpdateOfficerPosition() {
  return useMutation({
    mutationFn: async ({ id, ...data }: { id: number; code?: string; name?: string; type?: string; sortOrder?: number; isActive?: boolean }) => {
      const res = await apiRequest("PUT", `/api/officer-positions/${id}`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/officer-positions"] });
    },
  });
}

export function useDeleteOfficerPosition() {
  return useMutation({
    mutationFn: async (id: number) => {
      await apiRequest("DELETE", `/api/officer-positions/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/officer-positions"] });
    },
  });
}
