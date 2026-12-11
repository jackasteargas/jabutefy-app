import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAppStore } from '../store/useAppStore';
import { resolveNotificationRoute } from '../lib/notificationRoute';

type WsMessage = {
  event: string;
  data: any;
};

export function useWebSocket(
  onTyping?: (payload: { conversationId: number; userId: number; isTyping: boolean }) => void
) {
  const token = useAppStore((s) => s.token);
  const setWsConnected = useAppStore((s) => s.setWsConnected);
  const queryClient = useQueryClient();
  const wsRef = useRef<WebSocket | null>(null);
  const onTypingRef = useRef(onTyping);
  onTypingRef.current = onTyping;

  useEffect(() => {
    if (!token) {
      setWsConnected(false);
      return;
    }

    let stopped = false;
    let retryMs = 1000;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (stopped) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        retryMs = 1000;
        setWsConnected(true);
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data) as WsMessage;
          const state = useAppStore.getState();
          const me = state.user;

          if (msg.event === 'message:new') {
            queryClient.invalidateQueries({ queryKey: ['conversations'] });
            queryClient.invalidateQueries({ queryKey: ['notifications'] });
            if (msg.data?.conversationId) {
              queryClient.invalidateQueries({
                queryKey: ['messages', msg.data.conversationId],
              });
            }
            const isFromOther = me && msg.data?.senderId && msg.data.senderId !== me.id;
            const viewingThisChat =
              state.activeNav === 'messages' &&
              state.selectedConversationId === msg.data?.conversationId;
            if (isFromOther && !viewingThisChat && me.notifyMessages !== false) {
              state.pushToast({
                title: msg.data?.sender?.fullName || 'New message',
                body: msg.data?.body || msg.data?.attachmentName || 'Sent an attachment',
                avatarUrl: msg.data?.sender?.avatarUrl,
                avatarName: msg.data?.sender?.fullName,
                navTarget: 'messages',
                navOpts: { conversationId: msg.data?.conversationId },
              });
            }
          } else if (msg.event === 'message:reaction') {
            if (msg.data?.conversationId) {
              queryClient.invalidateQueries({
                queryKey: ['messages', msg.data.conversationId],
              });
            }
            const isFromOther = me && msg.data?.actorId && msg.data.actorId !== me.id;
            const viewingThisChat =
              state.activeNav === 'messages' &&
              state.selectedConversationId === msg.data?.conversationId;
            if (isFromOther && !viewingThisChat && msg.data?.emoji && me.notifyMessages !== false) {
              state.pushToast({
                title: msg.data?.actorName || 'Message reaction',
                body: `Reacted ${msg.data.emoji} to a message`,
                avatarUrl: msg.data?.actorAvatar,
                avatarName: msg.data?.actorName,
                emojiBadge: msg.data.emoji,
                navTarget: 'messages',
                navOpts: { conversationId: msg.data?.conversationId },
              });
            }
          } else if (msg.event === 'message:read') {
            if (msg.data?.conversationId) {
              queryClient.invalidateQueries({
                queryKey: ['messages', msg.data.conversationId],
              });
            }
            queryClient.invalidateQueries({ queryKey: ['conversations'] });
          } else if (msg.event === 'notification:new') {
            queryClient.invalidateQueries({ queryKey: ['notifications'] });
            const n = msg.data;
            if (n && n.type !== 'message') {
              const allow =
                (n.type === 'reaction' && me?.notifyLikes !== false) ||
                (n.type === 'comment' && me?.notifyComments !== false) ||
                ((n.type === 'friend_request' || n.type === 'friend_accepted') &&
                  me?.notifyFriendRequests !== false) ||
                !['reaction', 'comment', 'friend_request', 'friend_accepted'].includes(n.type);

              if (allow) {
                const target = resolveNotificationRoute(n);
                state.pushToast({
                  title: n.actor?.fullName || 'jabutefy',
                  body: n.message || 'New activity',
                  avatarUrl: n.actor?.avatarUrl,
                  avatarName: n.actor?.fullName,
                  navTarget: target.nav,
                  navOpts: target.opts,
                });
              }
            }
          } else if (msg.event === 'typing' && onTypingRef.current) {
            onTypingRef.current(msg.data);
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        wsRef.current = null;
        if (!stopped) {
          timer = setTimeout(connect, retryMs);
          retryMs = Math.min(retryMs * 2, 15000);
        }
      };
    };

    connect();

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      wsRef.current?.close();
      wsRef.current = null;
      setWsConnected(false);
    };
  }, [token, queryClient, setWsConnected]);

  const sendTyping = (conversationId: number, recipientIds: number[], isTyping: boolean) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          event: 'typing',
          data: { conversationId, recipientIds, isTyping },
        })
      );
    }
  };

  return { sendTyping };
}
