// The steps view as tests name it: a finished tool call as a test writes it, the run's line that opens the steps, and a
// step by its place. For the page tests (`steps-page.ts`) and the component tests, which run in the page.

import type { JsonObject, JsonValue } from "@earendil-works/pi-roam/v1";

/** A diagnostic as Durable records it. */
export type Diagnostic = {
	readonly severity: "info" | "warn" | "error";
	readonly message: string;
	readonly code?: string;
};

/** A finished call: its tool and arguments, its own output, and how it ended. */
export type Written = {
	readonly tool: string;
	readonly args: JsonObject;
	readonly result: string;
	readonly isError?: true;
	readonly details?: JsonValue;
	readonly image?: string;
	readonly diagnostics?: readonly Diagnostic[];
	readonly durationMs?: number;
};

/** The run's line (the last one). */
export const LINE = "[data-transcript-activity]";

/** Step `index` (0-based) of the steps view. */
export function step(index: number): string {
	return `[data-transcript-steps] [data-step]:nth-child(${index + 1})`;
}
