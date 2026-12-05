import { MongoClient, Db, ServerApiVersion } from "mongodb";

export const MONGO_COLLECTIONS = {
  LEARNER_STATES: "learner_states",
  USERS: "users",
  APP_CONFIG: "app_config",
} as const;

declare global {
  // eslint-disable-next-line no-var
  var _mongoClientPromise: Promise<MongoClient> | undefined;
  // eslint-disable-next-line no-var
  var _mongoIndexesPromise: Promise<void> | undefined;
}

const PLACEHOLDER_TOKENS = [
  "<password>",
  "<username>",
  "<user>",
  "<cluster>",
  "user:password",
  "USER:PASSWORD",
  "username:password",
  "your_mongodb",
];

/** Returns the configured MongoDB / MongoDB Atlas URI, or empty string if absent. */
export function getMongoUri(): string {
  const candidates = [process.env.MONGODB_URI, process.env.DATABASE_URL];
  for (const raw of candidates) {
    const uri = (raw || "").trim();
    if (uri.startsWith("mongodb://") || uri.startsWith("mongodb+srv://")) {
      return uri;
    }
  }
  return "";
}

/** True when a non-placeholder MongoDB or MongoDB Atlas connection string is configured. */
export function isMongoConfigured(): boolean {
  const uri = getMongoUri();
  if (!uri) return false;
  return !PLACEHOLDER_TOKENS.some((token) => uri.includes(token));
}

/**
 * Resolves the target database name:
 * 1. Explicit `MONGODB_DB` env var
 * 2. Database path inside the URI (e.g. `mongodb+srv://.../java_dsa?...`)
 * 3. Default `"java_dsa"`
 */
export function getMongoDbName(): string {
  const envDb = process.env.MONGODB_DB?.trim();
  if (envDb) return envDb;

  const uri = getMongoUri();
  if (uri) {
    try {
      const normalized = uri.replace(/^mongodb(\+srv)?:\/\//, "http://");
      const parsed = new URL(normalized);
      const dbPath = parsed.pathname.replace(/^\/+/, "").split("/")[0];
      if (dbPath) return decodeURIComponent(dbPath);
    } catch {
      // Ignore parse errors and fall back to default name.
    }
  }
  return "java_dsa";
}

async function ensureIndexes(db: Db): Promise<void> {
  if (!global._mongoIndexesPromise) {
    global._mongoIndexesPromise = (async () => {
      try {
        await Promise.all([
          db.collection(MONGO_COLLECTIONS.LEARNER_STATES).createIndex({ clientId: 1 }, { unique: true }),
          db.collection(MONGO_COLLECTIONS.LEARNER_STATES).createIndex({ "certs.code": 1 }, { sparse: true }),
          db.collection(MONGO_COLLECTIONS.LEARNER_STATES).createIndex({ updatedAt: -1 }),
          db.collection(MONGO_COLLECTIONS.USERS).createIndex({ email: 1 }, { unique: true }),
          db.collection(MONGO_COLLECTIONS.USERS).createIndex(
            { clientId: 1 },
            { unique: true, partialFilterExpression: { clientId: { $type: "string" } } }
          ),
          db.collection(MONGO_COLLECTIONS.APP_CONFIG).createIndex({ key: 1 }, { unique: true }),
        ]);
      } catch (err) {
        global._mongoIndexesPromise = undefined;
        console.warn("MongoDB index creation warning:", (err as Error)?.message || err);
      }
    })();
  }
  return global._mongoIndexesPromise;
}

export async function getMongoClient(): Promise<MongoClient> {
  if (!isMongoConfigured()) {
    throw new Error("MONGODB_URI is not configured. Set a valid MongoDB / MongoDB Atlas URI in .env.");
  }
  const uri = getMongoUri();

  if (!global._mongoClientPromise) {
    const isAtlasSrv = uri.startsWith("mongodb+srv://");
    const client = new MongoClient(uri, {
      maxPoolSize: 10,
      minPoolSize: 0,
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 10000,
      socketTimeoutMS: 20000,
      ...(isAtlasSrv
        ? {
            serverApi: {
              version: ServerApiVersion.v1,
              strict: false,
              deprecationErrors: true,
            },
          }
        : {}),
    });

    global._mongoClientPromise = client.connect().catch((err) => {
      global._mongoClientPromise = undefined;
      throw err;
    });
  }

  return global._mongoClientPromise;
}

export async function requireMongoDb(): Promise<Db> {
  const client = await getMongoClient();
  const db = client.db(getMongoDbName());
  await ensureIndexes(db);
  return db;
}

export async function getMongoDb(): Promise<Db | null> {
  try {
    return await requireMongoDb();
  } catch (err) {
    console.warn("MongoDB Atlas connection error:", (err as Error)?.message || err);
    return null;
  }
}

export async function pingMongo(): Promise<{
  configured: boolean;
  connected: boolean;
  dbName?: string;
  atlas?: boolean;
  latencyMs?: number;
  error?: string;
}> {
  if (!isMongoConfigured()) {
    return {
      configured: false,
      connected: false,
      error: "MONGODB_URI is not configured or still contains placeholder values.",
    };
  }
  const start = Date.now();
  try {
    const client = await getMongoClient();
    const dbName = getMongoDbName();
    const db = client.db(dbName);
    await db.command({ ping: 1 });
    await ensureIndexes(db);
    return {
      configured: true,
      connected: true,
      dbName,
      atlas: getMongoUri().startsWith("mongodb+srv://"),
      latencyMs: Date.now() - start,
    };
  } catch (err) {
    return {
      configured: true,
      connected: false,
      dbName: getMongoDbName(),
      atlas: getMongoUri().startsWith("mongodb+srv://"),
      latencyMs: Date.now() - start,
      error: (err as Error)?.message || String(err),
    };
  }
}
