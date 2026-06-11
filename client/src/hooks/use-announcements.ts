import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@shared/routes";
import type { InsertAnnouncement } from "@shared/schema";
import { useDistrict as useDistrictContext } from "@/contexts/DistrictContext";

export function useAnnouncements(chapterId?: number) {
  const { currentDistrict } = useDistrictContext();
  const districtId = currentDistrict?.id;
  
  return useQuery({
    queryKey: [api.announcements.list.path, districtId, chapterId],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (districtId) params.append("districtId", String(districtId));
      if (chapterId) params.append("chapterId", String(chapterId));
      
      const url = params.toString() 
        ? `${api.announcements.list.path}?${params.toString()}`
        : api.announcements.list.path;
        
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch announcements");
      return api.announcements.list.responses[200].parse(await res.json());
    },
    enabled: !!districtId,
  });
}

export function useCreateAnnouncement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: InsertAnnouncement) => {
      const validated = api.announcements.create.input.parse(data);
      const res = await fetch(api.announcements.create.path, {
        method: api.announcements.create.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validated),
        credentials: "include",
      });

      if (!res.ok) {
        if (res.status === 400) {
          const error = api.announcements.create.responses[400].parse(await res.json());
          throw new Error(error.message);
        }
        throw new Error("Failed to create announcement");
      }
      return api.announcements.create.responses[201].parse(await res.json());
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [api.announcements.list.path] });
    },
  });
}
