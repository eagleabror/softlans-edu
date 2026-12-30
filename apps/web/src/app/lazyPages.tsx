import { lazy, type ComponentType } from "react";

export const ManagementReports = lazy(() =>
  import("../features/reports/ManagementReports").then((m) => ({
    default: m.ManagementReports,
  })),
);
export const FinancialReports = lazy(() =>
  import("../features/reports/FinancialReports").then((m) => ({
    default: m.FinancialReports,
  })),
);
/** Loads one named export on demand so each screen ships in its own chunk. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- props are inferred per component
function lazyNamed<M extends Record<K, ComponentType<any>>, K extends keyof M>(
  load: () => Promise<M>,
  name: K,
) {
  return lazy<M[K]>(async () => ({ default: (await load())[name] }));
}
const students = () => import("../features/students/Students");
export const StudentsList = lazyNamed(students, "StudentsList");
export const StudentDetail = lazyNamed(students, "StudentDetail");
export const StudentForm = lazyNamed(students, "StudentForm");
export const StudentImport = lazyNamed(
  () => import("../features/students/StudentImport"),
  "StudentImport",
);
export const StudentPortal = lazyNamed(
  () => import("../features/students/StudentPortal"),
  "StudentPortal",
);
const groups = () => import("../features/groups/Groups");
export const GroupsList = lazyNamed(groups, "GroupsList");
export const GroupForm = lazyNamed(groups, "GroupForm");
export const GroupDetail = lazyNamed(groups, "GroupDetail");
const scheduling = () => import("../features/schedules/Scheduling");
export const ScheduleList = lazyNamed(scheduling, "ScheduleList");
export const ScheduleForm = lazyNamed(scheduling, "ScheduleForm");
export const Classrooms = lazyNamed(scheduling, "Classrooms");
const attendance = () => import("../features/attendance/Attendance");
export const Attendance = lazyNamed(attendance, "Attendance");
export const AttendanceMark = lazyNamed(attendance, "AttendanceMark");
export const AttendanceStats = lazyNamed(attendance, "AttendanceStats");
export const DailyReports = lazyNamed(
  () => import("../features/attendance/DailyReports"),
  "DailyReports",
);
const homework = () => import("../features/homework/Homework");
export const HomeworkList = lazyNamed(homework, "HomeworkList");
export const HomeworkDetail = lazyNamed(homework, "HomeworkDetail");
export const Gradebook = lazyNamed(homework, "Gradebook");
const exams = () => import("../features/exams/Exams");
export const ExamList = lazyNamed(exams, "ExamList");
export const ExamDetail = lazyNamed(exams, "ExamDetail");
const certificates = () => import("../features/certificates/Certificates");
export const CertificateList = lazyNamed(certificates, "CertificateList");
export const CertificateDetail = lazyNamed(certificates, "CertificateDetail");
export const VerifyCertificate = lazyNamed(
  () => import("../features/certificates/VerifyCertificate"),
  "VerifyCertificate",
);
const billing = () => import("../features/billing/Billing");
export const TuitionPayments = lazyNamed(
  () => import("../features/payments/TuitionPayments"),
  "TuitionPayments",
);
export const Billing = lazyNamed(billing, "Billing");
export const FinancialStats = lazyNamed(billing, "FinancialStats");
const debts = () => import("../features/billing/Debts");
export const Debts = lazyNamed(debts, "Debts");
export const DebtStats = lazyNamed(debts, "DebtStats");
export const Expenses = lazyNamed(
  () => import("../features/cash/Expenses"),
  "Expenses",
);
const payroll = () => import("../features/payroll/Payroll");
export const PayrollPage = lazyNamed(payroll, "PayrollPage");
export const PayrollDetail = lazyNamed(payroll, "PayrollDetail");
const leads = () => import("../features/leads/Leads");
export const LeadsList = lazyNamed(leads, "LeadsList");
export const LeadForm = lazyNamed(leads, "LeadForm");
export const LeadDetail = lazyNamed(leads, "LeadDetail");
export const TrialLessons = lazyNamed(leads, "TrialLessons");
export const FollowUps = lazyNamed(leads, "FollowUps");
export const LeadAnalytics = lazyNamed(leads, "LeadAnalytics");
export const LeadKpis = lazyNamed(leads, "LeadKpis");
const saas = () => import("../features/saas/Saas");
export const TenantSubscription = lazyNamed(saas, "TenantSubscription");
export const SubscriptionBanner = lazyNamed(saas, "SubscriptionBanner");
const onboarding = () => import("../features/saas/Onboarding");
export const Onboarding = lazyNamed(onboarding, "Onboarding");
export const SetupChecklist = lazyNamed(onboarding, "SetupChecklist");
export const SuperAdminLayout = lazyNamed(
  () => import("../features/saas/SuperAdmin"),
  "SuperAdminLayout",
);
export const Registration = lazyNamed(
  () => import("../features/auth/Registration"),
  "Registration",
);
export const Notifications = lazyNamed(
  () => import("../features/notifications/Notifications"),
  "Notifications",
);
export const TelegramSettings = lazyNamed(
  () => import("../features/notifications/Telegram"),
  "TelegramSettings",
);
export const DashboardAnalytics = lazyNamed(
  () => import("../components/DashboardAnalytics"),
  "DashboardAnalytics",
);
export const DashboardStudents = lazyNamed(
  () => import("../components/DashboardStudents"),
  "DashboardStudents",
);
export const Landing = lazyNamed(
  () => import("../features/landing/Landing"),
  "Landing",
);
export const Branches = lazyNamed(
  () => import("../features/branches/Branches"),
  "Branches",
);
export const ProgressList = lazyNamed(
  () => import("../features/progress/Progress"),
  "ProgressList",
);
export const ProgressStudent = lazyNamed(
  () => import("../features/progress/Progress"),
  "ProgressStudent",
);
export const Churn = lazyNamed(
  () => import("../features/churn/Churn"),
  "Churn",
);
export const Discounts = lazyNamed(
  () => import("../features/discounts/Discounts"),
  "Discounts",
);
