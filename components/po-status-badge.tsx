import { Badge } from "@/components/ui/badge";
import type { PoStatus } from "@/db/schema";

const MAP: Record<
  PoStatus,
  { label: string; variant: "secondary" | "warning" | "default" | "outline" }
> = {
  draft: { label: "Draft", variant: "secondary" },
  ordered: { label: "Sent", variant: "warning" },
  received: { label: "Received", variant: "default" },
  cancelled: { label: "Cancelled", variant: "outline" },
};

export function PoStatusBadge({ status }: { status: PoStatus }) {
  const { label, variant } = MAP[status];
  return <Badge variant={variant}>{label}</Badge>;
}
