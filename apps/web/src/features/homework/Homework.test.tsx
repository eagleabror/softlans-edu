import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { Gradebook, HomeworkDetail, HomeworkList } from "./Homework";
import { StudentHomework } from "./StudentHomework";
import { api } from "../../api";
vi.mock("../../api", () => ({ api: vi.fn() }));

const id = "h".repeat(24);
const homework = {
  id,
  groupId: "g1",
  groupName: "A1 guruh",
  title: "Present Simple",
  description: "12-sahifa",
  dueDate: "2026-12-20",
  maxScore: 10,
  status: "active",
  createdAt: "2026-12-18T10:00:00Z",
  rosterCount: 2,
  submittedCount: 1,
  gradedCount: 0,
};
const detail = {
  homework,
  students: [
    {
      studentId: "s1",
      name: "Alisa Sinov",
      member: true,
      answer: "I go to school.",
      submittedAt: "2026-12-19T10:00:00Z",
      late: false,
      score: null,
      feedback: "",
      gradedAt: null,
    },
    {
      studentId: "s2",
      name: "Bobur Sinov",
      member: true,
      answer: "",
      submittedAt: null,
      late: false,
      score: 7,
      feedback: "",
      gradedAt: "2026-12-19T11:00:00Z",
    },
  ],
};
const groups = {
  groups: [{ id: "g1", name: "A1 guruh", courseName: "Ingliz tili" }],
};
beforeEach(() => {
  vi.mocked(api).mockReset();
  vi.mocked(api).mockImplementation(async (path: string, init) => {
    if (path === "/homework/groups") return groups;
    if (path.startsWith("/homework?"))
      return { homework: [homework], total: 1, page: 1, pageSize: 20 };
    if (path === "/homework" && init?.method === "POST") return { homework };
    if (path === `/homework/${id}`) return detail;
    if (path.startsWith("/homework/gradebook"))
      return {
        groupId: "g1",
        groupName: "A1 guruh",
        homework: [
          { id, title: "Present Simple", dueDate: "2026-12-20", maxScore: 10 },
        ],
        students: [
          {
            studentId: "s1",
            name: "Alisa Sinov",
            scores: [9],
            averagePercent: 90,
          },
        ],
      };
    return undefined;
  });
});
const at = (path: string, element: React.ReactNode, route: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path={route} element={element} />
        <Route path="/homework/:id" element={<p>Batafsil sahifa</p>} />
      </Routes>
    </MemoryRouter>,
  );

it("lists homework and creates new work for a group", async () => {
  at("/homework", <HomeworkList />, "/homework");
  expect(
    await screen.findByRole("link", { name: "Present Simple" }),
  ).toBeVisible();
  const table = screen.getByRole("table");
  expect(within(table).getByText("1 / 2")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Yangi vazifa" }));
  const form = screen.getByRole("form", { name: "Yangi uy vazifasi" });
  await userEvent.type(within(form).getByLabelText("Mavzu"), "Lug‘at");
  await userEvent.clear(within(form).getByLabelText("Maksimal ball"));
  await userEvent.type(within(form).getByLabelText("Maksimal ball"), "20");
  await userEvent.click(within(form).getByRole("button", { name: "Saqlash" }));
  await waitFor(() =>
    expect(vi.mocked(api)).toHaveBeenCalledWith(
      "/homework",
      expect.objectContaining({ method: "POST" }),
    ),
  );
  const call = vi
    .mocked(api)
    .mock.calls.find(([p, i]) => p === "/homework" && i?.method === "POST")!;
  expect(JSON.parse(String(call[1]!.body))).toMatchObject({
    groupId: "g1",
    title: "Lug‘at",
    maxScore: 20,
  });
  expect(await screen.findByText("Batafsil sahifa")).toBeVisible();
});

it("grades only changed rows and rejects scores above the maximum", async () => {
  at(`/homework/${id}`, <HomeworkDetail />, "/homework/:id");
  expect(await screen.findByText("I go to school.")).toBeVisible();
  const save = screen.getByRole("button", { name: "Baholarni saqlash" });
  expect(save).toBeDisabled();
  const score = screen.getByLabelText("Alisa Sinov bahosi");
  await userEvent.type(score, "11");
  await userEvent.click(save);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Baho 0 dan 10 gacha butun son bo‘lsin.",
  );
  await userEvent.clear(score);
  await userEvent.type(score, "9");
  await userEvent.type(
    screen.getByLabelText("Alisa Sinov uchun izoh"),
    "Barakalla",
  );
  await userEvent.click(save);
  await waitFor(() =>
    expect(vi.mocked(api)).toHaveBeenCalledWith(
      `/homework/${id}/grades`,
      expect.objectContaining({ method: "PUT" }),
    ),
  );
  const call = vi
    .mocked(api)
    .mock.calls.find(([p]) => p === `/homework/${id}/grades`)!;
  expect(JSON.parse(String(call[1]!.body))).toEqual({
    grades: [{ studentId: "s1", score: 9, feedback: "Barakalla" }],
  });
});

it("shows the gradebook with averages", async () => {
  at("/homework/gradebook", <Gradebook />, "/homework/gradebook");
  const table = await screen.findByRole("table", {
    name: "A1 guruh: baholar jurnali",
  });
  expect(within(table).getByText("90%")).toBeVisible();
  expect(within(table).getByText("9")).toBeVisible();
});

it("lets students answer and shows their grades", async () => {
  vi.mocked(api).mockImplementation(async (path: string) =>
    path.startsWith("/student/homework?")
      ? {
          homework: [
            {
              id,
              groupName: "A1 guruh",
              title: "Present Simple",
              description: "12-sahifa",
              dueDate: "2099-12-20",
              maxScore: 10,
              answer: "",
              submittedAt: null,
              late: false,
              score: null,
              feedback: "",
              gradedAt: null,
            },
            {
              id: "x".repeat(24),
              groupName: "A1 guruh",
              title: "Lug‘at",
              description: "",
              dueDate: "2026-12-01",
              maxScore: 20,
              answer: "words",
              submittedAt: "2026-12-01T10:00:00Z",
              late: false,
              score: 18,
              feedback: "Zo‘r",
              gradedAt: "2026-12-02T10:00:00Z",
            },
          ],
          total: 2,
          page: 1,
          pageSize: 20,
          averagePercent: 90,
        }
      : { submission: {} },
  );
  render(<StudentHomework />);
  expect(await screen.findByText("90%")).toBeVisible();
  expect(screen.getByText("18 / 20")).toBeVisible();
  expect(screen.getByText("O‘qituvchi izohi: Zo‘r")).toBeVisible();
  // Graded work offers no answer form.
  expect(screen.getAllByLabelText("Javobingiz")).toHaveLength(1);
  await userEvent.click(
    screen.getByRole("button", { name: "Javobni yuborish" }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Javob matnini kiriting.",
  );
  await userEvent.type(screen.getByLabelText("Javobingiz"), "I go to school.");
  await userEvent.click(
    screen.getByRole("button", { name: "Javobni yuborish" }),
  );
  expect(await screen.findByText("Javob yuborildi.")).toBeVisible();
  expect(vi.mocked(api)).toHaveBeenCalledWith(
    `/student/homework/${id}/submission`,
    { method: "PUT", body: JSON.stringify({ answer: "I go to school." }) },
  );
});
