import express, { type RequestHandler } from "express";
import { z } from "zod";
import { AppError } from "../core/errors.js";

export const landingStudentCounts = [
  "100 tagacha",
  "100–300",
  "300–1000",
  "1000 dan ko‘p",
] as const;

const landingLeadSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    phone: z
      .string()
      .trim()
      .max(32)
      .refine((value) => /^[\d\s()+-]+$/.test(value), "phone")
      .refine((value) => {
        const digits = value.replace(/\D/g, "").length;
        return digits >= 9 && digits <= 15;
      }, "phone"),
    center: z.string().trim().max(120).default(""),
    studentCount: z.enum(landingStudentCounts),
    // Honeypot: real visitors never see or fill this field.
    website: z.string().max(200).optional(),
  })
  .strict();

type LandingLeadOptions = {
  webhookUrl?: string;
  rateLimit: RequestHandler;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

/**
 * Public, unauthenticated endpoint for the marketing landing page form.
 * The browser only talks to our own origin; the server forwards the lead to
 * the configured spreadsheet web app so the CSP stays `connect-src 'self'`.
 */
export function landingLeadsRouter(options: LandingLeadOptions) {
  const router = express.Router();
  const send = options.fetchImpl ?? fetch;
  router.post("/", options.rateLimit, async (req, res) => {
    const lead = landingLeadSchema.parse(req.body);
    if (lead.website) {
      res.status(202).json({ accepted: true });
      return;
    }
    if (!options.webhookUrl)
      throw new AppError(
        503,
        "LANDING_LEADS_UNAVAILABLE",
        "Ariza qabul qilish hozircha ulanmagan. Telegram yoki telefon orqali bog‘laning.",
      );
    let delivered: boolean;
    try {
      const response = await send(options.webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          ism: lead.name,
          telefon: lead.phone,
          markaz: lead.center,
          soni: lead.studentCount,
          manba: "landing",
        }),
        redirect: "follow",
        signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
      });
      delivered = response.ok;
    } catch {
      delivered = false;
    }
    if (!delivered) {
      // Never log the lead itself: it holds a visitor's name and phone number.
      console.error(JSON.stringify({ event: "landing_lead_delivery_failed" }));
      throw new AppError(
        502,
        "LANDING_LEAD_NOT_DELIVERED",
        "Ariza yuborilmadi. Iltimos, Telegram yoki telefon orqali bog‘laning.",
      );
    }
    res.status(202).json({ accepted: true });
  });
  return router;
}
