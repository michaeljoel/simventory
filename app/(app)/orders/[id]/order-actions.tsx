"use client";

import { PackageCheck, Send, XCircle } from "lucide-react";
import { ConfirmAction } from "@/components/confirm-action";
import { Button } from "@/components/ui/button";
import type { PoStatus } from "@/db/schema";
import { cancelOrder, markOrdered, receiveOrder } from "@/lib/actions/orders";

/** The buttons that move an order through draft → sent → received. */
export function OrderActions({
  id,
  status,
  manager,
}: {
  id: number;
  status: PoStatus;
  manager: boolean;
}) {
  return (
    <>
      {status === "draft" && manager && (
        <ConfirmAction
          title="Mark this order as sent?"
          description="Do this once you've placed the order with the supplier (by phone, email or their website)."
          confirmLabel="Mark as sent"
          action={() => markOrdered(id)}
          trigger={
            <Button>
              <Send />
              Mark as sent
            </Button>
          }
        />
      )}
      {status === "ordered" && (
        <ConfirmAction
          title="Receive this delivery?"
          description="Every line's quantity is added to stock and logged in each item's history. This can't be undone."
          confirmLabel="Receive into stock"
          action={() => receiveOrder(id)}
          trigger={
            <Button>
              <PackageCheck />
              Receive delivery
            </Button>
          }
        />
      )}
      {(status === "draft" || status === "ordered") && manager && (
        <ConfirmAction
          title="Cancel this order?"
          description="The order is kept for your records but can no longer be received."
          confirmLabel="Cancel order"
          destructive
          action={() => cancelOrder(id)}
          trigger={
            <Button variant="outline">
              <XCircle />
              Cancel order
            </Button>
          }
        />
      )}
    </>
  );
}
