import {
  AlertTriangle,
  ClipboardList,
  DollarSign,
  Package,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { StatCardsSkeleton, TableSkeleton } from "@/components/skeletons";
import { StockBadge } from "@/components/stock-badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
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
import {
  formatChange,
  formatDateTime,
  formatMoney,
  formatQty,
} from "@/lib/format";
import {
  getDashboardStats,
  getLowStockItems,
  getRecentMovements,
} from "@/lib/queries";

export const metadata: Metadata = { title: "Dashboard" };

export default function DashboardPage() {
  return (
    <>
      <PageHeader
        title="Dashboard"
        description="What needs attention in your kitchen today."
      />
      <Suspense fallback={<StatCardsSkeleton />}>
        <StatCards />
      </Suspense>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Suspense fallback={<TableSkeleton rows={5} />}>
          <LowStockCard />
        </Suspense>
        <Suspense fallback={<TableSkeleton rows={5} />}>
          <RecentActivityCard />
        </Suspense>
      </div>
    </>
  );
}

async function StatCards() {
  const stats = await getDashboardStats();
  const cards = [
    {
      label: "Items tracked",
      value: stats.totalItems.toLocaleString(),
      icon: Package,
      hint: "Across all categories",
    },
    {
      label: "Low stock",
      value: stats.lowStock.toLocaleString(),
      icon: AlertTriangle,
      hint: `${stats.outOfStock} out of stock`,
      warn: stats.lowStock > 0,
    },
    {
      label: "Stock value",
      value: formatMoney(stats.stockValue),
      icon: DollarSign,
      hint: "Quantity × cost per unit",
    },
    {
      label: "Open orders",
      value: stats.openOrders.toLocaleString(),
      icon: ClipboardList,
      hint: "Draft or sent to supplier",
    },
  ];

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map(({ label, value, icon: Icon, hint, warn }) => (
        <Card key={label}>
          <CardHeader>
            <CardDescription>{label}</CardDescription>
            <CardTitle
              className={`text-3xl tabular-nums ${warn ? "text-warning" : ""}`}
            >
              {value}
            </CardTitle>
            <CardAction>
              <Icon
                className={`size-5 ${warn ? "text-warning" : "text-primary"}`}
              />
            </CardAction>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {hint}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

async function LowStockCard() {
  const rows = await getLowStockItems(8);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Low stock</CardTitle>
        <CardDescription>
          At or below par level, most urgent first.
        </CardDescription>
        <CardAction>
          <Button asChild variant="outline" size="sm">
            <Link href="/inventory?low=1">View all</Link>
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Everything is above par. Nice work.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead className="text-right">On hand / Par</TableHead>
                <TableHead className="hidden text-right sm:table-cell">
                  Status
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <Link
                      href={`/inventory/${r.id}`}
                      className="font-medium hover:text-primary"
                    >
                      {r.name}
                    </Link>
                    <div className="text-xs text-muted-foreground">
                      {r.supplierName ?? "No supplier"}
                    </div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatQty(r.quantityOnHand)} / {formatQty(r.parLevel)}{" "}
                    <span className="text-muted-foreground">{r.unit}</span>
                  </TableCell>
                  <TableCell className="hidden text-right sm:table-cell">
                    <StockBadge onHand={r.quantityOnHand} par={r.parLevel} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

const reasonLabel = {
  initial: "Opening stock",
  received: "Delivery",
  adjustment: "Adjustment",
} as const;

async function RecentActivityCard() {
  const rows = await getRecentMovements(8);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent activity</CardTitle>
        <CardDescription>The latest stock changes.</CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            No stock changes yet.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead>Change</TableHead>
                <TableHead className="hidden text-right sm:table-cell">
                  When
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <Link
                      href={`/inventory/${r.itemId}`}
                      className="font-medium hover:text-primary"
                    >
                      {r.itemName}
                    </Link>
                    <div className="text-xs text-muted-foreground">
                      {reasonLabel[r.reason]}
                      {r.userName ? ` · ${r.userName}` : ""}
                    </div>
                  </TableCell>
                  <TableCell
                    className={`tabular-nums ${r.change < 0 ? "text-destructive" : "text-primary"}`}
                  >
                    {formatChange(r.change)} {r.unit}
                  </TableCell>
                  <TableCell className="hidden text-right text-xs text-muted-foreground sm:table-cell">
                    {formatDateTime(r.createdAt)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
