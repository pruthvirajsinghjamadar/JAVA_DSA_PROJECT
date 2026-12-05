import { isMongoConfigured, MONGO_COLLECTIONS, requireMongoDb } from "@/lib/mongodb";
import { D } from "@/lib/course-data";

export const hasDatabaseUrl = isMongoConfigured();

export interface ClientStore {
  reads: number[];
  tasks: number[];
  attempts: { topicId: number; score: number; total: number; passed: boolean }[];
  certs: {
    code: string;
    kind: "topic" | "level" | "course";
    refId: number;
    score: number | null;
    total: number | null;
    issuedAt: string;
  }[];
  name: string;
  code: Record<number, { passed: number; code: string; runs: number }>;
  act: Record<string, { lessons: number; tasks: number; quizzes: number; runs: number; solved: number }>;
  sheet: string[];
  daily: string[];
}

export interface AuthUserRecord {
  email: string;
  name: string | null;
  image: string | null;
  clientId: string | null;
}

export interface CertLookupMatch {
  code: string;
  kind: string;
  refId: number;
  score: number | null;
  total: number | null;
  issuedAt: string;
  learnerName: string;
}

export function emptyStore(): ClientStore {
  return {
    reads: [],
    tasks: [],
    attempts: [],
    certs: [],
    name: "",
    code: {},
    act: {},
    sheet: [],
    daily: [],
  };
}

/** Defensive rehydration: guarantees every field exists and is the right type. */
export function normalizeStore(raw: unknown): ClientStore {
  const s = (raw || {}) as Partial<ClientStore>;
  const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
  const obj = (v: unknown): Record<string, never> =>
    v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, never>) : {};
  return {
    reads: arr<number>(s.reads),
    tasks: arr<number>(s.tasks),
    attempts: arr<ClientStore["attempts"][0]>(s.attempts),
    certs: arr<ClientStore["certs"][0]>(s.certs),
    name: typeof s.name === "string" ? s.name : "",
    code: obj(s.code) as ClientStore["code"],
    act: obj(s.act) as ClientStore["act"],
    sheet: arr<string>(s.sheet),
    daily: arr<string>(s.daily),
  };
}

// ---------- Learner store API (MongoDB / MongoDB Atlas) ----------

export async function getClientStore(clientId: string): Promise<ClientStore> {
  const db = await requireMongoDb();
  const doc = await db.collection(MONGO_COLLECTIONS.LEARNER_STATES).findOne({ clientId });
  return normalizeStore(doc);
}

export async function saveClientStore(clientId: string, store: ClientStore): Promise<void> {
  const db = await requireMongoDb();
  const normalized = normalizeStore(store);
  const now = new Date();

  await db.collection(MONGO_COLLECTIONS.LEARNER_STATES).updateOne(
    { clientId },
    {
      $set: {
        clientId,
        reads: normalized.reads,
        tasks: normalized.tasks,
        attempts: normalized.attempts,
        certs: normalized.certs,
        name: normalized.name,
        code: normalized.code,
        act: normalized.act,
        sheet: normalized.sheet,
        daily: normalized.daily,
        updatedAt: now,
      },
      $setOnInsert: { createdAt: now },
    },
    { upsert: true }
  );
}

// ---------- Auth user account API ----------

export async function upsertAuthUser(input: {
  email: string;
  name?: string | null;
  image?: string | null;
}): Promise<void> {
  const { email, name, image } = input;
  if (!email) return;

  const db = await requireMongoDb();
  const now = new Date();
  const updates: Record<string, unknown> = { updatedAt: now };
  if (name !== undefined && name !== null) updates.name = name;
  if (image !== undefined && image !== null) updates.image = image;

  await db.collection(MONGO_COLLECTIONS.USERS).updateOne(
    { email },
    {
      $set: updates,
      $setOnInsert: {
        email,
        ...(name === undefined || name === null ? { name: null } : {}),
        ...(image === undefined || image === null ? { image: null } : {}),
        clientId: null,
        createdAt: now,
      },
    },
    { upsert: true }
  );
}

export async function syncAuthUserSession(input: {
  email: string;
  name?: string | null;
  image?: string | null;
  incomingClientId?: string | null;
}): Promise<AuthUserRecord> {
  const { email, name, image, incomingClientId } = input;
  const validIncoming = incomingClientId && incomingClientId !== "anon" ? incomingClientId : null;

  const db = await requireMongoDb();
  const users = db.collection(MONGO_COLLECTIONS.USERS);
  const now = new Date();
  const existing = await users.findOne({ email });

  if (!existing) {
    const doc = {
      email,
      name: name || null,
      image: image || null,
      clientId: validIncoming,
      createdAt: now,
      updatedAt: now,
    };
    await users.insertOne(doc);
    return {
      email: doc.email,
      name: doc.name,
      image: doc.image,
      clientId: doc.clientId,
    };
  }

  const nextName = name || existing.name || null;
  const nextImage = image || existing.image || null;
  const nextClientId = existing.clientId || validIncoming || null;

  await users.updateOne(
    { _id: existing._id },
    {
      $set: {
        name: nextName,
        image: nextImage,
        clientId: nextClientId,
        updatedAt: now,
      },
    }
  );

  return {
    email,
    name: nextName,
    image: nextImage,
    clientId: nextClientId,
  };
}

// ---------- Certificate lookup API ----------

export async function findCertificateByCode(code: string): Promise<CertLookupMatch | null> {
  const upperCode = code.toUpperCase();
  const db = await requireMongoDb();
  const doc = await db
    .collection(MONGO_COLLECTIONS.LEARNER_STATES)
    .findOne({ "certs.code": upperCode }, { projection: { certs: 1, name: 1 } });

  const match = Array.isArray(doc?.certs)
    ? doc.certs.find((c: { code?: string }) => c.code === upperCode)
    : null;

  if (!match) return null;

  return {
    ...match,
    learnerName: typeof doc?.name === "string" ? doc.name : "",
  };
}

// ---------- App config API (GitHub URL & admin settings) ----------

export async function getAppConfig(key: string): Promise<string | null> {
  const db = await requireMongoDb();
  const doc = await db.collection(MONGO_COLLECTIONS.APP_CONFIG).findOne({ key });
  return doc && typeof doc.value === "string" ? doc.value : null;
}

export async function setAppConfig(key: string, value: string): Promise<void> {
  const db = await requireMongoDb();
  await db.collection(MONGO_COLLECTIONS.APP_CONFIG).updateOne(
    { key },
    { $set: { key, value, updatedAt: new Date() } },
    { upsert: true }
  );
}

// ---------- Admin analytics helpers ----------

export async function getAdminStatsData(): Promise<{
  learners: number;
  attempts: number;
  certificates: number;
  topics: { title: string; attempts: number; passes: number; codePasses: number }[];
}> {
  const db = await requireMongoDb();
  const docs = await db
    .collection(MONGO_COLLECTIONS.LEARNER_STATES)
    .find({}, { projection: { attempts: 1, certs: 1, code: 1 } })
    .toArray();

  const topicAttempts = new Map<number, number>();
  const topicPasses = new Map<number, number>();
  const topicCodePasses = new Map<number, number>();

  const challengeToTopic = new Map<number, number>();
  for (const [topicIdStr, list] of Object.entries(D.challenges)) {
    const topicId = Number(topicIdStr);
    for (const ch of list) {
      challengeToTopic.set(ch.id, topicId);
    }
  }

  let attempts = 0;
  let certificates = 0;

  for (const doc of docs) {
    const store = normalizeStore(doc);
    attempts += store.attempts.length;
    certificates += store.certs.length;

    for (const att of store.attempts) {
      topicAttempts.set(att.topicId, (topicAttempts.get(att.topicId) || 0) + 1);
      if (att.passed) {
        topicPasses.set(att.topicId, (topicPasses.get(att.topicId) || 0) + 1);
      }
    }

    const solvedTopicsThisLearner = new Set<number>();
    for (const [cidStr, entry] of Object.entries(store.code)) {
      if (entry?.passed) {
        const tId = challengeToTopic.get(Number(cidStr));
        if (tId) solvedTopicsThisLearner.add(tId);
      }
    }
    for (const tId of solvedTopicsThisLearner) {
      topicCodePasses.set(tId, (topicCodePasses.get(tId) || 0) + 1);
    }
  }

  return {
    learners: docs.length,
    attempts,
    certificates,
    topics: D.topics.map((t) => ({
      title: t.title,
      attempts: topicAttempts.get(t.id) || 0,
      passes: topicPasses.get(t.id) || 0,
      codePasses: topicCodePasses.get(t.id) || 0,
    })),
  };
}

export async function getAdminUsageData(span: number) {
  const db = await requireMongoDb();
  const [learnerDocs, userDocs] = await Promise.all([
    db.collection(MONGO_COLLECTIONS.LEARNER_STATES).find({}).toArray(),
    db.collection(MONGO_COLLECTIONS.USERS).find({}, { projection: { email: 1, clientId: 1, createdAt: 1 } }).toArray(),
  ]);

  const emailByClientId = new Map<string, string>();
  for (const u of userDocs) {
    if (u.clientId && u.email) emailByClientId.set(String(u.clientId), String(u.email));
  }

  const today = new Date().toISOString().slice(0, 10);
  const cutoff7 = new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10);
  const cutoff30 = new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10);
  const spanCutoff = new Date(Date.now() - (span - 1) * 864e5).toISOString().slice(0, 10);

  const dailyMap = new Map<
    string,
    { day: string; people: number; lessons: number; tasks: number; quizzes: number; runs: number; solved: number }
  >();
  const joinedMap = new Map<string, number>();

  let activeToday = 0;
  let active7 = 0;
  let active30 = 0;
  let returning = 0;
  let lessons = 0;
  let quizzes = 0;
  let runs = 0;
  let solved = 0;
  let certificates = 0;
  let courseCertificates = 0;

  const people = learnerDocs.map((doc) => {
    const store = normalizeStore(doc);
    const clientId = String(doc.clientId || "");
    const actDays = Object.keys(store.act).filter((d) => {
      const a = store.act[d];
      return (a.lessons || 0) + (a.tasks || 0) + (a.quizzes || 0) + (a.runs || 0) > 0;
    });
    actDays.sort();
    const lastActive = actDays.length ? actDays[actDays.length - 1] : null;
    const createdDate =
      doc.createdAt instanceof Date
        ? doc.createdAt.toISOString()
        : actDays.length
        ? `${actDays[0]} 10:00:00`
        : today + " 10:00:00";
    const joinedDay = createdDate.slice(0, 10);
    if (joinedDay >= spanCutoff) {
      joinedMap.set(joinedDay, (joinedMap.get(joinedDay) || 0) + 1);
    }

    if (actDays.includes(today)) activeToday++;
    if (actDays.some((d) => d >= cutoff7)) active7++;
    if (actDays.some((d) => d >= cutoff30)) active30++;
    if (actDays.length >= 2) returning++;

    let pLessons = 0;
    let pQuizzes = 0;
    let pRuns = 0;
    let pSolved = 0;

    for (const day of actDays) {
      const a = store.act[day];
      pLessons += a.lessons || 0;
      pQuizzes += a.quizzes || 0;
      pRuns += a.runs || 0;
      pSolved += a.solved || 0;

      if (day >= spanCutoff) {
        const cur = dailyMap.get(day) || {
          day,
          people: 0,
          lessons: 0,
          tasks: 0,
          quizzes: 0,
          runs: 0,
          solved: 0,
        };
        cur.people += 1;
        cur.lessons += a.lessons || 0;
        cur.tasks += a.tasks || 0;
        cur.quizzes += a.quizzes || 0;
        cur.runs += a.runs || 0;
        cur.solved += a.solved || 0;
        dailyMap.set(day, cur);
      }
    }

    const topicCerts = new Set(store.certs.filter((c) => c.kind === "topic").map((c) => c.refId)).size;
    const courseCert = store.certs.some((c) => c.kind === "course") ? 1 : 0;

    lessons += Math.max(pLessons, store.reads.length);
    quizzes += Math.max(pQuizzes, store.attempts.length);
    runs += pRuns;
    solved += Math.max(pSolved, Object.values(store.code).filter((c) => c.passed).length);
    certificates += store.certs.length;
    courseCertificates += courseCert;

    return {
      name: store.name,
      email: emailByClientId.get(clientId) || null,
      client_id: clientId,
      created_at: createdDate,
      lastActive,
      activeDays: actDays.length,
      lessons: Math.max(pLessons, store.reads.length),
      quizzes: Math.max(pQuizzes, store.attempts.length),
      runs: pRuns,
      solved: Math.max(pSolved, Object.values(store.code).filter((c) => c.passed).length),
      topicsCertified: topicCerts,
      course: courseCert,
    };
  });

  people.sort((a, b) => (b.lastActive || "").localeCompare(a.lastActive || ""));

  return {
    accounts: userDocs.length,
    totals: {
      learners: learnerDocs.length,
      activeToday,
      active7,
      active30,
      returning,
      lessons,
      quizzes,
      runs,
      solved,
      certificates,
      courseCertificates,
    },
    span,
    people,
    daily: Array.from(dailyMap.values()).sort((a, b) => a.day.localeCompare(b.day)),
    joined: Array.from(joinedMap.entries())
      .map(([day, n]) => ({ day, n }))
      .sort((a, b) => a.day.localeCompare(b.day)),
  };
}

export function logActivity(
  store: ClientStore,
  kind: "lessons" | "tasks" | "quizzes" | "runs" | "solved",
  dayKey?: string
) {
  const day = dayKey || new Date().toISOString().slice(0, 10);
  if (!store.act[day]) {
    store.act[day] = { lessons: 0, tasks: 0, quizzes: 0, runs: 0, solved: 0 };
  }
  store.act[day][kind] = (store.act[day][kind] || 0) + 1;
}

export function generateCertCode(): string {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const part = (n: number) =>
    Array.from({ length: n }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
  return `JD-${part(4)}-${part(4)}`;
}

/**
 * Merge a device-local store into an account store so no progress is lost
 * when a learner signs in. Account data wins on conflicts; activity counts
 * are summed per day.
 */
export function mergeStores(account: ClientStore, local: ClientStore): ClientStore {
  const out = normalizeStore(JSON.parse(JSON.stringify(account)));

  const uniqNums = (a: number[], b: number[]) => Array.from(new Set([...a, ...b]));
  out.reads = uniqNums(out.reads, local.reads);
  out.tasks = uniqNums(out.tasks, local.tasks);
  out.sheet = Array.from(new Set([...out.sheet, ...local.sheet]));
  out.daily = Array.from(new Set([...out.daily, ...local.daily]));
  out.attempts = [...out.attempts, ...local.attempts];
  out.certs = [...out.certs, ...local.certs.filter((lc) => !out.certs.some((c) => c.code === lc.code))];

  for (const [idStr, lc] of Object.entries(local.code || {})) {
    const id = Number(idStr);
    const ac = out.code[id];
    out.code[id] = ac
      ? {
          passed: Math.max(ac.passed || 0, lc.passed || 0) ? 1 : 0,
          runs: (ac.runs || 0) + (lc.runs || 0),
          code: ac.code || lc.code,
        }
      : { passed: lc.passed || 0, code: lc.code, runs: lc.runs || 0 };
  }

  for (const [day, la] of Object.entries(local.act || {})) {
    if (!out.act[day]) out.act[day] = { lessons: 0, tasks: 0, quizzes: 0, runs: 0, solved: 0 };
    out.act[day].lessons += la.lessons || 0;
    out.act[day].tasks += la.tasks || 0;
    out.act[day].quizzes += la.quizzes || 0;
    out.act[day].runs += la.runs || 0;
    out.act[day].solved += la.solved || 0;
  }

  if (!out.name && local.name) out.name = local.name;
  return out;
}

/** True if the store holds anything worth merging into an account. */
export function hasProgress(store: ClientStore): boolean {
  return Boolean(
    store.reads.length ||
      store.tasks.length ||
      store.attempts.length ||
      store.certs.length ||
      store.sheet.length ||
      store.daily.length ||
      Object.keys(store.code || {}).length ||
      Object.keys(store.act || {}).length ||
      store.name
  );
}
