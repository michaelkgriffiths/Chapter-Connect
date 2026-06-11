import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, buildUrl, type InsertSocialLink } from "@shared/routes";

export function useCreateSocialLink() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: InsertSocialLink) => {
      const validated = api.socialLinks.create.input.parse(data);
      const res = await fetch(api.socialLinks.create.path, {
        method: api.socialLinks.create.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validated),
        credentials: "include",
      });

      if (!res.ok) throw new Error("Failed to create social link");
      return api.socialLinks.create.responses[201].parse(await res.json());
    },
    onSuccess: (data) => {
      // Invalidate the chapter query since social links are nested there
      queryClient.invalidateQueries({ 
        queryKey: [api.chapters.get.path, data.chapterId] 
      });
    },
  });
}

export function useDeleteSocialLink() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, chapterId }: { id: number; chapterId: number }) => {
      const url = buildUrl(api.socialLinks.delete.path, { id });
      const res = await fetch(url, { 
        method: api.socialLinks.delete.method,
        credentials: "include" 
      });

      if (!res.ok) throw new Error("Failed to delete social link");
    },
    onSuccess: (_, { chapterId }) => {
      queryClient.invalidateQueries({ 
        queryKey: [api.chapters.get.path, chapterId] 
      });
    },
  });
}
