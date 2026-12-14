// The page's entry (the base bundle the web surface builds from it at the first page request): Chord's page host with
// p4's web modules, the shared packages listed in `KINDS.web` (`web-modules.ts`), and the base's page facet
// (`page-facet.ts`), which serves the registries every page has (`PageRoot`, `PageConnection`, `Components`,
// `LinkBase`) and follows a plain click on a link to an address of the page's own in place (`followLinks`), with the
// connection its link reports. It renders the one slot, `PageRoot`, which the chrome plugin fills; everything else on
// the page is a plugin. Light and dark follow the system through Elanor's tokens, so Chord's own themes are off.
// Signing in: the page connects with the token a sign-in provider's route left in `localStorage`, as its link's second
// subprotocol (the server answers the first, so the token is never echoed); no cookie. The token read at the start is
// the page's for its life: its link, its reconnects and its Sign out use it (Sign out reads it from this tab's
// `PAGE_SIGN_IN_STORAGE`). Without a token it shows itself signed out, in its one React root, and runs no plugin: the
// plugins' scripts for a page with no sign-in speak for it (`SignedOutPageScripts`, put into the page's HTML by the
// server, run by the head's own read of the token, which the entry follows). Once the server refuses its token (asked
// before each reconnect), it forgets the token only while it is still the one kept (another tab may have kept a new
// one) and loads again, as Sign out does: every signed-out page is one started without a token. It registers the
// service worker (`public/sw.js`), which keeps the page and its code so the app starts without the network.

import "./page.css";
import { HostProvider } from "@earendil-works/chord/react";
import { startPage } from "@earendil-works/chord/web";
import * as ElanorMarkdown from "@earendil-works/elanor-markdown/react";
import * as Elanor from "@earendil-works/elanor-react";
import type { ConnectionState, P4Principal } from "@earendil-works/p4/v1";
import { useRegistry } from "@earendil-works/p4/v1/web";
import { PageRoot } from "@earendil-works/p4/v1/web/kit";
import type { ReactNode } from "react";
import * as ReactDomClient from "react-dom/client";
import { CodeTokenizerContext } from "../api/v1/web/code-colors.ts";
import { startPageHistory } from "../api/v1/web/route.ts";
import {
	forgetSignIn,
	HEAD_SIGNED_OUT,
	LINK_PROTOCOL,
	PAGE_SIGN_IN_STORAGE,
	SIGN_IN_STORAGE,
	SIGNED_IN_PATH,
	TOKEN_PROTOCOL,
} from "../app.ts";
import { thingsPageFacet } from "../things/page-registries.ts";
import { pageEngines } from "./engines.ts";
import { type ConnectionFeed, pageFacet } from "./page-facet.ts";
import { SignedOut } from "./signed-out.tsx";
import { TooOld } from "./too-old.tsx";
import { WEB_MODULES } from "./web-modules.ts";

/** The connection's state, kept from the first report on: the page facet's object may go live after it. */
let connection: ConnectionState = "connecting";
let setConnection: ((state: ConnectionState) => void) | undefined;

/** The connection as the base's page facet reads it: its state now, and its object's setter for the next ones. */
const CONNECTION: ConnectionFeed = {
	now: () => connection,
	follow: (set) => {
		setConnection = set;
	},
};

/** The page's one React root (the entry's page template has the element): the page, or the signed-out view. */
const root = ReactDomClient.createRoot(document.getElementById("root")!);

// One provider shares the engine instances and their loaded libraries across plugins.
const ENGINES = pageEngines();

/**
 * Renders `page` into the page's root. The page's CSP (`style-src 'self'`) blocks the inline `<style>` Base UI renders
 * to hide native scrollbars, so it renders none: Elanor's own CSS carries those rules for its parts (only Elanor's
 * scroll area and dropdown use them). One provider here covers every plugin: the Base UI parts on the page are the page
 * bundle's (Elanor's and the host packages), one instance with one context; so are Elanor's Markdown and its engines,
 * and the code colors sharing their Shiki (`useCodeColors`).
 */
function show(page: ReactNode): void {
	root.render(
		<Elanor.CSPProvider disableStyleElements>
			<ElanorMarkdown.MarkdownEnginesProvider engines={ENGINES.markdown}>
				<CodeTokenizerContext value={ENGINES.code}>{page}</CodeTokenizerContext>
			</ElanorMarkdown.MarkdownEnginesProvider>
		</Elanor.CSPProvider>,
	);
}

/**
 * The server refused `token`, the page's sign-in: forgets it (`forgetSignIn`), then loads the page again, as Sign out
 * does: signed out, or signed in with a token another tab kept.
 */
function refused(token: string): void {
	forgetSignIn(token);
	location.reload();
}

/**
 * Whether the page's token still signs it in, asked before each reconnect: `false` once the server refuses it (the page
 * loads again without it); a server that doesn't answer is retried.
 */
async function stillSignedIn(token: string): Promise<boolean> {
	const response = await fetch(SIGNED_IN_PATH, { headers: { Authorization: `Bearer ${token}` } }).catch(
		() => undefined,
	);
	if (response?.status !== 401) return true;
	refused(token);
	return false;
}

/** The page: the chrome's root once its plugin loaded. */
function Root() {
	const Page = useRegistry(PageRoot);
	return Page === undefined ? null : <Page />;
}

// The head read the page's sign-in once and ran the plugins' signed-out scripts by that read (`HEAD_SIGNED_OUT`): the
// page follows it, so it never shows itself signed out without them, nor runs its plugins beside them.
const signedOut = document.documentElement.hasAttribute(HEAD_SIGNED_OUT);
const token = signedOut ? null : localStorage.getItem(SIGN_IN_STORAGE);
// The page's history moves through the Navigation API (`page-history.ts`), which every browser p4 serves has (Chrome
// 102, Safari 26.2, Firefox 147): a feature check, since an older one has none.
if (!("navigation" in window)) {
	show(<TooOld />);
} else {
	// The page's history before anything reads it: one owner and its sheets, the entry keyed (each document its own
	// screens), through `/v1/web`, the plugins' copy of the base's modules.
	startPageHistory();
	// The app starts without the network once opened (`public/sw.js`: the page and its code, no data). A browser or host
	// without service workers (an insecure origin, an app's web view) runs the page as before: a feature check.
	if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => {});
	// This document's sign-in for its life (an earlier document of the tab may have left another).
	if (signedOut) {
		sessionStorage.removeItem(PAGE_SIGN_IN_STORAGE);
		show(<SignedOut />);
	} else if (token === null) {
		// Another tab forgot the token the head read: loaded again, the page starts signed out with the scripts.
		location.reload();
	} else {
		sessionStorage.setItem(PAGE_SIGN_IN_STORAGE, token);
		start(token);
	}
}

/** Starts the page signed in with `token`: what its link and its Sign out use, whatever storage keeps later. */
function start(token: string): void {
	void startPage<P4Principal>({
		connect: () =>
			new WebSocket(`${location.origin.replace(/^http/, "ws")}/chord`, [LINK_PROTOCOL, `${TOKEN_PROTOCOL}${token}`]),
		canRetry: () => stillSignedIn(token),
		// Exactly the web kind's host packages (`KINDS.web`: `web-modules.ts`).
		modules: WEB_MODULES,
		core: [
			{ name: "pi.page", facet: pageFacet(CONNECTION) },
			{ name: "pi.things", facet: thingsPageFacet },
		],
		themes: false,
		onConnection: (state) => {
			connection = state;
			setConnection?.(state);
		},
		render: (host) => {
			show(
				<HostProvider host={host}>
					<Root />
				</HostProvider>,
			);
		},
	});
}
