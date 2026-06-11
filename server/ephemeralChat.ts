import { WebSocketServer, WebSocket } from "ws";
import { Server } from "http";
import { log } from "./index";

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

interface ChatRoom {
  messages: Map<string, ChatMessage[]>;
  locations: Map<string, LocationPin>;
  clients: Map<string, { ws: WebSocket; userName: string; userId: string }>;
  userConnectionCount: Map<string, number>;
}

const chatRooms: Map<string, ChatRoom> = new Map();

const LOCATION_TIMEOUT_MS = 6 * 60 * 60 * 1000; // 6 hours
const MESSAGE_TIMEOUT_MS = 6 * 60 * 60 * 1000; // 6 hours

function getOrCreateRoom(roomId: string): ChatRoom {
  if (!chatRooms.has(roomId)) {
    chatRooms.set(roomId, {
      messages: new Map(),
      locations: new Map(),
      clients: new Map(),
      userConnectionCount: new Map(),
    });
  }
  return chatRooms.get(roomId)!;
}

function getUniqueActiveUsers(room: ChatRoom): { id: string; name: string }[] {
  const uniqueUsers = new Map<string, string>();
  room.clients.forEach((client) => {
    if (!uniqueUsers.has(client.userId)) {
      uniqueUsers.set(client.userId, client.userName);
    }
  });
  return Array.from(uniqueUsers.entries()).map(([id, name]) => ({ id, name }));
}

function broadcastToRoom(roomId: string, message: object, excludeClientId?: string) {
  const room = chatRooms.get(roomId);
  if (!room) return;

  const payload = JSON.stringify(message);
  let sentCount = 0;
  room.clients.forEach((client, clientId) => {
    if (clientId !== excludeClientId && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(payload);
      sentCount++;
    }
  });
  log(`broadcastToRoom: Sent ${(message as any).type} to ${sentCount} clients in room ${roomId}`, "ephemeral-chat");
}

function removeUserContent(roomId: string, userId: string, isLastConnection: boolean) {
  const room = chatRooms.get(roomId);
  if (!room) {
    log(`removeUserContent: No room found for ${roomId}`, "ephemeral-chat");
    return;
  }

  log(`removeUserContent: userId=${userId}, isLastConnection=${isLastConnection}, clientsCount=${room.clients.size}`, "ephemeral-chat");

  if (!isLastConnection) {
    log(`removeUserContent: User ${userId} still has other connections, skipping`, "ephemeral-chat");
    return;
  }

  const hadMessages = room.messages.has(userId);
  const hadLocation = room.locations.has(userId);
  room.messages.delete(userId);
  room.locations.delete(userId);

  const remainingMessages = getAllMessages(roomId);
  const remainingLocations = getAllLocations(roomId);
  const remainingUsers = getUniqueActiveUsers(room);

  log(`removeUserContent: Removed content for ${userId}. hadMessages=${hadMessages}, hadLocation=${hadLocation}. Remaining: messages=${remainingMessages.length}, users=${remainingUsers.length}`, "ephemeral-chat");

  broadcastToRoom(roomId, {
    type: "user_left",
    userId,
    messages: remainingMessages,
    locations: remainingLocations,
    activeUsers: remainingUsers,
  });
}

function getAllMessages(roomId: string): ChatMessage[] {
  const room = chatRooms.get(roomId);
  if (!room) return [];

  const now = Date.now();
  const allMessages: ChatMessage[] = [];
  room.messages.forEach((userMessages) => {
    allMessages.push(...userMessages.filter((msg) => now - msg.timestamp < MESSAGE_TIMEOUT_MS));
  });
  return allMessages.sort((a, b) => a.timestamp - b.timestamp);
}

function getAllLocations(roomId: string): LocationPin[] {
  const room = chatRooms.get(roomId);
  if (!room) return [];

  return Array.from(room.locations.values());
}

export function setupEphemeralChat(server: Server) {
  const wss = new WebSocketServer({ server, path: "/ws/chat" });

  const heartbeatInterval = setInterval(() => {
    wss.clients.forEach((ws: any) => {
      if (ws.isAlive === false) {
        log("Terminating stale connection", "ephemeral-chat");
        return ws.terminate();
      }
      ws.isAlive = false;
      ws.ping();
    });
  }, 30000);

  const locationCleanupInterval = setInterval(() => {
    const now = Date.now();
    chatRooms.forEach((room, roomId) => {
      const expiredUserIds: string[] = [];
      room.locations.forEach((pin, userId) => {
        if (now - pin.timestamp >= LOCATION_TIMEOUT_MS) {
          expiredUserIds.push(userId);
        }
      });
      if (expiredUserIds.length > 0) {
        expiredUserIds.forEach((userId) => {
          room.locations.delete(userId);
          log(`Location expired for user ${userId} in room ${roomId} (6-hour timeout)`, "ephemeral-chat");
        });
        broadcastToRoom(roomId, {
          type: "locations_expired",
          expiredUserIds,
          locations: getAllLocations(roomId),
        });
      }
    });
  }, 60000);

  const messageCleanupInterval = setInterval(() => {
    const now = Date.now();
    chatRooms.forEach((room, roomId) => {
      let removedCount = 0;
      room.messages.forEach((userMessages, userId) => {
        const filtered = userMessages.filter((msg) => now - msg.timestamp < MESSAGE_TIMEOUT_MS);
        const removed = userMessages.length - filtered.length;
        if (removed > 0) {
          removedCount += removed;
          if (filtered.length === 0) {
            room.messages.delete(userId);
          } else {
            room.messages.set(userId, filtered);
          }
        }
      });
      if (removedCount > 0) {
        log(`Expired ${removedCount} messages in room ${roomId} (6-hour timeout)`, "ephemeral-chat");
        broadcastToRoom(roomId, {
          type: "messages_expired",
          messages: getAllMessages(roomId),
        });
      }
    });
  }, 60000);

  wss.on("close", () => {
    clearInterval(heartbeatInterval);
    clearInterval(locationCleanupInterval);
    clearInterval(messageCleanupInterval);
  });

  wss.on("connection", (ws: any, req) => {
    let currentRoomId: string | null = null;
    let currentUserId: string | null = null;
    let clientId = Math.random().toString(36).substring(7);

    ws.isAlive = true;
    ws.on("pong", () => {
      ws.isAlive = true;
    });

    log("WebSocket client connected", "ephemeral-chat");

    ws.on("message", (data: Buffer | ArrayBuffer | Buffer[]) => {
      try {
        const message = JSON.parse(data.toString());

        switch (message.type) {
          case "join": {
            // Support both legacy chapterId and new roomId
            if (message.roomId) {
              currentRoomId = message.roomId;
            } else if (message.chapterId) {
              currentRoomId = `chapter-${message.chapterId}`;
            }
            currentUserId = message.userId;
            const userName = message.userName || "Anonymous";

            if (currentRoomId) {
              const room = getOrCreateRoom(currentRoomId);
              room.clients.set(clientId, { ws, userName, userId: currentUserId! });
              
              const currentCount = room.userConnectionCount.get(currentUserId!) || 0;
              room.userConnectionCount.set(currentUserId!, currentCount + 1);

              ws.send(JSON.stringify({
                type: "joined",
                roomId: currentRoomId,
                messages: getAllMessages(currentRoomId),
                locations: getAllLocations(currentRoomId),
                activeUsers: getUniqueActiveUsers(room),
              }));

              broadcastToRoom(currentRoomId, {
                type: "user_joined",
                user: { id: currentUserId, name: userName },
                activeUsers: getUniqueActiveUsers(room),
              }, clientId);

              log(`User ${userName} joined room ${currentRoomId}`, "ephemeral-chat");
            }
            break;
          }

          case "chat_message": {
            if (!currentRoomId || !currentUserId) break;

            const room = getOrCreateRoom(currentRoomId);
            const chatMessage: ChatMessage = {
              id: Math.random().toString(36).substring(7),
              roomId: currentRoomId,
              senderName: message.senderName,
              senderId: currentUserId,
              content: message.content,
              timestamp: Date.now(),
            };

            if (!room.messages.has(currentUserId)) {
              room.messages.set(currentUserId, []);
            }
            room.messages.get(currentUserId)!.push(chatMessage);

            broadcastToRoom(currentRoomId, {
              type: "new_message",
              message: chatMessage,
            });
            break;
          }

          case "share_location": {
            if (!currentRoomId || !currentUserId) break;

            const room = getOrCreateRoom(currentRoomId);
            const locationPin: LocationPin = {
              id: Math.random().toString(36).substring(7),
              roomId: currentRoomId,
              userId: currentUserId,
              userName: message.userName,
              latitude: message.latitude,
              longitude: message.longitude,
              label: message.label,
              timestamp: Date.now(),
            };

            room.locations.set(currentUserId, locationPin);

            broadcastToRoom(currentRoomId, {
              type: "location_update",
              location: locationPin,
              locations: getAllLocations(currentRoomId),
            });
            break;
          }

          case "remove_location": {
            if (!currentRoomId || !currentUserId) break;

            const room = getOrCreateRoom(currentRoomId);
            room.locations.delete(currentUserId);

            broadcastToRoom(currentRoomId, {
              type: "location_removed",
              userId: currentUserId,
              locations: getAllLocations(currentRoomId),
            });
            break;
          }

          case "leave_chat": {
            if (!currentRoomId || !currentUserId) break;

            const room = chatRooms.get(currentRoomId);
            if (room) {
              room.messages.delete(currentUserId);
              
              broadcastToRoom(currentRoomId, {
                type: "chat_left",
                userId: currentUserId,
                messages: getAllMessages(currentRoomId),
              });
              
              log(`User ${currentUserId} left CHAT in room ${currentRoomId} (still connected for locations)`, "ephemeral-chat");
            }
            break;
          }

          case "leave": {
            if (!currentRoomId || !currentUserId) break;

            const room = chatRooms.get(currentRoomId);
            if (room) {
              room.clients.delete(clientId);
              
              const currentCount = room.userConnectionCount.get(currentUserId) || 1;
              const newCount = Math.max(0, currentCount - 1);
              
              if (newCount === 0) {
                room.userConnectionCount.delete(currentUserId);
              } else {
                room.userConnectionCount.set(currentUserId, newCount);
              }
              
              removeUserContent(currentRoomId, currentUserId, newCount === 0);
              log(`User ${currentUserId} fully left room ${currentRoomId} (connections remaining: ${newCount})`, "ephemeral-chat");
              
              currentRoomId = null;
              currentUserId = null;
            }
            break;
          }
        }
      } catch (error) {
        log(`WebSocket message error: ${error}`, "ephemeral-chat");
      }
    });

    ws.on("close", () => {
      if (currentRoomId && currentUserId) {
        const room = chatRooms.get(currentRoomId);
        if (room) {
          room.clients.delete(clientId);
          
          const currentCount = room.userConnectionCount.get(currentUserId) || 1;
          const newCount = Math.max(0, currentCount - 1);
          
          if (newCount === 0) {
            room.userConnectionCount.delete(currentUserId);
          } else {
            room.userConnectionCount.set(currentUserId, newCount);
          }
          
          removeUserContent(currentRoomId, currentUserId, newCount === 0);
          log(`User ${currentUserId} left room ${currentRoomId} (connections remaining: ${newCount})`, "ephemeral-chat");
        }
      }
    });

    ws.on("error", (error: Error) => {
      log(`WebSocket error: ${error}`, "ephemeral-chat");
    });
  });

  log("Ephemeral chat WebSocket server initialized", "ephemeral-chat");
}
