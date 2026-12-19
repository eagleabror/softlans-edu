import { chromium } from "./redesign/node_modules/playwright/index.mjs";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { createApp } from "../apps/api/src/app.js";
import { parseConfig } from "../apps/api/src/core/config.js";
import { connectDatabase } from "../apps/api/src/core/db.js";
import { ensureIndexes, Tenant, User } from "../apps/api/src/core/models.js";
import { Charge } from "../apps/api/src/billing/billing-models.js";
import { Group } from "../apps/api/src/groups/group-models.js";
import {
  SalaryRule,
  Payroll,
  SalaryPayout,
} from "../apps/api/src/payroll/payroll-models.js";
import { generatePayrollBatch } from "../apps/api/src/payroll/payroll-automation.js";
import { createInitialTrial } from "../apps/api/src/saas/saas-service.js";
import { createSession } from "../apps/api/src/auth/security.js";

// Hardcoded disposable replica set only. Never reads an external MONGODB_URI.
process.env.MONGOMS_DOWNLOAD_DIR ??= resolve("apps/work/mongodb-binaries");
const root = "artifacts/phase-6.6.2",
  month = "2026-10";
for (const device of ["desktop", "mobile"])
  mkdirSync(`${root}/${device}`, { recursive: true });
const repl = await MongoMemoryReplSet.create({
  replSet: { count: 1 },
  binary: { version: "7.0.24" },
});
const origin = "http://127.0.0.1:5173";
const config = parseConfig({
  NODE_ENV: "test",
  APP_ORIGIN: origin,
  MONGODB_URI: repl.getUri("payroll_screenshots_disposable"),
  JWT_SECRET: randomBytes(48).toString("hex"),
});
await connectDatabase(config.MONGODB_URI);
await ensureIndexes();
const tenant = await Tenant.create({
  name: "Kelajak Academy · Sinov",
  onboarding: {
    status: "completed",
    completedSteps: [
      "center",
      "teacher",
      "group",
      "students",
      "telegram",
      "completion",
    ],
    currentStep: "completion",
  },
});
const owner = await User.create({
  tenantId: tenant._id,
  role: "business_owner",
  name: "Aziz Sinov",
  email: "payroll-owner@example.test",
  passwordHash: "unused",
});
const teachers = await User.create(
  ["Sardor Karimov", "Malika Ergasheva", "Javohir Olimov"].map((name, i) => ({
    tenantId: tenant._id,
    role: "teacher",
    name,
    email: `payroll-teacher-${i}@example.test`,
    passwordHash: "unused",
  })),
);
await createInitialTrial(tenant._id, owner._id);
for (const [i, name] of ["Ingliz tili · A1", "IELTS · B2"].entries()) {
  const group = await Group.create({
    tenantId: tenant._id,
    teacherId: teachers[0]!._id,
    name,
    courseName: "Ingliz tili",
    capacity: 20,
    monthlyFee: 600000,
    startDate: "2026-01-01",
  });
  await Charge.create({
    tenantId: tenant._id,
    groupId: group._id,
    studentId: new mongoose.Types.ObjectId(),
    payrollTeacherId: teachers[0]!._id,
    billingMonth: month,
    originalAmount: 600000,
    prorationAmount: i === 0 ? 300000 : 0,
    discountAmount: 0,
    finalAmount: i === 0 ? 300000 : 600000,
    paidAmount: 0,
    dueDate: "2026-10-10",
    generatedBy: owner._id,
  });
  if (i === 1)
    await SalaryRule.create({
      tenantId: tenant._id,
      teacherId: teachers[0]!._id,
      groupId: group._id,
      salaryType: "billed",
      percentage: 45,
      effectiveFrom: month + "-01",
      createdBy: owner._id,
    });
}
await SalaryRule.create({
  tenantId: tenant._id,
  teacherId: teachers[0]!._id,
  salaryType: "billed",
  percentage: 40,
  effectiveFrom: month + "-01",
  createdBy: owner._id,
});
await SalaryRule.create({
  tenantId: tenant._id,
  teacherId: teachers[1]!._id,
  salaryType: "fixed",
  fixedAmount: 2500000,
  effectiveFrom: month + "-01",
  createdBy: owner._id,
});
await generatePayrollBatch(tenant._id, owner._id, month, "scheduled");
const statement = await Payroll.findOne({
  tenantId: tenant._id,
  teacherId: teachers[0]!._id,
});
const token = await createSession(owner, config);
const server = createApp(config, {
  frontendDist: resolve("apps/web/dist"),
}).listen(5173, "127.0.0.1");
await new Promise<void>((r) => server.once("listening", r));
const adjustment = await fetch(
  `${origin}/api/payroll/${statement!.id}/adjustments`,
  {
    method: "POST",
    headers: {
      Origin: origin,
      Cookie: `softlans_session=${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      revision: 0,
      amount: 50000,
      reason: "Qo‘shimcha mashg‘ulot uchun",
    }),
  },
);
assert.equal(adjustment.status, 200);
const browser = await chromium.launch({
  headless: true,
  args: ["--no-sandbox"],
});
const entries: object[] = [],
  errors: string[] = [];
const widths = [320, 375, 390, 600, 601, 700, 701, 768, 1024, 1440];
try {
  for (const state of ["exceptions", "ready", "review"] as const) {
    if (state === "ready") {
      await SalaryRule.create({
        tenantId: tenant._id,
        teacherId: teachers[2]!._id,
        salaryType: "fixed",
        fixedAmount: 1800000,
        effectiveFrom: month + "-01",
        createdBy: owner._id,
      });
      await generatePayrollBatch(tenant._id, owner._id, month, "manual");
    }
    for (const [device, width, height] of [
      ["desktop", 1440, 1000],
      ["mobile", 390, 844],
    ] as const) {
      const context = await browser.newContext({
        viewport: { width, height },
        reducedMotion: "reduce",
      });
      await context.addCookies([
        {
          name: "softlans_session",
          value: token,
          url: origin + "/api",
          httpOnly: true,
          sameSite: "Strict",
        },
      ]);
      const page = await context.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      if (state === "review") {
        await page.goto(`${origin}/payroll/${statement!.id}`, {
          waitUntil: "networkidle",
        });
        await page
          .getByText("Hisob-kitob tafsilotlari", { exact: true })
          .waitFor();
        assert.equal(
          await page
            .getByRole("cell", { name: "IELTS · B2", exact: true })
            .count(),
          1,
        );
        await page
          .getByRole("button", { name: "Maoshni tasdiqlash", exact: true })
          .focus();
        assert.equal(
          await page
            .getByRole("button", { name: "Maoshni tasdiqlash", exact: true })
            .evaluate((el) => el === document.activeElement),
          true,
        );
      } else {
        await page.goto(`${origin}/payroll`, { waitUntil: "networkidle" });
        await page.getByLabel("Oy", { exact: true }).fill(month);
        await page
          .getByText("O‘qituvchilar bo‘yicha natijalar · " + month, {
            exact: true,
          })
          .waitFor();
        if (state === "exceptions")
          await page.getByText("NO_SALARY_RULE", { exact: true }).waitFor();
        else {
          await page.getByText("Qoralamalar tayyor", { exact: true }).waitFor();
          await page
            .getByRole("button", {
              name: "Oylik qoralamalarni yaratish",
              exact: true,
            })
            .click();
          await page
            .getByText("Qoralamalar tayyor. Maoshlarni ko‘rib chiqing.", {
              exact: true,
            })
            .waitFor();
        }
      }
      await page.evaluate(() => document.fonts.ready);
      for (const checkWidth of widths) {
        await page.setViewportSize({ width: checkWidth, height });
        assert.equal(
          await page.evaluate(
            () => document.documentElement.scrollWidth > innerWidth + 1,
          ),
          false,
          `${state}: overflow at ${checkWidth}`,
        );
      }
      await page.setViewportSize({ width, height });
      await page.evaluate(() => window.scrollTo(0, 0));
      const file = `${device}/${state}.png`;
      await page.screenshot({ path: `${root}/${file}`, fullPage: true });
      entries.push({
        device,
        state,
        file,
        overflowWidthsChecked: widths,
        source: "Real API + built frontend, disposable synthetic data",
      });
      await context.close();
    }
  }
  assert.deepEqual(errors, []);
  assert.equal(await Payroll.countDocuments({ status: { $ne: "draft" } }), 0);
  assert.equal(await SalaryPayout.countDocuments(), 0);
  writeFileSync(
    `${root}/screenshot-manifest.json`,
    JSON.stringify(
      {
        capturedAt: new Date().toISOString(),
        entries,
        browserErrors: errors,
        assertions: [
          "no viewport overflow",
          "keyboard focus",
          "manual replay confirmed",
          "no approvals or payouts",
        ],
      },
      null,
      2,
    ) + "\n",
  );
} finally {
  await browser.close();
  await new Promise<void>((r) => server.close(() => r()));
  await mongoose.disconnect();
  await repl.stop();
}
