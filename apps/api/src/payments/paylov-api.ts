import type { Config } from "../core/config.js";

// Minimal Paylov merchant (Subscribe) API client. Credentials are passed in
// already decrypted and are never logged; only error codes leave this module.
export type PaylovCredentials = {
  consumerKey: string;
  consumerSecret: string;
  username: string;
  password: string;
};

/** A definite answer from Paylov (it processed the request and refused it). */
export class PaylovApiError extends Error {
  constructor(
    public code: string,
    public httpStatus: number,
  ) {
    super(`Paylov API error: ${code}`);
  }
}
/** No definite answer (network, timeout, 5xx, malformed body): outcome unknown. */
export class PaylovUnavailable extends Error {
  constructor(public reason: string) {
    super(`Paylov API unavailable: ${reason}`);
  }
}

type Fetch = typeof fetch;
const tokens = new Map<string, { token: string; expiresAt: number }>();
/** Test hook: forget cached access tokens. */
export function resetPaylovTokens() {
  tokens.clear();
}

export type PaylovCard = {
  cardId: string;
  number: string;
  expireDate?: string;
  vendor?: string;
  processing?: string;
};
export type PaylovTransaction = {
  id: string;
  status: string;
  amount_in_tiyin?: number;
  amount?: number;
  account?: Record<string, unknown> | null;
  card_id?: string | null;
};

export function paylovClient(
  config: Config,
  credentials: PaylovCredentials,
  cacheKey: string,
  fetcher: Fetch = (...args) => fetch(...args),
) {
  const base = config.PAYLOV_API_URL.replace(/\/+$/, "");
  async function call(
    method: "GET" | "POST" | "DELETE",
    path: string,
    body?: object,
    auth?: string,
  ): Promise<{ status: number; json: Record<string, unknown> }> {
    let response: Response;
    try {
      response = await fetcher(`${base}${path}`, {
        method,
        redirect: "error",
        signal: AbortSignal.timeout(20_000),
        headers: {
          Accept: "application/json",
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...(auth ? { Authorization: auth } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch (error) {
      throw new PaylovUnavailable((error as Error)?.name ?? "fetch_failed");
    }
    if (response.status >= 500 || response.status === 429)
      throw new PaylovUnavailable(`http_${response.status}`);
    let json: unknown;
    try {
      json = await response.json();
    } catch {
      throw new PaylovUnavailable("malformed_body");
    }
    if (!json || typeof json !== "object")
      throw new PaylovUnavailable("malformed_body");
    return { status: response.status, json: json as Record<string, unknown> };
  }
  const errorCode = (json: Record<string, unknown>) => {
    const error = json.error;
    if (typeof error === "string") return error.toLowerCase();
    if (error && typeof error === "object") {
      const code = (error as { code?: unknown }).code;
      if (typeof code === "string" && code) return code.toLowerCase();
    }
    return null;
  };
  async function accessToken(force = false) {
    const cached = tokens.get(cacheKey);
    if (!force && cached && cached.expiresAt > Date.now() + 60_000)
      return cached.token;
    const basic = Buffer.from(
      `${credentials.consumerKey}:${credentials.consumerSecret}`,
    ).toString("base64");
    const { status, json } = await call(
      "POST",
      "/merchant/oauth2/token/",
      {
        grant_type: "password",
        username: credentials.username,
        password: credentials.password,
      },
      `Basic ${basic}`,
    );
    const token = json.access_token;
    if (status !== 200 || typeof token !== "string" || !token)
      throw new PaylovApiError(errorCode(json) ?? "invalid_grant", status);
    const ttl =
      typeof json.expires_in === "number" && json.expires_in > 0
        ? json.expires_in
        : 3600;
    tokens.set(cacheKey, { token, expiresAt: Date.now() + ttl * 1000 });
    return token;
  }
  /** Authorized call returning `result`; one retry with a fresh token on 401. */
  async function authorized(
    method: "GET" | "POST" | "DELETE",
    path: string,
    body?: object,
  ) {
    for (let attempt = 0; ; attempt++) {
      const token = await accessToken(attempt > 0);
      const { status, json } = await call(
        method,
        path,
        body,
        `Bearer ${token}`,
      );
      if (status === 401 && attempt === 0) {
        tokens.delete(cacheKey);
        continue;
      }
      const code = errorCode(json);
      if (code || status >= 400)
        throw new PaylovApiError(code ?? `http_${status}`, status);
      return json.result !== undefined ? json.result : json;
    }
  }
  const asObject = (value: unknown) =>
    value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  return {
    async createBindLink(userId: string, returnUrl: string) {
      const r = asObject(
        await authorized("POST", "/merchant/userCard/createBindLink/", {
          userId,
          returnUrl,
        }),
      );
      if (typeof r.token !== "string" || typeof r.bindUrl !== "string")
        throw new PaylovUnavailable("malformed_body");
      const url = new URL(r.bindUrl);
      if (url.protocol !== "https:" || !url.hostname.endsWith("paylov.uz"))
        throw new PaylovUnavailable("unexpected_bind_url");
      return {
        token: r.token,
        bindUrl: url.toString(),
        expiresAt:
          typeof r.expiresAt === "string" ? new Date(r.expiresAt) : null,
      };
    },
    async bindStatus(token: string) {
      const r = asObject(
        await authorized(
          "GET",
          `/merchant/userCard/bindSession/${encodeURIComponent(token)}/status/`,
        ),
      );
      const card = asObject(r.card);
      return {
        state: typeof r.state === "string" ? r.state : "unknown",
        card:
          typeof card.cardId === "string" && typeof card.number === "string"
            ? ({
                cardId: card.cardId,
                number: card.number,
                expireDate:
                  typeof card.expireDate === "string"
                    ? card.expireDate
                    : undefined,
                vendor:
                  typeof card.vendor === "string" ? card.vendor : undefined,
                processing:
                  typeof card.processing === "string"
                    ? card.processing
                    : undefined,
              } satisfies PaylovCard)
            : null,
      };
    },
    async deleteCard(cardId: string) {
      await authorized(
        "DELETE",
        `/merchant/userCard/deleteUserCard/?userCardId=${encodeURIComponent(cardId)}`,
      );
    },
    async createReceipt(
      userId: string,
      amountUZS: number,
      account: Record<string, string>,
    ) {
      const r = asObject(
        await authorized("POST", "/merchant/receipts/create/", {
          userId,
          amount: amountUZS,
          account,
        }),
      );
      if (typeof r.transactionId !== "string" || !r.transactionId)
        throw new PaylovUnavailable("malformed_body");
      return r.transactionId;
    },
    async payReceipt(transactionId: string, cardId: string, userId: string) {
      await authorized("POST", "/merchant/receipts/pay/", {
        transactionId,
        cardId,
        userId,
      });
    },
    async transaction(id: string): Promise<PaylovTransaction | null> {
      const r = asObject(
        await authorized(
          "GET",
          `/merchant/getTransactions/?id=${encodeURIComponent(id)}`,
        ),
      );
      const list = Array.isArray(r.transactions) ? r.transactions : [];
      const found = list
        .map(asObject)
        .find((t) => t.id === id && typeof t.status === "string");
      return found ? (found as unknown as PaylovTransaction) : null;
    },
  };
}
export type PaylovClient = ReturnType<typeof paylovClient>;
