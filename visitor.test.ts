import { jest } from "@jest/globals";
import request from "supertest";
import jwt from "jsonwebtoken";
import { createServer } from "./src/app";
import { countryCode } from "./src/controllers/visitor.ctrl";
import { db } from "./src/lib/db";
import { disconnectRedis } from "./src/lib/redis";

process.env.JWT_SECRET = "test-secret";
const app = createServer();

afterEach(() => jest.restoreAllMocks());
afterAll(() => disconnectRedis());

describe("visitor country", () => {
  it("accepts two-letter codes only", () => {
    expect(countryCode("IN")).toBe("IN");
    expect(countryCode(" us ")).toBe("US");
    for (const bad of ["XX", "T1", "India", "", null, 5, { a: 1 }])
      expect(countryCode(bad)).toBeNull();
  });

  it("stores the country, and still records a visit without one", async () => {
    const create = jest
      .spyOn(db.visitorLog, "create")
      .mockResolvedValue({} as never);
    const visit = (body: object) =>
      request(app).post("/api/visitors").send(body).expect(201);

    await visit({ page: "/blogs", country: "IN" });
    await visit({ page: "/" });

    const saved = create.mock.calls.map(([arg]) => arg.data);
    expect(saved[0]).toMatchObject({ page: "/blogs", country: "IN" });
    expect(saved[1]).toMatchObject({ page: "/", country: null });
  });

  it("counts visits by country, with older visits as unknown", async () => {
    jest
      .spyOn(db.admin, "findUnique")
      .mockResolvedValue({ id: "a", passwordChangedAt: null } as never);
    jest.spyOn(db.visitorLog, "count").mockResolvedValue(4 as never);
    jest.spyOn(db.visitorLog, "groupBy").mockResolvedValue([] as never);
    const createdAt = new Date();
    jest.spyOn(db.visitorLog, "findMany").mockResolvedValue([
      { createdAt, country: "US" },
      { createdAt, country: "IN" },
      { createdAt, country: "IN" },
      { createdAt, country: null },
    ] as never);

    const token = jwt.sign({ id: "a" }, "test-secret");
    const res = await request(app)
      .get("/api/visitors/stats")
      .set("Cookie", `token=${token}`)
      .expect(200);

    expect(res.body.data.countryBreakdown).toEqual([
      { country: "IN", count: 2 },
      { country: "US", count: 1 },
      { country: null, count: 1 },
    ]);
  });
});
