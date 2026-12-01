import "server-only";
import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  lte,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { db } from "@/db";
import {
  categories,
  items,
  type PoStatus,
  purchaseOrderLines,
  purchaseOrders,
  stockMovements,
  suppliers,
  users,
} from "@/db/schema";
import { getCurrentUser } from "./dal";

/*
 * All reads go through here. Each function checks for a logged-in user first
 * (via the DAL), so no page can read data without a valid session.
 * Data is read fresh on every request (no `use cache`): inventory numbers
 * change all the time and several people use the app at once.
 */

const isLow = lte(items.quantityOnHand, items.parLevel);

// --- Dashboard --------------------------------------------------------------

export async function getDashboardStats() {
  await getCurrentUser();
  const [itemStats] = await db
    .select({
      totalItems: count(),
      lowStock: sql<number>`count(*) filter (where ${isLow})`.mapWith(Number),
      outOfStock:
        sql<number>`count(*) filter (where ${items.quantityOnHand} <= 0)`.mapWith(
          Number,
        ),
      stockValue:
        sql<number>`coalesce(sum(${items.quantityOnHand} * ${items.costPerUnit}), 0)`.mapWith(
          Number,
        ),
    })
    .from(items);
  const [poStats] = await db
    .select({ openOrders: count() })
    .from(purchaseOrders)
    .where(inArray(purchaseOrders.status, ["draft", "ordered"]));
  return { ...itemStats, openOrders: poStats.openOrders };
}

export async function getLowStockItems(limit = 8) {
  await getCurrentUser();
  return db
    .select({
      id: items.id,
      name: items.name,
      unit: items.unit,
      quantityOnHand: items.quantityOnHand,
      parLevel: items.parLevel,
      supplierName: suppliers.name,
    })
    .from(items)
    .leftJoin(suppliers, eq(items.supplierId, suppliers.id))
    .where(isLow)
    .orderBy(
      // Most urgent first: lowest fraction of par remaining.
      sql`${items.quantityOnHand} / nullif(${items.parLevel}, 0) asc nulls last`,
      asc(items.name),
    )
    .limit(limit);
}

export async function getRecentMovements(limit = 8) {
  await getCurrentUser();
  return db
    .select({
      id: stockMovements.id,
      change: stockMovements.change,
      reason: stockMovements.reason,
      note: stockMovements.note,
      createdAt: stockMovements.createdAt,
      itemId: items.id,
      itemName: items.name,
      unit: items.unit,
      userName: users.name,
    })
    .from(stockMovements)
    .innerJoin(items, eq(stockMovements.itemId, items.id))
    .leftJoin(users, eq(stockMovements.userId, users.id))
    .orderBy(desc(stockMovements.createdAt), desc(stockMovements.id))
    .limit(limit);
}

// --- Inventory --------------------------------------------------------------

export type InventoryFilter = {
  q?: string;
  categoryId?: number;
  lowOnly?: boolean;
};

export async function getItems(filter: InventoryFilter = {}) {
  await getCurrentUser();
  const conditions: SQL[] = [];
  if (filter.q) {
    const term = `%${filter.q}%`;
    const match = or(ilike(items.name, term), ilike(items.sku, term));
    if (match) conditions.push(match);
  }
  if (filter.categoryId)
    conditions.push(eq(items.categoryId, filter.categoryId));
  if (filter.lowOnly) conditions.push(isLow);

  return db
    .select({
      id: items.id,
      name: items.name,
      sku: items.sku,
      unit: items.unit,
      quantityOnHand: items.quantityOnHand,
      parLevel: items.parLevel,
      costPerUnit: items.costPerUnit,
      categoryId: items.categoryId,
      supplierId: items.supplierId,
      categoryName: categories.name,
      supplierName: suppliers.name,
    })
    .from(items)
    .leftJoin(categories, eq(items.categoryId, categories.id))
    .leftJoin(suppliers, eq(items.supplierId, suppliers.id))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(asc(items.name));
}

export type InventoryRow = Awaited<ReturnType<typeof getItems>>[number];

export async function getItem(id: number) {
  await getCurrentUser();
  return db.query.items.findFirst({
    where: eq(items.id, id),
    with: {
      category: true,
      supplier: true,
      stockMovements: {
        orderBy: [desc(stockMovements.createdAt), desc(stockMovements.id)],
        limit: 50,
        with: { user: { columns: { name: true } } },
      },
    },
  });
}

export async function getCategories() {
  await getCurrentUser();
  return db
    .select({ id: categories.id, name: categories.name })
    .from(categories)
    .orderBy(asc(categories.name));
}

// --- Suppliers --------------------------------------------------------------

export async function getSuppliers() {
  await getCurrentUser();
  return db
    .select({
      id: suppliers.id,
      name: suppliers.name,
      contactName: suppliers.contactName,
      phone: suppliers.phone,
      email: suppliers.email,
      notes: suppliers.notes,
      itemCount:
        sql<number>`(select count(*) from ${items} where ${items.supplierId} = ${suppliers.id})`.mapWith(
          Number,
        ),
    })
    .from(suppliers)
    .orderBy(asc(suppliers.name));
}

export type SupplierRow = Awaited<ReturnType<typeof getSuppliers>>[number];

export async function getSupplierOptions() {
  await getCurrentUser();
  return db
    .select({ id: suppliers.id, name: suppliers.name })
    .from(suppliers)
    .orderBy(asc(suppliers.name));
}

// --- Purchase orders --------------------------------------------------------

export async function getPurchaseOrders(status?: PoStatus) {
  await getCurrentUser();
  return db
    .select({
      id: purchaseOrders.id,
      status: purchaseOrders.status,
      createdAt: purchaseOrders.createdAt,
      orderedAt: purchaseOrders.orderedAt,
      receivedAt: purchaseOrders.receivedAt,
      supplierName: suppliers.name,
      lineCount:
        sql<number>`(select count(*) from ${purchaseOrderLines} where ${purchaseOrderLines.purchaseOrderId} = ${purchaseOrders.id})`.mapWith(
          Number,
        ),
      total:
        sql<number>`(select coalesce(sum(${purchaseOrderLines.quantity} * ${purchaseOrderLines.unitCost}), 0) from ${purchaseOrderLines} where ${purchaseOrderLines.purchaseOrderId} = ${purchaseOrders.id})`.mapWith(
          Number,
        ),
    })
    .from(purchaseOrders)
    .innerJoin(suppliers, eq(purchaseOrders.supplierId, suppliers.id))
    .where(status ? eq(purchaseOrders.status, status) : undefined)
    .orderBy(desc(purchaseOrders.createdAt), desc(purchaseOrders.id));
}

export async function getPurchaseOrder(id: number) {
  await getCurrentUser();
  return db.query.purchaseOrders.findFirst({
    where: eq(purchaseOrders.id, id),
    with: {
      supplier: true,
      createdByUser: { columns: { name: true } },
      lines: {
        with: { item: { columns: { id: true, name: true, unit: true } } },
        orderBy: [asc(purchaseOrderLines.id)],
      },
    },
  });
}

/**
 * Every item, with a suggested order quantity that brings low items back up to par.
 * The new-order form uses this to pre-fill lines for the chosen supplier.
 */
export async function getOrderableItems() {
  await getCurrentUser();
  const rows = await db
    .select({
      id: items.id,
      name: items.name,
      unit: items.unit,
      supplierId: items.supplierId,
      quantityOnHand: items.quantityOnHand,
      parLevel: items.parLevel,
      costPerUnit: items.costPerUnit,
    })
    .from(items)
    .orderBy(asc(items.name));
  return rows.map((r) => ({
    ...r,
    suggested: Math.max(
      0,
      Math.ceil((r.parLevel - r.quantityOnHand) * 100) / 100,
    ),
  }));
}

export type OrderableItem = Awaited<
  ReturnType<typeof getOrderableItems>
>[number];

// --- Users ------------------------------------------------------------------

export async function getUsers() {
  const me = await getCurrentUser();
  if (me.role !== "manager") return [];
  return db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      active: users.active,
      createdAt: users.createdAt,
    })
    .from(users)
    .orderBy(asc(users.name));
}
