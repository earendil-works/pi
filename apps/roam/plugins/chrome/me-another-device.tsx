// The Sign in another device section of the person's own modal route: the sign-in plugin's `SignInAnotherDevice`,
// its one-time link made as the section opens (so the row opens the link, its Copy and QR code, at once), in the
// column the other sections use. Each opening makes a new link, which replaces the one before.

import { SignInAnotherDevice } from "@earendil-works/pi-roam/v1/web/sign-in";
import sections from "./me-sections.module.css";

/** The section (see the file's head). */
export function AnotherDevice() {
	return (
		<div className={sections.body} data-another-device="">
			<SignInAnotherDevice start="link" />
		</div>
	);
}
