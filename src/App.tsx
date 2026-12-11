import React, { Suspense, lazy, useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from './lib/firebase';
import { apiFetch } from './lib/api';
import {
  loadAdminDashboardView,
  loadCreateView,
  loadDownloadsView,
  loadEventsView,
  loadFriendsView,
  loadGroupsView,
  loadMessagingView,
  loadPagesView,
  loadProfileView,
  loadReelsView,
  loadSearchResultsView,
  loadSettingsView,
} from './lib/routePrefetch';
import { useAppStore, type SelfUser } from './store/useAppStore';
import { useWebSocket } from './hooks/useWebSocket';
import { AuthGate, KithLogo, KithWordmark } from './components/AuthGate';
import { Layout, MobileMenuView, MobileNotificationsView } from './components/Layout';
import { FeedView } from './components/FeedView';
import { RouteFallback } from './components/ui/Primitives';

const ReelsView = lazy(loadReelsView);
const CreateView = lazy(loadCreateView);
const ProfileView = lazy(loadProfileView);
const FriendsView = lazy(loadFriendsView);
const MessagingView = lazy(loadMessagingView);
const GroupsView = lazy(loadGroupsView);
const PagesView = lazy(loadPagesView);
const EventsView = lazy(loadEventsView);
const SearchResultsView = lazy(loadSearchResultsView);
const SettingsView = lazy(loadSettingsView);
const DownloadsView = lazy(loadDownloadsView);
const AdminDashboardView = lazy(loadAdminDashboardView);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 2 * 60_000,
      gcTime: 30 * 60_000,
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      retry: 2,
      retryDelay: (attempt) => Math.min(1000 * (attempt + 1), 3000),
    },
  },
});

function AuthenticatedShell() {
  const user = useAppStore((s) => s.user);
  const authReady = useAppStore((s) => s.authReady);
  const activeNav = useAppStore((s) => s.activeNav);
  const profileUsername = useAppStore((s) => s.profileUsername);
  const setSession = useAppStore((s) => s.setSession);
  const setAuthReady = useAppStore((s) => s.setAuthReady);

  const [typingUsers, setTypingUsers] = useState<Record<number, number[]>>({});

  const { sendTyping } = useWebSocket((payload) => {
    setTypingUsers((prev) => {
      const current = prev[payload.conversationId] || [];
      const next = payload.isTyping
        ? Array.from(new Set([...current, payload.userId]))
        : current.filter((id) => id !== payload.userId);
      return { ...prev, [payload.conversationId]: next };
    });
  });

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        try {
          const idToken = await fbUser.getIdToken();
          const data = await apiFetch<{ user: SelfUser }>('/api/auth/firebase-sync', {
            method: 'POST',
            tokenOverride: idToken,
          });
          setSession(idToken, data.user);
        } catch {
          // Keep current state if sync fails
        }
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, [setSession, setAuthReady]);

  if (!authReady) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-3 bg-white dark:bg-[#18191A]">
        <div className="animate-view-fade flex flex-col items-center gap-2.5">
          <KithLogo size={54} />
          <KithWordmark className="text-[26px]" />
        </div>
        <div
          aria-label="Loading jabutefy"
          className="mt-2 h-1 w-24 overflow-hidden rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C]"
        >
          <div className="h-full w-1/2 animate-pulse rounded-full bg-[#0866FF]" />
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthGate />;
  }

  const fallbackVariant =
    activeNav === 'video'
      ? 'dark'
      : activeNav === 'create'
        ? 'create'
        : activeNav === 'profile'
          ? 'profile'
          : activeNav === 'friends' ||
              activeNav === 'messages' ||
              activeNav === 'groups' ||
              activeNav === 'pages' ||
              activeNav === 'events' ||
              activeNav === 'settings' ||
              activeNav === 'downloads'
            ? 'list'
            : 'feed';

  return (
    <Layout>
      {activeNav === 'home' && <FeedView mode="home" />}
      {activeNav === 'saved' && <FeedView mode="saved" />}
      {activeNav === 'memories' && <FeedView mode="memories" />}
      {activeNav === 'menu' && <MobileMenuView />}
      {activeNav === 'notifications' && <MobileNotificationsView />}
      <Suspense fallback={<RouteFallback variant={fallbackVariant} />}>
        {activeNav === 'video' && <ReelsView />}
        {activeNav === 'friends' && <FriendsView />}
        {activeNav === 'profile' && (
          <ProfileView username={profileUsername || user.username} />
        )}
        {activeNav === 'messages' && (
          <MessagingView typingUsers={typingUsers} sendTyping={sendTyping} />
        )}
        {activeNav === 'groups' && <GroupsView />}
        {activeNav === 'pages' && <PagesView />}
        {activeNav === 'events' && <EventsView />}
        {activeNav === 'search' && <SearchResultsView />}
        {activeNav === 'settings' && <SettingsView />}
        {activeNav === 'downloads' && <DownloadsView />}
        {activeNav === 'create' && <CreateView />}
        {activeNav === 'admin' && <AdminDashboardView />}
      </Suspense>
    </Layout>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthenticatedShell />
    </QueryClientProvider>
  );
}
