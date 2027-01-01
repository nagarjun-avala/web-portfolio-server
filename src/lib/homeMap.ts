import { db } from "@/lib/db";
import logger from "@/utils/logger";
import type { HomeMapContent } from "@/utils/schemas";

/** The home page shows one project map, so it always has the same id. */
export const HOME_MAP_ID = "000000000000000000000001";

export const getHomeMap = () =>
  db.homeMap.findUnique({ where: { id: HOME_MAP_ID } });

export const saveHomeMap = (content: HomeMapContent) =>
  db.homeMap.upsert({
    where: { id: HOME_MAP_ID },
    create: { id: HOME_MAP_ID, ...content },
    update: content,
  });

const FIRST_PROJECT = "home-ledger";

/** The map the redesigned home page starts with. Edited in the admin after that. */
export const FIRST_HOME_MAP: HomeMapContent = {
  project: "Home Ledger",
  link: `/projects/${FIRST_PROJECT}`,
  about: "a rental platform I'm building",
  apps: [
    { name: "Tenant web app", tech: "Next.js" },
    { name: "Owner web app", tech: "Next.js" },
    { name: "Staff web app", tech: "Next.js" },
    { name: "Mobile apps", tech: "React Native" },
  ],
  core: "Express + TypeScript API",
  coreDetail: "listings, leases, rent invoices, repairs, trust score",
  services: [
    { name: "PostgreSQL", tech: "Prisma" },
    { name: "Redis", tech: "in memory" },
    { name: "Daily jobs", tech: "reminders" },
  ],
};

/**
 * Saves the first map, once: only when no map has ever been saved and the
 * project it shows exists. A map emptied in the admin still has its record,
 * so it stays empty. Best effort: a failure is logged and startup continues.
 */
export const importFirstHomeMap = async (): Promise<void> => {
  try {
    if (await getHomeMap()) return;
    const project = await db.project.findUnique({
      where: { slug: FIRST_PROJECT },
      select: { id: true },
    });
    if (!project) return;
    await db.homeMap.create({ data: { id: HOME_MAP_ID, ...FIRST_HOME_MAP } });
    logger.info("Saved the first home page map");
  } catch (error) {
    logger.warn("Could not save the first home page map", {
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
