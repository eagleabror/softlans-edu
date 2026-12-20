import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { App } from "../../App";
import { Landing, priceFor } from "./Landing";

function response(data: unknown, status = 200) {
  return Promise.resolve({
    ok: status < 400,
    status,
    json: async () => data,
  } as Response);
}
function renderLanding() {
  return render(
    <MemoryRouter>
      <Landing />
    </MemoryRouter>,
  );
}
async function fillRequired() {
  await userEvent.type(screen.getByLabelText("Ismingiz"), "Aziz");
  await userEvent.type(
    screen.getByLabelText("Telefon raqam"),
    "+998 90 123 45 67",
  );
}
afterEach(() => vi.unstubAllGlobals());

describe("public landing page", () => {
  it("is the home page for signed-out visitors and links to login", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => response({}, 401)),
    );
    render(
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>,
    );
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent(
      "O‘quv markazingizni bitta tizimdan boshqaring",
    );
    expect(screen.getByRole("link", { name: "Kirish" })).toHaveAttribute(
      "href",
      "/login",
    );
    expect(
      screen.getAllByRole("link", { name: /@abrorOffi/ })[0],
    ).toHaveAttribute("href", "https://t.me/abrorOffi");
  });

  it("calculates the price with prepaid-period discounts", async () => {
    expect(priceFor(300, 1).total).toBe(360000);
    expect(priceFor(300, 12)).toMatchObject({ discount: 15, total: 3672000 });
    renderLanding();
    expect(screen.getByText("360 000 so‘m")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: /^3 oy/ }));
    expect(screen.getByRole("button", { name: /^3 oy/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByText("1 026 000 so‘m")).toBeVisible();
    expect(screen.getByText("Chegirma: 5%")).toBeVisible();
  });

  it("explains missing fields next to each input without sending", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    renderLanding();
    await userEvent.click(
      screen.getByRole("button", { name: "Ariza qoldirish" }),
    );
    expect(screen.getByLabelText(/^Ismingiz/)).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByText("Ismingizni yozing.")).toBeVisible();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends the lead to the server and confirms in Uzbek", async () => {
    const fetchMock = vi.fn(() => response({ accepted: true }, 202));
    vi.stubGlobal("fetch", fetchMock);
    renderLanding();
    await fillRequired();
    await userEvent.type(screen.getByLabelText("Markaz nomi"), "Kelajak");
    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: "Talabalar soni" }),
      "300–1000",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Ariza qoldirish" }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Arizangiz qabul qilindi",
    );
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("/api/public/landing-leads");
    expect(JSON.parse(init.body as string)).toEqual({
      name: "Aziz",
      phone: "+998 90 123 45 67",
      center: "Kelajak",
      studentCount: "300–1000",
      website: "",
    });
    expect(screen.getByLabelText("Ismingiz")).toHaveValue("");
  });

  it("shows the server's reason when the lead is not delivered", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        response(
          {
            error: {
              code: "LANDING_LEADS_UNAVAILABLE",
              message: "Ariza qabul qilish hozircha ulanmagan.",
            },
          },
          503,
        ),
      ),
    );
    renderLanding();
    await fillRequired();
    await userEvent.click(
      screen.getByRole("button", { name: "Ariza qoldirish" }),
    );
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("hozircha ulanmagan");
    expect(
      within(document.querySelector("#ariza")!).getByRole("link", {
        name: /\+998 90 000 33 47/,
      }),
    ).toHaveAttribute("href", "tel:+998900003347");
  });
});
