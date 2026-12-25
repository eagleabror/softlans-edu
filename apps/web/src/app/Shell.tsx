import { SecuritySettings } from "../features/auth/MfaSecurity";
import { PasswordSecurity } from "../features/auth/PasswordSecurity";
import { PageHeading } from "../components/ui";
import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, Navigate, NavLink, Route, Routes } from "react-router-dom";
import {
  Banknote,
  BellRing,
  CalendarClock,
  CalendarDays,
  ChartColumn,
  CircleUserRound,
  ClipboardCheck,
  CreditCard,
  DoorOpen,
  FileText,
  Gem,
  HandCoins,
  Receipt,
  TrendingUp,
  UserPlus,
  UsersRound,
  Smartphone,
  NotebookPen,
  FileCheck2,
  Award,
  MapPin,
  BadgePercent,
  UserMinus,
  Wallet,
  Building2,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings2,
  ShieldCheck,
  Sparkles,
  Users,
  X,
  ChartLine,
} from "lucide-react";
import { api, HttpError } from "../api";
import {
  Logo,
  Notice,
  Spinner,
  managedBranchId,
  roleLabel,
  routeFallback,
  useAuth,
} from "./common";
import {
  Attendance,
  AttendanceMark,
  Billing,
  Classrooms,
  DailyReports,
  Debts,
  Expenses,
  FinancialReports,
  FollowUps,
  GroupDetail,
  GroupForm,
  GroupsList,
  LeadAnalytics,
  LeadDetail,
  LeadForm,
  LeadsList,
  ManagementReports,
  Notifications,
  Onboarding,
  PayrollDetail,
  PayrollPage,
  ScheduleForm,
  ScheduleList,
  StudentDetail,
  StudentForm,
  StudentImport,
  StudentsList,
  SubscriptionBanner,
  TelegramSettings,
  TenantSubscription,
  TrialLessons,
  TuitionPayments,
  HomeworkList,
  HomeworkDetail,
  Gradebook,
  ExamList,
  ExamDetail,
  CertificateList,
  CertificateDetail,
  Branches,
  Discounts,
  Churn,
  ProgressList,
  ProgressStudent,
} from "./lazyPages";
import { Dashboard } from "./Dashboard";
import { Team } from "./Team";
import { Account, Center } from "./Account";

type NavItem = {
  to: string;
  label: string;
  ariaLabel?: string;
  icon: ReactNode;
  end?: boolean;
  show: boolean;
};
type NavGroup = { id: string; label: string; items: NavItem[] };
export function Shell() {
  const { session, setSession, onPasswordUpdated } = useAuth();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(
    () => window.matchMedia?.("(max-width: 700px)").matches ?? false,
  );
  const sidebar = useRef<HTMLDivElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const media = window.matchMedia?.("(max-width: 700px)");
    if (!media) return;
    const sync = () => {
      setMobile(media.matches);
      setOpen(false);
    };
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  useEffect(() => {
    if (!mobile || !open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButton.current?.focus({ preventScroll: true });
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
      }
      if (event.key !== "Tab") return;
      const controls = sidebar.current?.querySelectorAll<HTMLElement>(
        "a[href], button:not([disabled])",
      );
      const first = controls?.[0],
        last = controls?.[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", keydown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", keydown);
      if (window.matchMedia?.("(max-width: 700px)").matches)
        menuButton.current?.focus({ preventScroll: true });
    };
  }, [mobile, open]);
  const [logoutError, setLogoutError] = useState("");
  const [busy, setBusy] = useState(false);
  const canManage = ["business_owner", "admin"].includes(session.user.role);
  const isOwner = session.user.role === "business_owner";
  const hasTenant = Boolean(session.tenant);
  // Branch managers do not see center-wide expenses, cash or analytics.
  const centerFinance = canManage && !managedBranchId(session.user);
  // Groups only reorder destinations; each item keeps its role/tenant rule.
  const navGroups: NavGroup[] = [
    {
      id: "learning",
      label: "O‘QUV JARAYONI",
      items: [
        {
          to: "/students",
          label: "O‘quvchilar",
          icon: <GraduationCap size={19} />,
          show: canManage,
        },
        {
          to: "/groups",
          label: "Guruhlar",
          icon: <UsersRound size={19} />,
          show: hasTenant,
        },
        {
          to: "/attendance",
          label: "Davomat",
          icon: <ClipboardCheck size={19} />,
          show: hasTenant,
        },
        {
          to: "/homework",
          label: "Uy vazifalari",
          icon: <NotebookPen size={19} />,
          show: hasTenant,
        },
        {
          to: "/exams",
          label: "Imtihonlar",
          icon: <FileCheck2 size={19} />,
          show: hasTenant,
        },
        {
          to: "/progress",
          label: "O‘zlashtirish",
          icon: <ChartLine size={19} />,
          show: hasTenant,
        },
        {
          to: "/certificates",
          label: "Sertifikatlar",
          icon: <Award size={19} />,
          show: hasTenant && canManage,
        },
        {
          to: "/schedules",
          label: "Dars jadvali",
          icon: <CalendarClock size={19} />,
          show: hasTenant,
        },
        {
          to: "/schedules/weekly",
          label: "Haftalik kalendar",
          icon: <CalendarDays size={19} />,
          show: hasTenant,
        },
        {
          to: "/classrooms",
          label: "Xonalar",
          icon: <DoorOpen size={19} />,
          show: canManage,
        },
      ],
    },
    {
      id: "finance",
      label: "MOLIYA",
      items: [
        {
          to: "/billing",
          label: "To‘lovlar",
          icon: <CreditCard size={19} />,
          show: canManage,
        },
        {
          to: "/billing/online",
          label: "Onlayn to‘lovlar",
          icon: <Smartphone size={19} />,
          show: canManage,
        },
        {
          to: "/discounts",
          label: "Chegirmalar",
          icon: <BadgePercent size={19} />,
          show: canManage && hasTenant,
        },
        {
          to: "/debts",
          label: "Qarzdorlar",
          icon: <HandCoins size={19} />,
          show: canManage,
        },
        {
          to: "/expenses",
          label: "Xarajatlar",
          icon: <Receipt size={19} />,
          show: centerFinance,
        },
        {
          to: "/cash/accounts",
          label: "Kassa va bank hisoblari",
          icon: <Wallet size={19} />,
          show: isOwner,
        },
        {
          to: "/payroll",
          label: "O‘qituvchilar maoshi",
          icon: <Banknote size={19} />,
          show: ["business_owner", "teacher"].includes(session.user.role),
        },
        {
          to: "/reports/management",
          label: "Foyda va pul oqimi",
          icon: <TrendingUp size={19} />,
          show: isOwner,
        },
        {
          to: "/reports",
          label: "Moliyaviy hisobotlar",
          icon: <ChartColumn size={19} />,
          end: true,
          show: centerFinance,
        },
      ],
    },
    {
      id: "crm",
      label: "CRM VA JAMOA",
      items: [
        {
          to: "/leads",
          label: "Lead CRM",
          icon: <UserPlus size={19} />,
          show: canManage,
        },
        {
          to: "/churn",
          label: "O‘quvchilar ketishi",
          icon: <UserMinus size={19} />,
          show: canManage && hasTenant,
        },
        {
          to: "/team",
          label: "Jamoa",
          icon: <Users size={19} />,
          show: canManage,
        },
        {
          to: "/branches",
          label: "Filiallar",
          icon: <MapPin size={19} />,
          show: canManage && hasTenant,
        },
      ],
    },
    {
      id: "settings",
      label: "SOZLAMALAR",
      items: [
        {
          to: "/center",
          label: "Markaz ma’lumotlari",
          icon: <Building2 size={19} />,
          show: hasTenant,
        },
        {
          to: "/notifications",
          label: "Telegram xabarnomalari",
          icon: <BellRing size={19} />,
          show: hasTenant && canManage,
        },
        {
          to: "/daily-reports",
          label: "Kunlik hisobotlar",
          icon: <FileText size={19} />,
          show: isOwner,
        },
        {
          to: "/settings/telegram",
          label: "Sozlamalar · Telegram",
          icon: <Settings2 size={19} />,
          show: hasTenant,
        },
        {
          to: "/settings/subscription",
          label: "Sozlamalar · Obuna va tariflar",
          ariaLabel: "Obuna",
          icon: <Gem size={19} />,
          show: isOwner,
        },
        {
          to: "/account",
          label: "Hisobim",
          icon: <CircleUserRound size={19} />,
          show: true,
        },
      ],
    },
  ];
  const navLink = (item: NavItem) => (
    <NavLink
      key={item.to}
      to={item.to}
      end={item.end}
      aria-label={item.ariaLabel ?? item.label}
      onClick={() => setOpen(false)}
    >
      {item.icon}
      {item.label}
    </NavLink>
  );
  async function logout() {
    setBusy(true);
    setLogoutError("");
    try {
      await api("/auth/logout", { method: "POST", body: "{}" });
      setSession(null);
    } catch (e) {
      if (e instanceof HttpError && e.status === 401) setSession(null);
      else setLogoutError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={`app-shell ${collapsed ? "sidebar-collapsed" : ""}`}>
      <a className="skip-content" href="#main-content">
        Asosiy mazmunga o‘tish
      </a>
      {open && (
        <button
          className="sidebar-overlay"
          tabIndex={-1}
          aria-label="Menyuni yopish"
          onClick={() => setOpen(false)}
        />
      )}
      {/* A div, not <aside>: ARIA does not allow role="dialog" on aside. */}
      <div
        id="app-sidebar"
        ref={sidebar}
        className={`sidebar ${open ? "sidebar-open" : ""}`}
        inert={mobile && !open}
        role={mobile && open ? "dialog" : "complementary"}
        aria-modal={mobile && open ? true : undefined}
        aria-label="Asosiy menyu paneli"
      >
        <Link
          className="logo-link"
          to="/"
          aria-label="SoftLans edu · Bosh sahifa"
          onClick={() => setOpen(false)}
        >
          <Logo />
        </Link>
        <button
          ref={closeButton}
          className="mobile-close icon-button"
          aria-label="Menyuni yopish"
          onClick={() => setOpen(false)}
        >
          <X size={20} />
        </button>
        <div className="workspace-card">
          <div className="workspace-icon">
            <Building2 size={20} />
          </div>
          <div>
            <strong>{session.tenant?.name ?? "SoftLans platformasi"}</strong>
            <span>
              {session.tenant ? "O‘quv markazi" : "Platforma boshqaruvi"}
            </span>
          </div>
          <span className="workspace-dot" />
        </div>
        <span className="nav-label">ASOSIY MENYU</span>
        <nav aria-label="Asosiy menyu">
          {navLink({
            to: "/",
            label: "Bosh sahifa",
            icon: <LayoutDashboard size={19} />,
            end: true,
            show: true,
          })}
          {navGroups.map((group) => {
            const items = group.items.filter((item) => item.show);
            if (!items.length) return null;
            const labelId = `nav-group-${group.id}`;
            return (
              <div
                key={group.id}
                className="nav-group"
                role="group"
                aria-labelledby={labelId}
              >
                <span className="nav-label" id={labelId}>
                  {group.label}
                </span>
                {items.map(navLink)}
              </div>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          <div className="phase-card">
            <span className="phase-icon">
              <Sparkles size={17} />
            </span>
            <strong>Birgalikda rivojlanamiz</strong>
            <p>Ta’limdagi katta maqsadlar kichik qadamlardan boshlanadi.</p>
            <span>
              SoftLans Edu <span className="phase-badge">1-bosqich</span>
            </span>
          </div>
          <div className="sidebar-user">
            <span className="avatar">
              {session.user.name.slice(0, 1).toUpperCase()}
            </span>
            <div>
              <strong>{session.user.name}</strong>
              <span>{roleLabel(session.user)}</span>
            </div>
            <button
              className="icon-button"
              onClick={logout}
              disabled={busy}
              aria-label="Hisobdan chiqish"
              title="Hisobdan chiqish"
            >
              {busy ? <Spinner /> : <LogOut size={18} />}
            </button>
          </div>
          {logoutError && <Notice>{logoutError}</Notice>}
        </div>
      </div>
      <div className="app-main" inert={mobile && open}>
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="desktop-collapse icon-button"
              aria-controls="app-sidebar"
              aria-expanded={!collapsed}
              aria-label={
                collapsed ? "Menyuni kengaytirish" : "Menyuni yig‘ish"
              }
              onClick={() => setCollapsed(!collapsed)}
            >
              {collapsed ? (
                <ChevronRight size={20} />
              ) : (
                <ChevronLeft size={20} />
              )}
            </button>
            <button
              ref={menuButton}
              className="mobile-menu icon-button"
              aria-controls="app-sidebar"
              aria-label="Menyuni ochish"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              <Menu size={22} />
            </button>
            <span className="breadcrumb">
              Ish maydoni <ChevronRight size={13} />
              <strong>
                {session.tenant ? "Mening markazim" : "Platforma"}
              </strong>
            </span>
          </div>
          <span className="topbar-safe">
            <span className="status-dot" /> Xavfsiz ish maydoni{" "}
            <ShieldCheck size={16} />
          </span>
        </header>
        <main id="main-content" className="page-content" tabIndex={-1}>
          {session.tenant && (
            <Suspense fallback={null}>
              <SubscriptionBanner
                owner={session.user.role === "business_owner"}
              />
            </Suspense>
          )}
          <Suspense fallback={routeFallback}>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              {centerFinance &&
                ["/expenses", "/expenses/new", "/expenses/:id"].map((path) => (
                  <Route
                    key={path}
                    path={path}
                    element={
                      <Expenses
                        owner={session.user.role === "business_owner"}
                      />
                    }
                  />
                ))}
              {session.user.role === "business_owner" &&
                [
                  "/expenses/categories",
                  "/cash/accounts",
                  "/cash/movements",
                  "/cash/daily",
                ].map((path) => (
                  <Route key={path} path={path} element={<Expenses owner />} />
                ))}
              {session.user.role === "business_owner" && (
                <Route
                  path="/onboarding"
                  element={
                    <Onboarding
                      onCenterSaved={(name) =>
                        setSession({
                          ...session,
                          tenant: session.tenant
                            ? { ...session.tenant, name }
                            : null,
                        })
                      }
                    />
                  }
                />
              )}
              <Route
                path="/super-admin/*"
                element={
                  <section className="panel">
                    <h1>Bu sahifaga kirish uchun ruxsat yo‘q.</h1>
                    <Link className="button light" to="/">
                      Bosh sahifaga qaytish
                    </Link>
                  </section>
                }
              />
              {canManage && (
                <>
                  <Route path="/leads" element={<LeadsList />} />
                  <Route
                    path="/leads/pipeline"
                    element={<LeadsList pipeline />}
                  />
                  <Route path="/leads/new" element={<LeadForm />} />
                  <Route path="/leads/:id/edit" element={<LeadForm edit />} />
                  <Route path="/leads/:id" element={<LeadDetail />} />
                  <Route path="/leads/analytics" element={<LeadAnalytics />} />
                  <Route path="/trial-lessons" element={<TrialLessons />} />
                  <Route path="/follow-ups" element={<FollowUps />} />
                </>
              )}
              {["business_owner", "teacher"].includes(session.user.role) && (
                <>
                  <Route
                    path="/payroll"
                    element={
                      <PayrollPage
                        owner={session.user.role === "business_owner"}
                      />
                    }
                  />
                  <Route
                    path="/payroll/:id"
                    element={
                      <PayrollDetail
                        owner={session.user.role === "business_owner"}
                      />
                    }
                  />
                </>
              )}
              {session.user.role === "business_owner" && (
                <Route
                  path="/payroll/settings"
                  element={<PayrollPage owner settings />}
                />
              )}
              {session.tenant && (
                <>
                  <Route path="/homework" element={<HomeworkList />} />
                  <Route path="/homework/gradebook" element={<Gradebook />} />
                  <Route path="/homework/:id" element={<HomeworkDetail />} />
                  <Route path="/exams" element={<ExamList />} />
                  <Route path="/exams/:id" element={<ExamDetail />} />
                  <Route path="/progress" element={<ProgressList />} />
                  <Route
                    path="/progress/students/:id"
                    element={<ProgressStudent />}
                  />
                  {canManage && (
                    <>
                      <Route
                        path="/certificates"
                        element={<CertificateList />}
                      />
                      <Route
                        path="/certificates/:id"
                        element={<CertificateDetail />}
                      />
                    </>
                  )}
                  <Route path="/attendance" element={<Attendance />} />
                  <Route path="/attendance/today" element={<Attendance />} />
                  <Route
                    path="/attendance/history"
                    element={<Attendance history />}
                  />
                  <Route
                    path="/attendance/groups/:groupId"
                    element={<Attendance history />}
                  />
                  <Route
                    path="/attendance/students/:studentId"
                    element={<Attendance history />}
                  />
                  <Route
                    path="/attendance/sessions/:id"
                    element={<AttendanceMark manage={canManage} />}
                  />
                </>
              )}

              {session.user.role === "business_owner" && (
                <Route
                  path="/reports/management"
                  element={
                    <Suspense fallback={<p role="status">Yuklanmoqda…</p>}>
                      <ManagementReports />
                    </Suspense>
                  }
                />
              )}
              {canManage && (
                <>
                  {centerFinance && (
                    <Route
                      path="/reports"
                      element={
                        <Suspense fallback={<p role="status">Yuklanmoqda…</p>}>
                          <FinancialReports />
                        </Suspense>
                      }
                    />
                  )}
                  <Route path="/debts" element={<Debts />} />
                  <Route path="/debts/overdue" element={<Debts overdue />} />
                  <Route path="/debts/groups" element={<Debts groups />} />
                  <Route path="/debts/students/:id" element={<Debts />} />
                  <Route
                    path="/billing"
                    element={
                      <Billing owner={session.user.role === "business_owner"} />
                    }
                  />
                  <Route
                    path="/billing/online"
                    element={
                      <TuitionPayments
                        owner={session.user.role === "business_owner"}
                      />
                    }
                  />
                  <Route
                    path="/billing/history"
                    element={
                      <Billing
                        owner={session.user.role === "business_owner"}
                        history
                      />
                    }
                  />
                  <Route
                    path="/students/:id/finance"
                    element={
                      <Billing owner={session.user.role === "business_owner"} />
                    }
                  />
                  <Route
                    path="/students/:id/finance/history"
                    element={
                      <Billing
                        owner={session.user.role === "business_owner"}
                        history
                      />
                    }
                  />
                </>
              )}
              {canManage && <Route path="/team" element={<Team />} />}
              {canManage && session.tenant && (
                <Route path="/branches" element={<Branches />} />
              )}
              {canManage && session.tenant && (
                <Route path="/discounts" element={<Discounts />} />
              )}
              {canManage && session.tenant && (
                <Route path="/churn" element={<Churn />} />
              )}
              {canManage && (
                <>
                  <Route path="/students" element={<StudentsList />} />
                  <Route path="/students/import" element={<StudentImport />} />
                  <Route path="/students/new" element={<StudentForm />} />
                  <Route path="/students/:id" element={<StudentDetail />} />
                  <Route
                    path="/students/:id/edit"
                    element={<StudentForm edit />}
                  />
                </>
              )}
              {session.tenant && (
                <Route
                  path="/groups"
                  element={<GroupsList manage={canManage} />}
                />
              )}
              {session.tenant && (
                <Route
                  path="/groups/:id"
                  element={<GroupDetail manage={canManage} />}
                />
              )}
              {canManage && (
                <Route path="/groups/new" element={<GroupForm />} />
              )}
              {canManage && (
                <Route path="/groups/:id/edit" element={<GroupForm edit />} />
              )}
              {session.tenant && <Route path="/center" element={<Center />} />}
              {session.tenant && (
                <Route
                  path="/schedules"
                  element={<ScheduleList manage={canManage} />}
                />
              )}
              {session.tenant && (
                <Route
                  path="/schedules/weekly"
                  element={<ScheduleList manage={canManage} weekly />}
                />
              )}
              {canManage && (
                <Route path="/schedules/new" element={<ScheduleForm />} />
              )}
              {canManage && (
                <Route
                  path="/schedules/:id/edit"
                  element={<ScheduleForm edit />}
                />
              )}
              {canManage && (
                <Route path="/classrooms" element={<Classrooms />} />
              )}
              {session.tenant && (
                <>
                  {canManage && (
                    <Route
                      path="/notifications"
                      element={
                        <Notifications
                          owner={session.user.role === "business_owner"}
                        />
                      }
                    />
                  )}
                  <Route
                    path="/settings/telegram"
                    element={<TelegramSettings />}
                  />
                </>
              )}
              {session.user.role === "business_owner" && (
                <Route path="/daily-reports" element={<DailyReports />} />
              )}
              <Route
                path="/settings/subscription"
                element={
                  session.user.role === "business_owner" ? (
                    <TenantSubscription />
                  ) : (
                    <section className="panel">
                      <h1>Obunani faqat markaz egasi boshqaradi.</h1>
                      <Link className="button light" to="/account">
                        Hisobimga qaytish
                      </Link>
                    </section>
                  )
                }
              />
              <Route path="/account" element={<Account />} />
              <Route
                path="/account/security"
                element={
                  <SecuritySettings onSignedOut={() => setSession(null)} />
                }
              />
              <Route
                path="/account/change-password"
                element={
                  <>
                    <PageHeading
                      eyebrow="SHAXSIY MAYDON"
                      title="Hisob xavfsizligi"
                      description="Parolingiz va hisobingizni himoyalang."
                    />
                    <PasswordSecurity
                      mode="change"
                      onSignedOut={onPasswordUpdated}
                    />
                  </>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
          <footer className="page-footer">
            <Logo />
            <span>Ta’limni rivojlantirish uchun yaratilgan.</span>
            <span>© {new Date().getFullYear()} SoftLans</span>
          </footer>
        </main>
      </div>
    </div>
  );
}
