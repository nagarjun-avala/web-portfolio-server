import rateLimit, { type Options } from "express-rate-limit";

const FIFTEEN_MINUTES = 15 * 60 * 1000;

/**
 * A per-IP limiter with its own counter. Each sensitive route gets its own, so
 * one form can't use up another's budget (e.g. contact messages locking the
 * admin out of login).
 */
const limiter = (max: number, message: string, extra: Partial<Options> = {}) =>
  rateLimit({
    windowMs: FIFTEEN_MINUTES,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message },
    ...extra,
  });

const TOO_MANY_ATTEMPTS =
  "Too many attempts from this IP, please wait 15 minutes before trying again.";

// General browsing, static assets, etc.
export const globalLimiter = limiter(
  500,
  "Too many requests from this IP, please try again after 15 minutes",
);

// Login: 10 failed attempts per 15 minutes. Successful sign-ins don't count,
// so signing in and out repeatedly never locks the admin out.
export const loginLimiter = limiter(10, TOO_MANY_ATTEMPTS, {
  skipSuccessfulRequests: true,
});

// Password changes: guesses at the current password, counted separately.
export const passwordLimiter = limiter(10, TOO_MANY_ATTEMPTS);

// Turning two-step sign-in on or off: guesses at the password or code.
export const twoFactorLimiter = limiter(10, TOO_MANY_ATTEMPTS, {
  skipSuccessfulRequests: true,
});

// Contact form: spam protection, separate from sign-in.
export const contactLimiter = limiter(
  5,
  "Too many messages from this IP, please wait 15 minutes before sending another.",
);
