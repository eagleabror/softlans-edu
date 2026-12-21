import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import type { AtRiskView, ChurnSummaryView } from "@softlans/contracts";
import { Churn } from "./Churn";
import { api } from "../../api";
vi.mock("../../api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../api")>()),
  api: vi.fn(),
}));

const mocked = vi.mocked(api);
const uzs = (n: number) =>
  `${n.toLocaleString("uz-UZ")} UZS`.replace(/\s/g, " ");
const summary: ChurnSummaryView = {
  timezone: "Asia/Tashkent",
  months: [
    { month: "2026-11", activeAtStart: 100, joined: 8, left: 5, churnRate: 5 },
    {
      month: "2026-12",
      activeAtStart: 103,
      joined: 4,
      left: 3,
      churnRate: 2.9,
    },
  ],
  reasons: [
    { reason: "price", count: 4 },
    { reason: "unknown", count: 2 },
    { reason: "moved", count: 2 },
  ],
  averageTenureMonths: 7.5,
  recent: [
    {
      studentId: "s1",
      name: "Ali Valiyev",
      leftAt: "2026-12-10T07:00:00Z",
      reason: "price",
      note: "Qimmat",
    },
  ],
};
const risk: AtRiskView = {
  from: "2026-11-21",
  students: [
    {
      studentId: "s2",
      name: "Madina Rasulova",
      phone: "",
      parentPhone: "+998901112233",
      status: "active",
      score: 6,
      level: "high",
      signals: ["low_attendance", "absent_streak"],
      attendanceRate: 25,
      absences: 6,
      overdueAmount: 0,
      overdueDays: 0,
    },
    {
      studentId: "s3",
      name: "Bobur Toshmatov",
      phone: "+998935550000",
      parentPhone: "",
      status: "active",
      score: 2,
      level: "medium",
      signals: ["overdue_debt"],
      attendanceRate: 90,
      absences: 0,
      overdueAmount: 450000,
      overdueDays: 12,
    },
  ],
};
beforeEach(() => {
  mocked.mockReset();
  mocked.mockImplementation(async (path) => {
    if (String(path).startsWith("/churn/summary")) return summary;
    if (path === "/churn/at-risk") return risk;
    throw new Error(String(path));
  });
});

it("shows monthly churn, reasons, students at risk and recent leavers", async () => {
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <Churn />
    </MemoryRouter>,
  );
  const months = await screen.findByRole("table", { name: "Oylik churn" });
  const rows = within(months).getAllByRole("row");
  // Newest month first.
  expect(rows[1]).toHaveTextContent("2026-12");
  expect(rows[1]).toHaveTextContent("2.9%");
  expect(
    screen
      .getByText("Shu oy ketganlar", { selector: ".stat-top span" })
      .closest(".stat-card"),
  ).toHaveTextContent("Churn: 2.9%");
  expect(screen.getByText("2 oyda 8 ta o‘quvchi ketgan")).toBeInTheDocument();
  expect(screen.getByText("7.5 oy")).toBeInTheDocument();
  const reasons = screen
    .getByRole("heading", { name: "Ketish sabablari" })
    .closest("section")!;
  expect(reasons).toHaveTextContent("Narx qimmatlik qildi4 ta · 50%");
  expect(reasons).toHaveTextContent("Sabab ko‘rsatilmagan");

  const atRisk = await screen.findByRole("table", {
    name: "Ketish xavfi bor o‘quvchilar",
  });
  const first = within(atRisk).getAllByRole("row")[1]!;
  expect(
    within(first).getByRole("link", { name: "Madina Rasulova" }),
  ).toHaveAttribute("href", "/students/s2");
  expect(first).toHaveTextContent("Yuqori");
  expect(first).toHaveTextContent("Oxirgi 3 darsda yo‘q");
  expect(first).toHaveTextContent("Ota-ona: +998901112233");
  const second = within(atRisk).getAllByRole("row")[2]!;
  expect(second).toHaveTextContent(uzs(450000));
  expect(second).toHaveTextContent("12 kun kechikkan");
  expect(screen.getByText("1 tasi yuqori xavfda")).toBeInTheDocument();
  expect(
    screen.getByRole("table", { name: "Yaqinda ketgan o‘quvchilar" }),
  ).toHaveTextContent("2026-12-10");

  await user.selectOptions(screen.getByLabelText("Davr"), "Oxirgi 12 oy");
  expect(mocked).toHaveBeenCalledWith("/churn/summary?months=12");
});
