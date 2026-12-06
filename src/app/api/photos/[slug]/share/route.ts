import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const PHOTO_SLUG_PATTERN = /^[0-9A-Za-z]{22}$/;
const QR_URL_SECONDS = 600;

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  if (!PHOTO_SLUG_PATTERN.test(slug)) {
    return NextResponse.json({ error: "Foto tidak ditemukan." }, { status: 404 });
  }

  try {
    const supabase = createSupabaseAdminClient();
    const { data: photo, error: photoError } = await supabase
      .from("photos")
      .select("storage_path,status,expires_at")
      .eq("slug", slug)
      .maybeSingle();

    if (photoError) {
      console.error("Photo share lookup failed:", photoError.message);
      return NextResponse.json({ error: "Tautan foto sedang tidak tersedia." }, { status: 503 });
    }

    if (!photo) {
      return NextResponse.json({ error: "Foto tidak ditemukan." }, { status: 404 });
    }

    if (photo.status !== "ready" || Date.parse(photo.expires_at) <= Date.now()) {
      return NextResponse.json({ error: "Masa unduh foto telah berakhir." }, { status: 410 });
    }

    const { data: signedUrl, error: signedUrlError } = await supabase.storage
      .from("photos")
      .createSignedUrl(photo.storage_path, QR_URL_SECONDS);

    if (signedUrlError) {
      console.error("QR signed URL creation failed:", signedUrlError.message);
      return NextResponse.json({ error: "Kode QR belum dapat dibuat." }, { status: 503 });
    }

    return NextResponse.json(
      {
        url: signedUrl.signedUrl,
        expiresAt: new Date(Date.now() + QR_URL_SECONDS * 1000).toISOString(),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error(
      "Photo share URL failed:",
      error instanceof Error ? error.message : "Unknown error",
    );
    return NextResponse.json({ error: "Kode QR belum dapat dibuat." }, { status: 503 });
  }
}
