// "Not available": what a host shows for a target or view this reader may not open, or that is gone (target §21,
// "Fewer ticks"): a lock and one neutral line, naming nothing (no name, kind or icon of the target reaches the page);
// and the line for a person or group no view is registered for.

import { EmptyState } from "@earendil-works/elanor-react";
import { LockIcon } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";
import { useMessageText } from "./texts.ts";

/** The neutral "Not available" state, with its lock. */
export function NotAvailable() {
	const text = useMessageText();
	return (
		<EmptyState.Root data-things-not-available="">
			<EmptyState.Illustration>
				<LockIcon aria-hidden />
			</EmptyState.Illustration>
			<EmptyState.Body>
				<EmptyState.Copy>
					<EmptyState.Title level={2}>{text(messages.message("notAvailable"))}</EmptyState.Title>
				</EmptyState.Copy>
			</EmptyState.Body>
		</EmptyState.Root>
	);
}

/** The state of a target no registered view shows (a person or group before any plugin registers their view). */
export function NoView() {
	const text = useMessageText();
	return (
		<EmptyState.Root data-things-no-view="">
			<EmptyState.Body>
				<EmptyState.Copy>
					<EmptyState.Description>{text(messages.message("noView"))}</EmptyState.Description>
				</EmptyState.Copy>
			</EmptyState.Body>
		</EmptyState.Root>
	);
}
