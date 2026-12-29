import { getCurrentUser } from "@/lib/profile-store";
const states = ["open", "reviewing", "resolved", "dismissed"];
const reply = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
async function handle(request: Request) {
  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return reply({ error: "Sign in required" }, 401);
  try {
    const admin = await getCurrentUser(token);
    const ids = (process.env.POPSCORE_ADMIN_USER_IDS ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean);
    if (!admin || !ids.includes(admin.id))
      return reply({ error: "Forbidden" }, 403);
    const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!base || !key) return reply({ error: "Queue unavailable" }, 503);
    const url = new URL("/rest/v1/member_requests", base);
    const headers: Record<string, string> = {
      apikey: key,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    };
    if (!key.startsWith("sb_secret_")) headers.Authorization = "Bearer " + key;
    let body: string | undefined;
    if (request.method === "PATCH") {
      const input = await request.json().catch(() => null);
      if (
        !input ||
        typeof input.id !== "string" ||
        !/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(input.id) ||
        !states.includes(input.from) ||
        !states.includes(input.status)
      )
        return reply({ error: "Invalid update" }, 400);
      url.searchParams.set("id", "eq." + input.id);
      url.searchParams.set("status", "eq." + input.from);
      body = JSON.stringify({ status: input.status });
    } else {
      const status = new URL(request.url).searchParams.get("status") ?? "open";
      if (!states.includes(status))
        return reply({ error: "Unknown status" }, 400);
      url.searchParams.set("status", "eq." + status);
      url.searchParams.set("order", "created_at.asc,id.asc");
      url.searchParams.set("limit", "50");
    }
    url.searchParams.set(
      "select",
      "id,owner_id,kind,subject,status,created_at",
    );
    const response = await fetch(url, {
      headers,
      method: request.method,
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return reply({ error: "Queue unavailable" }, 503);
    const rows = await response.json();
    return body && !rows.length
      ? reply({ error: "Already changed. Refresh the queue." }, 409)
      : reply(rows);
  } catch {
    return reply({ error: "Queue unavailable" }, 503);
  }
}
export const GET = handle;
export const PATCH = handle;
