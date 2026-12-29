import { jest } from "@jest/globals";
import request from "supertest";
import jwt from "jsonwebtoken";
import { createServer } from "./src/app";
import { db } from "./src/lib/db";
import { disconnectRedis } from "./src/lib/redis";
import {
  ORIGINAL_USES_PAGE,
  USES_PAGE_ID,
  importOriginalUsesPage,
} from "./src/lib/usesPage";
import { usesPageContent } from "./src/utils/schemas";

afterEach(() => jest.restoreAllMocks());

describe("PUT /api/portfolio/uses", () => {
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
      .put("/api/portfolio/uses")
      .set("Authorization", `Bearer ${token}`)
      .send(body);
  };

  const mockUpsert = () =>
    jest
      .spyOn(db.usesPage, "upsert")
      .mockImplementation(((args: { update: object }) =>
        Promise.resolve(args.update)) as never);

  it("requires auth", async () => {
    const upsert = mockUpsert();
    const res = await request(app).put("/api/portfolio/uses").send({});
    expect(res.status).toBe(401);
    expect(upsert).not.toHaveBeenCalled();
  });

  it("saves trimmed content and drops unknown keys", async () => {
    mockUpsert();
    const res = await put({
      id: "someone-elses",
      intro: "  Tools  ",
      specs: [{ label: "OS", value: " Ubuntu ", extra: 1 }],
      groups: [{ title: "Hardware", path: "", items: [{ name: "Laptop" }] }],
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      intro: "Tools",
      specs: [{ label: "OS", value: "Ubuntu" }],
      groups: [
        {
          title: "Hardware",
          path: null,
          items: [{ name: "Laptop", description: null }],
        },
      ],
    });
  });

  it("says what is wrong, and saves nothing", async () => {
    const upsert = mockUpsert();
    const res = await put({ groups: [{ title: " ", items: [] }] });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe("A group's title is required");
    expect(upsert).not.toHaveBeenCalled();
  });
});

describe("importing the original /uses page", () => {
  const setUp = (page: object | null, profile: object | null) => {
    jest
      .spyOn(db.usesPage, "findUnique")
      .mockImplementation((() => Promise.resolve(page)) as never);
    jest
      .spyOn(db.profile, "findFirst")
      .mockImplementation((() => Promise.resolve(profile)) as never);
    return jest
      .spyOn(db.usesPage, "create")
      .mockImplementation((() => Promise.resolve({})) as never);
  };

  it("runs when the page has never been saved", async () => {
    const create = setUp(null, { id: "p" });
    await importOriginalUsesPage();
    expect(create).toHaveBeenCalledWith({
      data: { id: USES_PAGE_ID, ...ORIGINAL_USES_PAGE },
    });
  });

  it("leaves a saved page alone, even an empty one", async () => {
    const create = setUp({ specs: [], groups: [] }, { id: "p" });
    await importOriginalUsesPage();
    expect(create).not.toHaveBeenCalled();
  });

  it("does nothing on a database without a profile", async () => {
    const create = setUp(null, null);
    await importOriginalUsesPage();
    expect(create).not.toHaveBeenCalled();
  });

  it("imports content the admin can save back unchanged", () => {
    expect(usesPageContent.parse(ORIGINAL_USES_PAGE)).toEqual(
      ORIGINAL_USES_PAGE,
    );
  });
});
