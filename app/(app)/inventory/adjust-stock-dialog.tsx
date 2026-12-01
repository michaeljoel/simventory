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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useActionToast } from "@/hooks/use-action-toast";
import { initialActionState } from "@/lib/action-state";
import { adjustStock } from "@/lib/actions/items";
import { formatQty } from "@/lib/format";

type Mode = "add" | "remove" | "set";

const HELP: Record<Mode, string> = {
  add: "Add to what's on hand, e.g. stock found or moved from another location.",
  remove: "Take away from what's on hand, e.g. waste, spoilage or staff meals.",
  set: "Replace the on-hand amount with what you counted on the shelf.",
};

/** Staff and managers can adjust stock. Every change is logged with a note. */
export function AdjustStockDialog({
  trigger,
  item,
}: {
  trigger: ReactNode;
  item: { id: number; name: string; unit: string; quantityOnHand: number };
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>("remove");
  const [state, action, pending] = useActionState(
    adjustStock,
    initialActionState,
  );
  useActionToast(state, () => setOpen(false));
  const errors = state.fieldErrors ?? {};

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Adjust stock: {item.name}</DialogTitle>
          <DialogDescription>
            Currently {formatQty(item.quantityOnHand)} {item.unit} on hand.
          </DialogDescription>
        </DialogHeader>
        <form action={action} key={String(open)}>
          <input type="hidden" name="itemId" value={item.id} />
          <input type="hidden" name="mode" value={mode} />
          <FieldGroup className="gap-4">
            <Tabs value={mode} onValueChange={(v) => setMode(v as Mode)}>
              <TabsList className="w-full">
                <TabsTrigger value="remove">Remove</TabsTrigger>
                <TabsTrigger value="add">Add</TabsTrigger>
                <TabsTrigger value="set">Set count</TabsTrigger>
              </TabsList>
            </Tabs>
            <p className="text-sm text-muted-foreground">{HELP[mode]}</p>
            <Field data-invalid={!!errors.quantity}>
              <FieldLabel htmlFor="quantity">
                {mode === "set" ? "Counted amount" : "Amount"} ({item.unit})
              </FieldLabel>
              <Input
                id="quantity"
                name="quantity"
                type="number"
                min="0"
                step="any"
                required
                autoFocus
                aria-invalid={!!errors.quantity}
              />
              <FieldError>{errors.quantity?.[0]}</FieldError>
            </Field>
            <Field>
              <FieldLabel htmlFor="note">Note (optional)</FieldLabel>
              <Input
                id="note"
                name="note"
                placeholder={
                  mode === "remove"
                    ? "e.g. Spoiled, dropped"
                    : "e.g. Weekly count"
                }
              />
            </Field>
          </FieldGroup>
          <DialogFooter className="mt-6">
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
