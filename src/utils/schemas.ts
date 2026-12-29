import { z } from "zod";

export const loginSchema = z.object({
  body: z.object({
    email: z.string().email("Invalid email format"),
    password: z.string().min(6, "Password must be at least 6 characters"),
    // Authenticator or recovery code, when two-step sign-in is on
    code: z.string().max(64, "That code is too long").optional(),
  }),
});

const currentPassword = z.string().min(1, "Enter your password");
const code = z
  .string()
  .trim()
  .min(1, "Enter the code")
  .max(64, "That code is too long");

export const twoFactorSetupSchema = z.object({
  body: z.object({ password: currentPassword }),
});

export const twoFactorEnableSchema = z.object({ body: z.object({ code }) });

export const twoFactorConfirmSchema = z.object({
  body: z.object({ password: currentPassword, code }),
});

export const changePasswordSchema = z.object({
  body: z
    .object({
      currentPassword: z.string().min(1, "Enter your current password"),
      newPassword: z
        .string()
        .min(10, "Use at least 10 characters")
        .max(128, "Use at most 128 characters"),
    })
    .refine((b) => b.newPassword !== b.currentPassword, {
      message: "The new password must be different",
      path: ["newPassword"],
    }),
});

export const updateMessageStatusSchema = z.object({
  params: z.object({
    id: z.string().min(1, "Message ID is required"),
  }),
  body: z.object({
    isRead: z.boolean(),
  }),
});

export const bulkDeleteMessagesSchema = z.object({
  body: z.object({
    ids: z
      .array(z.string().min(1, "ID cannot be empty"))
      .min(1, "At least one ID is required"),
  }),
});

export const bulkUpdateStatusSchema = z.object({
  body: z.object({
    ids: z
      .array(z.string().min(1, "ID cannot be empty"))
      .min(1, "At least one ID is required"),
    isRead: z.boolean(),
  }),
});

export const deleteMessageSchema = z.object({
  params: z.object({
    id: z.string().min(1, "Message ID is required"),
  }),
});

export const contactSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Name is required")
    .max(100, "Name is too long")
    .regex(/^[^\r\n]*$/, "Name must be a single line"),
  email: z
    .string()
    .trim()
    .max(254, "Email is too long")
    .email("Invalid email format"),
  message: z
    .string()
    .trim()
    .min(1, "Message is required")
    .max(5000, "Message is too long"),
  "cf-turnstile-response": z
    .string({ error: "Captcha token is required" })
    .min(1, "Captcha token is required"),
});

const requiredText = (what: string, max: number) =>
  z
    .string({ error: `${what} is required` })
    .trim()
    .min(1, `${what} is required`)
    .max(max, `${what} is too long (${max} characters at most)`);

/** Empty text is stored as null, like the other optional fields. */
const optionalText = (what: string, max: number) =>
  z
    .string({ error: `${what} must be text` })
    .trim()
    .max(max, `${what} is too long (${max} characters at most)`)
    .nullish()
    .transform((v) => v || null);

/** The /uses page. Lists may be left out; anything not listed here is dropped. */
export const usesPageContent = z.object(
  {
    intro: optionalText("The intro", 1000),
    specs: z
      .array(
        z.object({
          label: requiredText("A system detail's label", 40),
          value: requiredText("A system detail's value", 200),
        }),
        { error: "System details must be a list" },
      )
      .max(30, "Use at most 30 system details")
      .default([]),
    groups: z
      .array(
        z.object({
          title: requiredText("A group's title", 100),
          path: optionalText("A group's path", 100),
          items: z
            .array(
              z.object({
                name: requiredText("An item's name", 150),
                description: optionalText("An item's description", 500),
              }),
              { error: "A group's items must be a list" },
            )
            .max(100, "Use at most 100 items in a group")
            .default([]),
        }),
        { error: "Groups must be a list" },
      )
      .max(50, "Use at most 50 groups")
      .default([]),
  },
  { error: "Invalid uses page" },
);

export type UsesPageContent = z.infer<typeof usesPageContent>;
