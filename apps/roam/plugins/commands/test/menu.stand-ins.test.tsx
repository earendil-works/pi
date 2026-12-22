// The command menu (`menu-hold.tsx`, `menu.tsx`, `menu-parts.tsx`, `go-to.tsx`) on page stand-ins, with the commands
// plugin's real page facet and a test plugin's commands handled in two panes and at the page level: mod+K opens it with
// what the walk from the focus handles (the pane's own, then the page level's; the menu's own command and one that
// needs args left out, one whose args may be left out kept), each with its keys; a pick closes the menu and, once that
// close landed, gives the focus back and runs the handler (a sheet it opens and an address it writes stay); a `{ page
// }` answer keeps the menu open on that page, titled in the field by the row picked, a page's choice going deeper,
// Backspace in the empty field back up and from the bottom to the root page, a chip's press back to below it; a control
// opens the menu on a titled page (`useOpenCommandMenu`), whose own chip Backspace takes away first and whose continues
// set the query and keep the menu open, Backspace on its page's chip closing the menu (nothing below it); a page's own chips go in the order their callers are drawn, a press on one
// taking it and those after it away, the last first; a handler's page from a key opens the menu on it, untitled; mod+K
// pressed again, Escape and Back close it whole; a view that draws its handlers after the menu opened fills its rows
// in; a typed query ranks the commands by their best score of title and search terms, a title's match before a term's,
// then by priority; Go to lists what a mention type's source finds with `purpose: "open"`, a side pane's left out, a
// late answer dropped, a failed search said in its place, and a row found for an earlier query stays while its source
// still searches, disabled: Enter and a press on it open nothing; a command that failed (picked, from a key, or
// throwing at once) shows as a notice its × or time closes; the key log logs a press once switched on from the menu,
// and nothing of a key pressed in a password or one-time-code field. Keys inside the list (arrows, Enter) are the
// browser test's (`menu.test.ts`). jsdom names no platform: `mod` is Ctrl here.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	collectedByKey,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	int,
	obj,
	opt,
	PI_WORKSPACE,
	plugin,
	type Schema,
	str,
	Translations,
} from "@earendil-works/pi-roam/v1";
import { defineMentionType, type MentionScope } from "@earendil-works/pi-roam/v1/mentions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import {
	type Command,
	CommandScope,
	command,
	DescriptionIcon,
	redirect,
	useCommand,
	useSheet,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import {
	type Found,
	type MentionTypeEntry,
	MentionTypes,
	mentionType,
	type SourceProps,
} from "@earendil-works/pi-roam/v1/web/mentions";
import { waitFor } from "@testing-library/dom";
import { useEffect, useState } from "react";
import { piKeysStandIn } from "../../../test/pi-keys-stand-in.ts";
import {
	CommandGroup,
	CommandItem,
	CommandMenuButton,
	useCommandMenuChip,
	useCommandMenuInput,
	useCommandMenuQuery,
	useOpenCommandMenu,
} from "../contract.web.ts";
import commandsWeb from "../web.tsx";

const acme = plugin("acme.tools");
const acmeMessages = acme.messages({
	en: {
		act: "Act",
		paneOnly: "Only in pane B",
		ask: "Ask",
		needsArgs: "Needs args",
		mayTakeArgs: "May take args",
		choices: "Choices",
		docs: "Docs",
		asked: "Asked by a key",
		openSheet: "Open a sheet",
		moveAway: "Move away",
		fails: "Fails",
		throws: "Throws",
		late: "Late",
		newWidget: "New widget",
		renameWidget: "Rename widget",
		swapWidget: "Swap widget…",
		changeWidget: "Change widget",
		changeColor: "Change color",
		widgetSettings: "Widget settings",
	},
});

/** What the test plugin's handlers ran, in order. */
const ran: string[] = [];

const Act: Command = { id: acme.id("act"), title: acmeMessages.message("act"), keys: ["mod+j"] };
const PaneOnly: Command = { id: acme.id("pane-only"), title: acmeMessages.message("paneOnly") };
const Ask: Command = { id: acme.id("ask"), title: acmeMessages.message("ask") };
const AskedByKey: Command = { id: acme.id("asked"), title: acmeMessages.message("asked"), keys: ["mod+i"] };
const OpenSheet: Command = { id: acme.id("open-sheet"), title: acmeMessages.message("openSheet") };
const MoveAway: Command = { id: acme.id("move-away"), title: acmeMessages.message("moveAway") };
const Fails: Command = { id: acme.id("fails"), title: acmeMessages.message("fails"), keys: ["mod+u"] };
const Throws: Command = { id: acme.id("throws"), title: acmeMessages.message("throws") };
const Late: Command = { id: acme.id("late"), title: acmeMessages.message("late") };
const NewWidget: Command = { id: acme.id("new-widget"), title: acmeMessages.message("newWidget"), priority: 2 };
const RenameWidget: Command = { id: acme.id("rename-widget"), title: acmeMessages.message("renameWidget") };
const SwapWidget: Command = {
	id: acme.id("swap-widget"),
	title: acmeMessages.message("swapWidget"),
	searchTerms: [acmeMessages.message("changeWidget")],
	priority: 1,
};
const ChangeColor: Command = { id: acme.id("change-color"), title: acmeMessages.message("changeColor") };
const WidgetSettings: Command = { id: acme.id("widget-settings"), title: acmeMessages.message("widgetSettings") };

/** Handles the widget commands, which only the ranking's case draws. */
function WidgetHandlers() {
	useCommand(NewWidget, () => void ran.push(NewWidget.id));
	useCommand(RenameWidget, () => void ran.push(RenameWidget.id));
	useCommand(SwapWidget, () => void ran.push(SwapWidget.id));
	useCommand(ChangeColor, () => void ran.push(ChangeColor.id));
	useCommand(WidgetSettings, () => void ran.push(WidgetSettings.id));
	return null;
}

/** Handles Late once Global's workspace answered: a view that draws its handlers after the page did. */
function LateView() {
	const pi = useWorkspace(PI_WORKSPACE, NO_READ);
	return pi.kind === "ready" ? <LateHandler /> : null;
}

const NO_READ = [] as const;

function LateHandler() {
	useCommand(Late, () => void ran.push("late"));
	return null;
}
const NeedsArgs: Command<{ readonly n: number }> = {
	id: acme.id("needs-args"),
	title: acmeMessages.message("needsArgs"),
	args: obj({ n: int() }),
};
const MayTakeArgs: Command<{ readonly n: number } | undefined> = {
	id: acme.id("may-take-args"),
	title: acmeMessages.message("mayTakeArgs"),
	// Args that may be left out: an `opt` schema takes `undefined`, which its type (a field's) doesn't say.
	args: opt(obj({ n: int() })) as unknown as Schema<{ readonly n: number } | undefined>,
};

/** A page a handler answers: a choice going one page deeper, the query it was given shown. */
function AskPage() {
	const query = useCommandMenuQuery();
	return (
		<CommandGroup title={acmeMessages.message("choices")}>
			{"deeper".includes(query) ? <CommandItem onPick={() => ({ page: <DeeperPage /> })} title="Deeper" /> : null}
		</CommandGroup>
	);
}

/** The page below: one choice that runs. */
function DeeperPage() {
	return <CommandItem onPick={() => void ran.push("deepest")} title="Deepest" />;
}

/**
 * A page a control opens: its own chip while scoped (Backspace takes it away), a choice that only goes on (sets the
 * query) and one that both picks and goes on.
 */
function ScopedPage() {
	const [scoped, setScoped] = useState(true);
	const input = useCommandMenuInput();
	useCommandMenuChip(scoped ? { label: "Scope", onRemove: () => setScoped(false) } : undefined);
	return (
		<>
			<CommandItem onContinue={() => input.setQuery("deep/")} title={scoped ? "Go on" : "Unscoped"} />
			<CommandItem onContinue={() => input.setQuery("both/")} onPick={() => void ran.push("both")} title="Both" />
		</>
	);
}

/**
 * A page with two chips of its own, the outer one shown only after a continue, so the inner part's shows first; each
 * chip's removal says so (`ran`) and hides it.
 */
function TwoChipsPage() {
	const [outer, setOuter] = useState(false);
	const [inner, setInner] = useState(true);
	const removeOuter = () => {
		ran.push("outer");
		setOuter(false);
	};
	const removeInner = () => {
		ran.push("inner");
		setInner(false);
	};
	useCommandMenuChip(outer ? { label: "Outer", onRemove: removeOuter } : undefined);
	return (
		<>
			<CommandItem onContinue={() => setOuter(true)} title="Show outer" />
			<CommandItem onContinue={() => setInner(true)} title="Show inner" />
			<InnerChip onRemove={removeInner} shown={inner} />
		</>
	);
}

/** The part of the page with two chips drawing the inner chip. */
function InnerChip({ shown, onRemove }: { readonly shown: boolean; readonly onRemove: () => void }) {
	useCommandMenuChip(shown ? { label: "Inner", onRemove } : undefined);
	return null;
}

/** A control opening the menu on the scoped page, and one opening it on the page with two chips. */
function Opener() {
	const open = useOpenCommandMenu();
	return (
		<>
			<button data-opener="" onClick={() => open?.({ title: "Pick a thing…", page: <ScopedPage /> })} type="button">
				open
			</button>
			<button data-two-chips="" onClick={() => open?.({ title: "Two…", page: <TwoChipsPage /> })} type="button">
				two
			</button>
		</>
	);
}

/** The doc mention type: its subject a name. */
const DocMention = defineMentionType(acme.id("doc"), obj({ name: str() }));

/** What the doc source was rendered with, in order, and its reporters. */
const sourced: { readonly query: string; readonly purpose: string; readonly scope: MentionScope }[] = [];
const reporters: ((found: Found<{ readonly name: string }>) => void)[] = [];

/**
 * Finds "Docs" (a target) and "Draft" (a side pane's: left out) for any query but "zz", where it fails, and "dos",
 * where it searches until the case reports for it.
 */
function DocSource({ query, purpose, scope, report }: SourceProps<{ readonly name: string }>) {
	useEffect(() => {
		sourced.push({ query, purpose, scope });
		reporters.push(report);
		if (query === "dos") {
			report({ query, items: [], done: false });
			return;
		}
		if (query === "zz") {
			report({ query, items: [], done: true, error: "Docs are down" });
			return;
		}
		report({
			query,
			items: [
				{ key: "docs", subject: { name: "docs" }, label: "Docs", hint: "Document", score: 80 },
				{ key: "draft", subject: { name: "draft" }, label: "Draft", score: 90 },
			],
			done: true,
		});
	}, [query, purpose, scope, report]);
	return null;
}

/**
 * The test plugin's commands, and the doc mention type served with its registry (the mentions plugin's own types hold
 * lists the stand-ins don't serve).
 */
const acmeWeb = defineFacet((host, self) => {
	command(self, Act);
	command(self, PaneOnly);
	command(self, Ask);
	command(self, AskedByKey);
	command(self, OpenSheet);
	command(self, MoveAway);
	command(self, Fails);
	command(self, Late);
	command(self, Throws);
	command(self, NeedsArgs);
	command(self, MayTakeArgs);
	for (const each of [NewWidget, RenameWidget, SwapWidget, ChangeColor, WidgetSettings]) command(self, each);
	host.serve(MentionTypes, {
		compose: (table, { report }) => collectedByKey<MentionTypeEntry>(table, (entry) => entry.type.name, report),
	});
	mentionType(self, DocMention, {
		title: acmeMessages.message("docs"),
		icon: DescriptionIcon,
		source: DocSource,
		open: ({ name }) =>
			name === "docs"
				? { kind: "target", target: { kind: "workspace", workspace: PI_DOCS } }
				: { kind: "side", show: () => {} },
	});
	self.contribute(Translations, acmeMessages.translations);
});

const PI_DOCS = ids.workspace("docs");

/** A pane: its own scope, Act run as its own, Only in pane B where `extra`, a button to focus. */
function Pane({ name, extra }: { readonly name: string; readonly extra: boolean }) {
	return (
		<CommandScope>
			<PaneHandlers extra={extra} name={name} />
			<button data-pane={name} type="button">
				{name}
			</button>
		</CommandScope>
	);
}

function PaneHandlers({ name, extra }: { readonly name: string; readonly extra: boolean }) {
	useCommand(Act, () => void ran.push(`act ${name}`));
	useCommand(PaneOnly, extra ? () => void ran.push(`pane-only ${name}`) : undefined);
	return null;
}

/** The page level's handlers: Ask (a page), Asked by a key (a page), the args commands. */
function PageHandlers() {
	const sheet = useSheet();
	// A handler that opens a sheet at once, and one that writes the address in place (a panel's close).
	useCommand(OpenSheet, () => sheet.open("test"));
	useCommand(MoveAway, () => redirect("/-/moved"));
	// A page action's failed `Result`, as `useAction`'s `run` answers a refusal.
	useCommand(Fails, () => Promise.resolve({ kind: "failed", error: "Not now" }));
	useCommand(Throws, () => {
		throw new Error("acme: broken");
	});
	useCommand(Ask, () => ({ page: <AskPage /> }));
	useCommand(AskedByKey, () => ({ page: <DeeperPage /> }));
	useCommand(NeedsArgs, (args) => void ran.push(`needs ${args.n}`));
	useCommand(MayTakeArgs, () => void ran.push("may"));
	return sheet.isOpen("test") ? <div data-test-sheet="" /> : null;
}

function Everything() {
	return (
		<>
			<PageHandlers />
			<Pane extra={false} name="a" />
			<Pane extra name="b" />
			<Opener />
			<CommandMenuButton />
			<input aria-label="password" data-secret="" type="password" />
			<input aria-label="code" autoComplete="one-time-code" data-code="" />
		</>
	);
}

let page: PageStandIns | undefined;

/** An error a case causes on purpose (a handler that throws, reported): left out of the page's errors. */
let expectedError: RegExp | undefined;

afterEach(async () => {
	const expected = expectedError;
	expectedError = undefined;
	const errors = (page?.errors ?? []).filter((error) => expected === undefined || !expected.test(String(error)));
	await page?.close(context);
	page = undefined;
	ran.length = 0;
	sourced.length = 0;
	reporters.length = 0;
	assert.deepEqual(errors, [], "the page reported nothing");
});

/** The page with the commands plugin and the test plugin, nothing drawn yet. */
async function started(): Promise<PageStandIns> {
	page = await pageStandIns(
		{
			serve: [piKeysStandIn()],
			builtIns: ["things", "preferences"],
			facets: [
				{ name: "commands", facet: commandsWeb },
				{ name: "acme", facet: acmeWeb },
			],
		},
		context,
	);
	return page;
}

async function opened(): Promise<PageStandIns> {
	page = await started();
	page.render(<Everything />);
	await waitFor(() => assert.ok(document.querySelector('[data-pane="b"]') !== null, "the panes drawn"));
	return page;
}

/** The rows the menu shows, each its title and its keys' text. */
function rows(): readonly string[] {
	return Array.from(
		document.querySelectorAll("[data-command-menu] [data-command-row]"),
		(row) => `${row.getAttribute("data-command-row")}${row.querySelector("[data-key-caps]")?.textContent ?? ""}`,
	);
}

/** Focuses `selector`'s element and opens the menu with its key, once the page's hold handles it. */
async function openMenu(at: PageStandIns, selector: string): Promise<void> {
	document.querySelector<HTMLElement>(selector)?.focus();
	await waitFor(async () => {
		if (document.querySelector("[data-command-menu]") === null) await at.user.keyboard("{Control>}k{/Control}");
		assert.ok(rows().length > 0, "the menu's rows");
	});
}

/** The row titled `title`, once drawn. */
function row(title: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(`[data-command-menu] [data-command-row="${title}"]`);
		if (found === null) throw new Error(`no row ${title}`);
		return found;
	});
}

/** The menu's field. */
function field(): HTMLElement {
	return document.querySelector<HTMLElement>("[data-command-menu] input")!;
}

/** The field's chips, each its kind and label. */
function chips(): readonly string[] {
	return Array.from(
		document.querySelectorAll("[data-command-menu] [data-command-chip]"),
		(chip) => `${chip.getAttribute("data-command-chip")}:${chip.textContent}`,
	);
}

/** The field's chip labelled `label`. */
function chipNamed(label: string): HTMLElement {
	const found = Array.from(document.querySelectorAll<HTMLElement>("[data-command-menu] [data-command-chip]")).find(
		(chip) => chip.textContent === label,
	);
	if (found === undefined) throw new Error(`no chip ${label}`);
	return found;
}

const menuGone = () => assert.ok(document.querySelector("[data-command-menu]") === null, "the menu closed");

describe("the command menu", () => {
	it("offers what the walk from the focus handles, the pane's first, each with its keys", async () => {
		const at = await opened();
		await openMenu(at, '[data-pane="b"]');
		// The pane's own first, then the page level's in the order they were mounted (the menu's own log, then the test's).
		assert.deepEqual(rows(), [
			"ActCtrl+J",
			"Only in pane B",
			"Log key presses",
			"Open a sheet",
			"Move away",
			"FailsCtrl+U",
			"Throws",
			"Ask",
			"Asked by a keyCtrl+I",
			"May take args",
		]);
		await at.user.keyboard("{Escape}");
		await waitFor(menuGone);
		await openMenu(at, '[data-pane="a"]');
		assert.ok(!rows().includes("Only in pane B"), "pane B's own isn't on pane A's walk");
	});

	it("keeps the shortcut, Change keys and focused handler when filtering commands", async () => {
		const at = await opened();
		await openMenu(at, '[data-pane="b"]');
		await at.user.type(field(), "act");
		await waitFor(() => assert.equal(rows()[0], "ActCtrl+J"));
		assert.ok(document.querySelector(`[data-command-more="${Act.id}"]`));
		await at.user.keyboard("{Enter}");
		await waitFor(() => assert.deepEqual(ran, ["act b"]));
	});

	it("opens from a pointer press with the same commands as the focused pane's shortcut", async () => {
		const at = await opened();
		await openMenu(at, '[data-pane="b"]');
		const commands = rows();
		await at.user.keyboard("{Escape}");
		await waitFor(menuGone);
		document.querySelector<HTMLElement>('[data-pane="b"]')?.focus();
		await at.user.click(document.querySelector<HTMLElement>("[data-command-menu-button]")!);
		await row("Only in pane B");
		assert.deepEqual(rows(), commands);
		await at.user.click(await row("Act"));
		await waitFor(menuGone);
		assert.deepEqual(ran, ["act b"]);
	});

	it("ranks destinations with commands and keeps the keyboard selection when another hit arrives", async () => {
		const at = await opened();
		await openMenu(at, '[data-pane="a"]');
		await at.user.type(field(), "a");
		await row("Docs");
		assert.ok(rows().indexOf("Docs") < rows().indexOf("May take args"));
		assert.ok(rows().includes("May take args"));
		assert.equal((await row("Docs")).textContent, "DocsDocument");
		assert.ok(document.querySelector("[data-command-group]") === null, "typed matches appear in one flat list");
		await at.user.keyboard("{ArrowDown}");
		const selected = document.querySelector("[data-command-row][data-highlighted]");
		assert.ok(selected);
		const before = rows();
		reporters.at(-1)?.({
			query: "a",
			items: [
				{ key: "docs", subject: { name: "docs" }, label: "Docs", score: 80 },
				{ key: "new", subject: { name: "docs" }, label: "A", score: 100 },
			],
			done: true,
		});
		await row("A");
		assert.deepEqual(rows(), [...before, "A"]);
		assert.ok(
			document.querySelector("[data-command-row][data-highlighted]") === selected,
			"late matches leave the selected row highlighted",
		);
		await at.user.type(field(), "c");
		await waitFor(() => assert.equal(rows()[0], "ActCtrl+J"));
	});

	it("closes on a pick, gives the focus back, then runs the handler", async () => {
		const at = await opened();
		await openMenu(at, '[data-pane="a"]');
		await at.user.click(await row("Act"));
		await waitFor(menuGone);
		assert.deepEqual(ran, ["act a"]);
		assert.ok(document.activeElement?.getAttribute("data-pane") === "a", "the focus back on pane A's button");
	});

	it("runs a pick once the menu's close landed: a sheet the handler opens stays open", async () => {
		const at = await opened();
		const before = at.history.index;
		await openMenu(at, '[data-pane="a"]');
		await at.user.click(await row("Open a sheet"));
		await waitFor(menuGone);
		await waitFor(() => assert.ok(document.querySelector("[data-test-sheet]") !== null, "the handler's sheet open"));
		assert.equal(at.history.index, before + 1, "the handler's sheet's entry, the menu's gone");
		at.back();
		await waitFor(() => assert.ok(document.querySelector("[data-test-sheet]") === null, "Back closes it"));
		assert.equal(at.history.index, before);
	});

	it("runs a pick once the menu's close landed: an address the handler writes in place stays", async () => {
		const at = await opened();
		await openMenu(at, '[data-pane="a"]');
		await at.user.click(await row("Move away"));
		await waitFor(menuGone);
		await waitFor(() => assert.ok(at.history.url.endsWith("/-/moved"), at.history.url));
	});

	it("fills in the commands of a view that draws after it opened", async () => {
		const at = await started();
		// Every frame held back: Global's workspace doesn't answer, so the late view's handler isn't mounted yet.
		at.frames.gate("");
		at.render(
			<>
				<Everything />
				<LateView />
			</>,
		);
		await waitFor(() => assert.ok(document.querySelector('[data-pane="a"]') !== null, "the panes drawn"));
		await openMenu(at, '[data-pane="a"]');
		assert.ok(!rows().includes("Late"), "not handled yet");
		at.frames.release();
		await at.user.click(await row("Late"));
		await waitFor(() => assert.deepEqual(ran, ["late"]));
	});

	it("shows a pick's failure as a notice with the command's title and why, closed by its ×", async () => {
		const at = await opened();
		await openMenu(at, '[data-pane="a"]');
		await at.user.click(await row("Fails"));
		await waitFor(menuGone);
		const notice = await waitFor(() => {
			const found = document.querySelector<HTMLElement>('[data-command-failure="acme.tools.fails"]');
			if (found === null) throw new Error("no notice");
			return found;
		});
		assert.equal(notice.textContent, "Fails didn't work: Not now");
		await at.user.click(notice.querySelector("button")!);
		await waitFor(() => assert.ok(document.querySelector("[data-command-failure]") === null, "closed by its ×"));
	});

	it("shows a pick that throws as a failure, and the menu opens again after it", async () => {
		const at = await opened();
		// The throw is reported (the page's error), and shown.
		expectedError = /the command "acme\.tools\.throws" failed/;
		await openMenu(at, '[data-pane="a"]');
		await at.user.click(await row("Throws"));
		await waitFor(() => assert.ok(document.querySelector('[data-command-failure="acme.tools.throws"]') !== null));
		await openMenu(at, '[data-pane="a"]');
		assert.ok(rows().includes("ActCtrl+J"), "the menu still opens");
	});

	it("shows a key's failure the same way, and closes it on its own after a while", async () => {
		const at = await opened();
		document.querySelector<HTMLElement>('[data-pane="a"]')?.focus();
		await at.user.keyboard("{Control>}u{/Control}");
		await waitFor(() =>
			assert.equal(
				document.querySelector('[data-command-failure="acme.tools.fails"]')?.textContent,
				"Fails didn't work: Not now",
			),
		);
		await waitFor(() => assert.ok(document.querySelector("[data-command-failure]") === null, "gone on its own"));
	});

	it("keeps the menu open on a page a handler answered, titled; a choice goes deeper, Backspace back up", async () => {
		const at = await opened();
		const before = at.history.index;
		await openMenu(at, '[data-pane="a"]');
		await at.user.click(await row("Ask"));
		await row("Deeper");
		assert.equal(document.querySelector("[data-command-group]")?.textContent, "ChoicesDeeper", "under its title");
		assert.deepEqual(chips(), ["page:Ask"], "the page's chip, the row picked");
		await at.user.type(field(), "zz");
		await waitFor(() => assert.deepEqual(rows(), [], "the page filters by the query it reads"));
		await at.user.keyboard("{Backspace}");
		assert.deepEqual(chips(), ["page:Ask"], "a Backspace in a query only edits it");
		await at.user.clear(field());
		await at.user.click(await row("Deeper"));
		await row("Deepest");
		assert.deepEqual(chips(), ["page:Ask", "page:Deeper"]);
		assert.equal(at.history.index, before + 1, "one entry, whatever its pages");
		// The field focused by hand: jsdom gives the reopened dialog's field no focus (the browser test's step).
		await at.user.click(field());
		await at.user.keyboard("{Backspace}");
		await row("Deeper");
		assert.deepEqual(chips(), ["page:Ask"]);
		await at.user.click(field());
		await at.user.keyboard("{Backspace}");
		await row("Ask");
		assert.deepEqual(chips(), [], "the root page has no chip");
		await at.user.click(await row("Ask"));
		await at.user.click(await row("Deeper"));
		await row("Deepest");
		await at.user.click(chipNamed("Ask"));
		await row("Ask");
		await at.user.keyboard("{Escape}");
		await waitFor(menuGone);
		assert.equal(at.history.index, before);
		assert.deepEqual(ran, []);
	});

	it("opens on a control's titled page; its own chip goes first, its continues keep the menu open, up from it closes", async () => {
		const at = await opened();
		await at.user.click(document.querySelector<HTMLElement>("[data-opener]")!);
		await row("Go on");
		assert.deepEqual(chips(), ["page:Pick a thing", "own:Scope"]);
		await at.user.click(await row("Go on"));
		await waitFor(() => assert.equal((field() as HTMLInputElement).value, "deep/", "a continue sets the query"));
		assert.ok(document.querySelector("[data-command-menu]") !== null, "the menu stays open");
		await at.user.clear(field());
		await at.user.keyboard("{Backspace}");
		await row("Unscoped");
		assert.deepEqual(chips(), ["page:Pick a thing"], "the page's own chip went first");
		await at.user.keyboard("{Backspace}");
		// The menu opened on this page: nothing below it, so up from it closes the menu, never the root page.
		await waitFor(menuGone);
		await at.user.click(document.querySelector<HTMLElement>("[data-opener]")!);
		await at.user.click(await row("Both"));
		await waitFor(menuGone);
		assert.deepEqual(ran, ["both"], "a choice with both: a pick runs onPick");
	});

	it("orders a page's own chips as their callers are drawn; a press takes those after it away first", async () => {
		const at = await opened();
		await at.user.click(document.querySelector<HTMLElement>("[data-two-chips]")!);
		await row("Show outer");
		assert.deepEqual(chips(), ["page:Two", "own:Inner"]);
		await at.user.click(await row("Show outer"));
		await waitFor(() => assert.deepEqual(chips(), ["page:Two", "own:Outer", "own:Inner"], "the parent's chip first"));
		await at.user.click(field());
		await at.user.keyboard("{Backspace}");
		await waitFor(() => assert.deepEqual(chips(), ["page:Two", "own:Outer"], "Backspace: the last own chip"));
		assert.deepEqual(ran, ["inner"]);
		await at.user.click(await row("Show inner"));
		await waitFor(() => assert.deepEqual(chips(), ["page:Two", "own:Outer", "own:Inner"]));
		await at.user.click(chipNamed("Outer"));
		await waitFor(() => assert.deepEqual(chips(), ["page:Two"], "a press: it and those after it"));
		assert.deepEqual(ran, ["inner", "inner", "outer"], "the last first");
	});

	it("opens on a page a key's handler answered, and runs a page's pick", async () => {
		const at = await opened();
		document.querySelector<HTMLElement>('[data-pane="a"]')?.focus();
		await waitFor(async () => {
			if (document.querySelector("[data-command-menu]") === null) await at.user.keyboard("{Control>}i{/Control}");
			assert.deepEqual(rows(), ["Deepest"]);
		});
		assert.deepEqual(chips(), [], "untitled: the base hands no title");
		await at.user.click(await row("Deepest"));
		await waitFor(menuGone);
		assert.deepEqual(ran, ["deepest"]);
	});

	it("closes whole on its key pressed again and on Back, as one history entry", async () => {
		const at = await opened();
		const before = at.history.index;
		await openMenu(at, '[data-pane="a"]');
		assert.equal(at.history.index, before + 1);
		await at.user.keyboard("{Control>}k{/Control}");
		await waitFor(menuGone);
		assert.equal(at.history.index, before);
		await openMenu(at, '[data-pane="a"]');
		await at.user.click(await row("Ask"));
		await row("Deeper");
		at.back();
		await waitFor(menuGone);
		assert.equal(at.history.index, before);
	});

	it("ranks a typed query by its best score, a title's match before a search term's, then by priority", async () => {
		const at = await started();
		at.render(
			<>
				<Everything />
				<WidgetHandlers />
			</>,
		);
		await waitFor(() => assert.ok(document.querySelector('[data-pane="a"]') !== null, "the panes drawn"));
		await openMenu(at, '[data-pane="a"]');
		await at.user.type(field(), "widget");
		// The prefix and Docs both score 80, command first. The word matches (60) follow in priority order.
		await waitFor(() =>
			assert.deepEqual(rows().slice(0, 5), [
				"Widget settings",
				"Docs",
				"New widget",
				"Swap widget…",
				"Rename widget",
			]),
		);
		await at.user.clear(field());
		await at.user.type(field(), "change");
		// Both prefixes (80): Change color's title before Swap widget…'s search term, whatever their priorities.
		await waitFor(() => assert.deepEqual(rows().slice(0, 2), ["Change color", "Swap widget…"]));
		await at.user.click(await row("Swap widget…"));
		await waitFor(() => assert.deepEqual(ran, [SwapWidget.id]));
	});

	it("goes to what a mention type's source finds for the query, a late answer dropped, a failure said", async () => {
		const at = await opened();
		await openMenu(at, '[data-pane="a"]');
		const input = document.querySelector<HTMLElement>("[data-command-menu] input")!;
		await at.user.type(input, "do");
		await row("Docs");
		assert.ok(!rows().includes("Draft"), "a side pane's item has nowhere to open");
		assert.equal(sourced.at(-1)?.purpose, "open");
		reporters.at(0)?.({
			query: "d",
			items: [{ key: "late", subject: { name: "docs" }, label: "Late", score: 100 }],
			done: true,
		});
		reporters.at(-1)?.({
			query: "do",
			items: [
				{ key: "docs", subject: { name: "docs" }, label: "Docs", score: 80 },
				{ key: "more", subject: { name: "docs" }, label: "More docs", score: 60 },
			],
			done: true,
		});
		await row("More docs");
		assert.ok(!rows().includes("Late"), "a late answer for an earlier query dropped");
		await at.user.clear(input);
		await at.user.type(input, "zz");
		await waitFor(() =>
			assert.equal(document.querySelector("[data-command-group] [data-error-line]")?.textContent, "Docs are down"),
		);
		assert.ok(document.querySelector("[data-command-empty]") === null, "no Nothing found");
	});

	it("opens nothing for a row found for an earlier query while its source still searches", async () => {
		const at = await opened();
		await openMenu(at, '[data-pane="a"]');
		const input = document.querySelector<HTMLElement>("[data-command-menu] input")!;
		await at.user.type(input, "do");
		await row("Docs");
		await at.user.type(input, "s");
		await waitFor(() => assert.equal(sourced.at(-1)?.query, "dos"));
		const stale = document.querySelector<HTMLElement>('[data-command-row="Docs"][data-disabled]');
		assert.ok(stale !== null, "the earlier query's row stays, disabled");
		assert.ok(document.querySelector("[data-command-empty]") === null, "no Searching… in its place");
		const moves = at.log.moves.length;
		// Enter goes to the highlighted row, which the stale one still is.
		assert.ok(stale.hasAttribute("data-highlighted"), "the row keeps the highlight");
		await at.user.keyboard("{Enter}");
		await at.user.click(stale);
		assert.ok(document.querySelector("[data-command-menu]") !== null, "the menu stays open");
		assert.equal(at.log.moves.length, moves, "neither Enter nor a press opened it");
		reporters.at(-1)?.({
			query: "dos",
			items: [{ key: "docs", subject: { name: "docs" }, label: "Docs", score: 80 }],
			done: true,
		});
		await waitFor(() =>
			assert.ok(document.querySelector('[data-command-row="Docs"]:not([data-disabled])') !== null, "found for dos"),
		);
		await at.user.keyboard("{Enter}");
		await waitFor(menuGone);
		assert.deepEqual(at.log.moves.at(-1), { kind: "push", to: "/at/w/docs" }, "found for the query, Enter opens it");
	});

	it("switches the key log on from the menu: a press then logs its line, a secret's key nothing of it", async () => {
		const at = await opened();
		const lines: string[] = [];
		const info = console.info;
		console.info = (line: string) => void lines.push(line);
		try {
			await openMenu(at, '[data-pane="a"]');
			await at.user.click(await row("Log key presses"));
			await waitFor(menuGone);
			document.querySelector<HTMLElement>('[data-pane="b"]')?.focus();
			await at.user.keyboard("{Control>}j{/Control}");
			await waitFor(() => assert.deepEqual(ran, ["act b"]));
			assert.ok(
				lines.some((line) => /^\[keys\] mod\+j: ran acme\.tools\.act in /.test(line)),
				lines.join("\n"),
			);
			// A secret's keys: nothing of them, in a password field or one a browser fills with a one-time code.
			for (const field of ["[data-secret]", "[data-code]"]) {
				lines.length = 0;
				document.querySelector<HTMLElement>(field)?.focus();
				await at.user.keyboard("hunter2");
				await waitFor(() => assert.equal(lines.length, 7, field));
				assert.deepEqual(new Set(lines), new Set(["[keys] a key in a sensitive field"]), lines.join("\n"));
			}
		} finally {
			console.info = info;
			document.documentElement.removeAttribute("data-commands-log-keys");
		}
	});
});
