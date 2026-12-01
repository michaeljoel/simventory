import { Badge } from "@/components/ui/badge";
import { stockLevel } from "@/lib/format";

export function StockBadge({ onHand, par }: { onHand: number; par: number }) {
  const level = stockLevel(onHand, par);
  if (level === "out") return <Badge variant="destructive">Out of stock</Badge>;
  if (level === "low") return <Badge variant="warning">Low stock</Badge>;
  return <Badge variant="secondary">In stock</Badge>;
}
