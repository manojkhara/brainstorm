import { call, getUser } from "@/lib/db";

/** Sends an image only to people who may see the question it belongs to. */
export async function GET(_: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const file =
    /^[0-9a-f]{16}\.[a-z]{3,4}$/.test(name) && (await getUser())
      ? await call<{ mime: string; data: string } | null>("get_asset", { p_name: name })
      : null;
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(file.data, "base64"), {
    headers: {
      "Content-Type": file.mime,
      "Cache-Control": "private, max-age=300",
      // An SVG opened directly must not be able to run scripts.
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
