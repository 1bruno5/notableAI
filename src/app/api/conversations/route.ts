import { NextResponse } from "next/server";
import { desc } from "drizzle-orm";
import { db } from "@/db";
import { conversations } from "@/db/schema";
import { DEFAULT_MODEL } from "@/lib/models";

export const dynamic = "force-dynamic";

export async function GET() {
  const rows = await db.select().from(conversations).orderBy(desc(conversations.createdAt));
  return NextResponse.json(rows);
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { model?: string; systemPrompt?: string };
  const [row] = await db
    .insert(conversations)
    .values({
      model: body.model?.trim() || DEFAULT_MODEL,
      systemPrompt: body.systemPrompt ?? "",
    })
    .returning();
  return NextResponse.json(row);
}
