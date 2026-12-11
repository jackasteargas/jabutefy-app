import type { Server as HttpServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { verifyTokenAndLoadUser } from './auth.ts';

interface AuthedSocket extends WebSocket {
  userId?: number;
  isAlive?: boolean;
}

const userSockets = new Map<number, Set<AuthedSocket>>();

export function getOnlineUserIds(): Set<number> {
  return new Set(userSockets.keys());
}

export function broadcastToUser(userId: number, event: string, data: unknown) {
  const sockets = userSockets.get(userId);
  if (!sockets || sockets.size === 0) return;
  const payload = JSON.stringify({ event, data });
  for (const sock of sockets) {
    if (sock.readyState === WebSocket.OPEN) {
      sock.send(payload);
    }
  }
}

export function broadcastToUsers(userIds: number[], event: string, data: unknown) {
  for (const uid of userIds) {
    broadcastToUser(uid, event, data);
  }
}

export function setupWebSocketServer(server: HttpServer) {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', async (req, socket, head) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (url.pathname !== '/ws') {
        return;
      }

      const token = url.searchParams.get('token') || '';
      const user = await verifyTokenAndLoadUser(token);
      if (!user || user.status !== 'active') {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        const authedWs = ws as AuthedSocket;
        authedWs.userId = user.id;
        authedWs.isAlive = true;
        wss.emit('connection', authedWs, req);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws: AuthedSocket) => {
    const userId = ws.userId;
    if (!userId) {
      ws.close();
      return;
    }

    if (!userSockets.has(userId)) {
      userSockets.set(userId, new Set());
    }
    userSockets.get(userId)!.add(ws);

    ws.send(JSON.stringify({ event: 'connected', data: { userId } }));

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('message', (raw) => {
      try {
        const parsed = JSON.parse(raw.toString()) as {
          event?: string;
          data?: { recipientIds?: number[]; conversationId?: number; isTyping?: boolean };
        };
        if (parsed.event === 'typing' && parsed.data?.conversationId && Array.isArray(parsed.data.recipientIds)) {
          broadcastToUsers(
            parsed.data.recipientIds.filter((id) => id !== userId),
            'typing',
            {
              conversationId: parsed.data.conversationId,
              userId,
              isTyping: Boolean(parsed.data.isTyping),
            }
          );
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    ws.on('close', async () => {
      const set = userSockets.get(userId);
      if (set) {
        set.delete(ws);
        if (set.size === 0) {
          userSockets.delete(userId);
          try {
            await db.update(users).set({ lastSeenAt: new Date() }).where(eq(users.id, userId));
          } catch {
            // Ignore DB update errors on disconnect
          }
        }
      }
    });
  });

  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      const sock = client as AuthedSocket;
      if (sock.isAlive === false) {
        sock.terminate();
        continue;
      }
      sock.isAlive = false;
      sock.ping();
    }
  }, 30000);

  wss.on('close', () => {
    clearInterval(heartbeat);
  });

  return wss;
}
