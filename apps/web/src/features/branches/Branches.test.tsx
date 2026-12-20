import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import type { Role, SessionView } from "@softlans/contracts";
import { Branches } from "./Branches";
import { GroupForm, GroupsList } from "../groups/Groups";
import { Classrooms } from "../schedules/Scheduling";
import { AuthContext } from "../../app/common";
import { api } from "../../api";
vi.mock("../../api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../api")>()),
  api: vi.fn(),
}));

const mocked = vi.mocked(api);
// Matchers normalise the DOM whitespace only, so normalise the expectation too.
const uzs = (n: number) =>
  `${n.toLocaleString("uz-UZ")} UZS`.replace(/\s/g, " ");
const chilonzor = {
  id: "a".repeat(24),
  name: "Chilonzor",
  address: "Bunyodkor ko‘chasi, 12",
  phone: "",
  status: "active" as const,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};
const olmazor = {
  ...chilonzor,
  id: "b".repeat(24),
  name: "Olmazor",
  address: "",
  status: "archived" as const,
};
const row = {
  branchId: chilonzor.id,
  name: "Chilonzor",
  status: "active",
  activeGroups: 3,
  activeStudents: 40,
  activeClassrooms: 2,
  collectedAmount: 1200000,
  outstandingAmount: 300000,
  overdueAmount: 100000,
};
const summary = {
  month: "2026-12",
  rows: [
    row,
    {
      ...row,
      branchId: null,
      name: "Filialsiz",
      activeGroups: 1,
      activeStudents: 5,
      activeClassrooms: 0,
      collectedAmount: 200000,
      outstandingAmount: 0,
      overdueAmount: 0,
    },
  ],
  activeStudentsTotal: 44,
};
const group = {
  id: "g1",
  name: "Guruh A",
  courseName: "English",
  teacherId: "teacher",
  branchId: chilonzor.id,
  capacity: 10,
  monthlyFee: 0,
  billingPolicy: "first_partial_month",
  billingDueDay: 10,
  status: "active",
  startDate: "2026-11-01",
  description: "",
  activeMemberCount: 2,
  createdAt: "2026-11-01T00:00:00Z",
  updatedAt: "2026-11-01T00:00:00Z",
};
function withSession(role: Role, ui: React.ReactNode) {
  const session = {
    user: { id: "u1", name: "Sinov", email: "s@x.uz", role },
    tenant: { id: "t1", name: "Markaz" },
  } as unknown as SessionView;
  return render(
    <AuthContext.Provider
      value={{ session, setSession: vi.fn(), onPasswordUpdated: vi.fn() }}
    >
      <MemoryRouter>{ui}</MemoryRouter>
    </AuthContext.Provider>,
  );
}
const body = (path: string, method: string) =>
  JSON.parse(
    String(
      mocked.mock.calls.find(
        ([p, o]) => p === path && o?.method === method,
      )![1]!.body,
    ),
  ) as unknown;
beforeEach(() => {
  mocked.mockReset();
});

it("shows the per-branch summary and lets the owner add a branch", async () => {
  mocked.mockImplementation(async (path, init) => {
    if (path === "/branches" && init?.method === "POST")
      return { branch: chilonzor };
    if (path === "/branches") return { branches: [chilonzor, olmazor] };
    if (String(path).startsWith("/branches/summary")) return summary;
    throw new Error(String(path));
  });
  const user = userEvent.setup();
  withSession("business_owner", <Branches />);
  const table = await screen.findByRole("table", {
    name: "Filiallar bo‘yicha ko‘rsatkichlar",
  });
  const first = within(table).getAllByRole("row")[1]!;
  expect(within(first).getByText("Chilonzor")).toBeInTheDocument();
  expect(first).toHaveTextContent(uzs(1200000));
  expect(first).toHaveTextContent(`Muddati o‘tgan: ${uzs(100000)}`);
  expect(within(table).getByText("Biriktirilmagan")).toBeInTheDocument();
  expect(screen.getByText("44")).toBeInTheDocument();
  expect(
    screen
      .getByText("Oy tushumi", { selector: ".stat-top span" })
      .closest(".stat-card"),
  ).toHaveTextContent(uzs(1400000));
  expect(screen.getByText("Jami 2 ta filial")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Filial qo‘shish" }));
  const form = screen.getByRole("form", { name: "Yangi filial" });
  await user.type(within(form).getByLabelText("Filial nomi"), "Yunusobod");
  await user.type(
    within(form).getByLabelText("Manzil (ixtiyoriy)"),
    "Amir Temur 1",
  );
  await user.click(within(form).getByRole("button", { name: "Saqlash" }));
  await waitFor(() =>
    expect(screen.queryByRole("form")).not.toBeInTheDocument(),
  );
  expect(body("/branches", "POST")).toEqual({
    name: "Yunusobod",
    address: "Amir Temur 1",
    phone: "",
  });

  await user.click(
    screen.getByRole("button", { name: "Chilonzor filialini tahrirlash" }),
  );
  const edit = screen.getByRole("form", { name: "Chilonzor: tahrirlash" });
  expect(within(edit).getByLabelText("Holat")).toHaveValue("active");
});

it("is read-only for admins and changes the month", async () => {
  mocked.mockImplementation(async (path) =>
    path === "/branches" ? { branches: [chilonzor] } : summary,
  );
  const user = userEvent.setup();
  withSession("admin", <Branches />);
  await screen.findByRole("table");
  expect(
    screen.queryByRole("button", { name: "Filial qo‘shish" }),
  ).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /tahrirlash/ })).toBeNull();
  const month = screen.getByLabelText("Tushum oyi");
  await user.clear(month);
  await user.type(month, "2026-11");
  await waitFor(() =>
    expect(mocked).toHaveBeenCalledWith("/branches/summary?month=2026-11"),
  );
});

it("filters groups by branch and saves a group's branch", async () => {
  mocked.mockImplementation(async (path, init) => {
    if (path === "/branches") return { branches: [chilonzor, olmazor] };
    if (String(path).startsWith("/groups?"))
      return { groups: [group], total: 1, page: 1, pageSize: 20 };
    if (path === "/groups" && init?.method === "POST") return { group };
    return {
      teachers: [{ id: "teacher", name: "Ustoz" }],
      total: 1,
      pageSize: 20,
    };
  });
  const user = userEvent.setup();
  const list = withSession("admin", <GroupsList manage />);
  const cell = await screen.findByRole("cell", { name: "Chilonzor" });
  expect(cell).toBeInTheDocument();
  await user.selectOptions(screen.getByLabelText("Filial"), "none");
  await waitFor(() =>
    expect(mocked).toHaveBeenCalledWith(
      expect.stringContaining("branchId=none"),
    ),
  );
  list.unmount();

  withSession("admin", <GroupForm />);
  await screen.findByRole("option", { name: "Ustoz" });
  const select = screen.getByLabelText("Filial");
  // Archived branches are not offered for new groups.
  expect(
    within(select).queryByRole("option", { name: /Olmazor/ }),
  ).not.toBeInTheDocument();
  await user.type(screen.getByLabelText("Guruh nomi"), "Guruh A");
  await user.type(screen.getByLabelText("Kurs nomi"), "English");
  await user.selectOptions(screen.getByLabelText("O‘qituvchi"), "teacher");
  await user.selectOptions(select, chilonzor.id);
  await user.click(screen.getByRole("button", { name: "Saqlash" }));
  await waitFor(() =>
    expect(body("/groups", "POST")).toMatchObject({ branchId: chilonzor.id }),
  );
});

it("puts classrooms in a branch and sends null for no branch", async () => {
  mocked.mockImplementation(async (path, init) => {
    if (path === "/branches") return { branches: [chilonzor] };
    if (init?.method) return { classroom: {} };
    return {
      classrooms: [
        {
          id: "r1",
          name: "1-xona",
          branchId: chilonzor.id,
          capacity: 12,
          description: "",
          status: "active",
          createdAt: "",
          updatedAt: "",
        },
      ],
      total: 1,
      page: 1,
      pageSize: 20,
    };
  });
  const user = userEvent.setup();
  withSession("admin", <Classrooms />);
  expect(
    await screen.findByText("Faol · Sig‘im: 12 · Chilonzor"),
  ).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Tahrirlash" }));
  const form = screen
    .getByRole("heading", { name: "Xonani tahrirlash" })
    .closest("form")!;
  const select = within(form).getByRole("combobox", { name: "Filial" });
  expect(select).toHaveValue(chilonzor.id);
  await user.selectOptions(select, "");
  await user.click(screen.getByRole("button", { name: "Saqlash" }));
  await waitFor(() =>
    expect(body("/classrooms/r1", "PATCH")).toMatchObject({ branchId: null }),
  );
});
