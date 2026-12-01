import { cn } from "@/lib/utils";

/** Simventory mark: three stacked shelves in the palette's teal. */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-2 font-semibold", className)}>
      <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
        <svg
          viewBox="0 0 24 24"
          className="size-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M5 7h14M5 12h10M5 17h6" />
        </svg>
      </span>
      <span className="text-base tracking-tight">Simventory</span>
    </span>
  );
}
