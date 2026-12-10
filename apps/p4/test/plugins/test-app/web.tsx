// The test app's page (the proof of the route API; test code, plain elements with `data-` hooks; the page's one slot is
// `test-frame`'s, or the chrome's in the chrome's tests): the app `p4-test-app.unlisted` (registered first, not listed:
// no switcher, tile or Opens with offers it, nor is it home's first app), the app `p4-test-app.global` (home's first by
// plugin name; `test-home` brings a second), the app `p4-test-app.app`, which its workspace kind `p4-test-app.app`
// opens with (its `making`, `server.ts`) and which shows only targets with a workspace of that kind on their path
// (elsewhere `AppCannotShow`), the app `p4-test-app.kiosk` (not listed; it decides on the chrome: hidden at its piece `hidden`,
// shown at `shown`, never said at `silent`), the apps `p4-test-app.own-bar`, `p4-test-app.own-account` and
// `p4-test-app.own-kiosk` (not listed; each draws its own bar, `bar: "own"`, with the chrome's `AppSwitcher` and
// `ChromeMenu` in it, and throws at its piece `throws`; the first leaves the account to the menu, the second places
// it itself, `account: "own"`, the third decides on the chrome as the kiosk does), and
// the app `p4-test-app.nested`, which `p4-test-app.nested` workspaces open with (its Settings piece `settings`, drawing
// the focus's Settings face), each
// printing its `AppProps` and hosting the all-workspace view `p4-test-app.items` (a nested pane layout of two panes)
// for a workspace focus: the app's tab, then the items' focused pane, in one address; each with an opening probe
// (`openTarget` of an id typed in, naming no choice or the view `p4-test-app.wide`, and `useOpenWorkspace`). The
// child's own view (with the opening probe too); the all-workspace views `p4-test-app.wide`, `p4-test-app.tabs` (a host
// of tabs by target: the focused tab's piece from the address, the others' from the stored grid), `p4-test-app.solo`
// (never nests), `p4-test-app.sheets` (two nested sheets and a pick that finishes them, `useSheet`),
// `p4-test-app.whole` (the whole page), `p4-test-app.throws` (it throws while it renders), and `p4-test-app.kids`,
// offered on `p4-test-app.child` workspaces only (`kinds`). Persons and groups open in the things plugin's own views
// (`pi.things.person`, `pi.things.group`). The global app and the tabs host put a marker into the top bar's slot
// (`TopBarSlot`).

import { defineFacet, type PersonId, Translations, type ViewId, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	AppCannotShow,
	type AppProps,
	appView,
	FolderIcon,
	HostedView,
	type OnPiece,
	type RouteShape,
	Settings,
	type Target,
	useChrome,
	useSheet,
	useViewHost,
	type WorkspaceViewProps,
	workspacePage,
	workspaceView,
} from "@earendil-works/p4/v1/web";
import { AppSwitcher, ChromeMenu, TopBarSlot } from "@earendil-works/p4/v1/web/chrome";
import {
	activatePane,
	closePanes,
	groupOf,
	type PaneId,
	PaneLayout,
	type PaneNode,
	paneTree,
	parsePaneTree,
	startPaneDrag,
	useStoredGrid,
} from "@earendil-works/p4/v1/web/layout";
import type { ReactNode } from "react";
import { useOpenWorkspace } from "../../../src/things/view-host.ts";
import {
	TestApp,
	TestAppApp,
	TestChild,
	TestKioskApp,
	TestNested,
	TestNestedApp,
	TestOther,
	TestOwnAccountApp,
	TestOwnBarApp,
	TestOwnKioskApp,
} from "./contract.ts";
import { testAppPlugin } from "./plugin.ts";

/** The test app's titles, a catalog of its own, so a page that renders them (Settings' Opens with) reports nothing. */
const messages = testAppPlugin.messages({
	en: {
		app: "App",
		child: "Child",
		global: "Global",
		items: "Items",
		kids: "Kids",
		kiosk: "Kiosk",
		nested: "Nested",
		other: "Other",
		ownAccount: "Own account",
		ownBar: "Own bar",
		ownKiosk: "Own kiosk",
		sheets: "Sheets",
		solo: "Solo",
		tabs: "Tabs",
		wide: "Wide",
		whole: "Whole page",
		throws: "Throws",
		unlisted: "Unlisted",
	},
});

/** A title of the test app (the tests read `data-` hooks). */
const title = (key: Parameters<typeof messages.message>[0]) => messages.message(key);

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	// An app no switcher, tile or Opens with lists, registered first: home's first app is the first listed one.
	appView(self, {
		app: testAppPlugin.app("unlisted"),
		title: title("unlisted"),
		Icon: FolderIcon,
		View: UnlistedApp,
		route: ONE,
		listed: false,
	});
	// The global app: home's first app by plugin name.
	appView(self, {
		app: testAppPlugin.app("global"),
		title: title("global"),
		Icon: FolderIcon,
		View: GlobalApp,
		route: ONE,
	});
	appView(self, { app: TestAppApp, title: title("app"), Icon: FolderIcon, View: KindApp, route: ONE });
	// The nested app shows a Settings face in its own piece (`settings`), so an open of one stays in it.
	appView(self, {
		app: TestNestedApp,
		title: title("nested"),
		Icon: FolderIcon,
		View: NestedApp,
		route: ONE,
		settings: "settings",
	});
	// It decides on the chrome by its piece; not listed, so no switcher or tile of another test shows it.
	appView(self, {
		app: TestKioskApp,
		title: title("kiosk"),
		Icon: FolderIcon,
		View: KioskApp,
		route: ONE,
		listed: false,
		chrome: "app",
	});
	// They draw their own bar at both widths: the first places no account of its own (the chrome's menu has it), the
	// second places it itself, the third decides on the chrome too.
	appView(self, {
		app: TestOwnBarApp,
		title: title("ownBar"),
		Icon: FolderIcon,
		View: OwnBarApp,
		route: ONE,
		listed: false,
		bar: "own",
	});
	appView(self, {
		app: TestOwnAccountApp,
		title: title("ownAccount"),
		Icon: FolderIcon,
		View: OwnAccountApp,
		route: ONE,
		listed: false,
		bar: "own",
		account: "own",
	});
	appView(self, {
		app: TestOwnKioskApp,
		title: title("ownKiosk"),
		Icon: FolderIcon,
		View: OwnKioskApp,
		route: ONE,
		listed: false,
		bar: "own",
		chrome: "app",
	});
	workspacePage(self, TestApp, { title: title("app"), Icon: FolderIcon });
	workspacePage(self, TestNested, { title: title("nested"), Icon: FolderIcon });
	workspacePage(self, TestChild, {
		title: title("child"),
		Icon: FolderIcon,
		views: [{ view: testAppPlugin.view("child"), title: title("child"), View: ChildOwn }],
	});
	workspacePage(self, TestOther, { title: title("other"), Icon: FolderIcon });
	workspaceView(self, { view: testAppPlugin.view("wide"), title: title("wide"), View: Wide });
	workspaceView(self, { view: testAppPlugin.view("items"), title: title("items"), View: Items, route: ONE });
	workspaceView(self, { view: testAppPlugin.view("tabs"), title: title("tabs"), View: Tabs, route: TAB });
	workspaceView(self, { view: testAppPlugin.view("solo"), title: title("solo"), View: Wide, nests: false });
	workspaceView(self, { view: testAppPlugin.view("sheets"), title: title("sheets"), View: Sheets, route: ONE });
	workspaceView(self, { view: testAppPlugin.view("whole"), title: title("whole"), View: Whole, area: "page" });
	workspaceView(self, { view: testAppPlugin.view("throws"), title: title("throws"), View: Throws });
	workspaceView(self, { view: testAppPlugin.view("kids"), title: title("kids"), View: Kids, kinds: [TestChild] });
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

/**
 * The app bound to its kind: a place with no workspace of `p4-test-app.app` on its path (the focus, else the path's own
 * workspace at the app's start), it can't show; home (no path) it shows.
 */
function KindApp(props: AppProps<string | undefined>) {
	const { focus, path } = props;
	const at = path.at(-1);
	if (at !== undefined && !path.some(({ kind }) => kind === TestApp.name))
		return <AppCannotShow app={TestAppApp} target={focus ?? { kind: "workspace", workspace: at.workspace }} />;
	return <AppProbe {...props} app={TestAppApp} />;
}

/** The unlisted app. */
function UnlistedApp(props: AppProps<string | undefined>) {
	return <AppProbe {...props} app="p4-test-app.unlisted" />;
}

/** The nested app. */
function NestedApp(props: AppProps<string | undefined>) {
	const probe = <AppProbe {...props} app={TestNestedApp} />;
	const { focus } = props;
	// Its Settings piece draws the focus's Settings face, as an app declaring one does.
	if (props.route.value !== "settings" || (focus?.kind !== "workspace" && focus?.kind !== "thing")) return probe;
	return (
		<>
			{probe}
			<Settings target={focus} />
		</>
	);
}

/** The kiosk app: the chrome shown at its piece `shown`, hidden at `hidden`, never said at `silent` (or none). */
function KioskApp(props: AppProps<string | undefined>) {
	const said = props.route.value;
	const probe = <AppProbe {...props} app={TestKioskApp} />;
	return said === "shown" || said === "hidden" ? <SaysChrome visible={said === "shown"}>{probe}</SaysChrome> : probe;
}

/** The app with its own bar that leaves the account to the chrome's menu. */
function OwnBarApp(props: AppProps<string | undefined>) {
	return <OwnBar {...props} app={TestOwnBarApp} />;
}

/** The app with its own bar that places the account itself. */
function OwnAccountApp(props: AppProps<string | undefined>) {
	return <OwnBar {...props} app={TestOwnAccountApp} />;
}

/** The app with its own bar that decides on the chrome: shown at its piece `shown`, hidden at `hidden`. */
function OwnKioskApp(props: AppProps<string | undefined>) {
	const said = props.route.value;
	const bar = <OwnBar {...props} app={TestOwnKioskApp} />;
	return said === "shown" || said === "hidden" ? <SaysChrome visible={said === "shown"}>{bar}</SaysChrome> : bar;
}

/**
 * An app's own bar: the chrome's switcher and menu in a header of its own, over its probe; it throws while it renders
 * at its piece `throws`.
 */
function OwnBar(props: AppProps<string | undefined> & { readonly app: string }) {
	if (props.route.value === "throws") throw new Error(`${props.app} threw`);
	return (
		<>
			<header data-own-bar="">
				<AppSwitcher />
				<ChromeMenu />
			</header>
			<AppProbe {...props} />
		</>
	);
}

/** Says whether the chrome shows, around `children`. */
function SaysChrome({ visible, children }: { readonly visible: boolean; readonly children: ReactNode }) {
	useChrome(visible);
	return children;
}

/** The global app, with a marker in the top bar's slot. */
function GlobalApp(props: AppProps<string | undefined>) {
	return (
		<>
			<AppProbe {...props} app="p4-test-app.global" />
			<TopBarSlot>
				<p data-slot="global" />
			</TopBarSlot>
		</>
	);
}

/**
 * An app as the tests read it: its id, how the address names it (`app` or `pick`), root, path (inert rows in
 * parentheses), focus and tab as `data-`; the opening probe; two tabs; for a workspace focus, the items view hosted
 * with the rest of the piece.
 */
function AppProbe({ app, choice, root, path, focus, route }: AppProps<string | undefined> & { readonly app: string }) {
	const tab = route.value;
	const onItems: OnPiece = (inner, how) => (how === "push" ? route.go(tab, inner) : route.replace(tab, inner));
	return (
		<section
			data-app={app}
			data-choice={choice.kind}
			data-focus={focus === null ? "" : keyOf(focus)}
			data-path={path.map(({ workspace, present }) => (present ? workspace : `(${workspace})`)).join("/")}
			data-root={root ?? ""}
			data-tab={tab ?? ""}
		>
			<OpenProbe />
			<SheetProbe />
			<button data-tab-go="t1" type="button" onClick={() => route.go("t1")}>
				t1
			</button>
			<button data-tab-go="t2" type="button" onClick={() => route.go("t2")}>
				t2
			</button>
			{focus?.kind === "workspace" ? (
				<HostedView target={focus} view={testAppPlugin.view("items")} piece={route.inner} onPiece={onItems} />
			) : null}
		</section>
	);
}

/** A sheet over the app with the opening probe in it (`data-probe-sheet`), as a phone's drawer opens a target. */
function SheetProbe() {
	const sheet = useSheet();
	return (
		<>
			<button data-probe-sheet-open="" type="button" onClick={() => sheet.open("probe")}>
				sheet
			</button>
			{sheet.isOpen("probe") ? (
				<div data-probe-sheet="">
					<OpenProbe />
				</div>
			) : null}
		</>
	);
}

/**
 * The opening probe: the workspace id typed in (`data-open-id`) opened through the view host (`data-open-target`), left
 * for (`data-go-to`, `useOpenWorkspace`), or opened in its Settings face (`data-open-settings`), or that of the person
 * typed in beside it (`data-open-person`) as seen there.
 */
function OpenProbe() {
	const host = useViewHost();
	const goTo = useOpenWorkspace();
	// The id typed in the page: made here, as the address's are.
	const typed = (button: HTMLElement) =>
		(button.parentElement!.querySelector("[data-open-id]") as HTMLInputElement).value as WorkspaceId;
	return (
		<span>
			<input data-open-id="" />
			<button
				data-open-target=""
				type="button"
				onClick={(event) => host.openTarget({ kind: "workspace", workspace: typed(event.currentTarget) })}
			>
				open
			</button>
			<button
				data-open-view=""
				type="button"
				onClick={(event) =>
					host.openTarget(
						{ kind: "workspace", workspace: typed(event.currentTarget) },
						{ kind: "view", view: testAppPlugin.view("wide") },
					)
				}
			>
				open wide
			</button>
			<button data-go-to="" type="button" onClick={(event) => goTo(typed(event.currentTarget))}>
				go to
			</button>
			<input data-open-person="" />
			<button
				data-open-settings=""
				type="button"
				onClick={(event) => {
					const workspace = typed(event.currentTarget);
					const person = (
						event.currentTarget.parentElement!.querySelector("[data-open-person]") as HTMLInputElement
					).value as PersonId;
					host.openTarget(
						person === "" ? { kind: "workspace", workspace } : { kind: "person", workspace, person },
						{ kind: "settings" },
					);
				}}
			>
				settings
			</button>
		</span>
	);
}

/** A target as a `data-` key: `w.<ws>`, `t.<ws>.<thing>`, `p.`, `g.`. */
function keyOf(target: Target): string {
	switch (target.kind) {
		case "workspace":
			return `w.${target.workspace}`;
		case "thing":
			return `t.${target.workspace}.${target.thing}`;
		case "person":
			return `p.${target.workspace}.${target.person}`;
		case "group":
			return `g.${target.workspace}.${target.group}`;
	}
}

/** The child's own view, with the opening probe. */
function ChildOwn({ workspace }: WorkspaceViewProps) {
	return (
		<div data-child-own={workspace}>
			<OpenProbe />
		</div>
	);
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

/** A view offered on child workspaces only (`kinds`). */
function Kids({ workspace }: WorkspaceViewProps) {
	return <p data-kids={workspace} />;
}

/** A view that takes the whole page: the chrome keeps only its corner button around it. */
function Whole({ workspace }: WorkspaceViewProps) {
	return <p data-whole={workspace} />;
}

/** A view that throws while it renders. */
function Throws(): never {
	throw new Error("the test app's view threw");
}

/** The nested layout's two panes: their ids are made here, where the layout gets them. */
const ITEMS = ["p1", "p2"] as PaneId[];

/** A tab's pane: the tabs host keys its tabs by the address's workspace text, its pane ids made here. */
const tabPane = (key: string) => key as PaneId;

/** A nested pane layout of two panes, the focused one in the route. */
function Items({ workspace, route }: WorkspaceViewProps<string | undefined>) {
	const [tree, setTree] = useStoredGrid<PaneNode>(`${testAppPlugin.id("items")}:${workspace}`, {
		parse: parsePaneTree,
		initial: paneTree(ITEMS),
	});
	// p1 with an icon, p2 without: a tab draws both.
	const panes = ITEMS.map((pane) => ({
		pane,
		title: pane,
		Icon: pane === "p1" ? FolderIcon : undefined,
		closable: true,
		render: () => <p data-item={pane} />,
	}));
	// The address's piece names one of the items: a pane's id, read back as one.
	const focused = route.value as PaneId | undefined;
	return (
		<div data-items={workspace} data-focused={route.value ?? ""} style={{ height: 300 }}>
			<PaneLayout
				panes={panes}
				tree={tree}
				onChange={setTree}
				focused={focused}
				onFocus={(pane) => route.go(pane)}
				onClose={(closed) => {
					const next = closePanes(tree, closed, focused);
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
	const [grid, setGrid] = useStoredGrid<TabsGrid>(`${testAppPlugin.id("tabs")}:${workspace}`, {
		parse: parseTabs,
		initial: { tree: paneTree([]), tabs: {} },
	});
	const focus = route.value;
	// A tab's view and piece; the focused one also shown in its group.
	const withTab = (key: string, view: string, piece: readonly string[], shown: boolean): TabsGrid => {
		const tree = grid.tabs[key] !== undefined ? grid.tree : paneTree([...Object.keys(grid.tabs), key].map(tabPane));
		return { tree: shown ? activatePane(tree, tabPane(key)) : tree, tabs: { ...grid.tabs, [key]: { view, piece } } };
	};
	const focusedKey = focus?.workspace;
	if (
		focus !== undefined &&
		(grid.tabs[focus.workspace]?.view !== focus.view ||
			!same(grid.tabs[focus.workspace]?.piece, route.inner) ||
			groupOf(grid.tree, tabPane(focus.workspace))?.active !== focus.workspace)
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
			pane: tabPane(key),
			title: key,
			closable: true,
			render: () => (
				<HostedView
					target={{ kind: "workspace", workspace: key as WorkspaceId }}
					view={tab.view as ViewId}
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
				onExternalDrop={(_at, drop) => route.go({ workspace: drop.key, view: testAppPlugin.view("items") }, [])}
				focused={focusedKey === undefined ? undefined : tabPane(focusedKey)}
				onFocus={(key) => {
					const tab = grid.tabs[key];
					if (tab !== undefined) route.go({ workspace: key, view: tab.view }, tab.piece);
				}}
				onClose={(closed) => {
					const next = closePanes(grid.tree, closed, focusedKey === undefined ? undefined : tabPane(focusedKey));
					const tabs = Object.fromEntries(
						Object.entries(grid.tabs).filter(([key]) => !closed.includes(tabPane(key))),
					);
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
