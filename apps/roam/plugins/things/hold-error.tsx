// The words of a page read that didn't come (page.md's four states): a failure's words, a refusal's (`why`) or the
// neutral "Not available" when it came without words; nothing while it loads or once it is ready.

import { thingsMessages as messages } from "@earendil-works/pi-roam/v1";
import { useMessageText } from "@earendil-works/pi-roam/v1/web";
import { ErrorLine } from "./error-line.tsx";

/** A read's state as `HoldError` reads it: a hold's (`useHeld`), or a list hook's that answers the same four. */
export type ReadState =
	| { readonly kind: "loading" | "ready" }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "unavailable"; readonly why: string | undefined };

/** Read `hold`'s failure or refusal in words (`ErrorLine`); nothing for one loading or ready. */
export function HoldError({ hold }: { readonly hold: ReadState }) {
	const text = useMessageText();
	switch (hold.kind) {
		case "failed":
			return <ErrorLine text={hold.error} />;
		case "unavailable":
			return <ErrorLine text={hold.why ?? text(messages.message("notAvailable"))} />;
		case "loading":
		case "ready":
			return null;
	}
}
