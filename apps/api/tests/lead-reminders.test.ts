import { beforeAll, afterAll, beforeEach, it, expect, vi } from "vitest";
import mongoose from "mongoose";
import request from "supertest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { parseConfig } from "../src/core/config.js";
import { connectDatabase } from "../src/core/db.js";
import { ensureIndexes, Tenant, User } from "../src/core/models.js";
import { createSession } from "../src/auth/security.js";
import {
  TelegramIntegration,
  TelegramDispatch,
} from "../src/notifications/telegram-models.js";
import {
  NotificationJob,
  NotificationSettings,
} from "../src/notifications/notification-models.js";
import { processNotification } from "../src/notifications/notifications.js";
import { FollowUp, Lead, TrialLesson } from "../src/leads/lead-models.js";
import {
  buildLeadDigest,
  formatLeadDigest,
  planLeadReminders,
} from "../src/leads/lead-reminders.js";
import { addDays, localDate } from "../src/schedules/schedule-time.js";

const config = parseConfig({
  NODE_ENV: "test",
  APP_ORIGIN: "http://localhost:5173",
  JWT_SECRET: "x".repeat(48),
  MONGODB_URI: "mongodb://localhost/test",
  TELEGRAM_BOT_TOKEN: "123:test",
  TELEGRAM_BOT_USERNAME: "softlans_test_bot",
  TELEGRAM_WEBHOOK_SECRET: "s".repeat(32),
});
const app = createApp(config);
let repl: MongoMemoryReplSet,
  tenantId: mongoose.Types.ObjectId,
  ownerId: mongoose.Types.ObjectId,
  adminId: mongoose.Types.ObjectId,
  teacherId: mongoose.Types.ObjectId,
  cookie: string;

const today = () => localDate();
const at = (date: string, time: string) => new Date(`${date}T${time}:00+05:00`);

async function connect(
  userId: mongoose.Types.ObjectId,
  telegramUserId: string,
) {
  return TelegramIntegration.create({
    tenantId,
    userId,
    status: "connected",
    chatId: `chat-${telegramUserId}`,
    telegramUserId,
    notificationPreferences: { enabled: true },
  });
}
async function enable(extra = {}) {
  await NotificationSettings.findOneAndUpdate(
    { tenantId },
    {
      $set: {
        leadReminders: true,
        leadReminderTime: "00:00",
        quietStart: "00:00",
        quietEnd: "00:00",
        ...extra,
      },
    },
    { upsert: true },
  );
}
async function lead(name: string, assignedTo = adminId) {
  return Lead.create({
    tenantId,
    fullName: name,
    interestedCourse: "IELTS",
    source: "instagram",
    assignedTo,
    createdBy: ownerId,
  });
}
async function work() {
  const date = today();
  const a = await lead("Ali Valiyev"),
    b = await lead("Madina Karimova");
  await FollowUp.create([
    {
      tenantId,
      leadId: a._id,
      assignedTo: adminId,
      dueAt: at(addDays(date, -2), "10:00"),
      title: "Qayta qo‘ng‘iroq",
      createdBy: ownerId,
    },
    {
      tenantId,
      leadId: b._id,
      assignedTo: adminId,
      dueAt: at(date, "23:00"),
      title: "Narxlarni yuborish",
      createdBy: ownerId,
    },
    {
      tenantId,
      leadId: b._id,
      assignedTo: adminId,
      dueAt: at(addDays(date, 3), "10:00"),
      title: "Keyinroq",
      createdBy: ownerId,
    },
    {
      tenantId,
      leadId: a._id,
      assignedTo: adminId,
      dueAt: at(date, "09:00"),
      title: "Bajarilgan",
      status: "completed",
      createdBy: ownerId,
    },
  ]);
  await TrialLesson.create([
    {
      tenantId,
      leadId: b._id,
      trialDate: date,
      startTime: "15:00",
      endTime: "16:00",
      createdBy: ownerId,
    },
    {
      tenantId,
      leadId: a._id,
      trialDate: addDays(date, -1),
      startTime: "15:00",
      endTime: "16:00",
      createdBy: ownerId,
    },
  ]);
}

beforeAll(async () => {
  repl = await MongoMemoryReplSet.create({
    replSet: { count: 1 },
    binary: { version: "7.0.24" },
  });
  await connectDatabase(repl.getUri("lead-reminders"));
  await ensureIndexes();
});
afterAll(async () => {
  await mongoose.disconnect();
  await repl?.stop();
});
beforeEach(async () => {
  for (const m of Object.values(mongoose.models))
    await m.collection.deleteMany({});
  tenantId = (await Tenant.create({ name: "Center" }))._id;
  const [owner, admin, teacher] = await User.create([
    {
      tenantId,
      role: "business_owner",
      name: "Owner",
      email: "owner@test.uz",
      passwordHash: "hash",
    },
    {
      tenantId,
      role: "admin",
      name: "Admin",
      email: "admin@test.uz",
      passwordHash: "hash",
    },
    {
      tenantId,
      role: "teacher",
      name: "Teacher",
      email: "teacher@test.uz",
      passwordHash: "hash",
    },
  ]);
  ownerId = owner!._id;
  adminId = admin!._id;
  teacherId = teacher!._id;
  cookie = `softlans_session=${await createSession(owner!, config)}`;
});

it("builds a digest of overdue/today follow-ups and trial lessons", async () => {
  await work();
  const digest = await buildLeadDigest(tenantId, adminId);
  expect(digest).toMatchObject({
    overdue: 1,
    today: 1,
    trialsMissingResult: 1,
  });
  expect(digest.followUps.map((f) => [f.lead, f.overdue])).toEqual([
    ["Ali Valiyev", true],
    ["Madina Karimova", false],
  ]);
  expect(digest.trialsToday).toEqual([
    { lead: "Madina Karimova", time: "15:00–16:00" },
  ]);
  const text = formatLeadDigest(digest);
  expect(text).toContain("bugun 1 ta, muddati o‘tgan 1 ta");
  expect(text).toContain("15:00–16:00 — Madina Karimova");
  expect(text).toContain("Natijasi kiritilmagan sinov darslari: 1 ta");
  expect(text).not.toContain("Keyinroq");
  expect(text).not.toContain("Bajarilgan");
});

it("plans one digest per staff member only when enabled, connected and non-empty", async () => {
  await work();
  await connect(adminId, "1");
  await connect(ownerId, "2");
  await connect(teacherId, "3");
  await planLeadReminders();
  expect(await NotificationJob.countDocuments()).toBe(0);

  await enable({ leadReminderTime: "23:59" });
  await planLeadReminders(at(today(), "12:00"));
  expect(await NotificationJob.countDocuments()).toBe(0);

  await enable();
  await planLeadReminders();
  await planLeadReminders();
  // The owner has no assigned lead work; teachers never receive lead digests.
  const jobs = await NotificationJob.find({ kind: "lead_digest" });
  expect(jobs.map((j) => String(j.userId))).toEqual([String(adminId)]);
  expect(jobs[0]!.eventDate).toBe(today());
});

it("delivers the digest and cancels it once reminders are switched off", async () => {
  await work();
  await connect(adminId, "1");
  await enable();
  await planLeadReminders();
  const send = vi.fn().mockResolvedValue({});
  await TelegramDispatch.deleteMany({});
  expect(await processNotification(config, send)).toBe(true);
  expect(send).toHaveBeenCalledOnce();
  expect(send.mock.calls[0]![0]).toBe("chat-1");
  expect(send.mock.calls[0]![1]).toContain("lidlar bo‘yicha kunlik eslatma");
  expect((await NotificationJob.findOne())!.status).toBe("sent");

  await NotificationJob.deleteMany({});
  await planLeadReminders();
  await enable({ leadReminders: false });
  await TelegramDispatch.deleteMany({});
  await processNotification(config, send);
  expect(send).toHaveBeenCalledOnce();
  expect((await NotificationJob.findOne())!.status).toBe("cancelled");
});

it("waits during quiet hours", async () => {
  await work();
  await connect(adminId, "1");
  await enable({ quietStart: "00:00", quietEnd: "23:59" });
  await planLeadReminders(at(today(), "12:00"));
  const send = vi.fn().mockResolvedValue({});
  await TelegramDispatch.deleteMany({});
  await processNotification(config, send, at(today(), "12:00"));
  expect(send).not.toHaveBeenCalled();
  expect((await NotificationJob.findOne())!.status).toBe("pending");
});

it("owner settings API stores lead reminder options and keeps them for older clients", async () => {
  const base = (
    await request(app).get("/api/notifications/settings").set("Cookie", cookie)
  ).body.settings;
  expect(base).toMatchObject({
    leadReminders: false,
    leadReminderTime: "09:00",
  });
  const save = (body: object) =>
    request(app)
      .patch("/api/notifications/settings")
      .set("Cookie", cookie)
      .set("Origin", config.APP_ORIGIN)
      .send(body);
  expect(
    (await save({ ...base, leadReminders: true, leadReminderTime: "08:30" }))
      .status,
  ).toBe(200);
  const older = { ...base };
  delete older.leadReminders;
  delete older.leadReminderTime;
  expect((await save({ ...older, debt: true })).status).toBe(200);
  const after = (
    await request(app).get("/api/notifications/settings").set("Cookie", cookie)
  ).body.settings;
  expect(after).toMatchObject({
    debt: true,
    leadReminders: true,
    leadReminderTime: "08:30",
  });
  expect((await save({ ...base, leadReminderTime: "25:00" })).status).toBe(400);
});
