import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { DistrictSettings } from "@shared/schema";
import { useDistrict as useDistrictContext } from "@/contexts/DistrictContext";

export function useDistrict() {
  const { currentDistrict, isLoading } = useDistrictContext();
  
  return {
    data: currentDistrict,
    isLoading,
  };
}

export function useDistrictSettings() {
  return useQuery<DistrictSettings>({
    queryKey: ["/api/district"],
  });
}

export function useUpdateDistrictSettings() {
  return useMutation({
    mutationFn: async (data: Partial<DistrictSettings>) => {
      return apiRequest("PUT", "/api/district", data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/district"] });
    },
  });
}

export function useUpdateDistrict() {
  return useMutation({
    mutationFn: async ({ id, data }: { id: number; data: Record<string, unknown> }) => {
      return apiRequest("PUT", `/api/districts/${id}`, data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/districts"] });
    },
  });
}

export function useCreateDistrict() {
  return useMutation({
    mutationFn: async (data: { name: string; slug: string }) => {
      return apiRequest("POST", "/api/districts", data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/districts"] });
    },
  });
}

export function useDeleteDistrict() {
  return useMutation({
    mutationFn: async (id: number) => {
      return apiRequest("DELETE", `/api/districts/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/districts"] });
    },
  });
}
