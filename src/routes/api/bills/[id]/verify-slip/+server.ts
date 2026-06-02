import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '$lib/db';
import { members } from '$lib/db/schema';
import { and, eq } from 'drizzle-orm';

export const POST: RequestHandler = async ({ params, request }) => {
  try {
    const billId = params.id;
    const { memberId } = await request.json();

    if (!billId || !memberId) {
      return json({ error: 'Missing required fields' }, { status: 400 });
    }

    // Update member's status to isPaid = true
    await db.update(members)
      .set({ isPaid: true })
      .where(and(eq(members.id, memberId), eq(members.billId, billId)));

    return json({ success: true });

  } catch (error: any) {
    console.error('Error verifying slip:', error);
    return json({ error: error.message || 'Failed to update payment status' }, { status: 500 });
  }
};
