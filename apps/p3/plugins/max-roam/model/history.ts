// A transcript gap's type and stable key (ported from the source's history.ts; the gap-filling TranscriptStore
// itself was not ported — the target app has no such store).
import type { TranscriptItem } from "@earendil-works/pi-durable";

/** A gap of the transcript: entries between `after` and `upTo` are not loaded. */
export type Gap = Extract<TranscriptItem, { kind: "gap" }>;

/** A gap's stable key, also its transcript row's. */
export const gapKey = (gap: Gap): string => `gap-${gap.after}`;
