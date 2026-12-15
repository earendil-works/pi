// The test app's page (the proof of the route API; test code, plain elements with `data-` hooks; the page's one slot is
// `test-frame`'s, or the chrome's in the chrome's tests): the app `p4-test-app.unlisted` (registered first, not listed:
// no switcher, tile or Opens with offers it, nor is it home's first app), the app `p4-test-app.global` (home's first by
// plugin name; `test-home` brings a second), the app `p4-test-app.app`, which its workspace kind `p4-test-app.app`
// opens with (its `making`, `server.ts`) and which shows only targets with a workspace of that kind on their path
// (elsewhere `AppCannotShow`), the app `p4-test-app.kiosk` (not listed; it decides on the chrome, `frame: "app"`:
// hidden at its piece `hidden`, shown at `shown`, never said at `silent`), the app `p4-test-app.own` (not listed; it
// places the chrome's items itself, `frame: "own"`: the chrome's `AppSwitcher` in its first title bar item, its
// `ChromeMenu`, its title, `TitleBarTitle`, an item, `Account` in the last; at its piece `second` a second title after
// it; it throws at its piece `throws`), and
// the app `p4-test-app.nested`, which `p4-test-app.nested` workspaces open with (its Settings piece `settings`, drawing
// the focus's Settings face), each
// printing its `AppProps` and hosting the all-workspace view `p4-test-app.items` (a nested pane layout of two panes;
// a title bar item and title of its own, shown only while it is the page's top view) for a workspace focus: the
// app's tab, then the items' focused pane, in one address; each with an opening probe
// (`useLinks().open` of an id typed in, naming no destination, the view `p4-test-app.wide`, the target's defaults or
// its Settings face; `useLinks().replace` naming none). The
// child's own view (with the opening probe too); the all-workspace views `p4-test-app.wide`, `p4-test-app.tabs` (a host
// of tabs by target: the focused tab's piece from the address, the others' from the stored grid), `p4-test-app.solo`
// (never nests), `p4-test-app.sheets` (two nested sheets and a pick that finishes them, `useSheet`),
// `p4-test-app.whole` (the whole page), `p4-test-app.throws` (it throws while it renders), and `p4-test-app.kids`,
// offered on `p4-test-app.child` workspaces only (`kinds`). Persons and groups open in the things plugin's own views
// (`pi.things.person`, `pi.things.group`). The global app at its piece `bar` fills the title bar with a title and
// wide items, one of them mounted later though declared first.

import { defineFacet, type PersonId, Translations, type ViewId, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	AppCannotShow,
	type AppProps,
	appView,
	type Command,
	FolderIcon,
	HostedView,
	type OnPiece,
	type RouteShape,
	Settings,
	type Target,
	useCommand,
	useLinks,
	usePageSlot,
	useSheet,
	type WorkspaceViewProps,
	workspacePage,
	workspaceView,
} from "@earendil-works/p4/v1/web";
import {
	Account,
	AppSwitcher,
	ChromeMenu,
	TitleBarItem,
	TitleBarTitle,
	useChrome,
} from "@earendil-works/p4/v1/web/chrome";
import {
	activatePane,
	applyPaneEdit,
	closePanes,
	groupOf,
	type PaneId,
	PaneLayout,
	type PaneNode,
	paneTree,
	parsePaneTree,
	startPaneDrag,
} from "@earendil-works/p4/v1/web/layout";
import { type ReactNode, useRef, useState } from "react";
import {
	TestApp,
	TestAppApp,
	TestChild,
	TestKioskApp,
	TestNested,
	TestNestedApp,
	TestOther,
	TestOwnApp,
} from "./contract.ts";
import { testAppPlugin } from "./plugin.ts";
import { testAppWeb } from "./web-plugin.ts";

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
		own: "Own",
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
		id: testAppPlugin.app("unlisted"),
		title: title("unlisted"),
		icon: FolderIcon,
		component: UnlistedApp,
		route: ONE,
		listed: false,
	});
	// The global app: home's first app by plugin name.
	appView(self, {
		id: testAppPlugin.app("global"),
		title: title("global"),
		icon: FolderIcon,
		component: GlobalApp,
		route: ONE,
	});
	appView(self, { id: TestAppApp, title: title("app"), icon: FolderIcon, component: KindApp, route: ONE });
	// The nested app shows a Settings face in its own piece (`settings`), so an open of one stays in it.
	appView(self, {
		id: TestNestedApp,
		title: title("nested"),
		icon: FolderIcon,
		component: NestedApp,
		route: ONE,
		settingsPiece: "settings",
	});
	// It decides on the chrome by its piece; not listed, so no switcher or tile of another test shows it.
	appView(self, {
		id: TestKioskApp,
		title: title("kiosk"),
		icon: FolderIcon,
		component: KioskApp,
		route: ONE,
		listed: false,
		frame: "app",
	});
	// It places the chrome's items in the title bar itself at both widths.
	appView(self, {
		id: TestOwnApp,
		title: title("own"),
		icon: FolderIcon,
		component: OwnBar,
		route: ONE,
		listed: false,
		frame: "own",
	});
	workspacePage(self, TestApp, { title: title("app"), icon: FolderIcon });
	workspacePage(self, TestNested, { title: title("nested"), icon: FolderIcon });
	workspacePage(self, TestChild, {
		title: title("child"),
		icon: FolderIcon,
		views: [{ id: testAppPlugin.view("child"), title: title("child"), component: ChildOwn }],
	});
	workspacePage(self, TestOther, { title: title("other"), icon: FolderIcon });
	workspaceView(self, { id: testAppPlugin.view("wide"), title: title("wide"), component: Wide });
	workspaceView(self, { id: testAppPlugin.view("items"), title: title("items"), component: Items, route: ONE });
	workspaceView(self, { id: testAppPlugin.view("tabs"), title: title("tabs"), component: Tabs, route: TAB });
	workspaceView(self, { id: testAppPlugin.view("solo"), title: title("solo"), component: Wide, nests: false });
	workspaceView(self, { id: testAppPlugin.view("sheets"), title: title("sheets"), component: Sheets, route: ONE });
	workspaceView(self, { id: testAppPlugin.view("whole"), title: title("whole"), component: Whole, area: "page" });
	workspaceView(self, { id: testAppPlugin.view("throws"), title: title("throws"), component: Throws });
	workspaceView(self, { id: testAppPlugin.view("kids"), title: title("kids"), component: Kids, kinds: [TestChild] });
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

/** The own app's command, handled by a title bar item's button at its piece `command`. */
export const OwnCommand: Command = { id: testAppPlugin.id("own-command"), title: messages.message("own") };

/** A title bar item's button handling `OwnCommand`. */
function ItemCommand() {
	useCommand(OwnCommand, () => undefined);
	return (
		<button type="button" data-own-command="">
			command
		</button>
	);
}

/** A title and a subtitle longer than any bar. */
const LONG = "A rather long name for a screen, ".repeat(8);

/**
 * The app placing the chrome's items itself: the chrome's switcher in its first item (`data-own-bar`, a marker
 * `data-own-extra` in it at its piece `extra`), the chrome's menu, its title, an item (`data-own-action`), the account
 * in its last item, over its probe; at its piece `second` a second title (`data-own-second`), at its piece `long` a
 * long title and subtitle; it throws while it renders at its piece `throws`.
 */
function OwnBar(props: AppProps<string | undefined>) {
	if (props.route.value === "throws") throw new Error(`${TestOwnApp} threw`);
	return (
		<>
			<TitleBarItem>
				<span data-own-bar="">
					<AppSwitcher />
				</span>
				{props.route.value === "extra" ? <span data-own-extra="">extra</span> : null}
			</TitleBarItem>
			<ChromeMenu />
			{props.route.value === "command" ? (
				<TitleBarItem>
					<ItemCommand />
				</TitleBarItem>
			) : null}
			<TitleBarTitle
				subtitle={<span data-own-subtitle="">{props.route.value === "long" ? LONG : "sub"}</span>}
				title={<span data-own-title="">{props.route.value === "long" ? LONG : "Own"}</span>}
			/>
			{props.route.value === "second" ? <TitleBarTitle title={<span data-own-second="">Second</span>} /> : null}
			<TitleBarItem>
				<span data-own-action="">a</span>
			</TitleBarItem>
			<TitleBarItem>
				<span data-own-account="">
					<Account />
				</span>
			</TitleBarItem>
			<AppProbe {...props} app={TestOwnApp} />
		</>
	);
}

/** Says whether the chrome shows, around `children`. */
function SaysChrome({ visible, children }: { readonly visible: boolean; readonly children: ReactNode }) {
	useChrome(visible);
	return children;
}

/** The global app, at its piece `bar` with items in the title bar. */
function GlobalApp(props: AppProps<string | undefined>) {
	return (
		<>
			<AppProbe {...props} app="p4-test-app.global" />
			{props.route.value === "bar" ? <BarItems /> : null}
		</>
	);
}

/** The names of `BarItems`' items, in the order declared. */
const BAR_ITEMS = ["a", "b", "c", "d", "e", "f"] as const;

/**
 * A title (`data-bar-title`) and wide items (`data-bar-item`, each a button marking itself `data-bar-pressed` when
 * pressed), one declared first but mounted only once `data-bar-add` is pressed (`late`), the last one deeper
 * (`f`), and one opening a popup of its own (`data-bar-popup`, `aria-haspopup`).
 */
function BarItems() {
	const [late, setLate] = useState(false);
	return (
		<>
			<TitleBarTitle title={<span data-bar-title="">Items</span>} />
			{late ? <BarItem name="late" /> : null}
			{BAR_ITEMS.slice(0, -1).map((name) => (
				<BarItem key={name} name={name} />
			))}
			<TitleBarItem>
				<button aria-haspopup="menu" data-bar-popup="" type="button">
					a popup of its own
				</button>
			</TitleBarItem>
			<div>
				<BarItem name="f" />
			</div>
			<button data-bar-add="" onClick={() => setLate(true)} type="button">
				add
			</button>
		</>
	);
}

/** One wide item of `BarItems`, named `name`. */
function BarItem({ name }: { readonly name: string }) {
	const [pressed, setPressed] = useState(false);
	return (
		<TitleBarItem>
			<button
				data-bar-item={name}
				data-bar-pressed={pressed ? "" : undefined}
				onClick={() => setPressed(true)}
				style={{ inlineSize: 160 }}
				type="button"
			>
				item {name}
			</button>
		</TitleBarItem>
	);
}

/**
 * An app as the tests read it: its id, root, path (inert rows in parentheses), focus and tab as `data-`; the opening
 * probe; two tabs; for a workspace focus, the items view hosted with the rest of the piece.
 */
function AppProbe({ app, root, path, focus, route }: AppProps<string | undefined> & { readonly app: string }) {
	const tab = route.value;
	const onItems: OnPiece = (inner, how) => (how === "push" ? route.go(tab, inner) : route.replace(tab, inner));
	return (
		<section
			data-app={app}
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
 * The opening probe: the workspace id typed in (`data-open-id`) opened through the view host (`useLinks().open`) naming
 * no destination (`data-open-target`), the same in place of the current entry (`data-replace-target`), the view
 * `p4-test-app.wide` (`data-open-view`), its defaults (`data-go-to`), or its Settings face (`data-open-settings`), or
 * that of the person typed in beside it (`data-open-person`) as seen there.
 */
function OpenProbe() {
	const links = useLinks();
	// The id typed in the page: made here, as the address's are.
	const typed = (button: HTMLElement) =>
		(button.parentElement!.querySelector("[data-open-id]") as HTMLInputElement).value as WorkspaceId;
	return (
		<span>
			<input data-open-id="" />
			<button
				data-open-target=""
				type="button"
				onClick={(event) => links.open({ kind: "workspace", workspace: typed(event.currentTarget) })}
			>
				open
			</button>
			<button
				data-replace-target=""
				type="button"
				onClick={(event) => links.replace({ kind: "workspace", workspace: typed(event.currentTarget) })}
			>
				replace
			</button>
			<button
				data-open-view=""
				type="button"
				onClick={(event) =>
					links.open(
						{ kind: "workspace", workspace: typed(event.currentTarget) },
						{ kind: "view", view: testAppPlugin.view("wide") },
					)
				}
			>
				open wide
			</button>
			<button
				data-go-to=""
				type="button"
				onClick={(event) =>
					links.open({ kind: "workspace", workspace: typed(event.currentTarget) }, { kind: "default" })
				}
			>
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
					links.open(person === "" ? { kind: "workspace", workspace } : { kind: "person", workspace, person }, {
						kind: "settings",
					});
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
function Sheets({ route }: WorkspaceViewProps<readonly [], string | undefined>) {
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

/** The items' arrangement, per person on this device, a part per workspace. */
const ItemsGrid = testAppWeb.pageSlot("items", {
	initial: paneTree(ITEMS),
	stored: { version: 1, parse: parsePaneTree },
});

/** A nested pane layout of two panes, the focused one in the route. */
function Items({ workspace, route }: WorkspaceViewProps<readonly [], string | undefined>) {
	const [tree, setTree] = usePageSlot(ItemsGrid, workspace);
	// p1 with an icon, p2 without: a tab draws both.
	const panes = ITEMS.map((pane) => ({
		pane,
		title: pane,
		icon: pane === "p1" ? FolderIcon : undefined,
		closable: true,
		// Each item's text a selectable region (Select all's), its selection opted in as content's is.
		content: (
			<p data-item={pane} data-selectable="" style={{ WebkitUserSelect: "text", userSelect: "text" }}>
				text of {pane}
			</p>
		),
	}));
	// The address's piece names one of the items: a pane's id, read back as one.
	const focused = route.value as PaneId | undefined;
	return (
		<div data-items={workspace} data-focused={route.value ?? ""} style={{ height: 300 }}>
			{/* In the window's title bar only as the page's top view: hosted in an app, nothing. */}
			<TitleBarItem>
				<button data-items-trailing={workspace} type="button">
					items
				</button>
			</TitleBarItem>
			<TitleBarTitle title={<span data-items-title={workspace}>Items</span>} />
			<PaneLayout
				panes={panes}
				tree={tree}
				onChange={(edit) => setTree((now) => applyPaneEdit(now, edit))}
				focused={focused}
				// A tab is a step, a press inside a pane moves the focus in place.
				onFocus={(pane, { by }) => (by === "tab" ? route.go(pane) : route.replace(pane))}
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

/** The tabs host's grid, per person on this device, a part per workspace. */
const TabsGrids = testAppWeb.pageSlot<TabsGrid>("tabs", {
	initial: { tree: paneTree([]), tabs: {} },
	stored: { version: 1, parse: parseTabs },
});

/** A host of tabs by target: the focused tab's piece from the address, the others' from the stored grid. */
function Tabs({ workspace, route }: WorkspaceViewProps<readonly [], Focus>) {
	const [grid, setGrid] = usePageSlot(TabsGrids, workspace);
	// The grid as the last write left it, ahead of the render that reads it: a press in a nested pane writes its tab's
	// piece, then focuses the tab, in one event.
	const kept = useRef(grid);
	kept.current = grid;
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
		const onPiece: OnPiece = (next, how) => {
			if (how === "push") route.go({ workspace: key, view: tab.view }, next);
			else if (here) route.replace({ workspace: key, view: tab.view }, next);
			else {
				kept.current = withTab(key, tab.view, next, false);
				setGrid(kept.current);
			}
		};
		return {
			pane: tabPane(key),
			title: key,
			closable: true,
			content: (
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
				// Edits and closes apply to the grid as the last write left it (`kept`): this host writes it from its tabs'
				// pieces too.
				onChange={(edit) => {
					const tree = applyPaneEdit(kept.current.tree, edit);
					if (tree === kept.current.tree) return;
					kept.current = { ...kept.current, tree };
					setGrid(kept.current);
				}}
				onExternalDrop={(_at, drop) => route.go({ workspace: drop.key, view: testAppPlugin.view("items") }, [])}
				focused={focusedKey === undefined ? undefined : tabPane(focusedKey)}
				onFocus={(key, { by }) => {
					const tab = kept.current.tabs[key];
					if (tab === undefined) return;
					// A tab is a step, a press inside a pane moves the focus in place.
					if (by === "tab") route.go({ workspace: key, view: tab.view }, tab.piece);
					else route.replace({ workspace: key, view: tab.view }, tab.piece);
				}}
				onClose={(closed) => {
					const now = kept.current;
					const next = closePanes(now.tree, closed, focusedKey === undefined ? undefined : tabPane(focusedKey));
					const tabs = Object.fromEntries(
						Object.entries(now.tabs).filter(([key]) => !closed.includes(tabPane(key))),
					);
					kept.current = { tree: next.tree, tabs };
					setGrid(kept.current);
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
