import { jest } from "@jest/globals";
import request from "supertest";
import jwt from "jsonwebtoken";
import { createServer } from "./src/app";
import { db } from "./src/lib/db";
import { disconnectRedis } from "./src/lib/redis";
import {
  FIRST_HOME_MAP,
  HOME_MAP_ID,
  importFirstHomeMap,
} from "./src/lib/homeMap";
import { contactSchema, homeMapContent } from "./src/utils/schemas";

afterEach(() => jest.restoreAllMocks());

describe("PUT /api/portfolio/home-map", () => {
  const app = createServer();
  afterAll(async () => {
    await disconnectRedis();
  });

  const put = (body: object) => {
    // The token is checked against the admin record; stand it in.
    jest
      .spyOn(db.admin, "findUnique")
      .mockImplementation((() =>
        Promise.resolve({ passwordChangedAt: null })) as never);
    process.env.JWT_SECRET ??= "test-secret";
    const token = jwt.sign({ id: "admin" }, process.env.JWT_SECRET);
    return request(app)
      .put("/api/portfolio/home-map")
      .set("Authorization", `Bearer ${token}`)
      .send(body);
  };

  const mockUpsert = () =>
    jest
      .spyOn(db.homeMap, "upsert")
      .mockImplementation(((args: { update: object }) =>
        Promise.resolve(args.update)) as never);

  it("requires auth", async () => {
    const upsert = mockUpsert();
    const res = await request(app).put("/api/portfolio/home-map").send({});
    expect(res.status).toBe(401);
    expect(upsert).not.toHaveBeenCalled();
  });

  it("saves trimmed content and drops unknown keys", async () => {
    mockUpsert();
    const res = await put({
      project: " Loop ",
      link: "/projects/loop",
      apps: [{ name: " Web app ", tech: "", extra: 1 }],
      core: "Next.js",
      other: true,
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      project: "Loop",
      link: "/projects/loop",
      about: null,
      apps: [{ name: "Web app", tech: null }],
      core: "Next.js",
      coreDetail: null,
      services: [],
    });
  });

  it.each([
    [{ apps: Array(5).fill({ name: "App" }) }, "Use at most 4 boxes"],
    [{ services: [{ name: " " }] }, "A service's name is required"],
    [{ link: "javascript:alert(1)" }, "The link must start with"],
    [{ link: "//elsewhere.example" }, "The link must start with"],
  ])("rejects %j", async (body, message) => {
    const upsert = mockUpsert();
    const res = await put(body);
    expect(res.status).toBe(400);
    expect(res.body.message).toContain(message);
    expect(upsert).not.toHaveBeenCalled();
  });
});

describe("saving the first home page map", () => {
  const setUp = (map: object | null, project: object | null) => {
    jest
      .spyOn(db.homeMap, "findUnique")
      .mockImplementation((() => Promise.resolve(map)) as never);
    jest
      .spyOn(db.project, "findUnique")
      .mockImplementation((() => Promise.resolve(project)) as never);
    return jest
      .spyOn(db.homeMap, "create")
      .mockImplementation((() => Promise.resolve({})) as never);
  };

  it("runs when no map was ever saved", async () => {
    const create = setUp(null, { id: "p" });
    await importFirstHomeMap();
    expect(create).toHaveBeenCalledWith({
      data: { id: HOME_MAP_ID, ...FIRST_HOME_MAP },
    });
  });

  it("leaves a saved map alone, even an empty one", async () => {
    const create = setUp({ apps: [], services: [] }, { id: "p" });
    await importFirstHomeMap();
    expect(create).not.toHaveBeenCalled();
  });

  it("does nothing without the project", async () => {
    const create = setUp(null, null);
    await importFirstHomeMap();
    expect(create).not.toHaveBeenCalled();
  });

  it("is content the admin can save back unchanged", () => {
    expect(homeMapContent.parse(FIRST_HOME_MAP)).toEqual(FIRST_HOME_MAP);
  });
});

describe("the contact form's subject", () => {
  const form = {
    name: "A",
    email: "a@example.com",
    message: "Hi",
    "cf-turnstile-response": "t",
  };

  it("is optional and trimmed", () => {
    expect(contactSchema.parse(form).subject).toBeUndefined();
    expect(contactSchema.parse({ ...form, subject: " Job " }).subject).toBe(
      "Job",
    );
  });

  it("must be a single line, since it goes into an email header", () => {
    expect(
      contactSchema.safeParse({ ...form, subject: "Hi\r\nBcc: x" }).success,
    ).toBe(false);
  });
});
