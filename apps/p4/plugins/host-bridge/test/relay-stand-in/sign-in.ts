// How the relay stand-in signs the owner in: p4's page starts only with a sign-in token in its origin's storage, so a
// page relayed from Radius first visits the stand-in's sign-in provider (`/_p4/sign-in/radius/`). For a request
// this relay verified (Radius opened its channel for the server's owner, `link.ts`), it makes a fresh owner link with
// the base's `owner-link` command (the sign-in plugin's, as `p4 owner-link` asks it) and redirects the browser there on
// the public origin (the link's path and fragment: a browser keeps a `Location`'s fragment), so the sign-in is the
// owner provider's own (the machine's owner, its sign-in labelled and revoked as any); any other request is refused
// (403). Making the link drops an owner link `p4` asked for before (one at a time). Part of the relay stand-in
// (`server.ts` says what it is for).

import { type P4Principal, plugin, type StoreSelf } from "@earendil-works/p4/v1";
import { type HttpRequest, ServerCommands } from "@earendil-works/p4/v1/server";
import { SignInProviders } from "@earendil-works/p4/v1/server/sign-in";
import { RELAY } from "./admission.ts";

const relayStandInPlugin = plugin("pi.relay-stand-in");

/**
 * The provider's name, and so its route's prefix: `/_p4/sign-in/radius/`, the well-known sign-in URL the Radius shell
 * sends a signed-out frame to (ERNDL-1474, section 6), which Radius's p4 plugin serves in its place (ERNDL-721).
 */
export const PROVIDER = "radius";

/** The stand-in's texts (its provider's title; the sign-ins it leads to are the owner provider's). */
const messages = relayStandInPlugin.messages({ en: { title: "Radius relay stand-in" } });

/** Contributes the stand-in's sign-in provider on `self`. */
export function serveSignIn(self: StoreSelf<P4Principal>): void {
	const commands = self.registry(ServerCommands);
	self.contribute(SignInProviders, {
		name: PROVIDER,
		title: messages.message("title"),
		routes: {
			"GET /": async (request, ctx) => {
				if (!relayed(request)) return { kind: "error", status: 403 };
				const ownerLink = commands.value.get("owner-link");
				if (ownerLink === undefined) return { kind: "error", status: 503 };
				// The sign-in plugin's command answers the link as text:
				// `http://127.0.0.1:<port>/_p4/sign-in/owner/#<token>`.
				const link = new URL((await ownerLink.run(ctx)) as string);
				return { kind: "redirect", to: `${link.pathname}${link.hash}` };
			},
		},
	});
}

/** Whether `request` came through this relay: one the stand-in marked (`admission.ts`), so opened for the owner. */
function relayed(request: HttpRequest): boolean {
	return request.provenance.kind === "relayed" && request.provenance.relay === RELAY;
}
