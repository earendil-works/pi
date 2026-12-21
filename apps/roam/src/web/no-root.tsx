// The page once its plugins loaded and none fills its root (`PageRoot`: the chrome's build failed, its script threw in
// this browser, or it isn't installed): a notice with the command line's repair instead of a blank page. It names no
// plugin of its own and never says to turn one off: the plugin that fills the root is required.

import { EmptyState, Layout } from "@earendil-works/elanor-react";
import { messages } from "./messages.ts";

/** What the page shows when no plugin fills its root: what happened, and the repair at the command line. */
export function NoRoot() {
	return (
		<Layout.Root className="pi-roam-no-root">
			<Layout.Main>
				<EmptyState.Root>
					<EmptyState.Body>
						<EmptyState.Copy>
							<EmptyState.Title level={1}>{messages("noRoot")}</EmptyState.Title>
							<EmptyState.Description>{messages("noRootRepair")}</EmptyState.Description>
						</EmptyState.Copy>
					</EmptyState.Body>
				</EmptyState.Root>
			</Layout.Main>
		</Layout.Root>
	);
}
