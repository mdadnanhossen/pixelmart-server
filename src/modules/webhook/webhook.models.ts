
import { Schema, model } from "mongoose";

/**
 * Webhook/IPN idempotency ledger.
 *
 * Every gateway callback is recorded under a unique event id BEFORE its
 * side effects run, so replays (Stripe retries, duplicate IPNs) can be
 * detected and skipped:
 *   - Stripe   eventId = event.id (evt_…)
 *   - SSLCommerz IPN eventId = sslcommerz:<val_id>
 */
export type WebhookEventStatus =
  | "processing"
  | "processed"
  | "failed"
  | "flagged";

export interface IWebhookEvent {
  eventId: string;
  provider: "stripe" | "sslcommerz";
  type: string;
  status: WebhookEventStatus;
  /** Short sanitized note (e.g. "amount mismatch") — never secrets. */
  detail?: string;
  processedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const webhookEventSchema = new Schema<IWebhookEvent>(
  {
    eventId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

    provider: {
      type: String,
      enum: ["stripe", "sslcommerz"],
      required: true,
    },

    type: {
      type: String,
      required: true,
      trim: true,
    },

    status: {
      type: String,
      enum: ["processing", "processed", "failed", "flagged"],
      default: "processing",
      required: true,
    },

    detail: { type: String, trim: true, maxlength: 300 },
    processedAt: { type: Date },
  },
  {
    timestamps: true,
  }
);

webhookEventSchema.index({ provider: 1, type: 1, createdAt: -1 });

const WebhookEvent = model<IWebhookEvent>("WebhookEvent", webhookEventSchema);

export default WebhookEvent;
