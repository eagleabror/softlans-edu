import { randomBytes } from "node:crypto";
import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import type { Response } from "express";
import type {
  CertificateBrandingView,
  CertificateFromExamResult,
  CertificateListView,
  CertificateView,
  PublicCertificateView,
} from "@softlans/contracts";
import type { Config } from "../core/config.js";
import { Student, Tenant } from "../core/models.js";
import { Group } from "../groups/group-models.js";
import {
  principal,
  requireRoles,
  tenantScope,
  type Principal,
} from "../auth/security.js";
import { AppError } from "../core/errors.js";
import { localDate } from "../schedules/schedule-time.js";
import { studentName } from "../groups/teaching-access.js";
import { Exam, ExamResult } from "../exams/exam-models.js";
import { summary } from "../exams/exams.js";
import {
  denyBranchManager,
  managedCondition,
  managedStudentCondition,
  managedStudentIds,
} from "../branches/branch-access.js";
import {
  Certificate,
  CertificateBranding,
  CertificateCounter,
  type CertificateDoc,
} from "./certificate-models.js";

const PAGE_SIZE = 20;
const objectId = z.string().regex(/^[a-f\d]{24}$/i);
const date = z.iso
  .date()
  .refine(
    (d) => d >= "2000-01-01" && d <= "2199-12-31",
    "Sana 2000–2199-yillar oralig‘ida bo‘lsin.",
  );
const title = z.string().trim().min(1).max(200);
const missing = () => new AppError(404, "NOT_FOUND", "Sertifikat topilmadi.");
const verifyCodePattern = /^[A-Za-z0-9_-]{22}$/;

const MAX_LOGO_BYTES = 200 * 1024;
const logoSignatures: Record<string, (b: Buffer) => boolean> = {
  "image/png": (b) =>
    b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  "image/jpeg": (b) => b.subarray(0, 3).equals(Buffer.from([255, 216, 255])),
  "image/webp": (b) =>
    b.subarray(0, 4).toString("latin1") === "RIFF" &&
    b.subarray(8, 12).toString("latin1") === "WEBP",
};
const invalidLogo = () =>
  new AppError(400, "INVALID_LOGO", "Logo PNG, JPG yoki WebP rasm bo‘lsin.");

/** Accepts a base64 data URL and checks the bytes really are the declared raster type. */
function parseLogo(dataUrl: string) {
  const m =
    /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(
      dataUrl,
    );
  if (!m) throw invalidLogo();
  const logo = Buffer.from(m[2]!, "base64");
  if (logo.length > MAX_LOGO_BYTES)
    throw new AppError(
      400,
      "LOGO_TOO_LARGE",
      "Logo hajmi 200 KB dan oshmasin.",
    );
  if (!logoSignatures[m[1]!]!(logo)) throw invalidLogo();
  return { logo, logoType: m[1]! };
}

/** Cache-busting stamp of the center logo, or null when none is set. */
async function logoStamp(tenantId: mongoose.Types.ObjectId) {
  const b = await CertificateBranding.findOne({ tenantId }).select("updatedAt");
  return b ? (b.get("updatedAt") as Date).getTime() : null;
}
const publicLogoUrl = (code: string, stamp: number | null) =>
  stamp === null ? null : `/api/public/certificates/${code}/logo?v=${stamp}`;

function sendLogo(
  res: Response,
  b: { logo: Buffer; logoType: string },
  cache: "public" | "private",
) {
  res
    .set({
      "Content-Type": b.logoType,
      "Content-Disposition": "inline",
      "Content-Security-Policy": "default-src 'none'",
      "Cache-Control": `${cache}, max-age=86400`,
    })
    .send(b.logo);
}

const view = (
  c: CertificateDoc,
  config: Config,
  stamp: number | null,
): CertificateView => ({
  id: c.id as string,
  number: c.number,
  studentId: c.studentId.toString(),
  studentName: c.studentName,
  centerName: c.centerName,
  groupId: c.groupId?.toString() ?? null,
  examId: c.examId?.toString() ?? null,
  title: c.title,
  courseName: c.courseName,
  scoreText: c.scoreText,
  issueDate: c.issueDate,
  status: c.status,
  revokedAt: c.revokedAt?.toISOString() ?? null,
  revokeReason: c.revokeReason,
  verifyCode: c.verifyCode,
  verifyUrl: `${config.APP_ORIGIN}/verify/${c.verifyCode}`,
  logoUrl: publicLogoUrl(c.verifyCode, stamp),
  createdAt: c.get("createdAt").toISOString(),
});

async function nextNumber(
  tenantId: mongoose.Types.ObjectId,
  issueDate: string,
) {
  const year = Number(issueDate.slice(0, 4));
  const counter = await CertificateCounter.findOneAndUpdate(
    { tenantId, year },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: "after" },
  );
  return `${year}-${String(counter!.seq).padStart(4, "0")}`;
}
async function issue(fields: {
  tenantId: mongoose.Types.ObjectId;
  studentId: mongoose.Types.ObjectId;
  issuedBy: mongoose.Types.ObjectId;
  groupId: mongoose.Types.ObjectId | null;
  examId: mongoose.Types.ObjectId | null;
  studentName: string;
  centerName: string;
  title: string;
  courseName: string;
  scoreText: string;
  issueDate: string;
}) {
  return Certificate.create({
    ...fields,
    number: await nextNumber(fields.tenantId, fields.issueDate),
    verifyCode: randomBytes(16).toString("base64url"),
  });
}
async function centerName(tenantId: mongoose.Types.ObjectId) {
  return (await Tenant.findById(tenantId).select("name"))?.name ?? "";
}

/** Branch managers reach only the certificates of the students they see. */
async function certificateScope(actor: Principal) {
  const ids = await managedStudentIds(actor);
  return { ...tenantScope(actor), ...(ids ? { studentId: { $in: ids } } : {}) };
}

export function certificatesRouter(config: Config) {
  const router = Router();
  router.use(requireRoles("business_owner", "admin"));

  router.get("/", async (req, res) => {
    const q = z
      .object({
        studentId: objectId.optional(),
        status: z.enum(["issued", "revoked"]).optional(),
        page: z.coerce.number().int().min(1).max(10000).default(1),
      })
      .strict()
      .parse(req.query);
    const scope = await certificateScope(principal(req));
    const filter = {
      ...scope,
      ...(q.studentId
        ? {
            $and: [
              { studentId: q.studentId },
              ...("studentId" in scope ? [{ studentId: scope.studentId }] : []),
            ],
          }
        : {}),
      ...(q.status ? { status: q.status } : {}),
    };
    const [rows, total, stamp] = await Promise.all([
      Certificate.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((q.page - 1) * PAGE_SIZE)
        .limit(PAGE_SIZE),
      Certificate.countDocuments(filter),
      logoStamp(filter.tenantId),
    ]);
    res.json({
      certificates: rows.map((c) => view(c, config, stamp)),
      total,
      page: q.page,
      pageSize: PAGE_SIZE,
    } satisfies CertificateListView);
  });

  router.post("/", async (req, res) => {
    const input = z
      .object({
        studentId: objectId,
        groupId: objectId.nullable().default(null),
        title,
        courseName: z.string().trim().max(120).default(""),
        scoreText: z.string().trim().max(60).default(""),
        issueDate: date.default(localDate),
      })
      .strict()
      .parse(req.body);
    const actor = principal(req);
    const scope = tenantScope(actor);
    const student = await Student.findOne({
      ...scope,
      ...(await managedStudentCondition(actor)),
      _id: input.studentId,
      status: { $ne: "archived" },
    }).select("firstName lastName");
    if (!student) throw new AppError(404, "NOT_FOUND", "O‘quvchi topilmadi.");
    const group = input.groupId
      ? await Group.findOne({
          ...scope,
          ...managedCondition(actor),
          _id: input.groupId,
        }).select("courseName")
      : null;
    if (input.groupId && !group)
      throw new AppError(404, "NOT_FOUND", "Guruh topilmadi.");
    const created = await issue({
      tenantId: scope.tenantId,
      studentId: student._id,
      issuedBy: actor.userId,
      groupId: group?._id ?? null,
      examId: null,
      studentName: studentName(student),
      centerName: await centerName(scope.tenantId),
      title: input.title,
      courseName: input.courseName || group?.courseName || "",
      scoreText: input.scoreText,
      issueDate: input.issueDate,
    });
    res.status(201).json({
      certificate: view(created, config, await logoStamp(scope.tenantId)),
    });
  });

  // Issues one certificate to every student who passed a published exam.
  router.post("/from-exam", async (req, res) => {
    const input = z
      .object({ examId: objectId, title, issueDate: date.default(localDate) })
      .strict()
      .parse(req.body);
    const actor = principal(req);
    const scope = tenantScope(actor);
    const exam = await Exam.findOne({ ...scope, _id: input.examId });
    if (
      !exam ||
      !(await Group.exists({
        ...scope,
        ...managedCondition(actor),
        _id: exam.groupId,
      }))
    )
      throw new AppError(404, "NOT_FOUND", "Imtihon topilmadi.");
    if (exam.status !== "published")
      throw new AppError(
        409,
        "EXAM_NOT_PUBLISHED",
        "Avval imtihon natijalarini e’lon qiling.",
      );
    const [results, group, existing, center] = await Promise.all([
      ExamResult.find({ ...scope, examId: exam._id }),
      Group.findOne({ ...scope, _id: exam.groupId }).select("courseName"),
      Certificate.find({ ...scope, examId: exam._id, status: "issued" }).select(
        "studentId",
      ),
      centerName(scope.tenantId),
    ]);
    const passed = results
      .map((r) => ({ r, s: summary(exam, r) }))
      .filter(({ s }) => s.passed === true)
      .filter(
        ({ r }) => !existing.some((c) => c.studentId.equals(r.studentId)),
      );
    const students = await Student.find({
      ...scope,
      _id: { $in: passed.map(({ r }) => r.studentId) },
      status: { $ne: "archived" },
    }).select("firstName lastName");
    let issued = 0;
    for (const { r, s } of passed) {
      const student = students.find((x) => x._id.equals(r.studentId));
      if (!student) continue;
      try {
        await issue({
          tenantId: scope.tenantId,
          studentId: student._id,
          issuedBy: actor.userId,
          groupId: exam.groupId,
          examId: exam._id,
          studentName: studentName(student),
          centerName: center,
          title: input.title,
          courseName: group?.courseName ?? "",
          scoreText: s.percent === null ? "" : `${s.percent}%`,
          issueDate: input.issueDate,
        });
        issued += 1;
      } catch (error) {
        // A concurrent request already issued this student's certificate.
        if ((error as { code?: number }).code !== 11000) throw error;
      }
    }
    res.status(201).json({
      issued,
      skipped:
        results.filter((r) => summary(exam, r).passed === true).length - issued,
    } satisfies CertificateFromExamResult);
  });

  const brandingView = (stamp: number | null): CertificateBrandingView => ({
    logoUrl:
      stamp === null ? null : `/api/certificates/branding/logo?v=${stamp}`,
  });
  router.get("/branding", async (req, res) => {
    res.json(
      brandingView(await logoStamp(tenantScope(principal(req)).tenantId)),
    );
  });
  router.get("/branding/logo", async (req, res) => {
    const b = await CertificateBranding.findOne(tenantScope(principal(req)));
    if (!b) throw new AppError(404, "NOT_FOUND", "Logo yuklanmagan.");
    sendLogo(res, b, "private");
  });
  // The logo is printed on every certificate of the center.
  router.put("/branding/logo", denyBranchManager, async (req, res) => {
    const input = z
      .object({ image: z.string().max(300_000) })
      .strict()
      .parse(req.body);
    const { tenantId } = tenantScope(principal(req));
    const b = await CertificateBranding.findOneAndUpdate(
      { tenantId },
      { $set: parseLogo(input.image) },
      { upsert: true, returnDocument: "after", runValidators: true },
    );
    res.json(brandingView((b!.get("updatedAt") as Date).getTime()));
  });
  router.delete("/branding/logo", denyBranchManager, async (req, res) => {
    await CertificateBranding.deleteOne(tenantScope(principal(req)));
    res.json(brandingView(null));
  });

  router.get("/:id", async (req, res) => {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) throw missing();
    const c = await Certificate.findOne({
      ...(await certificateScope(principal(req))),
      _id: req.params.id,
    });
    if (!c) throw missing();
    res.json({ certificate: view(c, config, await logoStamp(c.tenantId)) });
  });

  router.post("/:id/revoke", async (req, res) => {
    const input = z
      .object({ reason: z.string().trim().min(1).max(500) })
      .strict()
      .parse(req.body);
    if (!mongoose.isObjectIdOrHexString(req.params.id)) throw missing();
    const c = await Certificate.findOneAndUpdate(
      {
        ...(await certificateScope(principal(req))),
        _id: req.params.id,
        status: "issued",
      },
      {
        $set: {
          status: "revoked",
          revokedAt: new Date(),
          revokeReason: input.reason,
        },
      },
      { returnDocument: "after", runValidators: true },
    );
    if (!c)
      throw new AppError(
        409,
        "NOT_REVOCABLE",
        "Sertifikat topilmadi yoki allaqachon bekor qilingan.",
      );
    res.json({ certificate: view(c, config, await logoStamp(c.tenantId)) });
  });
  return router;
}

/** A student sees only their own valid certificates. */
export function studentCertificatesRouter(config: Config) {
  const router = Router();
  router.use(requireRoles("student"));
  router.get("/", async (req, res) => {
    z.object({}).strict().parse(req.query);
    const actor = principal(req);
    if (!actor.user.studentId)
      throw new AppError(404, "NOT_FOUND", "O‘quvchi topilmadi.");
    const scope = tenantScope(actor);
    const [rows, stamp] = await Promise.all([
      Certificate.find({
        ...scope,
        studentId: actor.user.studentId,
        status: "issued",
      })
        .sort({ issueDate: -1, _id: -1 })
        .limit(200),
      logoStamp(scope.tenantId),
    ]);
    res.json({ certificates: rows.map((c) => view(c, config, stamp)) });
  });
  return router;
}

/** Unauthenticated lookup by the unguessable code printed on the certificate. */
export const publicCertificateRouter = Router();
publicCertificateRouter.get("/:code", async (req, res) => {
  if (!verifyCodePattern.test(req.params.code)) throw missing();
  const c = await Certificate.findOne({ verifyCode: req.params.code });
  if (!c) throw missing();
  res.json({
    number: c.number,
    studentName: c.studentName,
    centerName: c.centerName,
    title: c.title,
    courseName: c.courseName,
    scoreText: c.scoreText,
    issueDate: c.issueDate,
    status: c.status,
    revokedAt: c.revokedAt?.toISOString() ?? null,
    logoUrl: publicLogoUrl(c.verifyCode, await logoStamp(c.tenantId)),
  } satisfies PublicCertificateView);
});
publicCertificateRouter.get("/:code/logo", async (req, res) => {
  if (!verifyCodePattern.test(req.params.code)) throw missing();
  const c = await Certificate.findOne({ verifyCode: req.params.code }).select(
    "tenantId",
  );
  const b = c && (await CertificateBranding.findOne({ tenantId: c.tenantId }));
  if (!b) throw new AppError(404, "NOT_FOUND", "Logo topilmadi.");
  sendLogo(res, b, "public");
});
