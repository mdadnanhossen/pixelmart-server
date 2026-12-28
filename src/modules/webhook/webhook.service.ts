
import WebhookEvent from "./webhook.models.js";

// MongoDB duplicate key error on the unique eventId index
const isDuplicateKeyError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error as { code?: unknown }).code === 11000;

/** A "processing" row older than this is considered crashed and retried. */
const STALE_PROCESSING_MS = 5 * 60 * 1000;

export type BeginEventResult =
  /** First delivery — the caller should process it. */
  | "new"
  /** Previous attempt failed (or is stale) — safe to process again. */
  | "retry"
  /** Already handled — reply 200 and do nothing. */
  | "duplicate";

/**
 * Idempotency ledger for gateway callbacks.
 *
 * Records the event under its unique id BEFORE side effects run:
 *  - first delivery           → "new"
 *  - already processed/flagged→ "duplicate" (replays are no-ops)
 *  - previous attempt failed
 *    or crashed >5 min ago    → "retry"
 *  - currently in flight      → "duplicate"
 */
const beginEvent = async (input: {
  eventId: string;
  provider: "stripe" | "sslcommerz";
  type: string;
}): Promise<BeginEventResult> => {
  try {
    await WebhookEvent.create({
      eventId: input.eventId,
      provider: input.provider,
      type: input.type,
      status: "processing",
    });
    return "new";
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;
  }

  const existing = await WebhookEvent.findOne({ eventId: input.eventId });
  if (!existing) {
    // Deleted between the insert and the lookup — treat as fresh.
    return "new";
  }

  if (existing.status === "processed" || existing.status === "flagged") {
    return "duplicate";
  }

  if (existing.status === "processing") {
    const age = Date.now() - existing.updatedAt.getTime();
    if (age < STALE_PROCESSING_MS) {
      return "duplicate"; // another delivery is being processed right now
    }
    // Crashed mid-processing → fall through and retry.
  }

  existing.status = "processing";
  existing.detail = undefined;
  await existing.save();
  return "retry";
};

const markProcessed = async (
  eventId: string,
  detail?: string
): Promise<void> => {
  await WebhookEvent.updateOne(
    { eventId },
    {
      $set: {
        status: "processed",
        processedAt: new Date(),
        ...(detail ? { detail: detail.slice(0, 300) } : {}),
      },
    }
  );
};

/** Permanent non-failure decision (e.g. amount mismatch) — never retried. */
const markFlagged = async (eventId: string, detail: string): Promise<void> => {
  await WebhookEvent.updateOne(
    { eventId },
    { $set: { status: "flagged", processedAt: new Date(), detail: detail.slice(0, 300) } }
  );
};

/** Processing failed — the gateway may retry the delivery later. */
const markFailed = async (eventId: string, detail: string): Promise<void> => {
  await WebhookEvent.updateOne(
    { eventId },
    { $set: { status: "failed", detail: detail.slice(0, 300) } }
  );
};

export const WebhookService = {
  beginEvent,
  markProcessed,
  markFlagged,
  markFailed,
};
