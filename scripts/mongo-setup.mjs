#!/usr/bin/env node
/**
 * MongoDB Atlas setup, connectivity check, and index verification script.
 *
 * Usage:
 *   npm run mongo:check
 */

import fs from "node:fs";
import path from "node:path";
import { MongoClient, ServerApiVersion } from "mongodb";

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

const cwd = process.cwd();
loadEnvFile(path.join(cwd, ".env.local"));
loadEnvFile(path.join(cwd, ".env"));

function getUri() {
  for (const raw of [process.env.MONGODB_URI, process.env.DATABASE_URL]) {
    const uri = (raw || "").trim();
    if (uri.startsWith("mongodb://") || uri.startsWith("mongodb+srv://")) {
      return uri;
    }
  }
  return "";
}

function getDbName(uri) {
  if (process.env.MONGODB_DB?.trim()) return process.env.MONGODB_DB.trim();
  try {
    const normalized = uri.replace(/^mongodb(\+srv)?:\/\//, "http://");
    const parsed = new URL(normalized);
    const dbPath = parsed.pathname.replace(/^\/+/, "").split("/")[0];
    if (dbPath) return decodeURIComponent(dbPath);
  } catch {
    // ignore
  }
  return "java_dsa";
}

const uri = getUri();
if (!uri || uri.includes("<password>") || uri.includes("<username>") || uri.includes("user:password")) {
  console.error(
    "MongoDB URI is not configured. Set MONGODB_URI (e.g. mongodb+srv://...) in .env or .env.local."
  );
  process.exit(1);
}

const dbName = getDbName(uri);
const isAtlas = uri.startsWith("mongodb+srv://");

const client = new MongoClient(uri, {
  serverSelectionTimeoutMS: 8000,
  connectTimeoutMS: 10000,
  ...(isAtlas
    ? {
        serverApi: {
          version: ServerApiVersion.v1,
          strict: false,
          deprecationErrors: true,
        },
      }
    : {}),
});

async function main() {
  const start = Date.now();
  await client.connect();
  const db = client.db(dbName);
  await db.command({ ping: 1 });
  const latencyMs = Date.now() - start;

  console.log(`Connected to ${isAtlas ? "MongoDB Atlas" : "MongoDB"} (db: "${dbName}", ${latencyMs}ms).`);

  await Promise.all([
    db.collection("learner_states").createIndex({ clientId: 1 }, { unique: true }),
    db.collection("learner_states").createIndex({ "certs.code": 1 }, { sparse: true }),
    db.collection("learner_states").createIndex({ updatedAt: -1 }),
    db.collection("users").createIndex({ email: 1 }, { unique: true }),
    db.collection("users").createIndex(
      { clientId: 1 },
      { unique: true, partialFilterExpression: { clientId: { $type: "string" } } }
    ),
    db.collection("app_config").createIndex({ key: 1 }, { unique: true }),
  ]);
  console.log("Indexes verified on learner_states, users, and app_config.");

  const [learnersCount, usersCount] = await Promise.all([
    db.collection("learner_states").countDocuments(),
    db.collection("users").countDocuments(),
  ]);
  console.log(`Collections summary -> learner_states: ${learnersCount}, users: ${usersCount}`);
}

main()
  .catch((err) => {
    console.error("MongoDB setup failed:", err?.message || err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await client.close();
  });
