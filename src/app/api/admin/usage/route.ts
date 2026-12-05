import { NextRequest, NextResponse } from "next/server";
import { getAdminUsageData } from "@/lib/db";

export async function GET(req: NextRequest) {
  const span = Number(req.nextUrl.searchParams.get("days") || "30");
  try {
    const usage = await getAdminUsageData(span);
    return NextResponse.json(usage);
  } catch (err) {
    console.error("Failed to fetch admin usage from MongoDB:", err);
    return NextResponse.json(
      { error: (err as Error)?.message || "MongoDB query failed" },
      { status: 503 }
    );
  }
}
