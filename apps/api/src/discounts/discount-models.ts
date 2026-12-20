import mongoose, { Schema } from "mongoose";

const ref = (name: string) => ({
  type: Schema.Types.ObjectId,
  ref: name,
  required: true,
  immutable: true,
});
const month = { type: String, match: /^\d{4}-(0[1-9]|1[0-2])$/ };
const integer = { validator: Number.isSafeInteger };

export const discountKinds = ["percent", "fixed"] as const;
/**
 * manual: given to chosen students; sibling: second and later children of one
 * parent phone; multi_group: every group of a student but the dearest one.
 */
export const discountTriggers = ["manual", "sibling", "multi_group"] as const;

const ruleSchema = new Schema(
  {
    tenantId: ref("Tenant"),
    name: { type: String, required: true, trim: true, maxlength: 120 },
    kind: {
      type: String,
      enum: discountKinds,
      required: true,
      immutable: true,
    },
    // Percent: 1–100. Fixed: UZS per monthly charge.
    value: {
      type: Number,
      required: true,
      min: 1,
      max: 1_000_000_000,
      validate: integer,
    },
    trigger: {
      type: String,
      enum: discountTriggers,
      required: true,
      immutable: true,
    },
    startMonth: { ...month, required: true },
    endMonth: { ...month, default: null },
    status: {
      type: String,
      enum: ["active", "archived"],
      required: true,
      default: "active",
    },
    createdBy: ref("User"),
  },
  { timestamps: true, strict: "throw" },
);
ruleSchema.pre("validate", function () {
  if (this.kind === "percent" && this.value > 100)
    this.invalidate("value", "Foiz 100 dan oshmasin.");
  if (this.endMonth && this.endMonth < this.startMonth)
    this.invalidate("endMonth", "Tugash oyi boshlanishdan oldin bo‘lmasin.");
});
ruleSchema.index({ tenantId: 1, status: 1, trigger: 1 });

/** A manual rule given to one student, optionally for one group only. */
const assignmentSchema = new Schema(
  {
    tenantId: ref("Tenant"),
    studentId: ref("Student"),
    ruleId: ref("DiscountRule"),
    groupId: { type: Schema.Types.ObjectId, ref: "Group", default: null },
    startMonth: { ...month, required: true },
    endMonth: { ...month, default: null },
    note: { type: String, trim: true, maxlength: 500, default: "" },
    status: {
      type: String,
      enum: ["active", "ended"],
      required: true,
      default: "active",
    },
    createdBy: ref("User"),
  },
  { timestamps: true, strict: "throw" },
);
assignmentSchema.pre("validate", function () {
  if (this.endMonth && this.endMonth < this.startMonth)
    this.invalidate("endMonth", "Tugash oyi boshlanishdan oldin bo‘lmasin.");
});
assignmentSchema.index({ tenantId: 1, studentId: 1, status: 1 });
assignmentSchema.index({ tenantId: 1, ruleId: 1, status: 1 });

export const DiscountRule = mongoose.model("DiscountRule", ruleSchema);
export const StudentDiscount = mongoose.model(
  "StudentDiscount",
  assignmentSchema,
);
export type DiscountRuleDoc = InstanceType<typeof DiscountRule>;
export type StudentDiscountDoc = InstanceType<typeof StudentDiscount>;
export const discountModels = [DiscountRule, StudentDiscount];
