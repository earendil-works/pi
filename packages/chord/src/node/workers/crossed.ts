// Errors and reload reports as they cross a worker's control channel: `{ message, code?, reason? }`, never a stack or a
// cause.

import { ChordError, type FailureCause, isChordError } from "../../data/index.ts";
import { chordErrorFromJson, thrownMessage } from "../../data/internal.ts";
import type { ReloadReport } from "../../host/index.ts";

/** An error as it crosses: its message, and a ChordError's code and reason. */
export type CrossedError = { readonly message: string; readonly code?: string; readonly reason?: string };

/** A reload report as it crosses: its errors crossed. */
export type CrossedReport = {
	readonly plugins: ReloadReport["plugins"];
	readonly failed: readonly { readonly plugin: string; readonly error: CrossedError }[];
	readonly objects: readonly { readonly object: string; readonly kind: string; readonly cause?: CrossedCause }[];
};

/** A failure cause as it crosses. */
type CrossedCause = { readonly kind: FailureCause["kind"]; readonly error: CrossedError };

/** `error` as it crosses; never throws, whatever plugin code threw. */
export function crossed(error: unknown): CrossedError {
	return { message: thrownMessage(error), ...crossedCode(error) };
}

/**
 * A thrown ChordError's code and reason, each read once, when both reads succeed and give strings: a thrown value may be
 * a revoked proxy (the `instanceof` throws) or have throwing or non-string getters, and only strings cross.
 */
function crossedCode(error: unknown): { readonly code?: string; readonly reason?: string } {
	try {
		if (!isChordError(error)) return {};
		const code: unknown = error.code;
		const reason: unknown = error.reason;
		if (typeof code !== "string") return {};
		return typeof reason === "string" ? { code, reason } : { code };
	} catch {
		return {};
	}
}

/** A crossed error as an error again: a ChordError when its code is one, an `Error` otherwise. */
export function uncrossed(error: CrossedError): Error {
	if (error.code === undefined) return new Error(error.message);
	try {
		return chordErrorFromJson({
			code: error.code,
			message: error.message,
			...(error.reason === undefined ? {} : { reason: error.reason }),
		});
	} catch {
		return new Error(error.message);
	}
}

/** `report` as it crosses. */
export function crossedReport(report: ReloadReport): CrossedReport {
	return {
		plugins: report.plugins,
		failed: report.failed.map(({ plugin, error }) => ({ plugin, error: crossed(error) })),
		objects: report.objects.map((each) =>
			each.kind === "parked"
				? {
						object: each.object,
						kind: each.kind,
						cause: { kind: each.cause.kind, error: crossed(each.cause.error) },
					}
				: each,
		),
	};
}

/** A crossed report as a report again. */
export function uncrossedReport(report: CrossedReport): ReloadReport {
	return {
		plugins: report.plugins,
		failed: report.failed.map(({ plugin, error }) => ({ plugin, error: uncrossed(error) })),
		objects: report.objects.map(({ object, kind, cause }) => {
			if (cause === undefined)
				return { object, kind: kind as Exclude<ReloadReport["objects"][number]["kind"], "parked"> };
			const error = uncrossed(cause.error);
			// A parked object's cause is a ChordError on the worker; one that crossed without a code is wrapped as one.
			const chord = isChordError(error) ? error : new ChordError({ code: "unavailable", message: error.message });
			return { object, kind: "parked", cause: { kind: cause.kind, error: chord } as FailureCause };
		}),
	};
}
