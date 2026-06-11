import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";

interface AuthUser {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  officerType: "chapter" | "district" | "sec" | "member";
  officerRole: string;
  chapterId: number | null;
  chapterName: string | null;
  districtId: number | null;
  isImpersonating?: boolean;
  impersonatedBy?: string;
}

async function fetchUser(): Promise<AuthUser | null> {
  const response = await fetch("/api/auth/user", {
    credentials: "include",
  });

  if (response.status === 401) {
    return null;
  }

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`${response.status}: ${text.substring(0, 100)}`);
  }

  const contentType = response.headers.get("content-type");
  if (!contentType || !contentType.includes("application/json")) {
    const text = await response.text();
    throw new Error(`Expected JSON but got ${contentType || 'unknown'}: ${text.substring(0, 100)}`);
  }

  return response.json();
}

async function logout(): Promise<void> {
  await fetch("/api/auth/logout", {
    method: "POST",
    credentials: "include",
  });
  window.location.href = "/login";
}

export function useAuth() {
  const queryClient = useQueryClient();
  const { data: user, isLoading, isError, error } = useQuery<AuthUser | null>({
    queryKey: ["/api/auth/user"],
    queryFn: fetchUser,
    retry: false,
    staleTime: Infinity,
    gcTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
    refetchOnReconnect: false,
  });

  const logoutMutation = useMutation({
    mutationFn: logout,
    onSuccess: () => {
      queryClient.setQueryData(["/api/auth/user"], null);
    },
  });

  const stopImpersonationMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/auth/stop-impersonate", {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to stop impersonation");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
      window.location.reload();
    },
  });

  return {
    user,
    isLoading,
    isError,
    error,
    isAuthenticated: !!user,
    isImpersonating: user?.isImpersonating ?? false,
    logout: logoutMutation.mutate,
    isLoggingOut: logoutMutation.isPending,
    stopImpersonation: stopImpersonationMutation.mutate,
    isStoppingImpersonation: stopImpersonationMutation.isPending,
  };
}

export type { AuthUser };
