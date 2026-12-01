// The page's entry (the base bundle the web surface builds from it at the first page request): Chord's page host with
// p4's web modules (the icons p4 offers among them), React and Elanor as the host packages web facets import, and the
// base's page facet, which serves the registries every page has (`PageRoot`, `PageConnection`, `Components`). It
// renders the one slot, `PageRoot`, which the chrome plugin fills; everything else on the page is a plugin. Light and
// dark follow the system through Elanor's tokens, so Chord's own themes are off. Signing in: the page connects with
// the token a sign-in provider's route left in `localStorage`, as its link's second subprotocol (the server answers the
// first, so the token is never echoed); no cookie. The token read at the start is the page's for its life: its link,
// its reconnects and its Sign out use it (Sign out reads it from this tab's `PAGE_SIGN_IN_STORAGE`). Without a token,
// or once the server refuses it (asked before each reconnect), it shows itself signed out, in its one React root; it
// forgets the refused token only while it is still the one kept (another tab may have kept a new one).

import "./page.css";
import { startPage } from "@earendil-works/chord/web";
import * as Elanor from "@earendil-works/elanor-react";
import * as v1 from "@earendil-works/p4/v1";
import { type ConnectionState, contribute, defineFacet, keyedEntries, type P4Principal } from "@earendil-works/p4/v1";
import * as v1web from "@earendil-works/p4/v1/web";
import { Components, HostProvider, PageConnection, PageRoot, useRegistry } from "@earendil-works/p4/v1/web";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import { keyEntry } from "../api/v1/route.ts";
import { LINK_PROTOCOL, PAGE_SIGN_IN_STORAGE, SIGN_IN_STORAGE, SIGNED_IN_PATH, TOKEN_PROTOCOL } from "../app.ts";

/** The connection's state, kept from the first report on: the page facet's object may go live after it. */
let connection: ConnectionState = "connecting";
let setConnection: ((state: ConnectionState) => void) | undefined;

/**
 * The base's page facet: `PageRoot` (the first by plugin name; a second is reported), `Components` (each
 * component's first contribution by plugin name) and `PageConnection`, which it contributes itself.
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
	host.serve(Components, {
		compose: (table, { report }) =>
			keyedEntries(
				table,
				(entries) => Object.fromEntries(entries.map((entry) => [entry.token.name, entry])),
				report,
			),
	});
	host.serve(PageConnection, { compose: ([first]) => first?.value ?? "connecting" });
	contribute(host, "p4.page-connection", (self) => {
		const state = self.writable(connection);
		setConnection = (next) => state.set(next);
		self.contribute(PageConnection, state);
	});
});

/** The page signed out: no token, or one the server refuses (revoked, expired). */
function SignedOut() {
	return (
		<main className="p4-signed-out">
			<h1>Signed out</h1>
			<p>Open a sign-in link to use Pi here. On the computer Pi runs on, `p4` prints the owner's.</p>
		</main>
	);
}

/** The page's one React root (the entry's page template has the element): the page, or the signed-out view. */
const root = createRoot(document.getElementById("root")!);

/**
 * Shows the page signed out (the connection, if any, stops retrying), forgetting `refused`, the token the server
 * refused, if it is still the one kept: another tab may have kept a new one meanwhile (storage is the origin's), which
 * stays.
 */
function signOut(refused?: string): void {
	if (refused !== undefined && localStorage.getItem(SIGN_IN_STORAGE) === refused) {
		localStorage.removeItem(SIGN_IN_STORAGE);
	}
	root.render(<SignedOut />);
}

/**
 * Whether the page's token still signs it in, asked before each reconnect: `false` once the server refuses it (the page
 * signs out); a server that doesn't answer is retried.
 */
async function stillSignedIn(token: string): Promise<boolean> {
	const response = await fetch(SIGNED_IN_PATH, { headers: { Authorization: `Bearer ${token}` } }).catch(
		() => undefined,
	);
	if (response?.status !== 401) return true;
	signOut(token);
	return false;
}

/** The page: the chrome's root once its plugin loaded. */
function Root() {
	const Page = useRegistry(PageRoot);
	return Page === undefined ? null : <Page />;
}

// The entry the document loaded on gets its key before anything reads it (each document its own screens).
keyEntry();

const token = localStorage.getItem(SIGN_IN_STORAGE);
// This document's sign-in for its life (an earlier document of the tab may have left another).
if (token === null) {
	sessionStorage.removeItem(PAGE_SIGN_IN_STORAGE);
	signOut();
} else {
	sessionStorage.setItem(PAGE_SIGN_IN_STORAGE, token);
	start(token);
}

/** Starts the page signed in with `token`: what its link and its Sign out use, whatever storage keeps later. */
function start(token: string): void {
	void startPage<P4Principal>({
		connect: () =>
			new WebSocket(`${location.origin.replace(/^http/, "ws")}/chord`, [LINK_PROTOCOL, `${TOKEN_PROTOCOL}${token}`]),
		canRetry: () => stillSignedIn(token),
		modules: {
			"@earendil-works/p4/v1": v1,
			"@earendil-works/p4/v1/web": v1web,
			react: React,
			"react/jsx-runtime": jsx,
			"@earendil-works/elanor-react": Elanor,
		},
		core: [{ name: "p4.page", facet: pageFacet }],
		themes: false,
		onConnection: (state) => {
			connection = state;
			setConnection?.(state);
		},
		render: (host) => {
			root.render(
				<HostProvider host={host}>
					<Root />
				</HostProvider>,
			);
		},
	});
}
