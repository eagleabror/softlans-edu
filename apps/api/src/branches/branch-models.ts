import mongoose, { Schema } from "mongoose";

const branchSchema = new Schema(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
      immutable: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    nameKey: { type: String, required: true, select: false },
    address: { type: String, trim: true, maxlength: 300, default: "" },
    phone: { type: String, trim: true, maxlength: 30, default: "" },
    status: {
      type: String,
      enum: ["active", "archived"],
      required: true,
      default: "active",
    },
  },
  { timestamps: true, strict: "throw" },
);
branchSchema.index({ tenantId: 1, nameKey: 1 }, { unique: true });
branchSchema.index({ tenantId: 1, status: 1, name: 1 });

export const Branch = mongoose.model("Branch", branchSchema);
export type BranchDoc = InstanceType<typeof Branch>;
export const branchModels = [Branch];

/** Branch reference stored on groups and classrooms; null means "no branch". */
export const branchRef = {
  type: Schema.Types.ObjectId,
  ref: "Branch",
  default: null,
};
