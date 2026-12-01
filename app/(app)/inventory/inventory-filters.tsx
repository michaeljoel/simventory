"use client";

import { Search } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/** Search / category / low-stock filters, kept in the URL so they're shareable. */
export function InventoryFilters({
  categories,
  q,
  category,
  low,
}: {
  categories: { id: number; name: string }[];
  q: string;
  category: string;
  low: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const [text, setText] = useState(q);

  function update(next: { q?: string; category?: string; low?: boolean }) {
    const params = new URLSearchParams();
    const merged = { q: text, category, low, ...next };
    if (merged.q) params.set("q", merged.q);
    if (merged.category && merged.category !== "all")
      params.set("category", merged.category);
    if (merged.low) params.set("low", "1");
    const qs = params.toString();
    startTransition(() => router.replace(qs ? `${pathname}?${qs}` : pathname));
  }

  // Search as you type, with a short delay.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only re-run when the text changes
  useEffect(() => {
    if (text === q) return;
    const t = setTimeout(() => update({ q: text }), 300);
    return () => clearTimeout(t);
  }, [text]);

  return (
    <div
      className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center"
      data-pending={pending || undefined}
    >
      <div className="relative flex-1">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          placeholder="Search by name or SKU…"
          aria-label="Search items"
          className="pl-8"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </div>
      <Select
        value={category || "all"}
        onValueChange={(v) => update({ category: v })}
      >
        <SelectTrigger className="sm:w-48" aria-label="Category">
          <SelectValue placeholder="All categories" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All categories</SelectItem>
          {categories.map((c) => (
            <SelectItem key={c.id} value={String(c.id)}>
              {c.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button
        type="button"
        variant={low ? "default" : "outline"}
        aria-pressed={low}
        onClick={() => update({ low: !low })}
      >
        Low stock only
      </Button>
    </div>
  );
}
