"use client";

import { UserPlus } from "lucide-react";
import { useActionState, useState, useTransition } from "react";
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
  FieldDescription,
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
import { toastResult, useActionToast } from "@/hooks/use-action-toast";
import { initialActionState } from "@/lib/action-state";
import { createUser, setUserActive, setUserRole } from "@/lib/actions/users";

export function NewUserDialog() {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(
    createUser,
    initialActionState,
  );
  useActionToast(state, () => setOpen(false));
  const errors = state.fieldErrors ?? {};

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <UserPlus />
          Add user
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add a user</DialogTitle>
          <DialogDescription>
            Share the temporary password with them in person.
          </DialogDescription>
        </DialogHeader>
        <form action={action} key={String(open)}>
          <FieldGroup className="gap-4">
            <Field data-invalid={!!errors.name}>
              <FieldLabel htmlFor="u-name">Name</FieldLabel>
              <Input
                id="u-name"
                name="name"
                required
                aria-invalid={!!errors.name}
              />
              <FieldError>{errors.name?.[0]}</FieldError>
            </Field>
            <Field data-invalid={!!errors.email}>
              <FieldLabel htmlFor="u-email">Email</FieldLabel>
              <Input
                id="u-email"
                name="email"
                type="email"
                required
                aria-invalid={!!errors.email}
              />
              <FieldError>{errors.email?.[0]}</FieldError>
            </Field>
            <Field>
              <FieldLabel htmlFor="u-role">Role</FieldLabel>
              <Select name="role" defaultValue="staff">
                <SelectTrigger id="u-role" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="staff">Staff</SelectItem>
                  <SelectItem value="manager">Manager</SelectItem>
                </SelectContent>
              </Select>
              <FieldDescription>
                Staff can view everything, adjust stock and receive deliveries.
                Managers can also edit items, suppliers, orders and users.
              </FieldDescription>
            </Field>
            <Field data-invalid={!!errors.password}>
              <FieldLabel htmlFor="u-password">Temporary password</FieldLabel>
              <Input
                id="u-password"
                name="password"
                type="text"
                minLength={8}
                required
                autoComplete="off"
                aria-invalid={!!errors.password}
              />
              <FieldError>{errors.password?.[0]}</FieldError>
            </Field>
          </FieldGroup>
          <DialogFooter className="mt-6">
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={pending}>
              {pending ? "Creating…" : "Create user"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RoleSelect({
  userId,
  role,
  disabled,
}: {
  userId: number;
  role: "manager" | "staff";
  disabled?: boolean;
}) {
  const [pending, startTransition] = useTransition();
  return (
    <Select
      value={role}
      disabled={disabled || pending}
      onValueChange={(v) =>
        startTransition(async () =>
          toastResult(await setUserRole(userId, v as "manager" | "staff")),
        )
      }
    >
      <SelectTrigger size="sm" className="w-28" aria-label="Role">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="staff">Staff</SelectItem>
        <SelectItem value="manager">Manager</SelectItem>
      </SelectContent>
    </Select>
  );
}

export function ActiveToggle({
  userId,
  active,
  disabled,
}: {
  userId: number;
  active: boolean;
  disabled?: boolean;
}) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant={active ? "outline" : "secondary"}
      size="sm"
      disabled={disabled || pending}
      onClick={() =>
        startTransition(async () =>
          toastResult(await setUserActive(userId, !active)),
        )
      }
    >
      {active ? "Deactivate" : "Reactivate"}
    </Button>
  );
}
