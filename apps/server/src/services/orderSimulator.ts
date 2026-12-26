import { and, eq } from "drizzle-orm";
import { ORDER_LIFECYCLE_SECONDS, type OrderStatus } from "@twiggy/shared";
import { db } from "../db/index.js";
import { orderItems, orders, type OrderRow } from "../db/schema.js";
import { AppError } from "./errors.js";

const TIMELINE_ORDER: OrderStatus[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

export function computeSimulatedOrderStatus(
  order: Pick<OrderRow, "status" | "placedAt">,
  now: Date = new Date()
): OrderStatus {
  const current = order.status as OrderStatus;
  if (current === "CANCELLED" || current === "DELIVERED") {
    return current;
  }

  const elapsedSeconds = Math.max(0, (now.getTime() - order.placedAt.getTime()) / 1000);
  if (elapsedSeconds >= ORDER_LIFECYCLE_SECONDS.DELIVERED) return "DELIVERED";
  if (elapsedSeconds >= ORDER_LIFECYCLE_SECONDS.OUT_FOR_DELIVERY) return "OUT_FOR_DELIVERY";
  if (elapsedSeconds >= ORDER_LIFECYCLE_SECONDS.PREPARING) return "PREPARING";
  if (elapsedSeconds >= ORDER_LIFECYCLE_SECONDS.ACCEPTED) return "ACCEPTED";
  return "PLACED";
}

export async function getSyncedOrder(userId: string, orderId: string) {
  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userId, userId)))
    .limit(1);

  if (!order) {
    throw new AppError("ORDER_NOT_FOUND", `Order ${orderId} not found for this user.`, 404);
  }

  const nextStatus = computeSimulatedOrderStatus(order);
  let effectiveOrder = order;

  if (nextStatus !== order.status) {
    const [updated] = await db
      .update(orders)
      .set({ status: nextStatus, updatedAt: new Date() })
      .where(and(eq(orders.id, order.id), eq(orders.userId, userId)))
      .returning();
    if (updated) effectiveOrder = updated;
  }

  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, effectiveOrder.id));

  const statusIdx = TIMELINE_ORDER.indexOf(effectiveOrder.status as OrderStatus);
  const elapsedSeconds = Math.floor((Date.now() - effectiveOrder.placedAt.getTime()) / 1000);

  return {
    order_id: effectiveOrder.id,
    restaurant_id: effectiveOrder.restaurantId,
    restaurant_name: effectiveOrder.restaurantName,
    status: effectiveOrder.status as OrderStatus,
    can_cancel: effectiveOrder.status === "PLACED" || effectiveOrder.status === "ACCEPTED",
    total_amount: effectiveOrder.totalAmount,
    eta_minutes: effectiveOrder.etaMinutes,
    delivery_address: effectiveOrder.deliveryAddress,
    placed_at: effectiveOrder.placedAt.toISOString(),
    cancelled_at: effectiveOrder.cancelledAt?.toISOString() ?? null,
    cancel_reason: effectiveOrder.cancelReason,
    elapsed_seconds: elapsedSeconds,
    progress_step: statusIdx >= 0 ? statusIdx + 1 : 0,
    total_steps: TIMELINE_ORDER.length,
    items: items.map((i) => ({
      dish_id: i.dishId,
      name: i.dishName,
      unit_price: i.unitPrice,
      quantity: i.quantity,
      line_total: i.unitPrice * i.quantity,
    })),
  };
}
