import { db } from "@/lib/db";
import logger from "@/utils/logger";
import type { UsesPageContent } from "@/utils/schemas";

/** There is one /uses page, so it always has the same id. */
export const USES_PAGE_ID = "000000000000000000000001";

export const getUsesPage = () =>
  db.usesPage.findUnique({ where: { id: USES_PAGE_ID } });

export const saveUsesPage = (content: UsesPageContent) =>
  db.usesPage.upsert({
    where: { id: USES_PAGE_ID },
    create: { id: USES_PAGE_ID, ...content },
    update: content,
  });

/**
 * The text the site had built in before /uses became editable. It is only
 * used by importOriginalUsesPage, and both can go once that has run in
 * production.
 */
export const ORIGINAL_USES_PAGE: UsesPageContent = {
  intro:
    "Hardware, software, and tools I reach for every day. Updated as my workflow evolves.",
  specs: [
    {
      label: "OS",
      value: "Ubuntu · WSL",
    },
    {
      label: "Host",
      value: "ASUS VivoBook 15",
    },
    {
      label: "Shell",
      value: "zsh + oh-my-zsh",
    },
    {
      label: "Editor",
      value: "VS Code (vim keys)",
    },
    {
      label: "Cloud",
      value: "AWS · Vercel · Render",
    },
  ],
  groups: [
    {
      title: "Hardware",
      path: "/dev",
      items: [
        {
          name: "Laptop",
          description: "ASUS VivoBook 15 — workhorse for everything",
        },
        {
          name: "Monitor",
          description:
            '24" FHD IPS — secondary display for extra screen real estate',
        },
        {
          name: "Keyboard",
          description:
            "Mechanical keyboard for tactile feedback during long coding sessions",
        },
        {
          name: "Mouse",
          description: "Wireless ergonomic mouse",
        },
      ],
    },
    {
      title: "Editor & Terminal",
      path: "~/.config",
      items: [
        {
          name: "VS Code",
          description: "Primary editor — clean, fast, and extensible",
        },
        {
          name: "Zsh + Oh My Zsh",
          description: "Terminal setup with aliases and plugins for speed",
        },
        {
          name: "GitHub Copilot",
          description: "AI pair programmer to accelerate boilerplate workflows",
        },
        {
          name: "Vim keybindings",
          description: "Muscle memory for cursor movement inside VS Code",
        },
      ],
    },
    {
      title: "Cloud & DevOps",
      path: "/opt/cloud",
      items: [
        {
          name: "AWS (EC2, S3, Lambda)",
          description: "Primary cloud provider — used for production workloads",
        },
        {
          name: "Docker + Docker Compose",
          description: "Containerization for consistent dev/prod environments",
        },
        {
          name: "GitHub Actions",
          description: "CI/CD pipelines — lint, test, build, deploy",
        },
        {
          name: "Vercel",
          description: "Frontend deployments with zero-config Next.js support",
        },
      ],
    },
    {
      title: "Backend & Databases",
      path: "/srv",
      items: [
        {
          name: "Node.js + Express",
          description: "RESTful API server with TypeScript",
        },
        {
          name: "PostgreSQL",
          description: "Primary relational database for production apps",
        },
        {
          name: "Redis",
          description: "Caching layer for high-frequency reads",
        },
        {
          name: "Prisma",
          description: "Type-safe ORM with migrations and schema management",
        },
      ],
    },
    {
      title: "Productivity",
      path: "/usr/bin",
      items: [
        {
          name: "Linear",
          description: "Project and issue tracking",
        },
        {
          name: "Notion",
          description: "Documentation and knowledge base",
        },
        {
          name: "Figma",
          description: "UI/UX design and prototyping",
        },
        {
          name: "Postman",
          description: "API testing and documentation",
        },
      ],
    },
    {
      title: "This Site",
      path: "./portfolio",
      items: [
        {
          name: "Next.js 16 (App Router)",
          description: "SSR + ISR for performance and SEO",
        },
        {
          name: "Tailwind CSS + shadcn/ui",
          description: "Utility-first styling with accessible components",
        },
        {
          name: "Motion",
          description: "Animations and micro-interactions",
        },
        {
          name: "Cloudinary",
          description: "Media storage and optimized image delivery",
        },
      ],
    },
  ],
};

/**
 * Carries the original /uses text over to the database, once: only when there
 * is a profile and the page has never been saved. A page emptied from the
 * admin still has its record, so it stays empty. Best effort: a failure is
 * logged and startup continues.
 */
export const importOriginalUsesPage = async (): Promise<void> => {
  try {
    if (await getUsesPage()) return;
    if (!(await db.profile.findFirst({ select: { id: true } }))) return;
    await db.usesPage.create({
      data: { id: USES_PAGE_ID, ...ORIGINAL_USES_PAGE },
    });
    logger.info("Imported the original /uses page");
  } catch (error) {
    logger.warn("Could not import the original /uses page", {
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
