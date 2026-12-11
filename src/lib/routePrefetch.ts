import type { QueryClient } from '@tanstack/react-query';
import { apiFetch } from './api';
import type { NavSection } from '../store/useAppStore';

export const loadReelsView = () =>
  import('../components/ReelsView').then((m) => ({ default: m.ReelsView }));
export const loadCreateView = () =>
  import('../components/CreateView').then((m) => ({ default: m.CreateView }));
export const loadProfileView = () =>
  import('../components/ProfileView').then((m) => ({ default: m.ProfileView }));
export const loadFriendsView = () =>
  import('../components/FriendsView').then((m) => ({ default: m.FriendsView }));
export const loadMessagingView = () =>
  import('../components/MessagingView').then((m) => ({ default: m.MessagingView }));
export const loadGroupsView = () =>
  import('../components/CommunityModules').then((m) => ({ default: m.GroupsView }));
export const loadPagesView = () =>
  import('../components/CommunityModules').then((m) => ({ default: m.PagesView }));
export const loadEventsView = () =>
  import('../components/CommunityModules').then((m) => ({ default: m.EventsView }));
export const loadSearchResultsView = () =>
  import('../components/SearchResultsView').then((m) => ({ default: m.SearchResultsView }));
export const loadSettingsView = () =>
  import('../components/SettingsView').then((m) => ({ default: m.SettingsView }));
export const loadDownloadsView = () =>
  import('../components/DownloadsView').then((m) => ({ default: m.DownloadsView }));
export const loadAdminDashboardView = () =>
  import('../components/AdminDashboardView').then((m) => ({ default: m.AdminDashboardView }));

const prefetchedChunks = new Set<NavSection>();

const chunkLoaders: Partial<Record<NavSection, () => Promise<unknown>>> = {
  video: loadReelsView,
  create: loadCreateView,
  profile: loadProfileView,
  friends: loadFriendsView,
  messages: loadMessagingView,
  groups: loadGroupsView,
  pages: loadPagesView,
  events: loadEventsView,
  search: loadSearchResultsView,
  settings: loadSettingsView,
  downloads: loadDownloadsView,
  admin: loadAdminDashboardView,
};

export function normalizeHashtag(raw: string): string {
  const cleaned = raw.trim().replace(/^#+/, '');
  return cleaned ? `#${cleaned}` : '';
}

export function prefetchRoute(
  nav: NavSection,
  queryClient: QueryClient,
  opts?: { username?: string | null; isAuthenticated?: boolean }
) {
  const loader = chunkLoaders[nav];
  if (loader && !prefetchedChunks.has(nav)) {
    prefetchedChunks.add(nav);
    loader().catch(() => {
      prefetchedChunks.delete(nav);
    });
  }

  const authed = opts?.isAuthenticated ?? true;
  if (!authed) return;

  const staleTime = 60_000;
  if (nav === 'home') {
    queryClient
      .prefetchQuery({
        queryKey: ['feed', 'home', '', 15],
        queryFn: () => apiFetch('/api/posts/feed?filter=home&limit=15'),
        staleTime,
      })
      .catch(() => {});
  } else if (nav === 'video') {
    queryClient
      .prefetchQuery({
        queryKey: ['feed', 'videos', 50],
        queryFn: () => apiFetch('/api/posts/feed?filter=videos&limit=50'),
        staleTime,
      })
      .catch(() => {});
  } else if (nav === 'friends') {
    queryClient
      .prefetchQuery({
        queryKey: ['friends'],
        queryFn: () => apiFetch('/api/friends'),
        staleTime,
      })
      .catch(() => {});
    queryClient
      .prefetchQuery({
        queryKey: ['friend-suggestions'],
        queryFn: () => apiFetch('/api/users/suggestions'),
        staleTime,
      })
      .catch(() => {});
  } else if (nav === 'notifications') {
    queryClient
      .prefetchQuery({
        queryKey: ['notifications'],
        queryFn: () => apiFetch('/api/notifications'),
        staleTime: 25_000,
      })
      .catch(() => {});
  } else if (nav === 'messages') {
    queryClient
      .prefetchQuery({
        queryKey: ['conversations'],
        queryFn: () => apiFetch('/api/conversations'),
        staleTime: 25_000,
      })
      .catch(() => {});
  } else if (nav === 'profile' && opts?.username) {
    const uname = opts.username;
    queryClient
      .prefetchQuery({
        queryKey: ['profile', uname],
        queryFn: () => apiFetch(`/api/users/${encodeURIComponent(uname)}`),
        staleTime,
      })
      .catch(() => {});
  } else if (nav === 'groups') {
    queryClient
      .prefetchQuery({
        queryKey: ['groups'],
        queryFn: () => apiFetch('/api/groups'),
        staleTime,
      })
      .catch(() => {});
  } else if (nav === 'search') {
    queryClient
      .prefetchQuery({
        queryKey: ['trending-hashtags'],
        queryFn: () => apiFetch('/api/hashtags/trending'),
        staleTime,
      })
      .catch(() => {});
  }
}
