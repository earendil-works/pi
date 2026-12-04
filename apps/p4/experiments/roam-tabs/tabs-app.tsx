// The Tabs app (`roam-tabs.app`, global): sessions as vertical tabs over every workspace below Pi, after the p4 mockup.
// Its frame holds the tree and the tab arrangement for its whole life (`TabsContext`) and draws the rail beside the
// main area, which follows the address: a session's pane; a workspace's tab; the new-session screen (Pi's at the app's
// start, a workspace's with the piece `~new`); anything else (a thing, a person, a group) in its own view by the order.
// Showing a session or a workspace opens its tab; a first message written on the new-session screen is sent once its
// session is made, while the session already shows.

import {
	AgentConversation,
	BACKGROUND_CONTEXT,
	MAIN_CONVERSATION,
	type PathRow,
	SessionWorkspace,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	type AppProps,
	HostedView,
	navigate,
	redirect,
	Settings,
	type Target,
	targetPath,
	useHost,
	useMessages,
	useSheet,
	useViewOrder,
	type ViewRoute,
} from "@earendil-works/p4/v1/web";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { APP, type TabsRoute } from "./app-route.ts";
import { Frame, RailButton } from "./frame.tsx";
import { messages } from "./messages.ts";
import { NewChat } from "./new-chat.tsx";
import { Rail } from "./rail.tsx";
import { Reopen } from "./reopen.tsx";
import { SessionPane } from "./session-pane.tsx";
import { type Tab, type Tabs, tabKey, useTabs } from "./tab-state.ts";
import styles from "./tabs.module.css";
import { sessionsOf, type Tree, useTree } from "./tree.tsx";
import { WorkspacePane } from "./workspace-pane.tsx";

/** What the main area shows: a tab, the new-session screen in a workspace, or something else the address names. */
export type Showing = Tab | { readonly kind: "new"; readonly workspace: string } | { readonly kind: "other" };

/** A session's first message, sent from the new-session screen once the session was made. */
export type FirstMessage = { readonly session: string; readonly text: string; readonly sent: Promise<unknown> };

/** What the app's parts share: the tree, the tabs, what shows, and the moves between them. */
export type TabsApp = {
	readonly tree: Tree;
	readonly tabs: Tabs;
	readonly showing: Showing;
	/** `tab`'s address in the app; `undefined` while it isn't in the tree. */
	readonly addressOf: (tab: Tab) => string | undefined;
	/** Shows `tab` (a step in the history). */
	readonly show: (tab: Tab) => void;
	/** Opens Reopen (⌘K). */
	readonly openReopen: () => void;
	/** Shows the new-session screen in `workspace`. */
	readonly showNew: (workspace: string) => void;
	/** Closes `tab`; the one showing gives way to the next open tab, else to Pi's new-session screen. */
	readonly close: (tab: Tab) => void;
	/**
	 * Session `session` was just made in workspace `parent` with `text` as its first message: shows it and sends the
	 * message (the tree may not list it yet: its address comes from `parent`'s).
	 */
	readonly started: (session: string, parent: string, text: string) => void;
	readonly first: FirstMessage | undefined;
};

const TabsContext = createContext<TabsApp | undefined>(undefined);

/** The app's shared state around the caller. */
export function useTabsApp(): TabsApp {
	// Every part renders inside the app's frame, which provides it.
	return useContext(TabsContext)!;
}

/** The Tabs app: its frame with the rail and the main area by the address (see the file's head). */
export function TabsApp({ path, focus, route }: AppProps<TabsRoute>) {
	const { tree, walker } = useTree();
	const sessions = useMemo(() => sessionsOf(tree).map(({ row }) => row.id), [tree]);
	const tabs = useTabs(tree.pi, sessions);
	const showing = showingOf(tree.pi, path, focus, route.value);
	const first = useFirstMessage();
	const sheet = useSheet();
	const go = useCallback((tab: Tab, how: "push" | "replace") => moveTo(tree, tab, how), [tree]);
	const app = useMemo<TabsApp>(
		() => ({
			tree,
			tabs,
			showing,
			addressOf: (tab) => addressOf(tree, tab),
			show: (tab) => go(tab, "push"),
			openReopen: () => {
				if (!sheet.isOpen("reopen")) sheet.open("reopen");
			},
			showNew: (workspace) => {
				const node = tree.nodes.get(workspace);
				if (node !== undefined) navigate(targetPath(node.path, { kind: "workspace", workspace }, APP, ["~new"]));
			},
			close: (tab) => {
				if (sameTab(showing, tab)) {
					const at = tabs.open.findIndex((each) => tabKey(each) === tabKey(tab));
					const next = tabs.open[at + 1] ?? tabs.open[at - 1];
					if (next === undefined) moveToPi(tree);
					else go(next, "replace");
				}
				tabs.close(tab);
			},
			started: (session, parent, text) => {
				first.send(session, text);
				const above = tree.nodes.get(parent)?.path;
				if (above !== undefined)
					navigate(targetPath([...above, session], { kind: "workspace", workspace: session }, APP));
			},
			first: first.message,
		}),
		[tree, tabs, showing, go, first, sheet],
	);
	useOpenShown(showing, tabs);
	useReopenKey(app.openReopen);
	return (
		<TabsContext.Provider value={app}>
			{walker}
			<Frame rail={<Rail />} start={showing.kind === "new" && showing.workspace === tree.pi}>
				<Main focus={focus} route={route} showing={showing} />
			</Frame>
			{sheet.isOpen("reopen") ? <Reopen onClose={() => sheet.close()} /> : null}
		</TabsContext.Provider>
	);
}

/** What the address shows (see `Showing`); Pi's own address and home are Pi's new-session screen. */
function showingOf(pi: string, path: readonly PathRow[], focus: Target | null, route: TabsRoute): Showing {
	if (focus === null) return { kind: "new", workspace: pi };
	if (focus.kind !== "workspace") return { kind: "other" };
	const { workspace } = focus;
	if (path.at(-1)?.kind === SessionWorkspace.name) return { kind: "session", id: workspace };
	if (route === "new" || workspace === pi) return { kind: "new", workspace };
	return { kind: "workspace", id: workspace };
}

/** Whether `showing` is `tab`. */
function sameTab(showing: Showing, tab: Tab): boolean {
	return showing.kind === tab.kind && showing.id === tab.id;
}

/** `tab`'s address in the app, or `undefined` while it isn't in the tree. */
function addressOf(tree: Tree, tab: Tab): string | undefined {
	const ids = idsOf(tree, tab);
	return ids === undefined ? undefined : targetPath(ids, { kind: "workspace", workspace: tab.id }, APP);
}

/** Goes to `tab`'s address in the app (`replace`: in place of the one showing); nothing while it isn't in the tree. */
function moveTo(tree: Tree, tab: Tab, how: "push" | "replace"): void {
	const path = addressOf(tree, tab);
	if (path === undefined) return;
	if (how === "push") navigate(path);
	else redirect(path);
}

/** Opens Reopen on ⌘K (Ctrl+K elsewhere), wherever the focus is on the page. */
function useReopenKey(open: () => void): void {
	const latest = useRef(open);
	latest.current = open;
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "k") {
				event.preventDefault();
				latest.current();
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);
}

/** Replaces the address with Pi's new-session screen. */
function moveToPi(tree: Tree): void {
	if (tree.pi !== "") redirect(targetPath([tree.pi], { kind: "workspace", workspace: tree.pi }, APP));
}

/** The workspace ids from Pi down to `tab`'s workspace (a session's is its own), or `undefined` while unknown. */
function idsOf(tree: Tree, tab: Tab): readonly string[] | undefined {
	if (tab.kind === "workspace") return tree.nodes.get(tab.id)?.path;
	const parent = sessionsOf(tree).find(({ row }) => row.id === tab.id)?.node;
	return parent === undefined ? undefined : [...parent.path, tab.id];
}

/** Opens the tab of what the address shows, once per change of it (a closed tab stays closed while it shows). */
function useOpenShown(showing: Showing, tabs: Tabs): void {
	const latest = useRef(tabs);
	latest.current = tabs;
	const key = showing.kind === "session" || showing.kind === "workspace" ? tabKey(showing) : undefined;
	useEffect(() => {
		if (key === undefined) return;
		latest.current.reopen({ kind: key.startsWith("s:") ? "session" : "workspace", id: key.slice(2) });
	}, [key]);
}

/** The first message of the session made last, sent as the person, and its send. */
function useFirstMessage() {
	const host = useHost();
	const [message, setMessage] = useState<FirstMessage | undefined>(undefined);
	const send = useCallback(
		(session: string, text: string) => {
			// The session's worker starts for this hold; `get` waits until the feed admits the person.
			const sent = host.root(async (root) => {
				const feed = await root.get(AgentConversation, { session, conversation: MAIN_CONVERSATION });
				const sender = withTicks(feed, "send");
				if (sender === undefined) throw new Error("roam-tabs: you may not write in this session");
				await sender.submit({ text, requestId: crypto.randomUUID() }, root);
			}, BACKGROUND_CONTEXT);
			setMessage({ session, text, sent });
			const done = () => setMessage((now) => (now?.sent === sent ? undefined : now));
			// A refused send stays, so the session's pane shows it with its text.
			void sent.then(done, () => undefined);
		},
		[host],
	);
	return useMemo(() => ({ message, send }), [message, send]);
}

/** The main area by what shows. */
function Main(props: {
	readonly showing: Showing;
	readonly focus: Target | null;
	readonly route: ViewRoute<TabsRoute>;
}) {
	const { showing } = props;
	switch (showing.kind) {
		case "session":
			return <SessionPane key={showing.id} session={showing.id} />;
		case "workspace":
			return <WorkspacePane key={showing.id} workspace={showing.id} />;
		case "new":
			return <NewChat key={showing.workspace} workspace={showing.workspace} />;
		case "other":
			// `focus` is a thing, a person or a group here.
			return <HostedFocus route={props.route} target={props.focus!} />;
	}
}

/**
 * The focus's own view by the order, as a tab resolves it, hosted with the rest of the app's piece; Settings where the
 * order ends there. `~new` names a workspace's screen: elsewhere the address falls back to the main area in place.
 */
function HostedFocus({ target, route }: { readonly target: Target; readonly route: ViewRoute<TabsRoute> }) {
	const { t } = useMessages(messages);
	const pick = useViewOrder(target, { where: "tab" });
	const misplaced = route.value === "new";
	useEffect(() => {
		if (misplaced) route.replace("main");
	}, [misplaced, route]);
	let body: ReactNode;
	if (pick.kind === "loading") body = null;
	else if (pick.kind === "settings" && (target.kind === "workspace" || target.kind === "thing"))
		body = <Settings target={target} />;
	else if (pick.kind === "view")
		body = (
			<HostedView
				onPiece={(piece, how) => (how === "push" ? route.go("main", piece) : route.replace("main", piece))}
				piece={route.inner}
				target={target}
				view={pick.shown.entry.view}
			/>
		);
	else body = <p className={styles.empty}>{t("notAvailable")}</p>;
	return (
		<div className={styles.hosted} data-roam-tabs-hosted="">
			<div className={styles.paneHead}>
				<RailButton />
			</div>
			{body}
		</div>
	);
}
