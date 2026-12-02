import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/db";
import { conversations } from "@/db/schema";
import { DEFAULT_MODEL } from "@/lib/models";

export const dynamic = "force-dynamic";

export async function GET() {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const rows = await db.select().from(conversations)
    .where(eq(conversations.userId, userId))
    .orderBy(desc(conversations.createdAt));
  return NextResponse.json(rows);
}

export async function POST(req: Request) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as { model?: string; systemPrompt?: string };
  const [row] = await db.insert(conversations).values({
    userId,
    model: body.model?.trim() || DEFAULT_MODEL,
    systemPrompt: body.systemPrompt ?? "",
  }).returning();
  return NextResponse.json(row);
}