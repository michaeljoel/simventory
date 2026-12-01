"use client";

import { useActionState, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useActionToast } from "@/hooks/use-action-toast";
import { initialActionState } from "@/lib/action-state";
import { createPurchaseOrder } from "@/lib/actions/orders";
import { formatMoney, formatQty } from "@/lib/format";
import type { OrderableItem } from "@/lib/queries";

type Line = { quantity: string; unitCost: string };

/**
 * Pick a supplier, and their items appear with the order quantity pre-filled
 * to bring each low item back up to par. Clear a quantity to leave that item out.
 */
export function OrderForm({
  suppliers,
  items,
  initialSupplierId,
}: {
  suppliers: { id: number; name: string }[];
  items: OrderableItem[];
  initialSupplierId?: number;
}) {
  const [state, action, pending] = useActionState(
    createPurchaseOrder,
    initialActionState,
  );
  useActionToast(state);

  const [supplierId, setSupplierId] = useState(
    initialSupplierId ? String(initialSupplierId) : "",
  );
  const [showAll, setShowAll] = useState(false);

  // Suggested quantities for a supplier's items (enough to reach par).
  function prefill(id: string) {
    const next: Record<number, Line> = {};
    for (const i of items) {
      if (String(i.supplierId) === id) {
        next[i.id] = {
          quantity: i.suggested > 0 ? String(i.suggested) : "",
          unitCost: String(i.costPerUnit),
        };
      }
    }
    return next;
  }

  const [lines, setLines] = useState<Record<number, Line>>(() =>
    supplierId ? prefill(supplierId) : {},
  );

  const visible = useMemo(() => {
    const forSupplier = items.filter(
      (i) => String(i.supplierId) === supplierId,
    );
    return showAll ? items : forSupplier;
  }, [items, supplierId, showAll]);

  function chooseSupplier(id: string) {
    setSupplierId(id);
    setLines(prefill(id));
  }

  function line(i: OrderableItem): Line {
    return lines[i.id] ?? { quantity: "", unitCost: String(i.costPerUnit) };
  }

  function setLine(id: number, patch: Partial<Line>, fallbackCost: number) {
    setLines((prev) => ({
      ...prev,
      [id]: {
        quantity: prev[id]?.quantity ?? "",
        unitCost: prev[id]?.unitCost ?? String(fallbackCost),
        ...patch,
      },
    }));
  }

  const total = visible.reduce((sum, i) => {
    const l = line(i);
    return sum + (Number(l.quantity) || 0) * (Number(l.unitCost) || 0);
  }, 0);
  const lineCount = visible.filter((i) => Number(line(i).quantity) > 0).length;
  const errors = state.fieldErrors ?? {};

  return (
    <form action={action} className="flex flex-col gap-6">
      <Card>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <Field data-invalid={!!errors.supplierId}>
            <FieldLabel htmlFor="supplierId">Supplier</FieldLabel>
            <Select
              name="supplierId"
              value={supplierId}
              onValueChange={chooseSupplier}
            >
              <SelectTrigger id="supplierId" className="w-full">
                <SelectValue placeholder="Choose a supplier" />
              </SelectTrigger>
              <SelectContent>
                {suppliers.map((s) => (
                  <SelectItem key={s.id} value={String(s.id)}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldError>{errors.supplierId?.[0]}</FieldError>
          </Field>
          <Field>
            <FieldLabel htmlFor="notes">Notes (optional)</FieldLabel>
            <Textarea
              id="notes"
              name="notes"
              rows={1}
              placeholder="e.g. Deliver before Friday"
            />
          </Field>
        </CardContent>
      </Card>

      {supplierId && (
        <Card className="pb-0">
          <CardContent className="flex items-center justify-between gap-4">
            <FieldDescription>
              Quantities start at what&apos;s needed to reach par. Change or
              clear them as needed.
            </FieldDescription>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowAll((v) => !v)}
            >
              {showAll ? "Only this supplier's items" : "Show all items"}
            </Button>
          </CardContent>
          <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Item</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">
                    On hand / Par
                  </TableHead>
                  <TableHead className="w-32 text-right">Order qty</TableHead>
                  <TableHead className="w-32 text-right">
                    Unit cost ($)
                  </TableHead>
                  <TableHead className="pr-4 text-right">Line total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={5}
                      className="py-8 text-center text-muted-foreground"
                    >
                      This supplier has no items yet. Use &quot;Show all
                      items&quot; to order anything.
                    </TableCell>
                  </TableRow>
                )}
                {visible.map((i) => {
                  const l = line(i);
                  const lineTotal =
                    (Number(l.quantity) || 0) * (Number(l.unitCost) || 0);
                  return (
                    <TableRow key={i.id}>
                      <TableCell className="pl-4">
                        <input type="hidden" name="itemId" value={i.id} />
                        <div className="font-medium">{i.name}</div>
                        <div className="text-xs text-muted-foreground">
                          per {i.unit}
                        </div>
                      </TableCell>
                      <TableCell className="hidden text-right tabular-nums sm:table-cell">
                        <span
                          className={
                            i.quantityOnHand <= i.parLevel ? "text-warning" : ""
                          }
                        >
                          {formatQty(i.quantityOnHand)}
                        </span>{" "}
                        / {formatQty(i.parLevel)}
                      </TableCell>
                      <TableCell>
                        <Input
                          name="quantity"
                          type="number"
                          min="0"
                          step="any"
                          inputMode="decimal"
                          aria-label={`Quantity of ${i.name}`}
                          className="text-right"
                          value={l.quantity}
                          onChange={(e) =>
                            setLine(
                              i.id,
                              { quantity: e.target.value },
                              i.costPerUnit,
                            )
                          }
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          name="unitCost"
                          type="number"
                          min="0"
                          step="0.01"
                          inputMode="decimal"
                          aria-label={`Unit cost of ${i.name}`}
                          className="text-right"
                          value={l.unitCost}
                          onChange={(e) =>
                            setLine(
                              i.id,
                              { unitCost: e.target.value },
                              i.costPerUnit,
                            )
                          }
                        />
                      </TableCell>
                      <TableCell className="pr-4 text-right tabular-nums">
                        {lineTotal ? formatMoney(lineTotal) : "—"}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
          <CardFooter className="flex-wrap justify-between gap-4 border-t py-4">
            <div className="text-sm">
              <span className="text-muted-foreground">
                {lineCount} line{lineCount === 1 ? "" : "s"} · Total{" "}
              </span>
              <span className="font-semibold tabular-nums">
                {formatMoney(total)}
              </span>
              {errors.lines && (
                <p className="mt-1 text-destructive">{errors.lines[0]}</p>
              )}
            </div>
            <Button type="submit" disabled={pending || lineCount === 0}>
              {pending ? "Creating…" : "Create draft order"}
            </Button>
          </CardFooter>
        </Card>
      )}
    </form>
  );
}
