import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

// Execute the actual checked-in workflow JavaScript, with no network, credentials,
// or database. Timers are immediate; a finite response queue catches cursor loops.
async function run(
  name:
    "tuition-billing" | "payroll-monthly" | "notifications" | "tuition-autopay",
  replies: (Response | Error)[],
  dryRun = false,
  eventName = "schedule",
) {
  const yaml = readFileSync(
    new URL(`../../../.github/workflows/${name}.yml`, import.meta.url),
    "utf8",
  );
  const source = yaml.split("<<'JS'\n")[1]!.split("          JS")[0]!;
  const calls: { url: string; body: object }[] = [];
  const logs: string[] = [];
  const promise = runInNewContext(`(async () => { ${source}\n })()`, {
    URL,
    AbortSignal,
    process: {
      env: {
        GITHUB_EVENT_NAME: eventName,
        BILLING_DRY_RUN: String(dryRun),
        PAYROLL_DRY_RUN: String(dryRun),
        BILLING_SCHEDULER_URL:
          "https://synthetic.invalid/api/internal/billing/run",
        BILLING_SCHEDULER_SECRET: "synthetic-only",
        PAYROLL_SCHEDULER_URL:
          "https://synthetic.invalid/api/internal/payroll/run",
        PAYROLL_SCHEDULER_SECRET: "synthetic-only",
        NOTIFICATION_SCHEDULER_URL:
          "https://synthetic.invalid/api/internal/notifications/run",
        NOTIFICATION_SCHEDULER_SECRET: "synthetic-only",
        AUTOPAY_SCHEDULER_URL:
          "https://synthetic.invalid/api/internal/billing/autopay",
      },
    },
    console: { log: (line: string) => logs.push(line) },
    setTimeout: (fn: () => void) => fn(),
    fetch: async (url: URL, options: RequestInit) => {
      calls.push({ url: url.href, body: JSON.parse(options.body as string) });
      if (calls.length > 6)
        throw new Error("Synthetic request budget exhausted");
      expect(options.method).toBe("POST");
      expect(options.redirect).toBe("error");
      expect(options.signal).toBeInstanceOf(AbortSignal);
      expect((options.headers as Record<string, string>).Authorization).toBe(
        "Bearer synthetic-only",
      );
      const next = replies.shift();
      if (!next) throw new Error("Unexpected extra scheduler request");
      if (next instanceof Error) throw next;
      return next;
    },
  });
  return { promise, calls, logs };
}
const bill = (extra = {}, status = 200) =>
  Response.json(
    {
      month: "2026-11",
      created: 1,
      skipped: 0,
      wouldCreate: 0,
      deferred: 0,
      status: "completed",
      failed: 0,
      errors: [],
      dryRun: false,
      nextCursor: null,
      ...extra,
    },
    { status },
  );
const payroll = (extra = {}, status = 200) =>
  Response.json(
    {
      month: "2026-10",
      status: "completed",
      dryRun: false,
      created: 1,
      preserved: 0,
      exceptions: 0,
      nextCursor: null,
      ...extra,
    },
    { status },
  );
const cursor = "a".repeat(24);

describe("billing workflow completion", () => {
  it("sends dry-run through every cursor and rejects an acknowledgement of writes", async () => {
    const r = await run(
      "tuition-billing",
      [
        bill({ dryRun: true, created: 0, wouldCreate: 2, nextCursor: cursor }),
        bill({ dryRun: true, created: 0, wouldCreate: 1 }),
      ],
      true,
      "workflow_dispatch",
    );
    await r.promise;
    expect(r.calls.map((c) => c.body)).toEqual([
      { dryRun: true },
      { after: cursor, dryRun: true },
    ]);
    const bad = await run("tuition-billing", [bill()], true);
    await expect(bad.promise).rejects.toThrow();
  });
  it.each([
    ["schedule", "true", false, "main", true, true],
    ["schedule", "false", true, "main", true, false],
    ["schedule", "", false, "main", true, false],
    ["workflow_dispatch", "false", true, "main", true, true],
    ["workflow_dispatch", "", true, "main", true, true],
    ["workflow_dispatch", "true", false, "main", true, false],
    ["workflow_dispatch", "false", false, "main", true, false],
    ["workflow_dispatch", "false", true, "other", true, false],
    ["workflow_dispatch", "false", true, "main", false, false],
    ["schedule", "true", false, "other", true, false],
    ["schedule", "true", false, "main", false, false],
    ["push", "true", true, "main", true, false],
  ] as const)(
    "gates %s, opt-in=%s, dry-run=%s, branch=%s, URL present=%s",
    (event, enabled, dryRun, branch, hasUrl, allowed) => {
      const yaml = readFileSync(
        new URL(
          "../../../.github/workflows/tuition-billing.yml",
          import.meta.url,
        ),
        "utf8",
      );
      expect(yaml).toContain("default: true");
      const gate = yaml.match(/^ {4}if: >-\n\s+\$\{\{([\s\S]+?)\}\}/m)?.[1];
      expect(gate).toBeDefined();
      // This expression uses only equality and logical operators on string/boolean contexts.
      expect(
        runInNewContext(gate!, {
          github: { event_name: event, ref: `refs/heads/${branch}` },
          vars: {
            BILLING_SCHEDULER_ENABLED: enabled,
            BILLING_SCHEDULER_URL: hasUrl ? "https://synthetic.invalid" : "",
          },
          inputs: { dry_run: dryRun },
        }),
      ).toBe(allowed);
    },
  );
  it("defensively rejects a manual write before sending a request", async () => {
    const r = await run("tuition-billing", [], false, "workflow_dispatch");
    await expect(r.promise).rejects.toThrow(
      "Manual billing runs must be dry-run",
    );
    expect(r.calls).toHaveLength(0);
  });

  it("follows every tenant cursor and ends only on an explicit null", async () => {
    const r = await run("tuition-billing", [
      bill({ nextCursor: cursor }),
      bill(),
    ]);
    await r.promise;
    expect(r.calls.map((c) => c.body)).toEqual([
      { dryRun: false },
      { after: cursor, dryRun: false },
    ]);
    expect(r.logs).toHaveLength(2);
    expect(r.logs.join()).not.toContain("synthetic-only");
  });
  it.each([202, 204])("rejects HTTP %i as completion", async (status) => {
    const response =
      status === 204 ? new Response(null, { status }) : bill({}, status);
    const r = await run("tuition-billing", [response]);
    await expect(r.promise).rejects.toThrow();
  });
  it.each([
    {},
    { month: "2026-11", created: 0, skipped: 0 },
    { month: "bad" },
    { created: -1 },
    { skipped: 0.5 },
    { nextCursor: "" },
  ])("rejects incomplete or invalid acknowledgements %j", async (body) => {
    const response =
      Object.keys(body).length === 0 ||
      (!Object.hasOwn(body, "nextCursor") &&
        Object.hasOwn(body, "skipped") &&
        Object.hasOwn(body, "month"))
        ? Response.json(body)
        : bill(body);
    const r = await run("tuition-billing", [response]);
    await expect(r.promise).rejects.toThrow();
  });
  it("rejects repeated cursors before submitting another batch", async () => {
    const r = await run("tuition-billing", [
      bill({ nextCursor: cursor }),
      bill({ nextCursor: cursor }),
      bill(),
    ]);
    await expect(r.promise).rejects.toThrow();
    expect(r.calls).toHaveLength(2);
  });
  it("fails if the Tashkent month changes between batches", async () => {
    const r = await run("tuition-billing", [
      bill({ nextCursor: cursor }),
      bill({ month: "2026-12" }),
    ]);
    await expect(r.promise).rejects.toThrow();
  });
  it("retries ambiguous transport failure and 503 at the same cursor", async () => {
    const r = await run("tuition-billing", [
      bill({ nextCursor: cursor }),
      new Error("synthetic timeout"),
      new Response(null, { status: 503 }),
      bill(),
    ]);
    await r.promise;
    expect(r.calls.map((c) => c.body)).toEqual([
      { dryRun: false },
      { after: cursor, dryRun: false },
      { after: cursor, dryRun: false },
      { after: cursor, dryRun: false },
    ]);
  });
  it("stops after three transient failures and does not retry 401", async () => {
    for (const status of [503, 401]) {
      const r = await run(
        "tuition-billing",
        Array.from({ length: 3 }, () => new Response(null, { status })),
      );
      await expect(r.promise).rejects.toThrow();
      expect(r.calls).toHaveLength(status === 503 ? 3 : 1);
    }
  });
});

describe("payroll workflow completion", () => {
  it("pins the returned month while following tenant and teacher cursors", async () => {
    const nextCursor = { tenantId: cursor, afterTeacher: "b".repeat(24) };
    const r = await run("payroll-monthly", [
      payroll({ status: "processing", nextCursor }),
      payroll(),
    ]);
    await r.promise;
    expect(r.calls.map((c) => c.body)).toEqual([
      { dryRun: false },
      { dryRun: false, month: "2026-10", cursor: nextCursor },
    ]);
    expect(
      r.calls.every((c) => c.url.endsWith("/api/internal/payroll/run")),
    ).toBe(true);
  });
  it.each([
    payroll({}, 202),
    Response.json({}),
    payroll({ status: "processing" }),
    payroll({ exceptions: 1, status: "exceptions" }),
  ])("rejects non-completion or exceptions", async (response) => {
    const r = await run("payroll-monthly", [response]);
    await expect(r.promise).rejects.toThrow();
  });
  it("retries transport failure and preserves draft-only request shape", async () => {
    const r = await run("payroll-monthly", [
      new Error("synthetic timeout"),
      payroll(),
    ]);
    await r.promise;
    expect(r.calls.map((c) => c.body)).toEqual([
      { dryRun: false },
      { dryRun: false },
    ]);
  });
  it("treats not_due as a valid no-op rather than proof of draft creation", async () => {
    const r = await run("payroll-monthly", [
      payroll({ status: "not_due", created: 0 }),
    ]);
    await r.promise;
    expect(r.logs.join()).toContain("not_due");
  });
});

describe("Phase C payroll workflow safety", () => {
  it("requires main + explicit enablement and defaults manual dispatch to preview", () => {
    const yaml = readFileSync(
      new URL(
        "../../../.github/workflows/payroll-monthly.yml",
        import.meta.url,
      ),
      "utf8",
    );
    expect(yaml).toContain("github.ref == 'refs/heads/main'");
    expect(yaml).toContain("vars.PAYROLL_SCHEDULER_ENABLED == 'true'");
    expect(yaml).toContain("default: true");
  });
  it("propagates dry-run through tenant/teacher cursors and refuses a write acknowledgement", async () => {
    const nextCursor = { tenantId: cursor, afterTeacher: "b".repeat(24) };
    const r = await run(
      "payroll-monthly",
      [
        payroll({ dryRun: true, created: 0, status: "processing", nextCursor }),
        payroll({ dryRun: true, created: 0 }),
      ],
      true,
    );
    await r.promise;
    expect(r.calls.map((c) => c.body)).toEqual([
      { dryRun: true },
      { dryRun: true, month: "2026-10", cursor: nextCursor },
    ]);
    const bad = await run("payroll-monthly", [payroll()], true);
    await expect(bad.promise).rejects.toThrow();
  });
  it("stops repeated cursors and invalid month transitions", async () => {
    const nextCursor = { tenantId: cursor };
    for (const second of [
      payroll({ nextCursor }),
      payroll({ month: "2026-11" }),
    ]) {
      const r = await run("payroll-monthly", [payroll({ nextCursor }), second]);
      await expect(r.promise).rejects.toThrow();
      expect(r.calls).toHaveLength(2);
    }
  });
  it("retries 503 at the same cursor but never retries unauthorized requests", async () => {
    const r = await run("payroll-monthly", [
      new Response(null, { status: 503 }),
      payroll(),
    ]);
    await r.promise;
    expect(r.calls.map((c) => c.body)).toEqual([
      { dryRun: false },
      { dryRun: false },
    ]);
    const unauthorized = await run("payroll-monthly", [
      new Response(null, { status: 401 }),
    ]);
    await expect(unauthorized.promise).rejects.toThrow();
    expect(unauthorized.calls).toHaveLength(1);
  });
});
it("billing follows partial batches but fails visibly after finishing healthy tenants", async () => {
  const r = await run("tuition-billing", [
    bill({
      status: "partial",
      failed: 1,
      errors: [{ tenantId: cursor, code: "BILLING_OWNER_REQUIRED" }],
      nextCursor: cursor,
    }),
    bill(),
  ]);
  await expect(r.promise).rejects.toThrow("tenant failures");
  expect(r.calls).toHaveLength(2);
  expect(r.logs.join()).toContain("BILLING_OWNER_REQUIRED");
  expect(r.logs.join()).not.toContain(cursor);
});
it.each([
  { errors: null },
  { failed: 1 },
  {
    status: "completed",
    failed: 1,
    errors: [{ tenantId: cursor, code: "BILLING_OWNER_REQUIRED" }],
  },
  {
    status: "partial",
    failed: 1,
    errors: [{ tenantId: cursor, code: "secret" }],
  },
])("rejects invalid billing failure acknowledgement %j", async (extra) => {
  const r = await run("tuition-billing", [bill(extra)]);
  await expect(r.promise).rejects.toThrow();
});

describe("notification automation workflow", () => {
  const notify = (status: string, code = 202) =>
    Response.json({ status }, { status: code });
  it("is opt-in on main and polls every 10 minutes", () => {
    const yaml = readFileSync(
      new URL("../../../.github/workflows/notifications.yml", import.meta.url),
      "utf8",
    );
    expect(yaml).toContain("github.ref == 'refs/heads/main'");
    expect(yaml).toContain("vars.NOTIFICATION_SCHEDULER_ENABLED == 'true'");
    expect(yaml).toContain("cron: '*/10 * * * *'");
    expect(yaml).toContain("secrets.NOTIFICATION_SCHEDULER_SECRET");
  });
  it("accepts admitted and already-running acknowledgements", async () => {
    for (const status of ["accepted", "already_running_or_rate_limited"]) {
      const r = await run("notifications", [notify(status)]);
      await r.promise;
      expect(r.calls).toEqual([
        {
          url: "https://synthetic.invalid/api/internal/notifications/run",
          body: {},
        },
      ]);
      expect(r.logs.join()).toContain(status);
    }
  });
  it("retries a sleeping instance but never retries unauthorized requests", async () => {
    const r = await run("notifications", [
      new Response(null, { status: 503 }),
      new Error("socket hang up"),
      notify("accepted"),
    ]);
    await r.promise;
    expect(r.calls).toHaveLength(3);
    const denied = await run("notifications", [
      new Response(null, { status: 401 }),
    ]);
    await expect(denied.promise).rejects.toThrow("HTTP 401");
    expect(denied.calls).toHaveLength(1);
  });
  it("rejects unexpected bodies and gives up after four attempts", async () => {
    const odd = await run("notifications", [notify("completed")]);
    await expect(odd.promise).rejects.toThrow("Unverified");
    const down = await run(
      "notifications",
      Array.from({ length: 4 }, () => new Response(null, { status: 502 })),
    );
    await expect(down.promise).rejects.toThrow("HTTP 502");
    expect(down.calls).toHaveLength(4);
  });
});

describe("tuition autopay workflow", () => {
  const report = (extra = {}, status = 200) =>
    Response.json(
      {
        cards: 2,
        attempted: 1,
        paid: 1,
        failed: 0,
        processing: 0,
        reconciled: 0,
        ...extra,
      },
      { status },
    );
  it("posts once and logs only the verified counts", async () => {
    const { promise, calls, logs } = await run("tuition-autopay", [
      report({ extra: "ignored" }),
    ]);
    await promise;
    expect(calls).toEqual([
      {
        url: "https://synthetic.invalid/api/internal/billing/autopay",
        body: {},
      },
    ]);
    expect(JSON.parse(logs[0]!)).toEqual({
      cards: 2,
      attempted: 1,
      paid: 1,
      failed: 0,
      processing: 0,
      reconciled: 0,
    });
  });
  it("never retries a failed or unverified run", async () => {
    const failed = await run("tuition-autopay", [report({}, 503)]);
    await expect(failed.promise).rejects.toThrow("HTTP 503");
    expect(failed.calls).toHaveLength(1);
    const odd = await run("tuition-autopay", [report({ paid: -1 })]);
    await expect(odd.promise).rejects.toThrow("Unverified");
  });
});
