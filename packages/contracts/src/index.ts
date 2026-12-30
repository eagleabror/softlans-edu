export const ROLES = [
  "super_admin",
  "business_owner",
  "admin",
  "teacher",
  "student",
] as const;
export type Role = (typeof ROLES)[number];
export interface UserView {
  id: string;
  name: string;
  email: string;
  role: Role;
  /** Staff home branch; an admin with a branch is a branch manager. */
  branchId?: string | null;
}
export interface TenantView {
  id: string;
  name: string;
}
export interface SessionView {
  user: UserView;
  tenant: TenantView | null;
}
export interface LeadStatistics {
  total: number;
  converted: number;
  todayNew: number;
  monthNew: number;
  todayTrials: number;
  overdue: number;
  conversionRate: number;
  byStatus: { _id: string; count: number }[];
  bySource: { _id: string; count: number; converted: number }[];
}
export interface DashboardView {
  leads?: LeadStatistics;
  attendance?: AttendanceSummary;
  scope: "platform" | "tenant";
  tenantCount?: number;
  teamCount: number | null;
  adminCount: number | null;
  teacherCount: number | null;
  students?: StudentStatistics;
  groups?: { total: number; active: number; activeMemberships: number };
  scheduling?: {
    todayLessons: number;
    weeklyLessons: number;
    activeClassrooms: number;
    timezone: string;
  };
  financial?: BillingSummary;
  debts?: DebtSummary;
  joinedAt: string;
}
export interface ApiError {
  error: {
    code: string;
    message: string;
    requestId: string;
    fields?: Record<string, string[]>;
  };
}

export type PlatformTenantStatus = "active" | "blocked";
export interface PlatformStatisticsView {
  totalTenants: number;
  activeTenants: number;
  blockedTenants: number;
  todayTenants: number;
  last30DaysTenants: number;
  totalStudents: number;
  totalUsers: number;
  growth: { date: string; count: number }[];
  timezone: "Asia/Tashkent";
  generatedAt: string;
}
export interface PlatformTenantView {
  id: string;
  name: string;
  status: PlatformTenantStatus;
  createdAt: string;
  statusRevision: number;
  userCount: number;
  studentCount: number;
  // No reliable tenant activity timestamp exists in the current data model.
  lastActivityAt: null;
}
export interface PlatformTenantsView {
  tenants: PlatformTenantView[];
  total: number;
  page: number;
  pageSize: number;
}
export interface PlatformTenantDetailView {
  tenant: PlatformTenantView;
  owner: { id: string; name: string; email: string } | null;
}
export interface PlatformTenantStatusView {
  tenant: Pick<PlatformTenantView, "id" | "status" | "statusRevision">;
}
export interface PlatformAuditEntry {
  id: string;
  actorId: string;
  tenantId: string;
  action: "block" | "activate";
  reason: string;
  createdAt: string;
  previousStatus: PlatformTenantStatus;
  newStatus: PlatformTenantStatus;
  revision: number;
}
export interface PlatformAuditView {
  entries: PlatformAuditEntry[];
  total: number;
  page: number;
  pageSize: number;
}

export type StudentStatus = "active" | "paused" | "archived";
export interface StudentStatistics {
  total: number;
  active: number;
  paused: number;
  recent: number;
}
export interface StudentInput {
  firstName: string;
  lastName: string;
  phone?: string;
  parentName?: string;
  parentPhone?: string;
  birthDate?: string | null;
  enrollmentDate?: string;
  notes?: string;
  /** Home branch; null = none. */
  branchId?: string | null;
}
export interface StudentView extends StudentInput {
  id: string;
  status: StudentStatus;
  /** Set while the student is archived. */
  leaveReason?: StudentLeaveReason | null;
  leaveNote?: string;
  enrollmentDate: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}
export interface StudentsView {
  students: StudentView[];
  total: number;
  page: number;
  pageSize: number;
}

export interface GroupInput {
  billingPolicy?: TuitionPolicy;
  billingDueDay?: number;
  name: string;
  courseName: string;
  teacherId: string;
  /** Null when the group belongs to no branch. */
  branchId?: string | null;
  capacity: number;
  monthlyFee: number;
  status: StudentStatus;
  startDate: string;
  description?: string;
}
export interface GroupView extends GroupInput {
  id: string;
  branchId: string | null;
  teacherName?: string;
  activeMemberCount: number;
  createdAt: string;
  updatedAt: string;
}
export interface GroupsView {
  groups: GroupView[];
  total: number;
  page: number;
  pageSize: number;
}
export interface GroupMember {
  id: string;
  studentId: string;
  enrolledAt: string;
  status: "active" | "removed";
  student: {
    id: string;
    firstName: string;
    lastName: string;
    status: StudentStatus;
  } | null;
}
export interface GroupMembersView {
  members: GroupMember[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ClassroomView {
  id: string;
  name: string;
  branchId: string | null;
  capacity: number | null;
  description: string;
  status: "active" | "inactive";
  createdAt: string;
  updatedAt: string;
}
export interface ScheduleInput {
  groupId: string;
  teacherId: string;
  classroomId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  effectiveFrom?: string | null;
  effectiveUntil?: string | null;
  status: "active" | "inactive";
}
export interface ScheduleView extends ScheduleInput {
  id: string;
  groupName?: string;
  teacherName?: string;
  classroomName?: string;
  date?: string;
  createdAt: string;
  updatedAt: string;
}
export interface SchedulesView {
  schedules: ScheduleView[];
  total: number;
  page: number;
  pageSize: number;
  timezone: string;
  weekStart?: string;
  weekEnd?: string;
}
export interface ClassroomsView {
  classrooms: ClassroomView[];
  total: number;
  page: number;
  pageSize: number;
}

export interface BillingSummary {
  month: string;
  timezone: string;
  billedAmount: number;
  receivedAmount: number;
  outstandingAmount: number;
  paymentCount: number;
}
export type TuitionPolicy = "first_partial_month" | "full_month";
export interface BillingCalculation {
  readiness?: "ready" | "schedule_missing" | "not_due";
  reason?: string | null;
  policyVersion: string;
  policy: TuitionPolicy;
  timezone: "Asia/Tashkent";
  month: string;
  monthlyFee: number;
  totalLessons: number;
  eligibleLessons: number;
  calculatedAmount: number;
  prorationAmount: number;
  approximateLessonPrice: number;
  enrolledAt: string;
  firstEnrolledAt?: string;
  dueDate: string;
  lessons: { key: string; startsAt: string }[];
}
export interface TuitionPreview {
  calculation: BillingCalculation;
  existingCharge: boolean;
  automatic: boolean;
  /** The discount rule that would apply, if any. */
  discount?: { amount: number; label: string; finalAmount: number } | null;
}
export interface ChargeView {
  id: string;
  studentId: string;
  groupId: string;
  billingMonth: string;
  studentName: string;
  groupName: string;
  originalAmount: number;
  discountAmount: number;
  /** Name of the discount rule, or "Qo‘lda o‘zgartirilgan"; empty without one. */
  discountLabel?: string;
  prorationAmount?: number;
  calculation?: BillingCalculation | null;
  finalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  status: "unpaid" | "partial" | "paid" | "cancelled";
  dueDate: string;
  createdAt: string;
  updatedAt: string;
}
export interface PaymentView {
  studentName?: string;
  id: string;
  studentId: string;
  chargeId: string;
  amount: number;
  method:
    | "cash"
    | "bank_transfer"
    | "click_manual"
    | "payme_online"
    | "click_online"
    | "paylov_online";
  paidAt: string;
  reference: string;
  note: string;
  recordedBy: string;
  createdAt: string;
  updatedAt: string;
  reversal: null | {
    id: string;
    reason: string;
    recordedBy: string;
    createdAt: string;
  };
}
export interface ChargesView {
  charges: ChargeView[];
  total: number;
  page: number;
  pageSize: number;
}
export interface PaymentsView {
  payments: PaymentView[];
  total: number;
  page: number;
  pageSize: number;
}

export interface DebtSummary {
  outstandingAmount: number;
  overdueAmount: number;
  upcomingAmount: number;
  overdue1To7: number;
  overdue8To30: number;
  overdueMoreThan30: number;
  debtorCount: number;
  overdueDebtorCount: number;
  asOf: string;
  timezone: string;
}
export interface DebtCharge extends Omit<
  ChargeView,
  "createdAt" | "updatedAt"
> {
  daysOverdue: number;
  agingBucket: "upcoming" | "1-7" | "8-30" | "31+";
}
export interface DebtsView {
  charges: DebtCharge[];
  total: number;
  page: number;
  pageSize: number;
  summary?: DebtSummary;
}
export interface GroupDebt extends Omit<DebtSummary, "asOf" | "timezone"> {
  groupId: string;
  groupName: string;
}

export interface FinancialGroup {
  id: string;
  name: string;
  students: number;
  billed: number;
  collected: number;
  outstanding: number;
  rate: number;
}
export interface FinancialReport {
  period: {
    start: string;
    end: string;
    firstMonth: string;
    lastMonth: string;
    timezone: string;
    asOf: string;
  };
  summary: {
    payments: number;
    paymentCount: number;
    billed: number;
    collected: number;
    outstanding: number;
    overdue: number;
    debtors: number;
    rate: number;
  };
  monthly: {
    month: string;
    billed: number;
    collected: number;
    payments: number;
    count: number;
  }[];
  aging: { bucket: string; amount: number }[];
  methods: { method: string; amount: number; count: number }[];
  groups: FinancialGroup[];
  totalGroups: number;
}

export type AttendanceStatus = "present" | "absent" | "late" | "excused";
export interface AttendanceSession {
  id: string;
  groupId: string;
  scheduleId: string;
  teacherId: string;
  groupName: string;
  lessonDate: string;
  startTime: string;
  endTime: string;
  status: "scheduled" | "completed" | "cancelled";
  revision: number;
  rosterCount: number;
}
export interface AttendanceSummary {
  present: number;
  absent: number;
  late: number;
  excused: number;
  marked: number;
  unmarked: number;
  attendancePercentage: number | null;
  coveragePercentage: number | null;
  totalSessions: number;
  completedSessions: number;
  awaitingSessions: number;
  cancelledSessions: number;
  timezone: string;
}
export interface AttendanceRoster {
  session: AttendanceSession;
  students: {
    studentId: string;
    name: string;
    status: AttendanceStatus | null;
    note: string;
    markedAt: string | null;
  }[];
}
export interface AttendanceSessions {
  sessions: AttendanceSession[];
  total: number;
  page: number;
  pageSize: number;
  timezone: string;
}

export type ExpenseAccountingClass =
  "operating" | "capital" | "prepayment" | "unclassified";
export interface ManagementMonth {
  month: string;
  billed: number;
  receipts: number;
  approvedSalary: number;
  salaryPaid: number;
  operatingExpenses: number;
  estimatedResult: number | null;
}
export interface ManagementReport {
  policy: "management-v1";
  period: {
    start: string;
    end: string;
    asOf: string;
    timezone: "Asia/Tashkent";
  };
  summary: Omit<ManagementMonth, "month"> & {
    debt: number;
    unclassifiedExpenses: number;
    unclassifiedMovements: number;
  };
  monthly: ManagementMonth[];
  warnings: { code: string; message: string; month?: string; count?: number }[];
  expenseCategories: {
    id: string;
    name: string;
    classification: ExpenseAccountingClass;
    amount: number;
  }[];
  groups: { id: string; name: string; billed: number; receipts: number }[];
  cash: {
    opening: number;
    openingEntries: number;
    tuition: number;
    salary: number;
    expenses: number;
    manual: number;
    transfers: number;
    closing: number;
    accounts: {
      id: string;
      name: string;
      kind: string;
      opening: number;
      openingEntries: number;
      tuition: number;
      salary: number;
      expenses: number;
      manual: number;
      transfers: number;
      closing: number;
      initialized: boolean;
    }[];
  };
  unallocated: {
    payments: { count: number; amount: number };
    salaries: { count: number; amount: number };
  };
}

export interface TuitionMonthPreview {
  deferred?: number;
  reasons?: { code: "SCHEDULE_MISSING"; count: number; message: string }[];
  month: string;
  timezone: string;
  dryRun: true;
  created: number;
  wouldCreate: number;
  skipped: number;
  amount: number;
}
export interface TuitionAutomationView {
  schedulerEnabled: boolean;
  timezone: string;
  page: number;
  pageSize: number;
  total: number;
  runs: {
    id: string;
    month: string;
    status: "running" | "completed" | "failed";
    startedAt: string;
    finishedAt: string | null;
    created: number;
    skipped: number;
    deferred?: number;
    amount: number;
    errorCode:
      | "BILLING_OWNER_REQUIRED"
      | "BILLING_TOTAL_LIMIT"
      | "BILLING_RUN_FAILED"
      | null;
  }[];
}

// Student portal responses deliberately exclude CRM notes and staff metadata.
export interface StudentAccountView {
  account: { id: string; email: string; active: boolean } | null;
}
export interface StudentAccountInput {
  email: string;
  password: string;
}
export interface StudentProfileView {
  name: string;
  email: string;
  phone: string;
  centerName: string;
  status: StudentStatus;
  enrollmentDate: string;
}
export interface StudentLessonView {
  key: string;
  groupId: string;
  groupName: string;
  courseName: string;
  date: string;
  startTime: string;
  endTime: string;
  teacherName: string;
  classroomName: string;
  status: "scheduled" | "completed" | "cancelled";
}
export interface StudentScheduleView {
  lessons: StudentLessonView[];
  weekStart: string;
  weekEnd: string;
  timezone: "Asia/Tashkent";
}
export interface StudentPage {
  total: number;
  page: number;
  pageSize: number;
}
export interface StudentAttendanceView extends StudentPage {
  month: string;
  summary: Pick<
    AttendanceSummary,
    | "present"
    | "absent"
    | "late"
    | "excused"
    | "marked"
    | "unmarked"
    | "attendancePercentage"
  >;
  lessons: {
    id: string;
    date: string;
    startTime: string;
    endTime: string;
    groupName: string;
    lessonStatus: "scheduled" | "completed" | "cancelled";
    status: AttendanceStatus | null;
  }[];
}
export interface StudentChargeView {
  id: string;
  groupName: string;
  billingMonth: string;
  finalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  status: ChargeView["status"];
  dueDate: string;
}
export interface StudentChargesView extends StudentPage {
  month: string;
  charges: StudentChargeView[];
  summary: { billed: number; paid: number; remaining: number };
}
export interface StudentPaymentsView extends StudentPage {
  month: string;
  payments: {
    id: string;
    amount: number;
    method: PaymentView["method"];
    paidAt: string;
    reversed: boolean;
  }[];
}
export interface StudentDashboardView {
  month: string;
  groups: {
    id: string;
    name: string;
    courseName: string;
    teacherName: string;
  }[];
  attendance: StudentAttendanceView["summary"];
  outstandingAmount: number;
  nextDueDate: string | null;
  nextLesson: StudentLessonView | null;
}

export interface TuitionBatchResult {
  month: string;
  status: "completed" | "partial";
  created: number;
  skipped: number;
  wouldCreate: number;
  deferred: number;
  dryRun: boolean;
  failed: number;
  errors: {
    tenantId: string;
    code: "BILLING_OWNER_REQUIRED" | "BILLING_TOTAL_LIMIT";
  }[];
  nextCursor: string | null;
}

export type HomeworkStatus = "active" | "archived";
export interface HomeworkInput {
  groupId: string;
  title: string;
  description: string;
  dueDate: string;
  maxScore: number;
}
export interface HomeworkView extends HomeworkInput {
  id: string;
  groupName: string;
  status: HomeworkStatus;
  createdAt: string;
  rosterCount: number;
  submittedCount: number;
  gradedCount: number;
}
export interface HomeworkListView {
  homework: HomeworkView[];
  total: number;
  page: number;
  pageSize: number;
}
export interface HomeworkStudentRow {
  studentId: string;
  name: string;
  /** False when the student has left the group but already has work recorded. */
  member: boolean;
  answer: string;
  submittedAt: string | null;
  late: boolean;
  score: number | null;
  feedback: string;
  gradedAt: string | null;
}
export interface HomeworkDetailView {
  homework: HomeworkView;
  students: HomeworkStudentRow[];
}
export interface HomeworkGradeInput {
  studentId: string;
  score: number | null;
  feedback: string;
}
export interface GradebookView {
  groupId: string;
  groupName: string;
  homework: { id: string; title: string; dueDate: string; maxScore: number }[];
  students: {
    studentId: string;
    name: string;
    /** Scores aligned with `homework`; null when not graded. */
    scores: (number | null)[];
    /** Average of graded work as a 0–100 percentage, or null. */
    averagePercent: number | null;
  }[];
}
export interface StudentHomeworkItem {
  id: string;
  groupName: string;
  title: string;
  description: string;
  dueDate: string;
  maxScore: number;
  answer: string;
  submittedAt: string | null;
  late: boolean;
  score: number | null;
  feedback: string;
  gradedAt: string | null;
}
export interface StudentHomeworkView {
  homework: StudentHomeworkItem[];
  total: number;
  page: number;
  pageSize: number;
  /** Average of all graded work as a 0–100 percentage, or null. */
  averagePercent: number | null;
}

export type ExamStatus = "scheduled" | "published" | "archived";
export interface ExamSection {
  name: string;
  maxScore: number;
}
export interface ExamInput {
  groupId: string;
  title: string;
  description: string;
  examDate: string;
  /** Local start time (HH:MM) or empty when not fixed. */
  startTime: string;
  durationMinutes: number | null;
  sections: ExamSection[];
  /** Minimum percentage of the total maximum needed to pass. */
  passPercent: number;
}
export interface ExamView extends ExamInput {
  id: string;
  groupName: string;
  status: ExamStatus;
  maxTotal: number;
  createdAt: string;
  publishedAt: string | null;
  rosterCount: number;
  resultCount: number;
}
export interface ExamListView {
  exams: ExamView[];
  total: number;
  page: number;
  pageSize: number;
}
export interface ExamResultRow {
  studentId: string;
  name: string;
  member: boolean;
  /** Scores aligned with the exam's sections; null when not entered. */
  scores: (number | null)[];
  absent: boolean;
  comment: string;
  total: number | null;
  percent: number | null;
  passed: boolean | null;
}
export interface ExamStats {
  entered: number;
  absent: number;
  passed: number;
  averagePercent: number | null;
  highestPercent: number | null;
}
export interface ExamDetailView {
  exam: ExamView;
  students: ExamResultRow[];
  stats: ExamStats;
}
export interface ExamResultInput {
  studentId: string;
  scores: (number | null)[];
  absent: boolean;
  comment: string;
}
export interface StudentExamItem {
  id: string;
  groupName: string;
  title: string;
  description: string;
  examDate: string;
  startTime: string;
  durationMinutes: number | null;
  sections: ExamSection[];
  maxTotal: number;
  passPercent: number;
  /** Present only once the exam is published and a result exists. */
  result: {
    scores: (number | null)[];
    absent: boolean;
    comment: string;
    total: number | null;
    percent: number | null;
    passed: boolean | null;
  } | null;
}
export interface StudentExamsView {
  exams: StudentExamItem[];
  total: number;
  page: number;
  pageSize: number;
}

export type CertificateStatus = "issued" | "revoked";
export interface CertificateView {
  id: string;
  number: string;
  studentId: string;
  studentName: string;
  centerName: string;
  groupId: string | null;
  examId: string | null;
  title: string;
  courseName: string;
  scoreText: string;
  issueDate: string;
  status: CertificateStatus;
  revokedAt: string | null;
  revokeReason: string;
  verifyCode: string;
  verifyUrl: string;
  createdAt: string;
  /** Same-origin image path of the center logo, or null when none is set. */
  logoUrl: string | null;
}
export interface CertificateListView {
  certificates: CertificateView[];
  total: number;
  page: number;
  pageSize: number;
}
export interface CertificateInput {
  studentId: string;
  groupId: string | null;
  title: string;
  courseName: string;
  scoreText: string;
  issueDate: string;
}
export interface CertificateFromExamInput {
  examId: string;
  title: string;
  issueDate: string;
}
export interface CertificateFromExamResult {
  issued: number;
  skipped: number;
}
/** The only fields anyone holding the verification link can see. */
export interface PublicCertificateView {
  number: string;
  studentName: string;
  centerName: string;
  title: string;
  courseName: string;
  scoreText: string;
  issueDate: string;
  status: CertificateStatus;
  revokedAt: string | null;
  logoUrl: string | null;
}

export interface CertificateBrandingView {
  logoUrl: string | null;
}

export type BranchStatus = "active" | "archived";
export interface BranchView {
  id: string;
  name: string;
  address: string;
  phone: string;
  status: BranchStatus;
  createdAt: string;
  updatedAt: string;
}
export interface BranchListView {
  branches: BranchView[];
}
export interface BranchInput {
  name: string;
  address?: string;
  phone?: string;
}
export interface BranchSummaryRow {
  /** Null for the "Filialsiz" row: groups and rooms without a branch. */
  branchId: string | null;
  name: string;
  status: BranchStatus;
  activeGroups: number;
  activeStudents: number;
  activeClassrooms: number;
  /** Valid payments recorded in the month, attributed by the charge's group. */
  collectedAmount: number;
  outstandingAmount: number;
  overdueAmount: number;
}
export interface BranchSummaryView {
  month: string;
  rows: BranchSummaryRow[];
  activeStudentsTotal: number;
}

export type DiscountKind = "percent" | "fixed";
export type DiscountTrigger = "manual" | "sibling" | "multi_group";
export interface DiscountRuleView {
  id: string;
  name: string;
  kind: DiscountKind;
  /** Percent (1–100) or UZS per monthly charge. */
  value: number;
  trigger: DiscountTrigger;
  startMonth: string;
  endMonth: string | null;
  status: "active" | "archived";
  /** Students with an active assignment (manual rules). */
  assignedCount: number;
  /** Charges of the current month that carry this rule. */
  monthCharges: number;
  monthAmount: number;
  createdAt: string;
}
export interface StudentDiscountView {
  id: string;
  studentId: string;
  studentName: string;
  ruleId: string;
  ruleName: string;
  kind: DiscountKind;
  value: number;
  groupId: string | null;
  groupName: string | null;
  startMonth: string;
  endMonth: string | null;
  note: string;
  status: "active" | "ended";
  createdAt: string;
}

/** Why a student left, recorded when they are archived. */
export type StudentLeaveReason =
  | "price"
  | "schedule"
  | "quality"
  | "moved"
  | "finished"
  | "academic"
  | "other";
export interface ChurnMonthView {
  month: string;
  /** Students on the books (active or paused) when the month began. */
  activeAtStart: number;
  joined: number;
  left: number;
  /** left / activeAtStart, in percent; null when nobody was on the books. */
  churnRate: number | null;
}
export interface ChurnSummaryView {
  timezone: string;
  months: ChurnMonthView[];
  /** Leavers in the whole window by reason; "unknown" when none was given. */
  reasons: { reason: StudentLeaveReason | "unknown"; count: number }[];
  /** Average months between enrollment and leaving, for the window's leavers. */
  averageTenureMonths: number | null;
  /** Students who left in the window, newest first (at most 50). */
  recent: {
    studentId: string;
    name: string;
    leftAt: string;
    reason: StudentLeaveReason | null;
    note: string;
  }[];
}
export type ChurnSignal =
  "low_attendance" | "absent_streak" | "overdue_debt" | "no_group" | "paused";
export interface AtRiskStudentView {
  studentId: string;
  name: string;
  phone: string;
  parentPhone: string;
  status: StudentStatus;
  score: number;
  level: "high" | "medium";
  signals: ChurnSignal[];
  /** Present or late share of marked lessons in the last 30 days, percent. */
  attendanceRate: number | null;
  absences: number;
  overdueAmount: number;
  /** Days since the oldest unpaid due date passed. */
  overdueDays: number;
}
export interface AtRiskView {
  from: string;
  students: AtRiskStudentView[];
}

// Monthly progress report (attendance, homework, exams) per group and student.
export interface ProgressAttendance {
  lessons: number;
  present: number;
  late: number;
  absent: number;
  excused: number;
  /** (present + late) / marked, 0–100, or null when nothing is marked. */
  percent: number | null;
}
export interface ProgressHomework {
  assigned: number;
  submitted: number;
  graded: number;
  averagePercent: number | null;
}
export interface ProgressExamItem {
  examId: string;
  title: string;
  examDate: string;
  percent: number | null;
  passed: boolean | null;
  absent: boolean;
}
export interface ProgressGroupView {
  groupId: string;
  groupName: string;
  month: string;
  students: {
    studentId: string;
    name: string;
    attendance: ProgressAttendance;
    homework: ProgressHomework;
    exams: { taken: number; passed: number; averagePercent: number | null };
  }[];
}
export interface ProgressStudentView {
  month: string;
  centerName: string;
  student: { id: string; name: string };
  groups: {
    groupId: string;
    groupName: string;
    courseName: string;
    attendance: ProgressAttendance;
    homework: ProgressHomework;
    exams: ProgressExamItem[];
  }[];
}
