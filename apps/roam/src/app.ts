// What Pi Roam is to its base, its API and its tests: its API package and versions, its facet kinds and its principals.
// A principal is who someone is, never what they may do: that (being the owner among it) is data of apps and plugins,
// read live by admissions. The API's modules ship this file.

import { lit, obj, opt, type Static, str, union } from "@earendil-works/chord";
import { type CallerKey, PersonId, SessionId, SignInId } from "./api/v1/shared/ids.ts";

/**
 * Who someone is in Pi Roam: a person (an owner is one: their row in the things store has the owner flag), a session's
 * worker, or the server. A person signed in carries the sign-in it came with (`signIn`, its id): the base records each
 * link under it, so a revoke closes that sign-in's links; absent for a person server code acts as.
 */
export const PiRoamPrincipal = union([
	obj({ kind: lit("person"), person: PersonId, name: str(), signIn: opt(SignInId) }),
	obj({ kind: lit("worker"), session: SessionId }),
	obj({ kind: lit("server") }),
]);

/** Who someone is in Pi Roam (see `PiRoamPrincipal`). */
export type PiRoamPrincipal = Static<typeof PiRoamPrincipal>;

/** Pi Roam's API: its package and its versions (newest first). */
export const API = { name: "@earendil-works/pi-roam", versions: ["v1"] } as const;

/**
 * The facet kinds a plugin may have: one file per kind (`server.ts`, `worker.ts`, `web.tsx`), each with its host
 * packages. A web facet gets React and Elanor from the page (one instance each, the versions Pi Roam ships), so a third
 * party's plugin type-checks against them and inlines neither. Icons are not a host package: the whole set would be
 * 695 KB gzipped in every page; `/v1/web` exports the icons Pi Roam offers by name. React DOM and the Base UI parts
 * Elanor is built on (Elanor's own copy, the version Pi Roam pins with it) come from the page too: a plugin's own copy
 * of either has its own React contexts, which Elanor's components around it cannot reach (a Base UI part from a second
 * copy inside an Elanor collapsible or dropdown finds no root). Marked, the markdown lexer, too: a built-in plugin has
 * no packages of its own. Elanor's Markdown too (its components and its parser, which take the page's Marked as their
 * peer), which holds Elanor's components and React's contexts the same way. A further Base UI part or React DOM entry
 * point is never a plugin's own dependency (bundled, it is a second copy; Chord's build refuses it): it is added here, a
 * base change.
 */
export const KINDS = {
	server: { platform: "node", hostPackages: ["@earendil-works/pi-roam/v1", "@earendil-works/pi-roam/v1/server"] },
	worker: { platform: "node", hostPackages: ["@earendil-works/pi-roam/v1", "@earendil-works/pi-roam/v1/worker"] },
	web: {
		platform: "browser",
		hostPackages: [
			"@earendil-works/pi-roam/v1",
			"@earendil-works/pi-roam/v1/web",
			"@earendil-works/pi-roam/v1/web/kit",
			"react",
			"react/jsx-runtime",
			"react-dom",
			"react-dom/client",
			"@earendil-works/elanor-react",
			"marked",
			"@earendil-works/elanor-markdown/core",
			"@earendil-works/elanor-markdown/react",
			"@base-ui/react/accordion",
			"@base-ui/react/autocomplete",
			"@base-ui/react/button",
			"@base-ui/react/collapsible",
			"@base-ui/react/context-menu",
			"@base-ui/react/popover",
			"@base-ui/react/tooltip",
		],
	},
} as const;

/** The server's principal. */
export const SERVER: PiRoamPrincipal = { kind: "server" };

/** The principal of session `session`'s worker. */
export function workerPrincipal(session: SessionId): PiRoamPrincipal {
	return { kind: "worker", session };
}

/**
 * A caller as a params value (params are flat strings): `server`, `person:<id>`, `worker:<session>`. The route's
 * admission asks `SessionAccess` with it (target-api.md §9). It is every host's principal key too (`principalKey`): one
 * person is one caller on every device, whatever their sign-in (Chord's default key, the whole principal as JSON, would
 * split their objects per sign-in).
 */
export function callerKey(principal: PiRoamPrincipal): CallerKey {
	// The one writer of a principal's caller key (the things layer's `callerKeyOf` writes the same texts of a caller).
	switch (principal.kind) {
		case "server":
			return "server" as CallerKey;
		case "person":
			return `person:${principal.person}` as CallerKey;
		case "worker":
			return `worker:${principal.session}` as CallerKey;
	}
}

/**
 * Where a page keeps its sign-in's token (`localStorage`, origin-scoped: scheme, host and port), which a
 * sign-in provider's route answers and the page sends as its link's subprotocol.
 */
export const SIGN_IN_STORAGE = "pi.sign-in";

/**
 * The attribute the page's head sets on `<html>` when it read no sign-in in `SIGN_IN_STORAGE` and so ran the plugins'
 * scripts for a page with no sign-in (`src/server.ts`): the page's entry follows that one read, so the two agree.
 */
export const HEAD_SIGNED_OUT = "data-pi-roam-signed-out";

/**
 * Where a page keeps the token it started with (`sessionStorage`, this tab's): the sign-in its link uses and its Sign
 * out ends, whatever another tab keeps in `SIGN_IN_STORAGE` later. Storage, not a module's variable: the page's entry
 * and `/v1/web` may be two copies of the base's modules (a release's `/v1/web` is built, its entry is source).
 */
export const PAGE_SIGN_IN_STORAGE = "pi-roam.page-sign-in";

/**
 * Forgets `token`, a page's sign-in, while the origin still keeps it: another tab may have kept a new one meanwhile
 * (storage is the origin's), which stays. Browser only: Sign out's and a refused sign-in's step before the page loads
 * again.
 */
export function forgetSignIn(token: string): void {
	if (localStorage.getItem(SIGN_IN_STORAGE) === token) localStorage.removeItem(SIGN_IN_STORAGE);
}

/**
 * The subprotocol a page offers first, which the server answers (so the token's own subprotocol is never echoed). The
 * server answers whichever name a link offers first: the name is the page's to choose.
 */
export const LINK_PROTOCOL = "pi-roam";

/** The prefix of the subprotocol that carries a page's token: `pi.token.<token>`. */
export const TOKEN_PROTOCOL = "pi.token.";

/**
 * Where the base's own routes live (the page's sign-in check, signing in and out, the invite page): `/_pi-roam/` and
 * below, also under `OLD_BASE_PREFIX`. Plugins' routes live under `/x/<plugin>/`.
 */
export const BASE_PREFIX = "/_pi-roam/";

/**
 * The base routes' old prefix, every one of them served there too (`baseRoutes`): the desktop apps released before
 * the rename ask there (`/_p4/signed-in`, a relayed Pi's sign-in under `/_p4/sign-in/`) and a relay's shell opens its
 * sign-in there. No relay is asked for a route under it (`PiRelays`). It goes once neither asks there
 * (`docs/install.md`, "Open").
 */
export const OLD_BASE_PREFIX = "/_p4/";

/**
 * Where an invite link points (`Workspace.invite` answers it, the secret after `#`): the base's address of an invite;
 * the sign-in plugin serves the page behind it and the redemption it posts.
 */
export const INVITE_PATH = `${BASE_PREFIX}invite/`;

/**
 * The sign-in plugin's routes that put Pi on an iPhone's home screen: the page with the steps, and below it `open`,
 * where an icon signs in (`src/home-screen-head.ts`).
 */
export const HOME_SCREEN_PATH = `${BASE_PREFIX}sign-in/home-screen/`;

/** The name of an icon's one-time start in its address's fragment: `/#home-screen=<secret>`. */
export const HOME_SCREEN_START = "home-screen";

/** The base's route a page asks whether its token still signs it in, before it reconnects: 401 once it doesn't. */
export const SIGNED_IN_PATH = `${BASE_PREFIX}signed-in`;

/**
 * The sign-in plugin's route a page signs out at: it ends the sign-in the request is authenticated as (204), so the
 * answer arrives over HTTP while that sign-in's links close.
 */
export const SIGN_OUT_PATH = `${BASE_PREFIX}sign-out`;
