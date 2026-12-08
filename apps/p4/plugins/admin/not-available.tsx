// "Not available" (target §21, "Fewer ticks"): what a tab shows for a target this reader may not open, or that is gone,
// and the Plugins tab for anyone but an owner: a lock and one neutral line, naming nothing of the target.

import { EmptyState } from "@earendil-works/elanor-react";
import { LockIcon, useMessages } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";

/** The neutral "Not available" state, with its lock. */
export function NotAvailable() {
	const { t } = useMessages(messages);
	return (
		<EmptyState.Root data-admin-not-available="">
			<EmptyState.Illustration>
				<LockIcon aria-hidden />
			</EmptyState.Illustration>
			<EmptyState.Body>
				<EmptyState.Copy>
					<EmptyState.Title level={2}>{t("notAvailable")}</EmptyState.Title>
				</EmptyState.Copy>
			</EmptyState.Body>
		</EmptyState.Root>
	);
}
