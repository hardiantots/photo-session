import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const PHOTO_SLUG_PATTERN = /^[0-9A-Za-z]{22}$/;
const SIGNED_URL_SECONDS = 300;

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  if (!PHOTO_SLUG_PATTERN.test(slug)) {
    return NextResponse.json({ error: "Kolase tidak ditemukan." }, { status: 404 });
  }

  try {
    const supabase = createSupabaseAdminClient();
    const { data: photo, error: photoError } = await supabase
      .from("photos")
      .select("storage_path,status,expires_at")
      .eq("slug", slug)
      .maybeSingle();

    if (photoError) {
      console.error("Photo download lookup failed:", photoError.message);
      return NextResponse.json({ error: "API foto sedang tidak tersedia." }, { status: 503 });
    }

    if (!photo) {
      return NextResponse.json({ error: "Kolase tidak ditemukan." }, { status: 404 });
    }

    if (photo.status !== "ready" || Date.parse(photo.expires_at) <= Date.now()) {
      return NextResponse.json({ error: "Masa unduh kolase telah berakhir." }, { status: 410 });
    }

    const { data: signedUrl, error: signedUrlError } = await supabase.storage
      .from("photos")
      .createSignedUrl(photo.storage_path, SIGNED_URL_SECONDS, {
        download: "photobooth-ppgt-natal-2026.jpg",
      });

    if (signedUrlError) {
      console.error("Signed photo download URL failed:", signedUrlError.message);
      return NextResponse.json({ error: "Unduhan online sedang tidak tersedia." }, { status: 503 });
    }

    return NextResponse.redirect(signedUrl.signedUrl, {
      status: 302,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error(
      "Photo download failed:",
      error instanceof Error ? error.message : "Unknown error",
    );
    return NextResponse.json({ error: "API unduhan sedang tidak tersedia." }, { status: 503 });
  }
}
