import { Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { slugify, ensureUniqueSlug } from "../utils/slugify";
import { calculateReadingTime } from "../utils/readingTime";
import { sendServerError } from "@/utils/serverError";
import { z } from "zod";
import { isAdminRequest } from "@/utils/requestAuth";
import { isPublicItem, publicItems } from "@/utils/publicContent";
import { pickWritable } from "@/utils/modelFields";
import { HOME_MAP_ID, getHomeMap, saveHomeMap } from "@/lib/homeMap";
import { USES_PAGE_ID, getUsesPage, saveUsesPage } from "@/lib/usesPage";
import {
  homeMapContent,
  usesPageContent,
  type HomeMapContent,
  type UsesPageContent,
} from "@/utils/schemas";

const emailSchema = z.string().trim().email();

// Helper to dynamically select the Prisma delegate based on the section URL param
const getPrismaDelegate = (section: string) => {
  switch (section) {
    case "projects":
      return db.project;
    case "experience":
      return db.experience;
    case "education":
      return db.education;
    case "certifications":
      return db.certification;
    case "blogs":
      return db.blog;
    default:
      return null;
  }
};

/** Find a blog post by id, or by slug if the value isn't an id. */
const findBlog = async (idOrSlug: string) => {
  if (/^[a-f0-9]{24}$/i.test(idOrSlug)) {
    const byId = await db.blog.findUnique({ where: { id: idOrSlug } });
    if (byId) return byId;
  }
  return db.blog.findUnique({ where: { slug: idOrSlug } });
};

const PortfolioController = {
  getPortfolioData: async (req: Request, res: Response) => {
    try {
      // Parallel fetch for performance using Prisma
      // Note: We include relations for the Profile
      const [
        profile,
        projects,
        experience,
        education,
        certifications,
        blogs,
        uses,
        homeMap,
      ] = await Promise.all([
        db.profile.findFirst({
          include: {
            hero: true,
            about: true,
            techStack: {
              orderBy: { order: "asc" },
            },
          },
        }),
        db.project.findMany({ orderBy: { order: "asc" }, take: 200 }),
        db.experience.findMany({ orderBy: { order: "asc" }, take: 100 }),
        db.education.findMany({ orderBy: { order: "asc" }, take: 100 }),
        db.certification.findMany({ orderBy: { order: "asc" }, take: 200 }),
        db.blog.findMany({ orderBy: { order: "asc" }, take: 200 }),
        getUsesPage(),
        getHomeMap(),
      ]);

      if (!profile) {
        return res
          .status(404)
          .json({ success: false, message: "Profile not found" });
      }

      // Visitors only see published, public items; the signed-in admin sees all.
      const all = await isAdminRequest(req);
      const responseData = {
        ...profile,
        projects: all ? projects : publicItems(projects),
        experience: all ? experience : publicItems(experience),
        education: all ? education : publicItems(education),
        certifications: all ? certifications : publicItems(certifications),
        blogs: all ? blogs : publicItems(blogs),
        uses,
        homeMap,
      };

      res.json({ success: true, data: responseData });
    } catch (error) {
      sendServerError(res, error, "Fetch Error");
    }
  },

  getProjectBySlug: async (req: Request, res: Response) => {
    try {
      const { slug } = req.params;
      const project = await db.project.findUnique({
        where: { slug: String(slug) },
      });

      if (
        !project ||
        (!isPublicItem(project) && !(await isAdminRequest(req)))
      ) {
        return res
          .status(404)
          .json({ success: false, message: "Project not found" });
      }

      res.json({ success: true, data: project });
    } catch (error) {
      sendServerError(res, error, "Get project error");
    }
  },

  getBlogById: async (req: Request, res: Response) => {
    try {
      const blog = await findBlog(String(req.params.id));

      if (!blog || (!isPublicItem(blog) && !(await isAdminRequest(req)))) {
        return res
          .status(404)
          .json({ success: false, message: "Blog not found" });
      }

      res.json({ success: true, data: blog });
    } catch (error) {
      sendServerError(res, error, "Get blog error");
    }
  },

  /** POST /api/portfolio/blogs/:id/view — counts one view of a public post. */
  recordBlogView: async (req: Request, res: Response) => {
    try {
      const blog = await findBlog(String(req.params.id));
      if (!blog || !isPublicItem(blog)) {
        return res
          .status(404)
          .json({ success: false, message: "Blog not found" });
      }
      const updated = await db.blog.update({
        where: { id: blog.id },
        data: { viewCount: { increment: 1 } },
        select: { viewCount: true },
      });
      res.json({ success: true, data: updated });
    } catch (error) {
      sendServerError(res, error, "Record blog view error");
    }
  },

  createPortfolioSection: async (req: Request, res: Response) => {
    try {
      const section = Array.isArray(req.params.section)
        ? req.params.section[0]
        : req.params.section;
      const delegate = getPrismaDelegate(section);

      if (!delegate) {
        return res
          .status(400)
          .json({ success: false, message: "Invalid section" });
      }

      const data = { ...req.body };

      // Blog-specific preprocessing
      if (section === "blogs") {
        // Auto-generate slug if not provided
        if (!data.slug && data.title) {
          const baseSlug = slugify(data.title);
          const existingBlogs = await db.blog.findMany({
            select: { slug: true },
          });
          data.slug = ensureUniqueSlug(
            baseSlug,
            existingBlogs.map((b) => b.slug),
          );
        }

        // Calculate reading time from content
        if (data.content) {
          data.readingTime = calculateReadingTime(data.content);
        }

        // Set publishedAt if status is PUBLISHED and not already set
        if (data.status === "PUBLISHED" && !data.publishedAt) {
          data.publishedAt = new Date();
        }
      }

      // @ts-expect-error - Prisma delegates share the create signature
      const newItem = await delegate.create({
        data,
      });

      res.json({ success: true, message: "Item added", data: newItem });
    } catch (error) {
      sendServerError(res, error, "Create section error");
    }
  },

  updateSpecificSectionItem: async (req: Request, res: Response) => {
    try {
      const { section: rawSection, id } = req.params;
      const section = Array.isArray(rawSection) ? rawSection[0] : rawSection;
      const delegate = getPrismaDelegate(section);

      if (!delegate) {
        return res
          .status(400)
          .json({ success: false, message: "Invalid section" });
      }

      const data = { ...req.body };

      // Blog-specific preprocessing
      if (section === "blogs") {
        // Regenerate slug if title changed and slug not explicitly provided
        if (data.title && !req.body.slug) {
          const currentBlog = await db.blog.findUnique({
            where: { id: String(id) },
            select: { slug: true },
          });
          const newSlug = slugify(data.title);

          // Only update slug if it's different and not causing conflicts
          if (currentBlog && newSlug !== currentBlog.slug) {
            const existingBlogs = await db.blog.findMany({
              where: { id: { not: String(id) } },
              select: { slug: true },
            });
            data.slug = ensureUniqueSlug(
              newSlug,
              existingBlogs.map((b) => b.slug),
            );
          }
        }

        // Recalculate reading time if content changed
        if (data.content) {
          data.readingTime = calculateReadingTime(data.content);
        }

        // Update publishedAt if status changed to PUBLISHED
        if (data.status === "PUBLISHED") {
          const currentBlog = await db.blog.findUnique({
            where: { id: String(id) },
            select: { publishedAt: true },
          });
          if (currentBlog && !currentBlog.publishedAt) {
            data.publishedAt = new Date();
          }
        }
      }

      // @ts-expect-error - Prisma delegates share the update signature
      const updatedItem = await delegate.update({
        where: { id: String(id) },
        data,
      });

      res.json({ success: true, message: "Item updated", data: updatedItem });
    } catch (error) {
      sendServerError(res, error, "Update section item error");
    }
  },

  deleteSpecificSectionItemId: async (req: Request, res: Response) => {
    try {
      const { section: rawSection, id } = req.params;
      const section = Array.isArray(rawSection) ? rawSection[0] : rawSection;
      const delegate = getPrismaDelegate(section);

      if (!delegate) {
        return res
          .status(400)
          .json({ success: false, message: "Invalid section" });
      }

      // @ts-expect-error - Prisma delete signature mismatch
      await delegate.delete({
        where: { id },
      });

      res.json({ success: true, message: "Item deleted" });
    } catch (error) {
      sendServerError(res, error, "Delete section item error");
    }
  },

  deleteEntirePortfolio: async (req: Request, res: Response) => {
    try {
      // Transactional delete to ensure clean state
      await db.$transaction([
        db.profile.deleteMany(),
        db.hero.deleteMany(),
        db.about.deleteMany(),
        db.techStackItem.deleteMany(),
        db.project.deleteMany(),
        db.experience.deleteMany(),
        db.education.deleteMany(),
        db.certification.deleteMany(),
        db.blog.deleteMany(),
        db.usesPage.deleteMany(),
        db.homeMap.deleteMany(),
        db.message.deleteMany(),
      ]);

      res.json({
        success: true,
        message: "Portfolio data deleted completely.",
      });
    } catch (error) {
      sendServerError(res, error, "Delete portfolio error");
    }
  },

  /** PUT /api/portfolio/uses — replaces the whole /uses page. */
  updateUses: async (req: Request, res: Response) => {
    try {
      const uses = await saveUsesPage(req.body);
      res.json({ success: true, message: "Uses page updated", data: uses });
    } catch (error) {
      sendServerError(res, error, "Update uses page error");
    }
  },

  /** PUT /api/portfolio/home-map — replaces the home page's project map. */
  updateHomeMap: async (req: Request, res: Response) => {
    try {
      const homeMap = await saveHomeMap(req.body);
      res.json({
        success: true,
        message: "Home page map updated",
        data: homeMap,
      });
    } catch (error) {
      sendServerError(res, error, "Update home page map error");
    }
  },

  updatePatch: async (req: Request, res: Response) => {
    try {
      const { hero, about, techStack, ...profileData } = req.body;

      // The contact email can be changed, but only to a valid address.
      if (profileData.email !== undefined) {
        const parsed = emailSchema.safeParse(profileData.email);
        if (!parsed.success) {
          return res
            .status(400)
            .json({ success: false, message: "Invalid email address" });
        }
        profileData.email = parsed.data;
      }

      // Check if profile exists
      const existingProfile = await db.profile.findFirst();

      let result;

      if (!existingProfile) {
        // Create completely new profile if missing
        result = await db.profile.create({
          data: {
            ...profileData,
            email: profileData.email || "placeholder@example.com", // Ensure required fields
            hero: hero ? { create: hero } : undefined,
            about: about ? { create: about } : undefined,
          },
        });
      } else {
        // Handle TechStack separately to avoid transactions
        if (techStack && Array.isArray(techStack)) {
          // Delete existing techStack items for this profile
          await db.techStackItem.deleteMany({
            where: { profileId: existingProfile.id },
          });

          // Create new techStack items
          if (techStack.length > 0) {
            await db.techStackItem.createMany({
              data: techStack.map(
                (
                  item: { category: string; items: string[]; order?: number },
                  index: number,
                ) => ({
                  profileId: existingProfile.id,
                  category: item.category,
                  items: item.items,
                  order: item.order !== undefined ? item.order : index,
                }),
              ),
            });
          }
        }

        // Prepare update data WITHOUT nested upserts to avoid transactions
        const {
          id: _id1,
          _id: _id2,
          createdAt: _createdAt,
          updatedAt: _updatedAt,
          ...scalarProfileData
        } = profileData;

        // Handle Hero separately
        // Sync Avatar from Profile if available
        let heroUpdateData: Record<string, unknown> = {};
        if (hero) {
          const {
            id: _hid,
            profileId: _hpid,
            createdAt: _hca,
            updatedAt: _hua,
            ...heroData
          } = hero;
          heroUpdateData = { ...heroData };
        }

        // If profile avatar is being updated, sync it to hero
        if (scalarProfileData.avatar) {
          heroUpdateData.avatar = scalarProfileData.avatar;
        }

        // Only update Hero if we have data (either explicit hero update or avatar sync)
        if (Object.keys(heroUpdateData).length > 0 || hero) {
          const existingHero = await db.hero.findFirst({
            where: { profileId: existingProfile.id },
          });

          if (existingHero) {
            await db.hero.update({
              where: { id: existingHero.id },
              data: heroUpdateData,
            });
          } else {
            // If creating new hero, we need profileId
            await db.hero.create({
              data: { ...heroUpdateData, profileId: existingProfile.id },
            });
          }
        }

        // Handle About separately
        if (about) {
          const existingAbout = await db.about.findFirst({
            where: { profileId: existingProfile.id },
          });

          const {
            id: _aid,
            profileId: _apid,
            createdAt: _aca,
            updatedAt: _aua,
            ...aboutData
          } = about;

          if (existingAbout) {
            await db.about.update({
              where: { id: existingAbout.id },
              data: aboutData,
            });
          } else {
            await db.about.create({
              data: { ...aboutData, profileId: existingProfile.id },
            });
          }
        }

        // Update profile with only scalar fields (only if there are fields to update)
        if (Object.keys(scalarProfileData).length > 0) {
          await db.profile.update({
            where: { id: existingProfile.id },
            data: scalarProfileData,
          });
        }

        // Fetch the complete updated profile with all relations
        result = await db.profile.findFirst({
          where: { id: existingProfile.id },
          include: {
            hero: true,
            about: true,
            techStack: {
              orderBy: { order: "asc" },
            },
          },
        });
      }

      res.json({ success: true, message: "Profile updated", data: result });
    } catch (error) {
      sendServerError(res, error, "Update profile error");
    }
  },
  /**
   * POST /api/portfolio/restore — replace all content with a backup.
   *
   * Only fields the database knows are kept, so extra keys in a backup file
   * (such as the admin's own `meta`) can't make the restore fail halfway. The
   * delete and re-create run in one transaction: if anything fails, nothing
   * changes. Messages, SEO settings, the /uses page and the home page map are
   * only replaced when the backup contains them.
   */
  restorePortfolio: async (req: Request, res: Response) => {
    try {
      const data = req.body;
      const email = emailSchema.safeParse(data?.email);
      if (!data || typeof data !== "object" || !email.success) {
        return res.status(400).json({
          success: false,
          message: "Invalid backup data: a valid email is required.",
        });
      }

      const list = (value: unknown, model: string) =>
        Array.isArray(value)
          ? value.map((item) => pickWritable(model, item))
          : [];

      const profile = { ...pickWritable("Profile", data), email: email.data };
      const hero = data.hero ? pickWritable("Hero", data.hero) : null;
      const about = data.about ? pickWritable("About", data.about) : null;
      const techStack = list(data.techStack, "TechStackItem");
      const collections = {
        projects: list(data.projects, "Project"),
        experience: list(data.experience, "Experience"),
        education: list(data.education, "Education"),
        certifications: list(data.certifications, "Certification"),
        blogs: list(data.blogs, "Blog"),
      };
      const messages = Array.isArray(data.messages)
        ? list(data.messages, "Message")
        : null;
      const seoSettings =
        data.seoSettings && typeof data.seoSettings === "object"
          ? pickWritable("SeoSettings", data.seoSettings)
          : null;
      let uses: UsesPageContent | null = null;
      if (data.uses) {
        const parsed = usesPageContent.safeParse(data.uses);
        if (!parsed.success) {
          return res.status(400).json({
            success: false,
            message: `Invalid backup data: uses page: ${parsed.error.issues[0].message}`,
          });
        }
        uses = parsed.data;
      }
      let homeMap: HomeMapContent | null = null;
      if (data.homeMap) {
        const parsed = homeMapContent.safeParse(data.homeMap);
        if (!parsed.success) {
          return res.status(400).json({
            success: false,
            message: `Invalid backup data: home page map: ${parsed.error.issues[0].message}`,
          });
        }
        homeMap = parsed.data;
      }

      await db.$transaction(
        async (tx) => {
          await tx.techStackItem.deleteMany();
          await tx.hero.deleteMany();
          await tx.about.deleteMany();
          await tx.profile.deleteMany();
          await tx.project.deleteMany();
          await tx.experience.deleteMany();
          await tx.education.deleteMany();
          await tx.certification.deleteMany();
          await tx.blog.deleteMany();

          await tx.profile.create({
            data: {
              ...(profile as Prisma.ProfileCreateInput),
              hero: hero
                ? { create: hero as Prisma.HeroCreateWithoutProfileInput }
                : undefined,
              about: about
                ? { create: about as Prisma.AboutCreateWithoutProfileInput }
                : undefined,
              techStack: techStack.length
                ? {
                    create:
                      techStack as Prisma.TechStackItemCreateWithoutProfileInput[],
                  }
                : undefined,
            },
          });

          const { projects, experience, education, certifications, blogs } =
            collections;
          if (projects.length)
            await tx.project.createMany({
              data: projects as Prisma.ProjectCreateManyInput[],
            });
          if (experience.length)
            await tx.experience.createMany({
              data: experience as Prisma.ExperienceCreateManyInput[],
            });
          if (education.length)
            await tx.education.createMany({
              data: education as Prisma.EducationCreateManyInput[],
            });
          if (certifications.length)
            await tx.certification.createMany({
              data: certifications as Prisma.CertificationCreateManyInput[],
            });
          if (blogs.length)
            await tx.blog.createMany({
              data: blogs as Prisma.BlogCreateManyInput[],
            });

          if (messages) {
            await tx.message.deleteMany();
            if (messages.length)
              await tx.message.createMany({
                data: messages as Prisma.MessageCreateManyInput[],
              });
          }

          if (seoSettings) {
            await tx.seoSettings.deleteMany();
            await tx.seoSettings.create({
              data: seoSettings as Prisma.SeoSettingsCreateInput,
            });
          }

          if (uses) {
            await tx.usesPage.deleteMany();
            await tx.usesPage.create({ data: { id: USES_PAGE_ID, ...uses } });
          }

          if (homeMap) {
            await tx.homeMap.deleteMany();
            await tx.homeMap.create({ data: { id: HOME_MAP_ID, ...homeMap } });
          }
        },
        { maxWait: 10_000, timeout: 60_000 },
      );

      res.json({ success: true, message: "Restoration complete." });
    } catch (error) {
      sendServerError(res, error, "Restore error", "Restore failed");
    }
  },
};

export default PortfolioController;
