import { PageHeading, Stat } from "../components/ui";
import { Suspense, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  BookOpen,
  Building2,
  GraduationCap,
  Layers,
  Plus,
  Settings2,
  ShieldCheck,
  Users,
} from "lucide-react";
import type { DashboardView } from "@softlans/contracts";
import { api } from "../api";
import {
  Notice,
  Spinner,
  managedBranchId,
  roleLabel,
  useAuth,
  uzbekDate,
} from "./common";
import {
  AttendanceStats,
  DashboardAnalytics,
  DashboardStudents,
  DebtStats,
  FinancialStats,
  LeadKpis,
  SetupChecklist,
} from "./lazyPages";

export function Dashboard() {
  const { session } = useAuth();
  const [data, setData] = useState<DashboardView | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setError("");
    api<DashboardView>("/dashboard")
      .then((d) => {
        if (active) setData(d);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [retry]);
  const owner = ["business_owner", "admin"].includes(session.user.role);
  // Branch managers get branch figures only, without center-wide money.
  const centerWide = owner && !managedBranchId(session.user);
  const platform = session.user.role === "super_admin";
  const date = uzbekDate(new Date());
  return (
    <>
      <PageHeading
        eyebrow="BUGUNGI IMKONIYATLAR"
        title={`Xush kelibsiz, ${session.user.name.split(" ")[0]}!`}
        description="Markazingizdagi yangi kun uchun hammasi tayyor."
      >
        <span className="date-chip">{date}</span>
      </PageHeading>
      {session.user.role === "business_owner" && (
        <Suspense fallback={null}>
          <SetupChecklist />
        </Suspense>
      )}
      {error ? (
        <Notice>
          {error}{" "}
          <button className="text-button" onClick={() => setRetry(retry + 1)}>
            Qayta urinish
          </button>
        </Notice>
      ) : !data ? (
        <div className="loading-panel">
          <Spinner /> Ma’lumotlar yuklanmoqda…
        </div>
      ) : (
        <div className="stats-grid dashboard-primary-stats">
          {(!owner || centerWide) && (
            <Stat
              title="Faol o‘quvchilar"
              value={data.students?.active}
              icon={<GraduationCap size={24} />}
              note="Ta’limni davom ettirayotganlar"
            />
          )}
          <Stat
            title="Faol guruhlar"
            value={data.groups?.active}
            icon={<Users size={24} />}
            note="Amaldagi guruhlar"
          />
          <Stat
            title="Bugungi darslar"
            value={data.scheduling?.todayLessons}
            icon={<BookOpen size={24} />}
            note="Asia/Tashkent · bugun"
          />
          {centerWide && (
            <Stat
              title="Oylik tushum"
              value={
                data.financial
                  ? new Intl.NumberFormat("uz-UZ", {
                      notation: "compact",
                    }).format(data.financial.receivedAmount) + " UZS"
                  : null
              }
              icon={<Layers size={24} />}
              note={data.financial?.month ?? "Joriy oy"}
            />
          )}
        </div>
      )}
      <Suspense fallback={null}>
        {data && (
          <DashboardAnalytics
            financial={owner && !!data.financial}
            attendance={data.attendance}
          />
        )}
        {owner && data?.students && <DashboardStudents />}
      </Suspense>
      {data && (
        <details className="dashboard-details panel">
          <summary>
            Barcha ko‘rsatkichlar · jamoa, o‘quvchilar va moliya
          </summary>
          <div className="stats-grid">
            <Stat
              title={platform ? "Faol markazlar" : "Jamoa a’zolari"}
              value={platform ? data.tenantCount : data.teamCount}
              icon={<Users size={21} />}
              note={
                platform
                  ? "Platformadagi o‘quv markazlari"
                  : owner
                    ? "Markazingizdagi faol hisoblar"
                    : "Jamoa ma’lumotlari rahbariyat uchun"
              }
            />
            <Stat
              title={platform ? "Faol foydalanuvchilar" : "Administratorlar"}
              value={platform ? data.teamCount : data.adminCount}
              icon={<ShieldCheck size={21} />}
              note={
                platform
                  ? "Markazlardagi faol hisoblar"
                  : "Markaz boshqaruvi jamoasi"
              }
            />
            <Stat
              title={platform ? "Sizning rolingiz" : "O‘qituvchilar"}
              value={platform ? "Super admin" : data.teacherCount}
              icon={<GraduationCap size={23} />}
              note={
                platform
                  ? "Platforma darajasidagi kirish"
                  : "Ta’lim beruvchi jamoa"
              }
            />
          </div>
          {owner && data?.students && (
            <div className="stats-grid student-stats">
              <Stat
                title="Jami o‘quvchilar"
                value={data.students.total}
                icon={<GraduationCap size={21} />}
                note="Arxivlanganlar bilan birga"
              />
              <Stat
                title="Faol o‘quvchilar"
                value={data.students.active}
                icon={<Users size={21} />}
                note="Ta’limni davom ettirayotganlar"
              />
              <Stat
                title="To‘xtatilgan o‘quvchilar"
                value={data.students.paused}
                icon={<Users size={21} />}
                note="Vaqtincha tanaffusdagi o‘quvchilar"
              />
              <Stat
                title="Yaqinda qabul qilinganlar"
                value={data.students.recent}
                icon={<Plus size={21} />}
                note="Oxirgi 30 kun ichida"
              />
            </div>
          )}
          {owner && data?.groups && (
            <div className="stats-grid">
              <Stat
                title="Jami guruhlar"
                value={data.groups.total}
                icon={<Users size={21} />}
                note="Arxivlanganlar bilan birga"
              />
              <Stat
                title="Faol guruhlar"
                value={data.groups.active}
                icon={<Users size={21} />}
                note="Amaldagi guruhlar"
              />
              <Stat
                title="Faol a’zoliklar"
                value={data.groups.activeMemberships}
                icon={<GraduationCap size={21} />}
                note="Guruhlardagi faol a’zoliklar"
              />
            </div>
          )}
          <Suspense fallback={null}>
            {data?.attendance && <AttendanceStats data={data.attendance} />}
            {data?.financial && <FinancialStats data={data.financial} />}
            {data?.debts && <DebtStats data={data.debts} />}
          </Suspense>
          {data?.scheduling && (
            <div className="stats-grid">
              <Stat
                title="Bugungi darslar"
                value={data.scheduling.todayLessons}
                icon={<Layers />}
                note="Asia/Tashkent"
              />
              <Stat
                title="Faol xonalar"
                value={data.scheduling.activeClassrooms}
                icon={<Building2 />}
                note="Markaz doirasida"
              />
              <Stat
                title="Haftalik darslar"
                value={data.scheduling.weeklyLessons}
                icon={<Layers />}
                note="Joriy hafta"
              />
            </div>
          )}
          {owner && data?.leads && (
            <section aria-label="Lead CRM ko‘rsatkichlari">
              <h2>Lead CRM</h2>
              <Suspense fallback={null}>
                <LeadKpis data={data.leads} />
              </Suspense>
            </section>
          )}
        </details>
      )}
      <div className="dashboard-grid">
        <section className="panel quick-panel">
          <div className="section-heading">
            <h2>Keyingi qadam</h2>
            <span className="small-tag">SIZ UCHUN</span>
          </div>
          <p className="muted small">
            Ishni boshlash uchun kerakli bo‘limni tanlang.
          </p>
          {owner && (
            <QuickLink
              to="/team"
              icon={<Users size={21} />}
              title="Jamoangizni shakllantiring"
              text="Administrator va o‘qituvchilar hisoblarini yarating."
            />
          )}
          {session.tenant && (
            <QuickLink
              to="/center"
              icon={<Building2 size={21} />}
              title="Markazingiz bilan tanishing"
              text="Markaz ma’lumotlari va ish maydonini ko‘ring."
            />
          )}
          <QuickLink
            to="/account"
            icon={<Settings2 size={21} />}
            title="Shaxsiy hisobingiz"
            text="Hisob ma’lumotlari va kirish huquqlaringiz."
          />
        </section>
        <section className="panel account-summary">
          <div className="section-heading">
            <h2>Sizning maydoningiz</h2>
            <span className="status-pill">
              <span className="status-dot" /> Faol
            </span>
          </div>
          <span className="summary-art">
            <Layers size={35} strokeWidth={1.3} />
          </span>
          <h3>{session.tenant?.name ?? "SoftLans platformasi"}</h3>
          <p>{roleLabel(session.user)}</p>
          <div className="summary-divider" />
          <div className="summary-row">
            <span>Hisob turi</span>
            <strong>{platform ? "Platforma" : "Markaz hisobi"}</strong>
          </div>
          <div className="summary-row">
            <span>Ro‘yxatdan o‘tgan</span>
            <strong>{data ? uzbekDate(new Date(data.joinedAt)) : "…"}</strong>
          </div>
          <div className="privacy-line">
            <ShieldCheck size={15} />{" "}
            {platform
              ? "Platforma ma’lumotlariga ruxsat berilgan"
              : "Ma’lumotlar markazingiz doirasida saqlanadi"}
          </div>
        </section>
      </div>
    </>
  );
}
function QuickLink({
  to,
  icon,
  title,
  text,
}: {
  to: string;
  icon: ReactNode;
  title: string;
  text: string;
}) {
  return (
    <Link className="quick-link" to={to}>
      <span className="quick-icon">{icon}</span>
      <div>
        <strong>{title}</strong>
        <p>{text}</p>
      </div>
      <ArrowUpRight size={19} />
    </Link>
  );
}
