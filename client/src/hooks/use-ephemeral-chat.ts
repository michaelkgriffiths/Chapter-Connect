import { useState, useEffect, useCallback, useRef } from "react";

interface ChatMessage {
  id: string;
  roomId: string;
  senderName: string;
  senderId: string;
  content: string;
  timestamp: number;
}

interface LocationPin {
  id: string;
  roomId: string;
  userId: string;
  userName: string;
  latitude: number;
  longitude: number;
  label?: string;
  timestamp: number;
}

interface ActiveUser {
  id: string;
  name: string;
}

interface UseEphemeralChatReturn {
  messages: ChatMessage[];
  locations: LocationPin[];
  activeUsers: ActiveUser[];
  isConnected: boolean;
  isChatJoined: boolean;
  joinChat: () => void;
  leaveChat: () => void;
  sendMessage: (content: string) => void;
  shareLocation: (latitude: number, longitude: number, label?: string) => void;
  removeLocation: () => void;
}

export function useEphemeralChat(
  roomIdOrChapterId: number | string,
  userId: string,
  userName: string
): UseEphemeralChatReturn {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [locations, setLocations] = useState<LocationPin[]>([]);
  const [activeUsers, setActiveUsers] = useState<ActiveUser[]>([]);
  const [isConnected, setIsConnected] = useState(false);
  const [isChatJoined, setIsChatJoined] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Convert to roomId string format
  const roomId = typeof roomIdOrChapterId === 'number' 
    ? `chapter-${roomIdOrChapterId}` 
    : roomIdOrChapterId;

  const connect = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) return;

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws/chat`);

    ws.onopen = () => {
      setIsConnected(true);
      ws.send(JSON.stringify({
        type: "join",
        roomId,
        userId,
        userName,
      }));
    };

    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);

      switch (data.type) {
        case "joined":
          setMessages(data.messages || []);
          setLocations(data.locations || []);
          setActiveUsers(data.activeUsers || []);
          break;

        case "new_message":
          setMessages((prev) => [...prev, data.message]);
          break;

        case "user_joined":
          setActiveUsers(data.activeUsers || []);
          break;

        case "user_left":
          console.log("[ephemeral-chat] user_left received:", {
            userId: data.userId,
            messagesCount: data.messages?.length,
            activeUsersCount: data.activeUsers?.length,
          });
          setMessages(data.messages || []);
          setLocations(data.locations || []);
          setActiveUsers(data.activeUsers || []);
          break;

        case "chat_left":
          setMessages(data.messages || []);
          break;

        case "location_update":
          setLocations(data.locations || []);
          break;

        case "location_removed":
          setLocations(data.locations || []);
          break;

        case "locations_expired":
          setLocations(data.locations || []);
          break;

        case "messages_expired":
          setMessages(data.messages || []);
          break;
      }
    };

    ws.onclose = () => {
      setIsConnected(false);
      setIsChatJoined(false);
      reconnectTimeoutRef.current = setTimeout(connect, 3000);
    };

    ws.onerror = () => {
      ws.close();
    };

    wsRef.current = ws;
  }, [roomId, userId, userName]);

  useEffect(() => {
    connect();

    return () => {
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      if (wsRef.current) {
        wsRef.current.send(JSON.stringify({ type: "leave" }));
        wsRef.current.close();
      }
    };
  }, [connect]);

  const joinChat = useCallback(() => {
    setIsChatJoined(true);
  }, []);

  const leaveChat = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "leave_chat" }));
    }
    setIsChatJoined(false);
  }, []);

  const sendMessage = useCallback((content: string) => {
    if (wsRef.current?.readyState === WebSocket.OPEN && content.trim()) {
      wsRef.current.send(JSON.stringify({
        type: "chat_message",
        content: content.trim(),
        senderName: userName,
      }));
    }
  }, [userName]);

  const shareLocation = useCallback((latitude: number, longitude: number, label?: string) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({
        type: "share_location",
        latitude,
        longitude,
        label,
        userName,
      }));
    }
  }, [userName]);

  const removeLocation = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "remove_location" }));
    }
  }, []);

  return {
    messages,
    locations,
    activeUsers,
    isConnected,
    isChatJoined,
    joinChat,
    leaveChat,
    sendMessage,
    shareLocation,
    removeLocation,
  };
}
