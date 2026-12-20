import { createContext, useContext, useState, type ReactNode } from "react";
import { Eye, EyeOff, Layers, LoaderCircle, LockKeyhole } from "lucide-react";
import type { Role, SessionView, UserView } from "@softlans/contracts";

export const roleNames: Record<Role, string> = {
  super_admin: "Super administrator",
  business_owner: "Markaz egasi",
  admin: "Administrator",
  teacher: "O‘qituvchi",
  student: "O‘quvchi",
};
/** A branch manager is an admin assigned to a branch; null for everyone else. */
export const managedBranchId = (user: UserView) =>
  user.role === "admin" ? (user.branchId ?? null) : null;
/** Role label that tells branch managers apart from center administrators. */
export const roleLabel = (user: UserView) =>
  managedBranchId(user) ? "Filial menejeri" : roleNames[user.role];
export function uzbekDate(value: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "numeric",
    year: "numeric",
    timeZone: "Asia/Tashkent",
  }).formatToParts(value);
  const part = (type: string) =>
    parts.find((p) => p.type === type)?.value ?? "";
  const months = [
    "yanvar",
    "fevral",
    "mart",
    "aprel",
    "may",
    "iyun",
    "iyul",
    "avgust",
    "sentabr",
    "oktabr",
    "noyabr",
    "dekabr",
  ];
  return `${part("day")} ${months[Number(part("month")) - 1]}, ${part("year")}`;
}
export const routeFallback = <p role="status">Yuklanmoqda…</p>;
export const AuthContext = createContext<{
  session: SessionView;
  setSession: (s: SessionView | null) => void;
  onPasswordUpdated: (updated?: boolean) => void;
} | null>(null);
export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("Missing session");
  return value;
}
export function Logo({ light = false }: { light?: boolean }) {
  return (
    <span className={`brand ${light ? "brand-light" : ""}`}>
      <span className="brand-icon">
        <Layers size={23} strokeWidth={1.8} />
      </span>
      <span>
        SoftLans<span className="brand-edu"> edu</span>
        <span className="version">2.0</span>
      </span>
    </span>
  );
}
export function Spinner() {
  return <LoaderCircle className="spin" size={19} aria-label="Yuklanmoqda" />;
}
export function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="notice" role="alert">
      {children}
    </div>
  );
}
export function Password({
  minLength,
  autoComplete = "current-password",
}: {
  minLength?: number;
  autoComplete?: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="input-wrap">
      <LockKeyhole size={17} />
      <input
        id="password"
        name="password"
        type={visible ? "text" : "password"}
        required
        minLength={minLength}
        maxLength={72}
        autoComplete={autoComplete}
        placeholder={minLength ? "Kamida 12 ta belgi" : "Parolingizni kiriting"}
      />
      <button
        className="icon-button"
        type="button"
        aria-label={visible ? "Parolni yashirish" : "Parolni ko‘rsatish"}
        onClick={() => setVisible(!visible)}
      >
        {visible ? <EyeOff size={17} /> : <Eye size={17} />}
      </button>
    </div>
  );
}
export function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="info-row">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
