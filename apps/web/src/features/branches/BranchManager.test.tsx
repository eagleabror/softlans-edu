import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import type { Role, SessionView, UserView } from "@softlans/contracts";
import { GroupForm, GroupsList } from "../groups/Groups";
import { Classrooms } from "../schedules/Scheduling";
import { Team } from "../../app/Team";
import { StudentForm, StudentsList } from "../students/Students";
import { Billing } from "../billing/Billing";
import { LeadForm, LeadsList } from "../leads/Leads";
import { CertificateList } from "../certificates/Certificates";
import { AuthContext } from "../../app/common";
import { api } from "../../api";
vi.mock("../../api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../api")>()),
  api: vi.fn(),
}));

const mocked = vi.mocked(api);
const chilonzor = {
  id: "a".repeat(24),
  name: "Chilonzor",
  address: "",
  phone: "",
  status: "active" as const,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};
const yunusobod = { ...chilonzor, id: "b".repeat(24), name: "Yunusobod" };
function withSession(
  role: Role,
  ui: React.ReactNode,
  branchId: string | null = null,
) {
  const session = {
    user: { id: "u1", name: "Sinov", email: "s@x.uz", role, branchId },
    tenant: { id: "t1", name: "Markaz" },
  } as SessionView;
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
  // jsdom has no modal dialogs; opening it is enough for these tests.
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
});

it("keeps a branch manager's groups in their own branch", async () => {
  mocked.mockImplementation(async (path, init) => {
    if (path === "/branches") return { branches: [chilonzor] };
    if (String(path).startsWith("/groups?"))
      return { groups: [], total: 0, page: 1, pageSize: 20 };
    if (path === "/groups" && init?.method === "POST") return { group: {} };
    return {
      teachers: [{ id: "teacher", name: "Ustoz" }],
      total: 1,
      pageSize: 20,
    };
  });
  const user = userEvent.setup();
  const list = withSession("admin", <GroupsList manage />, chilonzor.id);
  await waitFor(() =>
    expect(mocked).toHaveBeenCalledWith(expect.stringContaining("/groups?")),
  );
  expect(screen.queryByLabelText("Filial")).not.toBeInTheDocument();
  list.unmount();

  withSession("admin", <GroupForm />, chilonzor.id);
  await screen.findByRole("option", { name: "Ustoz" });
  const select = await screen.findByLabelText("Filial");
  expect(
    within(select).queryByRole("option", { name: "Filialsiz" }),
  ).not.toBeInTheDocument();
  expect(select).toHaveValue(chilonzor.id);
  await user.type(screen.getByLabelText("Guruh nomi"), "Guruh B");
  await user.type(screen.getByLabelText("Kurs nomi"), "English");
  await user.selectOptions(screen.getByLabelText("O‘qituvchi"), "teacher");
  await user.click(screen.getByRole("button", { name: "Saqlash" }));
  await waitFor(() =>
    expect(body("/groups", "POST")).toMatchObject({ branchId: chilonzor.id }),
  );
});

it("puts a branch manager's new classroom in their branch", async () => {
  mocked.mockImplementation(async (path, init) => {
    if (path === "/branches") return { branches: [chilonzor] };
    if (init?.method) return { classroom: {} };
    return { classrooms: [], total: 0, page: 1, pageSize: 20 };
  });
  const user = userEvent.setup();
  withSession("admin", <Classrooms />, chilonzor.id);
  await user.click(
    await screen.findByRole("button", { name: "Xona qo‘shish" }),
  );
  const form = screen
    .getByRole("heading", { name: "Xona qo‘shish" })
    .closest("form")!;
  const select = await within(form).findByRole("combobox", { name: "Filial" });
  expect(select).toHaveValue(chilonzor.id);
  expect(
    within(select).queryByRole("option", { name: "Filialsiz" }),
  ).not.toBeInTheDocument();
  // The list filter is hidden: the manager only has one branch.
  expect(screen.getAllByRole("combobox", { name: "Filial" })).toHaveLength(1);
  await user.type(within(form).getByLabelText(/Xona nomi|Nomi/), "5-xona");
  await user.click(within(form).getByRole("button", { name: "Saqlash" }));
  await waitFor(() =>
    expect(body("/classrooms", "POST")).toMatchObject({
      branchId: chilonzor.id,
    }),
  );
});

const staff: UserView[] = [
  { id: "u1", name: "Sinov", email: "s@x.uz", role: "business_owner" },
  {
    id: "u2",
    name: "Dilnoza Karimova",
    email: "d@x.uz",
    role: "admin",
    branchId: null,
  },
  {
    id: "u3",
    name: "Javlon Ergashev",
    email: "j@x.uz",
    role: "teacher",
    branchId: chilonzor.id,
  },
];

it("lets the owner make an admin a branch manager", async () => {
  mocked.mockImplementation(async (path, init) => {
    if (path === "/branches") return { branches: [chilonzor, yunusobod] };
    if (path === "/team/u2/branch")
      return {
        user: {
          ...staff[1],
          branchId: JSON.parse(String(init!.body)).branchId,
        },
      };
    if (path === "/team" && init?.method === "POST") return { user: {} };
    return { users: staff, total: 3, page: 1, pageSize: 20 };
  });
  const user = userEvent.setup();
  withSession("business_owner", <Team />);
  const table = await screen.findByRole("table");
  expect(within(table).getByText("FILIAL")).toBeInTheDocument();
  expect(within(table).getByText("Butun markaz")).toBeInTheDocument();
  const select = within(table).getByLabelText("Dilnoza Karimova: filial");
  expect(select).toHaveValue("");
  await user.selectOptions(select, yunusobod.id);
  await waitFor(() =>
    expect(body("/team/u2/branch", "PATCH")).toEqual({
      branchId: yunusobod.id,
    }),
  );
  expect(
    await screen.findByText(
      "Dilnoza Karimova «Yunusobod» filialiga biriktirildi.",
    ),
  ).toBeInTheDocument();
  expect(within(table).getByText("Filial menejeri")).toBeInTheDocument();
  expect(within(table).getByLabelText("Javlon Ergashev: filial")).toHaveValue(
    chilonzor.id,
  );

  await user.click(screen.getByRole("button", { name: /A’zo qo‘shish/ }));
  const dialog = screen.getByRole("dialog");
  await user.type(within(dialog).getByLabelText("Ism va familiya"), "Yangi");
  await user.type(within(dialog).getByLabelText("Email manzili"), "y@x.uz");
  await user.type(
    within(dialog).getByLabelText("Boshlang‘ich parol"),
    "Synthetic-Password-1",
  );
  expect(within(dialog).getByLabelText("Filial")).toHaveValue("");
  await user.click(
    within(dialog).getByRole("button", { name: /Hisob yaratish/ }),
  );
  await waitFor(() =>
    expect(body("/team", "POST")).toMatchObject({ branchId: null }),
  );
});

it("shows a branch manager only their branch team", async () => {
  mocked.mockImplementation(async (path) =>
    path === "/branches"
      ? { branches: [chilonzor] }
      : { users: [staff[2]], total: 1, page: 1, pageSize: 20 },
  );
  const user = userEvent.setup();
  withSession("admin", <Team />, chilonzor.id);
  const table = await screen.findByRole("table");
  expect(
    await screen.findByText("Faqat «Chilonzor» filiali"),
  ).toBeInTheDocument();
  expect(within(table).queryByRole("combobox")).not.toBeInTheDocument();
  expect(within(table).getByText("Chilonzor")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /A’zo qo‘shish/ }));
  const dialog = screen.getByRole("dialog");
  expect(
    within(dialog).getByText(
      "Yangi hisob «Chilonzor» filialiga biriktiriladi.",
    ),
  ).toBeInTheDocument();
  expect(within(dialog).queryByLabelText("Filial")).not.toBeInTheDocument();
});

const pupil = {
  id: "s1",
  firstName: "Ali",
  lastName: "Valiyev",
  phone: "",
  parentName: "",
  parentPhone: "",
  birthDate: null,
  enrollmentDate: "2026-09-01",
  status: "active",
  notes: "",
  branchId: chilonzor.id,
  createdBy: "u1",
  createdAt: "",
  updatedAt: "",
};

it("shows students' branches and fixes a manager's new student to theirs", async () => {
  mocked.mockImplementation(async (path, init) => {
    if (path === "/branches") return { branches: [chilonzor] };
    if (path === "/students" && init?.method === "POST")
      return { student: pupil };
    return { students: [pupil], total: 1, page: 1, pageSize: 20 };
  });
  const user = userEvent.setup();
  const list = withSession("admin", <StudentsList />, chilonzor.id);
  expect(await screen.findByRole("cell", { name: "Chilonzor" })).toBeVisible();
  expect(
    screen.queryByRole("combobox", { name: "Filial" }),
  ).not.toBeInTheDocument();
  list.unmount();

  withSession("admin", <StudentForm onSaved={vi.fn()} />, chilonzor.id);
  const select = await screen.findByLabelText("Filial");
  expect(select).toHaveValue(chilonzor.id);
  expect(
    within(select).queryByRole("option", { name: "Filialsiz" }),
  ).not.toBeInTheDocument();
  await user.type(screen.getByLabelText("Ism *"), "Ali");
  await user.type(screen.getByLabelText("Familiya *"), "Valiyev");
  await user.click(screen.getByRole("button", { name: "Saqlash" }));
  await waitFor(() =>
    expect(body("/students", "POST")).toMatchObject({ branchId: chilonzor.id }),
  );
});

it("lets the owner filter students by branch", async () => {
  mocked.mockImplementation(async (path) =>
    path === "/branches"
      ? { branches: [chilonzor, yunusobod] }
      : { students: [pupil], total: 1, page: 1, pageSize: 20 },
  );
  const user = userEvent.setup();
  withSession("business_owner", <StudentsList />);
  await screen.findByRole("cell", { name: "Chilonzor" });
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Filial" }),
    "none",
  );
  await waitFor(() =>
    expect(mocked).toHaveBeenCalledWith(
      expect.stringContaining("branchId=none"),
    ),
  );
});

it("hides center-wide charge generation from a branch manager", async () => {
  mocked.mockImplementation(async (path) =>
    String(path).startsWith("/billing/summary")
      ? {
          month: "2026-12",
          timezone: "Asia/Tashkent",
          billedAmount: 0,
          receivedAmount: 0,
          outstandingAmount: 0,
          paymentCount: 0,
        }
      : {
          charges: [],
          payments: [],
          groups: [],
          total: 0,
          page: 1,
          pageSize: 20,
        },
  );
  withSession("admin", <Billing owner={false} />, chilonzor.id);
  expect(
    await screen.findByRole("heading", { name: "To‘lovlar" }),
  ).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Oylik hisob yaratish" }),
  ).not.toBeInTheDocument();
  expect(mocked).not.toHaveBeenCalledWith(
    expect.stringContaining("/billing/automation"),
  );
});

const prospect = {
  id: "c".repeat(24),
  fullName: "Lola Karimova",
  phone: "",
  interestedCourse: "Ingliz tili",
  source: "instagram",
  status: "new",
  branchId: chilonzor.id,
};
it("shows leads' branches to the owner and filters by branch", async () => {
  mocked.mockImplementation(async (path) =>
    path === "/branches"
      ? { branches: [chilonzor, yunusobod] }
      : path === "/leads/staff"
        ? { staff: [] }
        : { items: [prospect], total: 1 },
  );
  const user = userEvent.setup();
  withSession("business_owner", <LeadsList />);
  await screen.findByRole("cell", { name: "Chilonzor" });
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Filial" }),
    yunusobod.id,
  );
  await waitFor(() =>
    expect(mocked).toHaveBeenCalledWith(
      expect.stringContaining(`branchId=${yunusobod.id}`),
    ),
  );
});

it("lets the owner pick a new lead's branch", async () => {
  mocked.mockImplementation(async (path, init) =>
    path === "/branches"
      ? { branches: [chilonzor, yunusobod] }
      : path === "/leads" && init?.method === "POST"
        ? { lead: prospect }
        : { staff: [] },
  );
  const user = userEvent.setup();
  withSession("business_owner", <LeadForm />);
  await user.selectOptions(
    await screen.findByRole("combobox", { name: "Filial" }),
    yunusobod.id,
  );
  await user.type(screen.getByLabelText("To‘liq ism"), "Lola Karimova");
  await user.type(screen.getByLabelText("Qiziqayotgan kurs"), "Ingliz tili");
  await user.click(screen.getByRole("button", { name: "Saqlash" }));
  await waitFor(() =>
    expect(body("/leads", "POST")).toMatchObject({ branchId: yunusobod.id }),
  );
});

it("leaves a branch manager's leads to their branch", async () => {
  mocked.mockImplementation(async (path, init) =>
    path === "/leads" && init?.method === "POST"
      ? { lead: prospect }
      : path === "/leads/staff"
        ? { staff: [] }
        : { items: [prospect], total: 1 },
  );
  const user = userEvent.setup();
  const list = withSession("admin", <LeadsList />, chilonzor.id);
  await screen.findByRole("link", { name: "Lola Karimova" });
  expect(screen.queryByLabelText("Filial")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("columnheader", { name: "Filial" }),
  ).not.toBeInTheDocument();
  expect(mocked).not.toHaveBeenCalledWith("/branches");
  list.unmount();
  withSession("admin", <LeadForm />, chilonzor.id);
  await user.type(await screen.findByLabelText("To‘liq ism"), "Lola Karimova");
  await user.type(screen.getByLabelText("Qiziqayotgan kurs"), "Ingliz tili");
  expect(screen.queryByLabelText("Filial")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Saqlash" }));
  await waitFor(() =>
    expect(body("/leads", "POST")).not.toHaveProperty("branchId"),
  );
});

it("keeps the certificate logo with the owner", async () => {
  mocked.mockImplementation(async (path) =>
    path === "/certificates/branding"
      ? { logoUrl: null }
      : { certificates: [], total: 0, page: 1, pageSize: 20 },
  );
  const manager = withSession("admin", <CertificateList />, chilonzor.id);
  await waitFor(() =>
    expect(mocked).toHaveBeenCalledWith(
      expect.stringContaining("/certificates?"),
    ),
  );
  expect(
    screen.queryByRole("heading", { name: "Sertifikatdagi logo" }),
  ).not.toBeInTheDocument();
  manager.unmount();
  withSession("business_owner", <CertificateList />);
  expect(
    await screen.findByRole("heading", { name: "Sertifikatdagi logo" }),
  ).toBeVisible();
});
