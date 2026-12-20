import { PasswordSecurity } from "../features/auth/PasswordSecurity";
import { PageHeading } from "../components/ui";
import { Link } from "react-router-dom";
import { Building2, ShieldCheck } from "lucide-react";
import { InfoRow, roleNames, useAuth } from "./common";

export function Account() {
  const { session, onPasswordUpdated } = useAuth();
  return (
    <>
      <PageHeading
        eyebrow="SHAXSIY MAYDON"
        title="Hisobim"
        description="Hisob ma’lumotlaringiz va kirish huquqlaringiz."
      />
      <section className="panel info-panel">
        <div className="profile-intro">
          <span className="avatar avatar-large">
            {session.user.name.slice(0, 1)}
          </span>
          <div>
            <h2>{session.user.name}</h2>
            <span className="role-tag">{roleNames[session.user.role]}</span>
          </div>
        </div>
        <InfoRow label="Email manzili" value={session.user.email} />
        <InfoRow label="Hisob roli" value={roleNames[session.user.role]} />
        <InfoRow
          label="Ish maydoni"
          value={session.tenant?.name ?? "SoftLans platformasi"}
        />
        <div className="privacy-line">
          <ShieldCheck size={17} /> Kirish huquqlaringiz serverda tekshiriladi.
        </div>
      </section>
      <Link className="button primary" to="/account/security">
        <ShieldCheck size={18} aria-hidden="true" />
        Xavfsizlik sozlamalari
      </Link>
      <PasswordSecurity mode="change" onSignedOut={onPasswordUpdated} />
    </>
  );
}
export function Center() {
  const { session } = useAuth();
  return (
    <>
      <PageHeading
        eyebrow="SIZNING MARKAZINGIZ"
        title="Markaz ma’lumotlari"
        description="Jamoangiz uchun yagona va xavfsiz ish maydoni."
      />
      <section className="panel info-panel">
        <div className="profile-intro">
          <span className="summary-art">
            <Building2 size={30} />
          </span>
          <div>
            <h2>{session.tenant?.name}</h2>
            <span className="status-pill">
              <span className="status-dot" /> Faol ish maydoni
            </span>
          </div>
        </div>
        <InfoRow label="Markaz nomi" value={session.tenant?.name ?? ""} />
        <InfoRow
          label="Sizning rolingiz"
          value={roleNames[session.user.role]}
        />
        <InfoRow label="Platforma" value="SoftLans Edu 2.0" />
        <div className="privacy-line">
          <ShieldCheck size={17} /> Barcha a’zolar va ma’lumotlar markazingizga
          biriktirilgan.
        </div>
      </section>
    </>
  );
}
