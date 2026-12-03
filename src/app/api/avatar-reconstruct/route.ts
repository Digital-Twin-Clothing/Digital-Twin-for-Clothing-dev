import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { checkAvatarBuild, reconstructUserAvatar, type StoredAvatarState } from "@/lib/tryon";

function reply(state: StoredAvatarState) {
  if (state.avatarStatus === "error") {
    return NextResponse.json({ ...state, error: `We couldn't build your 3D model: ${state.error}` }, { status: 422 });
  }
  if (state.avatarStatus === "pending") {
    return NextResponse.json(
      { ...state, error: "The 3D service isn't reachable right now. Please try again later." },
      { status: 503 },
    );
  }
  return NextResponse.json(state); // "ready", or "building": poll GET until it's done
}

/** Starts (or restarts) building the signed-in user's 3D body from their uploaded photos. */
export async function POST() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const state = await reconstructUserAvatar(userId, { retry: true });
  if (!state) {
    return NextResponse.json({ error: "Upload all 4 avatar photos and your height first." }, { status: 400 });
  }
  return reply(state);
}

/** How the build is going: building, ready, or error. */
export async function GET() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  return reply(await checkAvatarBuild(userId));
}
