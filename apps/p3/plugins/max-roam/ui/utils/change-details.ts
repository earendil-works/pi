// The details of a change event as Base UI's components give them (`cancel`, `allowPropagation`, `trigger`), built here:
// Base UI's own builder is in its internals, which are no host package. The same object Base UI 1.8's
// `createChangeEventDetails` makes, so an owner reads p3's components' changes as it reads Base UI's.

import type { BaseUIChangeEventDetails } from "@base-ui/react/types";

/** Change event details with `reason`, `event` (a stand-in event without one), `trigger` and `custom`'s properties. */
export function changeEventDetails<Reason extends string, Custom extends object = Record<never, never>>(
	reason: Reason,
	event: Event | undefined,
	trigger: Element | undefined,
	custom: Custom,
): BaseUIChangeEventDetails<Reason, Custom> {
	let canceled = false;
	let propagates = false;
	const details = {
		reason,
		event: event ?? new Event("base-ui"),
		cancel() {
			canceled = true;
		},
		allowPropagation() {
			propagates = true;
		},
		get isCanceled() {
			return canceled;
		},
		get isPropagationAllowed() {
			return propagates;
		},
		trigger,
		...custom,
	};
	// The same shape as Base UI's: its type maps each reason to its native event's, which a builder cannot narrow.
	return details as unknown as BaseUIChangeEventDetails<Reason, Custom>;
}
