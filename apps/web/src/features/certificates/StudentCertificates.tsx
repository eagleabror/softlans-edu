import { useState } from "react";
import type { CertificateView } from "@softlans/contracts";
import { EmptyState, PageHeading } from "../../components/ui";
import { dayLabel, Loaded, useLoad } from "../learning/shared";
import { CertificateSheet } from "./CertificateSheet";
import "./Certificates.css";

/** Student portal: the student's own valid certificates. */
export function StudentCertificates() {
  const list = useLoad<{ certificates: CertificateView[] }>(
    "/student/certificates",
  );
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <section className="homework-module">
      <PageHeading
        eyebrow="O‘QISH"
        title="Sertifikatlarim"
        description="Olgan sertifikatlaringizni ko‘ring, chop eting yoki tekshirish havolasini ulashing."
      />
      <Loaded resource={list}>
        {({ certificates }) => {
          if (!certificates.length)
            return <EmptyState title="Hali sertifikatingiz yo‘q" />;
          const open = certificates.find((c) => c.id === openId);
          return (
            <>
              <ul className="certificate-student-list">
                {certificates.map((c) => (
                  <li key={c.id} className="panel">
                    <div>
                      <h2>{c.title}</h2>
                      <p className="muted">
                        № {c.number} · {dayLabel(c.issueDate)}
                        {c.courseName && ` · ${c.courseName}`}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="button light"
                      aria-pressed={c.id === openId}
                      onClick={() => setOpenId(c.id === openId ? null : c.id)}
                    >
                      {c.id === openId ? "Yopish" : "Ko‘rish"}
                    </button>
                  </li>
                ))}
              </ul>
              {open && (
                <>
                  <div className="certificate-actions">
                    <button
                      type="button"
                      className="button primary"
                      onClick={() => window.print()}
                    >
                      Chop etish
                    </button>
                  </div>
                  <CertificateSheet
                    certificate={open}
                    verifyUrl={open.verifyUrl}
                  />
                </>
              )}
            </>
          );
        }}
      </Loaded>
    </section>
  );
}
