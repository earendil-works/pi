// The page's entry, built into the base bundle: Chord's page host with Pi Roam's web modules and the base's page facet.
// It renders the one slot, `PageRoot`, which the chrome plugin fills (a notice with the command line's repair while
// none does); everything else on the page is a plugin. Light
// and dark follow the system through Elanor's tokens, so Chord's own themes are off.
//
// Signing in: the token a sign-in provider's route left in `localStorage` goes as the link's second subprotocol (the
// server answers the first, so the token is never echoed); no cookie. The token read at the start is the page's for
// its life: its link, its reconnects and its Sign out. Without a token the page shows itself signed out and runs no
// plugin; the plugins' signed-out head scripts (`PageHeadScripts`) run from the head's own read of the token, which
// the entry follows. Once the server refuses the token (asked before each reconnect), the page forgets it only while
// it is still the one kept (another tab may have kept a new one) and loads again, as Sign out does: every signed-out
// page is one started without a token.
//
// The service worker (`public/sw.js`) keeps the page and its code so the app starts without the network.
//
// Every report of Chord's page goes to the console, but what concerns a plugin turned off (`quiet-reports.ts`); a
// plugin's web facet that failed to load also goes to the server (`page-plugins.ts`), so the owner and the agents see
// it beside the build failures. Every error the page hits while it runs (a render error, an uncaught error or
// rejection, a `reportError`) goes to the server too (`page-errors.ts`), mapped there to the plugin that threw it.
//
// Each plugin apply's end mounts the page anew (`RemountAtApplies`): nothing made before it keeps a replaced
// generation's code; what the page shows comes back from page state, slots, the address and the held references.

import "./page.css";
import { reloadState } from "@earendil-works/chord";
import { HostProvider, useHost } from "@earendil-works/chord/react";
import { startPage } from "@earendil-works/chord/web";
import * as ElanorMarkdown from "@earendil-works/elanor-markdown/react";
import * as Elanor from "@earendil-works/elanor-react";
import type { ConnectionState, Host, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import type { ReactNode } from "react";
import * as ReactDomClient from "react-dom/client";
import { setReportSink } from "../api/v1/shared/report-sink.ts";
import { CodeTokenizerContext } from "../api/v1/web/code-colors.ts";
import { PageCommandScope } from "../api/v1/web/command-scope.ts";
import { followPageScripts, pageScriptsOf } from "../api/v1/web/page-scripts.ts";
import { RemountAtApplies } from "../api/v1/web/remount.ts";
import { resetFocusOnRemount, startPageHistory } from "../api/v1/web/route.ts";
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
import { NoRoot } from "./no-root.tsx";
import { PageErrorCollector, sendOnHost } from "./page-errors.ts";
import { type ConnectionFeed, pageFacet } from "./page-facet.ts";
import { pagePluginReports } from "./page-plugins.ts";
import { QuietReports } from "./quiet-reports.ts";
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

/** What the page hits while it runs, sent to the server once the page has its host (`page-errors.ts`). */
const ERRORS = new PageErrorCollector();
setReportSink((what, error) => ERRORS.reported(what, error));
window.addEventListener("error", (event) => ERRORS.uncaught(event));
window.addEventListener("unhandledrejection", (event) => ERRORS.rejection(event.reason));

// WebKit keeps which touch events the document listens for in an inherited style, so the first listener of a kind put on
// it, and the last one taken off, style the whole page anew. Base UI does both for each menu, tooltip and popover. With
// one there from the start nothing changes.
document.addEventListener("touchmove", () => {}, { passive: true });

/**
 * The page's one React root (the entry's page template has the element): the page, or the signed-out view. Its
 * handlers give every render error to the collector, with its component stack, and log it as React does without them.
 */
const root = ReactDomClient.createRoot(document.getElementById("root")!, {
	onCaughtError: (error, info) => {
		ERRORS.render(error, info.componentStack);
		console.error(error);
	},
	onUncaughtError: (error, info) => {
		ERRORS.render(error, info.componentStack);
		ERRORS.forward(error);
	},
	onRecoverableError: (error, info) => {
		ERRORS.render(error, info.componentStack);
		ERRORS.forward(error);
	},
});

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

/**
 * The page: the chrome's root once its plugin loaded. It renders after the first load (`startPage`'s `render`), so a
 * usable `PageRoot` without a value means no plugin fills it: the notice then, never a blank page.
 */
function Root() {
	const host = useHost();
	const Page = useRegistry(PageRoot);
	if (Page !== undefined) return <Page />;
	return host.usableRegistry(PageRoot) === undefined ? null : <NoRoot />;
}

// The head read the page's sign-in once and ran the plugins' signed-out scripts by that read (`HEAD_SIGNED_OUT`): the
// page follows it, so it never shows itself signed out without them, nor runs its plugins beside them.
const signedOut = document.documentElement.hasAttribute(HEAD_SIGNED_OUT);
const token = signedOut ? null : localStorage.getItem(SIGN_IN_STORAGE);
// The page's history moves through the Navigation API (`page-history.ts`), which every browser Pi Roam serves has
// (Chrome 102, Safari 26.2, Firefox 147): a feature check, since an older one has none.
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
	const reports = pagePluginReports();
	const host = Promise.withResolvers<Host<PiRoamPrincipal>>();
	ERRORS.connect(sendOnHost(host.promise));
	// Every report goes to the console but what concerns a plugin turned off (`quiet-reports.ts`).
	const quiet = new QuietReports((error) => {
		console.error("chord page:", error);
		if (error.kind === "plugins") reports.failed(error.failed);
	});
	void startPage<PiRoamPrincipal>({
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
			quiet.connection(state);
		},
		onError: (error) => {
			if (error.kind === "update_failed") void host.promise.then((started) => pageScriptsOf(started).failed());
			quiet.error(error);
		},
		render: (started) => {
			reports.started(started);
			quiet.started(started);
			host.resolve(started);
			followPageScripts(started);
			// An apply's end on this page: its errors' keys and focus start over before the new root mounts.
			const reloads = reloadState(started);
			reloads.subscribe(() => {
				if (reloads.read().applying) return;
				ERRORS.scriptsChanged();
				resetFocusOnRemount();
			});
			show(
				<HostProvider host={started}>
					<RemountAtApplies>
						<PageCommandScope>
							<Root />
						</PageCommandScope>
					</RemountAtApplies>
				</HostProvider>,
			);
		},
	});
}
