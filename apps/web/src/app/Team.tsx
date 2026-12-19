import { PageHeading } from "../components/ui";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Plus,
  ShieldCheck,
  X,
} from "lucide-react";
import type { UserView } from "@softlans/contracts";
import { api } from "../api";
import { Notice, Password, Spinner, roleNames, useAuth } from "./common";

type TeamView = {
  users: UserView[];
  total: number;
  page: number;
  pageSize: number;
};
export function Team() {
  const { session } = useAuth();
  const [data, setData] = useState<TeamView | null>(null);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [adding, setAdding] = useState(false);
  const [success, setSuccess] = useState("");
  useEffect(() => {
    let active = true;
    setError("");
    setData(null);
    api<TeamView>(`/team?page=${page}`)
      .then((d) => {
        if (active) setData(d);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [page, version]);
  return (
    <>
      <PageHeading
        eyebrow="BIR JAMOA. BIR MAQSAD."
        title="Jamoa"
        description="Markazingizdagi insonlar va ularning kirish huquqlari."
      >
        <button
          className="button primary"
          onClick={() => {
            setAdding(true);
            setSuccess("");
          }}
        >
          <Plus size={18} /> A’zo qo‘shish
        </button>
      </PageHeading>
      {success && (
        <div className="success-note" role="status">
          <Check size={17} />
          {success}
        </div>
      )}
      {error && (
        <Notice>
          {error}{" "}
          <button
            className="text-button"
            onClick={() => setVersion(version + 1)}
          >
            Qayta urinish
          </button>
        </Notice>
      )}
      <section className="panel team-panel">
        <div className="section-heading">
          <h2>
            Jamoa a’zolari{" "}
            {data && <span className="count-tag">{data.total}</span>}
          </h2>
          <span className="muted small">Faqat sizning markazingiz</span>
        </div>
        {!data && !error ? (
          <div className="loading-panel">
            <Spinner /> Jamoa yuklanmoqda…
          </div>
        ) : (
          data && (
            <>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>FOYDALANUVCHI</th>
                      <th>EMAIL MANZILI</th>
                      <th>ROL</th>
                      <th>HISOB</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.users.map((user) => (
                      <tr key={user.id}>
                        <td>
                          <div className="table-name">
                            <span className="avatar">
                              {user.name.slice(0, 1)}
                            </span>
                            <strong>{user.name}</strong>
                            {user.id === session.user.id && (
                              <span className="you-tag">Siz</span>
                            )}
                          </div>
                        </td>
                        <td>{user.email}</td>
                        <td>
                          <span className={`role-tag role-${user.role}`}>
                            {roleNames[user.role]}
                          </span>
                        </td>
                        <td>
                          <span className="muted small">Yaratilgan</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {data.users.length === 0 && (
                  <p className="empty-state">
                    Bu sahifada foydalanuvchilar yo‘q.
                  </p>
                )}
              </div>
              <div className="pagination">
                <span>
                  {data.total} ta a’zo · {page}-sahifa
                </span>
                <div>
                  <button
                    className="icon-button"
                    aria-label="Oldingi sahifa"
                    disabled={page <= 1}
                    onClick={() => setPage(page - 1)}
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <button
                    className="icon-button"
                    aria-label="Keyingi sahifa"
                    disabled={page * data.pageSize >= data.total}
                    onClick={() => setPage(page + 1)}
                  >
                    <ChevronRight size={18} />
                  </button>
                </div>
              </div>
            </>
          )
        )}
      </section>
      <div className="team-tip">
        <ShieldCheck size={20} />
        <p>
          {session.user.role === "business_owner"
            ? "Markaz egasi sifatida administrator va o‘qituvchi hisoblarini yarata olasiz."
            : "Administrator sifatida o‘qituvchi hisoblarini yarata olasiz."}{" "}
          Har bir a’zo faqat o‘z markazining ma’lumotlariga kiradi.
        </p>
      </div>
      {adding && (
        <AddMember
          onClose={() => setAdding(false)}
          onAdded={() => {
            setAdding(false);
            setPage(1);
            setVersion(version + 1);
            setSuccess("Yangi jamoa a’zosi muvaffaqiyatli qo‘shildi.");
          }}
        />
      )}
    </>
  );
}
export function AddMember({
  onClose,
  onAdded,
  teacherOnly = false,
}: {
  onClose: () => void;
  onAdded: () => void;
  teacherOnly?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { session } = useAuth();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/team", {
        method: "POST",
        body: JSON.stringify(Object.fromEntries(new FormData(e.currentTarget))),
      });
      onAdded();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="member-dialog"
      onCancel={(e) => {
        if (busy) e.preventDefault();
        else onClose();
      }}
      aria-labelledby="member-title"
    >
      <div className="section-heading">
        <h2 id="member-title">Jamoaga a’zo qo‘shish</h2>
        <button
          className="icon-button"
          aria-label="Oynani yopish"
          onClick={onClose}
          disabled={busy}
        >
          <X size={21} />
        </button>
      </div>
      <p className="muted small">
        Yangi hisob sizning markazingizga biriktiriladi.
      </p>
      <form className="auth-form" onSubmit={submit}>
        <label htmlFor="name">Ism va familiya</label>
        <input
          className="plain-input"
          id="name"
          name="name"
          required
          minLength={2}
          maxLength={100}
          autoComplete="off"
        />
        <label htmlFor="email">Email manzili</label>
        <input
          className="plain-input"
          id="email"
          name="email"
          type="email"
          required
          maxLength={254}
          autoComplete="off"
        />
        <label htmlFor="role">Rol</label>
        <select
          className="plain-input"
          id="role"
          name="role"
          defaultValue="teacher"
        >
          <option value="teacher">O‘qituvchi</option>
          {!teacherOnly && session.user.role === "business_owner" && (
            <option value="admin">Administrator</option>
          )}
        </select>
        <label htmlFor="password">Boshlang‘ich parol</label>
        <Password minLength={12} autoComplete="new-password" />
        <p className="muted small">
          Parolni a’zoga xavfsiz aloqa orqali yetkazing.
        </p>
        {error && <Notice>{error}</Notice>}
        <button className="button primary auth-submit" disabled={busy}>
          {busy ? (
            <Spinner />
          ) : (
            <>
              Hisob yaratish
              <Plus size={17} />
            </>
          )}
        </button>
      </form>
    </dialog>
  );
}
