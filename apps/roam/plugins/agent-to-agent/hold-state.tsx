// A hold's or a list's state other than ready, as the agent to agent plugin's parts draw it (page.md, "Holds"):
// nothing while loading, the neutral "Not available" for a refusal, a failure's words.

import { ErrorLine, NotAvailable, type WholeHold } from "@earendil-works/pi-roam/v1/web";

/** A hold's or a list's states but ready (a hold's own, word for word). */
type NotReady = Exclude<WholeHold<unknown>, { readonly kind: "ready" }>;

/** `hold`'s state while it isn't ready (see the file's head). */
export function HoldState({ hold }: { readonly hold: NotReady }) {
	switch (hold.kind) {
		case "loading":
			return null;
		case "unavailable":
			return <NotAvailable />;
		case "failed":
			return <ErrorLine text={hold.error} />;
	}
}
