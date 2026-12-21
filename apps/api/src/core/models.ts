import { TuitionRun } from "../billing/tuition-run-model.js";
import {
  PayrollRun,
  PayrollRunItem,
  PayrollAttempt,
} from "../payroll/payroll-automation-models.js";
import { cashModels } from "../cash/cash-models.js";
import { securityModels } from "../auth/security-models.js";
import { onboardingSchema } from "../saas/onboarding-model.js";
import { leadModels } from "../leads/lead-models.js";
import { PlatformAudit } from "../saas/super-admin-models.js";
import {
  StudentImportLog,
  StudentImportSession,
} from "../students/import-models.js";
import { DailyReportSettings } from "../attendance/daily-report-models.js";
import { notificationModels } from "../notifications/notification-models.js";
import { telegramModels } from "../notifications/telegram-models.js";
import {
  SalaryRule,
  Payroll,
  SalaryPayout,
  SalaryPayoutReversal,
  PayrollAudit,
} from "../payroll/payroll-models.js";
import {
  LessonSession,
  AttendanceRecord,
} from "../attendance/attendance-models.js";
import {
  Charge,
  Payment,
  PaymentReversal,
  ChargeAdjustment,
} from "../billing/billing-models.js";
import mongoose, { Schema, type InferSchemaType } from "mongoose";
import { saasModels } from "../saas/saas-models.js";
import { paymentModels } from "../payments/payment-models.js";
import { tuitionPaymentModels } from "../payments/tuition-models.js";
import { homeworkModels } from "../homework/homework-models.js";
import { examModels } from "../exams/exam-models.js";
import { certificateModels } from "../certificates/certificate-models.js";
import { discountModels } from "../discounts/discount-models.js";
import { branchModels, branchRef } from "../branches/branch-models.js";
import { SaasReminder } from "../saas/saas-reminders-models.js";
import { ensureSaasDefaults } from "../saas/saas-service.js";
import { Classroom, Schedule } from "../schedules/schedule-models.js";
import { Group, Membership } from "../groups/group-models.js";
import {
  leaveReasons,
  normalizeName,
  normalizePhone,
} from "../students/student-validation.js";

const tenantSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    phone: {
      type: String,
      trim: true,
      maxlength: 16,
      match: /^\+?\d{7,15}$|^$/,
    },
    address: { type: String, trim: true, maxlength: 300 },
    onboarding: { type: onboardingSchema, default: undefined },
    passwordSecurityRevision: { type: Number, default: 0, select: false },
    billingRevision: { type: Number, default: 0, select: false },
    subscriptionRevision: { type: Number, default: 0, select: false },
    schedulingRevision: { type: Number, default: 0, select: false },
    active: { type: Boolean, default: true, required: true },
    statusRevision: { type: Number, default: 0, min: 0, select: false },
  },
  { timestamps: true, strict: "throw" },
);
tenantSchema.index({ createdAt: -1, _id: -1 });
tenantSchema.index({ active: 1, createdAt: -1, _id: -1 });

const userSchema = new Schema(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      default: null,
      index: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    // Globally unique email makes login unambiguous without a client tenant identifier.
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    passwordHash: { type: String, required: true, select: false },
    role: {
      type: String,
      enum: ["super_admin", "business_owner", "admin", "teacher", "student"],
      required: true,
    },
    studentId: { type: Schema.Types.ObjectId, ref: "Student", immutable: true },
    // Staff home branch. An admin with a branch is a branch manager.
    branchId: branchRef,
    active: { type: Boolean, required: true, default: true },
    // Embedded reset state makes consumption + password/session update a single CAS.
    // No TTL index on User: expiration is checked explicitly and must never delete accounts.
    passwordResetHash: { type: String, select: false },
    passwordResetExpiresAt: { type: Date, select: false },
    passwordResetRequestedAt: { type: Date, select: false },
    mfaEnabled: { type: Boolean, default: false, select: false },
    mfaSecret: { type: String, select: false },
    mfaPendingSecret: { type: String, select: false },
    mfaPendingExpiresAt: { type: Date, select: false },
    mfaLastStep: { type: Number, default: -1, select: false },
    mfaRecoveryHashes: { type: [String], default: [], select: false },
    mfaRevision: { type: Number, default: 0, select: false },
    mfaAttemptCount: { type: Number, default: 0, select: false },
    mfaWindowStart: { type: Date, select: false },
    securityRevision: { type: Number, default: 0, select: false },
    sessionVersion: { type: Number, required: true, default: 0, select: false },
  },
  { timestamps: true, strict: "throw" },
);
userSchema.index({ passwordResetHash: 1 }, { sparse: true });
userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ tenantId: 1, role: 1 });
userSchema.index({ tenantId: 1, branchId: 1, role: 1 });
userSchema.index(
  { tenantId: 1, studentId: 1 },
  {
    unique: true,
    partialFilterExpression: { role: "student" },
  },
);
userSchema.pre("validate", function () {
  if ((this.role === "student") !== (this.studentId != null)) {
    this.invalidate(
      "studentId",
      "Only student accounts require a linked student",
    );
  }
  if ((this.role === "super_admin") !== (this.tenantId == null)) {
    this.invalidate(
      "tenantId",
      "Super admins are platform scoped; other users require a tenant",
    );
  }
  if (this.branchId && this.role !== "admin" && this.role !== "teacher")
    this.invalidate("branchId", "Only staff accounts belong to a branch");
});

const studentSchema = new Schema(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
      immutable: true,
    },
    firstName: {
      type: String,
      required: true,
      trim: true,
      set: normalizeName,
      match: /^[\p{L}\p{M} ‘ʼ'’`-]+$/u,
      maxlength: 100,
    },
    lastName: {
      type: String,
      required: true,
      trim: true,
      set: normalizeName,
      match: /^[\p{L}\p{M} ‘ʼ'’`-]+$/u,
      maxlength: 100,
    },
    phone: {
      type: String,
      trim: true,
      set: normalizePhone,
      maxlength: 16,
      match: /^\+?\d{7,15}$|^$/,
    },
    parentName: {
      type: String,
      trim: true,
      set: normalizeName,
      maxlength: 100,
    },
    parentPhone: {
      type: String,
      trim: true,
      set: normalizePhone,
      maxlength: 16,
      match: /^\+?\d{7,15}$|^$/,
    },
    birthDate: { type: Date, default: null },
    archivedAt: { type: Date, default: null },
    // Why the student left; set when archived, kept for churn analysis.
    leaveReason: { type: String, enum: [...leaveReasons, null], default: null },
    leaveNote: { type: String, trim: true, maxlength: 500, default: "" },
    enrollmentDate: { type: Date, required: true, default: Date.now },
    status: {
      type: String,
      enum: ["active", "paused", "archived"],
      required: true,
      default: "active",
    },
    notes: { type: String, trim: true, maxlength: 2000 },
    // Home branch; branch managers also see students enrolled in their groups.
    branchId: branchRef,
    importId: { type: Schema.Types.ObjectId, immutable: true },
    membershipRevision: { type: Number, default: 0, select: false },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
  },
  { timestamps: true, strict: "throw" },
);
studentSchema.index({ tenantId: 1, phone: 1 });
studentSchema.index({ tenantId: 1, branchId: 1, status: 1 });
studentSchema.index({ tenantId: 1, enrollmentDate: -1, _id: -1 });
studentSchema.index({ tenantId: 1, status: 1, enrollmentDate: -1, _id: -1 });
export const Student = mongoose.model("Student", studentSchema);
export type StudentRecord = InferSchemaType<typeof studentSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const Tenant = mongoose.model("Tenant", tenantSchema);
export const User = mongoose.model("User", userSchema);
export type UserRecord = InferSchemaType<typeof userSchema> & {
  _id: mongoose.Types.ObjectId;
};
export async function ensureIndexes() {
  for (const model of [
    ...securityModels,
    ...cashModels,
    ...saasModels,
    ...paymentModels,
    ...tuitionPaymentModels,
    ...homeworkModels,
    ...examModels,
    ...certificateModels,
    ...discountModels,
    ...branchModels,
    SaasReminder,
    PlatformAudit,
    StudentImportLog,
    StudentImportSession,
    ...leadModels,
    ...telegramModels,
    ...notificationModels,
    DailyReportSettings,
    TuitionRun,
    PayrollRun,
    PayrollRunItem,
    PayrollAttempt,
    SalaryRule,
    Payroll,
    SalaryPayout,
    SalaryPayoutReversal,
    PayrollAudit,
    LessonSession,
    AttendanceRecord,
  ]) {
    await model.createCollection();
    await model.createIndexes();
  }
  for (const model of [Charge, Payment, PaymentReversal, ChargeAdjustment]) {
    await model.createCollection();
    await model.createIndexes();
  }
  await Classroom.createCollection();
  await Schedule.createCollection();
  await Classroom.createIndexes();
  await Schedule.createIndexes();
  await Group.createCollection();
  await Membership.createCollection();
  await Group.createIndexes();
  await Membership.createIndexes();
  await Student.createCollection();
  await Student.createIndexes();
  await Tenant.createCollection();
  await User.createCollection();
  await Tenant.createIndexes();
  await User.createIndexes();
  await ensureSaasDefaults();
}
