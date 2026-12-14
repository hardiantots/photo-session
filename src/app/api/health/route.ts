import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

let cached: { at: number; body: string; status: number } | null = null;

export async function GET() {
  if (cached && Date.now() - cached.at < 30_000) {
    return new NextResponse(cached.body, {
      status: cached.status,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  const response = await check();
  cached = { at: Date.now(), body: await response.clone().text(), status: response.status };
  return response;
}

async function check() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const eventId = process.env.NEXT_PUBLIC_EVENT_ID;

  if (!url || !serviceRoleKey || !eventId) {
    return NextResponse.json(
      {
        status: "not_configured",
        database: "unavailable",
        event: "unavailable",
        storage: "unavailable",
      },
      { status: 503 },
    );
  }

  try {
    const supabase = createSupabaseAdminClient();
    const { data: event, error } = await supabase
      .from("events")
      .select("id,is_active")
      .eq("id", eventId)
      .maybeSingle();

    if (error) {
      console.error("Supabase health check failed:", error.message);
      return NextResponse.json(
        {
          status: "unavailable",
          database: "unavailable",
          event: "unavailable",
          storage: "unavailable",
        },
        { status: 503 },
      );
    }

    if (!event?.is_active) {
      return NextResponse.json(
        {
          status: "unavailable",
          database: "connected",
          event: "unavailable",
          storage: "unavailable",
        },
        { status: 503 },
      );
    }

    const { error: storageError } = await supabase.storage.getBucket("photos");
    if (storageError) {
      console.error("Supabase storage health check failed:", storageError.message);
      return NextResponse.json(
        {
          status: "unavailable",
          database: "connected",
          event: "active",
          storage: "unavailable",
        },
        { status: 503 },
      );
    }

    return NextResponse.json({
      status: "ok",
      database: "connected",
      event: "active",
      storage: "ready",
    });
  } catch (error) {
    console.error(
      "Supabase health check failed:",
      error instanceof Error ? error.message : "Unknown error",
    );
    return NextResponse.json(
      {
        status: "not_configured",
        database: "unavailable",
        event: "unavailable",
        storage: "unavailable",
      },
      { status: 503 },
    );
  }
}
