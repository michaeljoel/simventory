import { ClipboardPlus, Pencil, Plus, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ConfirmAction } from "@/components/confirm-action";
import { PageHeader } from "@/components/page-header";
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
import { deleteSupplier } from "@/lib/actions/suppliers";
import { getCurrentUser, isManager } from "@/lib/dal";
import { getSuppliers } from "@/lib/queries";
import { SupplierFormDialog } from "./supplier-form-dialog";

export const metadata: Metadata = { title: "Suppliers" };

export default function SuppliersPage() {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Suppliers" />
          <TableSkeleton />
        </>
      }
    >
      <Suppliers />
    </Suspense>
  );
}

async function Suppliers() {
  const [user, rows] = await Promise.all([getCurrentUser(), getSuppliers()]);
  const manager = isManager(user);

  return (
    <>
      <PageHeader
        title="Suppliers"
        description="The companies you order stock from."
        actions={
          manager && (
            <SupplierFormDialog
              trigger={
                <Button>
                  <Plus />
                  Add supplier
                </Button>
              }
            />
          )
        }
      />
      <Card className="py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Supplier</TableHead>
                <TableHead className="hidden md:table-cell">Contact</TableHead>
                <TableHead className="hidden lg:table-cell">Notes</TableHead>
                <TableHead className="text-right">Items</TableHead>
                {manager && (
                  <TableHead className="pr-4 text-right">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={5}
                    className="py-10 text-center text-muted-foreground"
                  >
                    No suppliers yet.
                  </TableCell>
                </TableRow>
              )}
              {rows.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="pl-4 font-medium">{s.name}</TableCell>
                  <TableCell className="hidden md:table-cell">
                    <div>{s.contactName ?? "—"}</div>
                    <div className="text-xs text-muted-foreground">
                      {[s.phone, s.email].filter(Boolean).join(" · ")}
                    </div>
                  </TableCell>
                  <TableCell className="hidden max-w-xs truncate text-muted-foreground lg:table-cell">
                    {s.notes ?? "—"}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {s.itemCount}
                  </TableCell>
                  {manager && (
                    <TableCell className="pr-4">
                      <div className="flex justify-end gap-1">
                        <Button
                          asChild
                          variant="ghost"
                          size="icon-sm"
                          title="New order"
                        >
                          <Link
                            href={`/orders/new?supplier=${s.id}`}
                            aria-label={`New order from ${s.name}`}
                          >
                            <ClipboardPlus />
                          </Link>
                        </Button>
                        <SupplierFormDialog
                          supplier={s}
                          trigger={
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Edit ${s.name}`}
                            >
                              <Pencil />
                            </Button>
                          }
                        />
                        <ConfirmAction
                          title={`Delete ${s.name}?`}
                          description="Its items stay in inventory without a supplier. Suppliers with purchase orders can't be deleted."
                          confirmLabel="Delete"
                          destructive
                          action={deleteSupplier.bind(null, s.id)}
                          trigger={
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Delete ${s.name}`}
                            >
                              <Trash2 />
                            </Button>
                          }
                        />
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </>
  );
}
