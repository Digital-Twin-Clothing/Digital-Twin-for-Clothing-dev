import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { readObject } from "@/lib/storage";

export async function GET() {
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const [record] = await db.get(db.key(["AvatarPhotos", userId]));
  const path: unknown = record?.avatarGlbPath;
  if (typeof path !== "string") return NextResponse.json({ error: "Avatar is not ready" }, { status: 404 });

  try {
    const { data } = await readObject(path);
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": "model/gltf-binary",
        "Cache-Control": "private, max-age=300",
        "Content-Disposition": 'inline; filename="avatar.glb"',
      },
    });
  } catch (error) {
    console.error("Avatar model read failed:", error);
    return NextResponse.json({ error: "Could not load avatar model" }, { status: 500 });
  }
}
