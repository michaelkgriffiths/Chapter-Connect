import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useToast } from "@/hooks/use-toast";
import { Vote, Plus, ThumbsUp, ThumbsDown, Lock, Trash2, Users, ShieldCheck, CheckCircle2, X, ListChecks } from "lucide-react";
import type { ChapterVote } from "@shared/schema";

interface ChapterVotesProps {
  chapterId: number;
  canCreateVote: boolean;
}

interface VoteSummary {
  votedMemberIds: number[];
  yesCount: number;
  noCount: number;
  totalVotes: number;
  optionCounts: Record<string, number>;
}

interface ChapterMember {
  id: number;
  name: string;
  email: string | null;
  memberType: string;
}

const voteSchema = z.object({
  title: z.string().min(1, "Title is required"),
  description: z.string().optional(),
  voteType: z.enum(["yes_no", "multiple_choice"]),
});

type VoteFormData = z.infer<typeof voteSchema>;

const OPTION_COLORS = [
  "bg-blue-500", "bg-green-500", "bg-amber-500", "bg-purple-500",
  "bg-pink-500", "bg-cyan-500", "bg-orange-500", "bg-teal-500",
];

function VoteCard({ vote, chapterId, currentUserEmail, canManage }: {
  vote: ChapterVote;
  chapterId: number;
  currentUserEmail: string | null;
  canManage: boolean;
}) {
  const { toast } = useToast();
  const [selectedOption, setSelectedOption] = useState<string>("");
  const [voteToDelete, setVoteToDelete] = useState(false);

  const { data: summary = { votedMemberIds: [], yesCount: 0, noCount: 0, totalVotes: 0, optionCounts: {} } } = useQuery<VoteSummary>({
    queryKey: ['/api/votes', vote.id, 'responses'],
    queryFn: async () => {
      const res = await fetch(`/api/votes/${vote.id}/responses`, { credentials: 'include' });
      if (!res.ok) throw new Error('Failed to fetch responses');
      return res.json();
    },
  });

  const { data: members = [] } = useQuery<ChapterMember[]>({
    queryKey: ['/api/chapters', chapterId, 'members'],
    queryFn: async () => {
      const res = await fetch(`/api/chapters/${chapterId}/members`, { credentials: 'include' });
      if (!res.ok) throw new Error('Failed to fetch members');
      return res.json();
    },
  });

  const castVoteMutation = useMutation({
    mutationFn: async (voteValue: string) => {
      const res = await apiRequest("POST", `/api/votes/${vote.id}/responses`, {
        vote: voteValue,
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/votes', vote.id, 'responses'] });
      toast({ title: "Vote Cast", description: "Your vote has been recorded." });
      setSelectedOption("");
    },
    onError: (error: any) => {
      const msg = error?.message || "";
      if (msg.includes("409") || msg.includes("already")) {
        toast({ title: "Already Voted", description: "You have already voted on this item.", variant: "destructive" });
      } else if (msg.includes("403") || msg.includes("not a member")) {
        toast({ title: "Not Eligible", description: "You must be on the chapter roster to vote.", variant: "destructive" });
      } else {
        toast({ title: "Error", description: "Failed to cast vote.", variant: "destructive" });
      }
    },
  });

  const closeVoteMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("PATCH", `/api/chapters/${chapterId}/votes/${vote.id}/close`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/chapters', chapterId, 'votes'] });
      toast({ title: "Vote Closed", description: "Voting is now closed." });
    },
  });

  const deleteVoteMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("DELETE", `/api/chapters/${chapterId}/votes/${vote.id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/chapters', chapterId, 'votes'] });
      toast({ title: "Deleted", description: "Vote has been deleted." });
    },
  });

  const activeMembers = members.filter(m => m.memberType === "active" || m.memberType === "pledge");
  const currentMember = currentUserEmail
    ? members.find(m => m.email?.toLowerCase() === currentUserEmail.toLowerCase())
    : null;
  const hasVoted = currentMember ? summary.votedMemberIds.includes(currentMember.id) : false;

  const { yesCount, noCount, totalVotes, optionCounts } = summary;
  const yesPercent = totalVotes > 0 ? Math.round((yesCount / totalVotes) * 100) : 0;
  const isMultipleChoice = vote.voteType === "multiple_choice";

  return (
    <Card data-testid={`vote-card-${vote.id}`}>
      <div className={`h-1.5 w-full ${vote.isActive ? "bg-[#1a5632]" : "bg-muted"}`} />
      <CardContent className="p-4">
        <div className="flex justify-between items-start gap-4">
          <div className="flex-1">
            <div className="flex items-center gap-2 mb-1 flex-wrap">
              <h4 className="font-bold text-lg">{vote.title}</h4>
              {vote.isActive ? (
                <Badge variant="default" className="text-xs">Active</Badge>
              ) : (
                <Badge variant="secondary" className="text-xs">Closed</Badge>
              )}
              {isMultipleChoice && (
                <Badge variant="outline" className="text-xs">
                  <ListChecks className="w-3 h-3 mr-1" /> Multiple Choice
                </Badge>
              )}
            </div>
            {vote.description && <p className="text-sm text-muted-foreground mb-3">{vote.description}</p>}
          </div>
          {canManage && (
            <div className="flex gap-1">
              {vote.isActive && (
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={() => closeVoteMutation.mutate()}
                  disabled={closeVoteMutation.isPending}
                  data-testid={`button-close-vote-${vote.id}`}
                >
                  <Lock className="w-4 h-4" />
                </Button>
              )}
              <Button
                size="icon"
                variant="ghost"
                className="text-red-500"
                onClick={() => setVoteToDelete(true)}
                data-testid={`button-delete-vote-${vote.id}`}
              >
                <Trash2 className="w-4 h-4" />
              </Button>
            </div>
          )}
        </div>

        <div className="space-y-3 mt-2">
          {!isMultipleChoice && (
            <>
              <div className="flex items-center gap-4 text-sm">
                <div className="flex items-center gap-1">
                  <ThumbsUp className="w-4 h-4 text-green-600" />
                  <span className="font-medium">{yesCount} Yes</span>
                </div>
                <div className="flex items-center gap-1">
                  <ThumbsDown className="w-4 h-4 text-red-500" />
                  <span className="font-medium">{noCount} No</span>
                </div>
                <div className="flex items-center gap-1 text-muted-foreground">
                  <Users className="w-4 h-4" />
                  <span>{totalVotes} voted</span>
                </div>
              </div>

              {totalVotes > 0 && (
                <div className="space-y-1">
                  <div className="flex justify-between text-xs text-muted-foreground gap-2">
                    <span>Yes: {yesPercent}%</span>
                    <span>No: {100 - yesPercent}%</span>
                  </div>
                  <div className="flex h-2 rounded-full overflow-hidden bg-muted">
                    <div className="bg-green-500 transition-all" style={{ width: `${yesPercent}%` }} />
                    <div className="bg-red-400 transition-all" style={{ width: `${100 - yesPercent}%` }} />
                  </div>
                </div>
              )}
            </>
          )}

          {isMultipleChoice && vote.options && (
            <>
              <div className="flex items-center gap-1 text-sm text-muted-foreground">
                <Users className="w-4 h-4" />
                <span>{totalVotes} voted</span>
              </div>
              <div className="space-y-2">
                {vote.options.map((option, idx) => {
                  const count = optionCounts[option] || 0;
                  const percent = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
                  const colorClass = OPTION_COLORS[idx % OPTION_COLORS.length];
                  return (
                    <div key={option} className="space-y-1">
                      <div className="flex justify-between text-sm gap-2">
                        <span className="truncate">{option}</span>
                        <span className="text-muted-foreground shrink-0">{count} ({percent}%)</span>
                      </div>
                      <div className="h-2 rounded-full overflow-hidden bg-muted">
                        <div className={`${colorClass} transition-all h-full`} style={{ width: `${percent}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {vote.isActive && !hasVoted && currentMember && (
            <div className="pt-3 border-t space-y-3">
              <p className="text-sm font-medium">Cast your vote:</p>
              {!isMultipleChoice ? (
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    className="flex-1 text-green-600 border-green-200"
                    disabled={castVoteMutation.isPending}
                    onClick={() => castVoteMutation.mutate("yes")}
                    data-testid={`button-vote-yes-${vote.id}`}
                  >
                    <ThumbsUp className="w-4 h-4 mr-2" /> Yes
                  </Button>
                  <Button
                    variant="outline"
                    className="flex-1 text-red-500 border-red-200"
                    disabled={castVoteMutation.isPending}
                    onClick={() => castVoteMutation.mutate("no")}
                    data-testid={`button-vote-no-${vote.id}`}
                  >
                    <ThumbsDown className="w-4 h-4 mr-2" /> No
                  </Button>
                </div>
              ) : (
                <div className="space-y-3">
                  <RadioGroup value={selectedOption} onValueChange={setSelectedOption}>
                    {vote.options?.map((option) => (
                      <div key={option} className="flex items-center gap-2">
                        <RadioGroupItem value={option} id={`option-${vote.id}-${option}`} data-testid={`radio-option-${vote.id}-${option}`} />
                        <Label htmlFor={`option-${vote.id}-${option}`} className="cursor-pointer">{option}</Label>
                      </div>
                    ))}
                  </RadioGroup>
                  <Button
                    className="w-full"
                    disabled={!selectedOption || castVoteMutation.isPending}
                    onClick={() => castVoteMutation.mutate(selectedOption)}
                    data-testid={`button-submit-vote-${vote.id}`}
                  >
                    Submit Vote
                  </Button>
                </div>
              )}
            </div>
          )}

          {vote.isActive && hasVoted && (
            <div className="flex items-center gap-2 pt-3 border-t text-sm text-green-600">
              <CheckCircle2 className="w-4 h-4" />
              <span className="font-medium">You have voted</span>
            </div>
          )}

          {vote.isActive && !currentMember && (
            <div className="pt-3 border-t text-sm text-muted-foreground">
              You must be on the chapter roster to vote.
            </div>
          )}

          <div className="flex items-center gap-1.5 text-xs text-muted-foreground pt-1">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Votes are confidential - individual choices are not revealed</span>
          </div>
        </div>

        <AlertDialog open={voteToDelete} onOpenChange={setVoteToDelete}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete Vote</AlertDialogTitle>
              <AlertDialogDescription>
                Are you sure you want to delete this vote? All responses will be removed. This action cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={() => deleteVoteMutation.mutate()} className="bg-red-600">
                Delete
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardContent>
    </Card>
  );
}

export function ChapterVotes({ chapterId, canCreateVote }: ChapterVotesProps) {
  const { toast } = useToast();
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [optionInput, setOptionInput] = useState("");
  const [optionsList, setOptionsList] = useState<string[]>([]);

  const form = useForm<VoteFormData>({
    resolver: zodResolver(voteSchema),
    defaultValues: { title: "", description: "", voteType: "yes_no" },
  });

  const watchVoteType = form.watch("voteType");

  const { data: votes = [], isLoading } = useQuery<ChapterVote[]>({
    queryKey: ['/api/chapters', chapterId, 'votes'],
    queryFn: async () => {
      const res = await fetch(`/api/chapters/${chapterId}/votes`, { credentials: 'include' });
      if (!res.ok) throw new Error('Failed to fetch votes');
      return res.json();
    },
  });

  const { data: authUser } = useQuery<any>({
    queryKey: ['/api/auth/user'],
  });

  const currentUserEmail = authUser?.email || null;

  const createVoteMutation = useMutation({
    mutationFn: async (data: VoteFormData) => {
      const payload: any = {
        title: data.title,
        description: data.description,
        voteType: data.voteType,
      };
      if (data.voteType === "multiple_choice") {
        payload.options = optionsList;
      }
      const res = await apiRequest("POST", `/api/chapters/${chapterId}/votes`, payload);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/chapters', chapterId, 'votes'] });
      toast({ title: "Vote Created", description: "New vote item has been created." });
      setIsCreateOpen(false);
      form.reset();
      setOptionsList([]);
      setOptionInput("");
    },
    onError: (error: any) => {
      const msg = error?.message || "";
      if (msg.includes("403") || msg.includes("EC officers")) {
        toast({ title: "Not Authorized", description: "Only EC officers can create votes.", variant: "destructive" });
      } else {
        toast({ title: "Error", description: "Failed to create vote.", variant: "destructive" });
      }
    },
  });

  const addOption = () => {
    const trimmed = optionInput.trim();
    if (trimmed && !optionsList.includes(trimmed)) {
      setOptionsList([...optionsList, trimmed]);
      setOptionInput("");
    }
  };

  const removeOption = (idx: number) => {
    setOptionsList(optionsList.filter((_, i) => i !== idx));
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      addOption();
    }
  };

  const activeVotes = votes.filter(v => v.isActive);
  const closedVotes = votes.filter(v => !v.isActive);

  const canSubmitCreate = watchVoteType === "yes_no" || (watchVoteType === "multiple_choice" && optionsList.length >= 2);

  return (
    <div>
      <div className="flex justify-between items-center mb-6 gap-4 flex-wrap">
        <h3 className="text-xl font-bold font-display">Chapter Votes</h3>
        {canCreateVote && (
          <Dialog open={isCreateOpen} onOpenChange={(open) => {
            setIsCreateOpen(open);
            if (!open) {
              form.reset();
              setOptionsList([]);
              setOptionInput("");
            }
          }}>
            <DialogTrigger asChild>
              <Button data-testid="button-new-vote">
                <Plus className="w-4 h-4 mr-2" /> New Vote
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle>Create New Vote</DialogTitle>
              </DialogHeader>
              <Form {...form}>
                <form onSubmit={form.handleSubmit((data) => createVoteMutation.mutate(data))} className="space-y-4">
                  <FormField control={form.control} name="title" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Vote Subject</FormLabel>
                      <FormControl>
                        <Input placeholder="e.g. Approve new budget proposal" {...field} data-testid="input-vote-title" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="description" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Description (Optional)</FormLabel>
                      <FormControl>
                        <Textarea placeholder="Additional details about this vote..." className="h-20" {...field} data-testid="input-vote-description" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="voteType" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Vote Type</FormLabel>
                      <Select onValueChange={field.onChange} defaultValue={field.value}>
                        <FormControl>
                          <SelectTrigger data-testid="select-vote-type">
                            <SelectValue placeholder="Select vote type" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="yes_no">Yes / No</SelectItem>
                          <SelectItem value="multiple_choice">Choose One (Multiple Choice)</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )} />

                  {watchVoteType === "multiple_choice" && (
                    <div className="space-y-3">
                      <Label>Options</Label>
                      <div className="flex gap-2">
                        <Input
                          placeholder="Type an option and press Enter"
                          value={optionInput}
                          onChange={(e) => setOptionInput(e.target.value)}
                          onKeyDown={handleKeyDown}
                          data-testid="input-vote-option"
                        />
                        <Button type="button" variant="outline" onClick={addOption} data-testid="button-add-option">
                          Add
                        </Button>
                      </div>
                      {optionsList.length > 0 && (
                        <div className="space-y-1.5">
                          {optionsList.map((opt, idx) => (
                            <div key={idx} className="flex items-center justify-between gap-2 p-2 rounded-md bg-muted/50">
                              <span className="text-sm">{opt}</span>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-6 w-6"
                                onClick={() => removeOption(idx)}
                                data-testid={`button-remove-option-${idx}`}
                              >
                                <X className="w-3 h-3" />
                              </Button>
                            </div>
                          ))}
                        </div>
                      )}
                      {optionsList.length < 2 && (
                        <p className="text-xs text-muted-foreground">Add at least 2 options</p>
                      )}
                    </div>
                  )}

                  <Button
                    type="submit"
                    className="w-full"
                    disabled={createVoteMutation.isPending || !canSubmitCreate}
                    data-testid="button-create-vote"
                  >
                    Create Vote
                  </Button>
                </form>
              </Form>
            </DialogContent>
          </Dialog>
        )}
      </div>

      {isLoading ? (
        <div className="p-8 text-center">Loading votes...</div>
      ) : votes.length === 0 ? (
        <div className="p-12 text-center border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-md">
          <Vote className="w-12 h-12 mx-auto text-slate-300 mb-4" />
          <p className="text-muted-foreground">No votes created yet.</p>
          <p className="text-sm text-muted-foreground mt-1">
            {canCreateVote ? "Create a vote and let members participate." : "EC officers can create votes for chapter members."}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {activeVotes.length > 0 && (
            <div className="space-y-3">
              <h4 className="text-sm font-medium text-muted-foreground uppercase tracking-wide">Active Votes</h4>
              {activeVotes.map(v => (
                <VoteCard key={v.id} vote={v} chapterId={chapterId} currentUserEmail={currentUserEmail} canManage={canCreateVote} />
              ))}
            </div>
          )}
          {closedVotes.length > 0 && (
            <div className="space-y-3">
              <h4 className="text-sm font-medium text-muted-foreground uppercase tracking-wide">Closed Votes</h4>
              {closedVotes.map(v => (
                <VoteCard key={v.id} vote={v} chapterId={chapterId} currentUserEmail={currentUserEmail} canManage={canCreateVote} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
