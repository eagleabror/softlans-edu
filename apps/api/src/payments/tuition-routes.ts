import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import type { Config } from "../core/config.js";
import { AppError } from "../core/errors.js";
import { Student } from "../core/models.js";
import { principal, requireRoles, tenantScope } from "../auth/security.js";
import { verifiedSecurityMutation } from "../auth/mfa-security.js";
import { CashAccount } from "../cash/cash-models.js";
import { Charge } from "../billing/billing-models.js";
import { groupCondition, managedGroupIds } from "../branches/branch-access.js";
import { openPaymentSecret, sealPaymentSecret } from "./payment-crypto.js";
import {
  TuitionGateway,
  TuitionOrder,
  type TuitionGatewayDoc,
} from "./tuition-models.js";
import {
  availableTuitionProviders,
  createTuitionOrder,
  paylovApiBinding,
  tuitionBinding,
  tuitionCheckoutUrl,
  tuitionOrderView,
} from "./tuition-service.js";
import {
  checkCardBinding,
  listSavedCards,
  payWithSavedCard,
  refusalMessage,
  removeSavedCard,
  setAutopay,
  startCardBinding,
} from "./paylov-subscribe.js";

const provider = z.enum(["payme", "click", "paylov"]);
const objectId = z.string().regex(/^[a-f0-9]{24}$/i);
const identifier = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{1,100}$/);
const orderInput = z
  .object({
    chargeId: objectId,
    provider,
    idempotencyKey: z.string().uuid(),
  })
  .strict();
const printable = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[\x21-\x7e]+$/);
const gatewayInput = z
  .object({
    merchantId: identifier,
    serviceId: z
      .string()
      .regex(/^\d{1,30}$/)
      .optional(),
    login: identifier.optional(),
    secret: z
      .string()
      .min(8)
      .max(256)
      .regex(/^[\x21-\x7e]+$/)
      .optional(),
    cashAccountId: objectId,
    enabled: z.boolean(),
    sandbox: z.boolean(),
    revision: z.number().int().min(0),
    password: z.string().min(1).max(72),
    code: z.string().max(64).optional(),
    // Paylov Subscribe API (saved cards, autopay); optional, Paylov only.
    apiConsumerKey: printable.optional(),
    apiConsumerSecret: printable.optional(),
    apiUsername: printable.optional(),
    apiPassword: printable.optional(),
  })
  .strict();
const limiter = () =>
  rateLimit({
    windowMs: 60_000,
    limit: 60,
    keyGenerator: (req) => principal(req).userId.toString(),
    standardHeaders: "draft-8",
    legacyHeaders: false,
  });
const missing = () => new AppError(404, "NOT_FOUND", "Ma’lumot topilmadi.");

function gatewayView(g: TuitionGatewayDoc, config: Config) {
  return {
    provider: g.provider,
    sandbox: g.sandbox,
    enabled: g.enabled,
    merchantId: g.merchantId,
    serviceId: g.serviceId,
    login: g.login,
    cashAccountId: g.cashAccountId.toString(),
    secretConfigured: true,
    subscribeConfigured: Boolean(g.apiCredentials),
    revision: g.revision,
    used: g.used,
    lastCallbackAt: g.lastCallbackAt?.toISOString() ?? null,
    lastError: g.lastError,
    callbackUrl: `${config.APP_ORIGIN}/api/integrations/tuition/${g.provider}/${g._id}`,
  };
}

/** Center staff: merchant settings, payment links and the online payment log. */
export function tuitionPaymentsRouter(config: Config) {
  const router = Router();
  router.use(requireRoles("business_owner", "admin"), limiter());
  const scope = (req: Express.Request) => tenantScope(principal(req));

  router.get("/gateways", requireRoles("business_owner"), async (req, res) => {
    const rows = await TuitionGateway.find(scope(req))
      .select("+apiCredentials")
      .sort({ provider: 1 });
    res.json({
      encryptionAvailable: Boolean(config.PAYMENT_CREDENTIALS_ENCRYPTION_KEY),
      gateways: rows.map((g) => gatewayView(g, config)),
    });
  });

  router.patch(
    "/gateways/:provider",
    requireRoles("business_owner"),
    async (req, res) => {
      const name = provider.parse(req.params.provider),
        input = gatewayInput.parse(req.body),
        tenant = scope(req);
      const apiFields = {
        consumerKey: input.apiConsumerKey,
        consumerSecret: input.apiConsumerSecret,
        username: input.apiUsername,
        password: input.apiPassword,
      };
      const apiTouched = Object.values(apiFields).some(Boolean);
      if (
        (name !== "paylov" && apiTouched) ||
        (name === "click" && (!input.serviceId || input.login)) ||
        (name !== "click" && (!input.login || input.serviceId)) ||
        (name === "paylov" &&
          !z.string().uuid().safeParse(input.merchantId).success)
      )
        throw new AppError(
          400,
          "INVALID_PROVIDER_FIELDS",
          "Provayder rekvizitlarini tekshiring.",
        );
      const gateway = await verifiedSecurityMutation(
        config,
        req,
        async (_user, session) => {
          const account = await CashAccount.findOne({
            ...tenant,
            _id: input.cashAccountId,
            kind: "bank",
            active: true,
            openingDate: { $ne: null },
          }).session(session);
          if (!account)
            throw new AppError(
              400,
              "CASH_ACCOUNT_REQUIRED",
              "Boshlang‘ich qoldig‘i belgilangan faol bank hisobini tanlang.",
            );
          let row = await TuitionGateway.findOne({ ...tenant, provider: name })
            .select("+secret +apiCredentials")
            .session(session);
          if ((row?.revision ?? 0) !== input.revision)
            throw new AppError(
              409,
              "SETTINGS_CHANGED",
              "Sozlamalar o‘zgargan. Sahifani yangilang.",
            );
          if (
            row?.used &&
            (row.merchantId !== input.merchantId ||
              row.serviceId !== (input.serviceId ?? "") ||
              row.sandbox !== input.sandbox)
          )
            throw new AppError(
              409,
              "MERCHANT_IN_USE",
              "Ishlatilgan merchant, service ID va test rejimini almashtirib bo‘lmaydi.",
            );
          if (!row && !input.secret)
            throw new AppError(
              400,
              "SECRET_REQUIRED",
              "Maxfiy kalitni kiriting.",
            );
          row ??= new TuitionGateway({
            ...tenant,
            provider: name,
            revision: 0,
            cashAccountId: account._id,
          });
          row.set({
            merchantId: input.merchantId,
            serviceId: input.serviceId ?? "",
            login: input.login ?? "",
            enabled: input.enabled,
            sandbox: input.sandbox,
            cashAccountId: account._id,
          });
          if (input.secret)
            row.secret = sealPaymentSecret(
              input.secret,
              tuitionBinding(row),
              config,
            );
          // Verify retained ciphertext too; never enable an unreadable key.
          openPaymentSecret(row.secret, tuitionBinding(row), config);
          if (apiTouched) {
            // Secrets left blank keep their stored values.
            const stored = row.apiCredentials
              ? (JSON.parse(
                  openPaymentSecret(
                    row.apiCredentials,
                    paylovApiBinding(row),
                    config,
                  ),
                ) as Record<string, string>)
              : {};
            const merged = {
              consumerKey: apiFields.consumerKey ?? stored.consumerKey,
              consumerSecret: apiFields.consumerSecret ?? stored.consumerSecret,
              username: apiFields.username ?? stored.username,
              password: apiFields.password ?? stored.password,
            };
            if (Object.values(merged).some((v) => !v))
              throw new AppError(
                400,
                "API_CREDENTIALS_INCOMPLETE",
                "Subscribe API uchun to‘rtala rekvizitni kiriting.",
              );
            row.apiCredentials = sealPaymentSecret(
              JSON.stringify(merged),
              paylovApiBinding(row),
              config,
            );
          }
          row.revision++;
          await row.save({ session });
          return gatewayView(row, config);
        },
        true,
        true,
      );
      res.json({ gateway });
    },
  );

  router.get("/providers", async (req, res) =>
    res.json({
      providers: await availableTuitionProviders(scope(req).tenantId, config),
    }),
  );

  // Staff create a checkout link to send to a parent who has no portal access.
  router.post("/orders", async (req, res) => {
    const input = orderInput.parse(req.body);
    // A branch manager may only send links for their branch groups' charges.
    const groupIds = await managedGroupIds(principal(req));
    if (
      groupIds &&
      !(await Charge.exists({
        ...scope(req),
        ...groupCondition(groupIds),
        _id: input.chargeId,
      }))
    )
      throw new AppError(404, "NOT_FOUND", "Ma’lumot topilmadi.");
    const order = await createTuitionOrder(
      input,
      scope(req).tenantId,
      principal(req).userId,
      config,
    );
    res.status(201).json({
      order: tuitionOrderView(order),
      checkoutUrl: await tuitionCheckoutUrl(order, config),
    });
  });

  router.get("/orders", async (req, res) => {
    const q = z
      .object({
        page: z.coerce.number().int().min(1).max(10000).default(1),
        review: z.enum(["true"]).optional(),
      })
      .strict()
      .parse(req.query);
    const groupIds = await managedGroupIds(principal(req));
    const filter = {
      ...scope(req),
      ...(groupIds
        ? {
            chargeId: {
              $in: await Charge.find({
                ...scope(req),
                ...groupCondition(groupIds),
              }).distinct("_id"),
            },
          }
        : {}),
      ...(q.review
        ? { fulfillmentError: { $ne: "" }, reviewResolvedAt: null }
        : {}),
    };
    const [rows, total] = await Promise.all([
      TuitionOrder.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((q.page - 1) * 20)
        .limit(20),
      TuitionOrder.countDocuments(filter),
    ]);
    const students = await Student.find({
      ...scope(req),
      _id: { $in: rows.map((o) => o.studentId) },
    }).select("firstName lastName");
    res.json({
      orders: rows.map((o) => {
        const s = students.find((x) => x._id.equals(o.studentId));
        return {
          ...tuitionOrderView(o),
          studentName: s ? `${s.firstName} ${s.lastName}` : "—",
        };
      }),
      total,
      page: q.page,
      pageSize: 20,
    });
  });

  router.post(
    "/orders/:id/resolve",
    requireRoles("business_owner"),
    async (req, res) => {
      const input = z
        .object({
          note: z.string().trim().min(3).max(500),
          confirmed: z.literal(true),
        })
        .strict()
        .parse(req.body);
      const order = await TuitionOrder.findOneAndUpdate(
        {
          ...scope(req),
          _id: objectId.parse(req.params.id),
          fulfillmentError: { $ne: "" },
          reviewResolvedAt: null,
        },
        { $set: { reviewResolvedAt: new Date(), reviewNote: input.note } },
        { returnDocument: "after" },
      );
      if (!order) throw missing();
      res.json({ order: tuitionOrderView(order) });
    },
  );
  return router;
}

/** Student portal: pay the remaining balance of one's own charge online. */
export function studentTuitionRouter(config: Config) {
  const router = Router();
  router.use(requireRoles("student"), limiter());
  const scope = (req: Express.Request) => {
    const actor = principal(req);
    if (!actor.user.studentId) throw missing();
    return { ...tenantScope(actor), studentId: actor.user.studentId };
  };
  router.get("/", async (req, res) => {
    const s = scope(req);
    const [providers, cards] = await Promise.all([
      availableTuitionProviders(s.tenantId, config),
      listSavedCards(s, config),
    ]);
    res.json({
      providers,
      cardPayments: cards.available,
      cards: cards.cards,
    });
  });
  // Paylov Subscribe: bind a card on Paylov's page, then pay with it.
  router.post("/cards/bind", async (req, res) => {
    z.object({})
      .strict()
      .parse(req.body ?? {});
    res
      .status(201)
      .json(await startCardBinding(scope(req), principal(req).userId, config));
  });
  router.post("/cards/bind/:id/check", async (req, res) =>
    res.json(
      await checkCardBinding(
        scope(req),
        objectId.parse(req.params.id),
        principal(req).userId,
        config,
      ),
    ),
  );
  router.patch("/cards/:id", async (req, res) => {
    const input = z.object({ autopay: z.boolean() }).strict().parse(req.body);
    res.json({
      card: await setAutopay(
        scope(req),
        objectId.parse(req.params.id),
        input.autopay,
      ),
    });
  });
  router.delete("/cards/:id", async (req, res) => {
    await removeSavedCard(scope(req), objectId.parse(req.params.id), config);
    res.status(204).end();
  });
  router.post("/cards/:id/pay", async (req, res) => {
    const input = z
      .object({ chargeId: objectId, idempotencyKey: z.string().uuid() })
      .strict()
      .parse(req.body);
    const outcome = await payWithSavedCard(
      scope(req),
      { cardId: objectId.parse(req.params.id), ...input },
      principal(req).userId,
      config,
    );
    res.json({
      ...outcome,
      ...(outcome.state === "failed"
        ? { message: refusalMessage(outcome.code ?? "") }
        : {}),
    });
  });
  router.post("/orders", async (req, res) => {
    const s = scope(req),
      input = orderInput.parse(req.body);
    const order = await createTuitionOrder(
      input,
      s.tenantId,
      principal(req).userId,
      config,
      s.studentId,
    );
    res.status(201).json({
      order: tuitionOrderView(order),
      checkoutUrl: await tuitionCheckoutUrl(order, config),
    });
  });
  router.get("/orders/:id", async (req, res) => {
    const order = await TuitionOrder.findOne({
      ...scope(req),
      _id: objectId.parse(req.params.id),
    });
    if (!order) throw missing();
    res.json({
      order: tuitionOrderView(order),
      checkoutUrl: await tuitionCheckoutUrl(order, config),
    });
  });
  return router;
}
