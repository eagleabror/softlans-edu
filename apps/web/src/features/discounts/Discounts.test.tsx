import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import type {
  DiscountRuleView,
  Role,
  SessionView,
  StudentDiscountView,
} from "@softlans/contracts";
import { Discounts, StudentDiscounts } from "./Discounts";
import { AuthContext } from "../../app/common";
import { api } from "../../api";
vi.mock("../../api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../api")>()),
  api: vi.fn(),
}));

const mocked = vi.mocked(api);
const uzs = (n: number) =>
  `${n.toLocaleString("uz-UZ")} UZS`.replace(/\s/g, " ");
const sibling: DiscountRuleView = {
  id: "a".repeat(24),
  name: "Aka-uka",
  kind: "percent",
  value: 10,
  trigger: "sibling",
  startMonth: "2026-01",
  endMonth: null,
  status: "active",
  assignedCount: 0,
  monthCharges: 4,
  monthAmount: 120000,
  createdAt: "2026-01-01T00:00:00Z",
};
const social: DiscountRuleView = {
  ...sibling,
  id: "b".repeat(24),
  name: "Ijtimoiy",
  kind: "fixed",
  value: 100000,
  trigger: "manual",
  assignedCount: 1,
  monthCharges: 1,
  monthAmount: 100000,
};
const assignment: StudentDiscountView = {
  id: "c".repeat(24),
  studentId: "d".repeat(24),
  studentName: "Ali Valiyev",
  ruleId: social.id,
  ruleName: "Ijtimoiy",
  kind: "fixed",
  value: 100000,
  groupId: null,
  groupName: null,
  startMonth: "2026-12",
  endMonth: "2027-05",
  note: "Ariza",
  status: "active",
  createdAt: "2026-12-01T00:00:00Z",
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

it("lists rules with this month's effect and lets the owner add one", async () => {
  mocked.mockImplementation(async (path, init) => {
    if (path === "/discounts/rules" && init?.method === "POST")
      return { rule: social };
    if (String(path).startsWith("/discounts/rules"))
      return { rules: [sibling, social] };
    if (path === "/discounts/assignments") return { assignments: [assignment] };
    throw new Error(String(path));
  });
  const user = userEvent.setup();
  withSession("business_owner", <Discounts />);
  const table = await screen.findByRole("table", {
    name: "Chegirma qoidalari",
  });
  const first = within(table).getAllByRole("row")[1]!;
  expect(first).toHaveTextContent("Aka-uka, opa-singil");
  expect(first).toHaveTextContent("10%");
  expect(first).toHaveTextContent(`4 ta · ${uzs(120000)}`);
  expect(
    screen
      .getByText("Shu oy chegirma summasi", { selector: ".stat-top span" })
      .closest(".stat-card"),
  ).toHaveTextContent(uzs(220000));
  expect(screen.getByText("1 tasi avtomatik")).toBeInTheDocument();
  const assigned = screen.getByRole("table", {
    name: "Qo‘lda biriktirilgan chegirmalar",
  });
  expect(within(assigned).getByRole("link", { name: "Ali Valiyev" }));
  expect(assigned).toHaveTextContent("2026-12 – 2027-05");

  await user.click(screen.getByRole("button", { name: "Chegirma qo‘shish" }));
  const form = screen.getByRole("form", { name: "Yangi chegirma" });
  await user.type(within(form).getByLabelText("Nomi"), "Ijtimoiy");
  await user.selectOptions(
    within(form).getByLabelText("Turi"),
    "Qat’iy summa (UZS)",
  );
  await user.type(within(form).getByLabelText("Summa, UZS"), "100000");
  await user.click(within(form).getByRole("button", { name: "Saqlash" }));
  await waitFor(() =>
    expect(body("/discounts/rules", "POST")).toMatchObject({
      name: "Ijtimoiy",
      kind: "fixed",
      value: 100000,
      trigger: "manual",
      endMonth: null,
    }),
  );
  expect(await screen.findByText("Chegirma saqlandi.")).toBeInTheDocument();
});

it("lets the owner archive a rule and end an assignment", async () => {
  mocked.mockImplementation(async (path, init) => {
    if (init?.method === "PATCH") return {};
    if (String(path).startsWith("/discounts/rules"))
      return { rules: [sibling] };
    if (path === "/discounts/assignments") return { assignments: [assignment] };
    throw new Error(String(path));
  });
  const user = userEvent.setup();
  withSession("business_owner", <Discounts />);
  await user.click(
    await screen.findByRole("button", {
      name: "Aka-uka chegirmasini arxivlash",
    }),
  );
  expect(body(`/discounts/rules/${sibling.id}`, "PATCH")).toEqual({
    status: "archived",
  });
  await user.click(
    screen.getByRole("button", {
      name: "Ali Valiyev: Ijtimoiy chegirmasini to‘xtatish",
    }),
  );
  expect(body(`/discounts/assignments/${assignment.id}`, "PATCH")).toEqual({
    status: "ended",
  });
});

it("shows admins the rules without edit controls", async () => {
  mocked.mockImplementation(async (path) => {
    if (String(path).startsWith("/discounts/rules"))
      return { rules: [sibling] };
    if (path === "/discounts/assignments") return { assignments: [] };
    throw new Error(String(path));
  });
  withSession("admin", <Discounts />);
  await screen.findByRole("table", { name: "Chegirma qoidalari" });
  expect(
    screen.queryByRole("button", { name: "Chegirma qo‘shish" }),
  ).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /arxivlash/ })).toBeNull();
  expect(
    screen.getByText("Hali hech kimga chegirma biriktirilmagan"),
  ).toBeInTheDocument();
});

it("assigns a manual discount from the student profile", async () => {
  const studentId = assignment.studentId;
  mocked.mockImplementation(async (path, init) => {
    if (path === "/discounts/assignments" && init?.method === "POST")
      return { assignment };
    if (path === "/discounts/rules") return { rules: [sibling, social] };
    if (String(path).startsWith("/discounts/assignments"))
      return { assignments: [] };
    throw new Error(String(path));
  });
  const user = userEvent.setup();
  withSession("business_owner", <StudentDiscounts studentId={studentId} />);
  const form = await screen.findByRole("form", {
    name: "Chegirma biriktirish",
  });
  const select = within(form).getByLabelText("Chegirma");
  // Automatic rules are not offered for manual assignment.
  expect(within(select).getAllByRole("option")).toHaveLength(1);
  await user.type(within(form).getByLabelText("Izoh (ixtiyoriy)"), "Ariza");
  await user.click(within(form).getByRole("button", { name: "Biriktirish" }));
  await waitFor(() =>
    expect(body("/discounts/assignments", "POST")).toMatchObject({
      studentId,
      ruleId: social.id,
      endMonth: null,
      note: "Ariza",
    }),
  );
  expect(
    await screen.findByText(
      "Chegirma biriktirildi. Keyingi oylik to‘lovda qo‘llanadi.",
    ),
  ).toBeInTheDocument();
});
