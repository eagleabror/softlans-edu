import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { App } from "./App";
const session = {
  user: {
    id: "123",
    name: "Aziz Karimov",
    email: "aziz@example.test",
    role: "business_owner",
  },
  tenant: { id: "456", name: "Kelajak Academy" },
};
function response(data: unknown, status = 200) {
  return Promise.resolve({
    ok: status < 400,
    status,
    json: async () => data,
  } as Response);
}
function renderApp(path = "/login") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}
afterEach(() => vi.unstubAllGlobals());
describe("Uzbek authentication and role-aware navigation", () => {
  it("shows the Uzbek login and toggles password visibility accessibly", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => response({}, 401)),
    );
    renderApp();
    const input = await screen.findByLabelText("Parol");
    expect(input).toHaveAttribute("type", "password");
    await userEvent.click(
      screen.getByRole("button", { name: "Parolni ko‘rsatish" }),
    );
    expect(input).toHaveAttribute("type", "text");
    expect(
      screen.getByRole("button", { name: "Hisobga kirish" }),
    ).toBeVisible();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Yana ko‘rishganimizdan xursandmiz.",
    );
    expect(
      screen.getByRole("link", { name: "Parolni unutdingizmi?" }),
    ).toHaveAttribute("href", "/forgot-password");
  });
  it("submits registration without a client-supplied tenant ID or role", async () => {
    const fetchMock = vi.fn((url: string) =>
      url.endsWith("/registration-plans")
        ? response({
            plans: [
              {
                id: "507f1f77bcf86cd799439011",
                name: "Standard",
                code: "standard",
                monthlyPriceUZS: 299000,
                studentLimit: 300,
                groupLimit: 30,
                features: [],
              },
            ],
          })
        : url.endsWith("/register")
          ? response({ error: { message: "Sinov javobi" } }, 409)
          : response({}, 401),
    );
    vi.stubGlobal("fetch", fetchMock);
    renderApp("/register");
    await userEvent.type(
      await screen.findByLabelText("O‘quv markazi nomi"),
      "Kelajak",
    );
    await userEvent.click(screen.getByRole("button", { name: "Davom etish" }));
    await userEvent.click(screen.getByRole("radio"));
    await userEvent.click(screen.getByRole("button", { name: "Davom etish" }));
    await userEvent.type(
      screen.getByLabelText("Ism va familiya"),
      "Aziz Karimov",
    );
    await userEvent.type(
      screen.getByLabelText("Email manzili"),
      "aziz@example.test",
    );
    await userEvent.type(screen.getByLabelText("Parol"), "long-test-password");
    await userEvent.click(
      screen.getByRole("button", { name: "14 kunlik bepul sinovni boshlash" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("Sinov javobi");
    const options = (
      fetchMock.mock.calls.find((c) =>
        c[0].endsWith("/register"),
      ) as unknown as [string, RequestInit]
    )[1];
    expect(JSON.parse(options.body as string)).toEqual({
      centerName: "Kelajak",
      planId: "507f1f77bcf86cd799439011",
      name: "Aziz Karimov",
      email: "aziz@example.test",
      password: "long-test-password",
    });
    expect(options.credentials).toBe("include");
  });
  it("shows owner navigation and database-backed dashboard counts", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        response(
          url.endsWith("/me")
            ? session
            : url.startsWith("/api/students?")
              ? { students: [], total: 0, page: 1, pageSize: 5 }
              : {
                  scope: "tenant",
                  students: { total: 17, active: 11, paused: 4, recent: 6 },
                  teamCount: 3,
                  teacherCount: 1,
                  adminCount: 1,
                  joinedAt: new Date().toISOString(),
                },
        ),
      ),
    );
    renderApp("/");
    expect(
      await screen.findByRole("heading", { name: "Xush kelibsiz, Aziz!" }),
    ).toBeVisible();
    expect(screen.getByRole("link", { name: "Jamoa" })).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Moliyaviy hisobotlar" }),
    ).toBeVisible();
    const finance = screen.getByRole("group", { name: "MOLIYA" });
    expect(
      within(finance).getByRole("link", { name: "Moliyaviy hisobotlar" }),
    ).toBeVisible();
    expect(
      within(screen.getByRole("group", { name: "CRM VA JAMOA" })).getByRole(
        "link",
        { name: "Jamoa" },
      ),
    ).toBeVisible();
    await userEvent.click(
      await screen.findByText(
        "Barcha ko‘rsatkichlar · jamoa, o‘quvchilar va moliya",
      ),
    );
    await waitFor(() => expect(screen.getByText("3")).toBeVisible());
    expect(screen.getByRole("link", { name: "O‘quvchilar" })).toBeVisible();
    for (const count of ["17", "11", "4", "6"])
      for (const element of screen.getAllByText(count))
        expect(element).toBeVisible();
  });
  it("hides team navigation and team counts from teachers", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        response(
          url.endsWith("/me")
            ? { ...session, user: { ...session.user, role: "teacher" } }
            : {
                scope: "tenant",
                teamCount: null,
                teacherCount: null,
                adminCount: null,
                joinedAt: new Date().toISOString(),
              },
        ),
      ),
    );
    renderApp("/");
    await screen.findByRole("heading", { name: "Xush kelibsiz, Aziz!" });
    expect(
      screen.queryByRole("link", { name: "Jamoa" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "O‘quvchilar" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Moliyaviy hisobotlar" }),
    ).not.toBeInTheDocument();
    // A group whose items are all hidden for the role is not rendered.
    expect(
      screen.queryByRole("group", { name: "CRM VA JAMOA" }),
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("group", { name: "MOLIYA" })).getAllByRole(
        "link",
      ),
    ).toHaveLength(1);
    await userEvent.click(
      await screen.findByText(
        "Barcha ko‘rsatkichlar · jamoa, o‘quvchilar va moliya",
      ),
    );
    expect(
      await screen.findByText("Jamoa ma’lumotlari rahbariyat uchun"),
    ).toBeVisible();
  });
  it("shows a recoverable error when session loading has a network failure", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    renderApp();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Serverga ulanib bo‘lmadi",
    );
    expect(screen.getByRole("button", { name: "Qayta urinish" })).toBeVisible();
  });
});

describe("Mobile sidebar", () => {
  function mobileSession() {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        response(
          url.endsWith("/me")
            ? session
            : {
                scope: "tenant",
                teamCount: 3,
                teacherCount: 1,
                adminCount: 1,
                joinedAt: new Date().toISOString(),
              },
        ),
      ),
    );
  }
  it("contains keyboard focus, closes with Escape and restores focus and background scrolling", async () => {
    mobileSession();
    renderApp("/");
    const opener = await screen.findByRole("button", {
      name: "Menyuni ochish",
    });
    expect(opener).toHaveAttribute("aria-controls", "app-sidebar");
    expect(document.getElementById("app-sidebar")).toHaveAttribute("inert");
    await userEvent.click(opener);
    const drawer = screen.getByRole("dialog", { name: "Asosiy menyu paneli" });
    expect(drawer).toHaveAttribute("aria-modal", "true");
    expect(document.body.style.overflow).toBe("hidden");
    expect(document.querySelector(".app-main")).toHaveAttribute("inert");
    expect(document.activeElement).toHaveAttribute(
      "aria-label",
      "Menyuni yopish",
    );
    screen.getByRole("button", { name: "Hisobdan chiqish" }).focus();
    await userEvent.tab();
    expect(document.activeElement).toHaveClass("logo-link");
    await userEvent.tab({ shift: true });
    expect(document.activeElement).toHaveAttribute(
      "aria-label",
      "Hisobdan chiqish",
    );
    await userEvent.keyboard("{Escape}");
    expect(opener).toHaveFocus();
    expect(opener).toHaveAttribute("aria-expanded", "false");
    expect(drawer).toHaveAttribute("inert");
    expect(document.body.style.overflow).toBe("");
    expect(document.querySelector(".app-main")).not.toHaveAttribute("inert");
  });
  it("closes on navigation and backdrop click, and releases the scroll lock on unmount", async () => {
    mobileSession();
    const view = renderApp("/");
    const opener = await screen.findByRole("button", {
      name: "Menyuni ochish",
    });
    await userEvent.click(opener);
    await userEvent.click(screen.getByRole("link", { name: "Hisobim" }));
    expect(opener).toHaveAttribute("aria-expanded", "false");
    expect(document.body.style.overflow).toBe("");
    await userEvent.click(opener);
    await userEvent.click(document.querySelector(".sidebar-overlay")!);
    expect(opener).toHaveFocus();
    expect(opener).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(opener);
    view.unmount();
    expect(document.body.style.overflow).toBe("");
  });
});

it.each(["admin", "teacher"])(
  "does not fetch or display owner setup for %s",
  async (role) => {
    const fetchMock = vi.fn((url: string) =>
      response(
        url.endsWith("/me")
          ? { ...session, user: { ...session.user, role } }
          : {
              scope: "tenant",
              teamCount: 1,
              teacherCount: 0,
              adminCount: 1,
              joinedAt: new Date().toISOString(),
            },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    renderApp("/");
    await screen.findByRole("heading", { name: "Xush kelibsiz, Aziz!" });
    expect(
      screen.queryByRole("region", { name: "Markazni sozlash" }),
    ).not.toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(([url]) => url.includes("/onboarding")),
    ).toBe(false);
  },
);

it("keeps the password success notice when the authenticated shell switches to login", async () => {
  const fetchMock = vi.fn((url: string) =>
    url.endsWith("/change-password")
      ? response({}, 204)
      : url.endsWith("/me")
        ? response(session)
        : response({}),
  );
  vi.stubGlobal("fetch", fetchMock);
  renderApp("/account/change-password");
  await userEvent.type(
    await screen.findByLabelText("Joriy parol"),
    "Current-password!",
  );
  await userEvent.type(
    screen.getByLabelText("Yangi parol", { exact: true }),
    "Changed-password!",
  );
  await userEvent.type(
    screen.getByLabelText("Yangi parolni tasdiqlang"),
    "Changed-password!",
  );
  await userEvent.click(
    screen.getByRole("button", { name: "Parolni yangilash" }),
  );
  expect(await screen.findByRole("status")).toHaveTextContent(
    "Parolingiz yangilandi",
  );
  expect(screen.getByRole("button", { name: "Hisobga kirish" })).toBeVisible();
});
