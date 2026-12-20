import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import type { Role } from "@softlans/contracts";
import { createApp } from "../src/app.js";
import { parseConfig } from "../src/core/config.js";
import { connectDatabase } from "../src/core/db.js";
import { ensureIndexes, Student, Tenant, User } from "../src/core/models.js";
import { Group, Membership } from "../src/groups/group-models.js";
import { Certificate } from "../src/certificates/certificate-models.js";
import { createSession } from "../src/auth/security.js";
import { localDate } from "../src/schedules/schedule-time.js";

const origin = "http://localhost:5173";
const config = parseConfig({
  NODE_ENV: "test",
  APP_ORIGIN: origin,
  MONGODB_URI: "mongodb://localhost:27017/test",
  JWT_SECRET: randomBytes(48).toString("hex"),
});
const app = createApp(config);
let repl: MongoMemoryReplSet;
let tenant: mongoose.Types.ObjectId, foreignTenant: mongoose.Types.ObjectId;
let owner: string, teacher: string, foreign: string, alice: string;
let teacherId: mongoose.Types.ObjectId;
let aliceId: mongoose.Types.ObjectId,
  bobId: mongoose.Types.ObjectId,
  outsiderId: mongoose.Types.ObjectId;
let group: InstanceType<typeof Group>, otherGroup: InstanceType<typeof Group>;

const send = (
  method: "post" | "patch" | "put",
  path: string,
  body: object,
  cookie: string,
) => {
  const agent = request(app);
  const req =
    method === "post"
      ? agent.post(path)
      : method === "patch"
        ? agent.patch(path)
        : agent.put(path);
  return req.set("Cookie", cookie).set("Origin", origin).send(body);
};
const get = (path: string, cookie: string) =>
  request(app).get(path).set("Cookie", cookie);

async function actor(
  role: Role,
  tenantId: mongoose.Types.ObjectId,
  studentId?: mongoose.Types.ObjectId,
) {
  const user = await User.create({
    role,
    tenantId,
    ...(studentId ? { studentId } : {}),
    name: "Sun’iy hisob",
    email: `${new mongoose.Types.ObjectId()}@synthetic.test`,
    passwordHash: "x",
  });
  return {
    user,
    cookie: `softlans_session=${await createSession(user, config)}`,
  };
}
async function makeStudent(firstName: string) {
  return Student.create({
    tenantId: tenant,
    firstName,
    lastName: "Sinov",
    createdBy: new mongoose.Types.ObjectId(),
    enrollmentDate: "2020-01-01",
  });
}
async function makeGroup(teacher: mongoose.Types.ObjectId, name: string) {
  return Group.create({
    tenantId: tenant,
    teacherId: teacher,
    name,
    courseName: "Ingliz tili",
    capacity: 20,
    monthlyFee: 300000,
    status: "active",
    startDate: "2020-01-01",
    activeMemberCount: 2,
  });
}
beforeAll(async () => {
  repl = await MongoMemoryReplSet.create({
    replSet: { count: 1 },
    binary: { version: "7.0.24" },
  });
  await connectDatabase(repl.getUri("softlans_certificates_test"));
  await ensureIndexes();
});
beforeEach(async () => {
  await Promise.all(
    Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})),
  );
  tenant = (await Tenant.create({ name: "Sinov markazi" }))._id;
  foreignTenant = (await Tenant.create({ name: "Boshqa markaz" }))._id;
  owner = (await actor("business_owner", tenant)).cookie;
  const t = await actor("teacher", tenant);
  teacher = t.cookie;
  teacherId = t.user._id;
  const t2 = await actor("teacher", tenant);
  foreign = (await actor("business_owner", foreignTenant)).cookie;
  group = await makeGroup(teacherId, "A1 guruh");
  otherGroup = await makeGroup(t2.user._id, "B2 guruh");
  aliceId = (await makeStudent("Alisa"))._id;
  bobId = (await makeStudent("Bobur"))._id;
  outsiderId = (await makeStudent("Begona"))._id;
  for (const studentId of [aliceId, bobId])
    await Membership.create({
      tenantId: tenant,
      groupId: group._id,
      studentId,
      enrolledAt: "2020-01-01",
    });
  await Membership.create({
    tenantId: tenant,
    groupId: otherGroup._id,
    studentId: outsiderId,
    enrolledAt: "2020-01-01",
  });
  alice = (await actor("student", tenant, aliceId)).cookie;
});
afterAll(async () => {
  await mongoose.disconnect();
  await repl?.stop();
});

it("issues numbered certificates that can be verified publicly and revoked", async () => {
  const body = {
    studentId: String(aliceId),
    groupId: group.id,
    title: "Ingliz tili A1 kursini muvaffaqiyatli tamomladi",
    scoreText: "B2",
    issueDate: "2026-12-20",
  };
  // Teachers, students and other centers cannot issue or read certificates.
  expect((await send("post", "/api/certificates", body, teacher)).status).toBe(
    403,
  );
  expect((await get("/api/certificates", alice)).status).toBe(403);
  const first = await send("post", "/api/certificates", body, owner);
  expect(first.status, JSON.stringify(first.body)).toBe(201);
  expect(first.body.certificate).toMatchObject({
    number: "2026-0001",
    studentName: "Alisa Sinov",
    centerName: "Sinov markazi",
    courseName: "Ingliz tili",
    status: "issued",
  });
  const second = await send(
    "post",
    "/api/certificates",
    { ...body, studentId: String(bobId) },
    owner,
  );
  expect(second.body.certificate.number).toBe("2026-0002");
  const code = first.body.certificate.verifyCode as string;
  expect(code).toMatch(/^[A-Za-z0-9_-]{22}$/);
  expect(first.body.certificate.verifyUrl).toBe(`${origin}/verify/${code}`);
  expect(
    (await get(`/api/certificates/${first.body.certificate.id}`, foreign))
      .status,
  ).toBe(404);
  expect((await get("/api/certificates", foreign)).body.total).toBe(0);
  expect(
    (
      await send(
        "post",
        "/api/certificates",
        { ...body, studentId: String(new mongoose.Types.ObjectId()) },
        owner,
      )
    ).status,
  ).toBe(404);

  // The public lookup needs no session and exposes only certificate fields.
  const verified = await request(app).get(`/api/public/certificates/${code}`);
  expect(verified.status).toBe(200);
  expect(verified.body).toEqual({
    number: "2026-0001",
    studentName: "Alisa Sinov",
    centerName: "Sinov markazi",
    title: body.title,
    courseName: "Ingliz tili",
    scoreText: "B2",
    issueDate: "2026-12-20",
    status: "issued",
    revokedAt: null,
    logoUrl: null,
  });
  expect(
    (await request(app).get(`/api/public/certificates/${"x".repeat(22)}`))
      .status,
  ).toBe(404);
  expect(
    (await request(app).get("/api/public/certificates/short")).status,
  ).toBe(404);

  // Students see only their own valid certificates.
  const mine = await get("/api/student/certificates", alice);
  expect(
    mine.body.certificates.map((c: { number: string }) => c.number),
  ).toEqual(["2026-0001"]);
  const revoked = await send(
    "post",
    `/api/certificates/${first.body.certificate.id}/revoke`,
    { reason: "Xato bilan berilgan" },
    owner,
  );
  expect(revoked.body.certificate).toMatchObject({
    status: "revoked",
    revokeReason: "Xato bilan berilgan",
  });
  expect(
    (
      await send(
        "post",
        `/api/certificates/${first.body.certificate.id}/revoke`,
        { reason: "Yana" },
        owner,
      )
    ).body.error.code,
  ).toBe("NOT_REVOCABLE");
  const after = await request(app).get(`/api/public/certificates/${code}`);
  expect(after.body.status).toBe("revoked");
  expect(after.body.revokedAt).not.toBeNull();
  expect(
    (await get("/api/student/certificates", alice)).body.certificates,
  ).toEqual([]);
});

it("issues certificates to students who passed a published exam, once", async () => {
  const created = await send(
    "post",
    "/api/exams",
    {
      groupId: group.id,
      title: "Yakuniy imtihon",
      examDate: localDate(),
      sections: [{ name: "Umumiy", maxScore: 100 }],
      passPercent: 60,
    },
    teacher,
  );
  const examId = created.body.exam.id as string;
  await send(
    "put",
    `/api/exams/${examId}/results`,
    {
      results: [
        { studentId: String(aliceId), scores: [84] },
        { studentId: String(bobId), scores: [40] },
      ],
    },
    teacher,
  );
  const issue = () =>
    send(
      "post",
      "/api/certificates/from-exam",
      { examId, title: "Yakuniy imtihondan o‘tdi", issueDate: "2026-12-20" },
      owner,
    );
  expect((await issue()).body.error.code).toBe("EXAM_NOT_PUBLISHED");
  await send("patch", `/api/exams/${examId}`, { status: "published" }, teacher);
  const first = await issue();
  expect(first.status, JSON.stringify(first.body)).toBe(201);
  expect(first.body).toEqual({ issued: 1, skipped: 0 });
  const stored = await Certificate.find();
  expect(stored).toHaveLength(1);
  expect(stored[0]).toMatchObject({
    studentName: "Alisa Sinov",
    scoreText: "84%",
    courseName: "Ingliz tili",
  });
  expect(stored[0]!.examId?.toString()).toBe(examId);
  // Repeating the action never issues a second certificate.
  expect((await issue()).body).toEqual({ issued: 0, skipped: 1 });
  expect(await Certificate.countDocuments()).toBe(1);
  // Teachers cannot issue certificates even for their own exams.
  expect(
    (
      await send(
        "post",
        "/api/certificates/from-exam",
        { examId, title: "x" },
        teacher,
      )
    ).status,
  ).toBe(403);
});

it("stores one validated center logo and serves it on certificates", async () => {
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    randomBytes(64),
  ]);
  const dataUrl = (type: string, bytes: Buffer) =>
    `data:${type};base64,${bytes.toString("base64")}`;
  const put = (image: string, cookie = owner) =>
    send("put", "/api/certificates/branding/logo", { image }, cookie);

  expect((await get("/api/certificates/branding", owner)).body).toEqual({
    logoUrl: null,
  });
  expect((await put(dataUrl("image/png", png), teacher)).status).toBe(403);
  // SVG and bytes that do not match the declared type are refused.
  const svg = await put(dataUrl("image/svg+xml", Buffer.from("<svg/>")));
  expect(svg.status).toBe(400);
  expect(svg.body.error.code).toBe("INVALID_LOGO");
  expect(
    (await put(dataUrl("image/png", randomBytes(64)))).body.error.code,
  ).toBe("INVALID_LOGO");
  const big = Buffer.concat([png, Buffer.alloc(200 * 1024)]);
  expect((await put(dataUrl("image/png", big))).body.error.code).toBe(
    "LOGO_TOO_LARGE",
  );

  const saved = await put(dataUrl("image/png", png));
  expect(saved.status).toBe(200);
  expect(saved.body.logoUrl).toMatch(
    /^\/api\/certificates\/branding\/logo\?v=\d+$/,
  );
  const staffLogo = await get("/api/certificates/branding/logo", owner);
  expect(staffLogo.headers["content-type"]).toBe("image/png");
  expect(Buffer.compare(staffLogo.body as Buffer, png)).toBe(0);
  expect((await get("/api/certificates/branding/logo", foreign)).status).toBe(
    404,
  );

  const created = await send(
    "post",
    "/api/certificates",
    { studentId: String(aliceId), title: "Kursni tamomladi" },
    owner,
  );
  const code = created.body.certificate.verifyCode as string;
  expect(created.body.certificate.logoUrl).toMatch(
    new RegExp(`^/api/public/certificates/${code}/logo\\?v=\\d+$`),
  );
  const verified = await request(app).get(`/api/public/certificates/${code}`);
  expect(verified.body.logoUrl).toBe(created.body.certificate.logoUrl);
  const publicLogo = await request(app).get(
    `/api/public/certificates/${code}/logo`,
  );
  expect(publicLogo.status).toBe(200);
  expect(publicLogo.headers["content-type"]).toBe("image/png");
  expect(publicLogo.headers["content-security-policy"]).toBe(
    "default-src 'none'",
  );

  const removed = await request(app)
    .delete("/api/certificates/branding/logo")
    .set("Cookie", owner)
    .set("Origin", origin)
    .send({});
  expect(removed.body).toEqual({ logoUrl: null });
  expect(
    (await request(app).get(`/api/public/certificates/${code}/logo`)).status,
  ).toBe(404);
});
