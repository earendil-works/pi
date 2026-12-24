// Command scopes and handlers in a page (`src/api/v1/web/command-scope.ts`, `scope-walk.ts`,
// `overlay-wrappers.ts`, `popup.ts`): a handler mounted is one entry in its nearest scope, gone at its unmount (the
// scope's map empties, and a handler held from before runs nothing), and a re-render, its function new each time,
// registers nothing again while the latest function runs; a scope unmounted is collected (the `WeakMap` by element
// keeps nothing); the scopes the base makes (the page-level one, the main one on its own element, a part, a modal one)
// with their parents, a modal scope walking on to the page-level one and taking the start of a press from outside it;
// with nothing focused, the start at the main scope's innermost default child (a view, a host's focused pane's), and
// with a scope's own element focused (a pane's body) at its view, a control in it starting at its nearest scope;
// content a portal draws marked with the scope it is declared in; one keyed scope for two places; overlays: a popup
// open counted once (a bare one drawing no scope, a wrapper's with its popup as its scope, the `Menu` and `ContextMenu`
// wrappers alike), a caller's popup state the one the root follows, an overlay gone with its root while open, a modal
// scope under a root but outside its popup an overlay of its own, nested modal scopes mounted together in nesting
// order; the commands' version, changed once a turn handlers mount and never for a re-render; a list from a
// remembered focus beneath the caller's own overlay; and the page-level switch, off while any switch is mounted. The
// built-ins' scopes: `PaneLayout`'s panes (`plugins/layout/test/pane-scopes.test.tsx`), `SheetFrame`'s and the small
// sheets' (`plugins/things/test/sheet-frame.test.tsx`), a title bar item's
// (`plugins/chrome/test/title-bar-items.component.test.tsx`).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import {
	type Command,
	CommandScope,
	ContextMenu,
	createPortal,
	Menu,
	Popover,
	useCommand,
	usePageCommands,
	usePopup,
} from "@earendil-works/pi-roam/v1/web";
import {
	CommandScopeMark,
	CommandScopeProvider,
	commandsAt,
	NamedCommandScope,
	useCommandsVersion,
	useDefaultCommandScope,
	useKeyedCommandScopes,
	useMainCommandScope,
} from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { type ReactNode, useLayoutEffect, useState } from "react";
import { scopesOf } from "../src/api/v1/web/scope-walk.ts";
import { Save } from "./plugins/commands-probe/commands.ts";
import { collected } from "./world-page.tsx";

let page: ComponentPage;

afterEach(() => assert.deepEqual(page.errors, [], "the page reported nothing"));

/** The commands handled on the walk from `selector`'s element, each `<command> @ <scope>`. */
function handledFrom(selector: string): readonly string[] {
	const element = document.querySelector(selector);
	if (element === null) assert.fail(`${selector} is not drawn`);
	return commandsAt(element).map(({ command, scope }) => `${command.split(".").at(-1)} @ ${scope.name}`);
}

/** A component handling `command` with a function new at each render, counting the runs. */
function Handling({ command, runs }: { readonly command: Command; readonly runs: { count: number } }) {
	const [renders, setRenders] = useState(0);
	useCommand(command, () => {
		runs.count += renders + 1;
	});
	return (
		<button type="button" data-handling onClick={() => setRenders(renders + 1)}>
			{renders}
		</button>
	);
}

/** A page-level command of the cases'. */
const Open: Command = { ...Save, id: "roam-test.open" };

/** The page-level switches' keys. */
const SWITCHES = ["one", "two"];

/** The commands handled on the walk with nothing focused. */
function handledFromNothing(): readonly string[] {
	return commandsAt(null).map(({ command, scope }) => `${command.split(".").at(-1)} @ ${scope.name}`);
}

/** The scope at `selector`'s element and that element, held weakly (nothing of the case keeps them). */
function weaklyHeld(selector: string): readonly WeakRef<object>[] {
	const element = document.querySelector(selector)?.parentElement;
	const scope = commandsAt(document.querySelector(selector))[0]?.scope;
	if (element === null || element === undefined || scope === undefined) assert.fail(`${selector} has no scope`);
	return [new WeakRef(scope), new WeakRef(element)];
}

/** The element `selector` matches, once drawn. */
function drawn(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const element = document.querySelector<HTMLElement>(selector);
		if (element === null) assert.fail(`${selector} is not drawn`);
		return element;
	});
}

/** Re-renders the `Handling` component (its function new) until it shows `count`. */
async function bump(count: number): Promise<void> {
	await page.user.click(document.querySelector("[data-handling]")!);
	await waitFor(() => assert.equal(document.querySelector("[data-handling]")?.textContent, String(count)));
}

describe("registration", () => {
	it("is one entry in the nearest scope while mounted, none after; a re-render registers nothing again", async () => {
		page = await componentPage({ builtIns: [] });
		const runs = { count: 0 };
		function Shown({ on }: { readonly on: boolean }) {
			return (
				<NamedCommandScope name="part">
					<i data-in-part />
					{on ? <Handling command={Save} runs={runs} /> : null}
				</NamedCommandScope>
			);
		}
		page.render(<Shown on />);
		await waitFor(() => assert.deepEqual(handledFrom("[data-in-part]"), ["save @ part"]));
		// Once mounted for good: StrictMode replays the mount's effects after its passive effects, a turn later.
		await bump(1);
		const [entry] = commandsAt(document.querySelector("[data-in-part]"));
		const handler = entry?.handler;
		// Read once: `rendered` counts the renders since the last read.
		page.rendered("Handling");
		await bump(2);
		await bump(3);
		assert.equal(page.rendered("Handling").length, 2, "re-rendered twice");
		assert.equal(entry?.scope.handlers.get(Save.id)?.length, 1, "one entry");
		assert.ok(commandsAt(document.querySelector("[data-in-part]"))[0]?.handler === handler, "the same entry");
		void handler?.run(undefined);
		assert.equal(runs.count, 4, "the latest function runs (the render's count, 3, plus one)");
		page.render(<Shown on={false} />);
		await waitFor(() => assert.ok(document.querySelector("[data-handling]") === null, "unmounted"));
		assert.equal(entry?.scope.handlers.size, 0, "the scope's map is empty");
		void handler?.run(undefined);
		assert.equal(runs.count, 4, "a handler held from before its unmount runs nothing");
	});

	it("registers nothing for an undefined handler", async () => {
		page = await componentPage({ builtIns: [] });
		function Maybe() {
			useCommand(Save, undefined);
			return <i data-maybe />;
		}
		page.render(<Maybe />);
		await waitFor(() => assert.ok(document.querySelector("[data-maybe]") !== null));
		assert.deepEqual(handledFrom("[data-maybe]"), []);
	});

	it("lets an unmounted scope and its element go", async () => {
		page = await componentPage({ builtIns: [] });
		const runs = { count: 0 };
		page.render(
			<NamedCommandScope name="gone">
				<i data-gone />
				<Handling command={Save} runs={runs} />
			</NamedCommandScope>,
		);
		await waitFor(() => assert.deepEqual(handledFrom("[data-gone]"), ["save @ gone"]));
		const refs = weaklyHeld("[data-gone]");
		page.render(null);
		await waitFor(() => assert.ok(document.querySelector("[data-gone]") === null, "unmounted"));
		assert.ok(await collected(page, refs), "the scope and its element are collected");
	});
});

describe("the scopes made", () => {
	it("walks a part, the main scope and the page-level one; a modal scope's parent is the page-level one", async () => {
		page = await componentPage({ builtIns: [] });
		function PageLevel() {
			useCommand(Open, () => undefined);
			return null;
		}
		function InMain() {
			useCommand(Save, () => undefined);
			return <i data-main-part />;
		}
		function Shown({ modal }: { readonly modal: boolean }) {
			return (
				<>
					<PageLevel />
					<Main>
						<InMain />
						{modal ? (
							<CommandScope modal>
								<i data-modal />
							</CommandScope>
						) : null}
					</Main>
				</>
			);
		}
		page.render(<Shown modal={false} />);
		await waitFor(() => assert.deepEqual(handledFrom("[data-main-part]"), ["save @ main", "open @ page"]));
		assert.deepEqual(handledFrom("[data-main]"), ["save @ main", "open @ page"], "the main area itself is the scope");
		assert.deepEqual(handledFromNothing(), ["save @ main", "open @ page"], "nothing focused: the main scope");
		page.render(<Shown modal />);
		await waitFor(() => assert.ok(document.querySelector("[data-modal]") !== null, "the modal scope drawn"));
		assert.deepEqual(handledFrom("[data-modal]"), ["open @ page"], "the modal scope skips the main one");
		assert.deepEqual(handledFrom("[data-main-part]"), ["open @ page"], "and starts a press from outside it");
		assert.equal(scopesOf(window).page?.kind, "page");
	});

	it("starts a press with nothing focused at the main scope's innermost default child: the host's focused pane's view", async () => {
		page = await componentPage({ builtIns: [] });
		const ran: string[] = [];
		page.render(
			<Main>
				<NamedCommandScope name="app">
					<TwoPanes focused="right" ran={ran} />
				</NamedCommandScope>
			</Main>,
		);
		await waitFor(() =>
			assert.deepEqual(
				handledFromNothing(),
				["save @ view right", "close @ pane right"],
				"a press with nothing focused reaches the focused part's view",
			),
		);
		assert.deepEqual(
			handledFrom("[data-main]"),
			["save @ view right", "close @ pane right"],
			"the main area holding the focus alike",
		);
		// Two hosted views in two panes, each the only named child of its pane's scope: the host's choice decides.
		void commandsAt(null)[0]?.handler.run(undefined);
		page.render(
			<Main>
				<NamedCommandScope name="app">
					<TwoPanes focused="left" ran={ran} />
				</NamedCommandScope>
			</Main>,
		);
		await waitFor(() =>
			assert.deepEqual(
				handledFromNothing(),
				["save @ view left", "close @ pane left"],
				"the host focused the left one",
			),
		);
		void commandsAt(null)[0]?.handler.run(undefined);
		assert.deepEqual(ran, ["right", "left"], "the host's focused pane's view runs");
	});

	it("starts a press focused on a scope's own element (a pane's body) at its view; one on a control in it at its scope", async () => {
		page = await componentPage({ builtIns: [] });
		page.render(
			<Main>
				<TwoPanes focused="right" ran={[]} />
			</Main>,
		);
		// Once the left pane's view and its handlers are mounted (read from inside the view).
		await waitFor(() => assert.equal(handledFrom('[data-in-view="left"]').length, 2));
		assert.deepEqual(
			handledFrom('[data-pane-own="left"]'),
			["save @ view left", "close @ pane left"],
			"a focus on the pane's own element starts at its view",
		);
		assert.deepEqual(
			handledFrom('[data-pane-control="left"]'),
			["close @ pane left"],
			"a control: its nearest scope",
		);
	});

	it("marks content a portal draws with the scope it is declared in", async () => {
		page = await componentPage({ builtIns: [] });
		function Declaring() {
			useCommand(Save, () => undefined);
			return createPortal(
				<CommandScopeMark>
					<button type="button" data-portalled>
						in a portal
					</button>
				</CommandScopeMark>,
				document.body,
			);
		}
		page.render(
			<NamedCommandScope name="view">
				<Declaring />
			</NamedCommandScope>,
		);
		await waitFor(() => assert.deepEqual(handledFrom("[data-portalled]"), ["save @ view"]));
	});

	it("keeps the keyed scopes and their answer while the names stay, derived in render without filling a map", async () => {
		page = await componentPage({ builtIns: [] });
		const seen: { answer: (key: string) => unknown; left: unknown }[] = [];
		function Keyed({ keys }: { readonly keys: readonly string[] }) {
			const scopeOf = useKeyedCommandScopes("pane", keys);
			useLayoutEffect(() => {
				seen.push({ answer: scopeOf, left: keys.includes("left") ? scopeOf("left") : undefined });
			});
			return null;
		}
		page.render(<Keyed keys={["left", "right"]} />);
		await waitFor(() => assert.ok(seen.length > 0, "rendered"));
		const first = seen.at(-1)!;
		page.render(<Keyed keys={["right", "left"]} />);
		await waitFor(() => assert.ok(seen.at(-1) !== first, "rendered again"));
		assert.ok(seen.at(-1)?.answer === first.answer, "the same names in a new array: the same answer");
		assert.ok(seen.at(-1)?.left === first.left, "and the same scope");
		page.render(<Keyed keys={["right"]} />);
		await waitFor(() => assert.equal(seen.at(-1)?.left, undefined, "left dropped"));
		page.render(<Keyed keys={["left", "right"]} />);
		await waitFor(() => assert.ok(seen.at(-1)?.answer !== first.answer, "the names changed: a new answer"));
		assert.ok(seen.at(-1)?.left !== first.left, "a key dropped and back: a new scope");
	});

	it("gives one keyed scope to two places of a part", async () => {
		page = await componentPage({ builtIns: [] });
		const ran: string[] = [];
		function Part({ name }: { readonly name: string }) {
			useCommand(Save, () => {
				ran.push(name);
			});
			return <i data-part={name} />;
		}
		function TwoPlaces() {
			const scopeOf = useKeyedCommandScopes("pane", KEYS);
			return (
				<>
					{KEYS.map((key) => (
						<div key={`head-${key}`} data-head={key} ref={scopeOf(key).ref}>
							<CommandScopeProvider scope={scopeOf(key)}>
								<Part name={`${key} head`} />
							</CommandScopeProvider>
						</div>
					))}
					{KEYS.map((key) => (
						<div key={`body-${key}`} data-body={key} ref={scopeOf(key).ref}>
							<CommandScopeProvider scope={scopeOf(key)}>
								<i data-in-body={key} />
							</CommandScopeProvider>
						</div>
					))}
				</>
			);
		}
		page.render(<TwoPlaces />);
		await waitFor(() => assert.deepEqual(handledFrom('[data-in-body="left"]'), ["save @ pane left"]));
		void commandsAt(document.querySelector('[data-in-body="left"]'))[0]?.handler.run(undefined);
		void commandsAt(document.querySelector('[data-head="right"]'))[0]?.handler.run(undefined);
		assert.deepEqual(ran, ["left head", "right head"], "each place runs its own part's handler");
	});
});

describe("overlays", () => {
	it("counts a popup open as one overlay, with its wrapper's popup as its scope; a bare popup's without one", async () => {
		page = await componentPage({ builtIns: [] });
		function Popups() {
			const bare = usePopup();
			return (
				<>
					<button type="button" data-the-bare-popup onClick={() => bare.onOpenChange(!bare.open)}>
						bare
					</button>
					<Popover.Root>
						<Popover.Trigger data-the-popover>popover</Popover.Trigger>
						<Popover.Portal>
							<Popover.Positioner>
								<Popover.Popup>
									<InSheet />
								</Popover.Popup>
							</Popover.Positioner>
						</Popover.Portal>
					</Popover.Root>
				</>
			);
		}
		page.render(<Popups />);
		await page.user.click(await drawn("[data-the-bare-popup]"));
		await waitFor(() => assert.equal(scopesOf(window).overlays.length, 1));
		assert.equal(scopesOf(window).overlays[0]?.scope, undefined, "a bare popup draws no scope");
		await page.user.click(document.querySelector("[data-the-bare-popup]")!);
		await waitFor(() => assert.equal(scopesOf(window).overlays.length, 0));
		await page.user.click(document.querySelector("[data-the-popover]")!);
		await waitFor(() => assert.ok(document.querySelector("[data-in-sheet]") !== null, "the popover drawn"));
		assert.equal(scopesOf(window).overlays.length, 1, "one overlay: the popup's scope is its root's");
		assert.equal(scopesOf(window).overlays[0]?.scope?.kind, "overlay");
		assert.deepEqual(handledFrom("[data-in-sheet]"), ["save @ overlay"]);
	});

	it("draws the Menu and ContextMenu wrappers' popups as modal scopes", async () => {
		page = await componentPage({ builtIns: [] });
		function Menus() {
			return (
				<>
					<Menu.Root>
						<Menu.Trigger data-the-menu>menu</Menu.Trigger>
						<Menu.Portal>
							<Menu.Positioner>
								<Menu.Popup data-menu-popup>
									<Menu.Item>
										<InSheet />
									</Menu.Item>
								</Menu.Popup>
							</Menu.Positioner>
						</Menu.Portal>
					</Menu.Root>
					<ContextMenu.Root>
						<ContextMenu.Trigger data-the-context-menu>context</ContextMenu.Trigger>
						<ContextMenu.Portal>
							<ContextMenu.Positioner>
								<ContextMenu.Popup data-context-popup>
									<ContextMenu.Item>item</ContextMenu.Item>
								</ContextMenu.Popup>
							</ContextMenu.Positioner>
						</ContextMenu.Portal>
					</ContextMenu.Root>
				</>
			);
		}
		page.render(<Menus />);
		await page.user.click(await drawn("[data-the-menu]"));
		await waitFor(() => assert.ok(document.querySelector("[data-in-sheet]") !== null, "the menu drawn"));
		assert.deepEqual(handledFrom("[data-menu-popup]"), ["save @ overlay"], "the menu's popup is its scope");
		assert.equal(scopesOf(window).overlays.length, 1);
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.equal(scopesOf(window).overlays.length, 0, "closed"));
		await page.user.click(document.querySelector("[data-the-context-menu]")!, "right");
		await waitFor(() => assert.ok(document.querySelector("[data-context-popup]") !== null, "the context menu drawn"));
		assert.equal(scopesOf(window).overlays.length, 1);
		assert.equal(document.querySelector("[data-context-popup]")?.getAttribute("data-command-scope"), "overlay");
	});

	it("follows the caller's popup state: open and closed by it, its overlay with it", async () => {
		page = await componentPage({ builtIns: [] });
		let close = () => {};
		function Controlled() {
			const popup = usePopup();
			useLayoutEffect(() => {
				close = () => popup.onOpenChange(false);
			});
			return (
				<>
					<button type="button" data-toggle onClick={() => popup.onOpenChange(true)}>
						open
					</button>
					<Popover.Root popup={popup}>
						<Popover.Portal>
							<Popover.Positioner>
								<Popover.Popup>
									<InSheet />
								</Popover.Popup>
							</Popover.Positioner>
						</Popover.Portal>
					</Popover.Root>
				</>
			);
		}
		page.render(<Controlled />);
		await page.user.click(await drawn("[data-toggle]"));
		await waitFor(() => assert.ok(document.querySelector("[data-in-sheet]") !== null, "opened by the caller"));
		assert.equal(scopesOf(window).overlays.length, 1);
		assert.equal(scopesOf(window).overlays[0]?.scope?.kind, "overlay");
		// By itself: a press on the button is outside the popup, which closes it first.
		close();
		await waitFor(() => assert.equal(scopesOf(window).overlays.length, 0, "closed by the caller, its overlay gone"));
	});

	it("leaves no overlay when a popup's root stops rendering while open", async () => {
		page = await componentPage({ builtIns: [] });
		function Folding({ shown }: { readonly shown: boolean }) {
			const popup = usePopup();
			return (
				<>
					<button type="button" data-open onClick={() => popup.onOpenChange(true)}>
						open
					</button>
					{shown ? (
						<Menu.Root popup={popup}>
							<Menu.Portal>
								<Menu.Positioner>
									<Menu.Popup>
										<Menu.Item>
											<InSheet />
										</Menu.Item>
									</Menu.Popup>
								</Menu.Positioner>
							</Menu.Portal>
						</Menu.Root>
					) : null}
				</>
			);
		}
		page.render(<Folding shown />);
		await page.user.click(await drawn("[data-open]"));
		await waitFor(() => assert.equal(scopesOf(window).overlays.length, 1, "open"));
		page.render(<Folding shown={false} />);
		await waitFor(() => assert.equal(scopesOf(window).overlays.length, 0, "no overlay without its root"));
	});

	it("keeps a modal scope under a popup's root but outside its popup an overlay of its own", async () => {
		page = await componentPage({ builtIns: [] });
		function Beside() {
			const popup = usePopup();
			return (
				<>
					<button type="button" data-open onClick={() => popup.onOpenChange(true)}>
						open
					</button>
					<Popover.Root popup={popup}>
						<Popover.Portal>
							<Popover.Positioner>
								<Popover.Popup data-the-popup>
									<InSheet />
								</Popover.Popup>
							</Popover.Positioner>
						</Popover.Portal>
						{popup.open ? (
							<CommandScope modal>
								<i data-beside />
							</CommandScope>
						) : null}
					</Popover.Root>
				</>
			);
		}
		page.render(<Beside />);
		await page.user.click(await drawn("[data-open]"));
		await waitFor(() => assert.equal(scopesOf(window).overlays.length, 2, "two overlays"));
		const scopes = scopesOf(window).overlays.map((overlay) => overlay.scope);
		assert.deepEqual(
			scopes.map((scope) => scope?.handlers.has(Save.id)),
			[true, false],
			"the popup's overlay keeps its popup's scope (its save), the one beside is its own",
		);
	});

	it("keeps nested modal scopes mounted together in nesting order: the inner one is the topmost", async () => {
		page = await componentPage({ builtIns: [] });
		function Inner() {
			useCommand(Save, () => undefined);
			return <i data-inner />;
		}
		page.render(
			<CommandScope modal>
				<i data-outer />
				<CommandScope modal>
					<Inner />
				</CommandScope>
			</CommandScope>,
		);
		await waitFor(() => assert.equal(scopesOf(window).overlays.length, 2));
		assert.deepEqual(handledFromNothing(), ["save @ overlay"], "a press from outside starts at the inner one");
		const [outer, inner] = scopesOf(window).overlays;
		assert.ok(inner?.scope?.parent !== undefined && outer?.scope !== undefined, "both drawn");
	});
});

describe("watching the commands", () => {
	it("changes its version once a turn handlers mount, never for a re-render", async () => {
		page = await componentPage({ builtIns: [] });
		const versions: number[] = [];
		function Watching({ handlers, bump }: { readonly handlers: number; readonly bump: number }) {
			versions.push(useCommandsVersion());
			return (
				<NamedCommandScope name="view">
					<i data-bump={bump} />
					{SWITCHES.slice(0, handlers).map((key) => (
						<Handling command={{ ...Save, id: `roam-test.${key}` }} key={key} runs={{ count: 0 }} />
					))}
				</NamedCommandScope>
			);
		}
		page.render(<Watching bump={0} handlers={0} />);
		await waitFor(() => assert.ok(document.querySelector('[data-bump="0"]') !== null));
		await waitFor(() => assert.ok(versions.length > 0));
		page.render(<Watching bump={0} handlers={2} />);
		await waitFor(() => assert.ok(commandsAt(document.querySelector("[data-bump]")).length === 2, "both mounted"));
		await waitFor(() => assert.ok((versions.at(-1) ?? 0) > (versions[0] ?? 0), "a new version for the mounts"));
		const settled = versions.at(-1);
		page.render(<Watching bump={1} handlers={2} />);
		await waitFor(() => assert.ok(document.querySelector('[data-bump="1"]') !== null));
		assert.equal(versions.at(-1), settled, "a re-render changing no handler keeps the version");
	});

	it("lists from a remembered focus as if the caller's own overlay were closed (`beneath`)", async () => {
		page = await componentPage({ builtIns: [] });
		function InView() {
			useCommand(Save, () => undefined);
			return (
				<button type="button" data-remembered>
					remembered
				</button>
			);
		}
		page.render(
			<>
				<NamedCommandScope name="view">
					<InView />
				</NamedCommandScope>
				<CommandScope modal>
					<i data-menu />
				</CommandScope>
			</>,
		);
		await waitFor(() => assert.equal(scopesOf(window).overlays.length, 1));
		const own = scopesOf(window).overlays[0]?.scope;
		assert.deepEqual(handledFrom("[data-remembered]"), [], "from under an overlay, its scope's");
		const beneath = commandsAt(document.querySelector("[data-remembered]"), { beneath: own });
		assert.deepEqual(
			beneath.map(({ command, scope }) => `${command.split(".").at(-1)} @ ${scope.name}`),
			["save @ view"],
			"beneath its own overlay, the view's",
		);
	});
});

describe("the page-level switch", () => {
	it("is off while any component switching it off is mounted", async () => {
		page = await componentPage({ builtIns: [] });
		function Switches({ count }: { readonly count: number }): ReactNode {
			return SWITCHES.slice(0, count).map((key) => <Off key={key} />);
		}
		function Off() {
			usePageCommands(false);
			return null;
		}
		page.render(<Switches count={2} />);
		await waitFor(() => assert.equal(scopesOf(window).pageOff, 2));
		page.render(<Switches count={1} />);
		await waitFor(() => assert.equal(scopesOf(window).pageOff, 1));
		page.render(<Switches count={0} />);
		await waitFor(() => assert.equal(scopesOf(window).pageOff, 0));
	});
});

/** The main area: the main scope on its own element, as the chrome's frame draws it. */
function Main({ children }: { readonly children: ReactNode }) {
	const scope = useMainCommandScope();
	return (
		<section data-main="" ref={scope.ref} tabIndex={-1}>
			<CommandScopeProvider scope={scope}>{children}</CommandScopeProvider>
		</section>
	);
}

/** Two keys of a keyed scope. */
const KEYS = ["left", "right"];

/** A pane's own command of the cases'. */
const Close: Command = { ...Save, id: "roam-test.close" };

/** A pane's view saving, named by its pane in `ran` when it runs. */
function PaneView({ pane, ran }: { readonly pane: string; readonly ran: string[] }) {
	useCommand(Save, () => {
		ran.push(pane);
	});
	return <i data-in-view={pane} />;
}

/** A pane's own command: one per pane, in the pane's scope. */
function PaneClose() {
	useCommand(Close, () => undefined);
	return null;
}

/**
 * Two panes, each its own keyed scope on a focusable element of its own holding a control and one hosted view (a
 * named scope, its pane's default child); `focused`, the host's focused pane, the default child of the scope around.
 */
function TwoPanes({ focused, ran }: { readonly focused: string; readonly ran: string[] }) {
	const scopeOf = useKeyedCommandScopes("pane", KEYS);
	useDefaultCommandScope(scopeOf(focused));
	return KEYS.map((key) => (
		<div key={key} data-pane-own={key} ref={scopeOf(key).ref} tabIndex={-1}>
			<CommandScopeProvider scope={scopeOf(key)}>
				<PaneClose />
				<button type="button" data-pane-control={key}>
					control
				</button>
				<NamedCommandScope name={`view ${key}`}>
					<PaneView pane={key} ran={ran} />
				</NamedCommandScope>
			</CommandScopeProvider>
		</div>
	));
}

/** A sheet's or a popover's content, saving. */
function InSheet() {
	useCommand(Save, () => undefined);
	return <i data-in-sheet />;
}
