import { afterEach, describe, expect, it, vi } from "vitest";
import express, { type RequestHandler } from "express";
import request from "supertest";
import { randomBytes } from "node:crypto";
import { errorHandler } from "../src/core/errors.js";
import { parseConfig } from "../src/core/config.js";
import { landingLeadsRouter } from "../src/public/landing-leads.js";

const webhookUrl = "https://script.google.com/macros/s/test-deployment/exec";
const passThrough: RequestHandler = (_req, _res, next) => next();
const lead = {
  name: "Aziz Karimov",
  phone: "+998 90 123 45 67",
  center: "Kelajak Academy",
  studentCount: "100–300",
};

function appWith(options: Partial<Parameters<typeof landingLeadsRouter>[0]>) {
  const app = express();
  app.use((_req, res, next) => {
    res.locals.requestId = "test-request";
    next();
  });
  app.use(express.json());
  app.use(
    "/api/public/landing-leads",
    landingLeadsRouter({ rateLimit: passThrough, ...options }),
  );
  app.use(errorHandler);
  return app;
}

afterEach(() => vi.restoreAllMocks());

describe("public landing leads", () => {
  it("forwards a valid lead to the spreadsheet web app as form fields", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    const res = await request(appWith({ webhookUrl, fetchImpl }))
      .post("/api/public/landing-leads")
      .send(lead);
    expect(res.status).toBe(202);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe(webhookUrl);
    expect(init.method).toBe("POST");
    expect(Object.fromEntries(init.body as URLSearchParams)).toEqual({
      ism: "Aziz Karimov",
      telefon: "+998 90 123 45 67",
      markaz: "Kelajak Academy",
      soni: "100–300",
      manba: "landing",
    });
  });

  it.each([
    [{ ...lead, name: "  " }],
    [{ ...lead, phone: "12345" }],
    [{ ...lead, phone: "=HYPERLINK(1)" }],
    [{ ...lead, studentCount: "ko‘p" }],
    [{ ...lead, extra: "field" }],
  ])("rejects invalid input without calling the web app", async (body) => {
    const fetchImpl = vi.fn();
    const res = await request(appWith({ webhookUrl, fetchImpl }))
      .post("/api/public/landing-leads")
      .send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("silently accepts and drops honeypot submissions", async () => {
    const fetchImpl = vi.fn();
    const res = await request(appWith({ webhookUrl, fetchImpl }))
      .post("/api/public/landing-leads")
      .send({ ...lead, website: "https://spam.example" });
    expect(res.status).toBe(202);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("reports an Uzbek 503 when no web app is configured", async () => {
    const res = await request(appWith({}))
      .post("/api/public/landing-leads")
      .send(lead);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("LANDING_LEADS_UNAVAILABLE");
  });

  it("returns 502 and never logs the visitor's details when delivery fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const fetchImpl of [
      vi.fn(async () => new Response("no", { status: 500 })),
      vi.fn(async () => {
        throw new Error("network down");
      }),
    ]) {
      const res = await request(appWith({ webhookUrl, fetchImpl }))
        .post("/api/public/landing-leads")
        .send(lead);
      expect(res.status).toBe(502);
      expect(res.body.error.code).toBe("LANDING_LEAD_NOT_DELIVERED");
    }
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).not.toContain("Aziz");
    expect(logged).not.toContain("998");
  });
});

describe("landing leads configuration", () => {
  const env = {
    APP_ORIGIN: "http://localhost:5173",
    MONGODB_URI: "mongodb://localhost/test",
    JWT_SECRET: randomBytes(48).toString("hex"),
  };
  it("accepts only an HTTPS Google Apps Script URL", () => {
    expect(
      parseConfig({ ...env, LANDING_LEADS_WEBHOOK_URL: webhookUrl })
        .LANDING_LEADS_WEBHOOK_URL,
    ).toBe(webhookUrl);
    for (const bad of [
      "http://script.google.com/macros/s/x/exec",
      "https://example.com/macros/s/x/exec",
      `${webhookUrl}?token=1`,
    ])
      expect(() =>
        parseConfig({ ...env, LANDING_LEADS_WEBHOOK_URL: bad }),
      ).toThrow("LANDING_LEADS_WEBHOOK_URL");
  });
});
