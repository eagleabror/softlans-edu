import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import type {
  GradebookView,
  HomeworkDetailView,
  HomeworkListView,
  HomeworkStudentRow,
  HomeworkView,
  StudentHomeworkItem,
  StudentHomeworkView,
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
import { localDate } from "../schedules/schedule-time.js";
import {
  Homework,
  HomeworkSubmission,
  type HomeworkDoc,
  type SubmissionDoc,
} from "./homework-models.js";

const PAGE_SIZE = 20;
const objectId = z.string().regex(/^[a-f\d]{24}$/i);
const date = z.iso
  .date()
  .refine(
    (d) => d >= "2000-01-01" && d <= "2199-12-31",
    "Sana 2000–2199-yillar oralig‘ida bo‘lsin.",
  );
const missing = () => new AppError(404, "NOT_FOUND", "Uy vazifasi topilmadi.");
const groupMissing = () => new AppError(404, "NOT_FOUND", "Guruh topilmadi.");
const homeworkFields = {
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(5000),
  dueDate: date,
  maxScore: z.number().int().min(1).max(1000),
};
const createInput = z
  .object({
    groupId: objectId,
    ...homeworkFields,
    description: homeworkFields.description.default(""),
  })
  .strict();
const updateInput = z
  .object({
    ...homeworkFields,
    status: z.enum(["active", "archived"]),
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, "O‘zgarish yo‘q.");
const gradesInput = z
  .object({
    grades: z
      .array(
        z
          .object({
            studentId: objectId,
            score: z.number().int().min(0).max(1000).nullable(),
            feedback: z.string().trim().max(2000).default(""),
          })
          .strict(),
      )
      .min(1)
      .max(500),
  })
  .strict()
  .refine(
    (v) => new Set(v.grades.map((g) => g.studentId)).size === v.grades.length,
    "Takroriy o‘quvchi.",
  );

const percent = (pairs: { score: number; max: number }[]) =>
  pairs.length
    ? Math.round(
        (pairs.reduce((s, p) => s + p.score / p.max, 0) / pairs.length) * 1000,
      ) / 10
    : null;
const studentName = (s: { firstName: string; lastName: string }) =>
  `${s.firstName} ${s.lastName}`;

/** Owners and admins see every group of the center; teachers only their own. */
function groupScope(actor: Principal) {
  return {
    ...tenantScope(actor),
    ...(actor.role === "teacher" ? { teacherId: actor.userId } : {}),
  };
}
async function accessibleGroup(actor: Principal, groupId: string) {
  const group = await Group.findOne({ ...groupScope(actor), _id: groupId });
  if (!group) throw groupMissing();
  return group;
}
async function accessibleHomework(actor: Principal, id: string) {
  if (!mongoose.isObjectIdOrHexString(id)) throw missing();
  const homework = await Homework.findOne({ ...tenantScope(actor), _id: id });
  if (!homework) throw missing();
  // Teachers lose access with the group; report the same 404 as a foreign id.
  if (!(await Group.exists({ ...groupScope(actor), _id: homework.groupId })))
    throw missing();
  return homework;
}
async function activeRoster(
  tenantId: mongoose.Types.ObjectId,
  groupId: mongoose.Types.ObjectId,
) {
  const members = await Membership.find({
    tenantId,
    groupId,
    status: "active",
  }).select("studentId");
  return members.map((m) => m.studentId);
}
async function views(rows: HomeworkDoc[]): Promise<HomeworkView[]> {
  if (!rows.length) return [];
  const tenantId = rows[0]!.tenantId;
  const [groups, counts] = await Promise.all([
    Group.find({
      tenantId,
      _id: { $in: [...new Set(rows.map((h) => h.groupId.toString()))] },
    }).select("name activeMemberCount"),
    HomeworkSubmission.aggregate<{
      _id: mongoose.Types.ObjectId;
      submitted: number;
      graded: number;
    }>([
      { $match: { tenantId, homeworkId: { $in: rows.map((h) => h._id) } } },
      {
        $group: {
          _id: "$homeworkId",
          submitted: {
            $sum: { $cond: [{ $ne: ["$submittedAt", null] }, 1, 0] },
          },
          graded: { $sum: { $cond: [{ $ne: ["$score", null] }, 1, 0] } },
        },
      },
    ]),
  ]);
  return rows.map((h) => {
    const group = groups.find((g) => g._id.equals(h.groupId));
    const count = counts.find((c) => c._id.equals(h._id));
    return {
      id: h.id as string,
      groupId: h.groupId.toString(),
      groupName: group?.name ?? "—",
      title: h.title,
      description: h.description,
      dueDate: h.dueDate,
      maxScore: h.maxScore,
      status: h.status,
      createdAt: h.get("createdAt").toISOString(),
      rosterCount: group?.activeMemberCount ?? 0,
      submittedCount: count?.submitted ?? 0,
      gradedCount: count?.graded ?? 0,
    };
  });
}
const submissionFields = (s: SubmissionDoc | undefined) => ({
  answer: s?.answer ?? "",
  submittedAt: s?.submittedAt?.toISOString() ?? null,
  late: s?.late ?? false,
  score: s?.score ?? null,
  feedback: s?.feedback ?? "",
  gradedAt: s?.gradedAt?.toISOString() ?? null,
});

export const homeworkRouter = Router();
homeworkRouter.use(requireRoles("business_owner", "admin", "teacher"));

homeworkRouter.get("/groups", async (req, res) => {
  z.object({}).strict().parse(req.query);
  const groups = await Group.find({
    ...groupScope(principal(req)),
    status: { $ne: "archived" },
  })
    .sort({ name: 1, _id: 1 })
    .select("name courseName");
  res.json({
    groups: groups.map((g) => ({
      id: g.id as string,
      name: g.name,
      courseName: g.courseName,
    })),
  });
});

homeworkRouter.get("/gradebook", async (req, res) => {
  const q = z.object({ groupId: objectId }).strict().parse(req.query);
  const actor = principal(req);
  const group = await accessibleGroup(actor, q.groupId);
  const homework = await Homework.find({
    tenantId: group.tenantId,
    groupId: group._id,
    status: "active",
  })
    .sort({ dueDate: 1, _id: 1 })
    .limit(200);
  const submissions = await HomeworkSubmission.find({
    tenantId: group.tenantId,
    homeworkId: { $in: homework.map((h) => h._id) },
    score: { $ne: null },
  }).select("homeworkId studentId score");
  const roster = await activeRoster(group.tenantId, group._id);
  const ids = [
    ...new Set([
      ...roster.map(String),
      ...submissions.map((s) => s.studentId.toString()),
    ]),
  ];
  const students = await Student.find({
    tenantId: group.tenantId,
    _id: { $in: ids },
  })
    .sort({ lastName: 1, firstName: 1, _id: 1 })
    .select("firstName lastName");
  res.json({
    groupId: group.id as string,
    groupName: group.name,
    homework: homework.map((h) => ({
      id: h.id as string,
      title: h.title,
      dueDate: h.dueDate,
      maxScore: h.maxScore,
    })),
    students: students.map((s) => {
      const scores = homework.map(
        (h) =>
          submissions.find(
            (x) => x.homeworkId.equals(h._id) && x.studentId.equals(s._id),
          )?.score ?? null,
      );
      return {
        studentId: s.id as string,
        name: studentName(s),
        scores,
        averagePercent: percent(
          scores.flatMap((score, i) =>
            score === null ? [] : [{ score, max: homework[i]!.maxScore }],
          ),
        ),
      };
    }),
  } satisfies GradebookView);
});

homeworkRouter.get("/", async (req, res) => {
  const q = z
    .object({
      groupId: objectId.optional(),
      status: z.enum(["active", "archived"]).default("active"),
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
    status: q.status,
  };
  const [rows, total] = await Promise.all([
    Homework.find(filter)
      .sort({ dueDate: -1, _id: -1 })
      .skip((q.page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE),
    Homework.countDocuments(filter),
  ]);
  res.json({
    homework: await views(rows),
    total,
    page: q.page,
    pageSize: PAGE_SIZE,
  } satisfies HomeworkListView);
});

homeworkRouter.post("/", async (req, res) => {
  const input = createInput.parse(req.body);
  const actor = principal(req);
  const group = await accessibleGroup(actor, input.groupId);
  if (group.status === "archived")
    throw new AppError(
      409,
      "GROUP_ARCHIVED",
      "Arxivlangan guruhga vazifa berib bo‘lmaydi.",
    );
  const homework = await Homework.create({
    ...input,
    tenantId: group.tenantId,
    groupId: group._id,
    createdBy: actor.userId,
  });
  res.status(201).json({ homework: (await views([homework]))[0] });
});

homeworkRouter.get("/:id", async (req, res) => {
  const actor = principal(req);
  const homework = await accessibleHomework(actor, req.params.id);
  const [roster, submissions] = await Promise.all([
    activeRoster(homework.tenantId, homework.groupId),
    HomeworkSubmission.find({
      tenantId: homework.tenantId,
      homeworkId: homework._id,
    }),
  ]);
  const members = new Set(roster.map(String));
  const students = await Student.find({
    tenantId: homework.tenantId,
    _id: {
      $in: [
        ...new Set([
          ...members,
          ...submissions.map((s) => s.studentId.toString()),
        ]),
      ],
    },
  })
    .sort({ lastName: 1, firstName: 1, _id: 1 })
    .select("firstName lastName");
  res.json({
    homework: (await views([homework]))[0]!,
    students: students.map((s): HomeworkStudentRow => ({
      studentId: s.id as string,
      name: studentName(s),
      member: members.has(s.id as string),
      ...submissionFields(submissions.find((x) => x.studentId.equals(s._id))),
    })),
  } satisfies HomeworkDetailView);
});

homeworkRouter.patch("/:id", async (req, res) => {
  const input = updateInput.parse(req.body);
  const actor = principal(req);
  const homework = await accessibleHomework(actor, req.params.id);
  if (
    input.maxScore !== undefined &&
    (await HomeworkSubmission.exists({
      tenantId: homework.tenantId,
      homeworkId: homework._id,
      score: { $gt: input.maxScore },
    }))
  )
    throw new AppError(
      409,
      "SCORE_ABOVE_MAX",
      "Qo‘yilgan baholar yangi maksimal balldan yuqori.",
    );
  homework.set(input);
  await homework.save();
  res.json({ homework: (await views([homework]))[0] });
});

homeworkRouter.put("/:id/grades", async (req, res) => {
  const input = gradesInput.parse(req.body);
  const actor = principal(req);
  const homework = await accessibleHomework(actor, req.params.id);
  if (homework.status === "archived")
    throw new AppError(
      409,
      "HOMEWORK_ARCHIVED",
      "Arxivlangan vazifani baholab bo‘lmaydi.",
    );
  const tooHigh = input.grades.find(
    (g) => g.score !== null && g.score > homework.maxScore,
  );
  if (tooHigh)
    throw new AppError(
      400,
      "SCORE_ABOVE_MAX",
      `Baho ${homework.maxScore} balldan oshmasin.`,
    );
  const [roster, existing] = await Promise.all([
    activeRoster(homework.tenantId, homework.groupId),
    HomeworkSubmission.find({
      tenantId: homework.tenantId,
      homeworkId: homework._id,
      studentId: { $in: input.grades.map((g) => g.studentId) },
    }).select("studentId"),
  ]);
  const allowed = new Set([
    ...roster.map(String),
    ...existing.map((s) => s.studentId.toString()),
  ]);
  if (input.grades.some((g) => !allowed.has(g.studentId)))
    throw new AppError(
      400,
      "STUDENT_NOT_IN_GROUP",
      "O‘quvchi bu guruhda emas.",
    );
  const now = new Date();
  for (const g of input.grades) {
    const known = existing.some((s) => s.studentId.toString() === g.studentId);
    // A blank grade for a student without work needs no record.
    if (!known && g.score === null && !g.feedback) continue;
    await HomeworkSubmission.findOneAndUpdate(
      {
        tenantId: homework.tenantId,
        homeworkId: homework._id,
        studentId: g.studentId,
      },
      {
        $set: {
          score: g.score,
          feedback: g.feedback,
          gradedBy: g.score === null ? null : actor.userId,
          gradedAt: g.score === null ? null : now,
        },
        $setOnInsert: { groupId: homework.groupId },
      },
      { upsert: true, runValidators: true },
    );
  }
  res.status(204).end();
});

/** Student-facing routes: each student only sees work of their own groups. */
export const studentHomeworkRouter = Router();
studentHomeworkRouter.use(requireRoles("student"));
function studentScope(req: Express.Request) {
  const actor = principal(req);
  if (!actor.user.studentId)
    throw new AppError(404, "NOT_FOUND", "O‘quvchi topilmadi.");
  return { ...tenantScope(actor), studentId: actor.user.studentId };
}
studentHomeworkRouter.get("/", async (req, res) => {
  const q = z
    .object({ page: z.coerce.number().int().min(1).max(10000).default(1) })
    .strict()
    .parse(req.query);
  const scope = studentScope(req);
  const [members, own] = await Promise.all([
    Membership.find({ ...scope, status: "active" }).select("groupId"),
    HomeworkSubmission.find(scope),
  ]);
  const filter = {
    tenantId: scope.tenantId,
    status: "active" as const,
    $or: [
      { groupId: { $in: members.map((m) => m.groupId) } },
      { _id: { $in: own.map((s) => s.homeworkId) } },
    ],
  };
  const [rows, total, graded] = await Promise.all([
    Homework.find(filter)
      .sort({ dueDate: -1, _id: -1 })
      .skip((q.page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE),
    Homework.countDocuments(filter),
    Homework.find({
      tenantId: scope.tenantId,
      status: "active",
      _id: {
        $in: own.filter((s) => s.score !== null).map((s) => s.homeworkId),
      },
    }).select("maxScore"),
  ]);
  const groups = await Group.find({
    tenantId: scope.tenantId,
    _id: { $in: rows.map((h) => h.groupId) },
  }).select("name");
  res.json({
    homework: rows.map((h): StudentHomeworkItem => ({
      id: h.id as string,
      groupName: groups.find((g) => g._id.equals(h.groupId))?.name ?? "—",
      title: h.title,
      description: h.description,
      dueDate: h.dueDate,
      maxScore: h.maxScore,
      ...submissionFields(own.find((s) => s.homeworkId.equals(h._id))),
    })),
    total,
    page: q.page,
    pageSize: PAGE_SIZE,
    averagePercent: percent(
      graded.map((h) => ({
        score: own.find((s) => s.homeworkId.equals(h._id))!.score!,
        max: h.maxScore,
      })),
    ),
  } satisfies StudentHomeworkView);
});
studentHomeworkRouter.put("/:id/submission", async (req, res) => {
  const input = z
    .object({ answer: z.string().trim().min(1).max(5000) })
    .strict()
    .parse(req.body);
  const scope = studentScope(req);
  if (!mongoose.isObjectIdOrHexString(req.params.id)) throw missing();
  const homework = await Homework.findOne({
    tenantId: scope.tenantId,
    _id: req.params.id,
    status: "active",
  });
  if (
    !homework ||
    !(await Membership.exists({
      ...scope,
      groupId: homework.groupId,
      status: "active",
    }))
  )
    throw missing();
  const graded = () =>
    new AppError(
      409,
      "ALREADY_GRADED",
      "Vazifa baholangan, javobni o‘zgartirib bo‘lmaydi.",
    );
  const key = { ...scope, homeworkId: homework._id };
  if (await HomeworkSubmission.exists({ ...key, score: { $ne: null } }))
    throw graded();
  try {
    const saved = await HomeworkSubmission.findOneAndUpdate(
      { ...key, score: null },
      {
        $set: {
          answer: input.answer,
          submittedAt: new Date(),
          late: localDate() > homework.dueDate,
        },
        $setOnInsert: { groupId: homework.groupId },
      },
      { upsert: true, runValidators: true, returnDocument: "after" },
    );
    res.json({ submission: submissionFields(saved ?? undefined) });
  } catch (error) {
    // The teacher graded it between our check and the upsert.
    if ((error as { code?: number }).code === 11000) throw graded();
    throw error;
  }
});
