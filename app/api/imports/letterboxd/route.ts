import {
  fingerprint,
  MAX_ZIP_BYTES,
  readLetterboxdZip,
} from "@/lib/imports/letterboxd";
import {
  ImportError,
  importFailure,
  importRest,
  importRpc,
  importUser,
  matchImportBatch,
  ownedImport,
  type ImportSession,
} from "@/lib/imports/server";

export const runtime = "nodejs";
export const maxDuration = 120;

async function boundedBody(request: Request, limit: number) {
  const reader = request.body?.getReader();
  if (!reader) throw new ImportError("Choose your Letterboxd export ZIP.");
  const chunks: Buffer[] = [];
  let bytes = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > limit) {
      await reader.cancel();
      throw new ImportError(
        limit === MAX_ZIP_BYTES
          ? "Choose a ZIP smaller than 4 MB."
          : "Invalid import request.",
      );
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

export async function GET(request: Request) {
  try {
    const user = await importUser(request);
    const id = new URL(request.url).searchParams.get("id");
    if (id) return Response.json(await ownedImport(id, user));
    const sessions = await importRest<ImportSession[]>(
      `movie_imports?user_id=eq.${user}&select=*&order=started_at.desc&limit=1`,
    );
    return Response.json(sessions[0] ?? null);
  } catch (error) {
    return importFailure(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await importUser(request);
    if (request.headers.get("content-type")?.startsWith("application/zip")) {
      const zip = await boundedBody(request, MAX_ZIP_BYTES);
      let parsed;
      try {
        parsed = await readLetterboxdZip(zip);
      } catch (error) {
        throw new ImportError(
          error instanceof Error ? error.message : "Invalid Letterboxd export.",
        );
      }
      const id = await importRpc<string>("create_movie_import", {
        p_user: user,
        p_hash: fingerprint(zip),
        p_summary: parsed.summary,
        p_records: parsed.records,
      });
      return Response.json(await ownedImport(id, user));
    }
    const text = (await boundedBody(request, 200)).toString("utf8");
    let body: { id: string; action: string };
    try {
      body = JSON.parse(text);
    } catch {
      throw new ImportError("Invalid import request.");
    }
    if (!body || typeof body.id !== "string" || typeof body.action !== "string")
      throw new ImportError("Invalid import request.");
    const session = await ownedImport(body.id, user);
    if (body.action === "match") await matchImportBatch(session);
    else if (body.action === "commit") {
      if (session.status === "matching")
        throw new ImportError(
          "Wait for your movie matching preview before confirming the import.",
          409,
        );
      await importRpc("commit_movie_import_batch", {
        p_import: session.id,
        p_user: user,
      });
    } else throw new ImportError("Invalid import action.");
    return Response.json(await ownedImport(session.id, user));
  } catch (error) {
    return importFailure(error);
  }
}
