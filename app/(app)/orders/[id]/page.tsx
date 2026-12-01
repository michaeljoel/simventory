import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { PoStatusBadge } from "@/components/po-status-badge";
import { TableSkeleton } from "@/components/skeletons";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getCurrentUser, isManager } from "@/lib/dal";
import { formatDateTime, formatMoney, formatQty } from "@/lib/format";
import { getPurchaseOrder } from "@/lib/queries";
import { OrderActions } from "./order-actions";

export const metadata: Metadata = { title: "Purchase order" };

export default function OrderPage({ params }: PageProps<"/orders/[id]">) {
  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-4 -ml-2">
        <Link href="/orders">
          <ArrowLeft />
          Purchase orders
        </Link>
      </Button>
      <Suspense fallback={<TableSkeleton />}>
        <OrderDetail params={params} />
      </Suspense>
    </>
  );
}

async function OrderDetail({
  params,
}: {
  params: PageProps<"/orders/[id]">["params"];
}) {
  const { id } = await params;
  const poId = Number(id);
  if (!Number.isInteger(poId) || poId <= 0) notFound();

  const [user, po] = await Promise.all([
    getCurrentUser(),
    getPurchaseOrder(poId),
  ]);
  if (!po) notFound();

  const total = po.lines.reduce((s, l) => s + l.quantity * l.unitCost, 0);
  const timeline = [
    {
      label: "Created",
      at: po.createdAt,
      by: po.createdByUser?.name,
    },
    { label: "Sent to supplier", at: po.orderedAt },
    { label: "Received", at: po.receivedAt },
  ];

  return (
    <>
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            PO #{po.id} <PoStatusBadge status={po.status} />
          </span>
        }
        description={po.supplier.name}
        actions={
          <OrderActions
            id={po.id}
            status={po.status}
            manager={isManager(user)}
          />
        }
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="pb-0 lg:col-span-2">
          <CardHeader>
            <CardTitle>Items</CardTitle>
          </CardHeader>
          <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Item</TableHead>
                  <TableHead className="text-right">Quantity</TableHead>
                  <TableHead className="text-right">Unit cost</TableHead>
                  <TableHead className="pr-4 text-right">Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {po.lines.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="pl-4">
                      <Link
                        href={`/inventory/${l.item.id}`}
                        className="font-medium hover:text-primary"
                      >
                        {l.item.name}
                      </Link>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatQty(l.quantity)}{" "}
                      <span className="text-muted-foreground">
                        {l.item.unit}
                      </span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatMoney(l.unitCost)}
                    </TableCell>
                    <TableCell className="pr-4 text-right tabular-nums">
                      {formatMoney(l.quantity * l.unitCost)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={3} className="pl-4">
                    Order total
                  </TableCell>
                  <TableCell className="pr-4 text-right font-semibold tabular-nums">
                    {formatMoney(total)}
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </CardContent>
        </Card>

        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Supplier</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-1 text-sm">
              <div className="font-medium">{po.supplier.name}</div>
              {po.supplier.contactName && <div>{po.supplier.contactName}</div>}
              {po.supplier.phone && (
                <div className="text-muted-foreground">{po.supplier.phone}</div>
              )}
              {po.supplier.email && (
                <a
                  href={`mailto:${po.supplier.email}`}
                  className="text-primary hover:underline"
                >
                  {po.supplier.email}
                </a>
              )}
              {po.notes && (
                <p className="mt-3 border-t pt-3 text-muted-foreground">
                  {po.notes}
                </p>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Timeline</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="flex flex-col gap-3 text-sm">
                {timeline.map((t) => (
                  <li key={t.label} className="flex items-start gap-3">
                    <span
                      className={`mt-1.5 size-2 shrink-0 rounded-full ${t.at ? "bg-primary" : "bg-border"}`}
                    />
                    <div>
                      <div className={t.at ? "" : "text-muted-foreground"}>
                        {t.label}
                      </div>
                      {t.at && (
                        <div className="text-xs text-muted-foreground">
                          {formatDateTime(t.at)}
                          {t.by ? ` · ${t.by}` : ""}
                        </div>
                      )}
                    </div>
                  </li>
                ))}
                {po.status === "cancelled" && (
                  <li className="flex items-start gap-3">
                    <span className="mt-1.5 size-2 shrink-0 rounded-full bg-destructive" />
                    <div className="text-destructive">Cancelled</div>
                  </li>
                )}
              </ol>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
