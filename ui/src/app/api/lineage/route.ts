import { NextResponse } from "next/server";
import { loadLineagePayload } from "@/lib/autopoiesis";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const payload = loadLineagePayload();
    return NextResponse.json(payload);
  } catch (err) {
    return NextResponse.json(
      { error: "FAILED_TO_LOAD_LINEAGE", detail: String(err) },
      { status: 500 }
    );
  }
}
