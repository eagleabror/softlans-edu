import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import type {
  ExamDetailView,
  ExamListView,
  ExamResultRow,
  ExamStats,
  ExamView,
  StudentExamItem,
  StudentExamsView,
} from "@softlans/contracts";
import { Student } from "../core/models.js";
import { Group, Membership } from "../groups/group-models.js";
import {
  principal,
  requireRoles,
  tenantScope,
  type Principal,
} from "../auth/security.js";
import { AppError } from "../core/errors.js";
import {
  accessibleGroup,
  activeRoster,
  groupScope,
  studentName,
  teachingGroups,
} from "../groups/teaching-access.js";
import {
  Exam,
  ExamResult,
  type ExamDoc,
  type ExamResultDoc,
} from "./exam-models.js";

const PAGE_SIZE = 20;
const objectId = z.string().regex(/^[a-f\d]{24}$/i);
const missing = () => new AppError(404, "NOT_FOUND", "Imtihon topilmadi.");
const fields = {
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000),
  examDate: z.iso
    .date()
    .refine(
      (d) => d >= "2000-01-01" && d <= "2199-12-31",
      "Sana 2000–2199-yillar oralig‘ida bo‘lsin.",
    ),
  startTime: z.union([
    z.literal(""),
    z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Vaqt SS:DD shaklida bo‘lsin."),
  ]),
  durationMinutes: z.number().int().min(1).max(1440).nullable(),
  sections: z
    .array(
      z
        .object({
          name: z.string().trim().min(1).max(80),
          maxScore: z.number().int().min(1).max(1000),
        })
        .strict(),
    )
    .min(1)
    .max(10),
  passPercent: z.number().min(0).max(100),
};
const createInput = z
  .object({
    groupId: objectId,
    ...fields,
    description: fields.description.default(""),
    startTime: fields.startTime.default(""),
    durationMinutes: fields.durationMinutes.default(null),
    passPercent: fields.passPercent.default(60),
  })
  .strict();
const updateInput = z
  .object({ ...fields, status: z.enum(["scheduled", "published", "archived"]) })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, "O‘zgarish yo‘q.");
const resultsInput = z
  .object({
    results: z
      .array(
        z
          .object({
            studentId: objectId,
            scores: z.array(z.number().int().min(0).max(1000).nullable()),
            absent: z.boolean().default(false),
            comment: z.string().trim().max(1000).default(""),
          })
          .strict(),
      )
      .min(1)
      .max(500),
  })
  .strict()
  .refine(
    (v) => new Set(v.results.map((r) => r.studentId)).size === v.results.length,
    "Takroriy o‘quvchi.",
  );

const maxTotal = (exam: Pick<ExamDoc, "sections">) =>
  exam.sections.reduce((s, x) => s + x.maxScore, 0);
const round = (v: number) => Math.round(v * 10) / 10;
/** Absent students fail; partly entered results have no percentage yet. */
export function summary(exam: ExamDoc, r: ExamResultDoc | undefined) {
  if (!r)
    return {
      scores: exam.sections.map(() => null),
      absent: false,
      comment: "",
      total: null,
      percent: null,
      passed: null,
    };
  const scores = exam.sections.map((_, i) => r.scores[i] ?? null);
  if (r.absent)
    return {
      scores,
      absent: true,
      comment: r.comment,
      total: null,
      percent: null,
      passed: false,
    };
  const entered = scores.filter((s): s is number => s !== null);
  const total = entered.length ? entered.reduce((a, b) => a + b, 0) : null;
  const complete = entered.length === scores.length;
  const pct = complete ? round(((total ?? 0) / maxTotal(exam)) * 100) : null;
  return {
    scores,
    absent: false,
    comment: r.comment,
    total,
    percent: pct,
    passed: pct === null ? null : pct >= exam.passPercent,
  };
}
function stats(rows: ReturnType<typeof summary>[]): ExamStats {
  const done = rows.filter((r) => r.percent !== null).map((r) => r.percent!);
  return {
    entered: done.length,
    absent: rows.filter((r) => r.absent).length,
    passed: rows.filter((r) => r.passed === true).length,
    averagePercent: done.length
      ? round(done.reduce((a, b) => a + b, 0) / done.length)
      : null,
    highestPercent: done.length ? Math.max(...done) : null,
  };
}
async function views(rows: ExamDoc[]): Promise<ExamView[]> {
  if (!rows.length) return [];
  const tenantId = rows[0]!.tenantId;
  const [groups, counts] = await Promise.all([
    Group.find({
      tenantId,
      _id: { $in: [...new Set(rows.map((e) => e.groupId.toString()))] },
    }).select("name activeMemberCount"),
    ExamResult.aggregate<{ _id: mongoose.Types.ObjectId; n: number }>([
      { $match: { tenantId, examId: { $in: rows.map((e) => e._id) } } },
      { $group: { _id: "$examId", n: { $sum: 1 } } },
    ]),
  ]);
  return rows.map((e) => {
    const group = groups.find((g) => g._id.equals(e.groupId));
    return {
      id: e.id as string,
      groupId: e.groupId.toString(),
      groupName: group?.name ?? "—",
      title: e.title,
      description: e.description,
      examDate: e.examDate,
      startTime: e.startTime,
      durationMinutes: e.durationMinutes ?? null,
      sections: e.sections.map((s) => ({ name: s.name, maxScore: s.maxScore })),
      passPercent: e.passPercent,
      status: e.status,
      maxTotal: maxTotal(e),
      createdAt: e.get("createdAt").toISOString(),
      publishedAt: e.publishedAt?.toISOString() ?? null,
      rosterCount: group?.activeMemberCount ?? 0,
      resultCount: counts.find((c) => c._id.equals(e._id))?.n ?? 0,
    };
  });
}
async function accessibleExam(actor: Principal, id: string) {
  if (!mongoose.isObjectIdOrHexString(id)) throw missing();
  const exam = await Exam.findOne({ ...tenantScope(actor), _id: id });
  if (!exam) throw missing();
  // A teacher who no longer teaches the group gets the same 404 as a foreign id.
  if (!(await Group.exists({ ...groupScope(actor), _id: exam.groupId })))
    throw missing();
  return exam;
}

export const examsRouter = Router();
examsRouter.use(requireRoles("business_owner", "admin", "teacher"));

examsRouter.get("/groups", async (req, res) => {
  z.object({}).strict().parse(req.query);
  res.json({ groups: await teachingGroups(principal(req)) });
});

examsRouter.get("/", async (req, res) => {
  const q = z
    .object({
      groupId: objectId.optional(),
      status: z.enum(["scheduled", "published", "archived"]).optional(),
      page: z.coerce.number().int().min(1).max(10000).default(1),
    })
    .strict()
    .parse(req.query);
  const actor = principal(req);
  const groupIds = q.groupId
    ? [(await accessibleGroup(actor, q.groupId))._id]
    : (await Group.find(groupScope(actor)).select("_id")).map((g) => g._id);
  const filter = {
    ...tenantScope(actor),
    groupId: { $in: groupIds },
    status: q.status ?? { $ne: "archived" as const },
  };
  const [rows, total] = await Promise.all([
    Exam.find(filter)
      .sort({ examDate: -1, _id: -1 })
      .skip((q.page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE),
    Exam.countDocuments(filter),
  ]);
  res.json({
    exams: await views(rows),
    total,
    page: q.page,
    pageSize: PAGE_SIZE,
  } satisfies ExamListView);
});

examsRouter.post("/", async (req, res) => {
  const input = createInput.parse(req.body);
  const actor = principal(req);
  const group = await accessibleGroup(actor, input.groupId);
  if (group.status === "archived")
    throw new AppError(
      409,
      "GROUP_ARCHIVED",
      "Arxivlangan guruhga imtihon belgilab bo‘lmaydi.",
    );
  const exam = await Exam.create({
    ...input,
    tenantId: group.tenantId,
    groupId: group._id,
    createdBy: actor.userId,
  });
  res.status(201).json({ exam: (await views([exam]))[0] });
});

examsRouter.get("/:id", async (req, res) => {
  const exam = await accessibleExam(principal(req), req.params.id);
  const [roster, results] = await Promise.all([
    activeRoster(exam.tenantId, exam.groupId),
    ExamResult.find({ tenantId: exam.tenantId, examId: exam._id }),
  ]);
  const members = new Set(roster.map(String));
  const students = await Student.find({
    tenantId: exam.tenantId,
    _id: {
      $in: [
        ...new Set([...members, ...results.map((r) => r.studentId.toString())]),
      ],
    },
  })
    .sort({ lastName: 1, firstName: 1, _id: 1 })
    .select("firstName lastName");
  const rows = students.map((s): ExamResultRow => ({
    studentId: s.id as string,
    name: studentName(s),
    member: members.has(s.id as string),
    ...summary(
      exam,
      results.find((r) => r.studentId.equals(s._id)),
    ),
  }));
  res.json({
    exam: (await views([exam]))[0]!,
    students: rows,
    stats: stats(rows),
  } satisfies ExamDetailView);
});

examsRouter.patch("/:id", async (req, res) => {
  const input = updateInput.parse(req.body);
  const exam = await accessibleExam(principal(req), req.params.id);
  if (input.sections) {
    const results = await ExamResult.find({
      tenantId: exam.tenantId,
      examId: exam._id,
    }).select("scores");
    if (results.length && input.sections.length !== exam.sections.length)
      throw new AppError(
        409,
        "RESULTS_EXIST",
        "Natijalar kiritilgan, bo‘limlar sonini o‘zgartirib bo‘lmaydi.",
      );
    if (
      results.some((r) =>
        input.sections!.some((s, i) => (r.scores[i] ?? 0) > s.maxScore),
      )
    )
      throw new AppError(
        409,
        "SCORE_ABOVE_MAX",
        "Kiritilgan ballar yangi maksimal balldan yuqori.",
      );
  }
  if (input.status === "published" && exam.status !== "published")
    exam.publishedAt = new Date();
  if (input.status && input.status !== "published") exam.publishedAt = null;
  exam.set(input);
  await exam.save();
  res.json({ exam: (await views([exam]))[0] });
});

examsRouter.put("/:id/results", async (req, res) => {
  const input = resultsInput.parse(req.body);
  const actor = principal(req);
  const exam = await accessibleExam(actor, req.params.id);
  if (exam.status === "archived")
    throw new AppError(
      409,
      "EXAM_ARCHIVED",
      "Arxivlangan imtihon natijalarini o‘zgartirib bo‘lmaydi.",
    );
  for (const r of input.results) {
    if (r.scores.length !== exam.sections.length)
      throw new AppError(
        400,
        "SECTIONS_MISMATCH",
        "Har bir bo‘lim uchun ball kiriting.",
      );
    const over = r.scores.findIndex(
      (s, i) => s !== null && s > exam.sections[i]!.maxScore,
    );
    if (over >= 0)
      throw new AppError(
        400,
        "SCORE_ABOVE_MAX",
        `“${exam.sections[over]!.name}” bo‘limi uchun ball ${exam.sections[over]!.maxScore} dan oshmasin.`,
      );
  }
  const [roster, existing] = await Promise.all([
    activeRoster(exam.tenantId, exam.groupId),
    ExamResult.find({
      tenantId: exam.tenantId,
      examId: exam._id,
      studentId: { $in: input.results.map((r) => r.studentId) },
    }).select("studentId"),
  ]);
  const allowed = new Set([
    ...roster.map(String),
    ...existing.map((r) => r.studentId.toString()),
  ]);
  if (input.results.some((r) => !allowed.has(r.studentId)))
    throw new AppError(
      400,
      "STUDENT_NOT_IN_GROUP",
      "O‘quvchi bu guruhda emas.",
    );
  const now = new Date();
  for (const r of input.results) {
    const key = {
      tenantId: exam.tenantId,
      examId: exam._id,
      studentId: new mongoose.Types.ObjectId(r.studentId),
    };
    const scores = r.absent ? r.scores.map(() => null) : r.scores;
    // An emptied row removes the result instead of storing a blank one.
    if (!r.absent && !r.comment && scores.every((s) => s === null)) {
      await ExamResult.deleteOne(key);
      continue;
    }
    await ExamResult.findOneAndUpdate(
      key,
      {
        $set: {
          scores,
          absent: r.absent,
          comment: r.comment,
          enteredBy: actor.userId,
          enteredAt: now,
        },
        $setOnInsert: { groupId: exam.groupId },
      },
      { upsert: true, runValidators: true },
    );
  }
  res.status(204).end();
});

/** Students see exams of their groups; results only after publication. */
export const studentExamsRouter = Router();
studentExamsRouter.use(requireRoles("student"));
studentExamsRouter.get("/", async (req, res) => {
  const q = z
    .object({ page: z.coerce.number().int().min(1).max(10000).default(1) })
    .strict()
    .parse(req.query);
  const actor = principal(req);
  if (!actor.user.studentId)
    throw new AppError(404, "NOT_FOUND", "O‘quvchi topilmadi.");
  const scope = { ...tenantScope(actor), studentId: actor.user.studentId };
  const [members, own] = await Promise.all([
    Membership.find({ ...scope, status: "active" }).select("groupId"),
    ExamResult.find(scope),
  ]);
  const filter = {
    tenantId: scope.tenantId,
    status: {
      $in: ["scheduled", "published"] as ("scheduled" | "published")[],
    },
    $or: [
      { groupId: { $in: members.map((m) => m.groupId) } },
      { _id: { $in: own.map((r) => r.examId) } },
    ],
  };
  const [rows, total] = await Promise.all([
    Exam.find(filter)
      .sort({ examDate: -1, _id: -1 })
      .skip((q.page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE),
    Exam.countDocuments(filter),
  ]);
  const groups = await Group.find({
    tenantId: scope.tenantId,
    _id: { $in: rows.map((e) => e.groupId) },
  }).select("name");
  res.json({
    exams: rows.map((e): StudentExamItem => {
      const mine = own.find((r) => r.examId.equals(e._id));
      return {
        id: e.id as string,
        groupName: groups.find((g) => g._id.equals(e.groupId))?.name ?? "—",
        title: e.title,
        description: e.description,
        examDate: e.examDate,
        startTime: e.startTime,
        durationMinutes: e.durationMinutes ?? null,
        sections: e.sections.map((s) => ({
          name: s.name,
          maxScore: s.maxScore,
        })),
        maxTotal: maxTotal(e),
        passPercent: e.passPercent,
        result: e.status === "published" && mine ? summary(e, mine) : null,
      };
    }),
    total,
    page: q.page,
    pageSize: PAGE_SIZE,
  } satisfies StudentExamsView);
});
