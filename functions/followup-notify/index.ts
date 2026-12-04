import { PublishCommand, SNSClient } from "@aws-sdk/client-sns";
import type { FollowUpResult } from "../followup/index";

/** What Lambda sends to a destination after an asynchronous run. */
type DestinationEvent = {
  timestamp: string;
  requestContext: { condition: string; functionArn: string };
  responsePayload: FollowUpResult;
};

const sns = new SNSClient({});

export async function handler(event: DestinationEvent) {
  const { overdue, overdueDays } = event.responsePayload;
  if (!overdue.length) {
    console.log("Nothing overdue; nothing to send.");
    return;
  }

  const appUrl = process.env.APP_URL ?? "";
  const count = overdue.length;
  const plural = count === 1 ? "order" : "orders";

  const blocks = overdue.map((o) => {
    const days = `${o.daysWaiting} day${o.daysWaiting === 1 ? "" : "s"}`;
    const contact = [o.contactName, o.phone, o.email]
      .filter(Boolean)
      .join(", ");
    return [
      `PO #${o.purchaseOrderId}: ${o.supplier}, waiting ${days} ($${o.total.toFixed(2)})`,
      `  Contact: ${contact || "no contact details on file"}`,
      `  ${appUrl}/orders/${o.purchaseOrderId}`,
    ].join("\n");
  });

  const message = [
    `${count} purchase ${plural} sent ${overdueDays}+ days ago ${count === 1 ? "hasn't" : "haven't"} been received yet.`,
    "",
    ...blocks,
    "",
    `All sent orders: ${appUrl}/orders?status=ordered`,
  ].join("\n");

  await sns.send(
    new PublishCommand({
      TopicArn: process.env.TOPIC_ARN,
      Subject: `Simventory: ${count} ${plural} not yet received`,
      Message: message,
    }),
  );
  console.log(`Sent reminder for ${count} ${plural}.`);
}
