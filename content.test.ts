import { jest } from "@jest/globals";
import { Prisma } from "@prisma/client";
import request from "supertest";
import jwt from "jsonwebtoken";
import { createServer } from "./src/app";
import { disconnectRedis } from "./src/lib/redis";
import { isPublicItem, publicItems } from "./src/utils/publicContent";
import { pickWritable, writableFields } from "./src/utils/modelFields";
import { sendServerError } from "./src/utils/serverError";
import { db } from "./src/lib/db";

describe("public content filter", () => {
  it("hides drafts, private items and future scheduled posts", () => {
    const now = new Date("2026-01-10T00:00:00Z");
    expect(
      isPublicItem({ status: "PUBLISHED", visibility: "PUBLIC" }, now),
    ).toBe(true);
    expect(isPublicItem({ status: "IN_PROGRESS" }, now)).toBe(true);
    expect(isPublicItem({ status: "ARCHIVED" }, now)).toBe(true);
    expect(isPublicItem({}, now)).toBe(true);
    expect(isPublicItem({ status: "DRAFT" }, now)).toBe(false);
    expect(
      isPublicItem({ status: "PUBLISHED", visibility: "PRIVATE" }, now),
    ).toBe(false);
    expect(
      isPublicItem(
        { status: "SCHEDULED", scheduledFor: "2026-02-01T00:00:00Z" },
        now,
      ),
    ).toBe(false);
    expect(
      isPublicItem(
        { status: "SCHEDULED", scheduledFor: "2026-01-01T00:00:00Z" },
        now,
      ),
    ).toBe(true);
    expect(isPublicItem({ status: "SCHEDULED" }, now)).toBe(false);
    expect(
      publicItems([{ status: "DRAFT" }, { status: "PUBLISHED" }]),
    ).toHaveLength(1);
  });
});

describe("writable model fields", () => {
  it("keeps schema fields and drops ids, timestamps, foreign keys and unknown keys", () => {
    const picked = pickWritable("Profile", {
      id: "x",
      name: "N",
      email: "a@b.co",
      socials: [{ platform: "GitHub", url: "https://github.com" }],
      meta: { title: "t" },
      seoSettings: {},
      createdAt: "2024-01-01",
    });
    expect(picked).toEqual({
      name: "N",
      email: "a@b.co",
      socials: [{ platform: "GitHub", url: "https://github.com" }],
    });
    expect(writableFields("TechStackItem").has("profileId")).toBe(false);
    expect(writableFields("Project").has("testimonial")).toBe(true);
    expect(pickWritable("Project", null)).toEqual({});
  });
});

describe("database error responses", () => {
  const fakeRes = () => {
    const res: {
      statusCode?: number;
      body?: unknown;
      status: (c: number) => typeof res;
      json: (b: unknown) => typeof res;
    } = {
      status(c) {
        res.statusCode = c;
        return res;
      },
      json(b) {
        res.body = b;
        return res;
      },
    };
    return res;
  };

  it("turns a duplicate key into a 409 naming the field", () => {
    const res = fakeRes();
    const err = new Prisma.PrismaClientKnownRequestError("dup", {
      code: "P2002",
      clientVersion: "5.22.0",
      meta: { target: "Project_slug_key" },
    });
    sendServerError(res as never, err, "test");
    expect(res.statusCode).toBe(409);
    expect((res.body as { message: string }).message).toMatch(/slug/);
  });

  it("turns a missing record into a 404", () => {
    const res = fakeRes();
    const err = new Prisma.PrismaClientKnownRequestError("missing", {
      code: "P2025",
      clientVersion: "5.22.0",
    });
    sendServerError(res as never, err, "test");
    expect(res.statusCode).toBe(404);
  });

  it("keeps other errors as a 500", () => {
    const res = fakeRes();
    sendServerError(res as never, new Error("boom"), "test");
    expect(res.statusCode).toBe(500);
  });
});

describe("restore validation", () => {
  const app = createServer();
  afterAll(async () => {
    await disconnectRedis();
  });

  afterEach(() => jest.restoreAllMocks());

  it("rejects a backup without a valid email before touching data", async () => {
    // The token is checked against the admin record; stand it in.
    jest
      .spyOn(db.admin, "findUnique")
      .mockImplementation((() =>
        Promise.resolve({ passwordChangedAt: null })) as never);
    process.env.JWT_SECRET ??= "test-secret";
    const token = jwt.sign({ id: "admin" }, process.env.JWT_SECRET);
    const res = await request(app)
      .post("/api/portfolio/restore")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "x" });
    expect(res.status).toBe(400);
  });

  it("requires auth to restore", async () => {
    const res = await request(app).post("/api/portfolio/restore").send({});
    expect(res.status).toBe(401);
  });
});
