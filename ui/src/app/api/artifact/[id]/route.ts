import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { ARTIFACTS_DIR, sanitizeId } from "@/lib/autopoiesis";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const safeId = sanitizeId(id);
    const pngPath = path.join(ARTIFACTS_DIR, `${safeId}.png`);
    if (!fs.existsSync(pngPath)) {
      return new NextResponse("Not found", { status: 404 });
    }
    const bytes = fs.readFileSync(pngPath);
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return new NextResponse("Bad Request", { status: 400 });
  }
}
