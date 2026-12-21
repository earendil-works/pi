// The page signed out (no token, or one the server refused), rendered in the page's one React root without a host.

import { EmptyState, Layout } from "@earendil-works/elanor-react";
import { messages } from "./messages.ts";

/** What the page shows signed out: a title and how to sign in. */
export function SignedOut() {
	return (
		<Layout.Root className="pi-roam-signed-out">
			<Layout.Main>
				<EmptyState.Root>
					<EmptyState.Body>
						<EmptyState.Copy>
							<EmptyState.Title level={1}>{messages("signedOut")}</EmptyState.Title>
							<EmptyState.Description>{messages("signInHere")}</EmptyState.Description>
							<EmptyState.Description>{messages("ownerLink")}</EmptyState.Description>
						</EmptyState.Copy>
					</EmptyState.Body>
				</EmptyState.Root>
			</Layout.Main>
		</Layout.Root>
	);
}
