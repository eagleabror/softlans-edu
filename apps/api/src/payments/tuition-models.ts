import mongoose, { Schema } from "mongoose";
import { transactionSchema } from "./payment-models.js";

// Tuition payments go straight to each center's own Payme/Click/Paylov merchant.
// Platform subscription gateways (SaasPaymentProvider) are never used here.
const provider = {
  type: String,
  enum: ["payme", "click", "paylov"],
  required: true,
  immutable: true,
} as const;
const oid = { type: Schema.Types.ObjectId, required: true, immutable: true };
const money = {
  type: Number,
  required: true,
  min: 0,
  validate: Number.isSafeInteger,
};
const gatewaySchema = new Schema(
  {
    tenantId: oid,
    provider,
    // Sandbox gateways use the provider's test checkout and never record payments.
    sandbox: { type: Boolean, default: false },
    enabled: { type: Boolean, default: false },
    merchantId: { type: String, required: true },
    serviceId: { type: String, default: "" },
    login: { type: String, default: "" },
    secret: { type: String, required: true, select: false },
    // Bank account that receives the merchant settlement in the cash ledger.
    cashAccountId: { type: Schema.Types.ObjectId, required: true },
    revision: { type: Number, default: 1 },
    activityRevision: { type: Number, default: 0 },
    merchantSequence: { type: Number, default: 0 },
    used: { type: Boolean, default: false },
    lastCallbackAt: { type: Date, default: null },
    lastError: { type: String, default: "" },
  },
  { timestamps: true, strict: "throw" },
);
gatewaySchema.index({ tenantId: 1, provider: 1 }, { unique: true });
export const TuitionGateway = mongoose.model("TuitionGateway", gatewaySchema);
export type TuitionGatewayDoc = InstanceType<typeof TuitionGateway>;

const orderSchema = new Schema(
  {
    tenantId: oid,
    studentId: oid,
    chargeId: oid,
    gatewayId: oid,
    provider,
    sandbox: { type: Boolean, required: true, immutable: true },
    createdBy: oid,
    idempotencyKey: { type: String, required: true, immutable: true },
    amountUZS: { ...money, immutable: true },
    status: {
      type: String,
      enum: ["pending", "paid", "cancelled", "refunded"],
      default: "pending",
    },
    expiresAt: { type: Date, required: true },
    paidAt: { type: Date, default: null },
    refundedAt: { type: Date, default: null },
    paymentId: { type: Schema.Types.ObjectId, default: null },
    // Set when the provider already debited the payer but the charge could not
    // accept the money (for example it was paid in cash meanwhile).
    fulfillmentError: { type: String, default: "" },
    reviewResolvedAt: { type: Date, default: null },
    reviewNote: { type: String, default: "", maxlength: 500 },
  },
  { timestamps: true, strict: "throw" },
);
orderSchema.index({ tenantId: 1, idempotencyKey: 1 }, { unique: true });
orderSchema.index({ tenantId: 1, createdAt: -1, _id: -1 });
orderSchema.index({ tenantId: 1, chargeId: 1, status: 1 });
export const TuitionOrder = mongoose.model("TuitionOrder", orderSchema);
export type TuitionOrderDoc = InstanceType<typeof TuitionOrder>;

export const TuitionGatewayTransaction = mongoose.model(
  "TuitionGatewayTransaction",
  transactionSchema.clone(),
);
export const tuitionPaymentModels = [
  TuitionGateway,
  TuitionOrder,
  TuitionGatewayTransaction,
];
