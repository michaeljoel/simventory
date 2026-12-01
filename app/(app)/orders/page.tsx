import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { PoStatusBadge } from "@/components/po-status-badge";
import { TableSkeleton } from "@/components/skeletons";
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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { type PoStatus, poStatusEnum } from "@/db/schema";
import { getCurrentUser, isManager } from "@/lib/dal";
import { formatDate, formatMoney } from "@/lib/format";
import { getPurchaseOrders } from "@/lib/queries";

export const metadata: Metadata = { title: "Purchase orders" };

const TABS: { value: PoStatus | "all"; label: string }[] = [
  { value: "all", label: "All" },
  { value: "draft", label: "Draft" },
  { value: "ordered", label: "Sent" },
  { value: "received", label: "Received" },
  { value: "cancelled", label: "Cancelled" },
];

export default function OrdersPage({ searchParams }: PageProps<"/orders">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Purchase orders" />
          <TableSkeleton />
        </>
      }
    >
      <Orders searchParams={searchParams} />
    </Suspense>
  );
}

async function Orders({
  searchParams,
}: {
  searchParams: PageProps<"/orders">["searchParams"];
}) {
  const sp = await searchParams;
  const raw = typeof sp.status === "string" ? sp.status : "all";
  const status = (poStatusEnum.enumValues as readonly string[]).includes(raw)
    ? (raw as PoStatus)
    : undefined;

  const [user, rows] = await Promise.all([
    getCurrentUser(),
    getPurchaseOrders(status),
  ]);

  return (
    <>
      <PageHeader
        title="Purchase orders"
        description="Order from suppliers, then receive deliveries into stock."
        actions={
          isManager(user) && (
            <Button asChild>
              <Link href="/orders/new">
                <Plus />
                New order
              </Link>
            </Button>
          )
        }
      />
      <Tabs value={status ?? "all"} className="mb-4">
        <TabsList>
          {TABS.map((t) => (
            <TabsTrigger key={t.value} value={t.value} asChild>
              <Link
                href={
                  t.value === "all" ? "/orders" : `/orders?status=${t.value}`
                }
              >
                {t.label}
              </Link>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <Card className="py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Order</TableHead>
                <TableHead>Supplier</TableHead>
                <TableHead className="hidden sm:table-cell">Created</TableHead>
                <TableHead className="hidden text-right md:table-cell">
                  Lines
                </TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="pr-4 text-right">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={6}
                    className="py-10 text-center text-muted-foreground"
                  >
                    No purchase orders here yet.
                  </TableCell>
                </TableRow>
              )}
              {rows.map((po) => (
                <TableRow key={po.id}>
                  <TableCell className="pl-4">
                    <Link
                      href={`/orders/${po.id}`}
                      className="font-medium hover:text-primary"
                    >
                      PO #{po.id}
                    </Link>
                  </TableCell>
                  <TableCell>{po.supplierName}</TableCell>
                  <TableCell className="hidden text-muted-foreground sm:table-cell">
                    {formatDate(po.createdAt)}
                  </TableCell>
                  <TableCell className="hidden text-right tabular-nums md:table-cell">
                    {po.lineCount}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatMoney(po.total)}
                  </TableCell>
                  <TableCell className="pr-4 text-right">
                    <PoStatusBadge status={po.status} />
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
