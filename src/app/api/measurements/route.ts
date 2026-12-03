import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { parseMeasurements } from "@/lib/measurements";

/** Saves the signed-in user's body measurements (cm). */
export async function PUT(request: Request) {
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid measurements" }, { status: 400 });
  }
  const parsed = parseMeasurements(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  try {
    await db.save({
      key: db.key(["BodyProfile", userId]),
      data: { ...parsed.value, updatedAt: new Date() },
    });
    return NextResponse.json({ message: "Saved", measurements: parsed.value });
  } catch (error) {
    console.error("Measurements save error:", error);
    return NextResponse.json({ error: "Could not save measurements" }, { status: 500 });
  }
}
