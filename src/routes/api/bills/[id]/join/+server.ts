import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '$lib/db';
import { members } from '$lib/db/schema';
import { and, eq } from 'drizzle-orm';

export const POST: RequestHandler = async ({ params, request }) => {
  try {
    const billId = params.id;
    const { lineUserId, displayName } = await request.json();

    if (!billId || !lineUserId || !displayName) {
      return json({ error: 'Missing required fields' }, { status: 400 });
    }

    // Check if member already joined
    const [existingMember] = await db.select()
      .from(members)
      .where(and(eq(members.billId, billId), eq(members.lineUserId, lineUserId)));

    if (existingMember) {
      return json({ member: existingMember });
    }

    // Insert new member
    const [newMember] = await db.insert(members).values({
      billId,
      lineUserId,
      displayName,
      isPaid: false,
    }).returning();

    return json({ member: newMember });

  } catch (error: any) {
    console.error('Error joining bill:', error);
    return json({ error: error.message || 'Failed to join bill' }, { status: 500 });
  }
};
