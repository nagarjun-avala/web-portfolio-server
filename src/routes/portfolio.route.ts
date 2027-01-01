import { Router } from "express";
import rateLimit from "express-rate-limit";
import portfolioCtrl from "@/controllers/portfolio.ctrl";
import asyncHandler from "@/utils/asyncHandler";
import { verifyToken } from "@/middleware/auth";
import { validateBody } from "@/middleware/validate";
import { homeMapContent, usesPageContent } from "@/utils/schemas";
const router = Router();

import {
  redisCache,
  invalidateCacheAfterWrite,
} from "@/middleware/cacheMiddleware";

// GET /api/portfolio (Aggregated Response) — cached 5 min in Redis
router.get("/", redisCache(300), asyncHandler(portfolioCtrl.getPortfolioData));

// GET /api/portfolio/projects/:slug
router.get(
  "/projects/:slug",
  redisCache(300),
  asyncHandler(portfolioCtrl.getProjectBySlug),
);

// GET /api/portfolio/blogs/:id
router.get(
  "/blogs/:id",
  redisCache(300),
  asyncHandler(portfolioCtrl.getBlogById),
);

// Clears every /api/portfolio* cache entry after a successful change
const invalidatePortfolioCache = invalidateCacheAfterWrite();

// POST /api/portfolio/blogs/:id/view — public, counts one view of a post.
// Not cached; limited per IP so the counter can't be inflated cheaply.
const viewLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many requests" },
});
router.post(
  "/blogs/:id/view",
  viewLimiter,
  asyncHandler(portfolioCtrl.recordBlogView),
);

// PATCH /api/portfolio (Update Profile/Singleton)
router.patch(
  "/",
  verifyToken,
  invalidatePortfolioCache,
  portfolioCtrl.updatePatch,
);

// PUT /api/portfolio/uses (Replace the /uses page)
router.put(
  "/uses",
  verifyToken,
  validateBody(usesPageContent),
  invalidatePortfolioCache,
  portfolioCtrl.updateUses,
);

// PUT /api/portfolio/home-map (Replace the home page's project map)
router.put(
  "/home-map",
  verifyToken,
  validateBody(homeMapContent),
  invalidatePortfolioCache,
  portfolioCtrl.updateHomeMap,
);

// POST /api/portfolio/item/:section (Create Item)
router.post(
  "/item/:section",
  verifyToken,
  invalidatePortfolioCache,
  portfolioCtrl.createPortfolioSection,
);

// PUT /api/portfolio/item/:section/:id (Update Item)
router.put(
  "/item/:section/:id",
  verifyToken,
  invalidatePortfolioCache,
  portfolioCtrl.updateSpecificSectionItem,
);

// POST /api/portfolio/restore (Full Restore from Backup)
router.post(
  "/restore",
  verifyToken,
  invalidatePortfolioCache,
  portfolioCtrl.restorePortfolio,
);

// DELETE /api/portfolio/item/:section/:id (Delete Item)
router.delete(
  "/item/:section/:id",
  verifyToken,
  invalidatePortfolioCache,
  portfolioCtrl.deleteSpecificSectionItemId,
);
router.delete(
  "/",
  verifyToken,
  invalidatePortfolioCache,
  portfolioCtrl.deleteEntirePortfolio,
);

export default router;
