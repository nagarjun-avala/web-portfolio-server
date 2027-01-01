import { Request, Response } from "express";
import { db } from "@/lib/db";
import { sendContactEmail } from "@/lib/email";
import logger from "@/utils/logger";
import { contactSchema } from "@/utils/schemas";

// Cloudflare's documented test secret: every token passes. Dev/test only.
const TURNSTILE_TEST_SECRET = "1x0000000000000000000000000000000AA";

const ContactController = {
  sendMessage: async (req: Request, res: Response) => {
    try {
      const parsed = contactSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          message: parsed.error.issues[0]?.message ?? "Invalid input",
        });
      }
      const {
        name,
        email,
        subject,
        message,
        "cf-turnstile-response": turnstileToken,
      } = parsed.data;

      // Verify the captcha token with Cloudflare. In production a missing
      // secret is a misconfiguration: fail closed instead of falling back to
      // Cloudflare's always-pass test key.
      const turnstileSecret =
        process.env.TURNSTILE_SECRET_KEY ||
        (process.env.NODE_ENV === "production"
          ? undefined
          : TURNSTILE_TEST_SECRET);
      if (!turnstileSecret) {
        logger.error("TURNSTILE_SECRET_KEY is not set; rejecting contact form");
        return res.status(503).json({
          success: false,
          message: "Contact form is temporarily unavailable.",
        });
      }

      const verificationResponse = await fetch(
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams({
            secret: turnstileSecret,
            response: turnstileToken,
            ...(req.ip ? { remoteip: req.ip } : {}),
          }).toString(),
        },
      );

      const verificationResult = (await verificationResponse.json()) as {
        success: boolean;
      };

      if (!verificationResult.success) {
        return res.status(400).json({
          success: false,
          message: "Captcha verification failed. Please try again.",
        });
      }

      await db.message.create({
        data: {
          name,
          email,
          subject: subject || null,
          message,
        },
      });

      // Attempt to send email, but don't fail the request if it fails
      try {
        await sendContactEmail({ name, email, subject, message });
      } catch (emailError) {
        logger.warn("Failed to send contact email", {
          error: (emailError as Error).message,
        });
      }

      res.status(201).json({ success: true, message: "Sent" });
    } catch (err) {
      logger.error("Contact Error", { error: (err as Error).message });
      res.status(500).json({ success: false, message: "Server Error" });
    }
  },
};

export default ContactController;
