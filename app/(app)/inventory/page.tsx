import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { TableSkeleton } from "@/components/skeletons";
import { StockBadge } from "@/components/stock-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getCurrentUser, isManager } from "@/lib/dal";
import { formatMoney, formatQty } from "@/lib/format";
import { getCategories, getItems, getSupplierOptions } from "@/lib/queries";
import { AdjustStockDialog } from "./adjust-stock-dialog";
import { CategoryDialog } from "./category-dialog";
import { InventoryFilters } from "./inventory-filters";
import { ItemFormDialog } from "./item-form-dialog";

export const metadata: Metadata = { title: "Inventory" };

export default function InventoryPage({
  searchParams,
}: PageProps<"/inventory">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Inventory" description="Everything in stock." />
          <TableSkeleton rows={10} />
        </>
      }
    >
      <Inventory searchParams={searchParams} />
    </Suspense>
  );
}

function first(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}

async function Inventory({
  searchParams,
}: {
  searchParams: PageProps<"/inventory">["searchParams"];
}) {
  const sp = await searchParams;
  const q = first(sp.q)?.trim() ?? "";
  const category = first(sp.category) ?? "";
  const low = first(sp.low) === "1";

  const [user, rows, categories, suppliers] = await Promise.all([
    getCurrentUser(),
    getItems({ q, categoryId: Number(category) || undefined, lowOnly: low }),
    getCategories(),
    getSupplierOptions(),
  ]);
  const manager = isManager(user);

  return (
    <>
      <PageHeader
        title="Inventory"
        description={`${rows.length} item${rows.length === 1 ? "" : "s"}${q || category || low ? " match your filters" : ""}.`}
        actions={
          manager && (
            <>
              <CategoryDialog existing={categories.map((c) => c.name)} />
              <ItemFormDialog
                categories={categories}
                suppliers={suppliers}
                trigger={
                  <Button>
                    <Plus />
                    Add item
                  </Button>
                }
              />
            </>
          )
        }
      />
      <InventoryFilters
        categories={categories}
        q={q}
        category={category}
        low={low}
      />
      <Card className="py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Item</TableHead>
                <TableHead className="hidden md:table-cell">Category</TableHead>
                <TableHead className="text-right">On hand</TableHead>
                <TableHead className="hidden text-right sm:table-cell">
                  Par
                </TableHead>
                <TableHead className="hidden text-right lg:table-cell">
                  Cost / unit
                </TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="pr-4 text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={7}
                    className="py-10 text-center text-muted-foreground"
                  >
                    No items found.
                  </TableCell>
                </TableRow>
              )}
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="pl-4">
                    <Link
                      href={`/inventory/${r.id}`}
                      className="font-medium hover:text-primary"
                    >
                      {r.name}
                    </Link>
                    <div className="text-xs text-muted-foreground">
                      {r.sku ?? "—"}
                      {r.supplierName ? ` · ${r.supplierName}` : ""}
                    </div>
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">
                    {r.categoryName ?? "—"}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatQty(r.quantityOnHand)}{" "}
                    <span className="text-muted-foreground">{r.unit}</span>
                  </TableCell>
                  <TableCell className="hidden text-right tabular-nums sm:table-cell">
                    {formatQty(r.parLevel)}
                  </TableCell>
                  <TableCell className="hidden text-right tabular-nums lg:table-cell">
                    {formatMoney(r.costPerUnit)}
                  </TableCell>
                  <TableCell>
                    <StockBadge onHand={r.quantityOnHand} par={r.parLevel} />
                  </TableCell>
                  <TableCell className="pr-4 text-right">
                    <AdjustStockDialog
                      item={r}
                      trigger={
                        <Button variant="outline" size="sm">
                          Adjust
                        </Button>
                      }
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </>
  );
}
