import { expect, it } from "vitest";
import {
  combineProgress,
  monthBounds,
  previousMonth,
  progressMessage,
} from "../src/reports/progress-report.js";

const row = (
  attendance: [number, number, number, number, number],
  homework: [number, number, number, number | null],
  exams: { percent: number | null; passed: boolean | null }[] = [],
) => ({
  attendance: {
    lessons: attendance[0],
    present: attendance[1],
    late: attendance[2],
    absent: attendance[3],
    excused: attendance[4],
    percent: null,
  },
  homework: {
    assigned: homework[0],
    submitted: homework[1],
    graded: homework[2],
    averagePercent: homework[3],
  },
  exams: exams.map((e, i) => ({
    examId: String(i),
    title: "",
    examDate: "",
    absent: false,
    ...e,
  })),
});

it("handles month and year boundaries", () => {
  expect(monthBounds("2026-12")).toEqual({
    from: "2026-12-01",
    to: "2027-01-01",
  });
  expect(monthBounds("2026-09")).toEqual({
    from: "2026-09-01",
    to: "2026-10-01",
  });
  expect(previousMonth("2027-01")).toBe("2026-12");
  expect(previousMonth("2026-10")).toBe("2026-09");
});

it("combines groups, weighting homework by graded work", () => {
  const t = combineProgress([
    row([8, 6, 1, 1, 0], [4, 4, 3, 90], [{ percent: 80, passed: true }]),
    row([4, 2, 0, 1, 1], [2, 1, 1, 50], [{ percent: null, passed: null }]),
  ]);
  expect(t).toEqual({
    lessons: 12,
    attended: 9,
    attendancePercent: 75, // 9 of 12 marked (excused counts as marked)
    homeworkAssigned: 6,
    homeworkSubmitted: 5,
    homeworkPercent: 80, // (90×3 + 50×1) / 4
    examsTaken: 1,
    examsPassed: 1,
    examPercent: 80,
  });
  expect(combineProgress([]).attendancePercent).toBeNull();
});

it("writes a short message with only the lines that have data", () => {
  const t = combineProgress([row([4, 3, 0, 1, 0], [0, 0, 0, null])]);
  const uz = progressMessage("uz", "2026-11", "Alisa", t);
  expect(uz.split("\n")).toEqual([
    "Assalomu alaykum! 2026-yil noyabr oyi bo‘yicha o‘zlashtirish.",
    "O‘quvchi: Alisa",
    "Davomat: 75% (4 ta darsdan 3 tasida qatnashdi)",
    "Batafsil ma’lumot uchun markaz bilan bog‘laning.",
  ]);
  const ru = progressMessage("ru", "2027-01", "Alisa", t);
  expect(ru).toContain("январь 2027");
  expect(ru).toContain("Посещаемость: 75% (посетил 3 из 4 занятий)");
  expect(ru).not.toContain("Домашние");
});
