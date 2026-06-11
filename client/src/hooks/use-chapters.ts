import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, buildUrl } from "@shared/routes";
import type { InsertChapter } from "@shared/schema";
import { useDistrict as useDistrictContext } from "@/contexts/DistrictContext";

export function useChapters() {
  const { currentDistrict } = useDistrictContext();
  const districtId = currentDistrict?.id;
  
  return useQuery({
    queryKey: [api.chapters.list.path, districtId],
    queryFn: async () => {
      const url = districtId 
        ? `${api.chapters.list.path}?districtId=${districtId}`
        : api.chapters.list.path;
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch chapters");
      return api.chapters.list.responses[200].parse(await res.json());
    },
    enabled: !!districtId,
  });
}

export function useAllChapters() {
  return useQuery({
    queryKey: [api.chapters.list.path, "all"],
    queryFn: async () => {
      const res = await fetch(api.chapters.list.path, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch chapters");
      return api.chapters.list.responses[200].parse(await res.json());
    },
  });
}

export function useChapter(id: number) {
  return useQuery({
    queryKey: [api.chapters.get.path, id],
    queryFn: async () => {
      const url = buildUrl(api.chapters.get.path, { id });
      const res = await fetch(url, { credentials: "include" });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error("Failed to fetch chapter");
      return api.chapters.get.responses[200].parse(await res.json());
    },
    enabled: !!id,
  });
}

export function useCreateChapter() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (chapter: InsertChapter) => {
      const validated = api.chapters.create.input.parse(chapter);
      const res = await fetch(api.chapters.create.path, {
        method: api.chapters.create.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validated),
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to create chapter");
      return api.chapters.create.responses[201].parse(await res.json());
    },
    onSuccess: () => {
      // Invalidate all chapter queries - both filtered and "all"
      queryClient.invalidateQueries({ queryKey: [api.chapters.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.chapters.list.path, "all"] });
    },
  });
}

export function useUpdateChapter() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...updates }: { id: number } & Partial<InsertChapter>) => {
      const url = buildUrl(api.chapters.update.path, { id });
      const validated = api.chapters.update.input.parse(updates);
      
      const res = await fetch(url, {
        method: api.chapters.update.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validated),
        credentials: "include",
      });

      if (!res.ok) throw new Error("Failed to update chapter");
      return api.chapters.update.responses[200].parse(await res.json());
    },
    onSuccess: (_, { id }) => {
      queryClient.invalidateQueries({ queryKey: [api.chapters.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.chapters.list.path, "all"] });
      queryClient.invalidateQueries({ queryKey: [api.chapters.get.path, id] });
    },
  });
}

export function useDeleteChapter() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => {
      const url = buildUrl(api.chapters.delete.path, { id });
      const res = await fetch(url, {
        method: api.chapters.delete.method,
        credentials: "include",
      });
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.message || "Failed to delete chapter");
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [api.chapters.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.chapters.list.path, "all"] });
    },
  });
}
