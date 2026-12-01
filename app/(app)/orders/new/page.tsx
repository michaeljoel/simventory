import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { TableSkeleton } from "@/components/skeletons";
import { Button } from "@/components/ui/button";
import { requireManagerPage } from "@/lib/dal";
import { getOrderableItems, getSupplierOptions } from "@/lib/queries";
import { OrderForm } from "./order-form";

export const metadata: Metadata = { title: "New purchase order" };

export default function NewOrderPage({
  searchParams,
}: PageProps<"/orders/new">) {
  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-4 -ml-2">
        <Link href="/orders">
          <ArrowLeft />
          Purchase orders
        </Link>
      </Button>
      <PageHeader
        title="New purchase order"
        description="It starts as a draft. Mark it as sent once you've placed it with the supplier."
      />
      <Suspense fallback={<TableSkeleton />}>
        <NewOrder searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function NewOrder({
  searchParams,
}: {
  searchParams: PageProps<"/orders/new">["searchParams"];
}) {
  await requireManagerPage();
  const sp = await searchParams;
  const [suppliers, items] = await Promise.all([
    getSupplierOptions(),
    getOrderableItems(),
  ]);
  const supplier = Number(sp.supplier);
  const initialSupplierId = suppliers.some((s) => s.id === supplier)
    ? supplier
    : undefined;

  if (suppliers.length === 0) {
    return (
      <p className="text-muted-foreground">
        Add a supplier first on the{" "}
        <Link href="/suppliers" className="text-primary underline">
          Suppliers
        </Link>{" "}
        page.
      </p>
    );
  }

  return (
    <OrderForm
      suppliers={suppliers}
      items={items}
      initialSupplierId={initialSupplierId}
    />
  );
}
