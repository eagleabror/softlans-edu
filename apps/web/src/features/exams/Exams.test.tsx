import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { ExamDetail, ExamList } from "./Exams";
import { StudentExams } from "./StudentExams";
import { api } from "../../api";
vi.mock("../../api", () => ({ api: vi.fn() }));

const id = "e".repeat(24);
const exam = {
  id,
  groupId: "g1",
  groupName: "A1 guruh",
  title: "Oraliq nazorat",
  description: "",
  examDate: "2026-12-25",
  startTime: "10:00",
  durationMinutes: 90,
  sections: [
    { name: "Listening", maxScore: 40 },
    { name: "Reading", maxScore: 60 },
  ],
  passPercent: 60,
  status: "scheduled",
  maxTotal: 100,
  createdAt: "2026-12-20T10:00:00Z",
  publishedAt: null,
  rosterCount: 2,
  resultCount: 1,
};
const detail = {
  exam,
  students: [
    {
      studentId: "s1",
      name: "Alisa Sinov",
      member: true,
      scores: [36, 48],
      absent: false,
      comment: "",
      total: 84,
      percent: 84,
      passed: true,
    },
    {
      studentId: "s2",
      name: "Bobur Sinov",
      member: true,
      scores: [null, null],
      absent: false,
      comment: "",
      total: null,
      percent: null,
      passed: null,
    },
  ],
  stats: {
    entered: 1,
    absent: 0,
    passed: 1,
    averagePercent: 84,
    highestPercent: 84,
  },
};
beforeEach(() => {
  vi.mocked(api).mockReset();
  vi.mocked(api).mockImplementation(async (path: string, init) => {
    if (path === "/exams/groups")
      return {
        groups: [{ id: "g1", name: "A1 guruh", courseName: "Ingliz tili" }],
      };
    if (path.startsWith("/exams?"))
      return { exams: [exam], total: 1, page: 1, pageSize: 20 };
    if (path === "/exams" && init?.method === "POST") return { exam };
    if (path === `/exams/${id}`) return detail;
    return undefined;
  });
});
const at = (path: string, element: React.ReactNode, route: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path={route} element={element} />
        <Route path="/exams/:id" element={<p>Batafsil sahifa</p>} />
      </Routes>
    </MemoryRouter>,
  );

it("lists exams and creates one with several sections", async () => {
  at("/exams", <ExamList />, "/exams");
  expect(
    await screen.findByRole("link", { name: "Oraliq nazorat" }),
  ).toBeVisible();
  expect(screen.getByText("25.12.2026 · 10:00 · 90 daqiqa")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Yangi imtihon" }));
  const form = screen.getByRole("form", { name: "Yangi imtihon" });
  await userEvent.type(within(form).getByLabelText("Nomi"), "Yakuniy");
  await userEvent.clear(within(form).getByLabelText("1-bo‘lim nomi"));
  await userEvent.type(within(form).getByLabelText("1-bo‘lim nomi"), "Yozma");
  await userEvent.click(
    within(form).getByRole("button", { name: "Bo‘lim qo‘shish" }),
  );
  await userEvent.type(within(form).getByLabelText("2-bo‘lim nomi"), "Og‘zaki");
  expect(within(form).getByText("Jami maksimal ball: 110")).toBeVisible();
  await userEvent.click(within(form).getByRole("button", { name: "Saqlash" }));
  await waitFor(() =>
    expect(vi.mocked(api)).toHaveBeenCalledWith(
      "/exams",
      expect.objectContaining({ method: "POST" }),
    ),
  );
  const call = vi
    .mocked(api)
    .mock.calls.find(([p, i]) => p === "/exams" && i?.method === "POST")!;
  expect(JSON.parse(String(call[1]!.body))).toMatchObject({
    groupId: "g1",
    title: "Yakuniy",
    passPercent: 60,
    sections: [
      { name: "Yozma", maxScore: 100 },
      { name: "Og‘zaki", maxScore: 10 },
    ],
  });
  expect(await screen.findByText("Batafsil sahifa")).toBeVisible();
});

it("enters section scores, marks absence and publishes results", async () => {
  at(`/exams/${id}`, <ExamDetail />, "/exams/:id");
  expect(await screen.findByText("84% · O‘tdi")).toBeVisible();
  const save = screen.getByRole("button", { name: "Natijalarni saqlash" });
  expect(save).toBeDisabled();
  const listening = screen.getByLabelText("Bobur Sinov: Listening bali");
  await userEvent.type(listening, "41");
  await userEvent.click(save);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "maksimal balligacha butun son",
  );
  await userEvent.click(
    screen.getByRole("checkbox", { name: "Bobur Sinov imtihonga kelmadi" }),
  );
  expect(listening).toBeDisabled();
  await userEvent.click(save);
  await waitFor(() =>
    expect(vi.mocked(api)).toHaveBeenCalledWith(
      `/exams/${id}/results`,
      expect.objectContaining({ method: "PUT" }),
    ),
  );
  const call = vi
    .mocked(api)
    .mock.calls.find(([p]) => p === `/exams/${id}/results`)!;
  expect(JSON.parse(String(call[1]!.body))).toEqual({
    results: [
      { studentId: "s2", scores: [null, null], absent: true, comment: "" },
    ],
  });
  await userEvent.click(
    screen.getByRole("button", { name: "Natijalarni e’lon qilish" }),
  );
  await waitFor(() =>
    expect(vi.mocked(api)).toHaveBeenCalledWith(`/exams/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ status: "published" }),
    }),
  );
});

it("shows students upcoming exams and published results", async () => {
  vi.mocked(api).mockImplementation(async () => ({
    exams: [
      {
        ...exam,
        id: "a".repeat(24),
        title: "Yakuniy imtihon",
        examDate: "2099-01-10",
        result: null,
      },
      {
        ...exam,
        result: {
          scores: [36, 48],
          absent: false,
          comment: "Barakalla",
          total: 84,
          percent: 84,
          passed: true,
        },
      },
    ],
    total: 2,
    page: 1,
    pageSize: 20,
  }));
  render(<StudentExams />);
  expect(await screen.findByText("Kutilmoqda")).toBeVisible();
  expect(screen.getByText("O‘tdi")).toBeVisible();
  expect(screen.getByText("Listening: 36 / 40")).toBeVisible();
  expect(screen.getByText("84 / 100")).toBeVisible();
  expect(screen.getByText("O‘qituvchi izohi: Barakalla")).toBeVisible();
  expect(screen.getAllByText("Listening: 40 ball")).toHaveLength(1);
});
