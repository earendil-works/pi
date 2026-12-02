// The test app's page (ERNDL-1254's proof of the route API; test code, plain elements with `data-` hooks; the page's
// one slot is `test-frame`'s, or the chrome's in the chrome's tests): the app view `test-app.app` with its registry of
// the workspace kinds it shows (`test-app.child`, whose pane keeps a tab name and hosts the all-workspace view
// `test-app.items`, a nested pane layout of two panes: three levels in one address); a nested app `test-app.nested`;
// the child's own view; the all-workspace views `test-app.wide` and `test-app.tabs` (a host of tabs by target: the
// focused tab's piece from the address, the others' from the stored grid); `test-app.solo`, which never nests;
// `test-app.sheets`, two nested sheets and a pick that finishes them (`useSheet`); `test-app.whole`, which takes the
// whole page, and `test-app.throws`, which throws while it renders (the chrome's tests); a home view, `test-app.home`
// (`test-home` brings a second); a person and a group view. The home view and the tabs host put a marker into the top
// bar's slot (`TopBarSlot`).

import { defineFacet, defineMessages, defineRegistry, Translations } from "@earendil-works/p4/v1";
import {
	type AppEntry,
	type AppRegistry,
	activatePane,
	closePanes,
	composeAppEntries,
	FolderIcon,
	groupOf,
	groupView,
	HostedView,
	homeView,
	type OnPiece,
	PaneLayout,
	type PaneNode,
	paneTree,
	parsePaneTree,
	personView,
	type RouteShape,
	startPaneDrag,
	TopBarSlot,
	useHostedRoute,
	useRegistry,
	useSheet,
	useStoredGrid,
	useWatch,
	useWorkspace,
	type WorkspaceViewProps,
	workspacePage,
	workspaceView,
} from "@earendil-works/p4/v1/web";
import type { ComponentType } from "react";
import { TestApp, TestChild, TestNested, TestOther } from "./contract.ts";

/** What the test app's registry holds per workspace kind it shows: the pane its main area draws for it. */
type TestEntry = AppEntry & {
	readonly Pane: ComponentType<{
		readonly workspace: string;
		readonly piece: readonly string[];
		readonly onPiece: OnPiece;
	}>;
};

/** The workspace kinds the test app shows. */
const TestAppWorkspaces: AppRegistry<TestEntry> = defineRegistry("test-app.workspaces", { version: 1 });

/** The workspace kinds the nested app shows. */
const NestedWorkspaces: AppRegistry<TestEntry> = defineRegistry("test-app.nested-workspaces", { version: 1 });

/** The test app's titles, a catalog of its own, so a page that renders them (Settings' Opens with) reports nothing. */
const messages = defineMessages("test-app", {
	en: {
		app: "App",
		child: "Child",
		group: "Group",
		home: "Home view",
		items: "Items",
		nested: "Nested",
		other: "Other",
		person: "Person",
		sheets: "Sheets",
		solo: "Solo",
		tabs: "Tabs",
		wide: "Wide",
		whole: "Whole page",
		throws: "Throws",
	},
});

/** A title of the test app (the tests read `data-` hooks). */
const title = (key: Parameters<typeof messages.message>[0]) => messages.message(key);

export default defineFacet((host, self) => {
	self.contribute(Translations, messages.translations);
	host.serve(TestAppWorkspaces, { compose: composeAppEntries });
	host.serve(NestedWorkspaces, { compose: composeAppEntries });
	self.contribute(TestAppWorkspaces, [{ kind: TestChild.name, Pane: ChildPane }]);
	self.contribute(NestedWorkspaces, [{ kind: TestChild.name, Pane: ChildPane }]);
	workspacePage(self, TestApp, {
		title: title("app"),
		Icon: FolderIcon,
		views: [{ view: "test-app.app", title: title("app"), View: TestAppView, shows: TestAppWorkspaces }],
	});
	workspacePage(self, TestNested, {
		title: title("nested"),
		Icon: FolderIcon,
		views: [{ view: "test-app.nested", title: title("nested"), View: NestedAppView, shows: NestedWorkspaces }],
	});
	workspacePage(self, TestChild, {
		title: title("child"),
		Icon: FolderIcon,
		views: [{ view: "test-app.child", title: title("child"), View: ChildOwn }],
	});
	workspacePage(self, TestOther, { title: title("other"), Icon: FolderIcon });
	workspaceView(self, { view: "test-app.wide", title: title("wide"), View: Wide });
	workspaceView(self, { view: "test-app.items", title: title("items"), View: Items, route: ONE });
	workspaceView(self, { view: "test-app.tabs", title: title("tabs"), View: Tabs, route: TAB });
	workspaceView(self, { view: "test-app.solo", title: title("solo"), View: Wide, nests: false });
	workspaceView(self, { view: "test-app.sheets", title: title("sheets"), View: Sheets, route: ONE });
	workspaceView(self, { view: "test-app.whole", title: title("whole"), View: Whole, area: "page" });
	workspaceView(self, { view: "test-app.throws", title: title("throws"), View: Throws });
	homeView(self, { view: "test-app.home", title: title("home"), View: Home, route: ONE });
	personView(self, {
		view: "test-app.person",
		title: title("person"),
		View: ({ person }) => <p data-person={person} />,
	});
	groupView(self, {
		view: "test-app.group",
		title: title("group"),
		View: ({ group }) => <p data-group={group} />,
	});
});

/** One optional segment of an id's characters: a focused pane, a selected item. */
const ONE: RouteShape<string | undefined> = {
	parse: ([first, ...inner]) =>
		first === undefined
			? { value: undefined, inner: [] }
			: /^[a-z0-9.-]+$/.test(first)
				? { value: first, inner }
				: undefined,
	format: (value) => (value === undefined ? [] : [value]),
};

/** The test app's view. */
function TestAppView(props: WorkspaceViewProps<string | undefined>) {
	return <AppView {...props} registry={TestAppWorkspaces} />;
}

/** The nested app's view. */
function NestedAppView(props: WorkspaceViewProps<string | undefined>) {
	return <AppView {...props} registry={NestedWorkspaces} />;
}

/** An app view over `registry`: its opened workspace's pane from the registry, or its start. */
function AppView({
	workspace,
	route,
	registry,
}: WorkspaceViewProps<string | undefined> & { readonly registry: AppRegistry<TestEntry> }) {
	const entries = useRegistry(registry);
	const opened = useWorkspace(route.value ?? workspace);
	const info = useWatch(opened.kind === "ready" ? opened.ref.info : undefined);
	const entry = info === undefined ? undefined : entries?.get(info.kind);
	const open = route.value;
	return (
		<section data-app={workspace} data-open={open ?? ""}>
			<input data-open-id="" />
			<button
				data-go=""
				type="button"
				onClick={(event) => route.go((event.currentTarget.previousElementSibling as HTMLInputElement).value)}
			>
				open
			</button>
			{open === undefined || entry === undefined ? (
				<p data-start="" />
			) : (
				<entry.Pane
					workspace={open}
					piece={route.inner}
					onPiece={(piece, how) => (how === "push" ? route.go(open, piece) : route.replace(open, piece))}
				/>
			)}
		</section>
	);
}

/** The child's pane in the app: a tab name of its own, then the items view hosted with the rest. */
function ChildPane({
	workspace,
	piece,
	onPiece,
}: {
	readonly workspace: string;
	readonly piece: readonly string[];
	readonly onPiece: OnPiece;
}) {
	const route = useHostedRoute(ONE, piece, onPiece);
	const tab = route.value;
	return (
		<div data-child-pane={workspace} data-tab={tab ?? ""}>
			<button data-tab-go="t1" type="button" onClick={() => route.go("t1")}>
				t1
			</button>
			<button data-tab-go="t2" type="button" onClick={() => route.go("t2")}>
				t2
			</button>
			<HostedView
				target={{ kind: "workspace", workspace }}
				view="test-app.items"
				piece={route.inner}
				onPiece={(inner, how) => (how === "push" ? route.go(tab, inner) : route.replace(tab, inner))}
			/>
		</div>
	);
}

/** The child's own view. */
function ChildOwn({ workspace }: WorkspaceViewProps) {
	return <p data-child-own={workspace} />;
}

/** An all-workspace view. */
function Wide({ workspace }: WorkspaceViewProps) {
	return <p data-wide={workspace} />;
}

/** Two nested sheets over the view, and a pick in the inner one that pops both, then goes to `b`. */
function Sheets({ route }: WorkspaceViewProps<string | undefined>) {
	const sheet = useSheet();
	return (
		<div data-sheets={route.value ?? ""}>
			<button data-sheet-open="a" type="button" onClick={() => sheet.open("a")}>
				a
			</button>
			{sheet.isOpen("a") ? (
				<div data-sheet="a">
					<button data-sheet-open="b" type="button" onClick={() => sheet.open("b")}>
						b
					</button>
				</div>
			) : null}
			{sheet.isOpen("b") ? (
				<div data-sheet="b">
					<button data-sheet-close="" type="button" onClick={() => sheet.close()}>
						close
					</button>
					<button data-sheet-pick="" type="button" onClick={() => route.go("b")}>
						pick
					</button>
				</div>
			) : null}
		</div>
	);
}

/** The home view, its one segment shown. */
function Home({ route }: { readonly route: { readonly value: string | undefined } }) {
	return (
		<>
			<p data-home={route.value ?? ""} />
			<TopBarSlot>
				<p data-slot="home" />
			</TopBarSlot>
		</>
	);
}

/** A view that takes the whole page: the chrome keeps only its corner button around it. */
function Whole({ workspace }: WorkspaceViewProps) {
	return <p data-whole={workspace} />;
}

/** A view that throws while it renders. */
function Throws(): never {
	throw new Error("the test app's view threw");
}

/** A nested pane layout of two panes, the focused one in the route. */
function Items({ workspace, route }: WorkspaceViewProps<string | undefined>) {
	const [tree, setTree] = useStoredGrid<PaneNode>(`items.${workspace}`, {
		parse: parsePaneTree,
		initial: paneTree(["p1", "p2"]),
	});
	const panes = ["p1", "p2"].map((id) => ({ id, title: id, closable: true, render: () => <p data-item={id} /> }));
	return (
		<div data-items={workspace} data-focused={route.value ?? ""} style={{ height: 300 }}>
			<PaneLayout
				panes={panes}
				tree={tree}
				onChange={setTree}
				focused={route.value}
				onFocus={(pane) => route.go(pane)}
				onClose={(closed) => {
					const next = closePanes(tree, closed, route.value);
					setTree(next.tree);
					if (next.focus !== route.value) route.replace(next.focus);
				}}
			/>
		</div>
	);
}

/** A tab's focus in the tabs host: the workspace it shows and its view, `<workspace>~<view>`. */
type Focus = { readonly workspace: string; readonly view: string } | undefined;

/** The tabs host's segment. */
const TAB: RouteShape<Focus> = {
	parse: ([first, ...inner]) => {
		if (first === undefined) return { value: undefined, inner: [] };
		const [workspace, view] = first.split("~");
		return workspace === undefined || view === undefined || workspace === "" || view === ""
			? undefined
			: { value: { workspace, view }, inner };
	},
	format: (focus) => (focus === undefined ? [] : [`${focus.workspace}~${focus.view}`]),
};

/** The tabs host's stored grid: the pane tree, each tab's view and last piece. */
type TabsGrid = {
	readonly tree: PaneNode;
	readonly tabs: Readonly<Record<string, { readonly view: string; readonly piece: readonly string[] }>>;
};

/** Reads a stored tabs grid (storage holds whatever any version wrote: a trust boundary). */
function parseTabs(value: unknown): TabsGrid | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const { tree, tabs } = value as Record<string, unknown>;
	const parsed = parsePaneTree(tree);
	return parsed === undefined || typeof tabs !== "object" || tabs === null
		? undefined
		: { tree: parsed, tabs: tabs as TabsGrid["tabs"] };
}

/** A host of tabs by target: the focused tab's piece from the address, the others' from the stored grid. */
function Tabs({ workspace, route }: WorkspaceViewProps<Focus>) {
	const [grid, setGrid] = useStoredGrid<TabsGrid>(`tabs.${workspace}`, {
		parse: parseTabs,
		initial: { tree: paneTree([]), tabs: {} },
	});
	const focus = route.value;
	// A tab's view and piece; the focused one also shown in its group.
	const withTab = (key: string, view: string, piece: readonly string[], shown: boolean): TabsGrid => {
		const tree = grid.tabs[key] !== undefined ? grid.tree : paneTree([...Object.keys(grid.tabs), key]);
		return { tree: shown ? activatePane(tree, key) : tree, tabs: { ...grid.tabs, [key]: { view, piece } } };
	};
	const focusedKey = focus?.workspace;
	if (
		focus !== undefined &&
		(grid.tabs[focus.workspace]?.view !== focus.view ||
			!same(grid.tabs[focus.workspace]?.piece, route.inner) ||
			groupOf(grid.tree, focus.workspace)?.active !== focus.workspace)
	) {
		queueMicrotask(() => setGrid(withTab(focus.workspace, focus.view, route.inner, true)));
	}
	const panes = Object.entries(grid.tabs).map(([key, tab]) => {
		const here = key === focusedKey;
		const piece = here ? route.inner : tab.piece;
		const onPiece: OnPiece = (next, how) =>
			here || how === "push"
				? how === "push"
					? route.go({ workspace: key, view: tab.view }, next)
					: route.replace({ workspace: key, view: tab.view }, next)
				: setGrid(withTab(key, tab.view, next, false));
		return {
			id: key,
			title: key,
			closable: true,
			render: () => (
				<HostedView
					target={{ kind: "workspace", workspace: key }}
					view={tab.view}
					piece={piece}
					onPiece={onPiece}
				/>
			),
		};
	});
	return (
		<div data-tabs={workspace} data-focused={focusedKey ?? ""} style={{ height: 600 }}>
			<TopBarSlot>
				<p data-slot="tabs" data-slot-tab={focusedKey ?? ""} />
			</TopBarSlot>
			<input data-tab-target="" />
			<button
				data-tab-open=""
				type="button"
				onClick={(event) => {
					const [key, view] = (event.currentTarget.previousElementSibling as HTMLInputElement).value.split("~");
					route.go({ workspace: key!, view: view! }, grid.tabs[key!]?.piece ?? []);
				}}
			>
				open
			</button>
			<button
				data-drag-source=""
				type="button"
				onPointerDown={(event) => {
					const key = (event.currentTarget.previousElementSibling?.previousElementSibling as HTMLInputElement)
						.value;
					startPaneDrag({ kind: "target", key }, key, event);
				}}
			>
				drag
			</button>
			<PaneLayout
				panes={panes}
				tree={grid.tree}
				onChange={(tree) => setGrid({ ...grid, tree })}
				onExternalDrop={(_at, drop) => route.go({ workspace: drop.key, view: "test-app.items" }, [])}
				focused={focusedKey}
				onFocus={(key) => {
					const tab = grid.tabs[key];
					if (tab !== undefined) route.go({ workspace: key, view: tab.view }, tab.piece);
				}}
				onClose={(closed) => {
					const next = closePanes(grid.tree, closed, focusedKey);
					const tabs = Object.fromEntries(Object.entries(grid.tabs).filter(([key]) => !closed.includes(key)));
					setGrid({ tree: next.tree, tabs });
					const tab = next.focus === undefined ? undefined : tabs[next.focus];
					if (next.focus !== focusedKey)
						route.replace(
							tab === undefined ? undefined : { workspace: next.focus!, view: tab.view },
							tab?.piece ?? [],
						);
				}}
			/>
		</div>
	);
}

/** Whether two pieces hold the same segments. */
function same(a: readonly string[] | undefined, b: readonly string[]): boolean {
	return a !== undefined && a.length === b.length && a.every((segment, index) => segment === b[index]);
}
