// The page in a browser too old for it (one without the Navigation API, which the page's history moves through):
// Elanor's empty state on the canvas, as the page signed out shows itself, its words the page's messages. It renders in
// the page's one React root without a host.

import { EmptyState, Layout } from "@earendil-works/elanor-react";
import { messages } from "./messages.ts";

/** What the page shows in a browser too old for it: a title and what to use instead. */
export function TooOld() {
	return (
		<Layout.Root className="p4-too-old">
			<Layout.Main>
				<EmptyState.Root>
					<EmptyState.Body>
						<EmptyState.Copy>
							<EmptyState.Title level={1}>{messages("tooOld")}</EmptyState.Title>
							<EmptyState.Description>{messages("updateBrowser")}</EmptyState.Description>
						</EmptyState.Copy>
					</EmptyState.Body>
				</EmptyState.Root>
			</Layout.Main>
		</Layout.Root>
	);
}
