import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { reconstructUserAvatar } from "@/lib/tryon";

export async function POST() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const state = await reconstructUserAvatar(userId);
  if (!state) {
    return NextResponse.json(
      { error: "Upload all 4 avatar photos and your height first." },
      { status: 400 },
    );
  }
  if (state.avatarStatus !== "ready") {
    return NextResponse.json(
      { error: "3D service could not reconstruct the avatar right now. Is tryon-service running on port 8000?" },
      { status: 503 },
    );
  }
  return NextResponse.json(state);
}
