import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { RefreshCw, Cloud, Key, Trash2, AlertCircle, CheckCircle2, AlertTriangle } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";

interface SalesforceSyncButtonProps {
  chapterId: number;
  chapterSalesforceId?: string | null;
}

export function SalesforceSyncButton({ chapterId, chapterSalesforceId }: SalesforceSyncButtonProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [showCredsDialog, setShowCredsDialog] = useState(false);
  const [showSyncDialog, setShowSyncDialog] = useState(false);
  const [sfUsername, setSfUsername] = useState("");
  const [sfPassword, setSfPassword] = useState("");
  const [sfChapterId, setSfChapterId] = useState(chapterSalesforceId || "");
  const [syncResult, setSyncResult] = useState<{ added: number; updated: number; skipped: number; total: number } | null>(null);

  const { data: credStatus } = useQuery<{ hasSaved: boolean; username: string | null }>({
    queryKey: ["/api/salesforce/credentials/status"],
  });

  const saveCreds = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/salesforce/credentials", { username: sfUsername, password: sfPassword }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/salesforce/credentials/status"] });
      toast({ title: "Credentials saved", description: "Your KappaSig.net login is stored securely." });
      setShowCredsDialog(false);
      setSfPassword("");
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const removeCreds = useMutation({
    mutationFn: async () => apiRequest("DELETE", "/api/salesforce/credentials"),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/salesforce/credentials/status"] });
      toast({ title: "Credentials removed" });
    },
  });

  const updateSalesforceId = useMutation({
    mutationFn: async (sfId: string) =>
      apiRequest("PATCH", `/api/chapters/${chapterId}/salesforce-id`, { salesforceId: sfId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/chapters"] });
      queryClient.invalidateQueries({ queryKey: ["/api/chapters", chapterId] });
    },
  });

  const syncRoster = useMutation({
    mutationFn: async () => {
      if (sfChapterId && sfChapterId !== chapterSalesforceId) {
        await updateSalesforceId.mutateAsync(sfChapterId);
      }
      return apiRequest("POST", `/api/salesforce/sync/${chapterId}`);
    },
    onSuccess: async (res: Response) => {
      const data = await res.json();
      setSyncResult(data);
      queryClient.invalidateQueries({ queryKey: ["/api/chapters", chapterId, "members"] });
      queryClient.invalidateQueries({ queryKey: [`/api/chapters/${chapterId}/members`] });
    },
    onError: (e: any) => {
      toast({ title: "Sync failed", description: e.message, variant: "destructive" });
      setShowSyncDialog(false);
    },
  });

  const handleOpenSync = () => {
    setSyncResult(null);
    setShowSyncDialog(true);
  };

  const handleSync = () => {
    if (!sfChapterId.trim()) {
      toast({ title: "Chapter ID required", description: "Enter the Salesforce Account ID for this chapter.", variant: "destructive" });
      return;
    }
    syncRoster.mutate();
  };

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => credStatus?.hasSaved ? handleOpenSync() : setShowCredsDialog(true)}
        data-testid="button-salesforce-sync"
        className="gap-1.5"
      >
        <Cloud className="w-4 h-4" />
        KappaSig.net Sync
      </Button>

      {/* Credentials Dialog */}
      <Dialog open={showCredsDialog} onOpenChange={setShowCredsDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Key className="w-5 h-5" />
              Your KappaSig.net Login
            </DialogTitle>
            <DialogDescription>
              Enter your kappasig.net username and password. Your password is stored encrypted and only used to authenticate with the Salesforce Community.
            </DialogDescription>
          </DialogHeader>

          {credStatus?.hasSaved && (
            <div className="flex items-center gap-2 p-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-md text-sm text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
              <span>Saved as <strong>{credStatus.username}</strong></span>
              <Button
                variant="ghost"
                size="icon"
                className="ml-auto h-7 w-7 text-destructive"
                onClick={() => { removeCreds.mutate(); setShowCredsDialog(false); }}
                data-testid="button-remove-sf-creds"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </div>
          )}

          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="sf-username">Username (email)</Label>
              <Input
                id="sf-username"
                placeholder="your@email.com"
                value={sfUsername}
                onChange={e => setSfUsername(e.target.value)}
                data-testid="input-sf-username"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sf-password">Password</Label>
              <Input
                id="sf-password"
                type="password"
                placeholder="••••••••"
                value={sfPassword}
                onChange={e => setSfPassword(e.target.value)}
                onKeyDown={e => e.key === "Enter" && saveCreds.mutate()}
                data-testid="input-sf-password"
              />
            </div>
          </div>

          <div className="flex items-start gap-2 p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-md text-xs text-amber-700 dark:text-amber-300">
            <AlertCircle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
            <span>These are your personal kappasig.net credentials. They are encrypted with AES-256 and never shared.</span>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCredsDialog(false)}>Cancel</Button>
            <Button
              onClick={() => saveCreds.mutate()}
              disabled={!sfUsername.trim() || !sfPassword.trim() || saveCreds.isPending}
              data-testid="button-save-sf-creds"
            >
              {saveCreds.isPending ? "Saving…" : "Save & Continue"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Sync Dialog */}
      <Dialog open={showSyncDialog} onOpenChange={(open) => { if (!syncRoster.isPending) setShowSyncDialog(open); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <RefreshCw className="w-5 h-5" />
              Sync Roster from KappaSig.net
            </DialogTitle>
            <DialogDescription>
              Logged in as <strong>{credStatus?.username}</strong>. New members will be added to Actives.
            </DialogDescription>
          </DialogHeader>

          {syncResult ? (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="p-3 bg-emerald-50 dark:bg-emerald-950/30 rounded-md border border-emerald-200 dark:border-emerald-800">
                  <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-300">{syncResult.added}</div>
                  <div className="text-xs text-muted-foreground mt-1">Added</div>
                </div>
                <div className="p-3 bg-blue-50 dark:bg-blue-950/30 rounded-md border border-blue-200 dark:border-blue-800">
                  <div className="text-2xl font-bold text-blue-700 dark:text-blue-300">{syncResult.skipped}</div>
                  <div className="text-xs text-muted-foreground mt-1">Already exist</div>
                </div>
                <div className="p-3 bg-muted rounded-md border">
                  <div className="text-2xl font-bold">{syncResult.total}</div>
                  <div className="text-xs text-muted-foreground mt-1">Total in SF</div>
                </div>
              </div>
              <p className="text-sm text-muted-foreground text-center">
                Sync complete. {syncResult.added > 0 ? `${syncResult.added} new member(s) added to the roster.` : "No new members to add."}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="sf-chapter-id">Salesforce Chapter Account ID</Label>
                <Input
                  id="sf-chapter-id"
                  placeholder="001i000000yoDjaAAE"
                  value={sfChapterId}
                  onChange={e => setSfChapterId(e.target.value)}
                  data-testid="input-sf-chapter-id"
                />
                <p className="text-xs text-muted-foreground">
                  The Salesforce Account ID for this chapter — found in the kappasig.net URL after <code>id=</code>
                </p>
              </div>
              <div className="flex items-start gap-2 p-3 bg-muted/50 rounded-md text-xs text-muted-foreground">
                <AlertCircle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                <span>Only members not already in the roster (matched by email) will be added. No duplicates, no deletions.</span>
              </div>
            </div>
          )}

          <DialogFooter>
            {syncResult ? (
              <Button onClick={() => setShowSyncDialog(false)} data-testid="button-sync-done">Done</Button>
            ) : (
              <>
                <Button variant="outline" onClick={() => { setShowCredsDialog(true); setShowSyncDialog(false); }} size="sm">
                  Change Login
                </Button>
                <Button
                  onClick={handleSync}
                  disabled={syncRoster.isPending || !sfChapterId.trim()}
                  data-testid="button-run-sync"
                >
                  {syncRoster.isPending ? (
                    <><RefreshCw className="w-4 h-4 mr-1.5 animate-spin" /> Syncing…</>
                  ) : (
                    <><RefreshCw className="w-4 h-4 mr-1.5" /> Sync Now</>
                  )}
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
