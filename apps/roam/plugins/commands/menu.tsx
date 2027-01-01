// The command menu (target §21, "Commands and keys"): Elanor's search dialog on desktop, its field and results in a
// drawer on phones. The top page of a stack draws one list (`menu-parts.tsx`), the popup the menu's modal command
// scope (a key pressed in it walks on to the page level, never into the view under it). The root page lists the
// commands handled on the walk from where the focus was when the menu opened (`commandsAt` beneath the menu's own
// overlay: the nearest handler of each, the page level's last), read again whenever the page's scopes change, so a menu
// opened before the app drew its views fills in. Typing ranks commands and destinations together.
// Commands use the best match on their title and search terms. Ties favor titles, then higher priority.
// A command with `forQuery` follows the matches and carries the query into the page it opens. Commands that require
// arguments are left out because a menu pick runs the handler with `undefined`.
// A page a handler answered draws its choices with `CommandGroup` and `CommandItem` and
// reads the query with `useCommandMenuQuery`, sets it with `useCommandMenuInput` (a continue: a folder's path to list
// its subfolders) and adds chips of its own with `useCommandMenuChip`. The field starts with a chip per page of the
// stack (its title, the row picked to open it), then the top page's own chips; Backspace in the empty field takes the
// last chip away (the page's last own, else the page: up one, closing a menu opened on that page), a chip's press
// takes it and those after it away, and Tab on a row that goes on (`onContinue`) runs that. Escape and Back close the menu whole (one sheet).
// Each command's ⋯ offers "Change keys…" to open Keyboard shortcuts on that command (`openKeysFor`).

import { Autocomplete } from "@base-ui/react/autocomplete";
import { Chip, Drawer, IconButton, SearchDialog, Stack, Text } from "@earendil-works/elanor-react";
import { checkValue, type MessageData, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import {
	type Command,
	ErrorLine,
	KeyboardCommandKeyIcon,
	Menu,
	MoreHorizIcon,
	useLinks,
	useMessages,
	useMessageText,
	useNarrowViewport,
	useRegistry,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { MeAddress } from "@earendil-works/pi-roam/v1/web/chrome";
import {
	CommandScopeProvider,
	Commands,
	commandsAt,
	type HandledCommand,
	type Scope,
	useCommandsVersion,
	useOverlayCommandScope,
	useRoute,
} from "@earendil-works/pi-roam/v1/web/kit";
import {
	createContext,
	Fragment,
	type ReactNode,
	type RefObject,
	use,
	useCallback,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { OpenMenu } from "./contract.web.ts";
import { type GoToItem, useGoTo } from "./go-to.tsx";
import { FirstKeyCaps } from "./key-caps.tsx";
import { openKeysFor } from "./keys-section.tsx";
import styles from "./menu.module.css";
import {
	CommandGroupPart,
	CommandResultContentPart,
	MenuContext,
	type Menu as MenuPick,
	MenuRow,
	useMenu,
} from "./menu-parts.tsx";
import { messages } from "./messages.ts";
import { MenuInput, type MenuInputValue, MenuQuery } from "./own.web.ts";

/**
 * The keyboard handling of a phone drawer with fields; none on Android (ERNDL-1987, until Base UI 1.10): the page resizes
 * with the keyboard there, which the provider misses, so it refocused a held field and closed its Paste menu.
 */
const DrawerKeyboard = /Android/.test(navigator.userAgent) ? Fragment : Drawer.VirtualKeyboardProvider;

/**
 * A page in the menu's stack: the root page, or one a handler answered or a control opened, with its title (its chip;
 * none for a page a key's handler answered: the base hands the menu no title).
 */
export type MenuEntry =
	| { readonly kind: "root" }
	| {
			readonly kind: "page";
			readonly page: ReactNode;
			readonly title: string | undefined;
			readonly query?: string | undefined;
			readonly placeholder?: string | undefined;
	  };

/** What the menu is drawn with: where the focus was as it opened (`null`: nothing focused), its pages, its moves. */
export type CommandMenuViewProps = {
	readonly focused: Element | null;
	readonly stack: readonly MenuEntry[];
	readonly pick: MenuPick["pick"];
	/** Keeps the stack's first `depth` pages, the root page for none (the menu closed if it opened on a page). */
	readonly back: (depth: number) => void;
	/** Closes the menu whole. */
	readonly close: () => void;
};

/** The open menu over `stack`'s pages. */
export function CommandMenuView(props: CommandMenuViewProps) {
	const { t } = useMessages(messages);
	const top = props.stack.at(-1) ?? ROOT;
	const narrow = useNarrowViewport();
	const placeholder =
		top.kind === "page" ? (top.placeholder ?? t("placeholder")) : t(narrow ? "searchShort" : "searchRoot");
	const own = useOverlayCommandScope();
	// One map of continues for the menu's life: rows add theirs as they are drawn.
	const [continues] = useState(() => new Map<Element, () => void>());
	const menu = useMemo<MenuPick>(() => ({ pick: props.pick, continues }), [props.pick, continues]);
	return (
		<MenuContext value={menu}>
			{/* Keyed by its depth and kind: each page starts with its own query and chips. */}
			<Popup
				back={props.back}
				focused={props.focused}
				key={`${props.stack.length}:${top.kind}`}
				label={t("search")}
				narrow={narrow}
				close={props.close}
				placeholder={placeholder}
				scope={own}
				stack={props.stack}
				top={top}
				closeLabel={t("close")}
			/>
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
	readonly narrow: boolean;
	readonly close: () => void;
}) {
	const [query, setQuery] = useState(props.top.kind === "page" ? (props.top.query ?? "") : "");
	const order = useRef<readonly string[]>([]);
	const [fixed, setFixed] = useState<ReadonlyMap<string, number>>();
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
	const onKeyDown: Autocomplete.Input.Props["onKeyDown"] = (event) => {
		if (event.nativeEvent.isComposing) return;
		const field = event.currentTarget;
		const arrow = event.key === "ArrowDown" || event.key === "ArrowUp";
		if (arrow && top.kind === "root" && query.trim() !== "") {
			// Late search results must not move a choice out from under the keyboard.
			setFixed(new Map(order.current.map((key, index) => [key, index])));
		} else if (arrow && top.kind === "page" && element?.querySelector("[data-command-continue][data-disabled]")) {
			// Base UI keeps the highlighted index. A stale folder's index could become Create on the next answer.
			event.preventBaseUIHandler();
			event.preventDefault();
		} else if (event.key === "Backspace" && field.value === "") {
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
	const onOpenChange = (open: boolean) => {
		if (!open) props.close();
	};
	const onValueChange = (value: string) => {
		setFixed(undefined);
		setQuery(value);
	};
	const content = (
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
									<RootPage
										beneath={scope.scope}
										focused={props.focused}
										query={query.trim()}
										order={order}
										fixed={fixed}
									/>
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
	);
	const popup = { "aria-label": props.label, "data-command-menu": "", ref };
	if (props.narrow) {
		// SearchDialog.Popup owns both a dialog and an inline autocomplete. Supply just the latter
		// inside the drawer so there is only one focus trap, backdrop and dismissal.
		return (
			<Drawer.Root open onOpenChange={onOpenChange}>
				<DrawerKeyboard>
					<Drawer.Portal>
						<Drawer.Backdrop />
						<Drawer.Viewport className={styles.viewport}>
							<Drawer.Popup {...popup} className={styles.drawer} initialFocus={field}>
								<span aria-hidden className={styles.handle} data-command-handle="" />
								<Autocomplete.Root
									inline
									open
									mode="none"
									autoHighlight="always"
									keepHighlight
									value={query}
									onValueChange={onValueChange}
								>
									{content}
								</Autocomplete.Root>
							</Drawer.Popup>
						</Drawer.Viewport>
					</Drawer.Portal>
				</DrawerKeyboard>
			</Drawer.Root>
		);
	}
	return (
		<SearchDialog.Root open onOpenChange={onOpenChange}>
			<SearchDialog.Popup {...popup} className={styles.popup} value={query} onValueChange={onValueChange}>
				{content}
			</SearchDialog.Popup>
		</SearchDialog.Root>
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
		<Stack className={styles.chips} direction="row" align="center" gap="xSmall" wrap="wrap">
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
		</Stack>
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

type Ranking = {
	readonly order: RefObject<readonly string[]>;
	readonly fixed: ReadonlyMap<string, number> | undefined;
};

/** The empty menu keeps the scope walk's order. Typing searches that same set of commands and openable mentions. */
function RootPage(
	props: Ranking & { readonly focused: Element | null; readonly beneath: Scope; readonly query: string },
) {
	const { focused, beneath, query } = props;
	const text = useMessageText();
	const declared = useRegistry(Commands);
	const version = useCommandsVersion();
	// biome-ignore lint/correctness/useExhaustiveDependencies: `version` is what tells the scopes changed
	const handled = useMemo(() => commandsAt(focused, { beneath }), [focused, beneath, version]);
	const offered = useMemo(() => {
		const found: Offered[] = [];
		for (const each of handled) {
			const declaration = declared?.get(each.command)?.value;
			if (declaration === undefined || declaration.id === OpenMenu.id || !takesNoArgs(declaration)) continue;
			const title = text(declaration.title);
			const terms = declaration.searchTerms ?? NO_TERMS;
			// Naming a query action opens an empty page. Any other text is its argument, after the matches.
			const action = declaration.forQuery && query !== "";
			let match = action
				? bestMatch(query.replace(/(?:…|\.{3})$/, ""), chipLabel(title), terms, text)
				: bestMatch(query, title, terms, text);
			if (action && match.score !== 100) match = { score: 0, by: "title" };
			if (match.score > 0 || action) found.push({ handled: each, declaration, title, match });
		}
		// An empty query keeps the walk's order (the nearest scope's first); a typed one ranks.
		return query === "" ? found : found.sort(byRank);
	}, [handled, declared, query, text]);
	if (query !== "") return <Results query={query} offered={offered} order={props.order} fixed={props.fixed} />;
	if (offered.length === 0) return null;
	return (
		<CommandGroupPart title={messages.message("commands")}>
			{offered.map((each) => (
				<CommandRow key={each.handled.command} offered={each} />
			))}
		</CommandGroupPart>
	);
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
	const text = useMessageText();
	return (
		<div className={styles.line}>
			<MenuRow
				icon={declaration.icon ?? KeyboardCommandKeyIcon}
				placeholder={declaration.forQuery && text(declaration.forQuery.placeholder)}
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
	const address = useRegistry(MeAddress);
	const container = use(PopupElement);
	return (
		<Menu.Root>
			<Menu.Trigger
				render={
					<IconButton
						aria-label={t("more", title)}
						className={styles.more}
						data-command-more={command}
						density="default"
						hierarchy="tertiary"
						onKeyDown={(event) => {
							// The list takes Enter as a click on its highlighted command, not on this button.
							if (event.key === "Enter") event.stopPropagation();
						}}
						onMouseMove={(event) => {
							// The button covers this part of the result. Let the list track the pointer here too.
							const row = event.currentTarget.previousElementSibling;
							if (row && !row.hasAttribute("data-highlighted")) {
								row.dispatchEvent(new MouseEvent("mousemove", event.nativeEvent));
							}
						}}
					/>
				}
			>
				<MoreHorizIcon />
			</Menu.Trigger>
			<Menu.Portal container={container}>
				<Menu.Positioner align="end">
					{/* A press on a menu item must not start a drawer drag and capture the pointer. */}
					<Menu.Popup data-command-more-popup="" data-base-ui-swipe-ignore="">
						<Menu.Item
							data-command-change-keys=""
							disabled={address === undefined}
							onClick={() =>
								address &&
								menu.pick({ name: command, title: t("changeKeys") }, () => openKeysFor(command, address))
							}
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

/** One list, with command order breaking ties at the same score. Only fresh hits can outrank a command. */
function Results({
	offered,
	query,
	order,
	fixed,
}: Ranking & { readonly offered: readonly Offered[]; readonly query: string }) {
	const text = useMessageText();
	const menu = useMenu();
	const { sources, shown, done } = useGoTo(query, usePlace());
	const rows: { key: string; score: number; row: ReactNode }[] = [];
	for (const each of offered) {
		const { handled, declaration, title, match } = each;
		const key = declaration.id;
		const action = declaration.forQuery;
		if (match.score > 0 || !action) {
			rows.push({ key, score: match.score, row: <CommandRow key={key} offered={each} /> });
			continue;
		}
		const label = text(action.title(query));
		const Icon = declaration.icon ?? KeyboardCommandKeyIcon;
		rows.push({
			key,
			// Keep the fallback after both positive matches and disabled rows from the last query.
			score: -1,
			row: (
				<SearchDialog.Result
					key={key}
					data-command-row={label}
					href=""
					value={key}
					onClick={(event) => {
						event.preventDefault();
						menu.pick({ name: key, title, query, placeholder: text(action.placeholder) }, () =>
							handled.handler.run(undefined),
						);
					}}
				>
					<CommandResultContentPart icon={<Icon />}>
						<Text data-command-label="">{label}</Text>
					</CommandResultContentPart>
				</SearchDialog.Result>
			),
		});
	}
	for (const group of shown?.groups ?? []) {
		for (const [at, item] of group.items.entries()) {
			const stale = shown?.asked.query !== query || at >= group.found;
			rows.push({
				key: item.key,
				score: stale ? 0 : item.score,
				row: <GoToRow item={item} key={item.key} stale={stale} />,
			});
		}
	}
	rows.sort((a, b) => {
		if (fixed) {
			// After an arrow press new results join below the rows the person navigated.
			const position = (fixed.get(a.key) ?? fixed.size) - (fixed.get(b.key) ?? fixed.size);
			if (position !== 0) return position;
		}
		return b.score - a.score;
	});
	useLayoutEffect(() => {
		order.current = rows.map((row) => row.key);
	});
	const errors = shown?.errors ?? [];
	return (
		<>
			{sources}
			{rows.map(({ row }) => row)}
			{errors.map((group) => (
				<CommandGroupPart key={group.key} title={group.title}>
					<ErrorLine text={group.error} />
				</CommandGroupPart>
			))}
			{rows.length === 0 && errors.length === 0 ? (
				<SearchDialog.Message data-command-empty="">
					{text(messages.message(done ? "nothingFound" : "searching"))}
				</SearchDialog.Message>
			) : null}
		</>
	);
}

/** A row of Go to: a pick opens what it names, unless it is `stale`. */
function GoToRow({ item, stale }: { readonly item: GoToItem; readonly stale: boolean }) {
	const links = useLinks();
	return (
		<MenuRow
			disabled={stale}
			href={links.href(item.target, item.to)}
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
