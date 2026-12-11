import type { Express, Response } from 'express';
import { and, desc, eq, gte, ilike, lt, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  auditLogs,
  comments,
  events,
  groups,
  marketplaceListings,
  mediaAssets,
  pages,
  postReactions,
  posts,
  reports,
  sponsoredItems,
  stories,
  storyViews,
  systemSettings,
  users,
} from '../../db/schema.ts';
import { requireAdmin, requireAuth, type AuthRequest } from '../auth.ts';
import { isSafeMediaOrHttpUrl, writeAuditLog } from '../helpers.ts';

export function registerAdminRoutes(app: Express) {
  // User report submission (any authenticated user)
  app.post('/api/reports', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const schema = z.object({
      targetType: z.enum(['post', 'comment', 'user', 'group', 'page', 'listing']),
      targetId: z.number().int().positive(),
      reason: z.string().min(3).max(160),
      details: z.string().max(1000).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid report payload' });

    try {
      const [created] = await db
        .insert(reports)
        .values({
          reporterId: me.id,
          targetType: parsed.data.targetType,
          targetId: parsed.data.targetId,
          reason: parsed.data.reason.trim(),
          details: parsed.data.details.trim(),
          status: 'open',
        })
        .returning();
      return res.status(201).json({ report: created });
    } catch {
      return res.status(500).json({ error: 'Failed to submit report' });
    }
  });

  // Public active sponsored items (configured by admins)
  app.get('/api/sponsored', async (_req, res: Response) => {
    try {
      const items = await db
        .select()
        .from(sponsoredItems)
        .where(eq(sponsoredItems.isActive, true))
        .orderBy(desc(sponsoredItems.createdAt))
        .limit(4);
      return res.json({ items });
    } catch {
      return res.status(500).json({ error: 'Failed to load sponsored items' });
    }
  });

  // Creator Insights (available to all signed-in users, 100% real PostgreSQL data)
  app.get('/api/insights/me', requireAuth, async (req: AuthRequest, res: Response) => {
    const me = req.currentUser!;
    const rawDays = Number(req.query.days);
    const days = rawDays === 7 || rawDays === 90 ? rawDays : 28;

    const now = new Date();
    const startCurrent = new Date(now.getTime() - days * 86_400_000);
    const startPrev = new Date(startCurrent.getTime() - days * 86_400_000);

    try {
      const [
        myPostsCountRow,
        curReactionsRow,
        prevReactionsRow,
        curCommentsRow,
        prevCommentsRow,
        curStoryViewsRow,
        prevStoryViewsRow,
        curPostsRow,
        prevPostsRow,
        dailyReactions,
        dailyComments,
        dailyStoryViews,
        topPostsRows,
      ] = await Promise.all([
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(posts)
          .where(and(eq(posts.authorId, me.id), eq(posts.isDeleted, false))),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(postReactions)
          .innerJoin(posts, eq(postReactions.postId, posts.id))
          .where(
            and(
              eq(posts.authorId, me.id),
              eq(posts.isDeleted, false),
              gte(postReactions.createdAt, startCurrent)
            )
          ),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(postReactions)
          .innerJoin(posts, eq(postReactions.postId, posts.id))
          .where(
            and(
              eq(posts.authorId, me.id),
              eq(posts.isDeleted, false),
              gte(postReactions.createdAt, startPrev),
              lt(postReactions.createdAt, startCurrent)
            )
          ),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(comments)
          .innerJoin(posts, eq(comments.postId, posts.id))
          .where(
            and(
              eq(posts.authorId, me.id),
              eq(posts.isDeleted, false),
              eq(comments.isDeleted, false),
              gte(comments.createdAt, startCurrent)
            )
          ),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(comments)
          .innerJoin(posts, eq(comments.postId, posts.id))
          .where(
            and(
              eq(posts.authorId, me.id),
              eq(posts.isDeleted, false),
              eq(comments.isDeleted, false),
              gte(comments.createdAt, startPrev),
              lt(comments.createdAt, startCurrent)
            )
          ),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(storyViews)
          .innerJoin(stories, eq(storyViews.storyId, stories.id))
          .where(and(eq(stories.authorId, me.id), gte(storyViews.viewedAt, startCurrent))),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(storyViews)
          .innerJoin(stories, eq(storyViews.storyId, stories.id))
          .where(
            and(
              eq(stories.authorId, me.id),
              gte(storyViews.viewedAt, startPrev),
              lt(storyViews.viewedAt, startCurrent)
            )
          ),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(posts)
          .where(
            and(
              eq(posts.authorId, me.id),
              eq(posts.isDeleted, false),
              gte(posts.createdAt, startCurrent)
            )
          ),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(posts)
          .where(
            and(
              eq(posts.authorId, me.id),
              eq(posts.isDeleted, false),
              gte(posts.createdAt, startPrev),
              lt(posts.createdAt, startCurrent)
            )
          ),
        db
          .select({
            day: sql<string>`to_char(${postReactions.createdAt}, 'YYYY-MM-DD')`,
            count: sql<number>`count(*)::int`,
          })
          .from(postReactions)
          .innerJoin(posts, eq(postReactions.postId, posts.id))
          .where(
            and(
              eq(posts.authorId, me.id),
              eq(posts.isDeleted, false),
              gte(postReactions.createdAt, startCurrent)
            )
          )
          .groupBy(sql`to_char(${postReactions.createdAt}, 'YYYY-MM-DD')`),
        db
          .select({
            day: sql<string>`to_char(${comments.createdAt}, 'YYYY-MM-DD')`,
            count: sql<number>`count(*)::int`,
          })
          .from(comments)
          .innerJoin(posts, eq(comments.postId, posts.id))
          .where(
            and(
              eq(posts.authorId, me.id),
              eq(posts.isDeleted, false),
              eq(comments.isDeleted, false),
              gte(comments.createdAt, startCurrent)
            )
          )
          .groupBy(sql`to_char(${comments.createdAt}, 'YYYY-MM-DD')`),
        db
          .select({
            day: sql<string>`to_char(${storyViews.viewedAt}, 'YYYY-MM-DD')`,
            count: sql<number>`count(*)::int`,
          })
          .from(storyViews)
          .innerJoin(stories, eq(storyViews.storyId, stories.id))
          .where(and(eq(stories.authorId, me.id), gte(storyViews.viewedAt, startCurrent)))
          .groupBy(sql`to_char(${storyViews.viewedAt}, 'YYYY-MM-DD')`),
        db
          .select({
            id: posts.id,
            content: posts.content,
            postType: posts.postType,
            createdAt: posts.createdAt,
            reactionCount: sql<number>`(SELECT count(*)::int FROM post_reactions pr WHERE pr.post_id = ${posts.id})`,
            commentCount: sql<number>`(SELECT count(*)::int FROM comments c WHERE c.post_id = ${posts.id} AND c.is_deleted = false)`,
          })
          .from(posts)
          .where(and(eq(posts.authorId, me.id), eq(posts.isDeleted, false)))
          .orderBy(desc(posts.createdAt))
          .limit(12),
      ]);

      const curReactions = curReactionsRow[0]?.count ?? 0;
      const prevReactions = prevReactionsRow[0]?.count ?? 0;
      const curComments = curCommentsRow[0]?.count ?? 0;
      const prevComments = prevCommentsRow[0]?.count ?? 0;
      const curStoryViews = curStoryViewsRow[0]?.count ?? 0;
      const prevStoryViews = prevStoryViewsRow[0]?.count ?? 0;
      const curPosts = curPostsRow[0]?.count ?? 0;
      const prevPosts = prevPostsRow[0]?.count ?? 0;

      const currentViews = curStoryViews + curReactions + curComments;
      const previousViews = prevStoryViews + prevReactions + prevComments;
      const viewsDeltaPct =
        previousViews === 0
          ? currentViews > 0
            ? 100
            : 0
          : Math.round(((currentViews - previousViews) / previousViews) * 100);

      const currentEngagement = curReactions + curComments;
      const previousEngagement = prevReactions + prevComments;
      const engagementDeltaPct =
        previousEngagement === 0
          ? currentEngagement > 0
            ? 100
            : 0
          : Math.round(((currentEngagement - previousEngagement) / previousEngagement) * 100);

      const dayMap = new Map<string, { reactions: number; comments: number; storyViews: number }>();
      for (let i = days - 1; i >= 0; i--) {
        const d = new Date(now.getTime() - i * 86_400_000);
        const key = d.toISOString().slice(0, 10);
        dayMap.set(key, { reactions: 0, comments: 0, storyViews: 0 });
      }
      for (const r of dailyReactions) {
        const entry = dayMap.get(r.day);
        if (entry) entry.reactions = r.count;
      }
      for (const c of dailyComments) {
        const entry = dayMap.get(c.day);
        if (entry) entry.comments = c.count;
      }
      for (const s of dailyStoryViews) {
        const entry = dayMap.get(s.day);
        if (entry) entry.storyViews = s.count;
      }

      const series = Array.from(dayMap.entries()).map(([date, val]) => ({
        date,
        reactions: val.reactions,
        comments: val.comments,
        storyViews: val.storyViews,
        total: val.reactions + val.comments + val.storyViews,
      }));

      return res.json({
        days,
        startDate: startCurrent.toISOString(),
        endDate: now.toISOString(),
        totalPostsAllTime: myPostsCountRow[0]?.count ?? 0,
        currentPosts: curPosts,
        previousPosts: prevPosts,
        currentViews,
        previousViews,
        viewsDeltaPct,
        currentReactions: curReactions,
        previousReactions: prevReactions,
        currentComments: curComments,
        previousComments: prevComments,
        currentStoryViews: curStoryViews,
        previousStoryViews: prevStoryViews,
        currentEngagement,
        previousEngagement,
        engagementDeltaPct,
        approximateEarningsUsd: 0,
        series,
        recentPosts: topPostsRows,
      });
    } catch (err) {
      console.error('Insights error:', err);
      return res.status(500).json({ error: 'Failed to load insights' });
    }
  });

  // Protected Admin Endpoints
  app.get('/api/admin/overview', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
    try {
      const [
        usersCount,
        activeUsersCount,
        suspendedUsersCount,
        postsCount,
        commentsCount,
        groupsCount,
        pagesCount,
        listingsCount,
        eventsCount,
        openReportsCount,
        mediaStats,
      ] = await Promise.all([
        db.select({ count: sql<number>`count(*)::int` }).from(users),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(users)
          .where(eq(users.status, 'active')),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(users)
          .where(eq(users.status, 'suspended')),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(posts)
          .where(eq(posts.isDeleted, false)),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(comments)
          .where(eq(comments.isDeleted, false)),
        db.select({ count: sql<number>`count(*)::int` }).from(groups),
        db.select({ count: sql<number>`count(*)::int` }).from(pages),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(marketplaceListings)
          .where(eq(marketplaceListings.status, 'active')),
        db.select({ count: sql<number>`count(*)::int` }).from(events),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(reports)
          .where(eq(reports.status, 'open')),
        db
          .select({
            count: sql<number>`count(*)::int`,
            totalBytes: sql<number>`coalesce(sum(size_bytes), 0)::bigint`,
          })
          .from(mediaAssets),
      ]);

      return res.json({
        stats: {
          totalUsers: usersCount[0]?.count || 0,
          activeUsers: activeUsersCount[0]?.count || 0,
          suspendedUsers: suspendedUsersCount[0]?.count || 0,
          totalPosts: postsCount[0]?.count || 0,
          totalComments: commentsCount[0]?.count || 0,
          totalGroups: groupsCount[0]?.count || 0,
          totalPages: pagesCount[0]?.count || 0,
          activeListings: listingsCount[0]?.count || 0,
          totalEvents: eventsCount[0]?.count || 0,
          openReports: openReportsCount[0]?.count || 0,
          mediaAssetsCount: mediaStats[0]?.count || 0,
          mediaBytes: Number(mediaStats[0]?.totalBytes || 0),
        },
      });
    } catch (err) {
      console.error('Admin overview failed:', err);
      return res.status(500).json({ error: 'Failed to load admin statistics' });
    }
  });

  app.get('/api/admin/users', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    const q = String(req.query.q || '').trim();
    try {
      const rows = q
        ? await db
            .select()
            .from(users)
            .where(
              or(
                ilike(users.username, `%${q}%`),
                ilike(users.email, `%${q}%`),
                ilike(users.firstName, `%${q}%`),
                ilike(users.lastName, `%${q}%`)
              )
            )
            .orderBy(desc(users.createdAt))
            .limit(100)
        : await db.select().from(users).orderBy(desc(users.createdAt)).limit(100);

      return res.json({
        users: rows.map((u) => ({
          id: u.id,
          username: u.username,
          email: u.email,
          firstName: u.firstName,
          lastName: u.lastName,
          role: u.role,
          status: u.status,
          emailVerified: u.emailVerified,
          createdAt: u.createdAt.toISOString(),
        })),
      });
    } catch {
      return res.status(500).json({ error: 'Failed to load users' });
    }
  });

  app.patch('/api/admin/users/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    const admin = req.currentUser!;
    const targetId = Number(req.params.id);
    const schema = z.object({
      status: z.enum(['active', 'suspended']).optional(),
      role: z.enum(['user', 'moderator', 'admin']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!Number.isInteger(targetId) || !parsed.success) {
      return res.status(400).json({ error: 'Invalid user moderation update' });
    }
    if (targetId === admin.id && parsed.data.status === 'suspended') {
      return res.status(400).json({ error: 'Administrators cannot suspend their own account' });
    }
    try {
      const [updated] = await db
        .update(users)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(users.id, targetId))
        .returning();
      if (!updated) return res.status(404).json({ error: 'User not found' });

      await writeAuditLog({
        adminId: admin.id,
        action: 'user_updated',
        targetType: 'user',
        targetId,
        metadata: parsed.data,
      });

      return res.json({
        user: {
          id: updated.id,
          username: updated.username,
          email: updated.email,
          role: updated.role,
          status: updated.status,
        },
      });
    } catch {
      return res.status(500).json({ error: 'Failed to update user' });
    }
  });

  app.get('/api/admin/posts', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
    try {
      const rows = await db
        .select()
        .from(posts)
        .where(eq(posts.isDeleted, false))
        .orderBy(desc(posts.createdAt))
        .limit(60);
      return res.json({ posts: rows });
    } catch {
      return res.status(500).json({ error: 'Failed to load posts' });
    }
  });

  app.delete('/api/admin/posts/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    const admin = req.currentUser!;
    const postId = Number(req.params.id);
    if (!Number.isInteger(postId)) return res.status(400).json({ error: 'Invalid post ID' });
    try {
      await db.update(posts).set({ isDeleted: true, updatedAt: new Date() }).where(eq(posts.id, postId));
      await writeAuditLog({
        adminId: admin.id,
        action: 'post_removed',
        targetType: 'post',
        targetId: postId,
      });
      return res.json({ success: true });
    } catch {
      return res.status(500).json({ error: 'Failed to remove post' });
    }
  });

  app.get('/api/admin/comments', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
    try {
      const rows = await db
        .select()
        .from(comments)
        .where(eq(comments.isDeleted, false))
        .orderBy(desc(comments.createdAt))
        .limit(60);
      return res.json({ comments: rows });
    } catch {
      return res.status(500).json({ error: 'Failed to load comments' });
    }
  });

  app.delete('/api/admin/comments/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    const admin = req.currentUser!;
    const commentId = Number(req.params.id);
    if (!Number.isInteger(commentId)) return res.status(400).json({ error: 'Invalid comment ID' });
    try {
      await db.update(comments).set({ isDeleted: true }).where(eq(comments.id, commentId));
      await writeAuditLog({
        adminId: admin.id,
        action: 'comment_removed',
        targetType: 'comment',
        targetId: commentId,
      });
      return res.json({ success: true });
    } catch {
      return res.status(500).json({ error: 'Failed to remove comment' });
    }
  });

  app.get('/api/admin/groups', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
    try {
      const rows = await db.select().from(groups).orderBy(desc(groups.createdAt)).limit(60);
      return res.json({ groups: rows });
    } catch {
      return res.status(500).json({ error: 'Failed to load groups' });
    }
  });

  app.get('/api/admin/pages', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
    try {
      const rows = await db.select().from(pages).orderBy(desc(pages.createdAt)).limit(60);
      return res.json({ pages: rows });
    } catch {
      return res.status(500).json({ error: 'Failed to load pages' });
    }
  });

  app.get('/api/admin/marketplace', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
    try {
      const rows = await db
        .select()
        .from(marketplaceListings)
        .orderBy(desc(marketplaceListings.createdAt))
        .limit(60);
      return res.json({ listings: rows });
    } catch {
      return res.status(500).json({ error: 'Failed to load listings' });
    }
  });

  app.get('/api/admin/reports', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
    try {
      const rows = await db.select().from(reports).orderBy(desc(reports.createdAt)).limit(100);
      return res.json({
        reports: rows.map((r) => ({
          ...r,
          createdAt: r.createdAt.toISOString(),
          updatedAt: r.updatedAt.toISOString(),
        })),
      });
    } catch {
      return res.status(500).json({ error: 'Failed to load reports' });
    }
  });

  app.patch('/api/admin/reports/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    const admin = req.currentUser!;
    const reportId = Number(req.params.id);
    const schema = z.object({
      status: z.enum(['open', 'reviewed', 'resolved', 'dismissed']),
      resolutionNote: z.string().max(500).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!Number.isInteger(reportId) || !parsed.success) {
      return res.status(400).json({ error: 'Invalid report update' });
    }
    try {
      const [updated] = await db
        .update(reports)
        .set({
          status: parsed.data.status,
          resolutionNote: parsed.data.resolutionNote,
          reviewedById: admin.id,
          updatedAt: new Date(),
        })
        .where(eq(reports.id, reportId))
        .returning();
      if (!updated) return res.status(404).json({ error: 'Report not found' });

      await writeAuditLog({
        adminId: admin.id,
        action: 'report_updated',
        targetType: 'report',
        targetId: reportId,
        metadata: parsed.data,
      });

      return res.json({ report: updated });
    } catch {
      return res.status(500).json({ error: 'Failed to update report' });
    }
  });

  app.get('/api/admin/media', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
    try {
      const rows = await db.select().from(mediaAssets).orderBy(desc(mediaAssets.createdAt)).limit(100);
      return res.json({ media: rows });
    } catch {
      return res.status(500).json({ error: 'Failed to load media inventory' });
    }
  });

  app.get('/api/admin/audit-logs', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
    try {
      const rows = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(100);
      return res.json({
        logs: rows.map((l) => ({ ...l, createdAt: l.createdAt.toISOString() })),
      });
    } catch {
      return res.status(500).json({ error: 'Failed to load audit logs' });
    }
  });

  app.post('/api/admin/sponsored', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    const admin = req.currentUser!;
    const schema = z.object({
      title: z.string().min(2).max(120),
      subtitle: z.string().max(240).optional().default(''),
      imageUrl: z
        .string()
        .max(500)
        .refine(isSafeMediaOrHttpUrl, 'Image URL must be a valid media path or http(s) URL')
        .optional()
        .default(''),
      targetUrl: z.string().max(500).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid sponsored item' });
    if (parsed.data.targetUrl && !/^https?:\/\//i.test(parsed.data.targetUrl)) {
      return res.status(400).json({ error: 'Target URL must use http:// or https://' });
    }
    try {
      const [created] = await db
        .insert(sponsoredItems)
        .values({
          title: parsed.data.title.trim(),
          subtitle: parsed.data.subtitle.trim(),
          imageUrl: parsed.data.imageUrl.trim(),
          targetUrl: parsed.data.targetUrl.trim(),
          isActive: true,
          createdById: admin.id,
        })
        .returning();
      await writeAuditLog({
        adminId: admin.id,
        action: 'sponsored_created',
        targetType: 'sponsored_item',
        targetId: created.id,
      });
      return res.status(201).json({ item: created });
    } catch {
      return res.status(500).json({ error: 'Failed to create sponsored item' });
    }
  });

  app.delete('/api/admin/sponsored/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    const admin = req.currentUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid ID' });
    try {
      await db.delete(sponsoredItems).where(eq(sponsoredItems.id, id));
      await writeAuditLog({
        adminId: admin.id,
        action: 'sponsored_deleted',
        targetType: 'sponsored_item',
        targetId: id,
      });
      return res.json({ success: true });
    } catch {
      return res.status(500).json({ error: 'Failed to remove sponsored item' });
    }
  });

  app.get('/api/admin/settings', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
    try {
      const rows = await db.select().from(systemSettings);
      const settings: Record<string, string> = {};
      for (const r of rows) settings[r.key] = r.value;
      return res.json({ settings });
    } catch {
      return res.status(500).json({ error: 'Failed to load settings' });
    }
  });

  app.patch('/api/admin/settings', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    const admin = req.currentUser!;
    const schema = z.record(z.string(), z.string().max(500));
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid settings payload' });

    try {
      for (const [key, value] of Object.entries(parsed.data)) {
        await db
          .insert(systemSettings)
          .values({ key, value, updatedAt: new Date() })
          .onConflictDoUpdate({
            target: systemSettings.key,
            set: { value, updatedAt: new Date() },
          });
      }
      await writeAuditLog({
        adminId: admin.id,
        action: 'system_settings_updated',
        metadata: parsed.data,
      });
      return res.json({ success: true });
    } catch {
      return res.status(500).json({ error: 'Failed to update system settings' });
    }
  });
}
