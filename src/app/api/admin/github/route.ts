import { NextRequest, NextResponse } from "next/server";
import { getAppConfig, setAppConfig } from "@/lib/db";

const DEFAULT_GITHUB_URL = "https://github.com/you/java-notes";

export async function GET() {
  try {
    const savedUrl = await getAppConfig("githubUrl");
    return NextResponse.json({ url: savedUrl || DEFAULT_GITHUB_URL });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error)?.message || "MongoDB query failed" },
      { status: 503 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const url = String(body.url || "").trim();
    if (url && !/^https?:\/\//i.test(url)) {
      return NextResponse.json({ error: "URL must start with http:// or https://" }, { status: 400 });
    }
    await setAppConfig("githubUrl", url || DEFAULT_GITHUB_URL);
    return NextResponse.json({ ok: true, url: url || DEFAULT_GITHUB_URL });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error)?.message || "Invalid request" },
      { status: 500 }
    );
  }
}
