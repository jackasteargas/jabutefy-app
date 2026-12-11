import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageCircle, UserCheck, UserMinus, UserPlus } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAppStore } from '../store/useAppStore';
import { Avatar, Card } from './ui/Primitives';

interface FriendSummary {
  id: number;
  username: string;
  fullName: string;
  avatarUrl: string;
  bio: string;
  isOnline: boolean;
  mutualCount?: number;
}

export function FriendsView() {
  const navigate = useAppStore((s) => s.navigate);
  const queryClient = useQueryClient();

  const friendsQuery = useQuery({
    queryKey: ['friends'],
    queryFn: () =>
      apiFetch<{
        friends: FriendSummary[];
        incoming: FriendSummary[];
        outgoing: FriendSummary[];
      }>('/api/friends'),
  });

  const suggestionsQuery = useQuery({
    queryKey: ['friend-suggestions'],
    queryFn: () => apiFetch<{ suggestions: FriendSummary[] }>('/api/users/suggestions'),
  });

  const respondMutation = useMutation({
    mutationFn: ({ requesterId, action }: { requesterId: number; action: 'accept' | 'reject' }) =>
      apiFetch('/api/friends/respond', {
        method: 'POST',
        body: JSON.stringify({ requesterId, action }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['friends'] });
      queryClient.invalidateQueries({ queryKey: ['friend-suggestions'] });
    },
  });

  const sendReqMutation = useMutation({
    mutationFn: (targetUserId: number) =>
      apiFetch('/api/friends/request', {
        method: 'POST',
        body: JSON.stringify({ targetUserId }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['friends'] });
      queryClient.invalidateQueries({ queryKey: ['friend-suggestions'] });
    },
  });

  const removeMutation = useMutation({
    mutationFn: (userId: number) => apiFetch(`/api/friends/${userId}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['friends'] });
      queryClient.invalidateQueries({ queryKey: ['friend-suggestions'] });
    },
  });

  const messageMutation = useMutation({
    mutationFn: (participantId: number) =>
      apiFetch<{ conversationId: number }>('/api/conversations', {
        method: 'POST',
        body: JSON.stringify({ participantIds: [participantId] }),
      }),
    onSuccess: (d) => navigate('messages', { conversationId: d.conversationId }),
  });

  const incoming = friendsQuery.data?.incoming || [];
  const outgoing = friendsQuery.data?.outgoing || [];
  const friends = friendsQuery.data?.friends || [];
  const suggestions = suggestionsQuery.data?.suggestions || [];

  return (
    <div className="space-y-4">
      {incoming.length > 0 && (
        <Card className="p-4">
          <h2 className="mb-3 text-base font-bold text-slate-900 dark:text-[#E4E6EB]">
            Friend Requests ({incoming.length})
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {incoming.map((u) => (
              <div
                key={u.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-[#3A3B3C]"
              >
                <button
                  type="button"
                  onClick={() => navigate('profile', { username: u.username })}
                  className="flex items-center gap-3 text-left min-w-0"
                >
                  <Avatar src={u.avatarUrl} name={u.fullName} size="md" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900 dark:text-[#E4E6EB]">
                      {u.fullName}
                    </p>
                    <p className="truncate text-xs text-slate-500">@{u.username}</p>
                  </div>
                </button>
                <div className="flex gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => respondMutation.mutate({ requesterId: u.id, action: 'accept' })}
                    className="rounded-lg bg-[#1877F2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#166FE5]"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => respondMutation.mutate({ requesterId: u.id, action: 'reject' })}
                    className="rounded-lg bg-[#F0F2F5] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card className="p-4">
        <h2 className="mb-3 text-base font-bold text-slate-900 dark:text-[#E4E6EB]">
          People You May Know
        </h2>
        {suggestions.length === 0 ? (
          <p className="text-sm text-slate-500">
            No new suggestions right now. Invite people to join jabutefy or search by name.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {suggestions.map((u) => (
              <div
                key={u.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-[#3A3B3C]"
              >
                <button
                  type="button"
                  onClick={() => navigate('profile', { username: u.username })}
                  className="flex items-center gap-3 text-left min-w-0"
                >
                  <Avatar src={u.avatarUrl} name={u.fullName} size="md" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900 dark:text-[#E4E6EB]">
                      {u.fullName}
                    </p>
                    <p className="truncate text-xs text-slate-500">
                      {u.mutualCount ? `${u.mutualCount} mutual friends` : `@${u.username}`}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => sendReqMutation.mutate(u.id)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#E7F3FF] px-3 py-1.5 text-xs font-semibold text-[#1877F2] hover:bg-blue-100 dark:bg-[#263951] dark:text-[#4599FF]"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>Add</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </Card>

      {outgoing.length > 0 && (
        <Card className="p-4">
          <h2 className="mb-3 text-base font-bold text-slate-900 dark:text-[#E4E6EB]">
            Sent Requests ({outgoing.length})
          </h2>
          <div className="space-y-2">
            {outgoing.map((u) => (
              <div
                key={u.id}
                className="flex items-center justify-between rounded-xl border border-slate-200 p-3 dark:border-[#3A3B3C]"
              >
                <div className="flex items-center gap-3">
                  <Avatar src={u.avatarUrl} name={u.fullName} size="sm" />
                  <span className="text-sm font-semibold text-slate-900 dark:text-[#E4E6EB]">
                    {u.fullName}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => removeMutation.mutate(u.id)}
                  className="rounded-lg bg-[#F0F2F5] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                >
                  Cancel
                </button>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card className="p-4">
        <h2 className="mb-3 text-base font-bold text-slate-900 dark:text-[#E4E6EB]">
          All Friends ({friends.length})
        </h2>
        {friends.length === 0 ? (
          <p className="text-sm text-slate-500">You haven't connected with friends yet.</p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {friends.map((f) => (
              <div
                key={f.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 dark:border-[#3A3B3C]"
              >
                <button
                  type="button"
                  onClick={() => navigate('profile', { username: f.username })}
                  className="flex items-center gap-2.5 text-left min-w-0"
                >
                  <Avatar src={f.avatarUrl} name={f.fullName} size="md" isOnline={f.isOnline} />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900 dark:text-[#E4E6EB]">
                      {f.fullName}
                    </p>
                    <p className="truncate text-xs text-slate-500">@{f.username}</p>
                  </div>
                </button>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => messageMutation.mutate(f.id)}
                    aria-label={`Message ${f.fullName}`}
                    className="rounded-lg bg-[#F0F2F5] p-2 text-slate-700 hover:bg-slate-200 dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                  >
                    <MessageCircle className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeMutation.mutate(f.id)}
                    aria-label={`Unfriend ${f.fullName}`}
                    className="rounded-lg bg-[#F0F2F5] p-2 text-slate-500 hover:text-red-600 dark:bg-[#3A3B3C]"
                  >
                    <UserMinus className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
