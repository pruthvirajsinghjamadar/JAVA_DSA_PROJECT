import { NextRequest, NextResponse } from "next/server";
import { getTopicById, getLevelById } from "@/lib/course-data";
import { findCertificateByCode } from "@/lib/db";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  let foundCert = null;
  try {
    foundCert = await findCertificateByCode(code);
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error)?.message || "MongoDB query failed" },
      { status: 503 }
    );
  }

  if (!foundCert) {
    return NextResponse.json({ error: "Certificate not found" }, { status: 404 });
  }

  let title = "Java + DSA: Complete Course";
  let level = null;

  if (foundCert.kind === "topic") {
    const t = getTopicById(foundCert.refId);
    title = t?.title || `Topic #${foundCert.refId}`;
    level = t ? getLevelById(t.level_id)?.title || null : null;
  } else if (foundCert.kind === "level") {
    title = getLevelById(foundCert.refId)?.title || `Level #${foundCert.refId}`;
  }

  return NextResponse.json({
    code: foundCert.code,
    kind: foundCert.kind,
    title,
    level,
    learner: foundCert.learnerName,
    score: foundCert.score,
    total: foundCert.total,
    issuedAt: foundCert.issuedAt,
  });
}
