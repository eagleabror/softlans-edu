import mongoose, { Schema } from "mongoose";

const ref = (name: string) => ({
  type: Schema.Types.ObjectId,
  ref: name,
  required: true,
  immutable: true,
});
const integer = (v: number | null) => v === null || Number.isSafeInteger(v);

const sectionSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    maxScore: {
      type: Number,
      required: true,
      min: 1,
      max: 1000,
      validate: { validator: integer, message: "Butun son kiriting." },
    },
  },
  { _id: false, strict: "throw" },
);
const examSchema = new Schema(
  {
    tenantId: ref("Tenant"),
    groupId: ref("Group"),
    createdBy: ref("User"),
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, trim: true, maxlength: 2000, default: "" },
    // Tashkent calendar date and optional local start time.
    examDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    startTime: { type: String, default: "", match: /^$|^\d{2}:\d{2}$/ },
    durationMinutes: {
      type: Number,
      default: null,
      min: 1,
      max: 1440,
      validate: { validator: integer, message: "Butun son kiriting." },
    },
    sections: {
      type: [sectionSchema],
      required: true,
      validate: {
        validator: (v: unknown[]) => v.length >= 1 && v.length <= 10,
        message: "Bo‘limlar soni 1–10 ta bo‘lsin.",
      },
    },
    passPercent: { type: Number, required: true, min: 0, max: 100 },
    status: {
      type: String,
      enum: ["scheduled", "published", "archived"],
      required: true,
      default: "scheduled",
    },
    publishedAt: { type: Date, default: null },
  },
  { timestamps: true, strict: "throw" },
);
examSchema.index({ tenantId: 1, groupId: 1, examDate: -1, _id: -1 });
examSchema.index({ tenantId: 1, status: 1, examDate: -1, _id: -1 });

const resultSchema = new Schema(
  {
    tenantId: ref("Tenant"),
    examId: ref("Exam"),
    groupId: ref("Group"),
    studentId: ref("Student"),
    // Aligned with the exam's sections; null means "not entered".
    scores: {
      type: [{ type: Number, min: 0 }],
      default: [],
      validate: {
        validator: (v: (number | null)[]) => v.every(integer),
        message: "Butun son kiriting.",
      },
    },
    absent: { type: Boolean, required: true, default: false },
    comment: { type: String, trim: true, maxlength: 1000, default: "" },
    enteredBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    enteredAt: { type: Date, required: true },
  },
  { timestamps: true, strict: "throw" },
);
resultSchema.index({ tenantId: 1, examId: 1, studentId: 1 }, { unique: true });
resultSchema.index({ tenantId: 1, studentId: 1, examId: 1 });

export const Exam = mongoose.model("Exam", examSchema);
export const ExamResult = mongoose.model("ExamResult", resultSchema);
export type ExamDoc = InstanceType<typeof Exam>;
export type ExamResultDoc = InstanceType<typeof ExamResult>;
export const examModels = [Exam, ExamResult];
