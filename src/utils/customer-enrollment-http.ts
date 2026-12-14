import { createHmac } from "node:crypto";
import { NextResponse } from "next/server";

export function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

async function readLimitedBody(request: Request, maxBytes: number) {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/** Reads a small JSON body. Returns the values, or a ready-made error response. */
export async function readJsonValues(request: Request): Promise<{ values: Record<string, unknown> } | { error: NextResponse }> {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return { error: NextResponse.json({ error: "Send the form as JSON." }, { status: 415 }) };
  }
  let rawBody: string | null;
  try {
    rawBody = await readLimitedBody(request, 10_000);
  } catch {
    return { error: NextResponse.json({ error: "Send the form as JSON." }, { status: 400 }) };
  }
  if (rawBody === null) return { error: NextResponse.json({ error: "The form is too large." }, { status: 413 }) };
  let body: unknown;
  try { body = JSON.parse(rawBody); } catch { return { error: NextResponse.json({ error: "Send the form as JSON." }, { status: 400 }) }; }
  if (!body || typeof body !== "object") return { error: NextResponse.json({ error: "The form is invalid." }, { status: 400 }) };
  return { values: body as Record<string, unknown> };
}

export function getClientIp(request: Request) {
  const forwardedIp = request.headers.get("x-vercel-forwarded-for")
    ?? request.headers.get("cf-connecting-ip")
    ?? request.headers.get("x-real-ip")
    ?? request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  return forwardedIp || (process.env.NODE_ENV === "development" ? "127.0.0.1" : "");
}

export function hashIp(ip: string, secret: string) {
  return createHmac("sha256", secret).update(ip).digest("hex");
}
