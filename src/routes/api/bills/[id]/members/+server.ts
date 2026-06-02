import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '$lib/db';
import { members } from '$lib/db/schema';
import { and, eq } from 'drizzle-orm';

export const POST: RequestHandler = async ({ params, request }) => {
  try {
    const billId = params.id;
    const { displayName, lineUserId } = await request.json();

    if (!billId || !displayName) {
      return json({ error: 'Missing required fields' }, { status: 400 });
    }

    const userId = lineUserId || `mock_${Math.random().toString(36).substring(2, 9)}`;

    // Check if member already exists in this bill by name or lineUserId
    const [existingMember] = await db.select()
      .from(members)
      .where(
        and(
          eq(members.billId, billId),
          eq(members.displayName, displayName)
        )
      );

    if (existingMember) {
      return json({ member: existingMember });
    }

    // Insert new member
    const [newMember] = await db.insert(members).values({
      billId,
      lineUserId: userId,
      displayName,
      isPaid: false,
    }).returning();

    return json({ member: newMember });

  } catch (error: any) {
    console.error('Error adding member:', error);
    return json({ error: error.message || 'Failed to add member' }, { status: 500 });
  }
};
