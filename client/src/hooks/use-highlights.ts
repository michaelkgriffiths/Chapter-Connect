import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, buildUrl } from "@shared/routes";
import type { InsertChapterHighlight, ChapterHighlight } from "@shared/schema";
import { apiRequest } from "@/lib/queryClient";

export function useChapterHighlights(chapterId: number) {
  return useQuery<ChapterHighlight[]>({
    queryKey: ["/api/chapters", chapterId, "highlights"],
    queryFn: async () => {
      const res = await apiRequest("GET", buildUrl(api.highlights.list.path, { chapterId }));
      return res.json();
    },
    enabled: !!chapterId,
  });
}

export function useAllHighlights() {
  return useQuery<ChapterHighlight[]>({
    queryKey: ["/api/highlights"],
    queryFn: async () => {
      const res = await apiRequest("GET", api.highlights.listAll.path);
      return res.json();
    },
  });
}

export function useCreateHighlight() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: InsertChapterHighlight) => {
      const { chapterId, ...rest } = data;
      const res = await apiRequest(
        api.highlights.create.method,
        buildUrl(api.highlights.create.path, { chapterId }),
        rest
      );
      return res.json();
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["/api/chapters", variables.chapterId, "highlights"] });
      queryClient.invalidateQueries({ queryKey: ["/api/highlights"] });
    },
  });
}

export function useDeleteHighlight() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, chapterId }: { id: number; chapterId: number }) => {
      await apiRequest(api.highlights.delete.method, buildUrl(api.highlights.delete.path, { id }));
      return { id, chapterId };
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/chapters", data.chapterId, "highlights"] });
      queryClient.invalidateQueries({ queryKey: ["/api/highlights"] });
    },
  });
}
