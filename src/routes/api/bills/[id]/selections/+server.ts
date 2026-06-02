import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '$lib/db';
import { menuItemMembers } from '$lib/db/schema';
import { eq } from 'drizzle-orm';

export const POST: RequestHandler = async ({ params, request }) => {
  try {
    const billId = params.id; // not strictly needed for the query but good for path matching
    const { memberId, selectedItemIds } = await request.json();

    if (!billId || !memberId || !Array.isArray(selectedItemIds)) {
      return json({ error: 'Missing required fields' }, { status: 400 });
    }

    // 1. Delete existing selections for this member
    await db.delete(menuItemMembers).where(eq(menuItemMembers.memberId, memberId));

    // 2. Insert new selections
    if (selectedItemIds.length > 0) {
      const values = selectedItemIds.map(itemId => ({
        menuItemId: itemId,
        memberId: memberId
      }));
      await db.insert(menuItemMembers).values(values);
    }

    return json({ success: true });

  } catch (error: any) {
    console.error('Error updating selections:', error);
    return json({ error: error.message || 'Failed to update selections' }, { status: 500 });
  }
};
