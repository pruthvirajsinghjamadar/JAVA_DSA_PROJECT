import { NextResponse } from "next/server";
import { getAdminStatsData } from "@/lib/db";

export async function GET() {
  try {
    const stats = await getAdminStatsData();
    return NextResponse.json(stats);
  } catch (err) {
    console.error("Failed to fetch admin stats from MongoDB:", err);
    return NextResponse.json(
      { error: (err as Error)?.message || "MongoDB query failed" },
      { status: 503 }
    );
  }
}
