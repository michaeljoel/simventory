"use client";

import { Tags } from "lucide-react";
import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useActionToast } from "@/hooks/use-action-toast";
import { initialActionState } from "@/lib/action-state";
import { createCategory } from "@/lib/actions/items";

export function CategoryDialog({ existing }: { existing: string[] }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(
    createCategory,
    initialActionState,
  );
  useActionToast(state, () => setOpen(false));

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Tags />
          Categories
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Add a category</DialogTitle>
          <DialogDescription>
            {existing.length
              ? `Current: ${existing.join(", ")}.`
              : "No categories yet."}
          </DialogDescription>
        </DialogHeader>
        <form action={action} key={String(open)}>
          <Field data-invalid={!!state.fieldErrors?.name}>
            <FieldLabel htmlFor="category-name">Name</FieldLabel>
            <Input id="category-name" name="name" required autoFocus />
            <FieldError>{state.fieldErrors?.name?.[0]}</FieldError>
          </Field>
          <DialogFooter className="mt-6">
            <Button type="submit" disabled={pending}>
              {pending ? "Adding…" : "Add category"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
