"use client";

import { type ReactNode, useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Field,
  FieldError,
  FieldGroup,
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
import { useActionToast } from "@/hooks/use-action-toast";
import { initialActionState } from "@/lib/action-state";
import { createItem, updateItem } from "@/lib/actions/items";

type Option = { id: number; name: string };

export type ItemFormValues = {
  id: number;
  name: string;
  sku: string | null;
  unit: string;
  categoryId: number | null;
  supplierId: number | null;
  parLevel: number;
  costPerUnit: number;
};

const UNITS = [
  "each",
  "kg",
  "g",
  "L",
  "mL",
  "case",
  "box",
  "can",
  "dozen",
  "bunch",
];

/** Add (no `item`) or edit (with `item`) an inventory item. Managers only. */
export function ItemFormDialog({
  trigger,
  item,
  categories,
  suppliers,
}: {
  trigger: ReactNode;
  item?: ItemFormValues;
  categories: Option[];
  suppliers: Option[];
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(
    item ? updateItem : createItem,
    initialActionState,
  );
  useActionToast(state, () => setOpen(false));
  const errors = state.fieldErrors ?? {};

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{item ? `Edit ${item.name}` : "Add item"}</DialogTitle>
          <DialogDescription>
            Par level is the amount you want on hand. Below it, the item shows
            as low stock.
          </DialogDescription>
        </DialogHeader>
        {/* key resets the form fields each time the dialog opens */}
        <form action={action} key={String(open)}>
          {item && <input type="hidden" name="id" value={item.id} />}
          <FieldGroup className="gap-4">
            <Field data-invalid={!!errors.name}>
              <FieldLabel htmlFor="name">Name</FieldLabel>
              <Input
                id="name"
                name="name"
                defaultValue={item?.name}
                required
                aria-invalid={!!errors.name}
              />
              <FieldError>{errors.name?.[0]}</FieldError>
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Field data-invalid={!!errors.sku}>
                <FieldLabel htmlFor="sku">SKU (optional)</FieldLabel>
                <Input
                  id="sku"
                  name="sku"
                  defaultValue={item?.sku ?? ""}
                  aria-invalid={!!errors.sku}
                />
                <FieldError>{errors.sku?.[0]}</FieldError>
              </Field>
              <Field data-invalid={!!errors.unit}>
                <FieldLabel htmlFor="unit">Unit</FieldLabel>
                <Input
                  id="unit"
                  name="unit"
                  list="unit-options"
                  defaultValue={item?.unit ?? "each"}
                  required
                  aria-invalid={!!errors.unit}
                />
                <datalist id="unit-options">
                  {UNITS.map((u) => (
                    <option key={u} value={u} />
                  ))}
                </datalist>
                <FieldError>{errors.unit?.[0]}</FieldError>
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <Field>
                <FieldLabel htmlFor="categoryId">Category</FieldLabel>
                <Select
                  name="categoryId"
                  defaultValue={
                    item?.categoryId ? String(item.categoryId) : "none"
                  }
                >
                  <SelectTrigger id="categoryId" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No category</SelectItem>
                    {categories.map((c) => (
                      <SelectItem key={c.id} value={String(c.id)}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="supplierId">Supplier</FieldLabel>
                <Select
                  name="supplierId"
                  defaultValue={
                    item?.supplierId ? String(item.supplierId) : "none"
                  }
                >
                  <SelectTrigger id="supplierId" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No supplier</SelectItem>
                    {suppliers.map((s) => (
                      <SelectItem key={s.id} value={String(s.id)}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <div
              className={`grid gap-4 ${item ? "grid-cols-2" : "grid-cols-3"}`}
            >
              {!item && (
                <Field data-invalid={!!errors.quantityOnHand}>
                  <FieldLabel htmlFor="quantityOnHand">On hand</FieldLabel>
                  <Input
                    id="quantityOnHand"
                    name="quantityOnHand"
                    type="number"
                    min="0"
                    step="any"
                    defaultValue="0"
                    aria-invalid={!!errors.quantityOnHand}
                  />
                  <FieldError>{errors.quantityOnHand?.[0]}</FieldError>
                </Field>
              )}
              <Field data-invalid={!!errors.parLevel}>
                <FieldLabel htmlFor="parLevel">Par level</FieldLabel>
                <Input
                  id="parLevel"
                  name="parLevel"
                  type="number"
                  min="0"
                  step="any"
                  defaultValue={item?.parLevel ?? 0}
                  aria-invalid={!!errors.parLevel}
                />
                <FieldError>{errors.parLevel?.[0]}</FieldError>
              </Field>
              <Field data-invalid={!!errors.costPerUnit}>
                <FieldLabel htmlFor="costPerUnit">Cost / unit ($)</FieldLabel>
                <Input
                  id="costPerUnit"
                  name="costPerUnit"
                  type="number"
                  min="0"
                  step="0.01"
                  defaultValue={item?.costPerUnit ?? 0}
                  aria-invalid={!!errors.costPerUnit}
                />
                <FieldError>{errors.costPerUnit?.[0]}</FieldError>
              </Field>
            </div>
          </FieldGroup>
          <DialogFooter className="mt-6">
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : item ? "Save changes" : "Add item"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
