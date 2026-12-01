import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { reconstructUserAvatar } from "@/lib/tryon";

export async function POST() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  // Building from photos (CameraHMR) can take minutes; the page waits for it.
  const state = await reconstructUserAvatar(userId, { timeoutMs: 15 * 60 * 1000 });
  if (!state) {
    return NextResponse.json(
      { error: "Upload all 4 avatar photos and your height first." },
      { status: 400 },
    );
  }
  if (state.avatarStatus === "error") {
    return NextResponse.json({ error: `We couldn't build your 3D model: ${state.error}` }, { status: 422 });
  }
  if (state.avatarStatus !== "ready") {
    return NextResponse.json(
      { error: "3D service could not reconstruct the avatar right now. Is tryon-service running on port 8000?" },
      { status: 503 },
    );
  }
  return NextResponse.json(state);
}
