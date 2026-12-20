import { MfaLoginChallenge } from "../features/auth/MfaSecurity";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Building2,
  CheckCheck,
  ChevronDown,
  CircleHelp,
  GraduationCap,
  Mail,
  Plus,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import type { SessionView } from "@softlans/contracts";
import { api } from "../api";
import { Logo, Notice, Password, Spinner, routeFallback } from "./common";
import { Registration } from "./lazyPages";

export function AuthPage({
  register,
  onSession,
  passwordUpdated = false,
}: {
  register?: boolean;
  passwordUpdated?: boolean;
  onSession: (s: SessionView) => void;
}) {
  const [challenge, setChallenge] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  useEffect(() => {
    setError("");
  }, [register]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const result = await api<SessionView | { mfaRequired: true }>(
        register ? "/auth/register" : "/auth/login",
        { method: "POST", body: JSON.stringify(data) },
      );
      if ("mfaRequired" in result) {
        setChallenge(true);
        return;
      }
      onSession(result);
      navigate("/");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (challenge)
    return (
      <MfaLoginChallenge
        onCancel={() => setChallenge(false)}
        onSession={(s) => {
          onSession(s);
          navigate("/");
        }}
      />
    );
  return (
    <main className="auth-page">
      <section className="auth-story">
        <Logo light />
        <div className="story-content">
          <span className="eyebrow">
            <span className="status-dot" /> TA’LIM UCHUN YARATILGAN
          </span>
          <p className="story-title">
            Katta maqsadlar.
            <br />
            Tartibli <span>boshqaruv.</span>
          </p>
          <p>
            Markazingiz, jamoangiz va yangi imkoniyatlar.
            <br />
            Barchasi bitta qulay maydonda.
          </p>
          <div className="story-art" aria-hidden="true">
            <div className="orbit orbit-one" />
            <div className="orbit orbit-two" />
            <div className="art-tile art-tile-back">
              <BookOpen size={35} strokeWidth={1.3} />
            </div>
            <div className="art-main">
              <div className="art-top">
                <span className="art-mark">
                  <GraduationCap size={25} />
                </span>
                <span>
                  Yangi bosqichga
                  <br />
                  <strong>birgalikda.</strong>
                </span>
                <ArrowUpRight size={22} />
              </div>
              <div className="art-line" />
              <div className="art-people">
                <span>AK</span>
                <span>MA</span>
                <span>SU</span>
                <span>
                  <Plus size={15} />
                </span>
                <div>
                  Bir jamoa.
                  <br />
                  <strong>Bir maqsad.</strong>
                </div>
              </div>
            </div>
            <div className="art-badge">
              <CheckCheck size={19} /> Hamma narsa o‘z joyida
            </div>
            <span className="art-spark">
              <Sparkles size={28} strokeWidth={1.2} />
            </span>
          </div>
        </div>
        <div className="story-footer">
          <span>O‘zbekistondagi ta’lim markazlari uchun</span>
          <span>✦</span>
        </div>
      </section>
      <section className="auth-form-area">
        <div className="auth-mobile-brand">
          <Logo />
        </div>
        <div className="auth-top-note">
          {register ? "Hisobingiz bormi?" : "SoftLans’da yangimisiz?"}{" "}
          <Link to={register ? "/login" : "/register"}>
            {register ? "Kirish" : "Hisob ochish"} <ArrowUpRight size={14} />
          </Link>
        </div>
        <div
          className="auth-form-content"
          key={register ? "register" : "login"}
        >
          <div className="auth-symbol">
            <GraduationCap size={26} strokeWidth={1.5} />
          </div>
          <span className="form-eyebrow">SOFTLANS EDU’GA XUSH KELIBSIZ</span>
          <h1>
            {register
              ? "Yangi boshlanish shu yerda."
              : "Yana ko‘rishganimizdan xursandmiz."}
          </h1>
          <p className="muted">
            {register
              ? "Markazingiz uchun hisob oching va jamoangizni birlashtiring."
              : "Hisobingizga kiring va markazingiz ishini davom ettiring."}
          </p>
          {!register && passwordUpdated && (
            <div className="success-note" role="status">
              Parolingiz yangilandi. Barcha sessiyalar tugatildi. Yangi parol
              bilan kiring.
            </div>
          )}
          {register ? (
            <Suspense fallback={routeFallback}>
              <Registration
                onSession={(s) => {
                  onSession(s);
                  navigate("/onboarding");
                }}
              />
            </Suspense>
          ) : (
            <form onSubmit={submit} className="auth-form">
              {register && (
                <>
                  <label htmlFor="centerName">O‘quv markazi nomi</label>
                  <div className="input-wrap">
                    <Building2 size={17} />
                    <input
                      id="centerName"
                      name="centerName"
                      required
                      minLength={2}
                      maxLength={120}
                      autoComplete="organization"
                      placeholder="Masalan, Kelajak Academy"
                    />
                  </div>
                  <label htmlFor="name">Ism va familiya</label>
                  <div className="input-wrap">
                    <Users size={17} />
                    <input
                      id="name"
                      name="name"
                      required
                      minLength={2}
                      maxLength={100}
                      autoComplete="name"
                      placeholder="Ism va familiyangiz"
                    />
                  </div>
                </>
              )}
              <label htmlFor="email">Email manzili</label>
              <div className="input-wrap">
                <Mail size={17} />
                <input
                  id="email"
                  name="email"
                  type="email"
                  required
                  maxLength={254}
                  autoComplete="email"
                  placeholder="siz@markaz.uz"
                />
              </div>
              <label htmlFor="password">Parol</label>
              <Password
                minLength={register ? 12 : undefined}
                autoComplete={register ? "new-password" : "current-password"}
              />
              {!register && (
                <Link to="/forgot-password" className="forgot-link">
                  Parolni unutdingizmi?
                </Link>
              )}
              {error && <Notice>{error}</Notice>}
              <button className="button primary auth-submit" disabled={busy}>
                {busy ? (
                  <Spinner />
                ) : (
                  <>
                    {register ? "Markaz hisobini yaratish" : "Hisobga kirish"}
                    <ArrowRight size={18} />
                  </>
                )}
              </button>
            </form>
          )}
          <div className="secure-note">
            <ShieldCheck size={16} />
            <span>
              {register
                ? "Siz markaz egasi sifatida ro‘yxatdan o‘tasiz."
                : "Ma’lumotlaringiz xavfsiz va faqat sizning markazingizga tegishli."}
            </span>
          </div>
          {!register && (
            <div className="auth-help">
              <CircleHelp size={16} />
              <span>
                Kirishda muammo bormi? Markaz administratoriga murojaat qiling.
              </span>
            </div>
          )}
        </div>
        <footer className="auth-footer">
          <span>© {new Date().getFullYear()} SoftLans Edu</span>
          <span>
            O‘zbekcha <ChevronDown size={13} />
          </span>
        </footer>
      </section>
    </main>
  );
}
