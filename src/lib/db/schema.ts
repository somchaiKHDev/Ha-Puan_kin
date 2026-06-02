import { pgTable, uuid, varchar, boolean, timestamp, integer, real, primaryKey } from 'drizzle-orm/pg-core';

export const bills = pgTable('bills', {
  id: uuid('id').primaryKey().defaultRandom(),
  hostUserId: varchar('host_user_id').notNull(),
  hostPromptpay: varchar('host_promptpay').notNull(),
  title: varchar('title'),
  receiptImageUrl: varchar('receipt_image_url'),
  status: varchar('status').default('active'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const members = pgTable('members', {
  id: uuid('id').primaryKey().defaultRandom(),
  billId: uuid('bill_id').references(() => bills.id).notNull(),
  lineUserId: varchar('line_user_id').notNull(),
  displayName: varchar('display_name').notNull(),
  isPaid: boolean('is_paid').default(false),
  slipImageUrl: varchar('slip_image_url'),
  slipRefNo: varchar('slip_ref_no'),
});

export const menuItems = pgTable('menu_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  billId: uuid('bill_id').references(() => bills.id).notNull(),
  name: varchar('name').notNull(),
  price: real('price').notNull(),
  quantity: integer('quantity').notNull().default(1),
});

export const menuItemMembers = pgTable('menu_item_members', {
  menuItemId: uuid('menu_item_id').references(() => menuItems.id).notNull(),
  memberId: uuid('member_id').references(() => members.id).notNull(),
}, (t) => [
  primaryKey({ columns: [t.menuItemId, t.memberId] })
]);
