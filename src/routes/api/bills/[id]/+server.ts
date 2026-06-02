import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '$lib/db';
import { bills, members, menuItems, menuItemMembers } from '$lib/db/schema';
import { eq } from 'drizzle-orm';

export const GET: RequestHandler = async ({ params }) => {
  try {
    const billId = params.id;
    if (!billId) {
      return json({ error: 'Bill ID is required' }, { status: 400 });
    }

    // 1. Get the bill
    const [bill] = await db.select().from(bills).where(eq(bills.id, billId));
    if (!bill) {
      return json({ error: 'Bill not found' }, { status: 404 });
    }

    // 2. Get members
    const allMembers = await db.select().from(members).where(eq(members.billId, billId));

    // 3. Get menu items
    const allMenuItems = await db.select().from(menuItems).where(eq(menuItems.billId, billId));

    // 4. Get item selections (who is sharing what)
    const itemsWithShares = [];
    for (const item of allMenuItems) {
      const selections = await db.select()
        .from(menuItemMembers)
        .where(eq(menuItemMembers.menuItemId, item.id));
      
      itemsWithShares.push({
        ...item,
        sharedBy: selections.map(s => s.memberId) // Array of member IDs
      });
    }

    return json({
      bill,
      members: allMembers,
      items: itemsWithShares
    });

  } catch (error: any) {
    console.error('Error fetching bill:', error);
    return json({ error: error.message || 'Failed to fetch bill' }, { status: 500 });
  }
};
