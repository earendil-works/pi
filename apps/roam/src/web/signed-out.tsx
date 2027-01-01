// The page signed out (no token, or one the server refused), rendered in the page's one React root without a host.

import { ButtonLink, EmptyState, Layout } from "@earendil-works/elanor-react";
import { HOME_SCREEN_PATH } from "../app.ts";
import { PI_ICON } from "../home-screen-head.ts";
import { messages } from "./messages.ts";

/**
 * What the page shows signed out: a title and how to sign in. In an icon on an iPhone's home screen no sign-in link
 * opens, as it goes to Safari: there it says how to get an icon that signs itself in, with a button into Safari.
 */
export function SignedOut() {
	const isIcon = sessionStorage.getItem(PI_ICON) !== null;
	return (
		<Layout.Root className="pi-roam-signed-out">
			<Layout.Main>
				<EmptyState.Root>
					<EmptyState.Body>
						<EmptyState.Copy>
							<EmptyState.Title level={1}>{messages("signedOut")}</EmptyState.Title>
							{isIcon ? (
								<EmptyState.Description>{messages("signedOutIcon")}</EmptyState.Description>
							) : (
								<>
									<EmptyState.Description>{messages("signInHere")}</EmptyState.Description>
									<EmptyState.Description>{messages("ownerLink")}</EmptyState.Description>
								</>
							)}
						</EmptyState.Copy>
						{isIcon ? (
							<EmptyState.Actions>
								{/* iOS opens the address after `x-safari-` in Safari, without a question. */}
								<ButtonLink
									data-home-screen-safari=""
									hierarchy="primary"
									href={`x-safari-${location.origin}${HOME_SCREEN_PATH}`}
								>
									{messages("openSafari")}
								</ButtonLink>
							</EmptyState.Actions>
						) : null}
					</EmptyState.Body>
				</EmptyState.Root>
			</Layout.Main>
		</Layout.Root>
	);
}
