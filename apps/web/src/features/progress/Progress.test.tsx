import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import type {
  ProgressGroupView,
  ProgressStudentView,
} from "@softlans/contracts";
import { api } from "../../api";
import { ProgressList, ProgressStudent } from "./Progress";

vi.mock("../../api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../api")>()),
  api: vi.fn(),
}));
const g = "a".repeat(24),
  s = "b".repeat(24);
const attendance = {
  lessons: 4,
  present: 2,
  late: 1,
  absent: 1,
  excused: 0,
  percent: 75,
};
const homework = { assigned: 2, submitted: 2, graded: 1, averagePercent: 80 };
const group: ProgressGroupView = {
  groupId: g,
  groupName: "A1 guruh",
  month: "2026-11",
  students: [
    {
      studentId: s,
      name: "Alisa Sinov",
      attendance,
      homework,
      exams: { taken: 1, passed: 1, averagePercent: 70 },
    },
  ],
};
const student: ProgressStudentView = {
  month: "2026-11",
  centerName: "Sinov markazi",
  student: { id: s, name: "Alisa Sinov" },
  groups: [
    {
      groupId: g,
      groupName: "A1 guruh",
      courseName: "Ingliz tili",
      attendance,
      homework,
      exams: [
        {
          examId: "e1",
          title: "Oraliq nazorat",
          examDate: "2026-11-20",
          percent: 70,
          passed: true,
          absent: false,
        },
      ],
    },
  ],
};
beforeEach(() => {
  vi.mocked(api).mockReset();
  vi.mocked(api).mockImplementation(async (path: string) =>
    path === "/homework/groups"
      ? { groups: [{ id: g, name: "A1 guruh", courseName: "Ingliz tili" }] }
      : path.startsWith("/progress/students/")
        ? student
        : group,
  );
});

it("shows a group's month and changes the month", async () => {
  render(
    <MemoryRouter initialEntries={["/progress?month=2026-11"]}>
      <ProgressList />
    </MemoryRouter>,
  );
  const table = await screen.findByRole("table");
  const row = within(table).getByRole("row", { name: /Alisa Sinov/ });
  expect(row).toHaveTextContent("75% · 3/4 dars");
  expect(row).toHaveTextContent("2/2 topshirildi · 80%");
  expect(row).toHaveTextContent("1/1 o‘tdi · 70%");
  expect(
    within(row).getByRole("link", { name: "Alisa Sinov" }),
  ).toHaveAttribute("href", `/progress/students/${s}?month=2026-11`);
  expect(api).toHaveBeenCalledWith(`/progress?groupId=${g}&month=2026-11`);
  fireEvent.change(screen.getByLabelText("Oy"), {
    target: { value: "2026-10" },
  });
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(`/progress?groupId=${g}&month=2026-10`),
  );
});

it("renders a printable student report", async () => {
  const print = vi.spyOn(window, "print").mockImplementation(() => {});
  render(
    <MemoryRouter initialEntries={[`/progress/students/${s}?month=2026-11`]}>
      <Routes>
        <Route path="/progress/students/:id" element={<ProgressStudent />} />
      </Routes>
    </MemoryRouter>,
  );
  expect(
    await screen.findByRole("heading", {
      name: "Oylik o‘zlashtirish hisoboti",
    }),
  ).toBeVisible();
  expect(screen.getByText("2026-yil noyabr", { exact: false })).toBeVisible();
  expect(
    screen.getByText(/4 ta dars: 2 keldi, 1 kechikdi, 1 kelmadi/),
  ).toBeVisible();
  expect(screen.getByRole("row", { name: /Oraliq nazorat/ })).toHaveTextContent(
    "O‘tdi",
  );
  await userEvent
    .setup()
    .click(screen.getByRole("button", { name: /Chop etish/ }));
  expect(print).toHaveBeenCalled();
});
