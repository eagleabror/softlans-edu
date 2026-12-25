import {
  studentPortalRouter,
  studentAccountsRouter,
} from "./students/student-portal.js";
import { cashRouter } from "./cash/cash.js";
import { managementRouter } from "./reports/management-reports.js";
import {
  mfaSecurityRouter,
  beginLoginChallenge,
  passwordSession,
} from "./auth/mfa-security.js";
import { DeviceSession } from "./auth/security-models.js";
import { payrollScheduler } from "./payroll/payroll-scheduler.js";
import {
  tuitionScheduler,
  tuitionAutomation,
} from "./billing/tuition-scheduler.js";
import { passwordSecurityRouter } from "./auth/password-security.js";
import type { PasswordEmail } from "./auth/password-email.js";
import { onboardingRouter } from "./saas/onboarding.js";
import { Plan } from "./saas/saas-models.js";
import {
  leadsRouter,
  trialsRouter,
  followUpsRouter,
  leadStatistics,
} from "./leads/leads.js";
import { superAdminRouter } from "./saas/super-admin.js";
import { saasRouter, saasAdminRouter } from "./saas/saas.js";
import {
  paymentOwnerRouter,
  paymentAdminRouter,
} from "./payments/payment-routes.js";
import { paymentCallbacks } from "./payments/payment-callbacks.js";
import { tuitionStore } from "./payments/tuition-service.js";
import { paylovCallbacks } from "./payments/paylov-callbacks.js";
import {
  studentTuitionRouter,
  tuitionPaymentsRouter,
} from "./payments/tuition-routes.js";
import { homeworkRouter, studentHomeworkRouter } from "./homework/homework.js";
import { churnRouter } from "./churn/churn.js";
import { progressRouter } from "./reports/progress.js";
import { discountsRouter } from "./discounts/discounts.js";
import { examsRouter, studentExamsRouter } from "./exams/exams.js";
import {
  certificatesRouter,
  publicCertificateRouter,
  studentCertificatesRouter,
} from "./certificates/certificates.js";
import { branchesRouter } from "./branches/branches.js";
import { createInitialTrial } from "./saas/saas-service.js";
import { studentImportsRouter } from "./students/student-imports.js";
import { notificationScheduler } from "./notifications/notification-scheduler.js";
import { BackgroundLifecycle } from "./core/background-lifecycle.js";
import { databaseReadiness } from "./monitoring/readiness.js";
import { dailyReportRouter } from "./attendance/daily-report-api.js";
import { notificationRouter } from "./notifications/notification-api.js";
import { telegramRouter, telegramWebhook } from "./notifications/telegram.js";
import { payrollRouter } from "./payroll/payroll.js";
import {
  attendanceRouter,
  attendanceSummary,
} from "./attendance/attendance.js";
import { analyticsRouter } from "./reports/analytics.js";
import { debtsRouter, debtSummary } from "./billing/debts.js";
import { billingRouter, billingSummary } from "./billing/billing.js";
import { landingLeadsRouter } from "./public/landing-leads.js";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { rateLimit, type Options } from "express-rate-limit";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import type { Config } from "./core/config.js";
import { Tenant, User, type UserRecord } from "./core/models.js";
import { AppError, errorHandler } from "./core/errors.js";
import {
  registerSchema,
  loginSchema,
  teamSchema,
  teamBranchSchema,
} from "./core/validation.js";
import {
  assertAssignableBranch,
  denyBranchManager,
  managedBranch,
  managedBranchInput,
  managedGroupIds,
  managedStudentCondition,
} from "./branches/branch-access.js";
import {
  authenticate,
  studentAccountAvailable,
  principal,
  requireRoles,
  tenantScope,
  canCreateRole,
  protectWrites,
  createSession,
  cookieOptions,
  COOKIE_NAME,
} from "./auth/security.js";
import type { Role, SessionView, UserView } from "@softlans/contracts";
import { notFound, serveFrontend } from "./core/frontend.js";

import {
  classroomsRouter,
  schedulesRouter,
  scheduleStatistics,
} from "./schedules/schedules.js";
import { groupsRouter, groupStatistics } from "./groups/groups.js";
import { studentsRouter, studentStatistics } from "./students/students.js";

const dummyHash = bcrypt.hashSync("softlans-internal-timing-padding", 12);
export function userView(user: UserRecord): UserView {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    branchId: user.branchId?.toString() ?? null,
  };
}
async function sessionView(user: UserRecord): Promise<SessionView> {
  const tenant = user.tenantId
    ? await Tenant.findOne({ _id: user.tenantId, active: true }).select("name")
    : null;
  return {
    user: userView(user),
    tenant: tenant ? { id: tenant._id.toString(), name: tenant.name } : null,
  };
}
export function createApp(
  config: Config,
  options: {
    frontendDist?: string;
    testPasswordEmail?: PasswordEmail;
    lifecycle?: BackgroundLifecycle;
  } = {},
) {
  const lifecycle = options.lifecycle ?? new BackgroundLifecycle();
  const databaseReady = databaseReadiness();
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", config.TRUST_PROXY_HOPS);
  app.set(
    "notificationSchedulerStaleMs",
    config.MONITOR_SCHEDULER_STALE_SECONDS * 1000,
  );
  app.use((_req, res, next) => {
    res.locals.requestId = randomUUID();
    res.setHeader("X-Request-ID", res.locals.requestId);
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  app.use(helmet());
  app.use(
    cors({
      origin: config.APP_ORIGIN,
      credentials: true,
      methods: ["GET", "POST", "PATCH"],
      allowedHeaders: ["Content-Type"],
    }),
  );
  const limiter = (
    limit: number,
    windowMs: number,
    extra: Partial<Options> = {},
  ) =>
    rateLimit({
      windowMs,
      limit,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      ...extra,
      handler: (_req, res) =>
        res.status(429).json({
          error: {
            code: "RATE_LIMITED",
            message:
              "So‘rovlar soni ko‘p. Birozdan so‘ng qayta urinib ko‘ring.",
            requestId: res.locals.requestId,
          },
        }),
    });
  // Coarse abuse ceiling before expensive authentication; individual CRM
  // budgets below use only a database-verified principal, never client IDs.
  const apiLimiter = limiter(10000, 15 * 60_000);
  const crmLimiter = limiter(300, 15 * 60_000, {
    keyGenerator: (req) => `user:${principal(req).userId}`,
  });
  const authenticated = express.Router().use(authenticate(config), crmLimiter);
  // Provider-to-provider requests use independent authentication, parsers and rate limits.
  // Mount before browser Origin checks and the shared browser IP budget.
  app.use("/api/integrations/payme", paymentCallbacks(config, "payme"));
  app.use("/api/integrations/click", paymentCallbacks(config, "click"));
  // Tuition callbacks: each center's own merchant, addressed by gateway ID.
  app.use(
    "/api/integrations/tuition/payme",
    paymentCallbacks(config, "payme", tuitionStore(config, "payme")),
  );
  app.use(
    "/api/integrations/tuition/click",
    paymentCallbacks(config, "click", tuitionStore(config, "click")),
  );
  app.use(
    "/api/integrations/tuition/paylov",
    paylovCallbacks(tuitionStore(config, "paylov")),
  );
  // Webhook authentication is independent of browser cookies and CSRF origin checks.
  app.post(
    "/api/integrations/telegram/webhook",
    limiter(600, 60_000),
    express.json({ limit: "16kb", strict: true }),
    telegramWebhook(config),
  );
  // Machine-to-machine authentication is separate from CRM cookies and webhook secrets.
  app.use(
    "/api/internal/notifications",
    limiter(120, 60_000),
    notificationScheduler(config, lifecycle),
  );
  app.use(
    "/api/internal/billing",
    limiter(120, 60_000),
    tuitionScheduler(config),
  );
  app.use(
    "/api/internal/payroll",
    limiter(120, 60_000),
    payrollScheduler(config),
  );
  app.use("/api", (req, res, next) => {
    // Render probes must not exhaust the public API request budget.
    if (
      ["GET", "HEAD"].includes(req.method) &&
      ["/health", "/ready"].includes(req.path.toLowerCase())
    )
      next();
    else apiLimiter(req, res, next);
  });
  app.use(protectWrites(config));
  app.use(
    "/api/student-imports",
    cookieParser(),
    authenticated,
    studentImportsRouter,
  );
  // Attendance bulk requests are bounded to 1000 validated records; other APIs keep their existing limit.
  app.use("/api/attendance", express.json({ limit: "1mb", strict: true }));
  // Bulk grading carries one feedback note per student.
  app.use("/api/homework", express.json({ limit: "256kb", strict: true }));
  app.use("/api/exams", express.json({ limit: "256kb", strict: true }));
  // A 200 KB logo is about 270 KB once base64-encoded.
  app.use(
    "/api/certificates/branding",
    express.json({ limit: "320kb", strict: true }),
  );
  app.use(express.json({ limit: "16kb", strict: true }));
  app.use(cookieParser());
  app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
  app.use(
    "/api/public/landing-leads",
    landingLeadsRouter({
      webhookUrl: config.LANDING_LEADS_WEBHOOK_URL,
      rateLimit: limiter(5, 15 * 60_000),
    }),
  );
  app.get("/api/ready", async (_req, res) => {
    const ready = !lifecycle.stopping && (await databaseReady());
    res.status(ready ? 200 : 503).json({ ready });
  });

  app.use("/api/auth", mfaSecurityRouter(config, sessionView));
  app.use(
    "/api/auth",
    passwordSecurityRouter(config, options.testPasswordEmail),
  );

  app.get(
    "/api/auth/registration-plans",
    limiter(60, 60_000),
    async (_req, res) => {
      if (!config.PUBLIC_REGISTRATION_ENABLED)
        throw new AppError(
          403,
          "REGISTRATION_DISABLED",
          "Yangi hisob ochish vaqtincha yopilgan.",
        );
      const plans = await Plan.find({ isActive: true })
        .sort({ monthlyPriceUZS: 1, _id: 1 })
        .select("name code monthlyPriceUZS studentLimit groupLimit features")
        .lean();
      res.json({
        plans: plans.map((p) => ({
          id: p._id.toString(),
          name: p.name,
          code: p.code,
          monthlyPriceUZS: p.monthlyPriceUZS,
          studentLimit: p.studentLimit ?? null,
          groupLimit: p.groupLimit ?? null,
          features: p.features,
        })),
      });
    },
  );
  app.post("/api/auth/register", limiter(5, 60 * 60_000), async (req, res) => {
    if (!config.PUBLIC_REGISTRATION_ENABLED)
      throw new AppError(
        403,
        "REGISTRATION_DISABLED",
        "Yangi hisob ochish vaqtincha yopilgan. Demo uchun mas’ul shaxsga murojaat qiling.",
      );
    const input = registerSchema.parse(req.body);
    const passwordHash = await bcrypt.hash(input.password, 12);
    // Transactions require a replica set, including development and CI.
    const user = await mongoose.connection.transaction(async (session) => {
      const [tenant] = await Tenant.create(
        [{ name: input.centerName, onboarding: {} }],
        {
          session,
        },
      );
      const [owner] = await User.create(
        [
          {
            name: input.name,
            email: input.email,
            passwordHash,
            tenantId: tenant!._id,
            role: "business_owner",
          },
        ],
        { session },
      );
      await createInitialTrial(tenant!._id, owner!._id, session, input.planId);
      return owner!;
    });
    res.cookie(
      COOKIE_NAME,
      await createSession(user, config, req),
      cookieOptions(config),
    );
    res.status(201).json(await sessionView(user));
  });
  app.post("/api/auth/login", limiter(15, 15 * 60_000), async (req, res) => {
    const input = loginSchema.parse(req.body);
    const user = await User.findOne({ email: input.email }).select(
      "+passwordHash +sessionVersion +mfaEnabled +mfaRevision",
    );
    const valid = await bcrypt.compare(
      input.password,
      user?.passwordHash ?? dummyHash,
    );
    if (
      !valid ||
      !user ||
      !user.active ||
      !(await studentAccountAvailable(user)) ||
      (user.role === "super_admin" ? user.tenantId !== null : !user.tenantId) ||
      (user.tenantId &&
        !(await Tenant.exists({ _id: user.tenantId, active: true })))
    ) {
      throw new AppError(
        401,
        "INVALID_CREDENTIALS",
        "Email yoki parol noto‘g‘ri.",
      );
    }
    if (user.mfaEnabled) {
      await beginLoginChallenge(user, config, res);
      return;
    }
    if (user.role === "super_admin" && config.SUPER_ADMIN_MFA_ENFORCED)
      throw new AppError(
        403,
        "MFA_ENROLLMENT_REQUIRED",
        "Ikki bosqichli himoyani operator yordamida faollashtiring.",
      );
    res.cookie(
      COOKIE_NAME,
      await passwordSession(user, config, req),
      cookieOptions(config),
    );
    res.json(await sessionView(user));
  });
  app.get("/api/auth/me", authenticated, async (req, res) =>
    res.json(await sessionView(principal(req).user)),
  );
  app.post("/api/auth/logout", authenticated, async (req, res) => {
    const actor = principal(req);
    if (actor.sessionId)
      await DeviceSession.updateOne(
        { sid: actor.sessionId, userId: actor.userId },
        { $set: { revokedAt: new Date() } },
      );
    else
      await User.updateOne(
        { _id: actor.userId },
        { $inc: { sessionVersion: 1 } },
      );
    const { maxAge: _maxAge, ...clearOptions } = cookieOptions(config);
    res.clearCookie(COOKIE_NAME, clearOptions).status(204).end();
  });

  app.use("/api/integrations/telegram", authenticated, telegramRouter(config));
  app.use("/api/daily-reports", authenticated, dailyReportRouter(config));
  app.use("/api/notifications", authenticated, notificationRouter(config));
  app.use("/api/onboarding", authenticated, onboardingRouter);
  // Center-wide cash and analytics are not branch-scoped: branch managers are refused.
  app.use(
    "/api/cash",
    authenticated,
    // Account names for a new payment receipt stay available to branch managers.
    (req, res, next) =>
      req.method === "GET" && req.path === "/draft-options"
        ? next()
        : denyBranchManager(req, res, next),
    cashRouter,
  );
  app.use("/api/management-reports", authenticated, managementRouter);
  app.use("/api/payroll", authenticated, payrollRouter);
  app.use("/api/saas", authenticated, paymentOwnerRouter(config), saasRouter);
  app.use(
    "/api/super-admin/saas",
    authenticated,
    paymentAdminRouter(config),
    saasAdminRouter,
  );
  app.use("/api/super-admin", authenticated, superAdminRouter);
  app.use("/api/attendance", authenticated, attendanceRouter);
  app.use("/api/analytics", authenticated, denyBranchManager, analyticsRouter);
  app.use("/api/debts", authenticated, debtsRouter);
  app.use(
    "/api/billing/automation",
    authenticated,
    // Monthly charge automation runs for the whole center.
    denyBranchManager,
    tuitionAutomation(config),
  );
  app.use("/api/billing", authenticated, billingRouter);
  app.use("/api/classrooms", authenticated, classroomsRouter);
  app.use("/api/schedules", authenticated, schedulesRouter);
  app.use("/api/groups", authenticated, groupsRouter);
  app.use("/api/leads", authenticated, leadsRouter);
  app.use("/api/trial-lessons", authenticated, trialsRouter);
  app.use("/api/follow-ups", authenticated, followUpsRouter);
  app.use(
    "/api/tuition-payments",
    authenticated,
    tuitionPaymentsRouter(config),
  );
  app.use(
    "/api/student/online-payments",
    authenticated,
    studentTuitionRouter(config),
  );
  app.use("/api/homework", authenticated, homeworkRouter);
  app.use("/api/discounts", authenticated, discountsRouter);
  app.use("/api/churn", authenticated, churnRouter);
  app.use("/api/progress", authenticated, progressRouter);
  app.use("/api/student/homework", authenticated, studentHomeworkRouter);
  app.use("/api/exams", authenticated, examsRouter);
  app.use("/api/student/exams", authenticated, studentExamsRouter);
  app.use("/api/certificates", authenticated, certificatesRouter(config));
  app.use("/api/branches", authenticated, branchesRouter);
  app.use(
    "/api/student/certificates",
    authenticated,
    studentCertificatesRouter(config),
  );
  // Public verification needs no session; codes are 128-bit random tokens.
  app.use(
    "/api/public/certificates",
    limiter(60, 60_000),
    publicCertificateRouter,
  );
  app.use("/api/student", authenticated, studentPortalRouter);
  app.use(
    "/api/students",
    authenticated,
    studentAccountsRouter,
    studentsRouter,
  );

  app.get(
    "/api/dashboard",
    authenticated,
    requireRoles("super_admin", "business_owner", "admin", "teacher"),
    async (req, res) => {
      const actor = principal(req);
      if (actor.role === "super_admin") {
        const [tenantCount, teamCount] = await Promise.all([
          Tenant.countDocuments({ active: true }).maxTimeMS(3_000),
          User.countDocuments({
            active: true,
            role: { $ne: "super_admin" },
          }).maxTimeMS(3_000),
        ]);
        res.json({
          scope: "platform",
          tenantCount,
          teamCount,
          adminCount: null,
          teacherCount: null,
          joinedAt: actor.user.createdAt.toISOString(),
        });
        return;
      }
      const scope = tenantScope(actor);
      if (actor.role === "teacher") {
        res.json({
          attendance: await attendanceSummary(actor),
          scope: "tenant",
          teamCount: null,
          adminCount: null,
          teacherCount: null,
          joinedAt: actor.user.createdAt.toISOString(),
        });
        return;
      }
      const branchId = managedBranch(actor);
      if (branchId) {
        // Branch managers get their own branch figures only.
        const staff = { ...scope, branchId, active: true };
        const groupIds = await managedGroupIds(actor);
        const [
          teamCount,
          adminCount,
          teacherCount,
          students,
          groups,
          scheduling,
          financial,
          debts,
        ] = await Promise.all([
          User.countDocuments({
            ...staff,
            role: { $in: ["admin", "teacher"] },
          }),
          User.countDocuments({ ...staff, role: "admin" }),
          User.countDocuments({ ...staff, role: "teacher" }),
          managedStudentCondition(actor).then((visible) =>
            studentStatistics(scope, visible),
          ),
          groupStatistics(scope, branchId),
          scheduleStatistics(scope, new Date(), branchId),
          billingSummary(scope, undefined, groupIds),
          debtSummary(scope, undefined, undefined, groupIds),
        ]);
        res.json({
          scope: "tenant",
          teamCount,
          adminCount,
          teacherCount,
          students,
          groups,
          scheduling,
          financial,
          debts,
          leads: await leadStatistics(scope, branchId),
          attendance: await attendanceSummary(actor),
          joinedAt: actor.user.createdAt.toISOString(),
        });
        return;
      }
      const [
        teamCount,
        adminCount,
        teacherCount,
        students,
        groups,
        scheduling,
        financial,
        debts,
      ] = await Promise.all([
        User.countDocuments({
          ...scope,
          active: true,
          role: { $in: ["business_owner", "admin", "teacher"] },
        }),
        User.countDocuments({ ...scope, active: true, role: "admin" }),
        User.countDocuments({ ...scope, active: true, role: "teacher" }),
        studentStatistics(scope),
        groupStatistics(scope),
        scheduleStatistics(scope),
        billingSummary(scope),
        debtSummary(scope),
      ]);
      res.json({
        scope: "tenant",
        teamCount,
        adminCount,
        teacherCount,
        students,
        groups,
        scheduling,
        financial,
        debts,
        leads: await leadStatistics(scope),
        attendance: await attendanceSummary(actor),
        joinedAt: actor.user.createdAt.toISOString(),
      });
    },
  );
  const teamAuth = [authenticated, requireRoles("business_owner", "admin")];
  /** Branch managers see the admins and teachers of their own branch. */
  const teamScope = (req: express.Request) => {
    const actor = principal(req),
      branchId = managedBranch(actor);
    return {
      ...tenantScope(actor),
      ...(branchId
        ? { branchId, role: { $in: ["admin", "teacher"] as Role[] } }
        : { role: { $in: ["business_owner", "admin", "teacher"] as Role[] } }),
    };
  };
  app.get("/api/team", ...teamAuth, async (req, res) => {
    const scope = teamScope(req);
    const pageValue = Number(req.query.page ?? 1);
    if (!Number.isSafeInteger(pageValue) || pageValue < 1 || pageValue > 10000)
      throw new AppError(400, "BAD_PAGE", "Sahifa raqami noto‘g‘ri.");
    const [users, total] = await Promise.all([
      User.find(scope)
        .sort({ createdAt: 1, _id: 1 })
        .skip((pageValue - 1) * 20)
        .limit(20),
      User.countDocuments(scope),
    ]);
    res.json({
      users: users.map(userView),
      total,
      page: pageValue,
      pageSize: 20,
    });
  });
  app.get("/api/team/:id", ...teamAuth, async (req, res) => {
    if (!mongoose.isObjectIdOrHexString(req.params.id))
      throw new AppError(404, "NOT_FOUND", "Foydalanuvchi topilmadi.");
    const user = await User.findOne({ _id: req.params.id, ...teamScope(req) });
    if (!user) throw new AppError(404, "NOT_FOUND", "Foydalanuvchi topilmadi.");
    res.json({ user: userView(user) });
  });
  // Only the owner moves staff between branches; this is what makes an admin
  // a branch manager, so it changes no password or session.
  app.patch(
    "/api/team/:id/branch",
    authenticated,
    requireRoles("business_owner"),
    async (req, res) => {
      if (!mongoose.isObjectIdOrHexString(req.params.id))
        throw new AppError(404, "NOT_FOUND", "Foydalanuvchi topilmadi.");
      const { branchId } = teamBranchSchema.parse(req.body);
      const scope = tenantScope(principal(req));
      const user = await User.findOne({
        _id: req.params.id,
        ...scope,
        role: { $in: ["admin", "teacher"] },
      });
      if (!user)
        throw new AppError(404, "NOT_FOUND", "Foydalanuvchi topilmadi.");
      if (branchId !== (user.branchId?.toString() ?? null))
        await assertAssignableBranch(scope.tenantId, branchId);
      user.set("branchId", branchId);
      await user.save();
      res.json({ user: userView(user) });
    },
  );
  app.post(
    "/api/team",
    ...teamAuth,
    limiter(20, 60 * 60_000),
    async (req, res) => {
      const input = teamSchema.parse(req.body);
      const actor = principal(req);
      if (!canCreateRole(actor.role, input.role))
        throw new AppError(
          403,
          "FORBIDDEN",
          "Bu rolni yaratish uchun ruxsat yo‘q.",
        );
      const scope = tenantScope(actor);
      const branchId = managedBranchInput(actor, input.branchId) ?? null;
      await assertAssignableBranch(scope.tenantId, branchId);
      const user = await User.create({
        name: input.name,
        email: input.email,
        role: input.role,
        branchId,
        passwordHash: await bcrypt.hash(input.password, 12),
        ...scope,
      });
      res.status(201).json({ user: userView(user) });
    },
  );
  // Reserve every API path before static files and the React Router fallback.
  app.use("/api", (_req, _res, next) => next(notFound()));
  if (options.frontendDist) serveFrontend(app, options.frontendDist);
  app.use((_req, _res, next) => next(notFound()));
  app.use(errorHandler);
  return app;
}
