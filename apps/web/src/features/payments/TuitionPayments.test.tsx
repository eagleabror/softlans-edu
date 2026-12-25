import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { TuitionPayments } from "./TuitionPayments";
import { api } from "../../api";
vi.mock("../../api", () => ({ api: vi.fn() }));
const gateway = {
  provider: "payme",
  sandbox: false,
  enabled: true,
  merchantId: "m".repeat(24),
  serviceId: "",
  login: "Paycom",
  cashAccountId: "bank",
  revision: 2,
  used: true,
  lastCallbackAt: null,
  lastError: "",
  callbackUrl: "https://crm.example/api/integrations/tuition/payme/abc",
};
const order = {
  id: "o".repeat(24),
  studentName: "Ali Valiyev",
  provider: "click",
  sandbox: false,
  amountUZS: 200000,
  status: "paid",
  createdAt: "2026-12-19T10:00:00Z",
  paidAt: "2026-12-19T10:05:00Z",
  needsReview: true,
};
beforeEach(() => {
  vi.mocked(api).mockReset();
  vi.mocked(api).mockImplementation(async (path: string) => {
    if (path === "/tuition-payments/gateways")
      return { encryptionAvailable: true, gateways: [gateway] };
    if (path === "/cash/accounts")
      return {
        rows: [
          {
            id: "bank",
            name: "Asosiy bank",
            kind: "bank",
            active: true,
            openingDate: "2026-01-01",
          },
          {
            id: "cash",
            name: "Kassa",
            kind: "cash",
            active: true,
            openingDate: "2026-01-01",
          },
        ],
      };
    if (path.startsWith("/tuition-payments/orders?"))
      return { orders: [order], total: 1 };
    return {};
  });
});
it("shows merchant settings with the callback URL and only bank accounts", async () => {
  render(<TuitionPayments owner />);
  expect(
    await screen.findByRole("heading", { name: "Onlayn to‘lovlar" }),
  ).toBeVisible();
  expect(await screen.findByText(gateway.callbackUrl)).toBeVisible();
  const select = screen.getAllByLabelText("Pul tushadigan bank hisobi")[0]!;
  expect(
    within(select).getByRole("option", { name: "Asosiy bank" }),
  ).toBeInTheDocument();
  expect(
    within(select).queryByRole("option", { name: "Kassa" }),
  ).not.toBeInTheDocument();
  // Used merchants cannot change their merchant ID.
  expect(screen.getAllByLabelText("Merchant ID")[0]).toHaveAttribute(
    "readonly",
  );
});
it("saves a gateway with password re-authentication and the current revision", async () => {
  render(<TuitionPayments owner />);
  const user = userEvent.setup();
  const password = (await screen.findAllByLabelText("Joriy parolingiz"))[0]!;
  await user.type(password, "secret-password");
  await user.click(screen.getAllByRole("button", { name: "Saqlash" })[0]!);
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      "/tuition-payments/gateways/payme",
      expect.objectContaining({ method: "PATCH" }),
    ),
  );
  const call = vi
    .mocked(api)
    .mock.calls.find(([p]) => p === "/tuition-payments/gateways/payme")!;
  expect(JSON.parse(String(call[1]!.body))).toEqual({
    merchantId: gateway.merchantId,
    login: "Paycom",
    cashAccountId: "bank",
    enabled: true,
    sandbox: false,
    revision: 2,
    password: "secret-password",
  });
});
it("lists payments needing review; admins see the log without settings", async () => {
  render(<TuitionPayments owner={false} />);
  expect(await screen.findByText("Ali Valiyev")).toBeVisible();
  expect(screen.getByText(/Tekshiruv kerak/)).toBeVisible();
  expect(screen.queryByText("Merchant ID")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Hal qilindi" }),
  ).not.toBeInTheDocument();
  expect(api).not.toHaveBeenCalledWith("/tuition-payments/gateways");
});
it("configures a new Paylov merchant with a callback login and password", async () => {
  render(<TuitionPayments owner />);
  const user = userEvent.setup();
  const form = (await screen.findByRole("heading", { name: "Paylov" })).closest(
    "form",
  )!;
  const scoped = within(form);
  await user.type(
    scoped.getByLabelText("Merchant ID (UUID)"),
    "3f2c9a5e-8d1b-4c7a-9e6f-1a2b3c4d5e6f",
  );
  await user.type(scoped.getByLabelText("Callback login"), "softlans");
  await user.type(
    scoped.getByLabelText("Callback paroli"),
    "callback-pass-123",
  );
  await user.selectOptions(
    scoped.getByLabelText("Pul tushadigan bank hisobi"),
    "bank",
  );
  await user.type(scoped.getByLabelText("Joriy parolingiz"), "secret-password");
  await user.click(scoped.getByRole("button", { name: "Saqlash" }));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      "/tuition-payments/gateways/paylov",
      expect.objectContaining({ method: "PATCH" }),
    ),
  );
  const call = vi
    .mocked(api)
    .mock.calls.find(([p]) => p === "/tuition-payments/gateways/paylov")!;
  expect(JSON.parse(String(call[1]!.body))).toEqual({
    merchantId: "3f2c9a5e-8d1b-4c7a-9e6f-1a2b3c4d5e6f",
    login: "softlans",
    secret: "callback-pass-123",
    cashAccountId: "bank",
    enabled: false,
    sandbox: false,
    revision: 0,
    password: "secret-password",
  });
});
it("sends Paylov Subscribe API credentials only when entered", async () => {
  render(<TuitionPayments owner />);
  const user = userEvent.setup();
  const form = (await screen.findByRole("heading", { name: "Paylov" })).closest(
    "form",
  )!;
  const scoped = within(form);
  await user.type(
    scoped.getByLabelText("Merchant ID (UUID)"),
    "3f2c9a5e-8d1b-4c7a-9e6f-1a2b3c4d5e6f",
  );
  await user.type(scoped.getByLabelText("Callback login"), "softlans");
  await user.type(
    scoped.getByLabelText("Callback paroli"),
    "callback-pass-123",
  );
  await user.selectOptions(
    scoped.getByLabelText("Pul tushadigan bank hisobi"),
    "bank",
  );
  await user.type(scoped.getByLabelText("Consumer key"), "ck");
  await user.type(scoped.getByLabelText("Consumer secret"), "cs-secret");
  await user.type(scoped.getByLabelText("API foydalanuvchi nomi"), "api-user");
  await user.type(scoped.getByLabelText("API paroli"), "Api-pass-123!");
  await user.type(scoped.getByLabelText("Joriy parolingiz"), "secret-password");
  await user.click(scoped.getByRole("button", { name: "Saqlash" }));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      "/tuition-payments/gateways/paylov",
      expect.objectContaining({ method: "PATCH" }),
    ),
  );
  const call = vi
    .mocked(api)
    .mock.calls.find(([p]) => p === "/tuition-payments/gateways/paylov")!;
  expect(JSON.parse(String(call[1]!.body))).toMatchObject({
    apiConsumerKey: "ck",
    apiConsumerSecret: "cs-secret",
    apiUsername: "api-user",
    apiPassword: "Api-pass-123!",
  });
});
