import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { Commission } from "@shared/schema";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogClose } from "@/components/ui/dialog";
import { Crown, Plus, Pencil, Trash2, Loader2, ArrowLeft, Megaphone } from "lucide-react";
import { Link } from "wouter";
import { Sidebar } from "@/components/Sidebar";

export default function ManageCommissions() {
  const { user } = useAuth();
  const { toast } = useToast();

  const isAdmin = (user as any)?.isSystemAdmin === true;
  const userAllTypes: string[] = (user as any)?.allTypes || [(user as any)?.officerType].filter(Boolean);
  const isSEC = userAllTypes.includes("sec");
  const canManage = isAdmin || isSEC;

  const { data: commissions = [], isLoading } = useQuery<Commission[]>({
    queryKey: ['/api/commissions'],
  });

  const [isAddingCommission, setIsAddingCommission] = useState(false);
  const [newCommission, setNewCommission] = useState({ name: "", slug: "", description: "", meetingLink: "", isCommunications: false });
  const [editingCommission, setEditingCommission] = useState<Commission | null>(null);
  const [isCreatingCommission, setIsCreatingCommission] = useState(false);

  const handleAddCommission = async () => {
    if (!newCommission.name || !newCommission.slug) {
      toast({ title: "Error", description: "Name and slug are required.", variant: "destructive" });
      return;
    }
    setIsCreatingCommission(true);
    try {
      await apiRequest("POST", "/api/commissions", newCommission);
      await queryClient.invalidateQueries({ queryKey: ['/api/commissions'] });
      toast({ title: "Created", description: "Commission created successfully." });
      setNewCommission({ name: "", slug: "", description: "", meetingLink: "", isCommunications: false });
      setIsAddingCommission(false);
    } catch {
      toast({ title: "Error", description: "Failed to create commission.", variant: "destructive" });
    } finally {
      setIsCreatingCommission(false);
    }
  };

  const handleUpdateCommission = async () => {
    if (!editingCommission) return;
    try {
      await apiRequest("PUT", `/api/commissions/${editingCommission.id}`, {
        name: editingCommission.name,
        slug: editingCommission.slug,
        description: editingCommission.description,
        meetingLink: editingCommission.meetingLink,
        isCommunications: editingCommission.isCommunications,
      });
      await queryClient.invalidateQueries({ queryKey: ['/api/commissions'] });
      toast({ title: "Updated", description: "Commission updated successfully." });
      setEditingCommission(null);
    } catch {
      toast({ title: "Error", description: "Failed to update commission.", variant: "destructive" });
    }
  };

  const handleDeleteCommission = async (id: number) => {
    try {
      await apiRequest("DELETE", `/api/commissions/${id}`);
      await queryClient.invalidateQueries({ queryKey: ['/api/commissions'] });
      toast({ title: "Deleted", description: "Commission deleted successfully." });
    } catch {
      toast({ title: "Error", description: "Failed to delete commission.", variant: "destructive" });
    }
  };

  return (
    <div className="flex min-h-screen bg-slate-50">
      <Sidebar />
      <main className="flex-1 lg:ml-72 p-4 md:p-8">
        <div className="max-w-4xl mx-auto space-y-6">
          <div className="flex items-center gap-4 flex-wrap">
            <Link href="/settings">
              <Button variant="ghost" size="icon" data-testid="button-back-to-settings">
                <ArrowLeft className="w-5 h-5" />
              </Button>
            </Link>
            <div>
              <h1 className="text-3xl font-display font-bold text-slate-900" data-testid="text-page-title">Manage Commissions</h1>
              <p className="text-slate-500">Create, edit, and manage organizational commissions</p>
            </div>
          </div>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-4 flex-wrap">
              <div className="min-w-0">
                <CardTitle className="flex items-center gap-2">
                  <Crown className="w-5 h-5 text-amber-500" />
                  Commissions
                </CardTitle>
                <CardDescription>
                  Manage organizational commissions and their settings
                </CardDescription>
              </div>
              {canManage && (
              <Dialog open={isAddingCommission} onOpenChange={setIsAddingCommission}>
                <DialogTrigger asChild>
                  <Button data-testid="button-add-commission">
                    <Plus className="w-4 h-4 mr-2" /> Add Commission
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Add Commission</DialogTitle>
                  </DialogHeader>
                  <div className="space-y-4 py-4">
                    <div className="space-y-2">
                      <Label>Name *</Label>
                      <Input
                        value={newCommission.name}
                        onChange={(e) => setNewCommission(prev => ({ ...prev, name: e.target.value }))}
                        placeholder="Commission name"
                        data-testid="input-new-commission-name"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Slug *</Label>
                      <Input
                        value={newCommission.slug}
                        onChange={(e) => setNewCommission(prev => ({ ...prev, slug: e.target.value.toLowerCase().replace(/\s+/g, '-') }))}
                        placeholder="commission-slug"
                        data-testid="input-new-commission-slug"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Description</Label>
                      <Input
                        value={newCommission.description}
                        onChange={(e) => setNewCommission(prev => ({ ...prev, description: e.target.value }))}
                        placeholder="Brief description"
                        data-testid="input-new-commission-description"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Meeting Link</Label>
                      <Input
                        value={newCommission.meetingLink}
                        onChange={(e) => setNewCommission(prev => ({ ...prev, meetingLink: e.target.value }))}
                        placeholder="https://meet.google.com/..."
                        data-testid="input-new-commission-meeting-link"
                      />
                    </div>
                    <div className="flex items-start gap-2 rounded-lg border p-3">
                      <Checkbox
                        id="new-commission-communications"
                        checked={newCommission.isCommunications}
                        onCheckedChange={(v) => setNewCommission(prev => ({ ...prev, isCommunications: !!v }))}
                        data-testid="checkbox-new-commission-communications"
                      />
                      <div>
                        <Label htmlFor="new-commission-communications" className="cursor-pointer">Communications Commission</Label>
                        <p className="text-xs text-muted-foreground">Members can review chapter Spotlight posts submitted to fraternity media.</p>
                      </div>
                    </div>
                  </div>
                  <DialogFooter>
                    <DialogClose asChild>
                      <Button variant="outline">Cancel</Button>
                    </DialogClose>
                    <Button onClick={handleAddCommission} disabled={isCreatingCommission} data-testid="button-save-new-commission">
                      {isCreatingCommission ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
                      Add Commission
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
              )}
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="w-6 h-6 animate-spin" />
                </div>
              ) : commissions.length > 0 ? (
                <div className="space-y-3">
                  {commissions.map((commission) => (
                    <div key={commission.id} className="flex items-center justify-between p-4 bg-slate-50 rounded-xl border" data-testid={`card-commission-${commission.id}`}>
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-gradient-to-br from-amber-500 to-orange-500 flex items-center justify-center text-white font-bold">
                          <Crown className="w-5 h-5" />
                        </div>
                        <div>
                          <p className="font-medium" data-testid={`text-commission-name-${commission.id}`}>{commission.name}</p>
                          <div className="flex flex-wrap items-center gap-2 mt-1">
                            <Badge variant="secondary" className="text-xs">{commission.slug}</Badge>
                            {commission.isCommunications && (
                              <Badge className="text-xs bg-indigo-100 text-indigo-700 hover:bg-indigo-100 gap-1" data-testid={`badge-communications-${commission.id}`}>
                                <Megaphone className="w-3 h-3" /> Communications
                              </Badge>
                            )}
                            {commission.description && (
                              <span className="text-xs text-muted-foreground">{commission.description}</span>
                            )}
                          </div>
                        </div>
                      </div>
                      {canManage && (
                      <div className="flex items-center gap-2">
                        <Dialog open={editingCommission?.id === commission.id} onOpenChange={(open) => !open && setEditingCommission(null)}>
                          <DialogTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => setEditingCommission(commission)}
                              data-testid={`button-edit-commission-${commission.id}`}
                            >
                              <Pencil className="w-4 h-4" />
                            </Button>
                          </DialogTrigger>
                          <DialogContent>
                            <DialogHeader>
                              <DialogTitle>Edit Commission</DialogTitle>
                            </DialogHeader>
                            <div className="space-y-4 py-4">
                              <div className="space-y-2">
                                <Label>Name</Label>
                                <Input
                                  value={editingCommission?.name || ""}
                                  onChange={(e) => setEditingCommission(prev => prev ? { ...prev, name: e.target.value } : null)}
                                  data-testid="input-edit-commission-name"
                                />
                              </div>
                              <div className="space-y-2">
                                <Label>Slug</Label>
                                <Input
                                  value={editingCommission?.slug || ""}
                                  onChange={(e) => setEditingCommission(prev => prev ? { ...prev, slug: e.target.value.toLowerCase().replace(/\s+/g, '-') } : null)}
                                  data-testid="input-edit-commission-slug"
                                />
                              </div>
                              <div className="space-y-2">
                                <Label>Description</Label>
                                <Input
                                  value={editingCommission?.description || ""}
                                  onChange={(e) => setEditingCommission(prev => prev ? { ...prev, description: e.target.value } : null)}
                                  data-testid="input-edit-commission-description"
                                />
                              </div>
                              <div className="space-y-2">
                                <Label>Meeting Link</Label>
                                <Input
                                  value={editingCommission?.meetingLink || ""}
                                  onChange={(e) => setEditingCommission(prev => prev ? { ...prev, meetingLink: e.target.value } : null)}
                                  data-testid="input-edit-commission-meeting-link"
                                />
                              </div>
                              <div className="flex items-start gap-2 rounded-lg border p-3">
                                <Checkbox
                                  id="edit-commission-communications"
                                  checked={!!editingCommission?.isCommunications}
                                  onCheckedChange={(v) => setEditingCommission(prev => prev ? { ...prev, isCommunications: !!v } : null)}
                                  data-testid="checkbox-edit-commission-communications"
                                />
                                <div>
                                  <Label htmlFor="edit-commission-communications" className="cursor-pointer">Communications Commission</Label>
                                  <p className="text-xs text-muted-foreground">Members can review chapter Spotlight posts submitted to fraternity media.</p>
                                </div>
                              </div>
                            </div>
                            <DialogFooter>
                              <DialogClose asChild>
                                <Button variant="outline">Cancel</Button>
                              </DialogClose>
                              <Button onClick={handleUpdateCommission} data-testid="button-save-edit-commission">
                                Save Changes
                              </Button>
                            </DialogFooter>
                          </DialogContent>
                        </Dialog>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="text-red-500"
                          onClick={() => handleDeleteCommission(commission.id)}
                          data-testid={`button-delete-commission-${commission.id}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-center py-8 text-muted-foreground">
                  <Crown className="w-12 h-12 mx-auto mb-4 opacity-50" />
                  <p>No commissions created yet.</p>
                  {canManage && <p className="text-sm">Click "Add Commission" to create your first commission.</p>}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}