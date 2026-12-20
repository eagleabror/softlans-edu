import type { ExamView } from "@softlans/contracts";
import { dayLabel } from "../learning/shared";

export const examStatuses: Record<ExamView["status"], string> = {
  scheduled: "Rejalashtirilgan",
  published: "Natijalar e’lon qilingan",
  archived: "Arxivda",
};
export const examWhen = (e: {
  examDate: string;
  startTime: string;
  durationMinutes: number | null;
}) =>
  [
    dayLabel(e.examDate),
    e.startTime,
    e.durationMinutes ? `${e.durationMinutes} daqiqa` : "",
  ]
    .filter(Boolean)
    .join(" · ");
