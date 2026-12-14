import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { isKioskRequest } from "@/lib/auth/kiosk";
import { isSameOrigin } from "@/lib/http/same-origin";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const MAX_PHOTO_BYTES = 1_048_576;
const MAX_UPLOADS_PER_MINUTE = 20;
const SLUG_ALPHABET_PATTERN = /[^a-zA-Z0-9]/g;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const maxDuration = 30;

function createPhotoSlug() {
  let slug = "";
  while (slug.length < 22) {
    slug += randomBytes(32).toString("base64").replace(SLUG_ALPHABET_PATTERN, "");
  }
  return slug.slice(0, 22);
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Permintaan tidak diizinkan." }, { status: 403 });
  }

  if (!isKioskRequest(request)) {
    return NextResponse.json(
      { error: "Sesi kiosk berakhir. Muat ulang halaman dan masukkan PIN." },
      { status: 401 },
    );
  }

  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_PHOTO_BYTES + 65_536) {
    return NextResponse.json({ error: "Ukuran kolase melebihi batas." }, { status: 413 });
  }

  const eventId = process.env.NEXT_PUBLIC_EVENT_ID;
  if (!eventId || !UUID_PATTERN.test(eventId)) {
    return NextResponse.json({ error: "Konfigurasi acara belum tersedia." }, { status: 503 });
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

  if (image.size === 0 || image.size > MAX_PHOTO_BYTES) {
    return NextResponse.json({ error: "Ukuran kolase melebihi batas." }, { status: 413 });
  }

  const bytes = Buffer.from(await image.arrayBuffer());
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    return NextResponse.json({ error: "File kolase tidak valid." }, { status: 400 });
  }

  try {
    const supabase = createSupabaseAdminClient();
    const { data: event, error: eventError } = await supabase
      .from("events")
      .select("id,is_active,retention_days,max_photos")
      .eq("id", eventId)
      .maybeSingle();

    if (eventError) {
      console.error("Photo upload event lookup failed:", eventError.message);
      return NextResponse.json({ error: "API acara sedang tidak tersedia." }, { status: 503 });
    }

    if (!event || !event.is_active) {
      return NextResponse.json({ error: "Acara tidak aktif." }, { status: 409 });
    }

    const [{ count: totalCount, error: totalError }, { count: recentCount, error: recentError }] =
      await Promise.all([
        supabase
          .from("photos")
          .select("id", { count: "exact", head: true })
          .eq("event_id", event.id)
          .eq("status", "ready"),
        supabase
          .from("photos")
          .select("id", { count: "exact", head: true })
          .eq("event_id", event.id)
          .gte("created_at", new Date(Date.now() - 60_000).toISOString()),
      ]);

    if (totalError || recentError) {
      console.error("Photo quota lookup failed:", (totalError ?? recentError)?.message);
      return NextResponse.json({ error: "API acara sedang tidak tersedia." }, { status: 503 });
    }

    if ((recentCount ?? 0) >= MAX_UPLOADS_PER_MINUTE) {
      return NextResponse.json(
        { error: "Terlalu banyak unggahan. Coba lagi sebentar." },
        { status: 429, headers: { "Retry-After": "30" } },
      );
    }

    if ((totalCount ?? 0) >= event.max_photos) {
      return NextResponse.json(
        { error: "Kuota foto acara sudah penuh." },
        { status: 409 },
      );
    }

    const slug = createPhotoSlug();
    const storagePath = `${event.id}/${slug}.jpg`;
    const { error: uploadError } = await supabase.storage
      .from("photos")
      .upload(storagePath, bytes, {
        contentType: "image/jpeg",
        cacheControl: "60",
        upsert: false,
      });

    if (uploadError) {
      console.error("Photo upload to storage failed:", uploadError.message);
      return NextResponse.json({ error: "Kolase belum dapat disimpan online." }, { status: 502 });
    }

    const completedAt = new Date();
    const expiresAt = new Date(
      completedAt.getTime() + event.retention_days * 24 * 60 * 60 * 1000,
    );
    const { error: insertError } = await supabase.from("photos").insert({
      event_id: event.id,
      slug,
      storage_path: storagePath,
      status: "ready",
      size_bytes: bytes.byteLength,
      created_at: completedAt.toISOString(),
      completed_at: completedAt.toISOString(),
      expires_at: expiresAt.toISOString(),
    });

    if (insertError) {
      console.error("Photo metadata insert failed:", insertError.message);
      const { error: cleanupError } = await supabase.storage.from("photos").remove([storagePath]);
      if (cleanupError) {
        console.error("Orphaned photo cleanup failed:", cleanupError.message);
      }
      return NextResponse.json({ error: "Kolase belum dapat disimpan online." }, { status: 502 });
    }

    return NextResponse.json(
      {
        status: "ready",
        downloadPath: `/api/photos/${slug}/download`,
        sharePath: `/api/photos/${slug}/share`,
        viewPath: `/p/${slug}`,
        expiresAt: expiresAt.toISOString(),
      },
      { status: 201 },
    );
  } catch (error) {
    console.error(
      "Photo upload failed:",
      error instanceof Error ? error.message : "Unknown error",
    );
    return NextResponse.json({ error: "API foto sedang tidak tersedia." }, { status: 503 });
  }
}
