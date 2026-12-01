import { ArrowLeft, Pencil, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ConfirmAction } from "@/components/confirm-action";
import { PageHeader } from "@/components/page-header";
import { TableSkeleton } from "@/components/skeletons";
import { StockBadge } from "@/components/stock-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { deleteItem } from "@/lib/actions/items";
import { getCurrentUser, isManager } from "@/lib/dal";
import {
  formatChange,
  formatDateTime,
  formatMoney,
  formatQty,
} from "@/lib/format";
import { getCategories, getItem, getSupplierOptions } from "@/lib/queries";
import { AdjustStockDialog } from "../adjust-stock-dialog";
import { ItemFormDialog } from "../item-form-dialog";

export const metadata: Metadata = { title: "Item" };

export default function ItemPage({ params }: PageProps<"/inventory/[id]">) {
  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-4 -ml-2">
        <Link href="/inventory">
          <ArrowLeft />
          Inventory
        </Link>
      </Button>
      <Suspense fallback={<TableSkeleton rows={8} />}>
        <ItemDetail params={params} />
      </Suspense>
    </>
  );
}

const reasonLabel = {
  initial: "Opening stock",
  received: "Delivery",
  adjustment: "Adjustment",
} as const;

async function ItemDetail({
  params,
}: {
  params: PageProps<"/inventory/[id]">["params"];
}) {
  const { id } = await params;
  const itemId = Number(id);
  if (!Number.isInteger(itemId) || itemId <= 0) notFound();

  const [user, item, categories, suppliers] = await Promise.all([
    getCurrentUser(),
    getItem(itemId),
    getCategories(),
    getSupplierOptions(),
  ]);
  if (!item) notFound();
  const manager = isManager(user);

  const details = [
    { label: "SKU", value: item.sku ?? "—" },
    { label: "Category", value: item.category?.name ?? "—" },
    {
      label: "Supplier",
      value: item.supplier ? (
        <Link href="/suppliers" className="hover:text-primary">
          {item.supplier.name}
        </Link>
      ) : (
        "—"
      ),
    },
    { label: "Unit", value: item.unit },
    { label: "Par level", value: `${formatQty(item.parLevel)} ${item.unit}` },
    { label: "Cost per unit", value: formatMoney(item.costPerUnit) },
    {
      label: "Stock value",
      value: formatMoney(item.quantityOnHand * item.costPerUnit),
    },
    { label: "Last updated", value: formatDateTime(item.updatedAt) },
  ];

  return (
    <>
      <PageHeader
        title={item.name}
        description={
          <span className="flex items-center gap-2">
            <span className="tabular-nums">
              {formatQty(item.quantityOnHand)} {item.unit} on hand
            </span>
            <StockBadge onHand={item.quantityOnHand} par={item.parLevel} />
          </span>
        }
        actions={
          <>
            <AdjustStockDialog
              item={{
                id: item.id,
                name: item.name,
                unit: item.unit,
                quantityOnHand: item.quantityOnHand,
              }}
              trigger={<Button>Adjust stock</Button>}
            />
            {manager && (
              <>
                <ItemFormDialog
                  item={{
                    id: item.id,
                    name: item.name,
                    sku: item.sku,
                    unit: item.unit,
                    categoryId: item.categoryId,
                    supplierId: item.supplierId,
                    parLevel: item.parLevel,
                    costPerUnit: item.costPerUnit,
                  }}
                  categories={categories}
                  suppliers={suppliers}
                  trigger={
                    <Button variant="outline">
                      <Pencil />
                      Edit
                    </Button>
                  }
                />
                <ConfirmAction
                  title={`Delete ${item.name}?`}
                  description="This also deletes its stock history. Items on a purchase order can't be deleted."
                  confirmLabel="Delete"
                  destructive
                  action={deleteItem.bind(null, item.id)}
                  trigger={
                    <Button variant="destructive">
                      <Trash2 />
                      Delete
                    </Button>
                  }
                />
              </>
            )}
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle>Details</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              {details.map((d) => (
                <div key={d.label} className="contents">
                  <dt className="text-muted-foreground">{d.label}</dt>
                  <dd className="text-right">{d.value}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Stock history</CardTitle>
            <CardDescription>Last 50 changes to this item.</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead className="text-right">Change</TableHead>
                  <TableHead className="hidden md:table-cell">Note</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {item.stockMovements.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={4}
                      className="py-8 text-center text-muted-foreground"
                    >
                      No changes yet.
                    </TableCell>
                  </TableRow>
                )}
                {item.stockMovements.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="text-xs text-muted-foreground">
                      {formatDateTime(m.createdAt)}
                      {m.user && <div>{m.user.name}</div>}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          m.reason === "received" ? "default" : "secondary"
                        }
                      >
                        {reasonLabel[m.reason]}
                      </Badge>
                    </TableCell>
                    <TableCell
                      className={`text-right tabular-nums ${m.change < 0 ? "text-destructive" : "text-primary"}`}
                    >
                      {formatChange(m.change)} {item.unit}
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">
                      {m.purchaseOrderId ? (
                        <Link
                          href={`/orders/${m.purchaseOrderId}`}
                          className="hover:text-primary"
                        >
                          {m.note ?? `PO #${m.purchaseOrderId}`}
                        </Link>
                      ) : (
                        (m.note ?? "—")
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
