import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { ShieldAlert, X } from "lucide-react";

export function ImpersonationBanner() {
  const { user, isImpersonating, stopImpersonation, isStoppingImpersonation } = useAuth();

  if (!isImpersonating || !user) return null;

  return (
    <>
      <div
        className="fixed top-0 left-0 right-0 z-[9999] bg-amber-500 text-black py-2 px-4 flex items-center justify-center gap-3 shadow-md"
        data-testid="banner-impersonation"
      >
        <ShieldAlert className="w-4 h-4 flex-shrink-0" />
        <span className="text-sm font-medium truncate">
          Impersonating: <strong>{user.name}</strong> ({user.email}) — {(user as any)?.allRoles?.join(", ") || user.officerRole || user.officerType}
        </span>
        <Button
          size="sm"
          variant="destructive"
          onClick={() => stopImpersonation()}
          disabled={isStoppingImpersonation}
          data-testid="button-stop-impersonation"
        >
          {isStoppingImpersonation ? "Restoring..." : "Stop Impersonation"}
          <X className="w-3 h-3 ml-1" />
        </Button>
      </div>
      <div className="h-10" />
    </>
  );
}
