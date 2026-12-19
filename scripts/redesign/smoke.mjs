import { chromium } from "playwright";
import fs from "node:fs";
const f = JSON.parse(fs.readFileSync("/tmp/softlans-redesign-fixtures.json"));
const b = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const checks = [];
async function check(name, fn) {
  try {
    await fn();
    checks.push({ name, status: "passed" });
  } catch (e) {
    checks.push({ name, status: "failed", error: e.message });
  }
}
const c = await b.newContext({
  viewport: { width: 1440, height: 900 },
  extraHTTPHeaders: { "X-Forwarded-For": "198.19.1.1" },
});
await c.addCookies([
  {
    name: "softlans_session",
    value: f.cookies.business_owner,
    url: "http://localhost:5173",
    httpOnly: true,
  },
]);
const p = await c.newPage();
await check("desktop sidebar collapse and expand", async () => {
  await p.goto("http://localhost:5173", { waitUntil: "networkidle" });
  await p.getByRole("button", { name: "Menyuni yig‘ish" }).click();
  if (
    (await p
      .locator(".sidebar")
      .evaluate((e) => e.getBoundingClientRect().width)) !== 102
  )
    throw Error("Collapsed width");
  await p.getByRole("button", { name: "Menyuni kengaytirish" }).click();
});
await check("mobile drawer keyboard focus, Escape and restore", async () => {
  await p.setViewportSize({ width: 390, height: 844 });
  await p.getByRole("button", { name: "Menyuni ochish" }).click();
  if (
    !(await p.getByRole("dialog", { name: "Asosiy menyu paneli" }).isVisible())
  )
    throw Error("Drawer absent");
  await p.keyboard.press("Escape");
  if (
    !(await p
      .getByRole("button", { name: "Menyuni ochish" })
      .evaluate((e) => e === document.activeElement))
  )
    throw Error("Focus not restored");
});
await check("native team dialog open and cancel", async () => {
  await p.goto("http://localhost:5173/team", { waitUntil: "networkidle" });
  await p.getByRole("button", { name: "A’zo qo‘shish", exact: true }).click();
  await p.getByRole("dialog").waitFor();
  await p.keyboard.press("Escape");
  if (await p.getByRole("dialog").count()) throw Error("Dialog did not close");
});
for (const width of [1440, 1280, 1024, 768, 390, 320])
  await check(`students responsive at ${width}px`, async () => {
    await p.setViewportSize({ width, height: 900 });
    await p.goto("http://localhost:5173/students", {
      waitUntil: "networkidle",
    });
    if (
      await p.evaluate(
        () => document.documentElement.scrollWidth > innerWidth + 1,
      )
    )
      throw Error("Page overflow");
  });
await check("classroom form persists through existing API", async () => {
  await p.setViewportSize({ width: 1440, height: 900 });
  await p.goto("http://localhost:5173/classrooms", {
    waitUntil: "networkidle",
  });
  await p.getByRole("button", { name: "Xona qo‘shish", exact: true }).click();
  const form = p.locator("form").first();
  const input = form.locator("input").first();
  await input.fill("Yangi sinov xonasi");
  await form.locator('button[type="submit"],button:not([type])').last().click();
  await p
    .getByText("Yangi sinov xonasi", { exact: true })
    .first()
    .waitFor({ timeout: 5000 });
});
const t = await b.newContext({
  extraHTTPHeaders: { "X-Forwarded-For": "198.19.1.2" },
});
await t.addCookies([
  {
    name: "softlans_session",
    value: f.cookies.teacher,
    url: "http://localhost:5173",
    httpOnly: true,
  },
]);
const tp = await t.newPage();
await check("teacher has no finance or team navigation", async () => {
  await tp.goto("http://localhost:5173", { waitUntil: "networkidle" });
  if (
    (await tp.getByRole("link", { name: "To‘lovlar", exact: true }).count()) ||
    (await tp.getByRole("link", { name: "Jamoa", exact: true }).count())
  )
    throw Error("Permission navigation exposed");
});
await check("teacher finance API still denies access", async () => {
  const r = await t.request.get("http://localhost:5173/api/billing");
  if (![403, 404].includes(r.status()))
    throw Error(`Unexpected status ${r.status()}`);
});
const sa = await b.newContext({
  viewport: { width: 1440, height: 900 },
  extraHTTPHeaders: { "X-Forwarded-For": "198.19.5.1" },
});
await sa.addCookies([
  {
    name: "softlans_session",
    value: f.cookies.super_admin,
    url: "http://localhost:5173",
    httpOnly: true,
  },
]);
const sp = await sa.newPage();
await check("Super Admin desktop collapse and mobile drawer", async () => {
  await sp.goto("http://localhost:5173/super-admin", {
    waitUntil: "networkidle",
  });
  await sp.getByRole("button", { name: "Menyuni yig‘ish" }).click();
  if (
    (await sp
      .locator(".platform-sidebar")
      .evaluate((e) => e.getBoundingClientRect().width)) !== 102
  )
    throw Error("Platform collapse width");
  await sp.setViewportSize({ width: 390, height: 844 });
  await sp.getByRole("button", { name: "Menyuni ochish" }).click();
  await sp.getByRole("dialog", { name: "Platforma menyu paneli" }).waitFor();
  await sp.keyboard.press("Escape");
});
const ac = await b.newContext({
  extraHTTPHeaders: { "X-Forwarded-For": "198.19.5.2" },
});
const ap = await ac.newPage();
await check(
  "real authentication form signs into fictional owner account",
  async () => {
    await ap.goto("http://localhost:5173/login", { waitUntil: "networkidle" });
    await ap.getByLabel("Email manzili").fill("business_owner@redesign.test");
    await ap.getByLabel("Parol", { exact: true }).fill("Fictional-demo-2026!");
    await ap.getByRole("button", { name: "Hisobga kirish" }).click();
    await ap
      .getByRole("heading", { name: "Xush kelibsiz, Aziz!" })
      .waitFor({ timeout: 10000 });
  },
);
await b.close();
fs.writeFileSync(
  "artifacts/redesign/smoke-results.json",
  JSON.stringify(checks, null, 2),
);
console.log(checks);
