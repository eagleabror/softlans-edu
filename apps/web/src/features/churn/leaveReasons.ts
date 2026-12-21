import type { StudentLeaveReason } from "@softlans/contracts";

export const leaveReasonLabels: Record<StudentLeaveReason, string> = {
  price: "Narx qimmatlik qildi",
  schedule: "Dars vaqti to‘g‘ri kelmadi",
  quality: "Ta’lim sifati qoniqtirmadi",
  moved: "Ko‘chib ketdi",
  finished: "Kursni tugatdi",
  academic: "O‘qishda qiyinchilik",
  other: "Boshqa sabab",
};
