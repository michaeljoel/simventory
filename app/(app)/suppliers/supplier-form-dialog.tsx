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
import { Textarea } from "@/components/ui/textarea";
import { useActionToast } from "@/hooks/use-action-toast";
import { initialActionState } from "@/lib/action-state";
import { saveSupplier } from "@/lib/actions/suppliers";

export type SupplierFormValues = {
  id: number;
  name: string;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
};

export function SupplierFormDialog({
  trigger,
  supplier,
}: {
  trigger: ReactNode;
  supplier?: SupplierFormValues;
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(
    saveSupplier,
    initialActionState,
  );
  useActionToast(state, () => setOpen(false));
  const errors = state.fieldErrors ?? {};

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {supplier ? `Edit ${supplier.name}` : "Add supplier"}
          </DialogTitle>
          <DialogDescription>
            Who you buy from, and how to reach them.
          </DialogDescription>
        </DialogHeader>
        <form action={action} key={String(open)}>
          {supplier && <input type="hidden" name="id" value={supplier.id} />}
          <FieldGroup className="gap-4">
            <Field data-invalid={!!errors.name}>
              <FieldLabel htmlFor="s-name">Company name</FieldLabel>
              <Input
                id="s-name"
                name="name"
                defaultValue={supplier?.name}
                required
                aria-invalid={!!errors.name}
              />
              <FieldError>{errors.name?.[0]}</FieldError>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="s-contact">Contact person</FieldLabel>
                <Input
                  id="s-contact"
                  name="contactName"
                  defaultValue={supplier?.contactName ?? ""}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="s-phone">Phone</FieldLabel>
                <Input
                  id="s-phone"
                  name="phone"
                  type="tel"
                  defaultValue={supplier?.phone ?? ""}
                />
              </Field>
            </div>
            <Field data-invalid={!!errors.email}>
              <FieldLabel htmlFor="s-email">Email</FieldLabel>
              <Input
                id="s-email"
                name="email"
                type="email"
                defaultValue={supplier?.email ?? ""}
                aria-invalid={!!errors.email}
              />
              <FieldError>{errors.email?.[0]}</FieldError>
            </Field>
            <Field>
              <FieldLabel htmlFor="s-notes">Notes</FieldLabel>
              <Textarea
                id="s-notes"
                name="notes"
                rows={3}
                placeholder="Delivery days, minimum order, account number…"
                defaultValue={supplier?.notes ?? ""}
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
              {pending ? "Saving…" : supplier ? "Save changes" : "Add supplier"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
