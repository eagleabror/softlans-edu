import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import type {
  TeacherAttendanceList,
  TeacherAttendanceReport,
  TeacherAttendanceReportRow,
  TeacherAttendanceRow,
} from "@softlans/contracts";
import { LessonSession } from "../attendance/attendance-models.js";
import { generateSessions } from "../attendance/attendance.js";
import { User } from "../core/models.js";
import {
  principal,
  requireRoles,
  tenantScope,
  type Principal,
} from "../auth/security.js";
import { AppError } from "../core/errors.js";
import { addDays, localDate, TIMEZONE } from "../schedules/schedule-time.js";
import {
  managedGroupIds,
  managedStaffCondition,
} from "../branches/branch-access.js";
import {
  TeacherAttendance,
  teacherStatuses,
  type TeacherAttendanceDoc,
} from "./teacher-attendance-models.js";

/** Minutes after the start that still count as on time. */
export const GRACE_MINUTES = 5;
/** How early before the start a teacher may check in. */
export const EARLY_CHECK_IN_MINUTES = 30;

const objectId = z.string().regex(/^[a-f\d]{24}$/i);
const missing = () => new AppError(404, "NOT_FOUND", "Dars topilmadi.");
const date = z.iso.date();
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

/** Minutes since midnight in Tashkent. */
export function tashkentMinutes(now = new Date()) {
  const [h, m] = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(now)
    .split(":")
    .map(Number);
  return h! * 60 + m!;
}
const minutesOf = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return h! * 60 + m!;
};

/**
 * Lesson sessions the actor may see: teachers their own, branch managers those
 * of their branch groups, owners and center admins the whole center.
 */
async function sessionScope(actor: Principal) {
  const tenant = tenantScope(actor);
  if (actor.role === "teacher") return { ...tenant, teacherId: actor.userId };
  const groupIds = await managedGroupIds(actor);
  return groupIds ? { ...tenant, groupId: { $in: groupIds } } : tenant;
}
async function scopedSession(actor: Principal, id: string) {
  if (!mongoose.isObjectIdOrHexString(id)) throw missing();
  const session = await LessonSession.findOne({
    ...(await sessionScope(actor)),
    _id: id,
  });
  if (!session) throw missing();
  return session;
}

async function names(
  tenantId: mongoose.Types.ObjectId,
  ids: (mongoose.Types.ObjectId | null | undefined)[],
) {
  const unique = [
    ...new Set(ids.filter((id) => id).map((id) => id!.toString())),
  ];
  const users = await User.find({ tenantId, _id: { $in: unique } }).select(
    "name",
  );
  return new Map(users.map((u) => [u.id as string, u.name]));
}
type SessionDoc = InstanceType<typeof LessonSession>;
async function rows(
  sessions: SessionDoc[],
  records: TeacherAttendanceDoc[],
): Promise<TeacherAttendanceRow[]> {
  if (!sessions.length) return [];
  const byId = new Map(records.map((r) => [r.sessionId.toString(), r]));
  const people = await names(sessions[0]!.tenantId, [
    ...sessions.map((s) => s.teacherId),
    ...records.map((r) => r.substituteTeacherId),
  ]);
  return sessions.map((s) => {
    const r = byId.get(s.id as string);
    const substitute = r?.substituteTeacherId?.toString() ?? null;
    return {
      sessionId: s.id as string,
      groupId: s.groupId.toString(),
      groupName: s.groupName,
      lessonDate: s.lessonDate,
      startTime: s.startTime,
      endTime: s.endTime,
      sessionStatus: s.status,
      teacherId: s.teacherId.toString(),
      teacherName: people.get(s.teacherId.toString()) ?? "O‘qituvchi",
      status: r?.status ?? null,
      lateMinutes: r?.lateMinutes ?? 0,
      substituteTeacherId: substitute,
      substituteTeacherName: substitute
        ? (people.get(substitute) ?? "O‘qituvchi")
        : null,
      checkedInAt: r?.checkedInAt?.toISOString() ?? null,
      source: r?.source ?? null,
      note: r?.note ?? "",
    };
  });
}
async function rowFor(session: SessionDoc) {
  const record = await TeacherAttendance.findOne({
    tenantId: session.tenantId,
    sessionId: session._id,
  });
  return (await rows([session], record ? [record] : []))[0]!;
}

const periodRefine = (q: { start: string; end: string }) =>
  q.start <= q.end &&
  q.end <= localDate() &&
  Date.parse(q.end) - Date.parse(q.start) <= 92 * 86400000;

export const teacherAttendanceRouter = Router();
teacherAttendanceRouter.use(requireRoles("business_owner", "admin", "teacher"));
const manage = requireRoles("business_owner", "admin");

teacherAttendanceRouter.get("/", async (req, res) => {
  const q = z
    .object({
      start: date.default(localDate),
      end: date.default(localDate),
      teacherId: objectId.optional(),
      groupId: objectId.optional(),
      status: z.enum([...teacherStatuses, "unmarked"]).optional(),
      page: z.coerce.number().int().min(1).max(10000).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(50),
    })
    .strict()
    .refine(periodRefine, "Davr 93 kundan oshmasin va kelajakda bo‘lmasin.")
    .parse(req.query);
  const actor = principal(req);
  await generateSessions(actor, q.start, q.end);
  const scope = await sessionScope(actor);
  const filter: mongoose.QueryFilter<SessionDoc> = {
    ...scope,
    lessonDate: { $gte: q.start, $lte: q.end },
    ...(q.teacherId && actor.role !== "teacher"
      ? { teacherId: q.teacherId }
      : {}),
  };
  if (q.groupId)
    filter.$and = [
      { groupId: q.groupId },
      ...("groupId" in scope ? [{ groupId: scope.groupId }] : []),
    ];
  if (q.status) {
    const marked = await TeacherAttendance.find({
      tenantId: scope.tenantId,
      lessonDate: { $gte: q.start, $lte: q.end },
      ...(q.status === "unmarked" ? {} : { status: q.status }),
    }).distinct("sessionId");
    filter._id = q.status === "unmarked" ? { $nin: marked } : { $in: marked };
  }
  const [sessions, total] = await Promise.all([
    LessonSession.find(filter)
      .sort({ lessonDate: -1, startTime: 1, _id: 1 })
      .skip((q.page - 1) * q.pageSize)
      .limit(q.pageSize),
    LessonSession.countDocuments(filter),
  ]);
  const records = await TeacherAttendance.find({
    tenantId: scope.tenantId,
    sessionId: { $in: sessions.map((s) => s._id) },
  });
  res.json({
    rows: await rows(sessions, records),
    total,
    page: q.page,
    pageSize: q.pageSize,
    timezone: TIMEZONE,
  } satisfies TeacherAttendanceList);
});

/** The session's own teacher reports arriving, from shortly before the start. */
teacherAttendanceRouter.post(
  "/sessions/:id/check-in",
  requireRoles("teacher"),
  async (req, res) => {
    z.object({}).strict().parse(req.body);
    const actor = principal(req);
    const session = await scopedSession(actor, req.params.id as string);
    if (session.status === "cancelled")
      throw new AppError(409, "LESSON_CANCELLED", "Dars bekor qilingan.");
    const now = new Date();
    const minutes = tashkentMinutes(now);
    if (
      session.lessonDate !== localDate(now) ||
      minutes < minutesOf(session.startTime) - EARLY_CHECK_IN_MINUTES ||
      minutes > minutesOf(session.endTime)
    )
      throw new AppError(
        409,
        "CHECK_IN_CLOSED",
        `Kelganingizni dars boshlanishidan ${EARLY_CHECK_IN_MINUTES} daqiqa oldin va dars davomida belgilash mumkin.`,
      );
    const existing = await TeacherAttendance.findOne({
      tenantId: session.tenantId,
      sessionId: session._id,
    });
    if (existing && existing.source !== "check_in")
      throw new AppError(
        409,
        "TEACHER_ALREADY_MARKED",
        "Bu dars uchun davomatingiz allaqachon belgilangan.",
      );
    if (!existing) {
      const late = Math.max(0, minutes - minutesOf(session.startTime));
      try {
        await TeacherAttendance.create({
          tenantId: session.tenantId,
          sessionId: session._id,
          groupId: session.groupId,
          teacherId: session.teacherId,
          lessonDate: session.lessonDate,
          status: late > GRACE_MINUTES ? "late" : "conducted",
          lateMinutes: late > GRACE_MINUTES ? late : 0,
          checkedInAt: now,
          source: "check_in",
          markedBy: actor.userId,
        });
      } catch (error) {
        // A second tap raced the first one: the stored check-in stands.
        if ((error as { code?: number }).code !== 11000) throw error;
      }
    }
    res.json({ row: await rowFor(session) });
  },
);

const markInput = z
  .object({
    status: z.enum(teacherStatuses),
    lateMinutes: z.number().int().min(1).max(600).optional(),
    substituteTeacherId: objectId.optional(),
    note: z.string().trim().max(500).default(""),
  })
  .strict()
  .refine((v) => v.status !== "late" || v.lateMinutes !== undefined, {
    message: "Necha daqiqa kechikkanini kiriting.",
    path: ["lateMinutes"],
  })
  .refine((v) => v.status !== "substituted" || !!v.substituteTeacherId, {
    message: "O‘rinbosar o‘qituvchini tanlang.",
    path: ["substituteTeacherId"],
  });

/** Owners and admins record or correct a teacher's attendance. */
teacherAttendanceRouter.put("/sessions/:id", manage, async (req, res) => {
  const input = markInput.parse(req.body);
  const actor = principal(req);
  const session = await scopedSession(actor, req.params.id as string);
  if (session.status === "cancelled")
    throw new AppError(409, "LESSON_CANCELLED", "Dars bekor qilingan.");
  if (session.lessonDate > localDate())
    throw new AppError(
      409,
      "LESSON_NOT_STARTED",
      "Kelajakdagi darsni belgilab bo‘lmaydi.",
    );
  const substitute =
    input.status === "substituted" ? input.substituteTeacherId! : null;
  if (substitute) {
    if (session.teacherId.equals(substitute))
      throw new AppError(
        400,
        "INVALID_SUBSTITUTE",
        "O‘rinbosar darsning o‘z o‘qituvchisi bo‘lmasin.",
      );
    if (
      !(await User.exists({
        ...tenantScope(actor),
        ...managedStaffCondition(actor),
        _id: substitute,
        role: "teacher",
        active: true,
      }))
    )
      throw new AppError(404, "NOT_FOUND", "O‘qituvchi topilmadi.");
  }
  await TeacherAttendance.findOneAndUpdate(
    { tenantId: session.tenantId, sessionId: session._id },
    {
      $set: {
        status: input.status,
        lateMinutes: input.status === "late" ? input.lateMinutes! : 0,
        substituteTeacherId: substitute,
        note: input.note,
        source: "manual",
        markedBy: actor.userId,
      },
      $setOnInsert: {
        groupId: session.groupId,
        teacherId: session.teacherId,
        lessonDate: session.lessonDate,
        checkedInAt: null,
      },
    },
    { upsert: true, runValidators: true },
  );
  res.json({ row: await rowFor(session) });
});

teacherAttendanceRouter.delete("/sessions/:id", manage, async (req, res) => {
  z.object({})
    .strict()
    .parse(req.body ?? {});
  const session = await scopedSession(principal(req), req.params.id as string);
  await TeacherAttendance.deleteOne({
    tenantId: session.tenantId,
    sessionId: session._id,
  });
  res.json({ row: await rowFor(session) });
});

function lastDayOfMonth(value: string) {
  const [year, m] = value.split("-").map(Number) as [number, number];
  const next =
    m === 12
      ? `${year + 1}-01-01`
      : `${year}-${String(m + 1).padStart(2, "0")}-01`;
  return addDays(next, -1);
}

export async function teacherAttendanceReport(
  actor: Principal,
  reportMonth: string,
): Promise<TeacherAttendanceReport> {
  const start = `${reportMonth}-01`;
  const monthEnd = lastDayOfMonth(reportMonth);
  const end = monthEnd < localDate() ? monthEnd : localDate();
  const report: TeacherAttendanceReport = {
    month: reportMonth,
    timezone: TIMEZONE,
    rows: [],
  };
  if (start > end) return report;
  await generateSessions(actor, start, end);
  const scope = await sessionScope(actor);
  const period = { $gte: start, $lte: end };
  const sessions = await LessonSession.find({
    ...scope,
    lessonDate: period,
    status: { $ne: "cancelled" },
  })
    .select("teacherId")
    .limit(20001);
  if (sessions.length > 20000)
    throw new AppError(422, "REPORT_LIMIT", "Hisobot juda katta.");
  const [records, covered] = await Promise.all([
    TeacherAttendance.find({
      tenantId: scope.tenantId,
      sessionId: { $in: sessions.map((s) => s._id) },
    }).select("sessionId status lateMinutes"),
    // Lessons taught for colleagues: the substitute's own credit.
    TeacherAttendance.find({
      tenantId: scope.tenantId,
      lessonDate: period,
      status: "substituted",
      ...(actor.role === "teacher"
        ? { substituteTeacherId: actor.userId }
        : "groupId" in scope
          ? { groupId: scope.groupId }
          : {}),
    }).select("sessionId substituteTeacherId"),
  ]);
  const live = new Set(sessions.map((s) => s.id as string));
  const byTeacher = new Map<string, TeacherAttendanceReportRow>();
  const row = (id: string) => {
    let r = byTeacher.get(id);
    if (!r) {
      r = {
        teacherId: id,
        teacherName: "",
        lessons: 0,
        conducted: 0,
        late: 0,
        absent: 0,
        substituted: 0,
        unmarked: 0,
        coveredForOthers: 0,
        lateMinutes: 0,
        presencePercentage: null,
      };
      byTeacher.set(id, r);
    }
    return r;
  };
  const recordBySession = new Map(
    records.map((r) => [r.sessionId.toString(), r]),
  );
  for (const s of sessions) {
    const r = row(s.teacherId.toString());
    const record = recordBySession.get(s.id as string);
    r.lessons++;
    if (!record) r.unmarked++;
    else {
      r[record.status]++;
      r.lateMinutes += record.lateMinutes;
    }
  }
  for (const c of covered)
    if (c.substituteTeacherId && live.has(c.sessionId.toString()))
      row(c.substituteTeacherId.toString()).coveredForOthers++;
  if (actor.role === "teacher")
    for (const id of [...byTeacher.keys()])
      if (id !== actor.userId.toString()) byTeacher.delete(id);
  const people = await names(
    scope.tenantId,
    [...byTeacher.keys()].map((id) => new mongoose.Types.ObjectId(id)),
  );
  report.rows = [...byTeacher.values()]
    .map((r) => {
      const marked = r.lessons - r.unmarked;
      return {
        ...r,
        teacherName: people.get(r.teacherId) ?? "O‘qituvchi",
        presencePercentage: marked
          ? Math.round(((r.conducted + r.late) / marked) * 1000) / 10
          : null,
      };
    })
    .sort((a, b) => a.teacherName.localeCompare(b.teacherName, "uz"));
  return report;
}

teacherAttendanceRouter.get("/report", async (req, res) => {
  const q = z
    .object({ month: month.default(() => localDate().slice(0, 7)) })
    .strict()
    .parse(req.query);
  res.json(await teacherAttendanceReport(principal(req), q.month));
});
