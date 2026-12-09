// The coding app's empty states: one line of text on Elanor's `EmptyState`, with optional actions below it ("Pick a
// project or a session"); "Not available" is the things plugin's `NotAvailable`.

import { EmptyState } from "@earendil-works/elanor-react";
import type { ReactNode } from "react";

/** An empty state with `text`, and `children` (buttons) as its actions. */
export function Empty({
	text,
	data,
	children,
}: {
	readonly text: string;
	readonly data: string;
	readonly children?: ReactNode;
}) {
	return (
		<EmptyState.Root data-coding-empty={data}>
			<EmptyState.Body>
				<EmptyState.Copy>
					<EmptyState.Title level={3}>{text}</EmptyState.Title>
				</EmptyState.Copy>
				{children === undefined ? null : <EmptyState.Actions>{children}</EmptyState.Actions>}
			</EmptyState.Body>
		</EmptyState.Root>
	);
}
