import { useQuery, useMutation } from "@tanstack/react-query";
import { api } from "@shared/routes";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { InsertDistrictOfficer } from "@shared/schema";
import { useDistrict as useDistrictContext } from "@/contexts/DistrictContext";

const BASE_PATH = api.districtOfficers.list.path;

export function useDistrictOfficers() {
  const { currentDistrict } = useDistrictContext();
  const districtId = currentDistrict?.id;
  
  const path = districtId 
    ? `${BASE_PATH}?districtId=${districtId}`
    : BASE_PATH;
  
  return useQuery({
    queryKey: [BASE_PATH, districtId],
    queryFn: async () => {
      const res = await fetch(path, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch district officers");
      return res.json();
    },
    enabled: !!districtId,
  });
}

export function useAllDistrictOfficers() {
  return useQuery({
    queryKey: [BASE_PATH, "all"],
    queryFn: async () => {
      const res = await fetch(BASE_PATH, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch district officers");
      return res.json();
    },
  });
}

export function useDistrictOfficersWithPositions() {
  const { currentDistrict } = useDistrictContext();
  const districtId = currentDistrict?.id;
  
  const basePath = "/api/district-officers/with-positions";
  const path = districtId 
    ? `${basePath}?districtId=${districtId}`
    : basePath;
  
  return useQuery({
    queryKey: [basePath, districtId],
    queryFn: async () => {
      const res = await fetch(path, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch district officers");
      return res.json();
    },
    enabled: !!districtId,
  });
}

export function useCreateDistrictOfficer() {
  return useMutation({
    mutationFn: async (officer: InsertDistrictOfficer) => {
      const res = await apiRequest("POST", api.districtOfficers.create.path, officer);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [BASE_PATH] });
      queryClient.invalidateQueries({ queryKey: ["/api/district-officers/with-positions"] });
    },
  });
}

export function useUpdateDistrictOfficer() {
  return useMutation({
    mutationFn: async ({ id, ...updates }: { id: number } & Partial<InsertDistrictOfficer>) => {
      const path = api.districtOfficers.update.path.replace(':id', String(id));
      const res = await apiRequest("PUT", path, updates);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [BASE_PATH] });
      queryClient.invalidateQueries({ queryKey: ["/api/district-officers/with-positions"] });
    },
  });
}

export function useDeleteDistrictOfficer() {
  return useMutation({
    mutationFn: async (id: number) => {
      const path = api.districtOfficers.delete.path.replace(':id', String(id));
      await apiRequest("DELETE", path);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [BASE_PATH] });
      queryClient.invalidateQueries({ queryKey: ["/api/district-officers/with-positions"] });
    },
  });
}
