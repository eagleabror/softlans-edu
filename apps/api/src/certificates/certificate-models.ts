import mongoose, { Schema } from "mongoose";

const ref = (name: string) => ({
  type: Schema.Types.ObjectId,
  ref: name,
  required: true,
  immutable: true,
});
const optionalRef = (name: string) => ({
  type: Schema.Types.ObjectId,
  ref: name,
  default: null,
});

const certificateSchema = new Schema(
  {
    tenantId: ref("Tenant"),
    studentId: ref("Student"),
    issuedBy: ref("User"),
    groupId: optionalRef("Group"),
    examId: optionalRef("Exam"),
    // Per-center sequence, e.g. 2026-0007.
    number: { type: String, required: true, immutable: true, maxlength: 20 },
    // Unguessable token for the public verification link.
    verifyCode: { type: String, required: true, immutable: true },
    // Snapshots: a printed certificate must not change when CRM data changes.
    studentName: { type: String, required: true, maxlength: 210 },
    centerName: { type: String, required: true, maxlength: 200 },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    courseName: { type: String, trim: true, maxlength: 120, default: "" },
    scoreText: { type: String, trim: true, maxlength: 60, default: "" },
    issueDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    status: {
      type: String,
      enum: ["issued", "revoked"],
      required: true,
      default: "issued",
    },
    revokedAt: { type: Date, default: null },
    revokeReason: { type: String, trim: true, maxlength: 500, default: "" },
  },
  { timestamps: true, strict: "throw" },
);
certificateSchema.index({ tenantId: 1, number: 1 }, { unique: true });
certificateSchema.index({ verifyCode: 1 }, { unique: true });
certificateSchema.index({ tenantId: 1, createdAt: -1, _id: -1 });
certificateSchema.index({ tenantId: 1, studentId: 1, issueDate: -1 });
// One valid certificate per student per exam; a revoked one may be reissued.
certificateSchema.index(
  { tenantId: 1, examId: 1, studentId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      examId: { $type: "objectId" },
      status: "issued",
    },
  },
);

const counterSchema = new Schema(
  {
    tenantId: ref("Tenant"),
    year: { type: Number, required: true, immutable: true },
    seq: { type: Number, required: true, default: 0 },
  },
  { strict: "throw" },
);
counterSchema.index({ tenantId: 1, year: 1 }, { unique: true });

// One logo per center, shown on every certificate the center has issued.
const brandingSchema = new Schema(
  {
    tenantId: ref("Tenant"),
    logo: { type: Buffer, required: true },
    logoType: {
      type: String,
      required: true,
      enum: ["image/png", "image/jpeg", "image/webp"],
    },
  },
  { timestamps: true, strict: "throw" },
);
brandingSchema.index({ tenantId: 1 }, { unique: true });

export const Certificate = mongoose.model("Certificate", certificateSchema);
export const CertificateBranding = mongoose.model(
  "CertificateBranding",
  brandingSchema,
);
export const CertificateCounter = mongoose.model(
  "CertificateCounter",
  counterSchema,
);
export type CertificateDoc = InstanceType<typeof Certificate>;
export const certificateModels = [
  Certificate,
  CertificateCounter,
  CertificateBranding,
];
