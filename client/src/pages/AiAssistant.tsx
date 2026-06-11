import { useState, useRef, useEffect } from "react";
import { Sidebar } from "@/components/Sidebar";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from "@/components/ui/resizable";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  Sparkles,
  MessageSquare,
  Search,
  Wrench,
  Send,
  Plus,
  Trash2,
  ExternalLink,
  Loader2,
  FileText,
  Video,
  Globe,
  User,
  Bot,
  Phone,
  Mail,
  MapPin,
  Navigation,
} from "lucide-react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { AiSource, AiChat, AiMessage } from "@shared/schema";

// ---------------- Shared types ----------------

type SearchHit = {
  chunkId: number;
  documentId: number;
  chunkIndex: number;
  content: string;
  similarity: number;
  document: {
    id: number;
    title: string;
    url: string;
    kind: string;
    sourceId: number;
    sourceTitle: string;
  };
};

type Citation = {
  documentId: number;
  title: string;
  url: string;
  sourceTitle: string;
  snippet: string;
  similarity: number;
  phones?: string[];
  emails?: string[];
  addresses?: string[];
  directionsUrl?: string;
};

function kindIcon(kind: string) {
  if (kind === "video") return <Video className="w-3.5 h-3.5" />;
  if (kind === "page") return <Globe className="w-3.5 h-3.5" />;
  return <FileText className="w-3.5 h-3.5" />;
}

// ---------------- Document Search ----------------

function DocumentSearchPanel() {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const { toast } = useToast();

  const searchMutation = useMutation({
    mutationFn: async (q: string) => {
      const res = await apiRequest("POST", "/api/ai/search", { query: q, k: 10 });
      return (await res.json()) as { hits: SearchHit[] };
    },
    onSuccess: (data) => setHits(data.hits),
    onError: (err: any) =>
      toast({ title: "Search failed", description: err?.message || "Unknown error", variant: "destructive" }),
  });

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    searchMutation.mutate(q);
  };

  return (
    <div className="space-y-4">
      <form onSubmit={onSubmit} className="flex gap-2">
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search documents (e.g. 'BIA reporting deadlines', 'ritual ceremony')"
          data-testid="input-ai-search"
          className="flex-1"
        />
        <Button type="submit" disabled={searchMutation.isPending} data-testid="button-ai-search">
          {searchMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
          <span className="ml-2">Search</span>
        </Button>
      </form>

      {hits !== null && (
        <div className="space-y-3">
          <div className="text-sm text-muted-foreground">
            {hits.length === 0 ? "No matches yet — try different words." : `${hits.length} result${hits.length === 1 ? "" : "s"}`}
          </div>
          {hits.map((h) => (
            <Card key={h.chunkId} className="border-0 shadow-sm" data-testid={`card-hit-${h.chunkId}`}>
              <CardContent className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <Badge variant="outline" className="gap-1">
                        {kindIcon(h.document.kind)}
                        {h.document.kind}
                      </Badge>
                      <Badge variant="secondary">{h.document.sourceTitle}</Badge>
                      <Badge variant="outline">{(h.similarity * 100).toFixed(0)}% match</Badge>
                    </div>
                    <a
                      href={h.document.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-violet-700 dark:text-violet-300 hover:underline inline-flex items-center gap-1"
                      data-testid={`link-doc-${h.document.id}`}
                    >
                      {h.document.title}
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
                <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap line-clamp-4">
                  {h.content}
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------- Chat ----------------

function ChatPanel() {
  const [activeChatId, setActiveChatId] = useState<number | null>(null);
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const isMobile = useIsMobile();
  const { toast } = useToast();

  const { data: chats = [] } = useQuery<AiChat[]>({
    queryKey: ["/api/ai/chats"],
  });

  const { data: chatData } = useQuery<{ chat: AiChat; messages: AiMessage[] }>({
    queryKey: ["/api/ai/chats", activeChatId, "messages"],
    queryFn: async () => {
      const res = await fetch(`/api/ai/chats/${activeChatId}/messages`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load chat");
      return res.json();
    },
    enabled: activeChatId !== null,
  });

  const messages = chatData?.messages || [];

  // Auto-scroll to bottom when messages change.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, activeChatId]);

  const sendMutation = useMutation({
    mutationFn: async (message: string) => {
      const res = await apiRequest("POST", "/api/ai/chat", {
        chatId: activeChatId,
        message,
      });
      return (await res.json()) as { chatId: number; userMessage: AiMessage; assistantMessage: AiMessage };
    },
    onSuccess: (data) => {
      setInput("");
      if (activeChatId !== data.chatId) setActiveChatId(data.chatId);
      queryClient.invalidateQueries({ queryKey: ["/api/ai/chats"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ai/chats", data.chatId, "messages"] });
    },
    onError: (err: any) => {
      // The server may have already persisted the user message + new chat row
      // before Claude failed — refetch so the UI stays in sync either way.
      queryClient.invalidateQueries({ queryKey: ["/api/ai/chats"] });
      if (activeChatId !== null) {
        queryClient.invalidateQueries({ queryKey: ["/api/ai/chats", activeChatId, "messages"] });
      }
      toast({ title: "Chat failed", description: err?.message || "Unknown error", variant: "destructive" });
    },
  });

  const deleteChatMutation = useMutation({
    mutationFn: async (id: number) => {
      await apiRequest("DELETE", `/api/ai/chats/${id}`);
    },
    onSuccess: (_, id) => {
      if (activeChatId === id) setActiveChatId(null);
      queryClient.invalidateQueries({ queryKey: ["/api/ai/chats"] });
    },
  });

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const msg = input.trim();
    if (!msg || sendMutation.isPending) return;
    sendMutation.mutate(msg);
  };

  const chatListCard = (
      <Card className="border-0 shadow-md flex flex-col min-h-0 h-full">
        <div className="p-3 border-b">
          <Button
            variant="outline"
            size="sm"
            className="w-full justify-start"
            onClick={() => {
              setActiveChatId(null);
              setInput("");
            }}
            data-testid="button-new-chat"
          >
            <Plus className="w-4 h-4 mr-2" /> New chat
          </Button>
        </div>
        <ScrollArea className="flex-1">
          <div className="p-2 space-y-1">
            {chats.length === 0 ? (
              <div className="text-xs text-muted-foreground p-2">No chats yet.</div>
            ) : (
              chats.map((c) => (
                <div
                  key={c.id}
                  className={`flex items-center gap-1 rounded-md text-sm ${
                    activeChatId === c.id ? "bg-violet-50 dark:bg-violet-900/20" : "hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveChatId(c.id)}
                    className="flex-1 text-left px-2 py-2 truncate"
                    data-testid={`button-chat-${c.id}`}
                  >
                    {c.title}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (confirm(`Delete "${c.title}"? This cannot be undone.`)) {
                        deleteChatMutation.mutate(c.id);
                      }
                    }}
                    className="p-1.5 mr-1 rounded text-muted-foreground hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-700/40"
                    title="Delete chat"
                    data-testid={`button-delete-chat-${c.id}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </ScrollArea>
      </Card>
  );

  const chatThreadCard = (
      <Card className="border-0 shadow-md flex flex-col min-h-0 h-full">
        {activeChatId !== null && chatData?.chat && (
          <div className="flex items-center justify-between gap-2 px-4 py-2 border-b">
            <div className="text-sm font-medium truncate" data-testid="text-active-chat-title">
              {chatData.chat.title}
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                if (confirm(`Delete "${chatData.chat.title}"? This cannot be undone.`)) {
                  deleteChatMutation.mutate(activeChatId);
                }
              }}
              data-testid="button-delete-active-chat"
              className="text-muted-foreground hover:text-foreground shrink-0"
            >
              <Trash2 className="w-4 h-4 mr-1.5" /> Delete chat
            </Button>
          </div>
        )}
        <ResizablePanelGroup direction="vertical" className="flex-1 min-h-0">
          <ResizablePanel defaultSize={78} minSize={30}>
            <div ref={scrollRef} className="h-full overflow-y-auto p-4 space-y-4">
          {messages.length === 0 && !sendMutation.isPending && (
            <div className="h-full flex flex-col items-center justify-center text-center text-muted-foreground">
              <Bot className="w-12 h-12 mb-3 opacity-40" />
              <div className="font-semibold text-foreground">Ask anything about Kappa Sigma</div>
              <div className="text-sm max-w-md mt-2">
                Try "What are the BIA reporting deadlines?" or "Summarize the colony resources." You can also look people
                up live — e.g. "What's the phone number for John Smith?" or "Find the Theta-Rho chapter." Answers cite
                their source.
              </div>
            </div>
          )}

          {messages.map((m) => {
            const citations = (m.citations as Citation[] | null) || [];
            const isUser = m.role === "user";
            const isDirectory = (m as any).mode === "directory";
            return (
              <div key={m.id} className={`flex gap-3 ${isUser ? "justify-end" : ""}`} data-testid={`message-${m.id}`}>
                {!isUser && (
                  <div className="w-8 h-8 rounded-full bg-violet-100 dark:bg-violet-900 flex items-center justify-center text-violet-600 dark:text-violet-300 shrink-0">
                    <Bot className="w-4 h-4" />
                  </div>
                )}
                <div className={`max-w-[80%] space-y-2 ${isUser ? "items-end" : ""}`}>
                  {!isUser && isDirectory && (
                    <Badge
                      variant="outline"
                      className="gap-1 border-emerald-300 text-emerald-700 dark:border-emerald-700 dark:text-emerald-300"
                      data-testid={`badge-directory-${m.id}`}
                    >
                      <Search className="w-3 h-3" /> Live kappasig.net directory
                    </Badge>
                  )}
                  <div
                    className={`px-4 py-2 rounded-2xl whitespace-pre-wrap break-words text-sm ${
                      isUser
                        ? "bg-violet-600 text-white rounded-br-sm"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-bl-sm"
                    }`}
                  >
                    {m.content}
                  </div>
                  {!isUser && citations.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[11px] uppercase tracking-wide text-muted-foreground font-semibold">
                        {isDirectory ? "Directory records" : "Sources"}
                      </div>
                      {citations.map((c, i) => {
                        const phones = c.phones || [];
                        const emails = c.emails || [];
                        const addresses = c.addresses || [];
                        const hasContact = phones.length > 0 || emails.length > 0 || addresses.length > 0;
                        if (isDirectory && hasContact) {
                          // Directory person card: outer wrapper is a div (not an
                          // anchor) so the dialable tel:/mailto:/map links nested
                          // inside remain valid HTML.
                          return (
                            <div
                              key={`${m.id}-${c.documentId}-${i}`}
                              className="rounded-md border bg-card p-2 text-xs"
                              data-testid={`citation-${m.id}-${i}`}
                            >
                              <a
                                href={c.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center gap-1.5 hover:underline"
                                data-testid={`citation-link-${m.id}-${i}`}
                              >
                                <span className="font-semibold text-violet-700 dark:text-violet-300">[{i + 1}]</span>
                                <span className="truncate">{c.title}</span>
                                <ExternalLink className="w-3 h-3 shrink-0 opacity-60" />
                              </a>
                              {c.snippet && (
                                <div className="text-muted-foreground mt-0.5 truncate">{c.sourceTitle}</div>
                              )}
                              <div className="mt-1.5 flex flex-wrap gap-1.5">
                                {phones.map((p, pi) => (
                                  <a
                                    key={`tel-${pi}`}
                                    href={`tel:${p.replace(/[^\d+]/g, "")}`}
                                    className="inline-flex items-center gap-1 rounded-full border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-900/30 px-2 py-0.5 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors"
                                    data-testid={`citation-phone-${m.id}-${i}-${pi}`}
                                  >
                                    <Phone className="w-3 h-3" /> {p}
                                  </a>
                                ))}
                                {emails.map((e, ei) => (
                                  <a
                                    key={`mail-${ei}`}
                                    href={`mailto:${e}`}
                                    className="inline-flex items-center gap-1 rounded-full border border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-900/30 px-2 py-0.5 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/50 transition-colors"
                                    data-testid={`citation-email-${m.id}-${i}-${ei}`}
                                  >
                                    <Mail className="w-3 h-3" /> {e}
                                  </a>
                                ))}
                                {addresses.map((a, ai) => (
                                  <a
                                    key={`map-${ai}`}
                                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(a)}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 rounded-full border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/30 px-2 py-0.5 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors"
                                    data-testid={`citation-address-${m.id}-${i}-${ai}`}
                                  >
                                    <MapPin className="w-3 h-3" /> {a}
                                  </a>
                                ))}
                                {(c.directionsUrl || addresses.length > 0) && (
                                  <a
                                    href={c.directionsUrl || `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(addresses[0])}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 rounded-full border border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-900/30 px-2 py-0.5 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors"
                                    data-testid={`citation-directions-${m.id}-${i}`}
                                  >
                                    <Navigation className="w-3 h-3" /> Directions
                                  </a>
                                )}
                              </div>
                            </div>
                          );
                        }
                        return (
                          <a
                            key={`${m.id}-${c.documentId}-${i}`}
                            href={c.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block rounded-md border bg-card hover:bg-slate-50 dark:hover:bg-slate-800/40 p-2 text-xs transition-colors"
                            data-testid={`citation-${m.id}-${i}`}
                          >
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-violet-700 dark:text-violet-300">[{i + 1}]</span>
                              <span className="truncate">{c.title}</span>
                              <ExternalLink className="w-3 h-3 shrink-0 opacity-60" />
                            </div>
                            <div className="text-muted-foreground mt-0.5 truncate">
                              {isDirectory
                                ? (c.snippet ? `${c.sourceTitle} · ${c.snippet}` : c.sourceTitle)
                                : `${c.sourceTitle} · ${(c.similarity * 100).toFixed(0)}% match`}
                            </div>
                          </a>
                        );
                      })}
                    </div>
                  )}
                </div>
                {isUser && (
                  <div className="w-8 h-8 rounded-full bg-slate-200 dark:bg-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 shrink-0">
                    <User className="w-4 h-4" />
                  </div>
                )}
              </div>
            );
          })}

          {sendMutation.isPending && (
            <div className="flex gap-3" data-testid="message-pending">
              <div className="w-8 h-8 rounded-full bg-violet-100 dark:bg-violet-900 flex items-center justify-center text-violet-600 dark:text-violet-300 shrink-0">
                <Bot className="w-4 h-4" />
              </div>
              <div className="px-4 py-2 rounded-2xl bg-slate-100 dark:bg-slate-800 text-sm text-muted-foreground inline-flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Thinking…
              </div>
            </div>
          )}
            </div>
          </ResizablePanel>

          <ResizableHandle withHandle />

          <ResizablePanel defaultSize={22} minSize={12}>
            <form onSubmit={onSubmit} className="h-full border-t p-3 flex gap-2">
              <Textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask a question…"
                data-testid="input-chat-message"
                className="resize-none h-full min-h-0"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    onSubmit(e as any);
                  }
                }}
              />
              <Button type="submit" disabled={!input.trim() || sendMutation.isPending} data-testid="button-send-chat" className="shrink-0">
                {sendMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              </Button>
            </form>
          </ResizablePanel>
        </ResizablePanelGroup>
      </Card>
  );

  if (isMobile) {
    return (
      <div className="grid grid-cols-1 gap-4 h-full">
        {chatListCard}
        {chatThreadCard}
      </div>
    );
  }

  return (
    <ResizablePanelGroup direction="horizontal" className="h-full">
      <ResizablePanel defaultSize={20} minSize={14}>
        {chatListCard}
      </ResizablePanel>
      <ResizableHandle withHandle className="mx-2" />
      <ResizablePanel defaultSize={80} minSize={40}>
        {chatThreadCard}
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}

// ---------------- Page ----------------

export default function AiAssistant() {
  const { user: authUser } = useAuth();
  const isSystemAdmin = (authUser as any)?.isSystemAdmin || false;

  const { data: sources = [] } = useQuery<AiSource[]>({
    queryKey: ["/api/ai/sources"],
  });

  const everScraped = sources.some((s) => s.lastScrapedAt);

  return (
    <div className="flex min-h-screen bg-slate-50/50 dark:bg-slate-900">
      <Sidebar />

      <main className="flex-1 md:ml-64 p-4 md:p-8 space-y-6 flex flex-col h-screen overflow-hidden">
        <div className="flex items-center gap-4">
          <div className="p-3 bg-violet-100 dark:bg-violet-900 rounded-xl text-violet-600 dark:text-violet-300">
            <Sparkles className="w-8 h-8" />
          </div>
          <div>
            <h1 className="text-3xl font-display font-bold text-slate-900 dark:text-white" data-testid="text-ai-title">
              AI Assistant
            </h1>
            <p className="text-slate-500 dark:text-slate-400">
              Ask questions about Kappa Sigma resources, training, and policies — answers cite the source.
            </p>
          </div>
        </div>

        {!everScraped && (
          <Card className="border-amber-200 bg-amber-50 dark:bg-amber-950/30">
            <CardContent className="p-4 flex items-start gap-3">
              <Wrench className="w-5 h-5 text-amber-600 mt-0.5" />
              <div className="text-sm text-amber-900 dark:text-amber-200">
                <div className="font-semibold">Knowledge base is empty.</div>
                <div>
                  {isSystemAdmin
                    ? "Go to Settings → AI Knowledge Base to import documents from kappasig.net."
                    : "An admin needs to import documents from kappasig.net before you can chat or search."}
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        <Tabs defaultValue="chat" className="w-full flex-1 flex flex-col min-h-0">
          <TabsList>
            <TabsTrigger value="chat" data-testid="tab-ai-chat">
              <MessageSquare className="w-4 h-4 mr-2" /> Chat
            </TabsTrigger>
            <TabsTrigger value="search" data-testid="tab-ai-search">
              <Search className="w-4 h-4 mr-2" /> Document Search
            </TabsTrigger>
          </TabsList>

          <TabsContent value="chat" className="mt-4 flex-1 min-h-0">
            <ChatPanel />
          </TabsContent>

          <TabsContent value="search" className="mt-4 flex-1 min-h-0 overflow-y-auto">
            <DocumentSearchPanel />
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
