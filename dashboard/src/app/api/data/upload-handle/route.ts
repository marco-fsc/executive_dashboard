import { NextResponse } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { auth } from "@/auth";
import { PAGE_ROLES, readAcl, resolveRole } from "@/lib/acl";
import { isCsvUploadPath, MAX_CSV_BYTES } from "@/lib/csv-upload";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.email) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const user = resolveRole(session.user.email, await readAcl());
  if (!user || !PAGE_ROLES.upload.includes(user.role)) {
    return NextResponse.json({ error: "Upload access required." }, { status: 403 });
  }

  try {
    const body = (await request.json()) as HandleUploadBody;
    if (body.type !== "blob.generate-client-token" || !isCsvUploadPath(body.payload.pathname)) {
      return NextResponse.json({ error: "Invalid CSV upload." }, { status: 400 });
    }
    const jsonResponse = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async () => ({
        allowedContentTypes: ["text/csv"],
        maximumSizeInBytes: MAX_CSV_BYTES,
        addRandomSuffix: false,
      }),
    });
    return NextResponse.json(jsonResponse);
  } catch (err: unknown) {
    console.error("[upload-handle]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 400 }
    );
  }
}
