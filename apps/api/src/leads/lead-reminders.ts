import type { Types } from "mongoose";
import { Tenant, User } from "../core/models.js";
import { addDays, localDate } from "../schedules/schedule-time.js";
import {
  NotificationJob,
  NotificationSettings,
} from "../notifications/notification-models.js";
import { TelegramIntegration } from "../notifications/telegram-models.js";
import { quiet } from "../notifications/notifications.js";
import { FollowUp, Lead, TrialLesson } from "./lead-models.js";

// Staff (owner/admin) receive one Telegram digest per day about their lead work:
// overdue and today's follow-ups, today's trial lessons and trials still missing a
// result. Opt-in per tenant via NotificationSettings.leadReminders.
const STAFF: ("business_owner" | "admin")[] = ["business_owner", "admin"];
const LIMIT = 5;
export type LeadDigest = {
  date: string;
  overdue: number;
  today: number;
  followUps: { title: string; lead: string; dueAt: string; overdue: boolean }[];
  trialsToday: { lead: string; time: string }[];
  trialsMissingResult: number;
};
const clockOf = (now: Date) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Tashkent",
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
  }).format(now);
const dayStart = (date: string) => new Date(`${date}T00:00:00+05:00`);

export async function buildLeadDigest(
  tenantId: Types.ObjectId,
  userId: Types.ObjectId,
  now = new Date(),
): Promise<LeadDigest> {
  const date = localDate(now),
    start = dayStart(date),
    end = dayStart(addDays(date, 1));
  const due = {
    tenantId,
    assignedTo: userId,
    status: "pending" as const,
    dueAt: { $lt: end },
  };
  const [overdue, today, list] = await Promise.all([
    FollowUp.countDocuments({ ...due, dueAt: { $lt: start } }),
    FollowUp.countDocuments({ ...due, dueAt: { $gte: start, $lt: end } }),
    FollowUp.find(due).sort({ dueAt: 1, _id: 1 }).limit(LIMIT).lean(),
  ]);
  // Trials of leads assigned to this user; archived leads are ignored.
  const leads = await Lead.find({
    tenantId,
    assignedTo: userId,
    archivedAt: null,
  })
    .select("_id fullName")
    .lean();
  const names = new Map(leads.map((l) => [String(l._id), l.fullName]));
  for (const f of list)
    if (!names.has(String(f.leadId))) {
      const lead = await Lead.findOne({ _id: f.leadId, tenantId })
        .select("fullName")
        .lean();
      names.set(String(f.leadId), lead?.fullName ?? "—");
    }
  const leadIds = leads.map((l) => l._id);
  const [trials, missing] = await Promise.all([
    TrialLesson.find({
      tenantId,
      leadId: { $in: leadIds },
      trialDate: date,
      result: "pending",
    })
      .sort({ startTime: 1 })
      .limit(LIMIT)
      .lean(),
    TrialLesson.countDocuments({
      tenantId,
      leadId: { $in: leadIds },
      trialDate: { $lt: date },
      result: "pending",
    }),
  ]);
  return {
    date,
    overdue,
    today,
    followUps: list.map((f) => ({
      title: f.title,
      lead: names.get(String(f.leadId)) ?? "—",
      dueAt: f.dueAt.toISOString(),
      overdue: f.dueAt < start,
    })),
    trialsToday: trials.map((t) => ({
      lead: names.get(String(t.leadId)) ?? "—",
      time: `${t.startTime}–${t.endTime}`,
    })),
    trialsMissingResult: missing,
  };
}

export const digestIsEmpty = (d: LeadDigest) =>
  !d.overdue && !d.today && !d.trialsToday.length && !d.trialsMissingResult;

export function formatLeadDigest(d: LeadDigest) {
  const lines = [`SoftLans Edu — lidlar bo‘yicha kunlik eslatma (${d.date})`];
  if (d.overdue || d.today)
    lines.push(
      "",
      `Qo‘ng‘iroq va vazifalar: bugun ${d.today} ta, muddati o‘tgan ${d.overdue} ta.`,
      ...d.followUps.map((f) =>
        `${f.overdue ? "⚠️" : "•"} ${f.lead} — ${f.title}`.slice(0, 200),
      ),
    );
  if (d.trialsToday.length)
    lines.push(
      "",
      "Bugungi sinov darslari:",
      ...d.trialsToday.map((t) => `• ${t.time} — ${t.lead}`.slice(0, 200)),
    );
  if (d.trialsMissingResult)
    lines.push(
      "",
      `Natijasi kiritilmagan sinov darslari: ${d.trialsMissingResult} ta.`,
    );
  lines.push("", "Batafsil: CRM → Lidlar bo‘limi.");
  return lines.join("\n").slice(0, 3900);
}

export async function enqueueLeadDigest(
  tenantId: Types.ObjectId,
  userId: Types.ObjectId,
  now = new Date(),
) {
  const date = localDate(now);
  const key = `${tenantId}:${userId}:lead_digest:${date}`;
  const existing = await NotificationJob.findOne({ tenantId, key });
  if (existing) return existing;
  const integration = await TelegramIntegration.findOne({
    tenantId,
    userId,
    status: "connected",
    "notificationPreferences.enabled": true,
  });
  if (!integration) return null;
  const digest = await buildLeadDigest(tenantId, userId, now);
  if (digestIsEmpty(digest)) return null;
  try {
    return await NotificationJob.findOneAndUpdate(
      { tenantId, key },
      {
        $setOnInsert: {
          tenantId,
          userId,
          key,
          kind: "lead_digest",
          eventDate: date,
          integrationRevision: integration.revision,
          report: digest,
          reportText: formatLeadDigest(digest),
          nextAttemptAt: now,
        },
      },
      { upsert: true, returnDocument: "after" },
    );
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    return NotificationJob.findOne({ tenantId, key });
  }
}

export async function planLeadReminders(now = new Date()) {
  const clock = clockOf(now);
  for await (const s of NotificationSettings.find({
    leadReminders: true,
  }).cursor()) {
    if (clock < (s.get("leadReminderTime") ?? "09:00")) continue;
    if (!(await Tenant.exists({ _id: s.tenantId, active: true }))) continue;
    const staff = await User.find({
      tenantId: s.tenantId,
      active: true,
      role: { $in: STAFF },
    })
      .select("_id")
      .lean();
    for (const u of staff) await enqueueLeadDigest(s.tenantId, u._id, now);
  }
}

export async function leadDigestEligibility(
  job: InstanceType<typeof NotificationJob>,
  now: Date,
) {
  const [integration, settings] = await Promise.all([
    TelegramIntegration.findOne({
      tenantId: job.tenantId,
      userId: job.userId,
      status: "connected",
      revision: job.integrationRevision,
      "notificationPreferences.enabled": true,
    }),
    NotificationSettings.findOne({ tenantId: job.tenantId }),
  ]);
  const eligible =
    !!integration?.chatId &&
    !!settings?.get("leadReminders") &&
    // A digest is only useful on its own day.
    job.eventDate === localDate(now) &&
    !!(await Tenant.exists({ _id: job.tenantId, active: true })) &&
    !!(await User.exists({
      _id: job.userId,
      tenantId: job.tenantId,
      active: true,
      role: { $in: STAFF },
    }));
  return {
    eligible,
    chatId: integration?.chatId,
    quiet: quiet(
      now,
      settings?.quietStart ?? "21:00",
      settings?.quietEnd ?? "08:00",
    ),
  };
}
