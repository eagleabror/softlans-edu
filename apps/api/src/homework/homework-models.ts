import mongoose, { Schema } from "mongoose";

const ref = (name: string) => ({
  type: Schema.Types.ObjectId,
  ref: name,
  required: true,
  immutable: true,
});
const integer = {
  validator: Number.isSafeInteger,
  message: "Butun son kiriting.",
};

const homeworkSchema = new Schema(
  {
    tenantId: ref("Tenant"),
    groupId: ref("Group"),
    createdBy: ref("User"),
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, trim: true, maxlength: 5000, default: "" },
    // Tashkent calendar date (YYYY-MM-DD), like lesson dates.
    dueDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    maxScore: {
      type: Number,
      required: true,
      min: 1,
      max: 1000,
      validate: integer,
    },
    status: {
      type: String,
      enum: ["active", "archived"],
      required: true,
      default: "active",
    },
  },
  { timestamps: true, strict: "throw" },
);
homeworkSchema.index({ tenantId: 1, groupId: 1, dueDate: -1, _id: -1 });
homeworkSchema.index({ tenantId: 1, status: 1, dueDate: -1, _id: -1 });

const submissionSchema = new Schema(
  {
    tenantId: ref("Tenant"),
    homeworkId: ref("Homework"),
    groupId: ref("Group"),
    studentId: ref("Student"),
    answer: { type: String, trim: true, maxlength: 5000, default: "" },
    submittedAt: { type: Date, default: null },
    late: { type: Boolean, required: true, default: false },
    // null means "not graded"; clearing a grade must pass validation.
    score: {
      type: Number,
      default: null,
      min: 0,
      validate: {
        validator: (v: number | null) => v === null || Number.isSafeInteger(v),
        message: integer.message,
      },
    },
    feedback: { type: String, trim: true, maxlength: 2000, default: "" },
    gradedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    gradedAt: { type: Date, default: null },
  },
  { timestamps: true, strict: "throw" },
);
submissionSchema.index(
  { tenantId: 1, homeworkId: 1, studentId: 1 },
  { unique: true },
);
submissionSchema.index({ tenantId: 1, studentId: 1, homeworkId: 1 });
submissionSchema.index({ tenantId: 1, groupId: 1, studentId: 1 });

export const Homework = mongoose.model("Homework", homeworkSchema);
export const HomeworkSubmission = mongoose.model(
  "HomeworkSubmission",
  submissionSchema,
);
export type HomeworkDoc = InstanceType<typeof Homework>;
export type SubmissionDoc = InstanceType<typeof HomeworkSubmission>;
export const homeworkModels = [Homework, HomeworkSubmission];
