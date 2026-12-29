import { jest } from "@jest/globals";
import request from "supertest";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { createServer } from "./src/app";
import { db } from "./src/lib/db";
import { disconnectRedis } from "./src/lib/redis";
import {
  base32Decode,
  base32Encode,
  currentStep,
  decryptSecret,
  encryptSecret,
  hashRecoveryCode,
  matchTotpStep,
  totpCode,
} from "./src/utils/totp";

process.env.JWT_SECRET ??= "test-secret";

const PASSWORD = "correct-password";
const RECOVERY = "ABCD-EFGH-JKLM-NPQR";
// The key from RFC 6238's test vectors.
const SECRET = base32Encode(Buffer.from("12345678901234567890"));

type AdminRecord = {
  id: string;
  email: string;
  name: string;
  password: string;
  passwordChangedAt: Date | null;
  twoFactorEnabledAt: Date | null;
  twoFactorSecret: string | null;
  twoFactorPendingSecret: string | null;
  twoFactorLastStep: number | null;
  twoFactorRecoveryCodes: string[];
};

type RawUpdate = {
  updates: {
    q: { twoFactorRecoveryCodes?: string };
    u: {
      $pull?: { twoFactorRecoveryCodes: string };
      $set?: { twoFactorLastStep: number };
    };
  }[];
};

describe("Two-step sign-in", () => {
  const app = createServer();
  let admin: AdminRecord;
  let tests = 0;
  let ip = "";

  afterAll(async () => {
    await disconnectRedis();
  });

  beforeEach(() => {
    tests += 1;
    // A new admin id and client IP each time, so limits don't carry over.
    ip = `198.51.100.${tests}`;
    admin = {
      id: `65f0000000000000000001${String(tests).padStart(2, "0")}`,
      email: "a@test.co",
      name: "Admin",
      password: bcrypt.hashSync(PASSWORD, 4),
      passwordChangedAt: null,
      twoFactorEnabledAt: null,
      twoFactorSecret: null,
      twoFactorPendingSecret: null,
      twoFactorLastStep: null,
      twoFactorRecoveryCodes: [],
    };
    // An in-memory record stands in for the database.
    jest
      .spyOn(db.admin, "findUnique")
      .mockImplementation((async () => ({ ...admin })) as never);
    jest
      .spyOn(db.admin, "update")
      .mockImplementation((async ({ data }: { data: Partial<AdminRecord> }) =>
        Object.assign(admin, data)) as never);
    jest.spyOn(db, "$runCommandRaw").mockImplementation((async (
      command: RawUpdate,
    ) => {
      const { q, u } = command.updates[0];
      if (u.$pull) {
        const hash = q.twoFactorRecoveryCodes!;
        if (!admin.twoFactorRecoveryCodes.includes(hash)) return { n: 0 };
        admin.twoFactorRecoveryCodes = admin.twoFactorRecoveryCodes.filter(
          (h) => h !== hash,
        );
        return { n: 1 };
      }
      const step = u.$set!.twoFactorLastStep;
      if (admin.twoFactorLastStep !== null && admin.twoFactorLastStep >= step)
        return { n: 0 };
      admin.twoFactorLastStep = step;
      return { n: 1 };
    }) as never);
  });

  afterEach(() => jest.restoreAllMocks());

  const turnOn = () => {
    admin.twoFactorEnabledAt = new Date(Date.now() - 60_000);
    admin.twoFactorSecret = encryptSecret(SECRET);
    admin.twoFactorRecoveryCodes = [hashRecoveryCode(RECOVERY)];
  };
  const login = (code?: string, password = PASSWORD, from = ip) =>
    request(app)
      .post("/api/auth/login")
      .set("X-Forwarded-For", from)
      .send({ email: admin.email, password, code });
  const post = (path: string, body: object) =>
    request(app)
      .post(`/api/auth/2fa${path}`)
      .set("X-Forwarded-For", ip)
      .set(
        "Authorization",
        `Bearer ${jwt.sign({ id: admin.id }, process.env.JWT_SECRET!)}`,
      )
      .send(body);
  const wrongCode = () => {
    const near = [-2, -1, 0, 1, 2].map((d) =>
      totpCode(SECRET, currentStep() + d),
    );
    return ["000000", "111111", "222222", "333333", "444444", "555555"].find(
      (c) => !near.includes(c),
    )!;
  };

  describe("codes", () => {
    it("match RFC 6238's test vectors", () => {
      const vectors: [number, string][] = [
        [59, "287082"],
        [1111111109, "081804"],
        [1111111111, "050471"],
        [1234567890, "005924"],
        [2000000000, "279037"],
        [20000000000, "353130"],
      ];
      for (const [seconds, code] of vectors)
        expect(totpCode(SECRET, currentStep(seconds * 1000))).toBe(code);
    });

    it("are accepted one step either side of now, and no further", () => {
      const now = 1_800_000_000_000;
      const step = currentStep(now);
      for (const d of [-1, 0, 1])
        expect(matchTotpStep(SECRET, totpCode(SECRET, step + d), now)).toBe(
          step + d,
        );
      for (const d of [-2, 2])
        expect(
          matchTotpStep(SECRET, totpCode(SECRET, step + d), now),
        ).toBeNull();
    });

    it("base32 round-trips", () => {
      expect(base32Encode(Buffer.from("foobar"))).toBe("MZXW6YTBOI");
      expect(base32Decode("MZXW6YTBOI").toString()).toBe("foobar");
    });

    it("keeps the stored key encrypted and tied to JWT_SECRET", () => {
      const stored = encryptSecret(SECRET);
      expect(stored).not.toContain(SECRET);
      expect(decryptSecret(stored)).toBe(SECRET);
      const saved = process.env.JWT_SECRET;
      process.env.JWT_SECRET = "another-secret";
      try {
        expect(decryptSecret(stored)).toBeNull();
      } finally {
        process.env.JWT_SECRET = saved;
      }
    });
  });

  describe("sign-in", () => {
    it("is unchanged while two-step sign-in is off", async () => {
      const res = await login();
      expect(res.status).toBe(200);
      expect(res.body.admin.email).toBe(admin.email);
      expect(String(res.headers["set-cookie"])).toMatch(/token=/);
    });

    it("asks for a code without signing in", async () => {
      turnOn();
      const res = await login();
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ twoFactorRequired: true });
      expect(res.headers["set-cookie"]).toBeUndefined();
    });

    it("doesn't ask for a code when the password is wrong", async () => {
      turnOn();
      const res = await login(undefined, "wrong-password");
      expect(res.status).toBe(401);
      expect(res.body.twoFactorRequired).toBeUndefined();
    });

    it("rejects a wrong code, and a right code with a wrong password", async () => {
      turnOn();
      const wrong = await login(wrongCode());
      expect(wrong.status).toBe(401);
      expect(wrong.headers["set-cookie"]).toBeUndefined();
      expect((await login(totpCode(SECRET), "wrong-password")).status).toBe(
        401,
      );
    });

    it("accepts a code once", async () => {
      turnOn();
      const code = totpCode(SECRET);
      const res = await login(`${code.slice(0, 3)} ${code.slice(3)}`);
      expect(res.status).toBe(200);
      expect(String(res.headers["set-cookie"])).toMatch(/token=.*HttpOnly/);
      expect((await login(code)).status).toBe(401);
    });

    it("accepts a recovery code once, however it is typed", async () => {
      turnOn();
      expect((await login(RECOVERY.toLowerCase())).status).toBe(200);
      expect(admin.twoFactorRecoveryCodes).toHaveLength(0);
      expect((await login(RECOVERY)).status).toBe(401);
    });

    it("limits wrong codes across IPs, but still takes recovery codes", async () => {
      turnOn();
      for (let i = 0; i < 10; i++)
        expect(
          (await login(wrongCode(), PASSWORD, `192.0.2.${i + 1}`)).status,
        ).toBe(401);
      expect((await login(totpCode(SECRET))).status).toBe(429);
      expect((await login(RECOVERY)).status).toBe(200);
    });

    it("still takes recovery codes after JWT_SECRET is replaced", async () => {
      turnOn();
      const saved = process.env.JWT_SECRET;
      process.env.JWT_SECRET = "replaced-secret";
      try {
        expect((await login(totpCode(SECRET))).status).toBe(401);
        expect((await login(RECOVERY)).status).toBe(200);
      } finally {
        process.env.JWT_SECRET = saved;
      }
    });
  });

  describe("settings", () => {
    it("require auth", async () => {
      expect((await request(app).get("/api/auth/2fa")).status).toBe(401);
      for (const path of ["setup", "enable", "disable", "recovery-codes"]) {
        const res = await request(app)
          .post(`/api/auth/2fa/${path}`)
          .set("X-Forwarded-For", ip)
          .send({ password: PASSWORD, code: "123456" });
        expect(res.status).toBe(401);
      }
    });

    it("need the password to start", async () => {
      const res = await post("/setup", { password: "wrong-password" });
      expect(res.status).toBe(400);
      expect(admin.twoFactorPendingSecret).toBeNull();
    });

    it("turn it on only after a code from the app", async () => {
      const setup = await post("/setup", { password: PASSWORD });
      expect(setup.status).toBe(200);
      expect(setup.headers["cache-control"]).toBe("no-store");
      const { secret, otpauthUrl } = setup.body;
      expect(otpauthUrl).toBe(
        `otpauth://totp/Portfolio%20Admin:a%40test.co?secret=${secret}&issuer=Portfolio%20Admin`,
      );
      // Not on yet: sign-in needs no code.
      expect((await login()).body.admin).toBeDefined();

      expect((await post("/enable", { code: "12345" })).status).toBe(400);
      expect(admin.twoFactorEnabledAt).toBeNull();

      const code = totpCode(secret);
      const enable = await post("/enable", { code });
      expect(enable.status).toBe(200);
      expect(String(enable.headers["set-cookie"])).toMatch(/token=/);
      expect(enable.body.recoveryCodes).toHaveLength(10);
      expect(new Set(enable.body.recoveryCodes).size).toBe(10);
      expect(admin.twoFactorRecoveryCodes).not.toContain(
        enable.body.recoveryCodes[0],
      );

      expect((await login()).body).toEqual({ twoFactorRequired: true });
      // The code that turned it on is used up.
      expect((await login(code)).status).toBe(401);
      expect((await login(enable.body.recoveryCodes[0])).status).toBe(200);
      expect((await post("/setup", { password: PASSWORD })).status).toBe(409);
    });

    it("sign out sessions from before it was turned on", async () => {
      turnOn();
      const old = jwt.sign(
        { id: admin.id, iat: Math.floor(Date.now() / 1000) - 120 },
        process.env.JWT_SECRET!,
      );
      const res = await request(app)
        .get("/api/auth/me")
        .set("Authorization", `Bearer ${old}`);
      expect(res.status).toBe(401);
    });

    it("never return the secrets with the account", async () => {
      turnOn();
      const res = await request(app)
        .get("/api/auth/me")
        .set(
          "Authorization",
          `Bearer ${jwt.sign({ id: admin.id }, process.env.JWT_SECRET!)}`,
        );
      expect(res.status).toBe(200);
      expect(Object.keys(res.body).sort()).toEqual(["email", "id", "name"]);
    });

    it("need both the password and a code to turn it off", async () => {
      turnOn();
      const code = totpCode(SECRET);
      for (const body of [
        { password: PASSWORD },
        { password: "wrong-password", code },
        { password: PASSWORD, code: wrongCode() },
      ]) {
        expect((await post("/disable", body)).status).toBe(400);
        expect(admin.twoFactorEnabledAt).not.toBeNull();
      }
      const res = await post("/disable", { password: PASSWORD, code });
      expect(res.status).toBe(200);
      expect(admin.twoFactorSecret).toBeNull();
      expect((await login()).body.admin).toBeDefined();
    });

    it("replace the recovery codes", async () => {
      turnOn();
      const res = await post("/recovery-codes", {
        password: PASSWORD,
        code: totpCode(SECRET),
      });
      expect(res.body.recoveryCodes).toHaveLength(10);
      expect((await login(RECOVERY)).status).toBe(401);
      expect((await login(res.body.recoveryCodes[9])).status).toBe(200);
    });
  });

  it("keeps passwords and codes out of the logs", async () => {
    const lines: string[] = [];
    for (const method of ["log", "warn", "error", "info", "debug"] as const)
      jest.spyOn(console, method).mockImplementation((...args) => {
        lines.push(args.map(String).join(" "));
      });
    turnOn();
    await login("LOGGED-CODE", "logged-password");
    await request(app)
      .patch("/api/auth/password")
      .set("X-Forwarded-For", ip)
      .send({ currentPassword: "logged-current", newPassword: "logged-new" });
    const output = lines.join("\n");
    expect(output).toContain("/api/auth/login");
    expect(output).toContain("REDACTED");
    expect(output).not.toMatch(/LOGGED-CODE|logged-/);
  });
});
