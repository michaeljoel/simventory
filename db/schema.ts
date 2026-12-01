import { relations } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

export const roleEnum = pgEnum("role", ["manager", "staff"]);

export const poStatusEnum = pgEnum("po_status", [
  "draft",
  "ordered",
  "received",
  "cancelled",
]);

export const movementReasonEnum = pgEnum("movement_reason", [
  "initial",
  "received",
  "adjustment",
]);

// Quantities can be fractional (2.5 kg), money has 2 decimal places.
// `mode: "number"` makes Drizzle return JS numbers instead of strings.
const quantity = (name: string) =>
  numeric(name, { precision: 12, scale: 3, mode: "number" });
const money = (name: string) =>
  numeric(name, { precision: 10, scale: 2, mode: "number" });

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

export const users = pgTable("users", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: roleEnum("role").notNull().default("staff"),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const categories = pgTable("categories", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  name: text("name").notNull().unique(),
});

export const suppliers = pgTable("suppliers", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  name: text("name").notNull(),
  contactName: text("contact_name"),
  phone: text("phone"),
  email: text("email"),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const items = pgTable(
  "items",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    name: text("name").notNull(),
    sku: text("sku").unique(),
    categoryId: integer("category_id").references(() => categories.id, {
      onDelete: "set null",
    }),
    supplierId: integer("supplier_id").references(() => suppliers.id, {
      onDelete: "set null",
    }),
    unit: text("unit").notNull(),
    quantityOnHand: quantity("quantity_on_hand").notNull().default(0),
    parLevel: quantity("par_level").notNull().default(0),
    costPerUnit: money("cost_per_unit").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("items_category_idx").on(t.categoryId),
    index("items_supplier_idx").on(t.supplierId),
  ],
);

export const purchaseOrders = pgTable(
  "purchase_orders",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    supplierId: integer("supplier_id")
      .notNull()
      .references(() => suppliers.id, { onDelete: "restrict" }),
    status: poStatusEnum("status").notNull().default("draft"),
    notes: text("notes"),
    createdBy: integer("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    orderedAt: timestamp("ordered_at", { withTimezone: true }),
    receivedAt: timestamp("received_at", { withTimezone: true }),
  },
  (t) => [index("purchase_orders_status_idx").on(t.status)],
);

export const purchaseOrderLines = pgTable(
  "purchase_order_lines",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    purchaseOrderId: integer("purchase_order_id")
      .notNull()
      .references(() => purchaseOrders.id, { onDelete: "cascade" }),
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "restrict" }),
    quantity: quantity("quantity").notNull(),
    unitCost: money("unit_cost").notNull(),
  },
  (t) => [index("po_lines_po_idx").on(t.purchaseOrderId)],
);

/** Audit trail: every change to an item's quantity writes one row here. */
export const stockMovements = pgTable(
  "stock_movements",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    change: quantity("change").notNull(),
    reason: movementReasonEnum("reason").notNull(),
    purchaseOrderId: integer("purchase_order_id").references(
      () => purchaseOrders.id,
      { onDelete: "set null" },
    ),
    userId: integer("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("stock_movements_item_idx").on(t.itemId),
    index("stock_movements_created_idx").on(t.createdAt),
  ],
);

// ---------------------------------------------------------------------------
// Relations (used by db.query.* for nested reads)
// ---------------------------------------------------------------------------

export const usersRelations = relations(users, ({ many }) => ({
  purchaseOrders: many(purchaseOrders),
  stockMovements: many(stockMovements),
}));

export const categoriesRelations = relations(categories, ({ many }) => ({
  items: many(items),
}));

export const suppliersRelations = relations(suppliers, ({ many }) => ({
  items: many(items),
  purchaseOrders: many(purchaseOrders),
}));

export const itemsRelations = relations(items, ({ one, many }) => ({
  category: one(categories, {
    fields: [items.categoryId],
    references: [categories.id],
  }),
  supplier: one(suppliers, {
    fields: [items.supplierId],
    references: [suppliers.id],
  }),
  stockMovements: many(stockMovements),
  purchaseOrderLines: many(purchaseOrderLines),
}));

export const purchaseOrdersRelations = relations(
  purchaseOrders,
  ({ one, many }) => ({
    supplier: one(suppliers, {
      fields: [purchaseOrders.supplierId],
      references: [suppliers.id],
    }),
    createdByUser: one(users, {
      fields: [purchaseOrders.createdBy],
      references: [users.id],
    }),
    lines: many(purchaseOrderLines),
  }),
);

export const purchaseOrderLinesRelations = relations(
  purchaseOrderLines,
  ({ one }) => ({
    purchaseOrder: one(purchaseOrders, {
      fields: [purchaseOrderLines.purchaseOrderId],
      references: [purchaseOrders.id],
    }),
    item: one(items, {
      fields: [purchaseOrderLines.itemId],
      references: [items.id],
    }),
  }),
);

export const stockMovementsRelations = relations(stockMovements, ({ one }) => ({
  item: one(items, { fields: [stockMovements.itemId], references: [items.id] }),
  user: one(users, { fields: [stockMovements.userId], references: [users.id] }),
  purchaseOrder: one(purchaseOrders, {
    fields: [stockMovements.purchaseOrderId],
    references: [purchaseOrders.id],
  }),
}));

export type Role = (typeof roleEnum.enumValues)[number];
export type PoStatus = (typeof poStatusEnum.enumValues)[number];
