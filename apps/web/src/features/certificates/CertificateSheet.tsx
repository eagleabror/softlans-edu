import { Award } from "lucide-react";
import type { PublicCertificateView } from "@softlans/contracts";
import { dayLabel } from "../learning/shared";
import "./Certificates.css";

/** The printable certificate; every value is the issued snapshot. */
export function CertificateSheet({
  certificate: c,
  verifyUrl,
}: {
  certificate: PublicCertificateView;
  verifyUrl?: string;
}) {
  return (
    <article
      className="certificate-sheet"
      aria-label={`Sertifikat № ${c.number}`}
    >
      {c.status === "revoked" && (
        <p className="certificate-revoked" role="note">
          Bekor qilingan
        </p>
      )}
      <header>
        {c.logoUrl ? (
          <img
            className="certificate-logo"
            src={c.logoUrl}
            alt={`${c.centerName} logotipi`}
          />
        ) : (
          <span className="certificate-seal" aria-hidden="true">
            <Award size={34} />
          </span>
        )}
        <p className="certificate-center">{c.centerName}</p>
        <h2>SERTIFIKAT</h2>
        <p className="certificate-number">№ {c.number}</p>
      </header>
      <p className="certificate-lead">Ushbu sertifikat egasi</p>
      <p className="certificate-name">{c.studentName}</p>
      <p className="certificate-title">{c.title}</p>
      {(c.courseName || c.scoreText) && (
        <p className="certificate-meta">
          {c.courseName && <span>Kurs: {c.courseName}</span>}
          {c.scoreText && <span>Natija: {c.scoreText}</span>}
        </p>
      )}
      <footer>
        <div>
          <span className="certificate-label">Berilgan sana</span>
          <strong>{dayLabel(c.issueDate)}</strong>
        </div>
        <div className="certificate-signature">
          <span aria-hidden="true" />
          <span className="certificate-label">Rahbar imzosi</span>
        </div>
      </footer>
      {verifyUrl && (
        <p className="certificate-verify">
          Haqiqiyligini tekshirish: <span>{verifyUrl}</span>
        </p>
      )}
    </article>
  );
}
