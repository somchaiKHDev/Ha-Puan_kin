import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '$lib/db';
import { bills } from '$lib/db/schema';
import { eq } from 'drizzle-orm';

export const POST: RequestHandler = async ({ params }) => {
  try {
    const billId = params.id;
    if (!billId) {
      return json({ error: 'Bill ID is required' }, { status: 400 });
    }

    await db.update(bills).set({ status: 'closed' }).where(eq(bills.id, billId));

    return json({ success: true });
  } catch (error: any) {
    console.error('Error closing bill:', error);
    return json({ error: error.message || 'Failed to close bill' }, { status: 500 });
  }
};
