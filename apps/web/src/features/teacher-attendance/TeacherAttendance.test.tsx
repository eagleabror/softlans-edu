import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import type { TeacherAttendanceRow } from "@softlans/contracts";
import {
  TeacherAttendance,
  TeacherAttendanceReportPage,
} from "./TeacherAttendance";
import { api } from "../../api";
vi.mock("../../api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../api")>()),
  api: vi.fn(),
}));

const mocked = vi.mocked(api);
const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Tashkent",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());
const row: TeacherAttendanceRow = {
  sessionId: "s".repeat(24),
  groupId: "g".repeat(24),
  groupName: "IELTS A1",
  lessonDate: today,
  startTime: "09:00",
  endTime: "10:30",
  sessionStatus: "scheduled",
  teacherId: "t1",
  teacherName: "Aziza Karimova",
  status: null,
  lateMinutes: 0,
  substituteTeacherId: null,
  substituteTeacherName: null,
  checkedInAt: null,
  source: null,
  note: "",
};
const list = (rows: TeacherAttendanceRow[]) => ({
  rows,
  total: rows.length,
  page: 1,
  pageSize: 50,
  timezone: "Asia/Tashkent",
});
const body = (path: string, method: string) =>
  JSON.parse(
    String(
      mocked.mock.calls.find(
        ([p, o]) => p === path && o?.method === method,
      )![1]!.body,
    ),
  ) as unknown;
const page = (ui: React.ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>);
beforeEach(() => {
  mocked.mockReset();
});

it("lets an admin mark a teacher late and pick a substitute", async () => {
  mocked.mockImplementation(async (path, init) => {
    if (String(path).startsWith("/groups/teachers"))
      return {
        teachers: [
          { id: "t1", name: "Aziza Karimova" },
          { id: "t2", name: "Malika Yusupova" },
        ],
        total: 2,
        pageSize: 20,
      };
    if (init?.method === "PUT")
      return { row: { ...row, status: "late", lateMinutes: 12 } };
    return list([row]);
  });
  const user = userEvent.setup();
  page(<TeacherAttendance manage />);
  const cell = await screen.findByRole("cell", { name: "Aziza Karimova" });
  expect(within(cell.closest("tr")!).getByText("Belgilanmagan")).toBeVisible();
  await user.click(
    screen.getByRole("button", { name: "IELTS A1, 09:00: belgilash" }),
  );
  await user.click(screen.getByRole("radio", { name: "Kechikdi" }));
  const minutes = screen.getByLabelText("Necha daqiqa kechikdi");
  await user.clear(minutes);
  await user.type(minutes, "12");
  await user.click(screen.getByRole("button", { name: "Saqlash" }));
  const path = `/teacher-attendance/sessions/${row.sessionId}`;
  await waitFor(() =>
    expect(body(path, "PUT")).toEqual({
      status: "late",
      lateMinutes: 12,
      note: "",
    }),
  );
  expect(await screen.findByRole("status")).toHaveTextContent("Saqlandi.");

  await user.click(
    screen.getByRole("button", { name: "IELTS A1, 09:00: belgilash" }),
  );
  await user.click(screen.getByRole("radio", { name: "O‘rinbosar o‘tdi" }));
  const substitute = screen.getByRole("combobox", {
    name: "O‘rinbosar o‘qituvchi",
  });
  // The lesson's own teacher cannot stand in for themselves.
  expect(
    within(substitute).queryByRole("option", { name: "Aziza Karimova" }),
  ).not.toBeInTheDocument();
  await user.selectOptions(substitute, "t2");
  mocked.mockClear();
  await user.click(screen.getByRole("button", { name: "Saqlash" }));
  await waitFor(() =>
    expect(body(path, "PUT")).toEqual({
      status: "substituted",
      substituteTeacherId: "t2",
      note: "",
    }),
  );
});

it("lets a teacher check in to today's lesson", async () => {
  mocked.mockImplementation(async (_path, init) =>
    init?.method === "POST"
      ? { row: { ...row, status: "conducted" } }
      : list([
          row,
          {
            ...row,
            sessionId: "x".repeat(24),
            status: "late",
            lateMinutes: 7,
            startTime: "11:00",
            source: "check_in",
          },
        ]),
  );
  const user = userEvent.setup();
  page(<TeacherAttendance manage={false} />);
  expect(
    await screen.findByRole("heading", { name: "Mening davomatim" }),
  ).toBeVisible();
  expect(await screen.findByText("Kechikdi · 7 daq.")).toBeVisible();
  expect(
    screen.queryByRole("columnheader", { name: "O‘qituvchi" }),
  ).not.toBeInTheDocument();
  expect(mocked).not.toHaveBeenCalledWith(
    expect.stringContaining("/groups/teachers"),
  );
  await user.click(
    screen.getByRole("button", { name: "IELTS A1, 09:00: darsga keldim" }),
  );
  await waitFor(() =>
    expect(mocked).toHaveBeenCalledWith(
      `/teacher-attendance/sessions/${row.sessionId}/check-in`,
      expect.objectContaining({ method: "POST" }),
    ),
  );
  expect(await screen.findByRole("status")).toHaveTextContent(
    "IELTS A1: kelganingiz belgilandi.",
  );
});

it("shows the monthly report per teacher", async () => {
  mocked.mockResolvedValue({
    month: today.slice(0, 7),
    timezone: "Asia/Tashkent",
    rows: [
      {
        teacherId: "t1",
        teacherName: "Aziza Karimova",
        lessons: 20,
        conducted: 16,
        late: 2,
        absent: 1,
        substituted: 1,
        unmarked: 0,
        coveredForOthers: 3,
        lateMinutes: 25,
        presencePercentage: 90,
      },
    ],
  });
  page(<TeacherAttendanceReportPage manage />);
  const header = await screen.findByRole("rowheader", {
    name: "Aziza Karimova",
  });
  const cells = within(header.closest("tr")!).getAllByRole("cell");
  expect(cells.map((c) => c.textContent)).toEqual([
    "20",
    "16",
    "2",
    "1",
    "1",
    "0",
    "3",
    "25",
    "90%",
  ]);
  expect(mocked).toHaveBeenCalledWith(
    `/teacher-attendance/report?month=${today.slice(0, 7)}`,
  );
});
