import React, { useCallback, useEffect, useRef, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Hash, Loader2, Video, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { normalizeHashtag } from '../lib/routePrefetch';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useAppStore } from '../store/useAppStore';
import { StoriesStrip } from './StoriesStrip';
import { PostComposer } from './PostComposer';
import { PostCard, type PostItem } from './PostCard';
import { Avatar, Card, PostSkeleton } from './ui/Primitives';
import { PullToRefresh } from './ui/PullToRefresh';

function MobileBand() {
  return <div className="h-[2px] w-full bg-[#E4E6EB] dark:bg-[#0D0E0E] sm:hidden" aria-hidden="true" />;
}

export function FeedView({ mode }: { mode: 'home' | 'saved' | 'memories' | 'video' }) {
  const user = useAppStore((s) => s.user);
  const navigate = useAppStore((s) => s.navigate);
  const pendingPostId = useAppStore((s) => s.pendingPostId);
  const clearPendingPost = useAppStore((s) => s.clearPendingPost);
  const homeTapNonce = useAppStore((s) => s.homeTapNonce);
  const queryClient = useQueryClient();
  const isSmUp = useMediaQuery('(min-width: 640px)');

  const [filter, setFilter] = useState<'home' | 'friends' | 'recent' | 'suggested'>('home');
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [limit, setLimit] = useState(15);
  const [homeRefreshing, setHomeRefreshing] = useState(false);

  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const lastHomeTapRef = useRef(homeTapNonce);
  const isFetchingMoreRef = useRef(false);

  const effectiveFilter =
    mode === 'saved'
      ? 'saved'
      : mode === 'memories'
        ? 'memories'
        : mode === 'video'
          ? 'videos'
          : filter;

  const { data, isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: ['feed', effectiveFilter, selectedTag, limit],
    queryFn: () =>
      apiFetch<{ posts: PostItem[]; hasMore: boolean }>(
        `/api/posts/feed?filter=${encodeURIComponent(effectiveFilter)}&limit=${limit}${
          selectedTag ? `&tag=${encodeURIComponent(selectedTag)}` : ''
        }`
      ),
    placeholderData: keepPreviousData,
  });

  const trendingTagsQuery = useQuery({
    queryKey: ['trending-hashtags'],
    queryFn: () =>
      apiFetch<{ hashtags: Array<{ tag: string; count: number }> }>('/api/hashtags/trending'),
    enabled: mode === 'home',
  });

  // Only fetch contacts strip on sm+ viewports where the room strip is displayed
  const friendsQuery = useQuery({
    queryKey: ['friends'],
    queryFn: () =>
      apiFetch<{
        friends: Array<{
          id: number;
          username: string;
          fullName: string;
          avatarUrl: string;
          isOnline: boolean;
        }>;
      }>('/api/friends'),
    enabled: Boolean(user && mode === 'home' && isSmUp),
  });

  const openChatMutation = useMutation({
    mutationFn: (participantId: number) =>
      apiFetch<{ conversationId: number }>('/api/conversations', {
        method: 'POST',
        body: JSON.stringify({ participantIds: [participantId] }),
      }),
    onSuccess: (d) => navigate('messages', { conversationId: d.conversationId }),
  });

  const handleRefresh = useCallback(async () => {
    await Promise.all([
      refetch(),
      mode === 'home'
        ? queryClient.refetchQueries({ queryKey: ['stories'], type: 'active' })
        : Promise.resolve(),
      mode === 'home' ? trendingTagsQuery.refetch() : Promise.resolve(),
    ]);
  }, [refetch, mode, queryClient, trendingTagsQuery]);

  // Tap already-active Home tab to smoothly scroll to top, or refresh in place when already at top
  useEffect(() => {
    if (mode !== 'home') return;
    if (homeTapNonce === lastHomeTapRef.current) return;
    lastHomeTapRef.current = homeTapNonce;

    if (window.scrollY > 40) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    let cancelled = false;
    setHomeRefreshing(true);
    const started = Date.now();
    handleRefresh().finally(() => {
      const remaining = Math.max(0, 340 - (Date.now() - started));
      window.setTimeout(() => {
        if (!cancelled) setHomeRefreshing(false);
      }, remaining);
    });
    return () => {
      cancelled = true;
    };
  }, [homeTapNonce, mode, handleRefresh]);

  const posts = data?.posts || [];
  const hasMore = Boolean(data?.hasMore);
  const friends = friendsQuery.data?.friends || [];
  const cachedTargetPost =
    mode === 'home' && pendingPostId ? posts.find((p) => p.id === pendingPostId) : undefined;

  useEffect(() => {
    isFetchingMoreRef.current = isFetching;
  }, [isFetching]);

  // Automatically prefetch the next batch slightly before scrolling to the bottom
  useEffect(() => {
    const sentinel = loadMoreRef.current;
    if (!sentinel || !hasMore || isError) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !isFetchingMoreRef.current) {
          isFetchingMoreRef.current = true;
          setLimit((l) => l + 15);
        }
      },
      { rootMargin: '420px 0px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, isError, posts.length]);

  const deepPostQuery = useQuery({
    queryKey: ['post', pendingPostId],
    queryFn: () => apiFetch<{ post: PostItem }>(`/api/posts/${pendingPostId}`),
    enabled: Boolean(mode === 'home' && pendingPostId && !cachedTargetPost),
  });

  const deepPost = cachedTargetPost || deepPostQuery.data?.post || null;

  const content = (
    <div className="sm:space-y-2.5">
      {mode === 'home' && (
        <>
          {/* 1. Composer first */}
          <PostComposer />
          <div className="h-[1px] w-full bg-[#E4E6EB] dark:bg-[#0D0E0E] sm:hidden" aria-hidden="true" />

          {/* 2. Stories Carousel directly below composer on mobile */}
          <div className="bg-white px-2 py-2 dark:bg-[#242526] sm:bg-transparent sm:p-0 sm:dark:bg-transparent">
            <StoriesStrip />
          </div>
          <div className="h-[2px] w-full bg-[#E4E6EB] dark:bg-[#0D0E0E] sm:hidden" aria-hidden="true" />

          {/* 3. Create Room & Active Contacts strip (desktop/tablet only for clean mobile feed) */}
          {user && friends.length > 0 && (
            <Card className="hidden sm:block px-4 py-3">
              <div className="flex items-center gap-3 overflow-x-auto no-scrollbar">
                <button
                  type="button"
                  onClick={() => navigate('messages')}
                  className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full border border-[#DCE5F7] bg-white px-3.5 text-[13px] font-semibold text-[#0866FF] transition-colors hover:bg-[#F0F2F5] dark:border-[#3E4042] dark:bg-[#242526] dark:text-[#5AA7FF] dark:hover:bg-[#3A3B3C]"
                >
                  <Video className="h-5 w-5 text-[#A033FF]" />
                  <span className="leading-tight whitespace-nowrap">Create room</span>
                </button>

                {friends.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    title={`Message ${f.fullName}`}
                    onClick={() => openChatMutation.mutate(f.id)}
                    className="shrink-0 transition-transform active:scale-95"
                  >
                    <Avatar
                      src={f.avatarUrl}
                      name={f.fullName}
                      size="md"
                      isOnline={f.isOnline}
                    />
                  </button>
                ))}
              </div>
            </Card>
          )}

          {/* 4. Compact Feed Filter Tabs (desktop & larger screens) */}
          <Card className="hidden sm:flex items-center gap-1 p-1.5">
            {(
              [
                ['home', 'All'],
                ['friends', 'Friends'],
                ['recent', 'Recent'],
                ['suggested', 'Explore'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setFilter(key);
                  setLimit(15);
                }}
                className={`flex-1 rounded-full px-3 py-1.5 text-[13px] font-semibold whitespace-nowrap transition-colors ${
                  filter === key
                    ? 'bg-[#EBF5FF] text-[#0866FF] dark:bg-[#263951] dark:text-[#5AA7FF]'
                    : 'text-[#65676B] hover:bg-[#F0F2F5] dark:text-[#B0B3B8] dark:hover:bg-[#3A3B3C]'
                }`}
              >
                {label}
              </button>
            ))}
          </Card>

          {/* 5. Trending Hashtags Bar (shown only when real hashtags exist in posts) */}
          {(trendingTagsQuery.data?.hashtags || []).length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto bg-white px-3 py-2 no-scrollbar dark:bg-[#242526] sm:rounded-lg sm:fb-card-shadow">
              <span className="inline-flex shrink-0 items-center gap-1 text-[12px] font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                <Hash className="h-3.5 w-3.5 text-[#0866FF]" />
                <span>Trending</span>
              </span>
              {selectedTag && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTag('');
                    setLimit(15);
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#0866FF] px-2.5 py-1 text-[12px] font-semibold text-white transition-transform active:scale-95"
                >
                  <span>{normalizeHashtag(selectedTag)}</span>
                  <X className="h-3 w-3" />
                </button>
              )}
              {(trendingTagsQuery.data?.hashtags || [])
                .filter((h) => h.tag !== selectedTag)
                .map((h) => (
                  <button
                    key={h.tag}
                    type="button"
                    onClick={() => {
                      setSelectedTag(h.tag);
                      setLimit(15);
                    }}
                    className="shrink-0 rounded-full bg-[#F0F2F5] px-2.5 py-1 text-[12px] font-medium text-[#0866FF] transition-[background-color,transform] duration-150 active:scale-95 hover:bg-[#E4E6EB] dark:bg-[#3A3B3C] dark:text-[#5AA7FF] dark:hover:bg-[#4E4F50]"
                  >
                    {normalizeHashtag(h.tag)}
                  </button>
                ))}
            </div>
          )}
        </>
      )}

      {mode !== 'home' && (
        <>
          <Card flushMobile className="px-4 py-3.5">
            <h1 className="text-[20px] font-bold tracking-[-0.02em] text-[#050505] dark:text-[#E4E6EB]">
              {mode === 'saved'
                ? 'Saved'
                : mode === 'memories'
                  ? 'Memories'
                  : 'Reels & Video'}
            </h1>
            <p className="mt-0.5 text-[14px] text-[#65676B] dark:text-[#B0B3B8]">
              {mode === 'saved'
                ? 'Posts you bookmarked for later.'
                : mode === 'memories'
                  ? 'Your previous posts from earlier days.'
                  : 'Videos shared across the community.'}
            </p>
          </Card>
          <MobileBand />
        </>
      )}

      {isLoading && posts.length === 0 ? (
        <div className="divide-y-[6px] divide-[#C9CCD1] dark:divide-[#0D0E0E] sm:divide-y-0 sm:space-y-4">
          <PostSkeleton />
          <PostSkeleton />
        </div>
      ) : isError && posts.length === 0 ? (
        <Card flushMobile className="p-6 text-center">
          <p className="text-sm text-[#65676B] dark:text-[#B0B3B8]">
            Unable to load posts right now.
          </p>
          <button
            type="button"
            onClick={() => refetch()}
            className="mt-3 rounded-md bg-[#0866FF] px-4 py-2 text-sm font-semibold text-white hover:bg-[#075CE6]"
          >
            Try again
          </button>
        </Card>
      ) : posts.length === 0 ? (
        <Card flushMobile className="p-8 text-center">
          <h3 className="text-[16px] font-bold text-[#050505] dark:text-[#E4E6EB]">
            No posts yet
          </h3>
          <p className="mt-1 text-[14px] text-[#65676B] dark:text-[#B0B3B8]">
            {mode === 'home' && user
              ? 'Share your first update above or add friends to see their posts here.'
              : 'Posts matching this view will appear here once shared.'}
          </p>
        </Card>
      ) : (
        <div className="sm:space-y-2.5">
          {posts.map((post, idx) => (
            <React.Fragment key={post.id}>
              <PostCard post={post} />
              {idx < posts.length - 1 && <MobileBand />}
            </React.Fragment>
          ))}

          {hasMore && (
            <div ref={loadMoreRef} className="flex items-center justify-center py-5">
              {isError ? (
                <button
                  type="button"
                  onClick={() => refetch()}
                  className="rounded-full bg-white px-4 py-2 text-[13.5px] font-semibold text-[#0866FF] fb-card-shadow active:scale-95 dark:bg-[#242526] dark:text-[#5AA7FF]"
                >
                  Tap to load more
                </button>
              ) : (
                <Loader2
                  className={`h-5 w-5 text-[#0866FF] dark:text-[#5AA7FF] ${
                    isFetching ? 'animate-spin opacity-100' : 'opacity-40'
                  }`}
                  aria-label="Loading more posts"
                />
              )}
            </div>
          )}
        </div>
      )}

      {mode === 'home' && pendingPostId && deepPost && (
        <PostCard
          key={`notif-post-${deepPost.id}`}
          post={deepPost}
          initialDetailOpen
          modalOnly
          onDetailClose={clearPendingPost}
        />
      )}

      {mode === 'home' && pendingPostId && !deepPost && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) clearPendingPost();
          }}
        >
          <div className="w-full max-w-sm rounded-xl bg-white p-6 text-center shadow-2xl dark:bg-[#242526]">
            {deepPostQuery.isError ? (
              <>
                <p className="text-[15px] font-semibold text-[#050505] dark:text-[#E4E6EB]">
                  Post unavailable
                </p>
                <p className="mt-1 text-[13px] text-[#65676B] dark:text-[#B0B3B8]">
                  This post may have been deleted or its privacy changed.
                </p>
                <button
                  type="button"
                  onClick={clearPendingPost}
                  className="mt-4 rounded-lg bg-[#0866FF] px-4 py-2 text-[13px] font-semibold text-white hover:bg-[#075CE6]"
                >
                  Close
                </button>
              </>
            ) : (
              <p className="text-[14px] font-medium text-[#65676B] dark:text-[#B0B3B8]">
                Opening post...
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );

  if (mode === 'home') {
    return (
      <PullToRefresh onRefresh={handleRefresh} externalRefreshing={homeRefreshing}>
        {content}
      </PullToRefresh>
    );
  }

  return content;
}
