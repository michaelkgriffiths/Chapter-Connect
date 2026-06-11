import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, buildUrl } from "@shared/routes";
import type { ChapterMember, InsertChapterMember } from "@shared/schema";
import { apiRequest } from "@/lib/queryClient";

export function useChapterMembers(chapterId: number, memberType?: string) {
  return useQuery({
    queryKey: [api.members.list.path, chapterId, memberType],
    queryFn: async () => {
      const url = memberType
        ? `${buildUrl(api.members.list.path, { chapterId })}?memberType=${memberType}`
        : buildUrl(api.members.list.path, { chapterId });
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch members");
      return res.json() as Promise<ChapterMember[]>;
    },
    enabled: chapterId > 0,
  });
}

export function useCreateMember() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ chapterId, member }: { chapterId: number; member: Omit<InsertChapterMember, "chapterId"> }) => {
      const res = await apiRequest(
        api.members.create.method,
        buildUrl(api.members.create.path, { chapterId }),
        member
      );
      return res.json();
    },
    onSuccess: (_, { chapterId }) => {
      queryClient.invalidateQueries({ queryKey: [api.members.list.path, chapterId] });
    },
  });
}

export function useBulkCreateMembers(chapterId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: { members: Omit<InsertChapterMember, "chapterId">[] }) => {
      const res = await apiRequest(
        api.members.bulkCreate.method,
        buildUrl(api.members.bulkCreate.path, { chapterId }),
        data
      );
      return res.json() as Promise<{ created: number; updated: number; total: number }>;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [api.members.list.path, chapterId] });
    },
  });
}

export function useUpdateMember() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, updates }: { id: number; updates: Partial<InsertChapterMember> }) => {
      const res = await apiRequest(
        api.members.update.method,
        buildUrl(api.members.update.path, { id }),
        updates
      );
      return res.json() as Promise<ChapterMember>;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [api.members.list.path] });
    },
  });
}

export function useDeleteMember() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => {
      await apiRequest(
        api.members.delete.method,
        buildUrl(api.members.delete.path, { id })
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [api.members.list.path] });
    },
  });
}
