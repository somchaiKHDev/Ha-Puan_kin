import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '$lib/db';
import { menuItems, menuItemMembers } from '$lib/db/schema';
import { eq } from 'drizzle-orm';

export const DELETE: RequestHandler = async ({ params }) => {
  try {
    const { itemId } = params;

    if (!itemId) {
      return json({ error: 'Missing itemId' }, { status: 400 });
    }

    // Delete associated member selections first to avoid foreign key constraints
    await db.delete(menuItemMembers).where(eq(menuItemMembers.menuItemId, itemId));

    // Delete the menu item
    await db.delete(menuItems).where(eq(menuItems.id, itemId));

    return json({ success: true });
  } catch (error: any) {
    console.error('Error deleting item:', error);
    return json({ error: error.message || 'Failed to delete item' }, { status: 500 });
  }
};
