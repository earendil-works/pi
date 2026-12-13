// The redirect catcher Auth gives a running flow (pi-ai's `AuthInteraction.catchRedirect`): the browser comes back from
// the provider's page to Pi's own callback route (`CALLBACK_PATH`) on the origin Chord admitted the attempt's HTTP start
// from, and the return matched there (`OAuthReturnReceiver`: by state, origin and path, once) gives the flow the address
// the browser reached. It catches only for a flow that sends a `state` (returns are routed by it), and only an address
// the provider accepts: `loopback` on a loopback page with a port, `any` there or on https, `exact` never (it is the
// flow's own). Otherwise it answers undefined and the flow listens itself. The flow's abort or the attempt's end closes it.

import type { AuthRedirect, AuthRedirectAccepts, AuthRedirectRequest } from "@earendil-works/p4/v1";
import type { OAuthReturnHandler } from "./contract.server.ts";
import { CALLBACK_PATH } from "./own.ts";

/** The catcher of an attempt started from the admitted origin `origin`, ending with `attempt`. */
export function redirectCatcher(
	origin: string,
	returns: OAuthReturnHandler,
	attempt: AbortSignal,
): (request: AuthRedirectRequest) => Promise<AuthRedirect | undefined> {
	return async ({ accepts, state, signal }) => {
		if (state === undefined || !accepted(accepts, new URL(origin))) return undefined;
		const uri = new URL(CALLBACK_PATH, origin).href;
		const stop = AbortSignal.any([signal, attempt]);
		const address = returns.expect({ state, redirectUrl: uri }, stop).response.then((returned) => {
			const url = new URL(uri);
			if (returned === null) {
				// The wait closed: the flow no longer waits, and reads nothing.
				if (stop.aborted) throw new Error("Signing in ended.");
				// The provider's denial (its own words stay out), as a pasted address would carry it: the flow fails as
				// it fails a denial, in its own words.
				url.searchParams.set("state", state);
				url.searchParams.set("error", "access_denied");
				return url.href;
			}
			for (const [key, value] of Object.entries(returned)) url.searchParams.set(key, value);
			return url.href;
		});
		// The flow stops observing it once it stopped waiting (a pasted code won).
		address.catch(() => undefined);
		return { uri, wait: () => address };
	};
}

/** Whether a provider accepting `accepts` takes Pi's callback on `origin`. */
function accepted(accepts: AuthRedirectAccepts, origin: URL): boolean {
	const loopback =
		origin.protocol === "http:" && ["localhost", "127.0.0.1"].includes(origin.hostname) && origin.port !== "";
	switch (accepts.type) {
		case "exact":
			return false;
		case "loopback":
			return loopback && (accepts.path === undefined || accepts.path === CALLBACK_PATH);
		case "any":
			return loopback || origin.protocol === "https:";
	}
}
