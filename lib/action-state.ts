import type { z } from "zod";

/** Shape every form Server Action returns to `useActionState`. */
export type ActionState = {
  ok: boolean;
  message?: string;
  fieldErrors?: Record<string, string[] | undefined>;
};

export const initialActionState: ActionState = { ok: false };

export function fromZodError(error: z.ZodError): ActionState {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    fieldErrors[key] ??= [];
    fieldErrors[key].push(issue.message);
  }
  return {
    ok: false,
    message: "Please fix the highlighted fields.",
    fieldErrors,
  };
}

export const notAllowed: ActionState = {
  ok: false,
  message: "Only managers can do that.",
};
