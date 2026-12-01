"use client";

import { useEffect, useRef } from "react";
import { toast } from "sonner";
import type { ActionState } from "@/lib/action-state";

/**
 * Shows a toast whenever a Server Action returns a new result, and calls
 * `onSuccess` (e.g. to close a dialog) when it succeeded.
 * Field errors are shown next to inputs instead, so they don't toast.
 */
export function useActionToast(state: ActionState, onSuccess?: () => void) {
  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;

  useEffect(() => {
    if (state.ok) {
      if (state.message) toast.success(state.message);
      onSuccessRef.current?.();
    } else if (state.message && !state.fieldErrors) {
      toast.error(state.message);
    }
  }, [state]);
}

/** For buttons that call an action directly (not through a form). */
export function toastResult(result: ActionState) {
  if (result.ok) {
    if (result.message) toast.success(result.message);
  } else if (result.message) {
    toast.error(result.message);
  }
}
