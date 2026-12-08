import request from "supertest";
import { createServer } from "./src/app";
import { disconnectRedis } from "./src/lib/redis";

describe("Server Health Check", () => {
  const app = createServer();

  afterAll(async () => {
    await disconnectRedis();
  });

  it("should return 200 and OK status", async () => {
    const res = await request(app).get("/");
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("status", "ok");
  });

  it("serves a health check under /api", async () => {
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("status", "ok");
  });

  it("should register the item update route (requires auth, not 404)", async () => {
    const res = await request(app)
      .put("/api/portfolio/item/projects/123")
      .send({ title: "x" });
    expect(res.status).toBe(401);
  });
});
