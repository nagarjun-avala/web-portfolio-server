import { Router } from "express";
import contactCtrl from "@/controllers/contact.ctrl";
import { contactLimiter } from "@/middleware/rateLimiter";
const router = Router();

// Public contact form
router.post("/", contactLimiter, contactCtrl.sendMessage);

export default router;
