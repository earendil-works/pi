// The command menu (target §21, "Commands and keys"): Elanor's search dialog over a stack of pages, the top one drawn
// with the query typed, inside the dialog's one list (`menu-parts.tsx`), the dialog's popup the menu's modal command
// scope (a key pressed in it walks on to the page level, never into the view under it). The root page lists the
// commands handled on the walk from where the focus was when the menu opened (`commandsAt` beneath the menu's own
// overlay: the nearest handler of each, the page level's last), read again whenever the page's scopes change, so a menu
// opened before the app drew its views fills in; each with its keys; typing ranks them by the best `rankLabel` of their
// titles and search terms, a title's match before a term's and then their priority (`Command.priority`) at an equal
// score, then lists "Go to" below them (`go-to.tsx`). A command whose keys hand it args is left out unless it takes
// none (its schema takes `undefined`): the menu has no args to give. A page a handler answered draws its choices with
// `CommandGroup` and `CommandItem` and reads the query with `useCommandMenuQuery`, sets it with `useCommandMenuInput`
// (a continue: a folder's path to list its subfolders) and adds chips of its own with `useCommandMenuChip`. The field
// starts with a chip per page of the stack (its title, the row picked to open it), then the top page's own chips;
// Backspace in the empty field takes the last chip away (the page's last own, else the page: up one), a chip's press
// takes it and those after it away, and Tab on a row that goes on (`onContinue`) runs that. Escape and Back close the
// menu whole (one sheet). Each command's ⋯ has "Change keys…": the person's settings at Keyboard shortcuts, showing
// that command (`openKeysFor`).

import { Chip, IconButton, SearchDialog } from "@earendil-works/elanor-react";
import { checkValue, type MessageData, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/p4/v1";
import { rankLabel } from "@earendil-works/p4/v1/mentions";
import {
	type Command,
	ErrorLine,
	Menu,
	MoreHorizIcon,
	useLinks,
	useMessages,
	useMessageText,
	useRegistry,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import {
	CommandScopeProvider,
	Commands,
	commandsAt,
	type HandledCommand,
	type Scope,
	useCommandsVersion,
	useOverlayCommandScope,
	useRoute,
} from "@earendil-works/p4/v1/web/kit";
import { createContext, type KeyboardEvent, type ReactNode, use, useCallback, useMemo, useRef, useState } from "react";
import { OpenMenu } from "./contract.web.ts";
import { type GoTo, type GoToItem, useGoTo } from "./go-to.tsx";
import { FirstKeyCaps } from "./key-caps.tsx";
import { openKeysFor } from "./keys-section.tsx";
import styles from "./menu.module.css";
import { CommandGroupPart, MenuContext, type Menu as MenuPick, MenuRow, useMenu } from "./menu-parts.tsx";
import { messages } from "./messages.ts";
import { MenuInput, type MenuInputValue, MenuQuery } from "./own.web.ts";

/**
 * A page in the menu's stack: the root page, or one a handler answered or a control opened, with its title (its chip;
 * none for a page a key's handler answered: the base hands the menu no title).
 */
export type MenuEntry =
	| { readonly kind: "root" }
	| { readonly kind: "page"; readonly page: ReactNode; readonly title: string | undefined };

/** What the menu is drawn with: where the focus was as it opened (`null`: nothing focused), its pages, its moves. */
export type CommandMenuViewProps = {
	readonly focused: Element | null;
	readonly stack: readonly MenuEntry[];
	readonly pick: MenuPick["pick"];
	/** Keeps the stack's first `depth` pages, the root page for none: a chip taken away. */
	readonly back: (depth: number) => void;
	/** Closes the menu whole. */
	readonly close: () => void;
};

/** The open menu over `stack`'s pages. */
export function CommandMenuView(props: CommandMenuViewProps) {
	const { t } = useMessages(messages);
	const top = props.stack.at(-1) ?? ROOT;
	const own = useOverlayCommandScope();
	// One map of continues for the menu's life: rows add theirs as they are drawn.
	const [continues] = useState(() => new Map<Element, () => void>());
	const menu = useMemo<MenuPick>(() => ({ pick: props.pick, continues }), [props.pick, continues]);
	const { close } = props;
	return (
		<MenuContext value={menu}>
			<SearchDialog.Root onOpenChange={(next) => (next ? undefined : close())} open>
				{/* Keyed by its depth and kind: each page starts with an empty query and no chip of its own. */}
				<Popup
					back={props.back}
					focused={props.focused}
					key={`${props.stack.length}:${top.kind}`}
					label={t("search")}
					placeholder={t("placeholder")}
					scope={own}
					stack={props.stack}
					top={top}
					closeLabel={t("close")}
				/>
			</SearchDialog.Root>
		</MenuContext>
	);
}

const ROOT: MenuEntry = { kind: "root" };

/** The dialog's popup at one page: the field with its chips, the page's choices, the status. */
function Popup(props: {
	readonly top: MenuEntry;
	readonly stack: readonly MenuEntry[];
	readonly back: (depth: number) => void;
	readonly focused: Element | null;
	readonly scope: ReturnType<typeof useOverlayCommandScope>;
	readonly label: string;
	readonly placeholder: string;
	readonly closeLabel: string;
}) {
	const [query, setQuery] = useState("");
	const [chips, setChips] = useState<readonly PageChip[]>(NO_CHIPS);
	// The places `useCommandMenuChip` hands out, one per caller: the page's chips' order.
	const places = useRef(0);
	const { top, scope, stack, back } = props;
	const menu = useMenu();
	// The popup's element: a row's ⋯ draws its menu inside it, above the dialog's backdrop and inside its modal scope.
	const [element, setElement] = useState<HTMLElement | null>(null);
	const ref = useCallback(
		(popup: HTMLDivElement | null) => {
			setElement(popup);
			return scope.ref(popup);
		},
		[scope],
	);
	const field = useRef<HTMLInputElement>(null);
	const input = useMemo<MenuInputValue>(
		() => ({
			setQuery: (next) => {
				const typed = field.current;
				if (typed === null) return setQuery(next);
				// Typed into the field as a person types (an input event with its input type): Base UI highlights the
				// first result again only for typing, and the focus comes back to the field from a row pressed.
				Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(typed, next);
				typed.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: next }));
				typed.focus();
			},
			chipPlace: () => places.current++,
			showChip: (place, label, remove) => {
				const shown = { place, label, remove };
				setChips((now) => [...now.filter((each) => each.place !== place), shown].sort((a, b) => a.place - b.place));
				return () => setChips((now) => now.filter((each) => each !== shown));
			},
		}),
		[],
	);
	const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
		if (event.nativeEvent.isComposing) return;
		const field = event.currentTarget;
		if (event.key === "Backspace" && field.value === "") {
			const last = chips.at(-1);
			if (last !== undefined) last.remove();
			else if (top.kind === "page") back(stack.length - 1);
			else return;
			event.preventDefault();
		} else if (event.key === "Tab" && !event.shiftKey) {
			const active = field.getAttribute("aria-activedescendant");
			const row = active === null ? null : field.ownerDocument.getElementById(active);
			const goOn = row === null || row.hasAttribute("data-disabled") ? undefined : menu.continues.get(row);
			if (goOn === undefined) return;
			event.preventDefault();
			goOn();
		}
	};
	return (
		<SearchDialog.Popup
			aria-label={props.label}
			className={styles.popup}
			data-command-menu=""
			onValueChange={setQuery}
			ref={ref}
			value={query}
		>
			<CommandScopeProvider scope={scope}>
				<PopupElement value={element}>
					<SearchDialog.Form className={styles.form} onSubmit={(event) => event.preventDefault()}>
						<FieldChips back={back} chips={chips} stack={stack} />
						<SearchDialog.Input onKeyDown={onKeyDown} placeholder={props.placeholder} ref={field} />
						<SearchDialog.Close aria-label={props.closeLabel} data-command-close="" />
					</SearchDialog.Form>
					<SearchDialog.Results>
						<SearchDialog.List aria-label={props.label}>
							<MenuInput value={input}>
								<MenuQuery value={query}>
									{top.kind === "root" ? (
										<RootPage beneath={scope.scope} focused={props.focused} query={query} />
									) : (
										top.page
									)}
								</MenuQuery>
							</MenuInput>
						</SearchDialog.List>
						<SearchDialog.Status />
					</SearchDialog.Results>
				</PopupElement>
			</CommandScopeProvider>
		</SearchDialog.Popup>
	);
}

/** One of the top page's own chips as it showed it: its place among them, its label, and how it is taken away. */
type PageChip = { readonly place: number; readonly label: string; readonly remove: () => void };

const NO_CHIPS: readonly PageChip[] = [];

/**
 * The field's chips: one per titled page of the stack, then the top page's own; a press on a page's takes it and the
 * pages above it away (up to the page below it), on one of the page's own runs its removal and those of the own chips
 * after it, the last first.
 */
function FieldChips(props: {
	readonly stack: readonly MenuEntry[];
	readonly chips: readonly PageChip[];
	readonly back: (depth: number) => void;
}) {
	const { t } = useMessages(messages);
	const { stack, chips, back } = props;
	const removeFrom = (index: number) => () => {
		for (const each of chips.slice(index).reverse()) each.remove();
	};
	return (
		<>
			{stack.map((entry, depth) =>
				entry.kind === "page" && entry.title !== undefined ? (
					<FieldChip
						// A page is its place in the stack: the stack only grows and shrinks at its end.
						// biome-ignore lint/suspicious/noArrayIndexKey: see above
						key={depth}
						kind="page"
						label={chipLabel(entry.title)}
						onPress={() => back(depth)}
						removeLabel={t("removeChip", chipLabel(entry.title))}
					/>
				) : null,
			)}
			{chips.map((chip, index) => (
				<FieldChip
					key={chip.place}
					kind="own"
					label={chip.label}
					onPress={removeFrom(index)}
					removeLabel={t("removeChip", chip.label)}
				/>
			))}
		</>
	);
}

/** A page's title as its chip says it: without the ellipsis of the row that opened it ("Change location…"). */
function chipLabel(title: string): string {
	return title.endsWith("…") ? title.slice(0, -1) : title;
}

/**
 * One chip of the field, a page's or the top page's own, Elanor's outline chip: its label and a `›` after it; a press
 * takes it away, so does Backspace in the empty field after it.
 */
function FieldChip(props: {
	readonly kind: "page" | "own";
	readonly label: string;
	readonly removeLabel: string;
	readonly onPress: () => void;
}) {
	return (
		<Chip.Root
			className={styles.chip}
			data-command-chip={props.kind}
			// Out of the tab order: the dialog focuses its first tabbable element as it opens, which is the field's (the
			// keyboard takes a chip away with Backspace).
			render={<button aria-label={props.removeLabel} onClick={props.onPress} tabIndex={-1} type="button" />}
		>
			<Chip.Label>{props.label}</Chip.Label>
			<Chip.Separator />
		</Chip.Root>
	);
}

/** The menu's popup element, where a row's ⋯ menu draws. */
const PopupElement = createContext<HTMLElement | null>(null);

/** A command the root page offers: where it is handled, its declaration, its title for the reader, its match. */
type Offered = {
	readonly handled: HandledCommand;
	readonly declaration: Command<unknown>;
	readonly title: string;
	readonly match: Match;
};

/** How a command matches the query: its best `rankLabel` score (0: none), and whether its title or a term has it. */
type Match = { readonly score: number; readonly by: "title" | "term" };

/** The root page: the commands handled where the menu opened, ranked by the query; Go to once one is typed. */
function RootPage(props: { readonly focused: Element | null; readonly beneath: Scope; readonly query: string }) {
	const { focused, beneath, query } = props;
	const text = useMessageText();
	const declared = useRegistry(Commands);
	const version = useCommandsVersion();
	// The walk under the menu from the remembered focus, again at each change of the page's scopes (`version`).
	// biome-ignore lint/correctness/useExhaustiveDependencies: `version` is what tells the scopes changed
	const handled = useMemo(() => commandsAt(focused, { beneath }), [focused, beneath, version]);
	const offered = useMemo(() => {
		const found: Offered[] = [];
		for (const each of handled) {
			const declaration = declared?.get(each.command)?.value;
			if (declaration === undefined || declaration.id === OpenMenu.id || !takesNoArgs(declaration)) continue;
			const title = text(declaration.title);
			const match = bestMatch(query, title, declaration.searchTerms ?? NO_TERMS, text);
			if (match.score > 0) found.push({ handled: each, declaration, title, match });
		}
		// An empty query keeps the walk's order (the nearest scope's first); a typed one ranks.
		return query.trim() === "" ? found : found.sort(byRank);
	}, [handled, declared, query, text]);
	const commands =
		offered.length === 0 ? null : (
			<CommandGroupPart title={messages.message("commands")}>
				{offered.map((each) => (
					<CommandRow key={each.handled.command} offered={each} />
				))}
			</CommandGroupPart>
		);
	if (query.trim() === "") return commands;
	return <GoToPart commands={commands} found={offered.length > 0} query={query} />;
}

/** How well `query` matches a command: the best `rankLabel` of its title and search terms (read by `text`). */
function bestMatch(
	query: string,
	title: string,
	terms: readonly MessageData[],
	text: (message: MessageData) => string,
): Match {
	let best: Match = { score: rankLabel(query, title), by: "title" };
	// Strictly better only: on a tie the title's match counts.
	for (const term of terms) {
		const score = rankLabel(query, text(term));
		if (score > best.score) best = { score, by: "term" };
	}
	return best;
}

/**
 * Orders two commands for a typed query: the higher score first (each score its own category, which nothing below
 * crosses), then a title's match before a search term's, then the higher priority, then by title.
 */
function byRank(a: Offered, b: Offered): number {
	return (
		b.match.score - a.match.score ||
		Number(a.match.by === "term") - Number(b.match.by === "term") ||
		(b.declaration.priority ?? 0) - (a.declaration.priority ?? 0) ||
		a.title.localeCompare(b.title)
	);
}

const NO_TERMS: readonly MessageData[] = [];

/** Whether the menu can run `declaration`: it takes no args, or its args may be left out. */
function takesNoArgs(declaration: Command<unknown>): boolean {
	return declaration.args === undefined || checkValue(declaration.args, undefined) === undefined;
}

/** A command on the root page: its title, icon and keys, and its ⋯; a pick runs its handler where the menu opened. */
function CommandRow({ offered }: { readonly offered: Offered }) {
	const { handled, declaration, title } = offered;
	return (
		<div className={styles.line}>
			<MenuRow
				icon={declaration.icon}
				name={declaration.id}
				onPick={() => handled.handler.run(undefined)}
				title={title}
			>
				<FirstKeyCaps command={declaration.id} />
			</MenuRow>
			<RowMore command={declaration.id} title={title} />
		</div>
	);
}

/**
 * A command's ⋯: "Change keys…", the person's settings at Keyboard shortcuts showing that command, once the menu closed.
 */
function RowMore({ command, title }: { readonly command: string; readonly title: string }) {
	const { t } = useMessages(messages);
	const menu = useMenu();
	const container = use(PopupElement);
	return (
		<Menu.Root>
			<Menu.Trigger
				render={
					<IconButton
						aria-label={t("more", title)}
						className={styles.more}
						data-command-more={command}
						hierarchy="tertiary"
					/>
				}
			>
				<MoreHorizIcon />
			</Menu.Trigger>
			<Menu.Portal container={container}>
				<Menu.Positioner align="end">
					<Menu.Popup data-command-more-popup="">
						<Menu.Item
							data-command-change-keys=""
							onClick={() => menu.pick({ name: command, title: t("changeKeys") }, () => openKeysFor(command))}
						>
							{t("changeKeys")}
						</Menu.Item>
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/**
 * Where Go to looks: the address's workspace, else Global by its id (a list's params name Pi by its id, the
 * `PI_WORKSPACE` stand-in only `Workspace` reads); `undefined` while Global's loads.
 */
function usePlace(): WorkspaceId | undefined {
	const route = useRoute();
	const target = route.kind === "target" || route.kind === "at" ? route.target.workspace : undefined;
	const pi = useWorkspace(target === undefined ? PI_WORKSPACE : undefined, INFO);
	return target ?? (pi.kind === "ready" ? pi.held.data.info.workspace : undefined);
}

const INFO = ["info"] as const;

/**
 * The commands found, then Go to's groups; "Searching…" or "Nothing found" while neither has a row or a failure. A row
 * of Go to opens what it names only once the list answers the query typed and its source found it for that query:
 * until then (a stale one) it is shown disabled, so Enter on it opens nothing found for an earlier query.
 */
function GoToPart(props: { readonly query: string; readonly commands: ReactNode; readonly found: boolean }) {
	const text = useMessageText();
	const goTo = useGoTo(props.query, usePlace());
	const { shown } = goTo;
	const groups = shown?.groups ?? NO_GROUPS;
	const failed = shown?.errors ?? NO_ERRORS;
	const answers = shown?.asked.query === props.query;
	const empty = !props.found && groups.length === 0 && failed.length === 0;
	return (
		<>
			{goTo.sources}
			{props.commands}
			{groups.map((group) => (
				<CommandGroupPart key={group.key} title={group.title}>
					{group.items.map((item, at) => (
						<GoToRow item={item} key={item.key} stale={!answers || at >= group.found} />
					))}
				</CommandGroupPart>
			))}
			{/* A group whose search failed and found nothing says why in its place. */}
			{failed.map((group) => (
				<CommandGroupPart key={group.key} title={group.title}>
					<ErrorLine text={group.error} />
				</CommandGroupPart>
			))}
			{empty ? (
				<SearchDialog.Message data-command-empty="">
					{text(messages.message(goTo.done ? "nothingFound" : "searching"))}
				</SearchDialog.Message>
			) : null}
		</>
	);
}

const NO_GROUPS: NonNullable<GoTo["shown"]>["groups"] = [];
const NO_ERRORS: NonNullable<GoTo["shown"]>["errors"] = [];

/** A row of Go to: a pick opens what it names, unless it is `stale`. */
function GoToRow({ item, stale }: { readonly item: GoToItem; readonly stale: boolean }) {
	const links = useLinks();
	return (
		<MenuRow
			disabled={stale}
			hint={item.hint}
			icon={item.icon}
			name={item.key}
			onPick={() => links.open(item.target, item.to)}
			title={item.label}
		>
			{null}
		</MenuRow>
	);
}
