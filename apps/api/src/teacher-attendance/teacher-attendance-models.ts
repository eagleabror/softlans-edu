import mongoose, { Schema } from "mongoose";

const ref = (name: string) => ({
  type: Schema.Types.ObjectId,
  ref: name,
  required: true,
  immutable: true,
});

export const teacherStatuses = [
  "conducted",
  "late",
  "absent",
  "substituted",
] as const;
export const teacherSources = ["check_in", "attendance", "manual"] as const;

/**
 * Whether the scheduled teacher taught one lesson session. A session without a
 * record is "unmarked": it is never counted as missed.
 */
const teacherAttendanceSchema = new Schema(
  {
    tenantId: ref("Tenant"),
    sessionId: ref("LessonSession"),
    groupId: ref("Group"),
    // The session's scheduled teacher, copied so reports need no join.
    teacherId: ref("User"),
    // Tashkent calendar date (YYYY-MM-DD) of the lesson.
    lessonDate: {
      type: String,
      required: true,
      immutable: true,
      match: /^\d{4}-\d{2}-\d{2}$/,
    },
    status: { type: String, enum: teacherStatuses, required: true },
    lateMinutes: {
      type: Number,
      required: true,
      min: 0,
      max: 600,
      default: 0,
      validate: { validator: Number.isSafeInteger },
    },
    // Who taught instead; set only for "substituted".
    substituteTeacherId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    checkedInAt: { type: Date, default: null },
    source: { type: String, enum: teacherSources, required: true },
    note: { type: String, trim: true, maxlength: 500, default: "" },
    markedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true, strict: "throw" },
);
teacherAttendanceSchema.pre("validate", function () {
  if (this.status !== "substituted") this.substituteTeacherId = null;
  if (this.status !== "late") this.lateMinutes = 0;
});
teacherAttendanceSchema.index({ tenantId: 1, sessionId: 1 }, { unique: true });
teacherAttendanceSchema.index({ tenantId: 1, lessonDate: 1 });
teacherAttendanceSchema.index({ tenantId: 1, teacherId: 1, lessonDate: 1 });
teacherAttendanceSchema.index({
  tenantId: 1,
  substituteTeacherId: 1,
  lessonDate: 1,
});

export const TeacherAttendance = mongoose.model(
  "TeacherAttendance",
  teacherAttendanceSchema,
);
export type TeacherAttendanceDoc = InstanceType<typeof TeacherAttendance>;
export const teacherAttendanceModels = [TeacherAttendance];
