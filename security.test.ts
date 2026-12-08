import request from "supertest";
import { createServer } from "./src/app";
import { disconnectRedis } from "./src/lib/redis";
import { escapeHtml } from "./src/utils/escapeHtml";
import jwt from "jsonwebtoken";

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

  it("rejects an invalid contact email on profile update", async () => {
    process.env.JWT_SECRET ??= "test-secret";
    const token = jwt.sign({ id: "admin" }, process.env.JWT_SECRET);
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
