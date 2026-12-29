import { jest } from "@jest/globals";
import request from "supertest";
import { createServer } from "./src/app";
import { disconnectRedis } from "./src/lib/redis";
import { escapeHtml } from "./src/utils/escapeHtml";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { db } from "./src/lib/db";

describe("Security hardening", () => {
  const app = createServer();

  afterAll(async () => {
    await disconnectRedis();
  });

  it("escapeHtml escapes HTML-significant characters", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;",
    );
    expect(escapeHtml(undefined)).toBe("");
  });

  it("requires auth to list uploaded files", async () => {
    const res = await request(app).get("/api/upload");
    expect(res.status).toBe(401);
  });

  // Tokens are checked against the admin record; stand it in for the database.
  const ADMIN_ID = "65f000000000000000000001";
  let adminRecord: {
    id: string;
    email: string;
    name: string;
    password: string;
    passwordChangedAt: Date | null;
  } | null;

  beforeEach(() => {
    adminRecord = {
      id: ADMIN_ID,
      email: "a@test.co",
      name: "Admin",
      password: bcrypt.hashSync("old-password-1", 4),
      passwordChangedAt: null,
    };
    jest
      .spyOn(db.admin, "findUnique")
      .mockImplementation((() => Promise.resolve(adminRecord)) as never);
  });

  afterEach(() => jest.restoreAllMocks());

  const tokenFor = (iat?: number) => {
    process.env.JWT_SECRET ??= "test-secret";
    return jwt.sign(
      { id: ADMIN_ID, ...(iat ? { iat } : {}) },
      process.env.JWT_SECRET,
    );
  };

  describe("password change", () => {
    it("requires auth", async () => {
      const res = await request(app)
        .patch("/api/auth/password")
        .send({ currentPassword: "x", newPassword: "new-password-1" });
      expect(res.status).toBe(401);
    });

    it("rejects a short new password", async () => {
      const res = await request(app)
        .patch("/api/auth/password")
        .set("Authorization", `Bearer ${tokenFor()}`)
        .send({ currentPassword: "old-password-1", newPassword: "short" });
      expect(res.status).toBe(400);
    });

    it("rejects a wrong current password without saving", async () => {
      const update = jest.spyOn(db.admin, "update");
      const res = await request(app)
        .patch("/api/auth/password")
        .set("Authorization", `Bearer ${tokenFor()}`)
        .send({ currentPassword: "wrong-pass", newPassword: "new-password-1" });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/current password/i);
      expect(update).not.toHaveBeenCalled();
    });

    it("saves a hash of the new password and issues a fresh cookie", async () => {
      const update = jest
        .spyOn(db.admin, "update")
        .mockImplementation((() => Promise.resolve({})) as never);
      const res = await request(app)
        .patch("/api/auth/password")
        .set("Authorization", `Bearer ${tokenFor()}`)
        .send({
          currentPassword: "old-password-1",
          newPassword: "new-password-1",
        });
      expect(res.status).toBe(200);
      const data = (
        update.mock.calls[0][0] as unknown as {
          data: { password: string; passwordChangedAt: Date };
        }
      ).data;
      expect(await bcrypt.compare("new-password-1", data.password)).toBe(true);
      expect(data.passwordChangedAt).toBeInstanceOf(Date);
      expect(String(res.headers["set-cookie"])).toMatch(/token=.*HttpOnly/);
    });

    it("rejects tokens issued before the password changed", async () => {
      const now = Math.floor(Date.now() / 1000);
      adminRecord!.passwordChangedAt = new Date(now * 1000);
      const old = await request(app)
        .get("/api/auth/me")
        .set("Authorization", `Bearer ${tokenFor(now - 60)}`);
      expect(old.status).toBe(401);
      const fresh = await request(app)
        .get("/api/auth/me")
        .set("Authorization", `Bearer ${tokenFor(now)}`);
      expect(fresh.status).toBe(200);
      expect(fresh.body.password).toBeUndefined();
    });

    it("rejects tokens for a deleted admin", async () => {
      adminRecord = null;
      const res = await request(app)
        .get("/api/upload")
        .set("Authorization", `Bearer ${tokenFor()}`);
      expect(res.status).toBe(401);
    });
  });

  describe("rate limits", () => {
    // Its own client IP (the app trusts one proxy hop), so these requests
    // don't use up the budget of the other tests.
    const IP = "203.0.113.7";
    const login = (password: string) =>
      request(app)
        .post("/api/auth/login")
        .set("X-Forwarded-For", IP)
        .send({ email: "a@test.co", password });

    it("doesn't count successful sign-ins", async () => {
      for (let i = 0; i < 12; i++) {
        const res = await login("old-password-1");
        expect(res.status).toBe(200);
      }
    });

    it("keeps contact messages from using up sign-in attempts", async () => {
      for (let i = 0; i < 6; i++) {
        await request(app)
          .post("/api/contact")
          .set("X-Forwarded-For", IP)
          .send({ name: "x" });
      }
      const blocked = await request(app)
        .post("/api/contact")
        .set("X-Forwarded-For", IP)
        .send({});
      expect(blocked.status).toBe(429);
      const res = await login("wrong-password");
      expect(res.status).toBe(401);
    });
  });

  it("rejects an invalid contact email on profile update", async () => {
    process.env.JWT_SECRET ??= "test-secret";
    const token = tokenFor();
    const res = await request(app)
      .patch("/api/portfolio")
      .set("Authorization", `Bearer ${token}`)
      .send({ email: "not-an-email" });
    expect(res.status).toBe(400);
  });

  it("returns 401 (not 400) for an invalid token", async () => {
    const res = await request(app)
      .get("/api/auth/me")
      .set("Authorization", "Bearer not-a-real-token");
    expect(res.status).toBe(401);
  });

  it("rejects contact submissions that fail validation", async () => {
    const res = await request(app).post("/api/contact").send({
      name: "Test",
      email: "not-an-email",
      message: "hi",
      "cf-turnstile-response": "token",
    });
    expect(res.status).toBe(400);
  });

  it("disables the contact form in production when the captcha secret is missing", async () => {
    const saved = {
      env: process.env.NODE_ENV,
      key: process.env.TURNSTILE_SECRET_KEY,
    };
    process.env.NODE_ENV = "production";
    delete process.env.TURNSTILE_SECRET_KEY;
    try {
      const res = await request(app).post("/api/contact").send({
        name: "Test",
        email: "test@example.com",
        message: "hello",
        "cf-turnstile-response": "token",
      });
      expect(res.status).toBe(503);
    } finally {
      process.env.NODE_ENV = saved.env;
      if (saved.key !== undefined) process.env.TURNSTILE_SECRET_KEY = saved.key;
    }
  });

  it("escapes user input in generated OG images", async () => {
    const res = await request(app)
      .post("/api/og/generate")
      .send({ title: "<script>alert(1)</script>", siteName: '"><svg>' });
    expect(res.status).toBe(200);
    expect(res.body.svg).not.toContain("<script>");
    expect(res.body.svg).toContain("&lt;script&gt;");
    expect(res.body.svg).not.toContain('"><svg>');
  });
});
