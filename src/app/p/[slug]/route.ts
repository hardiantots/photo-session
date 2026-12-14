import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const PHOTO_SLUG_PATTERN = /^[0-9A-Za-z]{22}$/;
const VIEW_URL_SECONDS = 600;

function page(message: string, status: number) {
  const html = `<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Foto</title><body style="font-family:system-ui;padding:2rem;text-align:center"><p>${message}</p></body></html>`;
  return new NextResponse(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

// Permanent, QR-friendly link: always mints a fresh short-lived signed URL.
export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  if (!PHOTO_SLUG_PATTERN.test(slug)) return page("Foto tidak ditemukan.", 404);

  try {
    const supabase = createSupabaseAdminClient();
    const { data: photo, error } = await supabase
      .from("photos")
      .select("storage_path,status,expires_at")
      .eq("slug", slug)
      .maybeSingle();

    if (error) {
      console.error("Photo view lookup failed:", error.message);
      return page("Foto sedang tidak tersedia. Coba lagi nanti.", 503);
    }
    if (!photo) return page("Foto tidak ditemukan.", 404);
    if (photo.status !== "ready" || Date.parse(photo.expires_at) <= Date.now()) {
      return page("Masa unduh foto telah berakhir.", 410);
    }

    const { data: signed, error: signedError } = await supabase.storage
      .from("photos")
      .createSignedUrl(photo.storage_path, VIEW_URL_SECONDS);
    if (signedError || !signed) {
      console.error("Photo view signed URL failed:", signedError?.message);
      return page("Foto sedang tidak tersedia. Coba lagi nanti.", 503);
    }

    return NextResponse.redirect(signed.signedUrl, {
      status: 302,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Photo view failed:", error instanceof Error ? error.message : "Unknown error");
    return page("Foto sedang tidak tersedia. Coba lagi nanti.", 503);
  }
}
