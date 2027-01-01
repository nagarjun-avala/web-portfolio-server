import { Request, Response } from "express";
import { db } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { UAParser } from "ua-parser-js";

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Anonymise IP for GDPR compliance (same approach as requestLogger) */
function anonymizeIP(ip?: string): string {
  if (!ip) return "unknown";
  if (ip.includes(":")) return ip.split(":").slice(0, 3).join(":") + "::xxx"; // IPv6
  return ip.replace(/\d+\.\d+$/, "xxx.xxx"); // IPv4
}

/** Two-letter country code, or null. "XX" is how lookups say "unknown". */
export function countryCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) && code !== "XX" ? code : null;
}

const BOT_REGEX =
  /bot|crawl|spider|slurp|postman|curl|wget|axios|node-fetch|python|headless|puppeteer/i;

function isBot(ua = ""): boolean {
  return BOT_REGEX.test(ua);
}

// ─── Controllers ─────────────────────────────────────────────────────────────

/**
 * POST /api/visitors
 * Public endpoint – called by the web-developer-folio VisitorTracker component.
 * Stores an anonymised visit record in MongoDB.
 */
export const logVisit = async (req: Request, res: Response): Promise<void> => {
  const rawUA = req.headers["user-agent"] || "";
  const uaParser = new UAParser(rawUA);
  const ua = uaParser.getResult();

  const bot = isBot(rawUA);

  // Keep stored strings short: these come straight from the visitor.
  const text = (value: unknown, max: number) =>
    typeof value === "string" && value ? value.slice(0, max) : null;
  const page = text(req.body?.page, 300) ?? "/";
  const referrer =
    text(req.body?.referrer, 500) ?? text(req.headers["referer"], 500);

  await db.visitorLog.create({
    data: {
      ip: anonymizeIP(req.ip),
      userAgent: rawUA ? rawUA.slice(0, 500) : null,
      browser: ua.browser.name || null,
      os: ua.os.name || null,
      device: ua.device.type || "desktop",
      page,
      referrer,
      country: countryCode(req.body?.country),
      isBot: bot,
    },
  });

  res.status(201).json({ success: true });
};

/**
 * GET /api/visitors
 * Protected – admin only. Returns paginated visitor logs.
 * Query params: page, limit, isBot, device, from, to
 */
export const getLogs = async (req: Request, res: Response): Promise<void> => {
  const page = Math.max(1, parseInt(req.query.page as string) || 1);
  const limit = Math.min(100, parseInt(req.query.limit as string) || 50);
  const skip = (page - 1) * limit;

  // Filters
  const where: Prisma.VisitorLogWhereInput = {};

  if (req.query.isBot !== undefined) {
    where.isBot = req.query.isBot === "true";
  }
  if (req.query.device) {
    where.device = req.query.device as string;
  }
  if (req.query.from || req.query.to) {
    where.createdAt = {};
    if (req.query.from)
      where.createdAt.gte = new Date(req.query.from as string);
    if (req.query.to) where.createdAt.lte = new Date(req.query.to as string);
  }

  const [logs, total] = await Promise.all([
    db.visitorLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
    db.visitorLog.count({ where }),
  ]);

  res.json({
    success: true,
    data: logs,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  });
};

/**
 * GET /api/visitors/stats
 * Protected – admin only. Returns aggregated visitor analytics.
 */
export const getStats = async (req: Request, res: Response): Promise<void> => {
  const now = new Date();
  const thirtyDaysAgo = new Date(now);
  thirtyDaysAgo.setDate(now.getDate() - 30);

  const [
    totalVisits,
    humanVisits,
    botVisits,
    deviceBreakdown,
    browserBreakdown,
    recentLogs,
  ] = await Promise.all([
    db.visitorLog.count(),
    db.visitorLog.count({ where: { isBot: false } }),
    db.visitorLog.count({ where: { isBot: true } }),
    db.visitorLog.groupBy({
      by: ["device"],
      _count: { device: true },
    }),
    db.visitorLog.groupBy({
      by: ["browser"],
      _count: { browser: true },
      orderBy: { _count: { browser: "desc" } },
      take: 6,
    }),
    // Last 30 days logs for trend chart (fetch all, aggregate in-memory)
    db.visitorLog.findMany({
      where: { createdAt: { gte: thirtyDaysAgo }, isBot: false },
      select: { createdAt: true, country: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  // Build per-day counts for the last 30 days
  const dailyCounts: Record<string, number> = {};
  for (let i = 29; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    dailyCounts[d.toISOString().slice(0, 10)] = 0;
  }
  for (const log of recentLogs) {
    const key = log.createdAt.toISOString().slice(0, 10);
    if (key in dailyCounts) dailyCounts[key]++;
  }

  // Same visits as dailyVisits, by country. null: not known (older visits).
  const byCountry = new Map<string | null, number>();
  for (const { createdAt, country } of recentLogs) {
    if (!(createdAt.toISOString().slice(0, 10) in dailyCounts)) continue;
    byCountry.set(country ?? null, (byCountry.get(country ?? null) ?? 0) + 1);
  }
  const countryBreakdown = [...byCountry]
    .map(([country, count]) => ({ country, count }))
    .sort((a, b) => b.count - a.count);

  const dailyVisits = Object.entries(dailyCounts).map(([date, count]) => ({
    date,
    count,
  }));

  res.json({
    success: true,
    data: {
      totalVisits,
      humanVisits,
      botVisits,
      deviceBreakdown: deviceBreakdown.map((d) => ({
        device: d.device || "desktop",
        count: d._count.device,
      })),
      browserBreakdown: browserBreakdown.map((b) => ({
        browser: b.browser || "Unknown",
        count: b._count.browser,
      })),
      dailyVisits,
      countryBreakdown,
    },
  });
};

export default { logVisit, getLogs, getStats };
