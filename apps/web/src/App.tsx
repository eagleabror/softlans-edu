import { PasswordSecurity } from "./features/auth/PasswordSecurity";
import { Suspense, useCallback, useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import type { SessionView } from "@softlans/contracts";
import { api, HttpError } from "./api";
import { AuthContext, Logo, Notice, Spinner } from "./app/common";
import {
  Landing,
  StudentPortal,
  SuperAdminLayout,
  VerifyCertificate,
} from "./app/lazyPages";
import { AuthPage } from "./app/AuthPage";
import { Shell } from "./app/Shell";

export function App() {
  const location = useLocation();
  const [session, setSessionState] = useState<SessionView | null>(null);
  // After a sign-out or expiry, "/" leads back to the login form, not the landing page.
  const [signedOut, setSignedOut] = useState(false);
  const setSession = useCallback((next: SessionView | null) => {
    setSessionState(next);
    if (!next) setSignedOut(true);
  }, []);
  const [passwordUpdated, setPasswordUpdated] = useState(false);
  const onPasswordUpdated = (updated = false) => {
    setPasswordUpdated(updated);
    setSession(null);
  };
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setError("");
    setReady(false);
    api<SessionView>("/auth/me")
      .then((s) => {
        if (active) setSession(s);
      })
      .catch((e) => {
        if (active && !(e instanceof HttpError && e.status === 401))
          setError(e.message);
      })
      .finally(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, [retry, setSession]);
  useEffect(() => {
    const expire = () => setSession(null);
    window.addEventListener("session-expired", expire);
    return () => window.removeEventListener("session-expired", expire);
  }, [setSession]);
  // Certificate verification is public: it never depends on a session.
  if (location.pathname.startsWith("/verify/"))
    return (
      <Suspense
        fallback={
          <div className="app-loading">
            <Spinner />
          </div>
        }
      >
        <VerifyCertificate />
      </Suspense>
    );
  if (["/forgot-password", "/reset-password"].includes(location.pathname))
    return (
      <PasswordSecurity
        key={location.pathname}
        mode={location.pathname === "/forgot-password" ? "forgot" : "reset"}
        onSignedOut={onPasswordUpdated}
      />
    );
  const appFallback = (
    <div className="app-loading">
      <Logo />
      <Spinner />
      <p>Maydoningiz tayyorlanmoqda…</p>
    </div>
  );
  if (!ready) return appFallback;
  if (error)
    return (
      <div className="app-loading">
        <Logo />
        <Notice>{error}</Notice>
        <button className="button primary" onClick={() => setRetry(retry + 1)}>
          Qayta urinish
        </button>
      </div>
    );
  if (session?.user.role === "super_admin" && session.tenant === null)
    return (
      <Suspense fallback={appFallback}>
        <SuperAdminLayout
          session={session}
          onLogout={() => setSession(null)}
          onPasswordUpdated={onPasswordUpdated}
        />
      </Suspense>
    );
  if (session?.user.role === "student")
    return (
      <Suspense fallback={appFallback}>
        <StudentPortal
          session={session}
          onSignedOut={() => setSession(null)}
          onPasswordUpdated={onPasswordUpdated}
        />
      </Suspense>
    );
  if (session)
    return (
      <AuthContext.Provider value={{ session, setSession, onPasswordUpdated }}>
        <Shell />
      </AuthContext.Provider>
    );
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <AuthPage
            onSession={(s) => {
              setPasswordUpdated(false);
              setSession(s);
            }}
            passwordUpdated={passwordUpdated}
          />
        }
      />
      <Route
        path="/register"
        element={<AuthPage register onSession={setSession} />}
      />
      <Route
        path="/"
        element={
          signedOut ? (
            <Navigate to="/login" replace />
          ) : (
            <Suspense fallback={appFallback}>
              <Landing />
            </Suspense>
          )
        }
      />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  );
}
