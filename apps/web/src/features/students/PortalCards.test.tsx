import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "../../api";
import { CardBindingReturn, CardPay, SavedCards } from "./PortalCards";

vi.mock("../../api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../api")>()),
  api: vi.fn(),
}));
const card = {
  id: "c".repeat(24),
  number: "860012******9012",
  vendor: "uzcard",
  expireDate: "2812",
  autopay: false,
};
const assign = vi.fn();
beforeEach(() => {
  vi.mocked(api).mockReset();
  vi.spyOn(window, "confirm").mockReturnValue(true);
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { ...window.location, assign },
  });
});
afterEach(() => vi.restoreAllMocks());

it("lists masked cards, toggles autopay and sends the payer to Paylov to bind", async () => {
  const onChange = vi.fn();
  vi.mocked(api).mockImplementation(async (path: string) =>
    path.endsWith("/bind")
      ? { bindUrl: "https://my.paylov.uz/card-bind/?token=t" }
      : { card: { ...card, autopay: true } },
  );
  render(<SavedCards cards={[card]} onChange={onChange} />);
  expect(screen.getByText("UZCARD •••• 9012")).toBeVisible();
  expect(screen.getByText(/amal qiladi 12\/28/)).toBeVisible();
  expect(screen.queryByText(/9860|860012/)).not.toBeInTheDocument();
  const user = userEvent.setup();
  await user.click(screen.getByLabelText("Avtomatik to‘lov"));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      `/student/online-payments/cards/${card.id}`,
      { method: "PATCH", body: JSON.stringify({ autopay: true }) },
    ),
  );
  expect(onChange).toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Karta bog‘lash" }));
  await waitFor(() =>
    expect(assign).toHaveBeenCalledWith(
      "https://my.paylov.uz/card-bind/?token=t",
    ),
  );
});

it("pays with a saved card, reuses the key on retry and shows a refusal", async () => {
  vi.mocked(api).mockResolvedValueOnce({
    state: "processing",
  });
  vi.mocked(api).mockResolvedValueOnce({
    state: "failed",
    message: "Kartada mablag‘ yetarli emas.",
  });
  const onPaid = vi.fn();
  render(<CardPay chargeId={"h".repeat(24)} cards={[card]} onPaid={onPaid} />);
  const user = userEvent.setup();
  const button = screen.getByRole("button", {
    name: "UZCARD •••• 9012 bilan to‘lash",
  });
  await user.click(button);
  expect(await screen.findByRole("status")).toHaveTextContent(
    "To‘lov tekshirilmoqda",
  );
  await user.click(button);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Kartada mablag‘ yetarli emas.",
  );
  const keys = vi
    .mocked(api)
    .mock.calls.map(
      ([, init]) => JSON.parse(String(init!.body)).idempotencyKey as string,
    );
  // A still-processing attempt is retried with the same key: never two charges.
  expect(keys[0]).toBe(keys[1]);
  expect(onPaid).not.toHaveBeenCalled();
});

it("confirms a returning card binding with the server", async () => {
  vi.mocked(api).mockResolvedValue({ state: "confirmed" });
  const onDone = vi.fn();
  render(
    <MemoryRouter
      initialEntries={[`/student/payments?cardBinding=${"b".repeat(24)}`]}
    >
      <CardBindingReturn onDone={onDone} />
    </MemoryRouter>,
  );
  expect(await screen.findByText("Karta bog‘landi.")).toBeVisible();
  expect(api).toHaveBeenCalledWith(
    `/student/online-payments/cards/bind/${"b".repeat(24)}/check`,
    { method: "POST", body: "{}" },
  );
  expect(onDone).toHaveBeenCalled();
});
