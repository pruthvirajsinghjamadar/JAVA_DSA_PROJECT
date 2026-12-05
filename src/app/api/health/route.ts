import { NextResponse } from "next/server";
import { pingMongo } from "@/lib/mongodb";

export const dynamic = "force-dynamic";

export async function GET() {
  const mongo = await pingMongo();

  return NextResponse.json(
    {
      ok: mongo.connected,
      backend: "mongodb",
      mongodb: mongo,
      timestamp: new Date().toISOString(),
    },
    { status: mongo.connected ? 200 : 503 }
  );
}
