import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronDown,
  ChevronLeft,
  Film,
  Info,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAppStore } from '../store/useAppStore';
import { formatCompactCount, formatRelativeTime } from './ui/Primitives';

type TopTab = 'home' | 'insights' | 'content' | 'engagement' | 'admin';

type AdminTab =
  | 'overview'
  | 'users'
  | 'posts'
  | 'comments'
  | 'groups'
  | 'pages'
  | 'reports'
  | 'media'
  | 'sponsored'
  | 'settings'
  | 'audit';

interface InsightsResponse {
  days: number;
  startDate: string;
  endDate: string;
  totalPostsAllTime: number;
  currentPosts: number;
  previousPosts: number;
  currentViews: number;
  previousViews: number;
  viewsDeltaPct: number;
  currentReactions: number;
  previousReactions: number;
  currentComments: number;
  previousComments: number;
  currentStoryViews: number;
  previousStoryViews: number;
  currentEngagement: number;
  previousEngagement: number;
  engagementDeltaPct: number;
  approximateEarningsUsd: number;
  series: Array<{
    date: string;
    reactions: number;
    comments: number;
    storyViews: number;
    total: number;
  }>;
  recentPosts: Array<{
    id: number;
    content: string;
    postType: string;
    createdAt: string;
    reactionCount: number;
    commentCount: number;
  }>;
}

function formatDateRange(startIso?: string, endIso?: string, days = 28): string {
  const end = endIso ? new Date(endIso) : new Date();
  const start = startIso ? new Date(startIso) : new Date(end.getTime() - days * 86_400_000);
  const fmt = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return `${fmt(start)} - ${fmt(end)}`;
}

function DeltaLine({ pct, days }: { pct: number; days: number }) {
  const isUp = pct > 0;
  const isDown = pct < 0;
  return (
    <p className="mt-1 flex items-center gap-1 text-[14px]">
      <span
        className={`font-semibold font-mono-tabular ${
          isUp
            ? 'text-[#1F7A33] dark:text-[#45BD62]'
            : isDown
              ? 'text-[#E41E3F]'
              : 'text-[#65676B] dark:text-[#B0B3B8]'
        }`}
      >
        {isUp ? `↑${pct}%` : isDown ? `↓${Math.abs(pct)}%` : '0%'}
      </span>
      <span className="text-[#65676B] dark:text-[#B0B3B8]">from previous {days} days</span>
    </p>
  );
}

function ComparisonBarRow({
  label,
  value,
  maxValue,
}: {
  label: string;
  value: number;
  maxValue: number;
}) {
  const pct = maxValue > 0 ? Math.max(value > 0 ? 6 : 0, Math.round((value / maxValue) * 100)) : 0;
  return (
    <div className="space-y-1.5">
      <p className="text-[14px] text-[#050505] dark:text-[#E4E6EB]">{label}</p>
      <div className="flex items-center gap-4">
        <div className="h-[10px] flex-1 overflow-hidden rounded-[4px] bg-[#F0F2F5] dark:bg-[#3A3B3C]">
          <div
            className="h-full rounded-[4px] bg-[#0866FF] transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>
        <span className="w-12 shrink-0 text-right text-[14px] font-bold font-mono-tabular text-[#050505] dark:text-[#E4E6EB]">
          {formatCompactCount(value)}
        </span>
      </div>
    </div>
  );
}

function BlueAreaChart({
  series,
  baselineLabel = '$0.00',
}: {
  series: InsightsResponse['series'];
  baselineLabel?: string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const width = 420;
  const height = 148;
  const padLeft = 4;
  const padRight = 4;
  const padTop = 14;
  const padBottom = 10;

  const { linePoints, areaPath, coords } = useMemo(() => {
    const pts = series.length > 0 ? series : [{ date: '', total: 0, reactions: 0, comments: 0, storyViews: 0 }];
    const maxVal = Math.max(...pts.map((p) => p.total), 1);
    const hasActivity = pts.some((p) => p.total > 0);
    const innerW = width - padLeft - padRight;
    const innerH = height - padTop - padBottom;
    const stepX = pts.length > 1 ? innerW / (pts.length - 1) : innerW;

    const c = pts.map((p, i) => {
      const x = padLeft + i * stepX;
      const y = hasActivity
        ? padTop + innerH - (p.total / maxVal) * (innerH * 0.9)
        : height - padBottom - 2;
      return { x, y, item: p };
    });

    const lp = c.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ');
    const baseY = height - padBottom;
    const ap =
      c.length > 0
        ? `M ${c[0].x.toFixed(1)},${baseY} ` +
          c.map((pt) => `L ${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ') +
          ` L ${c[c.length - 1].x.toFixed(1)},${baseY} Z`
        : '';
    return { linePoints: lp, areaPath: ap, coords: c };
  }, [series]);

  const activePoint = hoverIdx !== null ? coords[hoverIdx] : null;

  return (
    <div className="relative mt-4 w-full select-none">
      {activePoint && activePoint.item.date && (
        <div className="mb-1 flex items-center justify-between text-[12px] text-[#65676B] dark:text-[#B0B3B8]">
          <span>{activePoint.item.date}</span>
          <span className="font-semibold font-mono-tabular text-[#0866FF] dark:text-[#5AA7FF]">
            {activePoint.item.total} interactions
          </span>
        </div>
      )}
      <div className="flex items-end gap-2">
        <span className="pb-2 text-[12px] font-medium font-mono-tabular text-[#65676B] dark:text-[#B0B3B8]">
          {baselineLabel}
        </span>
        <div className="relative flex-1 overflow-hidden">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            preserveAspectRatio="none"
            className="h-[145px] w-full"
            onMouseLeave={() => setHoverIdx(null)}
            onMouseMove={(e) => {
              if (coords.length === 0) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              setHoverIdx(Math.round(ratio * (coords.length - 1)));
            }}
          >
            <defs>
              <linearGradient id="jabutefyAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#0866FF" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#0866FF" stopOpacity="0.04" />
              </linearGradient>
            </defs>
            {/* Bottom baseline tint */}
            <rect
              x={padLeft}
              y={height - padBottom - 8}
              width={width - padLeft - padRight}
              height={12}
              fill="#EBF5FF"
              className="dark:opacity-20"
            />
            {areaPath && <path d={areaPath} fill="url(#jabutefyAreaGrad)" />}
            {linePoints && (
              <polyline
                fill="none"
                stroke="#0866FF"
                strokeWidth="2.4"
                strokeLinejoin="round"
                strokeLinecap="round"
                points={linePoints}
                vectorEffect="non-scaling-stroke"
              />
            )}
            {activePoint && (
              <circle
                cx={activePoint.x}
                cy={activePoint.y}
                r="4.5"
                fill="#0866FF"
                stroke="#FFFFFF"
                strokeWidth="2"
              />
            )}
          </svg>
        </div>
      </div>
    </div>
  );
}

export function AdminDashboardView() {
  const me = useAppStore((s) => s.user);
  const navigate = useAppStore((s) => s.navigate);
  const queryClient = useQueryClient();

  const isAdmin = me?.role === 'admin' || me?.role === 'moderator';

  const [topTab, setTopTab] = useState<TopTab>('insights');
  const [days, setDays] = useState<7 | 28 | 90>(28);
  const [periodMenuOpen, setPeriodMenuOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState<'views' | 'earnings' | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [contentQuery, setContentQuery] = useState('');

  // Admin sub-tab state
  const [adminTab, setAdminTab] = useState<AdminTab>('overview');
  const [userSearch, setUserSearch] = useState('');
  const [spTitle, setSpTitle] = useState('');
  const [spSub, setSpSub] = useState('');
  const [spUrl, setSpUrl] = useState('');
  const [spImg, setSpImg] = useState('');
  const [siteNotice, setSiteNotice] = useState('');

  const insightsQuery = useQuery({
    queryKey: ['creator-insights', days],
    queryFn: () => apiFetch<InsightsResponse>(`/api/insights/me?days=${days}`),
    enabled: Boolean(me),
  });

  // Admin queries (only fire when admin opens the Admin tab)
  const inAdmin = isAdmin && topTab === 'admin';

  const overviewQuery = useQuery({
    queryKey: ['admin-overview'],
    queryFn: () => apiFetch<{ stats: Record<string, number> }>('/api/admin/overview'),
    enabled: inAdmin && adminTab === 'overview',
  });

  const usersQuery = useQuery({
    queryKey: ['admin-users', userSearch],
    queryFn: () =>
      apiFetch<{
        users: Array<{
          id: number;
          username: string;
          email: string;
          firstName: string;
          lastName: string;
          role: string;
          status: string;
        }>;
      }>(`/api/admin/users?q=${encodeURIComponent(userSearch)}`),
    enabled: inAdmin && adminTab === 'users',
  });

  const postsQuery = useQuery({
    queryKey: ['admin-posts'],
    queryFn: () =>
      apiFetch<{ posts: Array<{ id: number; authorId: number; content: string; audience: string }> }>(
        '/api/admin/posts'
      ),
    enabled: inAdmin && adminTab === 'posts',
  });

  const commentsQuery = useQuery({
    queryKey: ['admin-comments'],
    queryFn: () =>
      apiFetch<{ comments: Array<{ id: number; postId: number; content: string }> }>(
        '/api/admin/comments'
      ),
    enabled: inAdmin && adminTab === 'comments',
  });

  const groupsQuery = useQuery({
    queryKey: ['admin-groups'],
    queryFn: () =>
      apiFetch<{ groups: Array<{ id: number; name: string; privacy: string }> }>('/api/admin/groups'),
    enabled: inAdmin && adminTab === 'groups',
  });

  const pagesQuery = useQuery({
    queryKey: ['admin-pages'],
    queryFn: () =>
      apiFetch<{ pages: Array<{ id: number; name: string; category: string }> }>('/api/admin/pages'),
    enabled: inAdmin && adminTab === 'pages',
  });

  const reportsQuery = useQuery({
    queryKey: ['admin-reports'],
    queryFn: () =>
      apiFetch<{
        reports: Array<{
          id: number;
          targetType: string;
          targetId: number;
          reason: string;
          details: string;
          status: string;
          createdAt: string;
        }>;
      }>('/api/admin/reports'),
    enabled: inAdmin && adminTab === 'reports',
  });

  const mediaQuery = useQuery({
    queryKey: ['admin-media'],
    queryFn: () =>
      apiFetch<{
        media: Array<{ id: number; kind: string; storageProvider: string; mimeType: string; sizeBytes: number }>;
      }>('/api/admin/media'),
    enabled: inAdmin && adminTab === 'media',
  });

  const sponsoredQuery = useQuery({
    queryKey: ['sponsored'],
    queryFn: () =>
      apiFetch<{ items: Array<{ id: number; title: string; subtitle: string; targetUrl: string }> }>(
        '/api/sponsored'
      ),
    enabled: inAdmin && adminTab === 'sponsored',
  });

  const settingsQuery = useQuery({
    queryKey: ['admin-settings'],
    queryFn: () =>
      apiFetch<{ settings: Array<{ key: string; value: string; updatedAt: string }> }>(
        '/api/admin/settings'
      ),
    enabled: inAdmin && adminTab === 'settings',
  });

  const auditQuery = useQuery({
    queryKey: ['admin-audit'],
    queryFn: () =>
      apiFetch<{
        logs: Array<{ id: number; actorId: number; action: string; targetType: string; createdAt: string }>;
      }>('/api/admin/audit-logs'),
    enabled: inAdmin && adminTab === 'audit',
  });

  // Admin Mutations
  const updateUserMutation = useMutation({
    mutationFn: ({ id, role, status }: { id: number; role?: string; status?: string }) =>
      apiFetch(`/api/admin/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ role, status }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
    },
  });

  const deletePostMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/posts/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-posts'] });
      queryClient.invalidateQueries({ queryKey: ['feed'] });
    },
  });

  const deleteCommentMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/comments/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin-comments'] }),
  });

  const deleteGroupMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/admin/groups/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin-groups'] }),
  });

  const deletePageMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/admin/pages/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin-pages'] }),
  });

  const resolveReportMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: 'resolved' | 'dismissed' }) =>
      apiFetch(`/api/admin/reports/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-reports'] });
      queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
    },
  });

  const createSponsoredMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/admin/sponsored', {
        method: 'POST',
        body: JSON.stringify({ title: spTitle, subtitle: spSub, targetUrl: spUrl, imageUrl: spImg }),
      }),
    onSuccess: () => {
      setSpTitle('');
      setSpSub('');
      setSpUrl('');
      setSpImg('');
      queryClient.invalidateQueries({ queryKey: ['sponsored'] });
    },
  });

  const deleteSponsoredMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/admin/sponsored/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['sponsored'] }),
  });

  const saveSettingMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({ key: 'site_notice', value: siteNotice }),
      }),
    onSuccess: () => {
      setSiteNotice('');
      queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
    },
  });

  const ins = insightsQuery.data;
  const maxViewsBar = Math.max(ins?.currentViews ?? 0, ins?.previousViews ?? 0, 1);

  const filteredPosts = useMemo(() => {
    const list = ins?.recentPosts || [];
    const q = contentQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (p) => p.content.toLowerCase().includes(q) || p.postType.toLowerCase().includes(q)
    );
  }, [ins?.recentPosts, contentQuery]);

  const topTabs: Array<{ id: TopTab; label: string }> = [
    { id: 'home', label: 'Home' },
    { id: 'insights', label: 'Insights' },
    { id: 'content', label: 'Content' },
    { id: 'engagement', label: 'Engagement' },
    ...(isAdmin ? [{ id: 'admin' as TopTab, label: 'Admin' }] : []),
  ];

  return (
    <div className="min-h-[calc(100dvh-58px)] w-full bg-white text-[#050505] dark:bg-[#242526] dark:text-[#E4E6EB] sm:min-h-[700px] sm:rounded-xl sm:fb-card-shadow">
      {/* TOP BAR — Exact match for reference screenshot: <   Professional dashboard   🔍 */}
      <div className="sticky top-0 z-30 flex h-[54px] items-center justify-between border-b border-[#E4E6EB]/70 bg-white px-3 dark:border-[#3E4042] dark:bg-[#242526] sm:static sm:rounded-t-xl sm:px-5">
        {searchOpen ? (
          <div className="flex w-full items-center gap-2">
            <Search className="h-5 w-5 shrink-0 text-[#65676B]" />
            <input
              type="text"
              autoFocus
              value={topTab === 'admin' ? userSearch : contentQuery}
              onChange={(e) => {
                if (topTab === 'admin') {
                  setUserSearch(e.target.value);
                  setAdminTab('users');
                } else {
                  setContentQuery(e.target.value);
                  setTopTab('content');
                }
              }}
              placeholder={topTab === 'admin' ? 'Search users...' : 'Search your posts...'}
              className="flex-1 bg-transparent text-[15px] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                setSearchOpen(false);
                setContentQuery('');
              }}
              aria-label="Close search"
              className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={() => navigate('profile', { username: me?.username })}
              aria-label="Back"
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#050505] hover:bg-[#F0F2F5] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
            >
              <ChevronLeft className="h-6 w-6 stroke-[2]" />
            </button>
            <h1 className="text-[18px] font-bold tracking-[-0.01em] text-[#050505] dark:text-[#E4E6EB]">
              Professional dashboard
            </h1>
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search dashboard"
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#050505] hover:bg-[#F0F2F5] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
            >
              <Search className="h-[22px] w-[22px] stroke-[2.2]" />
            </button>
          </>
        )}
      </div>

      {/* HORIZONTAL SCROLLABLE PILL TABS — Exact match for reference screenshot */}
      <div className="flex items-center gap-1.5 overflow-x-auto px-4 py-3 no-scrollbar sm:px-6">
        {topTabs.map((t) => {
          const active = topTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTopTab(t.id)}
              className={`shrink-0 rounded-full px-4 py-2 text-[15px] font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#EBF5FF] text-[#0866FF] dark:bg-[#263951] dark:text-[#5AA7FF]'
                  : 'text-[#050505] hover:bg-[#F0F2F5] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* INSIGHTS TAB — Pixel-faithful recreation of reference screenshot */}
      {topTab === 'insights' && (
        <div className="px-4 pb-10 pt-2 sm:px-6">
          {/* Period Dropdown + Date Range */}
          <div className="flex items-center justify-between gap-3">
            <div className="relative">
              <button
                type="button"
                onClick={() => setPeriodMenuOpen((v) => !v)}
                className="inline-flex items-center gap-2 rounded-lg bg-[#E4E6EB] px-3.5 py-2 text-[14px] font-semibold text-[#050505] transition-colors hover:bg-[#D8DADF] dark:bg-[#3A3B3C] dark:text-[#E4E6EB] dark:hover:bg-[#4E4F50]"
              >
                <span>Last {days} days</span>
                <ChevronDown className="h-4 w-4 fill-current" />
              </button>
              {periodMenuOpen && (
                <div className="absolute left-0 top-11 z-20 w-44 rounded-lg border border-[#E4E6EB] bg-white py-1 shadow-lg dark:border-[#3E4042] dark:bg-[#242526]">
                  {([7, 28, 90] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => {
                        setDays(d);
                        setPeriodMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between px-3.5 py-2 text-left text-[14px] font-medium hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] ${
                        days === d ? 'text-[#0866FF] font-semibold dark:text-[#5AA7FF]' : ''
                      }`}
                    >
                      <span>Last {d} days</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <span className="text-[15px] font-bold text-[#050505] dark:text-[#E4E6EB]">
              {formatDateRange(ins?.startDate, ins?.endDate, days)}
            </span>
          </div>

          {/* METRIC BLOCK 1: Views */}
          <section className="mt-6">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-[21px] font-bold tracking-[-0.02em] font-mono-tabular text-[#050505] dark:text-[#E4E6EB]">
                  {insightsQuery.isLoading ? '—' : (ins?.currentViews ?? 0).toLocaleString()} Views
                </h2>
                <button
                  type="button"
                  onClick={() => setInfoOpen((cur) => (cur === 'views' ? null : 'views'))}
                  aria-label="Views info"
                  className="flex h-5 w-5 items-center justify-center rounded-full bg-[#65676B] text-white hover:opacity-80 dark:bg-[#B0B3B8] dark:text-[#18191A]"
                >
                  <Info className="h-3.5 w-3.5 stroke-[2.5]" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => setTopTab('engagement')}
                className="text-[15px] font-medium text-[#0866FF] hover:underline dark:text-[#5AA7FF]"
              >
                See all
              </button>
            </div>

            {infoOpen === 'views' && (
              <p className="mt-2 rounded-lg bg-[#F0F2F5] px-3 py-2 text-[12px] text-[#65676B] dark:bg-[#3A3B3C] dark:text-[#B0B3B8]">
                Calculated directly from your real PostgreSQL story views, post reactions, and
                comments over the last {days} days compared to the prior {days} days.
              </p>
            )}

            <DeltaLine pct={ins?.viewsDeltaPct ?? 0} days={days} />

            <div className="mt-5 space-y-4">
              <ComparisonBarRow
                label={`Last ${days} days`}
                value={ins?.currentViews ?? 0}
                maxValue={maxViewsBar}
              />
              <ComparisonBarRow
                label={`Previous ${days} days`}
                value={ins?.previousViews ?? 0}
                maxValue={maxViewsBar}
              />
            </div>
          </section>

          <hr className="my-7 border-[#E4E6EB] dark:border-[#3E4042]" />

          {/* METRIC BLOCK 2: Approximate earnings & Daily Area Line Chart */}
          <section>
            <div className="flex items-start justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[21px] font-bold leading-tight tracking-[-0.02em] font-mono-tabular text-[#050505] dark:text-[#E4E6EB]">
                  ${(ins?.approximateEarningsUsd ?? 0).toFixed(2)} in approximate
                  <br className="sm:hidden" /> earnings
                </h2>
                <button
                  type="button"
                  onClick={() => setInfoOpen((cur) => (cur === 'earnings' ? null : 'earnings'))}
                  aria-label="Earnings info"
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#65676B] text-white hover:opacity-80 dark:bg-[#B0B3B8] dark:text-[#18191A]"
                >
                  <Info className="h-3.5 w-3.5 stroke-[2.5]" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => setTopTab('content')}
                className="shrink-0 pt-0.5 text-[15px] font-medium text-[#0866FF] hover:underline dark:text-[#5AA7FF]"
              >
                See all
              </button>
            </div>

            {infoOpen === 'earnings' && (
              <p className="mt-2 rounded-lg bg-[#F0F2F5] px-3 py-2 text-[12px] text-[#65676B] dark:bg-[#3A3B3C] dark:text-[#B0B3B8]">
                Creator monetization payouts are currently $0.00 until configured. The blue chart
                plots your live daily activity from PostgreSQL across the selected period.
              </p>
            )}

            <DeltaLine pct={ins?.engagementDeltaPct ?? 0} days={days} />

            <BlueAreaChart series={ins?.series || []} baselineLabel="$0.00" />
          </section>
        </div>
      )}

      {/* HOME TAB */}
      {topTab === 'home' && (
        <div className="space-y-5 px-4 pb-10 pt-2 sm:px-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: 'Total posts', value: ins?.totalPostsAllTime ?? 0 },
              { label: `Views (${days}d)`, value: ins?.currentViews ?? 0 },
              { label: `Reactions (${days}d)`, value: ins?.currentReactions ?? 0 },
              { label: `Comments (${days}d)`, value: ins?.currentComments ?? 0 },
            ].map((stat) => (
              <div
                key={stat.label}
                className="rounded-xl border border-[#E4E6EB] bg-[#F8F9FA] p-4 dark:border-[#3E4042] dark:bg-[#1C1D1E]"
              >
                <p className="text-[12px] font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                  {stat.label}
                </p>
                <p className="mt-1 text-[22px] font-bold font-mono-tabular">
                  {formatCompactCount(stat.value)}
                </p>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-[#E4E6EB] p-4 dark:border-[#3E4042]">
            <h3 className="text-[16px] font-bold">Quick actions</h3>
            <p className="mt-0.5 text-[13px] text-[#65676B] dark:text-[#B0B3B8]">
              Share new posts or vertical reels to grow your reach on jabutefy.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => navigate('home')}
                className="rounded-lg bg-[#0866FF] px-4 py-2 text-[14px] font-semibold text-white hover:bg-[#075CE6]"
              >
                Create post
              </button>
              <button
                type="button"
                onClick={() => navigate('video')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#E4E6EB] px-4 py-2 text-[14px] font-semibold text-[#050505] hover:bg-[#D8DADF] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
              >
                <Film className="h-4 w-4" />
                <span>Open Reels</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONTENT TAB */}
      {topTab === 'content' && (
        <div className="space-y-3 px-4 pb-10 pt-2 sm:px-6">
          <div className="flex items-center justify-between">
            <h2 className="text-[17px] font-bold">Recent posts &amp; reels</h2>
            <span className="text-[13px] text-[#65676B] dark:text-[#B0B3B8]">
              {filteredPosts.length} shown
            </span>
          </div>
          {filteredPosts.length === 0 ? (
            <div className="rounded-xl border border-[#E4E6EB] p-8 text-center dark:border-[#3E4042]">
              <p className="text-[14px] text-[#65676B] dark:text-[#B0B3B8]">
                No posts found yet. Share a post or upload a reel to see performance here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#E4E6EB] rounded-xl border border-[#E4E6EB] dark:divide-[#3E4042] dark:border-[#3E4042]">
              {filteredPosts.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-3 p-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-semibold">
                      {p.content || `(${p.postType} post)`}
                    </p>
                    <p className="mt-0.5 text-[12px] text-[#65676B] dark:text-[#B0B3B8]">
                      {p.postType.toUpperCase()} · {formatRelativeTime(p.createdAt)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-4 text-[13px] font-mono-tabular">
                    <div className="text-right">
                      <p className="font-bold">{p.reactionCount}</p>
                      <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8]">Likes</p>
                    </div>
                    <div className="text-right">
                      <p className="font-bold">{p.commentCount}</p>
                      <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8]">Comments</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ENGAGEMENT TAB */}
      {topTab === 'engagement' && (
        <div className="space-y-6 px-4 pb-10 pt-2 sm:px-6">
          <div className="flex items-center justify-between">
            <h2 className="text-[18px] font-bold">Engagement breakdown</h2>
            <span className="text-[13px] font-semibold text-[#65676B] dark:text-[#B0B3B8]">
              Last {days} days
            </span>
          </div>

          <ComparisonBarRow
            label="Post reactions"
            value={ins?.currentReactions ?? 0}
            maxValue={Math.max(
              ins?.currentReactions ?? 0,
              ins?.currentComments ?? 0,
              ins?.currentStoryViews ?? 0,
              1
            )}
          />
          <ComparisonBarRow
            label="Post comments"
            value={ins?.currentComments ?? 0}
            maxValue={Math.max(
              ins?.currentReactions ?? 0,
              ins?.currentComments ?? 0,
              ins?.currentStoryViews ?? 0,
              1
            )}
          />
          <ComparisonBarRow
            label="Story views"
            value={ins?.currentStoryViews ?? 0}
            maxValue={Math.max(
              ins?.currentReactions ?? 0,
              ins?.currentComments ?? 0,
              ins?.currentStoryViews ?? 0,
              1
            )}
          />
          <ComparisonBarRow
            label="Posts published"
            value={ins?.currentPosts ?? 0}
            maxValue={Math.max(ins?.currentPosts ?? 0, ins?.previousPosts ?? 0, 1)}
          />
        </div>
      )}

      {/* ADMIN MODERATION TAB (admins & moderators only — all 12 real endpoints preserved) */}
      {topTab === 'admin' && isAdmin && (
        <div className="space-y-4 px-4 pb-10 pt-1 sm:px-6">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-2 no-scrollbar border-b border-[#E4E6EB] dark:border-[#3E4042]">
            {(
              [
                ['overview', 'Overview'],
                ['users', 'Users'],
                ['posts', 'Posts'],
                ['comments', 'Comments'],
                ['groups', 'Groups'],
                ['pages', 'Pages'],
                ['reports', 'Reports'],
                ['media', 'Media'],
                ['sponsored', 'Sponsored'],
                ['settings', 'Settings'],
                ['audit', 'Audit Logs'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setAdminTab(k)}
                className={`shrink-0 rounded-lg px-3 py-1.5 text-[13px] font-semibold transition-colors ${
                  adminTab === k
                    ? 'bg-[#0866FF] text-white'
                    : 'bg-[#F0F2F5] text-[#65676B] hover:bg-[#E4E6EB] dark:bg-[#3A3B3C] dark:text-[#B0B3B8]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {adminTab === 'overview' && overviewQuery.data && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {Object.entries(overviewQuery.data.stats).map(([k, v]) => (
                <div
                  key={k}
                  className="rounded-xl border border-[#E4E6EB] p-3.5 dark:border-[#3E4042]"
                >
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#65676B] dark:text-[#B0B3B8]">
                    {k.replace(/([A-Z])/g, ' $1')}
                  </p>
                  <p className="mt-1 text-[21px] font-bold font-mono-tabular">
                    {k === 'mediaBytes' ? `${(Number(v) / (1024 * 1024)).toFixed(1)} MB` : v}
                  </p>
                </div>
              ))}
            </div>
          )}

          {adminTab === 'users' && (
            <div className="space-y-3">
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Filter users by name, username, or email..."
                className="w-full rounded-lg border border-[#CED0D4] bg-white px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C]"
              />
              <div className="divide-y divide-[#E4E6EB] rounded-xl border border-[#E4E6EB] dark:divide-[#3E4042] dark:border-[#3E4042]">
                {(usersQuery.data?.users || []).map((u) => (
                  <div key={u.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                    <div>
                      <p className="font-semibold">
                        {u.firstName} {u.lastName}{' '}
                        <span className="text-[#65676B]">(@{u.username})</span>
                      </p>
                      <p className="text-xs text-[#65676B]">{u.email}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        value={u.role}
                        onChange={(e) => updateUserMutation.mutate({ id: u.id, role: e.target.value })}
                        className="rounded border border-[#CED0D4] px-2 py-1 text-xs dark:border-[#3E4042] dark:bg-[#3A3B3C]"
                      >
                        <option value="user">user</option>
                        <option value="moderator">moderator</option>
                        <option value="admin">admin</option>
                      </select>
                      <select
                        value={u.status}
                        onChange={(e) =>
                          updateUserMutation.mutate({ id: u.id, status: e.target.value })
                        }
                        className="rounded border border-[#CED0D4] px-2 py-1 text-xs dark:border-[#3E4042] dark:bg-[#3A3B3C]"
                      >
                        <option value="active">active</option>
                        <option value="suspended">suspended</option>
                      </select>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {adminTab === 'posts' && (
            <div className="divide-y divide-[#E4E6EB] rounded-xl border border-[#E4E6EB] dark:divide-[#3E4042] dark:border-[#3E4042]">
              {(postsQuery.data?.posts || []).map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-3 p-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{p.content || '(media post)'}</p>
                    <p className="text-xs text-[#65676B]">
                      Post #{p.id} · Author #{p.authorId} · {p.audience}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => deletePostMutation.mutate(p.id)}
                    className="rounded-md p-1.5 text-[#E41E3F] hover:bg-[#FFF0F2] dark:hover:bg-red-950/30"
                    aria-label="Delete post"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {adminTab === 'comments' && (
            <div className="divide-y divide-[#E4E6EB] rounded-xl border border-[#E4E6EB] dark:divide-[#3E4042] dark:border-[#3E4042]">
              {(commentsQuery.data?.comments || []).map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-3 p-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="truncate">{c.content}</p>
                    <p className="text-xs text-[#65676B]">Comment #{c.id} · Post #{c.postId}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteCommentMutation.mutate(c.id)}
                    className="rounded-md p-1.5 text-[#E41E3F] hover:bg-[#FFF0F2]"
                    aria-label="Delete comment"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {adminTab === 'groups' && (
            <div className="divide-y divide-[#E4E6EB] rounded-xl border border-[#E4E6EB] dark:divide-[#3E4042] dark:border-[#3E4042]">
              {(groupsQuery.data?.groups || []).map((g) => (
                <div key={g.id} className="flex items-center justify-between p-3 text-sm">
                  <span>
                    <strong>{g.name}</strong> ({g.privacy})
                  </span>
                  <button
                    type="button"
                    onClick={() => deleteGroupMutation.mutate(g.id)}
                    className="text-xs font-semibold text-[#E41E3F] hover:underline"
                  >
                    Delete
                  </button>
                </div>
              ))}
            </div>
          )}

          {adminTab === 'pages' && (
            <div className="divide-y divide-[#E4E6EB] rounded-xl border border-[#E4E6EB] dark:divide-[#3E4042] dark:border-[#3E4042]">
              {(pagesQuery.data?.pages || []).map((p) => (
                <div key={p.id} className="flex items-center justify-between p-3 text-sm">
                  <span>
                    <strong>{p.name}</strong> ({p.category})
                  </span>
                  <button
                    type="button"
                    onClick={() => deletePageMutation.mutate(p.id)}
                    className="text-xs font-semibold text-[#E41E3F] hover:underline"
                  >
                    Delete
                  </button>
                </div>
              ))}
            </div>
          )}

          {adminTab === 'reports' && (
            <div className="divide-y divide-[#E4E6EB] rounded-xl border border-[#E4E6EB] dark:divide-[#3E4042] dark:border-[#3E4042]">
              {(reportsQuery.data?.reports || []).length === 0 ? (
                <p className="p-4 text-sm text-[#65676B]">No reports queued.</p>
              ) : (
                (reportsQuery.data?.reports || []).map((r) => (
                  <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                    <div>
                      <p className="font-semibold">
                        {r.targetType} #{r.targetId} — {r.reason}
                      </p>
                      {r.details && <p className="text-xs text-[#65676B]">{r.details}</p>}
                      <p className="text-xs text-[#65676B]">Status: {r.status}</p>
                    </div>
                    {r.status === 'open' && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => resolveReportMutation.mutate({ id: r.id, status: 'resolved' })}
                          className="rounded-md bg-[#0866FF] px-3 py-1 text-xs font-semibold text-white"
                        >
                          Resolve
                        </button>
                        <button
                          type="button"
                          onClick={() => resolveReportMutation.mutate({ id: r.id, status: 'dismissed' })}
                          className="rounded-md bg-[#E4E6EB] px-3 py-1 text-xs font-semibold text-[#050505] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                        >
                          Dismiss
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {adminTab === 'media' && (
            <div className="divide-y divide-[#E4E6EB] rounded-xl border border-[#E4E6EB] dark:divide-[#3E4042] dark:border-[#3E4042]">
              {(mediaQuery.data?.media || []).map((m) => (
                <div key={m.id} className="flex items-center justify-between p-3 text-xs font-mono-tabular">
                  <span>
                    #{m.id} · {m.kind} · {m.mimeType} ({m.storageProvider})
                  </span>
                  <span>{(m.sizeBytes / 1024).toFixed(1)} KB</span>
                </div>
              ))}
            </div>
          )}

          {adminTab === 'sponsored' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-2 rounded-xl border border-[#E4E6EB] p-3 sm:grid-cols-2 dark:border-[#3E4042]">
                <input
                  type="text"
                  placeholder="Title"
                  value={spTitle}
                  onChange={(e) => setSpTitle(e.target.value)}
                  className="rounded-lg border border-[#CED0D4] px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C]"
                />
                <input
                  type="text"
                  placeholder="Subtitle"
                  value={spSub}
                  onChange={(e) => setSpSub(e.target.value)}
                  className="rounded-lg border border-[#CED0D4] px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C]"
                />
                <input
                  type="url"
                  placeholder="Target URL"
                  value={spUrl}
                  onChange={(e) => setSpUrl(e.target.value)}
                  className="rounded-lg border border-[#CED0D4] px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C]"
                />
                <input
                  type="url"
                  placeholder="Image URL"
                  value={spImg}
                  onChange={(e) => setSpImg(e.target.value)}
                  className="rounded-lg border border-[#CED0D4] px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C]"
                />
                <button
                  type="button"
                  disabled={!spTitle.trim() || createSponsoredMutation.isPending}
                  onClick={() => createSponsoredMutation.mutate()}
                  className="sm:col-span-2 rounded-lg bg-[#0866FF] py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  Add sponsored item
                </button>
              </div>
              <div className="divide-y divide-[#E4E6EB] rounded-xl border border-[#E4E6EB] dark:divide-[#3E4042] dark:border-[#3E4042]">
                {(sponsoredQuery.data?.items || []).map((sp) => (
                  <div key={sp.id} className="flex items-center justify-between p-3 text-sm">
                    <span>
                      <strong>{sp.title}</strong> — {sp.subtitle}
                    </span>
                    <button
                      type="button"
                      onClick={() => deleteSponsoredMutation.mutate(sp.id)}
                      className="text-xs font-semibold text-[#E41E3F]"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {adminTab === 'settings' && (
            <div className="space-y-3">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={siteNotice}
                  onChange={(e) => setSiteNotice(e.target.value)}
                  placeholder="Update site notice..."
                  className="flex-1 rounded-lg border border-[#CED0D4] px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C]"
                />
                <button
                  type="button"
                  onClick={() => saveSettingMutation.mutate()}
                  className="rounded-lg bg-[#0866FF] px-4 py-2 text-sm font-semibold text-white"
                >
                  Save
                </button>
              </div>
              <div className="divide-y divide-[#E4E6EB] rounded-xl border border-[#E4E6EB] dark:divide-[#3E4042] dark:border-[#3E4042]">
                {(settingsQuery.data?.settings || []).map((s) => (
                  <div key={s.key} className="flex justify-between p-3 text-xs">
                    <span className="font-mono font-semibold">{s.key}</span>
                    <span>{s.value}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {adminTab === 'audit' && (
            <div className="divide-y divide-[#E4E6EB] rounded-xl border border-[#E4E6EB] dark:divide-[#3E4042] dark:border-[#3E4042]">
              {(auditQuery.data?.logs || []).map((l) => (
                <div key={l.id} className="flex items-center justify-between p-3 text-xs">
                  <span>
                    Actor #{l.actorId} · <strong>{l.action}</strong> ({l.targetType})
                  </span>
                  <span className="text-[#65676B]">{formatRelativeTime(l.createdAt)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
