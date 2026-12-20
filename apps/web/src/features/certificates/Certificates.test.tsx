import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { CertificateDetail, CertificateList } from "./Certificates";
import { StudentCertificates } from "./StudentCertificates";
import { VerifyCertificate } from "./VerifyCertificate";
import { api, HttpError } from "../../api";
vi.mock("../../api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../api")>()),
  api: vi.fn(),
}));

const id = "c".repeat(24);
const code = "A".repeat(22);
const certificate = {
  id,
  number: "2026-0001",
  studentId: "s1",
  studentName: "Alisa Sinov",
  centerName: "Sinov markazi",
  groupId: null,
  examId: null,
  title: "Ingliz tili A1 kursini muvaffaqiyatli tamomladi",
  courseName: "Ingliz tili",
  scoreText: "B2",
  issueDate: "2026-12-20",
  status: "issued" as const,
  revokedAt: null,
  revokeReason: "",
  verifyCode: code,
  verifyUrl: `http://localhost:5173/verify/${code}`,
  logoUrl: null as string | null,
  createdAt: "2026-12-20T10:00:00Z",
};
const mocked = vi.mocked(api);
type Handler = (path: string, init?: RequestInit) => unknown;
function serve(handler: Handler) {
  mocked.mockImplementation(async (path, init) => handler(path, init) as never);
}
const body = (call: number) =>
  JSON.parse(String(mocked.mock.calls[call]![1]!.body)) as unknown;
const callTo = (path: string, method?: string) =>
  mocked.mock.calls.findIndex(
    ([p, init]) => p === path && (!method || init?.method === method),
  );
function renderAt(path: string, routes: React.ReactNode) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>{routes}</Routes>
    </MemoryRouter>,
  );
}
const listRoutes = (
  <>
    <Route path="/certificates" element={<CertificateList />} />
    <Route path="/certificates/:id" element={<p>Sertifikat sahifasi</p>} />
  </>
);
const base: Handler = (path) => {
  if (path.startsWith("/certificates?"))
    return { certificates: [certificate], total: 1, page: 1, pageSize: 20 };
  if (path === "/certificates/branding") return { logoUrl: null };
  if (path === "/exams/groups")
    return {
      groups: [{ id: "g1", name: "A1 guruh", courseName: "Ingliz tili" }],
    };
  if (path.startsWith("/students?"))
    return {
      students: [{ id: "s1", firstName: "Alisa", lastName: "Sinov" }],
    };
  throw new Error(`unexpected ${path}`);
};
beforeEach(() => {
  mocked.mockReset();
});

it("lists certificates and issues one to a searched student", async () => {
  serve((path, init) =>
    path === "/certificates" && init?.method === "POST"
      ? { certificate }
      : base(path),
  );
  const user = userEvent.setup();
  renderAt("/certificates", listRoutes);
  const table = await screen.findByRole("table", {
    name: "Berilgan sertifikatlar",
  });
  expect(within(table).getByText("Alisa Sinov")).toBeInTheDocument();
  expect(
    within(table).getByRole("link", { name: "№ 2026-0001" }),
  ).toHaveAttribute("href", `/certificates/${id}`);

  await user.click(screen.getByRole("button", { name: "Sertifikat berish" }));
  const form = screen.getByRole("form", { name: "Sertifikat berish" });
  await user.type(within(form).getByLabelText("Sertifikat matni"), "x");
  await user.click(
    within(form).getByRole("button", { name: "Sertifikat berish" }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "O‘quvchini qidirib tanlang.",
  );
  await user.type(screen.getByLabelText("O‘quvchi"), "Ali");
  await user.click(await screen.findByRole("button", { name: "Alisa Sinov" }));
  expect(screen.getByRole("status")).toHaveTextContent("Tanlandi: Alisa Sinov");
  expect(
    mocked.mock.calls.some(([p]) => p === "/students?status=active&search=Ali"),
  ).toBe(true);
  await user.type(
    screen.getByLabelText("Natija (ixtiyoriy, masalan “B2” yoki “87%”)"),
    "B2",
  );
  await user.clear(within(form).getByLabelText("Sertifikat matni"));
  await user.type(
    within(form).getByLabelText("Sertifikat matni"),
    certificate.title,
  );
  await user.click(
    within(form).getByRole("button", { name: "Sertifikat berish" }),
  );
  expect(await screen.findByText("Sertifikat sahifasi")).toBeInTheDocument();
  expect(body(callTo("/certificates", "POST"))).toMatchObject({
    studentId: "s1",
    groupId: null,
    title: certificate.title,
    courseName: "",
    scoreText: "B2",
  });
});

it("issues certificates to students who passed a published exam", async () => {
  serve((path, init) => {
    if (path === "/exams?status=published")
      return {
        exams: [
          {
            id: "e1",
            title: "Yakuniy imtihon",
            groupName: "A1 guruh",
            examDate: "2026-12-18",
          },
        ],
        total: 1,
        page: 1,
        pageSize: 20,
      };
    if (path === "/certificates/from-exam" && init?.method === "POST")
      return { issued: 3, skipped: 1 };
    return base(path);
  });
  const user = userEvent.setup();
  renderAt("/certificates", listRoutes);
  await user.click(
    await screen.findByRole("button", { name: "Imtihondan berish" }),
  );
  const form = await screen.findByRole("form", {
    name: "Imtihondan o‘tganlarga berish",
  });
  expect(
    within(form).getByRole("option", {
      name: "Yakuniy imtihon · A1 guruh · 18.12.2026",
    }),
  ).toBeInTheDocument();
  await user.type(
    within(form).getByLabelText("Sertifikat matni"),
    "Imtihondan o‘tdi",
  );
  await user.click(
    within(form).getByRole("button", { name: "Sertifikatlarni berish" }),
  );
  expect(await within(form).findByRole("status")).toHaveTextContent(
    "3 ta sertifikat berildi, 1 ta avval berilgan.",
  );
  expect(body(callTo("/certificates/from-exam"))).toMatchObject({
    examId: "e1",
    title: "Imtihondan o‘tdi",
  });
});

it("checks the logo type and size before uploading it", async () => {
  let logoUrl: string | null = null;
  serve((path, init) => {
    if (path === "/certificates/branding/logo" && init?.method === "PUT") {
      logoUrl = "/api/certificates/branding/logo?v=1";
      return { logoUrl };
    }
    if (path === "/certificates/branding") return { logoUrl };
    return base(path);
  });
  const user = userEvent.setup({ applyAccept: false });
  renderAt("/certificates", listRoutes);
  const panel = await screen.findByRole("region", {
    name: "Sertifikatdagi logo",
  });
  expect(within(panel).getByText("Logo yo‘q")).toBeInTheDocument();
  const input = within(panel).getByLabelText("Logo yuklash");

  await user.upload(
    input,
    new File(["<svg/>"], "logo.svg", { type: "image/svg+xml" }),
  );
  expect(within(panel).getByRole("alert")).toHaveTextContent(
    "Logo PNG, JPG yoki WebP rasm bo‘lsin.",
  );
  await user.upload(
    input,
    new File([new Uint8Array(200 * 1024 + 1)], "big.png", {
      type: "image/png",
    }),
  );
  expect(within(panel).getByRole("alert")).toHaveTextContent(
    "Logo hajmi 200 KB dan oshmasin.",
  );
  expect(callTo("/certificates/branding/logo", "PUT")).toBe(-1);

  await user.upload(
    input,
    new File(["png"], "logo.png", { type: "image/png" }),
  );
  expect(await within(panel).findByRole("status")).toHaveTextContent(
    "Logo saqlandi.",
  );
  expect(body(callTo("/certificates/branding/logo", "PUT"))).toEqual({
    image: `data:image/png;base64,${btoa("png")}`,
  });
  expect(
    await within(panel).findByRole("img", { name: "Markaz logotipi" }),
  ).toHaveAttribute("src", "/api/certificates/branding/logo?v=1");
});

it("shows a certificate with its logo and revokes it with a reason", async () => {
  let current = {
    ...certificate,
    logoUrl: `/api/public/certificates/${code}/logo?v=1`,
  };
  serve((path, init) => {
    if (path === `/certificates/${id}/revoke` && init?.method === "POST") {
      current = {
        ...current,
        status: "revoked" as never,
        revokedAt: "2026-12-21T10:00:00Z" as never,
        revokeReason: "Xato ism",
      };
      return { certificate: current };
    }
    if (path === `/certificates/${id}`) return { certificate: current };
    throw new Error(path);
  });
  const user = userEvent.setup();
  renderAt(
    `/certificates/${id}`,
    <Route path="/certificates/:id" element={<CertificateDetail />} />,
  );
  const sheet = await screen.findByRole("article", {
    name: "Sertifikat № 2026-0001",
  });
  expect(
    within(sheet).getByRole("img", { name: "Sinov markazi logotipi" }),
  ).toHaveAttribute("src", current.logoUrl);
  expect(within(sheet).getByText(certificate.verifyUrl)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Bekor qilish" }));
  await user.type(screen.getByLabelText("Sabab"), "Xato ism");
  await user.click(
    screen.getByRole("button", { name: "Sertifikatni bekor qilish" }),
  );
  expect(
    await screen.findByText("Bekor qilingan", {
      selector: ".certificate-revoked",
    }),
  ).toBeInTheDocument();
  expect(body(callTo(`/certificates/${id}/revoke`))).toEqual({
    reason: "Xato ism",
  });
  expect(
    screen.queryByRole("button", { name: "Bekor qilish" }),
  ).not.toBeInTheDocument();
});

it("verifies certificates publicly", async () => {
  serve(() => ({ ...certificate, status: "issued" }));
  const { unmount } = render(
    <MemoryRouter initialEntries={[`/verify/${code}`]}>
      <VerifyCertificate />
    </MemoryRouter>,
  );
  expect(
    await screen.findByText(
      "Haqiqiy sertifikat: Sinov markazi tomonidan 20.12.2026 kuni berilgan.",
    ),
  ).toHaveAttribute("role", "status");
  expect(mocked).toHaveBeenCalledWith(`/public/certificates/${code}`);
  unmount();

  serve(() => ({
    ...certificate,
    status: "revoked",
    revokedAt: "2026-12-21T10:00:00Z",
  }));
  const revoked = render(
    <MemoryRouter initialEntries={[`/verify/${code}`]}>
      <VerifyCertificate />
    </MemoryRouter>,
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Bu sertifikat bekor qilingan (21.12.2026). U endi amalda emas.",
  );
  revoked.unmount();

  serve(() => {
    throw new HttpError(404, "Sertifikat topilmadi.");
  });
  render(
    <MemoryRouter initialEntries={[`/verify/${code}`]}>
      <VerifyCertificate />
    </MemoryRouter>,
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Bunday sertifikat topilmadi.",
  );
});

it("lets a student open and print their certificate", async () => {
  serve(() => ({ certificates: [certificate] }));
  const print = vi.spyOn(window, "print").mockImplementation(() => undefined);
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <StudentCertificates />
    </MemoryRouter>,
  );
  await user.click(await screen.findByRole("button", { name: "Ko‘rish" }));
  expect(
    screen.getByRole("article", { name: "Sertifikat № 2026-0001" }),
  ).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Chop etish" }));
  expect(print).toHaveBeenCalled();
  await waitFor(() =>
    expect(mocked).toHaveBeenCalledWith("/student/certificates"),
  );
});
