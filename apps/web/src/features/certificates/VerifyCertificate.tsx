import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import type { PublicCertificateView } from "@softlans/contracts";
import { api, HttpError } from "../../api";
import { Spinner } from "../../app/common";
import { dayLabel } from "../learning/shared";
import { CertificateSheet } from "./CertificateSheet";
import "./Certificates.css";

type State =
  | { kind: "loading" }
  | { kind: "found"; certificate: PublicCertificateView }
  | { kind: "missing" }
  | { kind: "error"; message: string };

/** Public page opened from the link printed on a certificate. */
export function VerifyCertificate() {
  const code = useLocation().pathname.slice("/verify/".length);
  const [state, setState] = useState<State>({ kind: "loading" });
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setState({ kind: "loading" });
    if (!/^[A-Za-z0-9_-]{22}$/.test(code)) {
      setState({ kind: "missing" });
      return;
    }
    api<PublicCertificateView>(`/public/certificates/${code}`)
      .then((certificate) => active && setState({ kind: "found", certificate }))
      .catch((e) => {
        if (!active) return;
        setState(
          e instanceof HttpError && e.status === 404
            ? { kind: "missing" }
            : { kind: "error", message: (e as Error).message },
        );
      });
    return () => {
      active = false;
    };
  }, [code, retry]);
  useEffect(() => {
    document.title = "Sertifikatni tekshirish";
  }, []);
  return (
    <main className="certificate-public">
      <h1 className="certificate-public-title">Sertifikatni tekshirish</h1>
      {state.kind === "loading" && (
        <div className="app-loading" role="status">
          <Spinner />
          <p>Tekshirilmoqda…</p>
        </div>
      )}
      {state.kind === "missing" && (
        <p className="certificate-public-status invalid" role="alert">
          Bunday sertifikat topilmadi. Havolani to‘g‘ri kiritganingizni
          tekshiring.
        </p>
      )}
      {state.kind === "error" && (
        <div className="certificate-public-status invalid" role="alert">
          <p>{state.message}</p>
          <button
            type="button"
            className="button light"
            onClick={() => setRetry(retry + 1)}
          >
            Qayta urinish
          </button>
        </div>
      )}
      {state.kind === "found" && (
        <>
          {state.certificate.status === "issued" ? (
            <p className="certificate-public-status valid" role="status">
              Haqiqiy sertifikat: {state.certificate.centerName} tomonidan{" "}
              {dayLabel(state.certificate.issueDate)} kuni berilgan.
            </p>
          ) : (
            <p className="certificate-public-status invalid" role="alert">
              Bu sertifikat bekor qilingan
              {state.certificate.revokedAt &&
                ` (${dayLabel(state.certificate.revokedAt.slice(0, 10))})`}
              . U endi amalda emas.
            </p>
          )}
          <CertificateSheet certificate={state.certificate} />
        </>
      )}
    </main>
  );
}
