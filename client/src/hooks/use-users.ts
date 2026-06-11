import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { User } from "@shared/schema";

export function useUsers() {
  return useQuery<User[]>({
    queryKey: ["/api/users"],
  });
}

export function useUpdateUserRole() {
  return useMutation({
    mutationFn: async ({ id, ...data }: { id: number; role?: string; officerRole?: string | null; chapterId?: number | null }) => {
      return apiRequest("PATCH", `/api/users/${id}/role`, data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/users"] });
      queryClient.invalidateQueries({ queryKey: ["/api/chapters"] });
    },
  });
}
