import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { getJwtSecret } from "@/utils/jwtSecret";

/**
 * Authenticator app codes (TOTP, RFC 6238) with the settings every app
 * supports: SHA-1, 6 digits, a new code every 30 seconds.
 */
const STEP_SECONDS = 30;
const DIGITS = 6;
const ISSUER = "Portfolio Admin";
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += BASE32[(value >>> bits) & 31];
    }
    value &= (1 << bits) - 1;
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Buffer {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of text) {
    const index = BASE32.indexOf(char);
    if (index < 0) throw new Error("Not a base32 string");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >>> bits) & 255);
    }
    value &= (1 << bits) - 1;
  }
  return Buffer.from(out);
}

export const generateTotpSecret = () => base32Encode(randomBytes(20));

export const currentStep = (now = Date.now()) =>
  Math.floor(now / 1000 / STEP_SECONDS);

/** The code an authenticator app shows for a secret during a 30-second step. */
export function totpCode(secret: string, step = currentStep()): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = createHmac("sha1", base32Decode(secret))
    .update(counter)
    .digest();
  const offset = hmac[hmac.length - 1] & 15;
  const number = (hmac.readUInt32BE(offset) & 0x7fffffff) % 10 ** DIGITS;
  return String(number).padStart(DIGITS, "0");
}

/**
 * The step a code belongs to, or null if it is wrong. Accepts the step before
 * and after the current one, for clocks that are slightly off.
 */
export function matchTotpStep(
  secret: string,
  code: string,
  now = Date.now(),
): number | null {
  const given = Buffer.from(code);
  const step = currentStep(now);
  for (const candidate of [step, step - 1, step + 1]) {
    const expected = Buffer.from(totpCode(secret, candidate));
    if (given.length === expected.length && timingSafeEqual(given, expected))
      return candidate;
  }
  return null;
}

/** The link an authenticator app reads from the QR code. */
export function otpauthUrl(secret: string, email: string): string {
  const label = `${encodeURIComponent(ISSUER)}:${encodeURIComponent(email)}`;
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(ISSUER)}`;
}

// --- Recovery codes --------------------------------------------------------

/** Ten codes like ABCD-EFGH-JKLM-NPQR, 80 random bits each. */
export const generateRecoveryCodes = () =>
  Array.from({ length: 10 }, () =>
    base32Encode(randomBytes(10)).match(/.{4}/g)!.join("-"),
  );

/** The codes are long and random, so a fast hash is enough. */
export const hashRecoveryCode = (code: string) =>
  createHash("sha256")
    .update(code.toUpperCase().replace(/[^A-Z0-9]/g, ""))
    .digest("hex");

// --- Secret storage --------------------------------------------------------

// The authenticator key is encrypted with a key derived from JWT_SECRET, so a
// copy of the database alone isn't enough to make codes.
const encryptionKey = () =>
  Buffer.from(
    hkdfSync("sha256", getJwtSecret(), "", "two-step-sign-in secret", 32),
  );

export function encryptSecret(secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const data = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}

/** Null if it can't be read, e.g. because JWT_SECRET was replaced. */
export function decryptSecret(stored: string): string | null {
  try {
    const raw = Buffer.from(stored, "base64");
    const decipher = createDecipheriv(
      "aes-256-gcm",
      encryptionKey(),
      raw.subarray(0, 12),
      { authTagLength: 16 },
    );
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([
      decipher.update(raw.subarray(28)),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}
