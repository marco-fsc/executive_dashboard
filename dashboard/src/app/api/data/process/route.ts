import { NextResponse } from "next/server";
import { del, get } from "@vercel/blob";
import { auth } from "@/auth";
import { PAGE_ROLES, readAcl, resolveRole } from "@/lib/acl";
import { isCsvUploadPath } from "@/lib/csv-upload";
import { buildDatasetFromCsvStream } from "@/lib/ingest";
import { writeCurrentDataset } from "@/lib/blob-dataset-store";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user?.email) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }
  const user = resolveRole(session.user.email, await readAcl());
  if (!user || !PAGE_ROLES.upload.includes(user.role)) {
    return NextResponse.json({ error: "Upload access required." }, { status: 403 });
  }

  const { pathname, filename } = await req.json();
  if (!isCsvUploadPath(pathname) || typeof filename !== "string" || !/\.csv$/i.test(filename)) {
    return NextResponse.json({ error: "Select a CSV report." }, { status: 400 });
  }

  let stage = "retrieve the uploaded file";
  try {
    const blob = await get(pathname, { access: "private", useCache: false });
    if (!blob?.stream) {
      return NextResponse.json({ error: "Upload not found. Please upload again." }, { status: 404 });
    }
    stage = "process the CSV";
    const dataset = await buildDatasetFromCsvStream(blob.stream, filename);
    if (!dataset.enrollments.length) {
      return NextResponse.json({ error: "No enrollments found. Check the report and export All results." }, { status: 422 });
    }
    stage = "save the dashboard data";
    await writeCurrentDataset(dataset);
    return NextResponse.json({ ok: true, meta: dataset.meta });
  } catch (err) {
    console.error(`[process] Failed to ${stage}`, err instanceof Error ? err.name : "Unknown error");
    const parsing = stage === "process the CSV";
    const error = parsing && err instanceof Error ? err.message : `Could not ${stage}. Please try again.`;
    return NextResponse.json({ error }, { status: parsing ? 422 : 500 });
  } finally {
    await del(pathname).catch((err) => console.warn("[process] Temporary CSV cleanup failed", err));
  }
}
