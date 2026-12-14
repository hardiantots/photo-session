import { NextResponse } from "next/server";
import {
  KIOSK_COOKIE,
  KIOSK_SESSION_SECONDS,
  createKioskToken,
  isKioskAuthEnabled,
  isKioskRequest,
  verifyPin,
} from "@/lib/auth/kiosk";
import { isSameOrigin } from "@/lib/http/same-origin";

const MAX_FAILURES = 5;
const WINDOW_MS = 10 * 60 * 1000;
// Best-effort per-instance throttle; scrypt cost also slows brute force.
const failures = new Map<string, { count: number; resetAt: number }>();

function clientKey(request: Request) {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

export async function GET(request: Request) {
  return NextResponse.json(
    { authenticated: isKioskRequest(request) },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  if (!isKioskAuthEnabled()) {
    return NextResponse.json({ authenticated: true });
  }

  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Permintaan tidak diizinkan." }, { status: 403 });
  }

  const key = clientKey(request);
  const now = Date.now();
  const record = failures.get(key);
  if (record && record.resetAt > now && record.count >= MAX_FAILURES) {
    return NextResponse.json(
      { error: "Terlalu banyak percobaan. Coba lagi beberapa menit lagi." },
      { status: 429 },
    );
  }

  let pin = "";
  try {
    const body: unknown = await request.json();
    if (typeof body === "object" && body !== null && "pin" in body && typeof body.pin === "string") {
      pin = body.pin;
    }
  } catch {
    return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 400 });
  }

  if (!process.env.KIOSK_PIN_HASH || !process.env.SESSION_SECRET) {
    return NextResponse.json({ error: "Kiosk belum dikonfigurasi." }, { status: 503 });
  }

  if (!verifyPin(pin, process.env.KIOSK_PIN_HASH)) {
    const current = record && record.resetAt > now ? record : { count: 0, resetAt: now + WINDOW_MS };
    current.count += 1;
    failures.set(key, current);
    return NextResponse.json({ error: "PIN salah." }, { status: 401 });
  }

  failures.delete(key);
  const response = NextResponse.json({ authenticated: true });
  response.cookies.set(KIOSK_COOKIE, createKioskToken(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: KIOSK_SESSION_SECONDS,
  });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
