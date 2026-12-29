import request from "supertest";
import { createServer } from "./src/app";
import { disconnectRedis } from "./src/lib/redis";
import { readFileSync } from "fs";

const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
  version: string;
};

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
    expect(res.body).toHaveProperty("version", pkg.version);
  });

  it("has a changelog entry for the current version", () => {
    const changelog = readFileSync("CHANGELOG.md", "utf8");
    const newest = /^## (\d+\.\d+\.\d+) /m.exec(changelog)?.[1];
    expect(newest).toBe(pkg.version);
  });

  it("should register the item update route (requires auth, not 404)", async () => {
    const res = await request(app)
      .put("/api/portfolio/item/projects/123")
      .send({ title: "x" });
    expect(res.status).toBe(401);
  });
});
