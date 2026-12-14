import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 60;

const BATCH = 100;

// Daily job (Vercel Cron): removes expired photos + orphaned objects, and
// doubles as a keep-alive so the free Supabase project is not paused.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const supabase = createSupabaseAdminClient();
    let deleted = 0;

    for (let round = 0; round < 20; round += 1) {
      const { data: expired, error } = await supabase
        .from("photos")
        .select("id,storage_path")
        .lte("expires_at", new Date().toISOString())
        .limit(BATCH);
      if (error) throw new Error(error.message);
      if (!expired || expired.length === 0) break;

      const { error: removeError } = await supabase.storage
        .from("photos")
        .remove(expired.map((photo) => photo.storage_path));
      if (removeError) throw new Error(removeError.message);

      const { error: deleteError } = await supabase
        .from("photos")
        .delete()
        .in("id", expired.map((photo) => photo.id));
      if (deleteError) throw new Error(deleteError.message);

      deleted += expired.length;
      if (expired.length < BATCH) break;
    }

    // Orphans: objects older than 1 hour that have no metadata row.
    let orphans = 0;
    const eventId = process.env.NEXT_PUBLIC_EVENT_ID;
    if (eventId) {
      const { data: objects } = await supabase.storage
        .from("photos")
        .list(eventId, { limit: 1000, sortBy: { column: "created_at", order: "asc" } });
      const cutoff = Date.now() - 60 * 60 * 1000;
      const candidates = (objects ?? []).filter(
        (object) => object.created_at && Date.parse(object.created_at) < cutoff,
      );
      if (candidates.length > 0) {
        const paths = candidates.map((object) => `${eventId}/${object.name}`);
        const { data: known } = await supabase
          .from("photos")
          .select("storage_path")
          .in("storage_path", paths);
        const knownPaths = new Set((known ?? []).map((row) => row.storage_path));
        const orphanPaths = paths.filter((path) => !knownPaths.has(path));
        if (orphanPaths.length > 0) {
          const { error: orphanError } = await supabase.storage.from("photos").remove(orphanPaths);
          if (!orphanError) orphans = orphanPaths.length;
        }
      }
    }

    return NextResponse.json({ status: "ok", deleted, orphans });
  } catch (error) {
    console.error("Cleanup failed:", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json({ status: "error" }, { status: 500 });
  }
}
