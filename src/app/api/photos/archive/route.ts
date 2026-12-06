import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { NextResponse } from "next/server";
import { isLocalSameOrigin } from "@/lib/http/same-origin";

const MAX_ARCHIVE_BYTES = 15 * 1_048_576;

function formatLocalSaveTime(date: Date) {
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
  return `${time}-${String(date.getMilliseconds()).padStart(3, "0")}`;
}

export async function POST(request: Request) {
  if (!isLocalSameOrigin(request)) {
    return NextResponse.json({ error: "Permintaan lokal tidak diizinkan." }, { status: 403 });
  }

  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_ARCHIVE_BYTES + 65_536) {
    return NextResponse.json({ error: "Ukuran kolase melebihi batas arsip lokal." }, { status: 413 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Data kolase tidak dapat dibaca." }, { status: 400 });
  }

  const image = formData.get("image");
  if (!(image instanceof File) || image.type !== "image/jpeg") {
    return NextResponse.json({ error: "Kolase harus berupa JPEG." }, { status: 400 });
  }

  if (image.size === 0 || image.size > MAX_ARCHIVE_BYTES) {
    return NextResponse.json({ error: "Ukuran kolase melebihi batas arsip lokal." }, { status: 413 });
  }

  let bytes: Buffer;
  try {
    bytes = Buffer.from(await image.arrayBuffer());
  } catch {
    return NextResponse.json({ error: "File kolase tidak dapat dibaca." }, { status: 400 });
  }

  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    return NextResponse.json({ error: "File kolase tidak valid." }, { status: 400 });
  }

  const savedAt = new Date();
  const fileName = `photobooth-ppgt-natal-2026-${formatLocalSaveTime(savedAt)}-${randomUUID()}.jpg`;
  const archiveDirectory = join(process.cwd(), "archive_photo");

  try {
    await mkdir(archiveDirectory, { recursive: true });
    await writeFile(join(archiveDirectory, fileName), bytes, { flag: "wx" });
  } catch (error) {
    console.error(
      "Local photo archive write failed:",
      error instanceof Error ? error.message : "Unknown error",
    );
    return NextResponse.json({ error: "Kolase tidak dapat disimpan ke archive_photo." }, { status: 500 });
  }

  return NextResponse.json({ status: "saved", fileName }, { status: 201 });
}
