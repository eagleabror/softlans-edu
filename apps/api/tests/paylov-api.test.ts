import { beforeEach, describe, expect, it } from "vitest";
import { parseConfig } from "../src/core/config.js";
import {
  paylovClient,
  PaylovApiError,
  PaylovUnavailable,
  resetPaylovTokens,
} from "../src/payments/paylov-api.js";

const config = parseConfig({
  NODE_ENV: "test",
  APP_ORIGIN: "http://localhost:5173",
  MONGODB_URI: "mongodb://localhost/test",
  JWT_SECRET: "s".repeat(48),
});
const credentials = {
  consumerKey: "ck",
  consumerSecret: "cs",
  username: "merchant",
  password: "Synthetic-pass-1!",
};
type Call = { url: string; init: RequestInit };
function fake(
  handler: (url: string, init: RequestInit) => [number, unknown] | Error,
) {
  const calls: Call[] = [];
  const fetcher = (async (input: string | URL, init: RequestInit = {}) => {
    calls.push({ url: String(input), init });
    const out = handler(String(input), init);
    if (out instanceof Error) throw out;
    return new Response(JSON.stringify(out[1]), { status: out[0] });
  }) as typeof fetch;
  return { calls, fetcher };
}
const token = [
  200,
  { access_token: "at-1", token_type: "Bearer", expires_in: 3600 },
] as [number, unknown];

beforeEach(() => resetPaylovTokens());

describe("paylov api client", () => {
  it("authenticates with Basic consumer credentials and caches the token", async () => {
    const { calls, fetcher } = fake((url) =>
      url.endsWith("/oauth2/token/")
        ? token
        : [200, { result: { transactionId: "t-1" }, error: null }],
    );
    const client = paylovClient(config, credentials, "g1", fetcher);
    expect(
      await client.createReceipt("student-1", 1000, { order_id: "o" }),
    ).toBe("t-1");
    await client.createReceipt("student-1", 1000, { order_id: "o" });
    expect(calls.map((c) => new URL(c.url).pathname)).toEqual([
      "/merchant/oauth2/token/",
      "/merchant/receipts/create/",
      "/merchant/receipts/create/",
    ]);
    const auth = (calls[0]!.init.headers as Record<string, string>)
      .Authorization;
    expect(auth).toBe(`Basic ${Buffer.from("ck:cs").toString("base64")}`);
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      grant_type: "password",
      username: "merchant",
      password: "Synthetic-pass-1!",
    });
    expect(
      (calls[1]!.init.headers as Record<string, string>).Authorization,
    ).toBe("Bearer at-1");
    expect(JSON.parse(String(calls[1]!.init.body))).toEqual({
      userId: "student-1",
      amount: 1000,
      account: { order_id: "o" },
    });
  });

  it("refreshes the token once on 401", async () => {
    let first = true;
    const { calls, fetcher } = fake((url) => {
      if (url.endsWith("/oauth2/token/")) return token;
      if (first) {
        first = false;
        return [401, { result: null, error: { code: "invalid_token" } }];
      }
      return [200, { result: { transactionId: "t-2" }, error: null }];
    });
    const client = paylovClient(config, credentials, "g2", fetcher);
    expect(await client.createReceipt("u", 1, {})).toBe("t-2");
    expect(calls.filter((c) => c.url.endsWith("/oauth2/token/"))).toHaveLength(
      2,
    );
  });

  it("separates definite refusals from unknown outcomes", async () => {
    const refuse = fake((url) =>
      url.endsWith("/oauth2/token/")
        ? token
        : [
            400,
            {
              result: null,
              error: { code: "INSUFFICIENT_FUNDS", message: "x" },
            },
          ],
    );
    await expect(
      paylovClient(config, credentials, "g3", refuse.fetcher).payReceipt(
        "t",
        "c",
        "u",
      ),
    ).rejects.toMatchObject({ code: "insufficient_funds" });
    await expect(
      paylovClient(config, credentials, "g3", refuse.fetcher).payReceipt(
        "t",
        "c",
        "u",
      ),
    ).rejects.toBeInstanceOf(PaylovApiError);

    const down = fake((url) =>
      url.endsWith("/oauth2/token/") ? token : [502, { error: "bad" }],
    );
    await expect(
      paylovClient(config, credentials, "g4", down.fetcher).payReceipt(
        "t",
        "c",
        "u",
      ),
    ).rejects.toBeInstanceOf(PaylovUnavailable);
    const timeout = fake((url) =>
      url.endsWith("/oauth2/token/") ? token : new Error("TimeoutError"),
    );
    await expect(
      paylovClient(config, credentials, "g5", timeout.fetcher).payReceipt(
        "t",
        "c",
        "u",
      ),
    ).rejects.toBeInstanceOf(PaylovUnavailable);
  });

  it("only accepts Paylov-hosted bind pages and reads transactions by id", async () => {
    let bindUrl = "https://my.paylov.uz/card-bind/?token=abc";
    const { fetcher } = fake((url) => {
      if (url.endsWith("/oauth2/token/")) return token;
      if (url.includes("createBindLink"))
        return [
          200,
          {
            result: {
              token: "abc",
              bindUrl,
              expiresAt: "2026-12-25T12:20:00Z",
            },
            error: null,
          },
        ];
      return [
        200,
        {
          result: {
            totalTransaction: 1,
            transactions: [
              { id: "tx-1", status: "payed", amount_in_tiyin: 100000 },
            ],
          },
          error: null,
        },
      ];
    });
    const client = paylovClient(config, credentials, "g6", fetcher);
    expect((await client.createBindLink("u", "https://x/back")).bindUrl).toBe(
      bindUrl,
    );
    bindUrl = "https://evil.example/card-bind";
    await expect(
      client.createBindLink("u", "https://x/back"),
    ).rejects.toBeInstanceOf(PaylovUnavailable);
    expect(await client.transaction("tx-1")).toMatchObject({
      status: "payed",
      amount_in_tiyin: 100000,
    });
    expect(await client.transaction("tx-2")).toBeNull();
  });
});
