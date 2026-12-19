import mongoose, { type Types } from "mongoose";
import { z } from "zod";
import type { Config } from "../core/config.js";
import { Tenant, User } from "../core/models.js";
import { Payroll, PayrollAudit } from "./payroll-models.js";
import {
  PayrollRun,
  PayrollRunItem,
  PayrollAttempt,
} from "./payroll-automation-models.js";
import { calculatePayroll } from "./payroll-calculation.js";
import { lockBilling } from "../billing/billing-lock.js";
import {
  billingMonth,
  currentBillingMonth,
  monthBounds,
} from "../billing/billing-validation.js";
import { localDate } from "../schedules/schedule-time.js";
import { AppError } from "../core/errors.js";
import { enqueuePayrollReady } from "./payroll-notifications.js";

export const payrollObjectId = z.string().regex(/^[a-f\d]{24}$/i);
export const payrollCursor = z
  .object({
    tenantId: payrollObjectId,
    afterTeacher: payrollObjectId.optional(),
  })
  .strict();
export function previousPayrollMonth(now: Date) {
  const current = currentBillingMonth(now);
  return currentBillingMonth(new Date(+monthBounds(current).start - 1));
}
export function assertPayrollClosed(month: string, now = new Date()) {
  billingMonth.parse(month);
  if (monthBounds(month).end > now)
    throw new AppError(
      409,
      "PAYROLL_MONTH_OPEN",
      "Maosh oyi hali tugamagan. Yopilgan oyni tanlang.",
    );
}
export function payrollDueAt(
  month: string,
  config: Pick<Config, "PAYROLL_CLOSE_DAY" | "PAYROLL_CLOSE_TIME">,
) {
  const following = localDate(monthBounds(month).end).slice(0, 7);
  return new Date(
    `${following}-${String(config.PAYROLL_CLOSE_DAY).padStart(2, "0")}T${config.PAYROLL_CLOSE_TIME}:00+05:00`,
  );
}
const transactionOptions = {
  readConcern: { level: "snapshot" as const },
  writeConcern: { w: "majority" as const },
};
// Same tenant billing lock as manual drafts, rules, charges, adjustments and payouts.
// The unique payroll key is a second, database-enforced deduplication boundary.
async function generateTeacher(
  tenantId: Types.ObjectId,
  teacherId: Types.ObjectId,
  actorId: Types.ObjectId,
  month: string,
  source: "manual" | "scheduled",
  now: Date,
) {
  return mongoose.connection.transaction(async (tx) => {
    await lockBilling(tenantId, tx);
    if (
      !(await User.exists({
        _id: actorId,
        tenantId,
        role: "business_owner",
        active: true,
      }).session(tx))
    )
      throw new AppError(
        409,
        "PAYROLL_OWNER_REQUIRED",
        "Faol biznes egasi talab qilinadi.",
      );
    const teacher = await User.findOne({
      _id: teacherId,
      tenantId,
      role: "teacher",
      active: true,
    }).session(tx);
    if (!teacher)
      throw new AppError(
        409,
        "INVALID_TEACHER_SETTINGS",
        "O‘qituvchi faol emas yoki roli o‘zgargan.",
      );
    const prior = await Payroll.findOne({
      tenantId,
      teacherId,
      payrollMonth: month,
    }).session(tx);
    let payroll = prior;
    if (!payroll) {
      const basis = await calculatePayroll(
        tenantId,
        String(teacherId),
        month,
        tx,
      );
      const [createdPayroll] = await Payroll.create(
        [
          {
            tenantId,
            teacherId,
            payrollMonth: month,
            calculationBasis: basis,
            grossSalary: basis.grossSalary,
            finalSalary: basis.grossSalary,
            status: "draft",
            calculatedAt: now,
            createdBy: actorId,
            generationSource: source,
          },
        ],
        { session: tx },
      );
      payroll = createdPayroll!;
      await PayrollAudit.create(
        [
          {
            tenantId,
            recordedBy: actorId,
            entityId: payroll!._id,
            action: "draft_created",
            reason:
              source === "scheduled"
                ? "Avtomatik oylik qoralama"
                : "Oylik qoralamalarni qo‘lda yaratish",
            after: { month, grossSalary: basis.grossSalary, source },
          },
        ],
        { session: tx },
      );
    }
    await PayrollRunItem.updateOne(
      { tenantId, month, teacherId },
      {
        $set: {
          teacherName: teacher.name,
          status: "ready",
          payrollId: payroll!._id,
        },
        $unset: { code: 1, message: 1 },
      },
      { upsert: true, session: tx },
    );
    return prior ? ("preserved" as const) : ("created" as const);
  }, transactionOptions);
}
async function generatePayrollBatchImpl(
  tenantId: Types.ObjectId,
  actorId: Types.ObjectId,
  month: string,
  source: "manual" | "scheduled",
  afterTeacher?: string,
  now = new Date(),
) {
  assertPayrollClosed(month, now);
  const teachers = await User.find({
    tenantId,
    role: "teacher",
    active: true,
    ...(afterTeacher ? { _id: { $gt: afterTeacher } } : {}),
  })
    .sort({ _id: 1 })
    .limit(11);
  let created = 0,
    preserved = 0,
    exceptions = 0;
  for (const teacher of teachers.slice(0, 10)) {
    try {
      const result = await generateTeacher(
        tenantId,
        teacher._id,
        actorId,
        month,
        source,
        now,
      );
      if (result === "created") created++;
      else preserved++;
    } catch (error) {
      // Only expected business exceptions become operator-visible items. DB or
      // process failures reject the request: never claim successful completion.
      if (!(error instanceof AppError) || ![409, 422].includes(error.status))
        throw error;
      const recorded = await mongoose.connection.transaction(async (tx) => {
        await lockBilling(tenantId, tx);
        // A concurrent retry may have succeeded after this calculation failed.
        if (
          await Payroll.exists({
            tenantId,
            teacherId: teacher._id,
            payrollMonth: month,
          }).session(tx)
        )
          return false;
        await PayrollRunItem.updateOne(
          { tenantId, month, teacherId: teacher._id },
          {
            $set: {
              teacherName: teacher.name,
              status: "exception",
              code: error.code,
              message: error.message,
            },
            $unset: { payrollId: 1 },
          },
          { upsert: true, session: tx },
        );
        return true;
      }, transactionOptions);
      if (recorded) exceptions++;
      else preserved++;
    }
  }
  const nextTeacher = teachers.length > 10 ? String(teachers[9]!._id) : null;
  const status = await mongoose.connection.transaction(async (tx) => {
    await lockBilling(tenantId, tx);
    const eligible = await User.find({
      tenantId,
      role: "teacher",
      active: true,
    })
      .select("_id")
      .session(tx);
    // Deactivated/changed-role accounts leave eligibility without erasing their
    // operator-visible result history or touching any existing salary statement.
    await PayrollRunItem.updateMany(
      {
        tenantId,
        month,
        status: "exception",
        teacherId: { $nin: eligible.map((t) => t._id) },
      },
      {
        $set: {
          status: "excluded",
          code: "TEACHER_INELIGIBLE",
          message:
            "O‘qituvchi faol emas yoki roli o‘zgargan. Bu hisob-kitobdan chiqarilgan.",
        },
      },
      { session: tx },
    );
    const ready = await PayrollRunItem.find({
      tenantId,
      month,
      status: "ready",
    })
      .select("teacherId")
      .session(tx);
    const remaining = await User.exists({
      tenantId,
      active: true,
      role: "teacher",
      _id: { $nin: ready.map((i) => i.teacherId) },
    }).session(tx);
    const failed = await PayrollRunItem.exists({
      tenantId,
      month,
      status: "exception",
    }).session(tx);
    const state = failed
      ? "exceptions"
      : remaining
        ? "processing"
        : "completed";
    const run = await PayrollRun.findOneAndUpdate(
      { tenantId, month },
      {
        $unset: {
          code: 1,
          message: 1,
          ...(state !== "completed" ? { completedAt: 1 } : {}),
        },
        $set: {
          status: state,
          ...(state === "completed" ? { completedAt: now } : {}),
        },
      },
      { upsert: true, returnDocument: "after", session: tx },
    );
    if (state === "completed") await enqueuePayrollReady(run!, now, tx);
    return state;
  }, transactionOptions);
  return { month, created, preserved, exceptions, status, nextTeacher };
}
// Attempt creation precedes every possible draft write. Partial teacher commits
// survive infrastructure failures; retry preserves them through the same lock.
export async function generatePayrollBatch(
  tenantId: Types.ObjectId,
  actorId: Types.ObjectId,
  month: string,
  source: "manual" | "scheduled",
  afterTeacher?: string,
  now = new Date(),
) {
  assertPayrollClosed(month, now);
  const attempt = await PayrollAttempt.create({
    tenantId,
    month,
    source,
    afterTeacher,
    startedAt: now,
  });
  try {
    const result = await generatePayrollBatchImpl(
      tenantId,
      actorId,
      month,
      source,
      afterTeacher,
      now,
    );
    await PayrollAttempt.updateOne(
      { _id: attempt._id },
      {
        $set: {
          status: result.status,
          finishedAt: new Date(),
          created: result.created,
          preserved: result.preserved,
          exceptions: result.exceptions,
        },
      },
    );
    return result;
  } catch (error) {
    // Never persist raw database errors, names, connection strings or credentials.
    // If recording fails too, the initial running record remains uncertain.
    await PayrollAttempt.updateOne(
      { _id: attempt._id },
      {
        $set: {
          status: "failed",
          finishedAt: new Date(),
          errorCode: "PAYROLL_RUN_FAILED",
        },
      },
    ).catch(() => undefined);
    throw error;
  }
}

export function assertPayrollSchedulerEnabled(config: Config, dryRun = false) {
  if (
    !config.PAYROLL_SCHEDULER_SECRET ||
    (!dryRun && !config.PAYROLL_SCHEDULER_ENABLED)
  )
    throw new AppError(
      503,
      "SCHEDULER_DISABLED",
      "Maosh avtomatlashtirishi o‘chirilgan yoki sozlanmagan.",
    );
}

// Snapshot transaction with no tenant lock and no writes, audit or outbox.
// Existing statements use their frozen basis; previews are never payout quotes.
export async function previewPayrollBatch(
  tenantId: Types.ObjectId,
  month: string,
  afterTeacher?: string,
  now = new Date(),
) {
  assertPayrollClosed(month, now);
  return mongoose.connection.transaction(async (tx) => {
    const teachers = await User.find({
      tenantId,
      active: true,
      role: "teacher",
      ...(afterTeacher ? { _id: { $gt: afterTeacher } } : {}),
    })
      .sort({ _id: 1 })
      .limit(11)
      .session(tx);
    const items = [];
    for (const teacher of teachers.slice(0, 10)) {
      const prior = await Payroll.findOne({
        tenantId,
        teacherId: teacher._id,
        payrollMonth: month,
      }).session(tx);
      if (prior) {
        items.push({
          teacherId: teacher.id,
          teacherName: teacher.name,
          status: "preserved",
          payrollId: prior.id,
          basis: prior.calculationBasis,
          finalSalary: prior.finalSalary,
        });
        continue;
      }
      try {
        const basis = await calculatePayroll(tenantId, teacher.id, month, tx);
        items.push({
          teacherId: teacher.id,
          teacherName: teacher.name,
          status: "would_create",
          basis,
        });
      } catch (error) {
        if (!(error instanceof AppError) || ![409, 422].includes(error.status))
          throw error;
        items.push({
          teacherId: teacher.id,
          teacherName: teacher.name,
          status: "exception",
          code: error.code,
          message: error.message,
        });
      }
    }
    return {
      month,
      dryRun: true as const,
      items,
      created: 0,
      preserved: items.filter((i) => i.status === "preserved").length,
      wouldCreate: items.filter((i) => i.status === "would_create").length,
      exceptions: items.filter((i) => i.status === "exception").length,
      nextTeacher: teachers.length > 10 ? teachers[9]!.id : null,
    };
  }, transactionOptions);
}

export async function runPayrollScheduler(
  config: Config,
  input: {
    month?: string;
    cursor?: z.infer<typeof payrollCursor>;
    dryRun?: boolean;
  },
  now = new Date(),
) {
  assertPayrollSchedulerEnabled(config, input.dryRun);
  const month = input.month ?? previousPayrollMonth(now);
  assertPayrollClosed(month, now);
  if (!input.dryRun && now < payrollDueAt(month, config))
    return {
      month,
      dryRun: input.dryRun ?? false,
      status: "not_due",
      created: 0,
      preserved: 0,
      exceptions: 0,
      nextCursor: null,
    };
  const tenants = await Tenant.find({
    active: true,
    ...(input.cursor ? { _id: { $gte: input.cursor.tenantId } } : {}),
  })
    .sort({ _id: 1 })
    .limit(2);
  const tenant = tenants[0];
  if (!tenant)
    return {
      month,
      dryRun: input.dryRun ?? false,
      status: "completed",
      created: 0,
      preserved: 0,
      exceptions: 0,
      nextCursor: null,
    };
  if (
    !input.dryRun &&
    (await PayrollRun.exists({
      tenantId: tenant._id,
      month,
      status: "completed",
    }))
  )
    return {
      month,
      dryRun: input.dryRun ?? false,
      status: "completed",
      created: 0,
      preserved: 0,
      exceptions: 0,
      nextCursor: tenants[1] ? { tenantId: String(tenants[1]._id) } : null,
    };
  const actor = await User.findOne({
    tenantId: tenant._id,
    active: true,
    role: "business_owner",
  }).sort({ _id: 1 });
  if (!actor) {
    if (!input.dryRun) {
      await PayrollAttempt.create({
        tenantId: tenant._id,
        month,
        source: "scheduled",
        status: "exceptions",
        startedAt: now,
        finishedAt: now,
        exceptions: 1,
        errorCode: "PAYROLL_OWNER_REQUIRED",
      });
      await PayrollRun.updateOne(
        { tenantId: tenant._id, month },
        {
          $set: {
            status: "exceptions",
            code: "PAYROLL_OWNER_REQUIRED",
            message:
              "Faol biznes egasi talab qilinadi. Markaz egasini tekshiring.",
          },
          $unset: { completedAt: 1 },
        },
        { upsert: true },
      );
    }
    return {
      month,
      dryRun: input.dryRun ?? false,
      status: "exceptions",
      code: "PAYROLL_OWNER_REQUIRED",
      created: 0,
      preserved: 0,
      exceptions: 1,
      nextCursor: tenants[1] ? { tenantId: String(tenants[1]._id) } : null,
    };
  }
  if (input.dryRun) {
    const result = await previewPayrollBatch(
      tenant._id,
      month,
      String(tenant._id) === input.cursor?.tenantId
        ? input.cursor.afterTeacher
        : undefined,
      now,
    );
    return {
      ...result,
      status: result.exceptions
        ? "exceptions"
        : result.nextTeacher
          ? "processing"
          : "completed",
      nextCursor: result.nextTeacher
        ? { tenantId: String(tenant._id), afterTeacher: result.nextTeacher }
        : tenants[1]
          ? { tenantId: String(tenants[1]._id) }
          : null,
    };
  }
  const result = await generatePayrollBatch(
    tenant._id,
    actor._id,
    month,
    "scheduled",
    String(tenant._id) === input.cursor?.tenantId
      ? input.cursor.afterTeacher
      : undefined,
    now,
  );
  const nextCursor = result.nextTeacher
    ? { tenantId: String(tenant._id), afterTeacher: result.nextTeacher }
    : tenants[1]
      ? { tenantId: String(tenants[1]._id) }
      : null;
  return { ...result, dryRun: false, nextCursor };
}
