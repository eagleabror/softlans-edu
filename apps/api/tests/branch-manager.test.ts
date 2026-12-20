import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { parseConfig } from "../src/core/config.js";
import { connectDatabase } from "../src/core/db.js";
import { ensureIndexes, Tenant, User } from "../src/core/models.js";
import { Membership } from "../src/groups/group-models.js";
import { Charge } from "../src/billing/billing-models.js";
import { currentBillingMonth } from "../src/billing/billing-validation.js";
import { createSession } from "../src/auth/security.js";
import { LessonSession } from "../src/attendance/attendance-models.js";
import { localDate } from "../src/schedules/schedule-time.js";

const origin = "http://localhost:5173";
const config = parseConfig({
  NODE_ENV: "test",
  APP_ORIGIN: origin,
  JWT_SECRET: randomBytes(48).toString("hex"),
  MONGODB_URI: "mongodb://localhost/test",
});
const app = createApp(config);
let repl: MongoMemoryReplSet;
let tenant: mongoose.Types.ObjectId;
let owner: string, admin: string, teacher: string, other: string;
let ownerId: string, adminId: string, teacherId: string;

async function actor(
  role: "business_owner" | "admin" | "teacher",
  tenantId: mongoose.Types.ObjectId,
) {
  const u = await User.create({
    role,
    tenantId,
    name: "Synthetic Test",
    email: `${new mongoose.Types.ObjectId()}@example.test`,
    passwordHash: "unused",
  });
  return {
    id: u.id as string,
    cookie: `softlans_session=${await createSession(u, config)}`,
  };
}
const get = (path: string, c = owner) =>
  request(app)
    .get("/api" + path)
    .set("Cookie", c);
const send = (
  method: "post" | "patch",
  path: string,
  body: object,
  c = owner,
) =>
  (method === "post"
    ? request(app).post("/api" + path)
    : request(app).patch("/api" + path)
  )
    .set("Cookie", c)
    .set("Origin", origin)
    .send(body);
const groupBody = (extra: object = {}) => ({
  name: "A1 guruh",
  courseName: "Ingliz tili",
  teacherId,
  capacity: 10,
  monthlyFee: 300000,
  startDate: "2026-01-01",
  ...extra,
});
async function branch(name: string) {
  const r = await send("post", "/branches", { name, address: "Toshkent" });
  expect(r.status).toBe(201);
  return r.body.branch.id as string;
}

beforeAll(async () => {
  repl = await MongoMemoryReplSet.create({
    replSet: { count: 1 },
    binary: { version: "7.0.24" },
  });
  await connectDatabase(repl.getUri("softlans_branch_manager_test"));
  await ensureIndexes();
});
beforeEach(async () => {
  await Promise.all(
    Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})),
  );
  tenant = (await Tenant.create({ name: "Sinov markazi" }))._id;
  const otherTenant = (await Tenant.create({ name: "Boshqa markaz" }))._id;
  const o = await actor("business_owner", tenant);
  owner = o.cookie;
  ownerId = o.id;
  const a = await actor("admin", tenant);
  admin = a.cookie;
  adminId = a.id;
  const t = await actor("teacher", tenant);
  teacher = t.cookie;
  teacherId = t.id;
  other = (await actor("business_owner", otherTenant)).cookie;
});
afterAll(async () => {
  await mongoose.disconnect();
  await repl?.stop();
});

/** Two branches, the admin managing the first, a group and room in each. */
async function setup() {
  const mine = await branch("Chilonzor");
  const theirs = await branch("Yunusobod");
  const assigned = await send("patch", `/team/${adminId}/branch`, {
    branchId: mine,
  });
  expect(assigned.status).toBe(200);
  expect(assigned.body.user.branchId).toBe(mine);
  const ownGroup = (
    await send("post", "/groups", groupBody({ name: "Mening", branchId: mine }))
  ).body.group.id as string;
  const otherGroup = (
    await send(
      "post",
      "/groups",
      groupBody({ name: "Begona", branchId: theirs }),
    )
  ).body.group.id as string;
  const ownRoom = (
    await send("post", "/classrooms", { name: "1-xona", branchId: mine })
  ).body.classroom.id as string;
  const otherRoom = (
    await send("post", "/classrooms", { name: "2-xona", branchId: theirs })
  ).body.classroom.id as string;
  return { mine, theirs, ownGroup, otherGroup, ownRoom, otherRoom };
}

it("lets only the owner move staff between branches", async () => {
  const mine = await branch("Chilonzor");
  const foreign = (await send("post", "/branches", { name: "Begona" }, other))
    .body.branch.id as string;
  expect(
    (await send("patch", `/team/${adminId}/branch`, { branchId: mine }, admin))
      .status,
  ).toBe(403);
  expect(
    (await send("patch", `/team/${ownerId}/branch`, { branchId: mine })).status,
  ).toBe(404);
  expect(
    (await send("patch", `/team/${adminId}/branch`, { branchId: foreign }))
      .status,
  ).toBe(404);
  expect(
    (await send("patch", `/team/${teacherId}/branch`, { branchId: mine })).body
      .user.branchId,
  ).toBe(mine);
  await send("patch", `/team/${adminId}/branch`, { branchId: mine });
  expect((await get("/auth/me", admin)).body.user.branchId).toBe(mine);
  // Staff in a branch keep it from being archived.
  const busy = await send("patch", `/branches/${mine}`, { status: "archived" });
  expect(busy.body.error.code).toBe("BRANCH_IN_USE");
  const cleared = await send("patch", `/team/${adminId}/branch`, {
    branchId: null,
  });
  expect(cleared.body.user.branchId).toBeNull();
});

it("limits a branch manager to their branch groups and rooms", async () => {
  const s = await setup();
  const groups = await get(`/groups?branchId=${s.theirs}`, admin);
  expect(groups.body.groups.map((g: { id: string }) => g.id)).toEqual([
    s.ownGroup,
  ]);
  expect((await get(`/groups/${s.otherGroup}`, admin)).status).toBe(404);
  expect(
    (await send("patch", `/groups/${s.otherGroup}`, { capacity: 12 }, admin))
      .status,
  ).toBe(404);
  const moved = await send(
    "patch",
    `/groups/${s.ownGroup}`,
    { branchId: s.theirs },
    admin,
  );
  expect(moved.body.error.code).toBe("BRANCH_SCOPE");
  expect(
    (await send("patch", `/groups/${s.ownGroup}`, { branchId: null }, admin))
      .status,
  ).toBe(403);
  const created = await send("post", "/groups", groupBody(), admin);
  expect(created.status).toBe(201);
  expect(created.body.group.branchId).toBe(s.mine);
  expect(
    (await send("post", "/groups", groupBody({ branchId: s.theirs }), admin))
      .status,
  ).toBe(403);

  const rooms = await get("/classrooms", admin);
  expect(rooms.body.classrooms.map((c: { id: string }) => c.id)).toEqual([
    s.ownRoom,
  ]);
  expect((await get(`/classrooms/${s.otherRoom}`, admin)).status).toBe(404);
  const room = await send("post", "/classrooms", { name: "3-xona" }, admin);
  expect(room.body.classroom.branchId).toBe(s.mine);

  const lesson = {
    groupId: s.ownGroup,
    teacherId,
    classroomId: s.ownRoom,
    dayOfWeek: 1,
    startTime: "10:00",
    endTime: "11:00",
  };
  expect((await send("post", "/schedules", lesson, admin)).status).toBe(201);
  const foreignLesson = await send(
    "post",
    "/schedules",
    { ...lesson, groupId: s.otherGroup, classroomId: s.otherRoom },
    admin,
  );
  expect(foreignLesson.body.error.code).toBe("BRANCH_SCOPE");
  const ownerLesson = await send("post", "/schedules", {
    ...lesson,
    groupId: s.otherGroup,
    classroomId: s.otherRoom,
    dayOfWeek: 2,
  });
  expect(ownerLesson.status).toBe(201);
  const list = await get("/schedules", admin);
  expect(
    list.body.schedules.map((r: { groupId: string }) => r.groupId),
  ).toEqual([s.ownGroup]);
  expect(
    (await get(`/schedules/${ownerLesson.body.schedule.id}`, admin)).status,
  ).toBe(404);
  expect(
    (
      await send(
        "patch",
        `/schedules/${ownerLesson.body.schedule.id}`,
        { startTime: "12:00", endTime: "13:00" },
        admin,
      )
    ).status,
  ).toBe(404);
  // Owners still see the whole center.
  expect((await get("/schedules")).body.total).toBe(2);
});

it("scopes team, branches and the dashboard and refuses center money", async () => {
  const s = await setup();
  const shared = await actor("teacher", tenant);
  expect((await get("/team", teacher)).status).toBe(403);
  const team = await get("/team", admin);
  expect(team.body.users.map((u: { id: string }) => u.id)).toEqual([adminId]);
  expect((await get(`/team/${ownerId}`, admin)).status).toBe(404);
  const hired = await send(
    "post",
    "/team",
    {
      name: "Filial ustozi",
      email: "filial.ustoz@example.test",
      password: "Synthetic-Password-123",
      role: "teacher",
    },
    admin,
  );
  expect(hired.status).toBe(201);
  expect(hired.body.user.branchId).toBe(s.mine);
  expect(
    (
      await send(
        "post",
        "/team",
        {
          name: "Begona ustoz",
          email: "begona.ustoz@example.test",
          password: "Synthetic-Password-123",
          role: "teacher",
          branchId: s.theirs,
        },
        admin,
      )
    ).status,
  ).toBe(403);
  // Teachers of other branches are not offered; unassigned ones are shared.
  await User.updateOne({ _id: teacherId }, { $set: { branchId: s.theirs } });
  const teachers = await get("/groups/teachers", admin);
  expect(
    teachers.body.teachers.map((t: { id: string }) => t.id).sort(),
  ).toEqual([hired.body.user.id, shared.id].sort());
  expect(
    (await send("patch", `/groups/${s.ownGroup}/teacher`, { teacherId }, admin))
      .status,
  ).toBe(404);

  const branches = await get("/branches", admin);
  expect(branches.body.branches.map((b: { id: string }) => b.id)).toEqual([
    s.mine,
  ]);
  const summary = await get("/branches/summary", admin);
  expect(
    summary.body.rows.map((r: { branchId: string }) => r.branchId),
  ).toEqual([s.mine]);

  const dashboard = await get("/dashboard", admin);
  expect(dashboard.status).toBe(200);
  expect(dashboard.body.groups).toMatchObject({ total: 1, active: 1 });
  expect(dashboard.body.scheduling.activeClassrooms).toBe(1);
  expect(dashboard.body.teamCount).toBe(2);
  // Money on the dashboard is the branch's own (no charges here yet).
  expect(dashboard.body.financial.billedAmount).toBe(0);
  expect((await get("/dashboard")).body.groups.total).toBe(2);

  const cash = await get("/cash/expenses", admin);
  expect(cash.status).toBe(403);
  expect(cash.body.error.code).toBe("BRANCH_SCOPE");
  expect((await get("/cash/expenses")).status).toBe(200);
  expect((await get("/cash/draft-options", admin)).status).toBe(200);
  expect((await get("/analytics/overview", admin)).body.error?.code).toBe(
    "BRANCH_SCOPE",
  );
});

it("scopes students, charges, payments and debts to the branch", async () => {
  const s = await setup();
  const studentBody = (firstName: string, extra: object = {}) => ({
    firstName,
    lastName: "Sinov",
    ...extra,
  });
  const created = await send("post", "/students", studentBody("Ali"), admin);
  expect(created.status).toBe(201);
  expect(created.body.student.branchId).toBe(s.mine);
  const ali = created.body.student.id as string;
  expect(
    (
      await send(
        "post",
        "/students",
        studentBody("Begona", { branchId: s.theirs }),
        admin,
      )
    ).body.error.code,
  ).toBe("BRANCH_SCOPE");
  const other = (
    await send("post", "/students", studentBody("Vali", { branchId: s.theirs }))
  ).body.student.id as string;
  const shared = (
    await send("post", "/students", studentBody("Soli", { branchId: s.theirs }))
  ).body.student.id as string;
  const loose = (await send("post", "/students", studentBody("Gani"))).body
    .student.id as string;
  // Soli's home is the other branch, but they study in the manager's group.
  await Membership.create({
    tenantId: tenant,
    groupId: s.ownGroup,
    studentId: shared,
    enrolledAt: new Date(),
  });

  const list = await get("/students", admin);
  expect(list.body.students.map((x: { id: string }) => x.id).sort()).toEqual(
    [ali, shared].sort(),
  );
  expect(
    (await get("/students?search=Vali", admin)).body.students,
  ).toHaveLength(0);
  expect((await get(`/students/${other}`, admin)).status).toBe(404);
  expect((await get(`/students/${loose}`, admin)).status).toBe(404);
  expect((await get(`/students/${other}/account`, admin)).status).toBe(404);
  expect(
    (await send("patch", `/students/${shared}`, { branchId: s.mine }, admin))
      .body.error.code,
  ).toBe("BRANCH_SCOPE");
  expect(
    (await send("patch", `/students/${shared}`, { notes: "Yaxshi" }, admin))
      .status,
  ).toBe(200);
  expect(
    (
      await send(
        "post",
        `/groups/${s.ownGroup}/members`,
        { studentId: other },
        admin,
      )
    ).status,
  ).toBe(404);
  // Owners see everyone and can hand a student to the branch.
  expect((await get("/students")).body.total).toBe(4);
  await send("patch", `/students/${loose}`, { branchId: s.mine });
  expect((await get(`/students/${loose}`, admin)).status).toBe(200);

  const month = currentBillingMonth();
  const charge = (studentId: string, groupId: string, amount: number) =>
    Charge.create({
      tenantId: tenant,
      studentId,
      groupId,
      generatedBy: ownerId,
      billingMonth: month,
      originalAmount: amount,
      discountAmount: 0,
      finalAmount: amount,
      dueDate: "2020-02-10",
    });
  const own = await charge(ali, s.ownGroup, 100000);
  const foreign = await charge(other, s.otherGroup, 70000);

  const charges = await get("/billing/charges", admin);
  expect(charges.body.charges.map((c: { id: string }) => c.id)).toEqual([
    own.id,
  ]);
  expect(
    (await get(`/billing/charges?groupId=${s.otherGroup}`, admin)).body.total,
  ).toBe(0);
  expect((await get(`/billing/charges/${foreign.id}`, admin)).status).toBe(404);
  const pay = (chargeId: string, c = admin) =>
    send(
      "post",
      "/billing/payments",
      {
        chargeId,
        amount: 40000,
        method: "cash",
        paidAt: new Date().toISOString(),
        idempotencyKey: randomUUID(),
        confirmed: true,
      },
      c,
    );
  expect((await pay(foreign.id)).status).toBe(404);
  expect((await pay(own.id)).status).toBe(201);
  expect((await pay(foreign.id, owner)).status).toBe(201);
  const payments = await get("/billing/payments", admin);
  expect(
    payments.body.payments.map((p: { chargeId: string }) => p.chargeId),
  ).toEqual([own.id]);
  const summary = await get(`/billing/summary?month=${month}`, admin);
  expect(summary.body).toMatchObject({
    billedAmount: 100000,
    receivedAmount: 40000,
    outstandingAmount: 60000,
  });
  expect((await get(`/billing/summary?month=${month}`)).body.billedAmount).toBe(
    170000,
  );

  const debts = await get("/debts", admin);
  expect(debts.body.charges.map((c: { id: string }) => c.id)).toEqual([own.id]);
  expect((await get(`/debts?groupId=${s.otherGroup}`, admin)).body.total).toBe(
    0,
  );
  expect((await get("/debts/summary", admin)).body.outstandingAmount).toBe(
    60000,
  );
  expect((await get(`/debts/students/${other}`, admin)).status).toBe(404);
  expect((await get("/debts")).body.total).toBe(2);

  const dashboard = await get("/dashboard", admin);
  expect(dashboard.body.students.total).toBe(3);
  expect(dashboard.body.financial.billedAmount).toBe(100000);

  const generate = await send(
    "post",
    "/billing/charges/generate",
    { month, confirmed: true },
    admin,
  );
  expect(generate.body.error.code).toBe("BRANCH_SCOPE");
  expect((await get(`/billing/automation?month=${month}`, admin)).status).toBe(
    403,
  );
});

it("scopes attendance, homework, exams, certificates, leads and notifications", async () => {
  const s = await setup();
  const ali = (
    await send(
      "post",
      "/students",
      { firstName: "Ali", lastName: "Sinov" },
      admin,
    )
  ).body.student.id as string;
  const vali = (
    await send("post", "/students", {
      firstName: "Vali",
      lastName: "Sinov",
      branchId: s.theirs,
    })
  ).body.student.id as string;
  for (const [groupId, studentId] of [
    [s.ownGroup, ali],
    [s.otherGroup, vali],
  ])
    await Membership.create({
      tenantId: tenant,
      groupId,
      studentId,
      enrolledAt: new Date(),
    });

  // Attendance: only lesson sessions of the manager's groups.
  const today = localDate();
  const session = (groupId: string, studentId: string) =>
    LessonSession.create({
      tenantId: tenant,
      groupId,
      scheduleId: new mongoose.Types.ObjectId(),
      teacherId,
      lessonDate: today,
      startTime: "09:00",
      endTime: "10:00",
      groupName: "Guruh",
      roster: [studentId],
    });
  const ownSession = await session(s.ownGroup, ali);
  const otherSession = await session(s.otherGroup, vali);
  const sessions = await get("/attendance/sessions", admin);
  expect(sessions.body.sessions.map((x: { id: string }) => x.id)).toEqual([
    ownSession.id,
  ]);
  expect(
    (await get(`/attendance/sessions?groupId=${s.otherGroup}`, admin)).status,
  ).toBe(404);
  expect(
    (await get(`/attendance/sessions/${otherSession.id}/roster`, admin)).status,
  ).toBe(404);
  const mark = (id: string) =>
    send(
      "post",
      `/attendance/sessions/${id}/attendance`,
      {
        revision: 0,
        records: [
          { studentId: id === ownSession.id ? ali : vali, status: "present" },
        ],
      },
      admin,
    );
  expect((await mark(otherSession.id)).status).toBe(404);
  expect((await mark(ownSession.id)).status).toBe(200);
  expect(
    (
      await send(
        "patch",
        `/attendance/sessions/${otherSession.id}`,
        { revision: 0, status: "cancelled" },
        admin,
      )
    ).status,
  ).toBe(404);
  expect((await get("/attendance/sessions")).body.total).toBe(2);

  // Homework and exams follow the manager's groups.
  const homework = (groupId: string, c = admin) =>
    send(
      "post",
      "/homework",
      { groupId, title: "Mashq", dueDate: today, maxScore: 10 },
      c,
    );
  expect((await homework(s.otherGroup)).status).toBe(404);
  expect((await homework(s.ownGroup)).status).toBe(201);
  const foreignHomework = (await homework(s.otherGroup, owner)).body.homework
    .id as string;
  expect((await get("/homework", admin)).body.total).toBe(1);
  expect((await get(`/homework/${foreignHomework}`, admin)).status).toBe(404);
  expect(
    (await get("/homework/groups", admin)).body.groups.map(
      (g: { id: string }) => g.id,
    ),
  ).toEqual([s.ownGroup]);
  const exam = (groupId: string, c = admin) =>
    send(
      "post",
      "/exams",
      {
        groupId,
        title: "Oraliq",
        examDate: today,
        sections: [{ name: "Grammatika", maxScore: 50 }],
      },
      c,
    );
  expect((await exam(s.otherGroup)).status).toBe(404);
  expect((await exam(s.ownGroup)).status).toBe(201);
  const foreignExam = (await exam(s.otherGroup, owner)).body.exam.id as string;
  expect((await get("/exams", admin)).body.total).toBe(1);
  expect((await get(`/exams/${foreignExam}`, admin)).status).toBe(404);

  // Certificates: only the manager's students; the center logo is the owner's.
  const certificate = (studentId: string, c = admin) =>
    send("post", "/certificates", { studentId, title: "Kurs" }, c);
  expect((await certificate(vali)).status).toBe(404);
  expect((await certificate(ali)).status).toBe(201);
  const foreignCertificate = (await certificate(vali, owner)).body.certificate
    .id as string;
  expect((await get("/certificates", admin)).body.total).toBe(1);
  expect((await get(`/certificates?studentId=${vali}`, admin)).body.total).toBe(
    0,
  );
  expect((await get(`/certificates/${foreignCertificate}`, admin)).status).toBe(
    404,
  );
  expect(
    (
      await send(
        "post",
        `/certificates/${foreignCertificate}/revoke`,
        { reason: "Xato" },
        admin,
      )
    ).status,
  ).toBe(409);
  expect((await get("/certificates")).body.total).toBe(2);
  expect(
    (
      await request(app)
        .delete("/api/certificates/branding/logo")
        .set("Cookie", admin)
        .set("Origin", origin)
        .send({})
    ).status,
  ).toBe(403);

  // Leads: the manager's branch leads; new ones land in their branch.
  const lead = (fullName: string, extra: object = {}, c = admin) =>
    send(
      "post",
      "/leads",
      {
        fullName,
        interestedCourse: "Ingliz tili",
        source: "instagram",
        ...extra,
      },
      c,
    );
  const ownLead = await lead("Lola Karimova");
  expect(ownLead.status).toBe(201);
  expect(ownLead.body.lead.branchId).toBe(s.mine);
  expect(
    (await lead("Begona Lid", { branchId: s.theirs })).body.error.code,
  ).toBe("BRANCH_SCOPE");
  const foreignLead = (
    await lead("Nodira Aliyeva", { branchId: s.theirs }, owner)
  ).body.lead.id as string;
  const unassignedLead = (await lead("Umumiy Lid", {}, owner)).body.lead
    .id as string;
  expect(
    (await get("/leads", admin)).body.items.map((l: { id: string }) => l.id),
  ).toEqual([ownLead.body.lead.id]);
  expect((await get(`/leads/${foreignLead}`, admin)).status).toBe(404);
  expect((await get(`/leads/${unassignedLead}`, admin)).status).toBe(404);
  expect(
    (await send("patch", `/leads/${foreignLead}`, { notes: "x" }, admin))
      .status,
  ).toBe(404);
  expect(
    (
      await send(
        "patch",
        `/leads/${ownLead.body.lead.id}`,
        { branchId: s.theirs },
        admin,
      )
    ).body.error.code,
  ).toBe("BRANCH_SCOPE");
  expect((await get(`/leads?branchId=none`)).body.total).toBe(1);
  expect((await get("/leads/statistics", admin)).body.total).toBe(1);
  expect((await get("/leads/statistics")).body.total).toBe(3);
  const resources = await get("/leads/resources", admin);
  expect(resources.body.groups.map((g: { id: string }) => g.id)).toEqual([
    s.ownGroup,
  ]);
  const trial = (groupId: string, leadId: string) =>
    send(
      "post",
      "/trial-lessons",
      {
        leadId,
        groupId,
        trialDate: today,
        startTime: "15:00",
        endTime: "16:00",
      },
      admin,
    );
  expect((await trial(s.otherGroup, ownLead.body.lead.id)).status).toBe(404);
  expect((await trial(s.ownGroup, foreignLead)).status).toBe(404);
  const followUp = await send(
    "post",
    "/follow-ups",
    {
      leadId: foreignLead,
      assignedTo: ownerId,
      dueAt: new Date(Date.now() + 86400000).toISOString(),
      title: "Qo‘ng‘iroq",
    },
    owner,
  );
  expect(followUp.status).toBe(201);
  expect((await get("/follow-ups", admin)).body.total).toBe(0);
  expect(
    (
      await send(
        "patch",
        `/follow-ups/${followUp.body.followUp.id}`,
        { status: "completed" },
        admin,
      )
    ).status,
  ).toBe(404);
  const dashboard = await get("/dashboard", admin);
  expect(dashboard.body.leads.total).toBe(1);
  expect(dashboard.body.attendance.totalSessions).toBeGreaterThanOrEqual(1);

  // Guardian links of other branches' students stay hidden.
  expect(
    (await get(`/notifications/guardians?studentId=${vali}`, admin)).status,
  ).toBe(404);
  expect(
    (await get(`/notifications/guardians?studentId=${ali}`, admin)).status,
  ).toBe(200);
});
