// The page's entry (the base bundle the web surface builds from it at the first page request): Chord's page host with
// p4's web modules (the icons p4 offers among them), the host packages web facets import (`KINDS.web` in app.ts: React,
// React DOM, Elanor, Marked, Elanor's Markdown, the Base UI parts Elanor is built on) and the base's page facet, which
// serves the registries every page has (`PageRoot`, `PageConnection`, `Components`, `LinkBase`) and follows a plain
// click on a link to an address of the page's own in place (`followLinks`). It renders the one slot, `PageRoot`, which
// the chrome plugin fills; everything else on the page is a plugin. Light and dark follow the system through Elanor's
// tokens, so Chord's own themes are off. Signing in: the page connects with the token a sign-in provider's route left
// in `localStorage`, as its link's second subprotocol (the server answers the first, so the token is never echoed); no
// cookie. The token read at the start is the page's for its life: its link, its reconnects and its Sign out use it
// (Sign out reads it from this tab's `PAGE_SIGN_IN_STORAGE`). Without a token it shows itself signed out, in its one
// React root, and runs no plugin: the plugins' scripts for a page with no sign-in speak for it (`SignedOutPageScripts`,
// put into the page's HTML by the server, run by the head's own read of the token, which the entry follows). Once the
// server refuses its token (asked before each reconnect), it forgets the token only while it is still the one kept
// (another tab may have kept a new one) and loads again, as Sign out does: every signed-out page is one started without
// a token. It registers the service worker (`public/sw.js`), which keeps the page and its code so the app starts
// without the network.

import "./page.css";
import * as BaseUiAccordion from "@base-ui/react/accordion";
import * as BaseUiButton from "@base-ui/react/button";
import * as BaseUiCollapsible from "@base-ui/react/collapsible";
import * as BaseUiContextMenu from "@base-ui/react/context-menu";
import * as BaseUiPopover from "@base-ui/react/popover";
import * as BaseUiTooltip from "@base-ui/react/tooltip";
import { startPage } from "@earendil-works/chord/web";
import * as ElanorMarkdownCore from "@earendil-works/elanor-markdown/core";
import * as ElanorMarkdown from "@earendil-works/elanor-markdown/react";
import * as Elanor from "@earendil-works/elanor-react";
import * as v1 from "@earendil-works/p4/v1";
import { type ConnectionState, contribute, defineFacet, type P4Principal } from "@earendil-works/p4/v1";
import * as v1web from "@earendil-works/p4/v1/web";
import { Components, HostProvider, LinkBase, PageConnection, PageRoot, useRegistry } from "@earendil-works/p4/v1/web";
import * as Marked from "marked";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import * as ReactDom from "react-dom";
import * as ReactDomClient from "react-dom/client";
import { followLinks } from "../api/v1/web/links.ts";
import { startPageHistory } from "../api/v1/web/route.ts";
import {
	forgetSignIn,
	HEAD_SIGNED_OUT,
	type KINDS,
	LINK_PROTOCOL,
	PAGE_SIGN_IN_STORAGE,
	SIGN_IN_STORAGE,
	SIGNED_IN_PATH,
	TOKEN_PROTOCOL,
} from "../app.ts";
import { thingsPageFacet } from "../things/page-registries.ts";
import { composedComponents } from "./components.ts";
import { markdownEngines } from "./engines.ts";
import { SignedOut } from "./signed-out.tsx";
import { TooOld } from "./too-old.tsx";

/** The connection's state, kept from the first report on: the page facet's object may go live after it. */
let connection: ConnectionState = "connecting";
let setConnection: ((state: ConnectionState) => void) | undefined;

/**
 * The base's page facet: `PageRoot` (the first by plugin name; a second is reported), `Components` (each
 * component's declared override, else its first contribution by plugin name: `components.ts`), `PageConnection`,
 * which it contributes itself, and `LinkBase` (the first base given: the host bridge's in a framing host). It follows
 * the links to the page's own addresses (`followLinks`, through `/v1/web`: the plugins' history owner) for its life,
 * reading the link base at each click.
 */
const pageFacet = defineFacet((host) => {
	host.serve(PageRoot, {
		compose: ([first, ...others], { report }) => {
			for (const other of others) {
				report({ message: "a second page root is contributed", plugins: [first!.plugin, other.plugin] });
			}
			return first?.value;
		},
	});
	host.serve(Components, { compose: (table, { report }) => composedComponents(table, report) });
	host.serve(PageConnection, { compose: ([first]) => first?.value ?? "connecting" });
	contribute(host, "pi.page-connection", (self) => {
		const state = self.writable(connection);
		setConnection = (next) => state.set(next);
		self.contribute(PageConnection, state);
	});
	host.serve(LinkBase, { compose: (table) => table.find((entry) => entry.value !== null)?.value ?? null });
	contribute(host, "pi.follow-links", (self) => {
		const base = self.registry(LinkBase);
		self.open(
			async () => followLinks(() => base.value),
			(stop) => stop(),
		);
	});
});

/** The page's one React root (the entry's page template has the element): the page, or the signed-out view. */
const root = ReactDomClient.createRoot(document.getElementById("root")!);

/** The engines every Markdown text on the page draws formulas, diagrams and code with (`engines.ts`), made once. */
const ENGINES = markdownEngines();

/**
 * Renders `page` into the page's root. The page's CSP (`style-src 'self'`) blocks the inline `<style>` Base UI renders
 * to hide native scrollbars, so it renders none: Elanor's own CSS carries those rules for its parts (only Elanor's
 * scroll area and dropdown use them). One provider here covers every plugin: the Base UI parts on the page are the page
 * bundle's (Elanor's and the host packages), one instance with one context; so are Elanor's Markdown and its engines.
 */
function show(page: React.ReactNode): void {
	root.render(
		<Elanor.CSPProvider disableStyleElements>
			<ElanorMarkdown.MarkdownEnginesProvider engines={ENGINES}>{page}</ElanorMarkdown.MarkdownEnginesProvider>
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
		// Exactly the web kind's host packages (`KINDS.web`): one missing or one more fails the type check.
		modules: {
			"@earendil-works/p4/v1": v1,
			"@earendil-works/p4/v1/web": v1web,
			react: React,
			"react/jsx-runtime": jsx,
			"react-dom": ReactDom,
			"react-dom/client": ReactDomClient,
			"@earendil-works/elanor-react": Elanor,
			marked: Marked,
			"@earendil-works/elanor-markdown/core": ElanorMarkdownCore,
			"@earendil-works/elanor-markdown/react": ElanorMarkdown,
			"@base-ui/react/accordion": BaseUiAccordion,
			"@base-ui/react/button": BaseUiButton,
			"@base-ui/react/collapsible": BaseUiCollapsible,
			"@base-ui/react/context-menu": BaseUiContextMenu,
			"@base-ui/react/popover": BaseUiPopover,
			"@base-ui/react/tooltip": BaseUiTooltip,
		} satisfies Record<(typeof KINDS.web.hostPackages)[number], object>,
		core: [
			{ name: "pi.page", facet: pageFacet },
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
