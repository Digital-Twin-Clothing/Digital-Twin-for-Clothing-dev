import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { deleteObject } from "@/lib/storage";
import { deleteUserAvatarMesh } from "@/lib/tryon";
import { deleteUserByEmail } from "@/lib/users";

/** Permanently deletes the signed-in user's account, photos, and 3D avatar data. */
export async function DELETE() {
  const session = await auth();
  const userId = session?.user?.id;
  const email = session?.user?.email;
  if (!userId || !email) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  const key = db.key(["AvatarPhotos", userId]);
  const [record] = await db.get(key);
  const photoUrls = Object.values((record?.photos ?? {}) as Record<string, string>).filter(Boolean);

  await Promise.all(photoUrls.map((url) => deleteObject(url)));
  await db.delete(key);
  await db.delete(db.key(["BodyProfile", userId]));
  await deleteUserAvatarMesh(userId);
  await deleteUserByEmail(email);

  return NextResponse.json({ deleted: true });
}
