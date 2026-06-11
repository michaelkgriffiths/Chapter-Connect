import { useState, useRef, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { MessageCircle, Send, Users, Wifi, WifiOff, LogIn, LogOut } from "lucide-react";
import { formatDistanceToNow } from "date-fns";

interface ChatMessage {
  id: string;
  roomId: string;
  senderName: string;
  senderId: string;
  content: string;
  timestamp: number;
}

interface ActiveUser {
  id: string;
  name: string;
}

interface ChapterChatProps {
  chapterName: string;
  userId: string;
  messages: ChatMessage[];
  activeUsers: ActiveUser[];
  isConnected: boolean;
  isJoined: boolean;
  onJoin: () => void;
  onLeave: () => void;
  onSendMessage: (content: string) => void;
}

export function ChapterChat({
  chapterName,
  userId,
  messages,
  activeUsers,
  isConnected,
  isJoined,
  onJoin,
  onLeave,
  onSendMessage,
}: ChapterChatProps) {
  const [inputValue, setInputValue] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleSend = () => {
    if (inputValue.trim()) {
      onSendMessage(inputValue);
      setInputValue("");
      inputRef.current?.focus();
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  if (!isJoined) {
    return (
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <MessageCircle className="w-5 h-5 text-primary" />
            <CardTitle className="text-lg font-display">Live Chat</CardTitle>
          </div>
          <CardDescription>
            Join the chat to talk with other {chapterName} members in real-time.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <MessageCircle className="w-16 h-16 text-primary/30 mb-4" />
            <h3 className="text-lg font-semibold mb-2">Join the Conversation</h3>
            <p className="text-sm text-muted-foreground mb-6 max-w-sm">
              Messages are ephemeral - they disappear when you leave the chat. 
              Your messages will be visible to others currently in the chat.
            </p>
            <Button onClick={onJoin} size="lg" data-testid="button-join-chat">
              <LogIn className="w-4 h-4 mr-2" />
              Join Chat
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <MessageCircle className="w-5 h-5 text-primary" />
            <CardTitle className="text-lg font-display">Live Chat</CardTitle>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant={isConnected ? "default" : "secondary"} className="gap-1">
              {isConnected ? (
                <>
                  <Wifi className="w-3 h-3" />
                  Connected
                </>
              ) : (
                <>
                  <WifiOff className="w-3 h-3" />
                  Reconnecting...
                </>
              )}
            </Badge>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                  <Badge variant="outline" className="gap-1 cursor-pointer" data-testid="badge-online-count">
                    <Users className="w-3 h-3" />
                    {activeUsers.length} online
                  </Badge>
                </span>
              </TooltipTrigger>
              <TooltipContent side="bottom" align="end" className="max-w-xs">
                <div className="space-y-1">
                  <p className="font-semibold text-xs">Online Members</p>
                  {activeUsers.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No one is online</p>
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {activeUsers.map((user) => (
                        <Badge key={user.id} variant="secondary" className="text-xs">
                          {user.name}{user.id === userId ? " (You)" : ""}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
              </TooltipContent>
            </Tooltip>
            <Button 
              variant="ghost" 
              size="sm" 
              onClick={onLeave}
              data-testid="button-leave-chat"
            >
              <LogOut className="w-4 h-4 mr-1" />
              Leave
            </Button>
          </div>
        </div>
        <CardDescription>
          Messages disappear when you leave. Chat live with other {chapterName} members.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ScrollArea className="h-64 rounded-md border p-4">
          {messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-muted-foreground">
              <MessageCircle className="w-10 h-10 opacity-30 mb-2" />
              <p className="text-sm">No messages yet</p>
              <p className="text-xs opacity-70">Be the first to say something!</p>
            </div>
          ) : (
            <div className="space-y-3">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  data-testid={`message-${msg.id}`}
                  className={`flex flex-col ${
                    msg.senderId === userId ? "items-end" : "items-start"
                  }`}
                >
                  <div
                    className={`max-w-[80%] rounded-lg px-3 py-2 ${
                      msg.senderId === userId
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted"
                    }`}
                  >
                    <p className={`text-xs font-semibold mb-1 ${
                      msg.senderId === userId ? "text-primary-foreground/80" : "text-foreground/70"
                    }`}>
                      {msg.senderName}
                      {msg.senderId === userId && " (You)"}
                    </p>
                    <p className="text-sm break-words">{msg.content}</p>
                  </div>
                  <span className="text-xs text-muted-foreground mt-1">
                    {formatDistanceToNow(msg.timestamp, { addSuffix: true })}
                  </span>
                </div>
              ))}
              <div ref={messagesEndRef} />
            </div>
          )}
        </ScrollArea>

        {activeUsers.length > 1 && (
          <div className="flex flex-wrap gap-1">
            <span className="text-xs text-muted-foreground">Online:</span>
            {activeUsers.filter(u => u.id !== userId).slice(0, 5).map((user) => (
              <Badge key={user.id} variant="secondary" className="text-xs">
                {user.name}
              </Badge>
            ))}
            {activeUsers.length > 6 && (
              <Badge variant="secondary" className="text-xs">
                +{activeUsers.length - 6} more
              </Badge>
            )}
          </div>
        )}

        <div className="flex gap-2">
          <Input
            ref={inputRef}
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={handleKeyPress}
            placeholder="Type a message..."
            disabled={!isConnected}
            data-testid="input-chat-message"
          />
          <Button
            onClick={handleSend}
            disabled={!isConnected || !inputValue.trim()}
            size="icon"
            data-testid="button-send-message"
          >
            <Send className="w-4 h-4" />
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
