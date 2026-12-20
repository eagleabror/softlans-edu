import { useEffect, useState, type ReactNode } from "react";
import { api } from "../../api";
import { ErrorState, LoadingSkeleton } from "../../components/ui";
// Layout classes (filters, tabs, numeric cells) shared by homework and exams.
import "../homework/Homework.css";

export type GroupOption = { id: string; name: string; courseName: string };

export const tashkentToday = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tashkent",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
/** Date-only values are calendar days; format them without a timezone shift. */
export const dayLabel = (date: string) =>
  `${Number(date.slice(8, 10))}.${date.slice(5, 7)}.${date.slice(0, 4)}`;
export const timeLabel = (value: string | null) =>
  value
    ? new Intl.DateTimeFormat("uz-UZ", {
        timeZone: "Asia/Tashkent",
        dateStyle: "short",
        timeStyle: "short",
      }).format(new Date(value))
    : "—";

export function useLoad<T>(path: string | null) {
  const [state, setState] = useState<{
    path: string | null;
    data: T | null;
    error: string;
  }>({ path, data: null, error: "" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!path) return;
    let active = true;
    setState({ path, data: null, error: "" });
    api<T>(path)
      .then((data) => active && setState({ path, data, error: "" }))
      .catch(
        (e) =>
          active && setState({ path, data: null, error: (e as Error).message }),
      );
    return () => {
      active = false;
    };
  }, [path, attempt]);
  return {
    data: state.path === path ? state.data : null,
    error: state.path === path ? state.error : "",
    reload: () => setAttempt((n) => n + 1),
  };
}
export function Loaded<T>({
  resource,
  children,
}: {
  resource: ReturnType<typeof useLoad<T>>;
  children: (data: T) => ReactNode;
}) {
  return resource.error ? (
    <ErrorState message={resource.error} onRetry={resource.reload} />
  ) : resource.data ? (
    children(resource.data)
  ) : (
    <LoadingSkeleton />
  );
}
export function GroupSelect({
  groups,
  value,
  onChange,
  allLabel,
  id,
}: {
  groups: GroupOption[];
  value: string;
  onChange: (value: string) => void;
  allLabel?: string;
  id: string;
}) {
  return (
    <label htmlFor={id} className="homework-field">
      Guruh
      <select
        id={id}
        className="plain-input"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {allLabel !== undefined && <option value="">{allLabel}</option>}
        {groups.map((g) => (
          <option key={g.id} value={g.id}>
            {g.name} · {g.courseName}
          </option>
        ))}
      </select>
    </label>
  );
}
