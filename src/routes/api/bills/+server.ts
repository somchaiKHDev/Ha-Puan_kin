import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '$lib/db';
import { bills, members, menuItems, menuItemMembers } from '$lib/db/schema';

export const POST: RequestHandler = async ({ request }) => {
  try {
    const { hostUserId, hostDisplayName, hostPromptpay, title, items, members: clientMembers } = await request.json();

    if (!hostUserId || !hostPromptpay || !items || !Array.isArray(items)) {
      return json({ error: 'Missing required fields' }, { status: 400 });
    }

    // 1. Create the bill
    const [newBill] = await db.insert(bills).values({
      hostUserId,
      hostPromptpay,
      title: title || 'บิลค่าอาหาร',
      status: 'active',
    }).returning();

    // 2. Add the host as the first member
    const [hostMember] = await db.insert(members).values({
      billId: newBill.id,
      lineUserId: hostUserId,
      displayName: hostDisplayName || 'Host',
      isPaid: false,
    }).returning();

    // Map client-side member IDs to server database member IDs
    const memberIdMap: Record<string, string> = {
      'host': hostMember.id
    };

    // 2.1 Add other mock/LINE group members if provided
    if (clientMembers && Array.isArray(clientMembers)) {
      for (const m of clientMembers) {
        if (m.id === 'host') continue;
        const [insertedMember] = await db.insert(members).values({
          billId: newBill.id,
          lineUserId: m.lineUserId || `mock_${Math.random().toString(36).substring(2, 9)}`,
          displayName: m.name || m.displayName || 'Unknown',
          isPaid: false,
        }).returning();
        memberIdMap[m.id] = insertedMember.id;
      }
    }

    // 3. Add the menu items and their selections
    const insertedItems = [];
    for (const item of items) {
      const [insertedItem] = await db.insert(menuItems).values({
        billId: newBill.id,
        name: item.name,
        price: Number(item.price),
        quantity: Number(item.quantity) || 1,
      }).returning();

      // Insert member selections for this item if any
      const sharedByDbIds: string[] = [];
      if (item.sharedBy && Array.isArray(item.sharedBy)) {
        const selectionValues = (item.sharedBy as string[])
          .map((clientId: string) => memberIdMap[clientId])
          .filter((dbId: string | undefined): dbId is string => !!dbId);

        if (selectionValues.length > 0) {
          const insertValues = selectionValues.map((dbId: string) => ({
            menuItemId: insertedItem.id,
            memberId: dbId
          }));
          await db.insert(menuItemMembers).values(insertValues);
          sharedByDbIds.push(...selectionValues);
        }
      }

      insertedItems.push({
        ...insertedItem,
        sharedBy: sharedByDbIds
      });
    }

    return json({
      billId: newBill.id,
      hostMemberId: hostMember.id,
      items: insertedItems
    });

  } catch (error: any) {
    console.error('Error creating bill:', error);
    return json({ error: error.message || 'Failed to create bill' }, { status: 500 });
  }
};
