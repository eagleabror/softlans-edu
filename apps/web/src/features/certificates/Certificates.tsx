import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type {
  CertificateBrandingView,
  CertificateFromExamResult,
  CertificateListView,
  CertificateView,
  ExamListView,
  StudentsView,
} from "@softlans/contracts";
import { api } from "../../api";
import {
  DataTable,
  EmptyState,
  PageHeading,
  StatusBadge,
} from "../../components/ui";
import {
  dayLabel,
  Loaded,
  tashkentToday,
  useLoad,
  type GroupOption,
} from "../learning/shared";
import { CertificateSheet } from "./CertificateSheet";
import { useManagedBranch } from "../branches/useBranches";
import "./Certificates.css";

const statuses = { issued: "Amalda", revoked: "Bekor qilingan" };

function StudentPicker({
  value,
  onChange,
}: {
  value: { id: string; name: string } | null;
  onChange: (student: { id: string; name: string } | null) => void;
}) {
  const [search, setSearch] = useState(""),
    [options, setOptions] = useState<{ id: string; name: string }[]>([]),
    [error, setError] = useState("");
  useEffect(() => {
    const term = search.trim();
    if (term.length < 2) {
      setOptions([]);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      api<StudentsView>(
        `/students?status=active&search=${encodeURIComponent(term)}`,
      )
        .then((d) => {
          if (!active) return;
          setError("");
          setOptions(
            d.students
              .slice(0, 8)
              .map((s) => ({ id: s.id, name: `${s.firstName} ${s.lastName}` })),
          );
        })
        .catch((e) => active && setError((e as Error).message));
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [search]);
  return (
    <div className="certificate-student-search">
      <label htmlFor="certificate-student-search">
        O‘quvchi
        <input
          id="certificate-student-search"
          className="plain-input"
          placeholder="Ism yoki telefon bo‘yicha qidiring"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            onChange(null);
          }}
        />
      </label>
      {value && (
        <p className="muted" role="status">
          Tanlandi: <strong>{value.name}</strong>
        </p>
      )}
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      {!value && options.length > 0 && (
        <ul
          className="certificate-student-options"
          aria-label="Topilgan o‘quvchilar"
        >
          {options.map((o) => (
            <li key={o.id}>
              <button type="button" onClick={() => onChange(o)}>
                {o.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ManualForm({
  onIssued,
  onCancel,
}: {
  onIssued: (c: CertificateView) => void;
  onCancel: () => void;
}) {
  const groups = useLoad<{ groups: GroupOption[] }>("/exams/groups");
  const [student, setStudent] = useState<{ id: string; name: string } | null>(
      null,
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!student) {
      setError("O‘quvchini qidirib tanlang.");
      return;
    }
    const form = new FormData(e.currentTarget);
    const value = (k: string) => String(form.get(k) ?? "").trim();
    setBusy(true);
    setError("");
    try {
      const saved = await api<{ certificate: CertificateView }>(
        "/certificates",
        {
          method: "POST",
          body: JSON.stringify({
            studentId: student.id,
            groupId: value("groupId") || null,
            title: value("title"),
            courseName: value("courseName"),
            scoreText: value("scoreText"),
            issueDate: value("issueDate"),
          }),
        },
      );
      onIssued(saved.certificate);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="panel student-form homework-form"
      onSubmit={submit}
      aria-labelledby="manual-certificate-title"
    >
      <h2 id="manual-certificate-title">Sertifikat berish</h2>
      <StudentPicker value={student} onChange={setStudent} />
      <div className="student-form-grid">
        <label htmlFor="certificate-group">
          Guruh (ixtiyoriy)
          <select id="certificate-group" name="groupId" className="plain-input">
            <option value="">Guruhsiz</option>
            {groups.data?.groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} · {g.courseName}
              </option>
            ))}
          </select>
        </label>
        <label htmlFor="certificate-date">
          Berilgan sana
          <input
            id="certificate-date"
            name="issueDate"
            type="date"
            className="plain-input"
            required
            defaultValue={tashkentToday()}
          />
        </label>
        <label htmlFor="certificate-course">
          Kurs nomi (bo‘sh qolsa, guruh kursi)
          <input
            id="certificate-course"
            name="courseName"
            className="plain-input"
            maxLength={120}
          />
        </label>
        <label htmlFor="certificate-score">
          Natija (ixtiyoriy, masalan “B2” yoki “87%”)
          <input
            id="certificate-score"
            name="scoreText"
            className="plain-input"
            maxLength={60}
          />
        </label>
      </div>
      <label htmlFor="certificate-title-input">
        Sertifikat matni
        <input
          id="certificate-title-input"
          name="title"
          className="plain-input"
          required
          maxLength={200}
          placeholder="Ingliz tili A1 kursini muvaffaqiyatli tamomladi"
        />
      </label>
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      <div className="homework-actions">
        <button className="button primary" disabled={busy}>
          {busy ? "Berilmoqda…" : "Sertifikat berish"}
        </button>
        <button type="button" className="button light" onClick={onCancel}>
          Bekor qilish
        </button>
      </div>
    </form>
  );
}

function FromExamForm({
  onIssued,
  onCancel,
}: {
  onIssued: () => void;
  onCancel: () => void;
}) {
  const exams = useLoad<ExamListView>("/exams?status=published");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [result, setResult] = useState<CertificateFromExamResult | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const value = (k: string) => String(form.get(k) ?? "").trim();
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const done = await api<CertificateFromExamResult>(
        "/certificates/from-exam",
        {
          method: "POST",
          body: JSON.stringify({
            examId: value("examId"),
            title: value("title"),
            issueDate: value("issueDate"),
          }),
        },
      );
      setResult(done);
      onIssued();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="panel student-form homework-form"
      onSubmit={submit}
      aria-labelledby="exam-certificate-title"
    >
      <h2 id="exam-certificate-title">Imtihondan o‘tganlarga berish</h2>
      <p className="muted">
        Natijasi e’lon qilingan imtihondan o‘tgan har bir o‘quvchiga bittadan
        sertifikat beriladi. Avval berilganlar takrorlanmaydi.
      </p>
      <Loaded resource={exams}>
        {(data) =>
          !data.exams.length ? (
            <EmptyState title="Natijasi e’lon qilingan imtihon yo‘q" />
          ) : (
            <>
              <div className="student-form-grid">
                <label htmlFor="certificate-exam">
                  Imtihon
                  <select
                    id="certificate-exam"
                    name="examId"
                    className="plain-input"
                    required
                  >
                    {data.exams.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.title} · {x.groupName} · {dayLabel(x.examDate)}
                      </option>
                    ))}
                  </select>
                </label>
                <label htmlFor="certificate-exam-date">
                  Berilgan sana
                  <input
                    id="certificate-exam-date"
                    name="issueDate"
                    type="date"
                    className="plain-input"
                    required
                    defaultValue={tashkentToday()}
                  />
                </label>
              </div>
              <label htmlFor="certificate-exam-text">
                Sertifikat matni
                <input
                  id="certificate-exam-text"
                  name="title"
                  className="plain-input"
                  required
                  maxLength={200}
                  placeholder="Yakuniy imtihondan muvaffaqiyatli o‘tdi"
                />
              </label>
              {error && (
                <p className="notice" role="alert">
                  {error}
                </p>
              )}
              {result && (
                <p className="success-note" role="status">
                  {result.issued} ta sertifikat berildi
                  {result.skipped
                    ? `, ${result.skipped} ta avval berilgan`
                    : ""}
                  .
                </p>
              )}
              <div className="homework-actions">
                <button className="button primary" disabled={busy}>
                  {busy ? "Berilmoqda…" : "Sertifikatlarni berish"}
                </button>
                <button
                  type="button"
                  className="button light"
                  onClick={onCancel}
                >
                  Yopish
                </button>
              </div>
            </>
          )
        }
      </Loaded>
    </form>
  );
}

const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"];
const readAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Faylni o‘qib bo‘lmadi."));
    reader.readAsDataURL(file);
  });

function BrandingPanel() {
  const branding = useLoad<CertificateBrandingView>("/certificates/branding");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [done, setDone] = useState("");
  async function change(body: string, method: "PUT" | "DELETE", note: string) {
    setBusy(true);
    setError("");
    setDone("");
    try {
      await api("/certificates/branding/logo", { method, body });
      setDone(note);
      branding.reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function upload(file: File | undefined) {
    if (!file) return;
    if (!LOGO_TYPES.includes(file.type)) {
      setError("Logo PNG, JPG yoki WebP rasm bo‘lsin.");
      return;
    }
    if (file.size > 200 * 1024) {
      setError("Logo hajmi 200 KB dan oshmasin.");
      return;
    }
    const image = await readAsDataUrl(file).catch((e: Error) => {
      setError(e.message);
      return null;
    });
    if (image) await change(JSON.stringify({ image }), "PUT", "Logo saqlandi.");
  }
  const logoUrl = branding.data?.logoUrl ?? null;
  return (
    <section
      className="panel certificate-branding"
      aria-labelledby="certificate-branding-title"
    >
      <div className="certificate-branding-preview">
        {logoUrl ? (
          <img src={logoUrl} alt="Markaz logotipi" />
        ) : (
          <span>Logo yo‘q</span>
        )}
      </div>
      <div className="certificate-branding-text">
        <h2 id="certificate-branding-title">Sertifikatdagi logo</h2>
        <p className="muted">
          Markazingiz logotipi barcha sertifikatlarda chiqadi. PNG, JPG yoki
          WebP, 200 KB gacha. Logo bo‘lmasa, medal belgisi chiqadi.
        </p>
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}
        {done && (
          <p className="success-note" role="status">
            {done}
          </p>
        )}
      </div>
      <div className="homework-actions">
        <label className="button light" htmlFor="certificate-logo-file">
          {busy
            ? "Saqlanmoqda…"
            : logoUrl
              ? "Logoni almashtirish"
              : "Logo yuklash"}
        </label>
        <input
          id="certificate-logo-file"
          className="certificate-file"
          type="file"
          accept={LOGO_TYPES.join(",")}
          disabled={busy}
          onChange={(e) => {
            void upload(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        {logoUrl && (
          <button
            type="button"
            className="button light"
            disabled={busy}
            onClick={() => change("{}", "DELETE", "Logo olib tashlandi.")}
          >
            Logoni olib tashlash
          </button>
        )}
      </div>
    </section>
  );
}

export function CertificateList() {
  const navigate = useNavigate();
  // The center logo is the owner's; branch managers only issue certificates.
  const branchManager = Boolean(useManagedBranch());
  const [mode, setMode] = useState<"" | "manual" | "exam">(""),
    [status, setStatus] = useState(""),
    [page, setPage] = useState(1);
  const list = useLoad<CertificateListView>(
    `/certificates?page=${page}${status ? `&status=${status}` : ""}`,
  );
  return (
    <section className="homework-module">
      <PageHeading
        eyebrow="O‘QUV JARAYONI"
        title="Sertifikatlar"
        description="Sertifikat bering, chop eting va havola orqali haqiqiyligini tekshirishga imkon bering."
      >
        <div className="homework-actions">
          <button
            type="button"
            className="button light"
            onClick={() => setMode("exam")}
            disabled={mode === "exam"}
          >
            Imtihondan berish
          </button>
          <button
            type="button"
            className="button primary"
            onClick={() => setMode("manual")}
            disabled={mode === "manual"}
          >
            Sertifikat berish
          </button>
        </div>
      </PageHeading>
      {mode === "manual" && (
        <ManualForm
          onCancel={() => setMode("")}
          onIssued={(c) => navigate(`/certificates/${c.id}`)}
        />
      )}
      {mode === "exam" && (
        <FromExamForm onCancel={() => setMode("")} onIssued={list.reload} />
      )}
      {!branchManager && <BrandingPanel />}
      <div className="panel homework-filters">
        <label htmlFor="certificate-filter-status" className="homework-field">
          Holat
          <select
            id="certificate-filter-status"
            className="plain-input"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Barchasi</option>
            <option value="issued">Amalda</option>
            <option value="revoked">Bekor qilingan</option>
          </select>
        </label>
      </div>
      <section className="panel">
        <Loaded resource={list}>
          {(data) =>
            !data.certificates.length ? (
              <EmptyState
                title={
                  status
                    ? "Tanlangan holatda sertifikat yo‘q"
                    : "Hali sertifikat berilmagan"
                }
              />
            ) : (
              <>
                <DataTable
                  caption="Berilgan sertifikatlar"
                  headings={["Raqam", "O‘quvchi", "Matn", "Sana", "Holat"]}
                >
                  {data.certificates.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <Link to={`/certificates/${c.id}`}>№ {c.number}</Link>
                      </td>
                      <td>{c.studentName}</td>
                      <td>
                        {c.title}
                        {c.scoreText && (
                          <p className="muted">Natija: {c.scoreText}</p>
                        )}
                      </td>
                      <td>{dayLabel(c.issueDate)}</td>
                      <td>
                        <StatusBadge>{statuses[c.status]}</StatusBadge>
                      </td>
                    </tr>
                  ))}
                </DataTable>
                {data.total > data.pageSize && (
                  <nav
                    className="pagination"
                    aria-label="Sertifikatlar sahifalari"
                  >
                    <span>
                      {data.total} ta sertifikat · {data.page}-sahifa
                    </span>
                    <div>
                      <button
                        type="button"
                        className="button light"
                        disabled={data.page <= 1}
                        onClick={() => setPage(data.page - 1)}
                      >
                        Oldingi
                      </button>
                      <button
                        type="button"
                        className="button light"
                        disabled={data.page * data.pageSize >= data.total}
                        onClick={() => setPage(data.page + 1)}
                      >
                        Keyingi
                      </button>
                    </div>
                  </nav>
                )}
              </>
            )
          }
        </Loaded>
      </section>
    </section>
  );
}

export function CertificateDetail() {
  const { id = "" } = useParams();
  const detail = useLoad<{ certificate: CertificateView }>(
    `/certificates/${id}`,
  );
  const [revoking, setRevoking] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [copied, setCopied] = useState(false);
  async function revoke(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const reason = String(
      new FormData(e.currentTarget).get("reason") ?? "",
    ).trim();
    setBusy(true);
    setError("");
    try {
      await api(`/certificates/${id}/revoke`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      setRevoking(false);
      detail.reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="homework-module">
      <Link className="text-button homework-back" to="/certificates">
        ← Sertifikatlar
      </Link>
      <Loaded resource={detail}>
        {({ certificate: c }) => (
          <>
            <PageHeading
              eyebrow={`№ ${c.number}`}
              title={c.studentName}
              description={`${statuses[c.status]}${c.revokedAt ? ` · Sabab: ${c.revokeReason}` : ""}`}
            >
              <div className="certificate-actions">
                <button
                  type="button"
                  className="button primary"
                  onClick={() => window.print()}
                >
                  Chop etish
                </button>
                <button
                  type="button"
                  className="button light"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(c.verifyUrl);
                      setCopied(true);
                    } catch {
                      setError(
                        "Havolani nusxalab bo‘lmadi. Uni qo‘lda belgilang.",
                      );
                    }
                  }}
                >
                  {copied ? "Nusxalandi" : "Tekshirish havolasini nusxalash"}
                </button>
                {c.status === "issued" && (
                  <button
                    type="button"
                    className="button light"
                    onClick={() => setRevoking(true)}
                    disabled={revoking}
                  >
                    Bekor qilish
                  </button>
                )}
              </div>
            </PageHeading>
            {error && (
              <p className="notice" role="alert">
                {error}
              </p>
            )}
            {revoking && (
              <form
                className="panel student-form homework-form"
                onSubmit={revoke}
                aria-labelledby="revoke-title"
              >
                <h2 id="revoke-title">
                  № {c.number} sertifikatini bekor qilish
                </h2>
                <p className="muted">
                  Bekor qilingan sertifikat tekshirish sahifasida “Bekor
                  qilingan” deb ko‘rinadi. Bu amalni qaytarib bo‘lmaydi.
                </p>
                <label htmlFor="revoke-reason">
                  Sabab
                  <input
                    id="revoke-reason"
                    name="reason"
                    className="plain-input"
                    required
                    maxLength={500}
                  />
                </label>
                <div className="homework-actions">
                  <button className="button primary" disabled={busy}>
                    {busy ? "Bekor qilinmoqda…" : "Sertifikatni bekor qilish"}
                  </button>
                  <button
                    type="button"
                    className="button light"
                    onClick={() => setRevoking(false)}
                  >
                    Yopish
                  </button>
                </div>
              </form>
            )}
            <CertificateSheet certificate={c} verifyUrl={c.verifyUrl} />
          </>
        )}
      </Loaded>
    </section>
  );
}
