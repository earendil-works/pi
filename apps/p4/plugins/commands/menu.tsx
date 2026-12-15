// The command menu (target §21, "Commands and keys"): Elanor's search dialog over a stack of pages, the top one drawn
// with the query typed, inside the dialog's one list (`menu-parts.tsx`), the dialog's popup the menu's modal command
// scope (a key pressed in it walks on to the page level, never into the view under it). The root page lists the
// commands handled on the walk from where the focus was when the menu opened (`commandsAt` beneath the menu's own
// overlay: the nearest handler of each, the page level's last), read again whenever the page's scopes change, so a menu
// opened before the app drew its views fills in; each with its keys; typing ranks them by `rankLabel`, then lists "Go
// to" below them (`go-to.tsx`). A command whose keys hand it args is left out unless it takes none (its schema takes `undefined`):
// the menu has no args to give. A page a handler answered draws its choices with `CommandGroup` and `CommandItem` and
// reads the query with `useCommandMenuQuery`. Escape goes up one page, and from the bottom one closes the menu; Back
// closes it whole (one sheet). Each command's ⋯ has "Change keys…": the person's settings at Keyboard shortcuts, showing
// that command (`openKeysFor`).

import { IconButton, SearchDialog } from "@earendil-works/elanor-react";
import { checkValue, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/p4/v1";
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
import { createContext, type ReactNode, use, useCallback, useMemo, useState } from "react";
import { OpenMenu } from "./contract.web.ts";
import { type GoTo, type GoToItem, useGoTo } from "./go-to.tsx";
import { FirstKeyCaps } from "./key-caps.tsx";
import { openKeysFor } from "./keys-section.tsx";
import styles from "./menu.module.css";
import { CommandGroupPart, MenuContext, type Menu as MenuPick, MenuRow, useMenu } from "./menu-parts.tsx";
import { messages } from "./messages.ts";
import { MenuQuery } from "./own.web.ts";

/** A page in the menu's stack: the root page, or one a handler answered. */
export type MenuEntry = { readonly kind: "root" } | { readonly kind: "page"; readonly page: ReactNode };

/** What the menu is drawn with: where the focus was as it opened (`null`: nothing focused), its pages, its moves. */
export type CommandMenuViewProps = {
	readonly focused: Element | null;
	readonly stack: readonly MenuEntry[];
	readonly pick: MenuPick["pick"];
	/** Escape: up one page; from the bottom one, the menu closes. */
	readonly back: () => void;
	/** Closes the menu whole. */
	readonly close: () => void;
};

/** The open menu over `stack`'s pages. */
export function CommandMenuView(props: CommandMenuViewProps) {
	const { t } = useMessages(messages);
	const top = props.stack.at(-1) ?? ROOT;
	const own = useOverlayCommandScope();
	const menu = useMemo<MenuPick>(() => ({ pick: props.pick }), [props.pick]);
	const { back, close } = props;
	return (
		<MenuContext value={menu}>
			<SearchDialog.Root
				onOpenChange={(next, details) => {
					if (next) return;
					if (details.reason === "escape-key") back();
					else close();
				}}
				open
			>
				{/* Keyed by its depth: each page starts with an empty query. */}
				<Popup
					focused={props.focused}
					key={props.stack.length}
					label={t("search")}
					placeholder={t("placeholder")}
					scope={own}
					top={top}
					closeLabel={t("close")}
				/>
			</SearchDialog.Root>
		</MenuContext>
	);
}

const ROOT: MenuEntry = { kind: "root" };

/** The dialog's popup at one page: the field, the page's choices, the status. */
function Popup(props: {
	readonly top: MenuEntry;
	readonly focused: Element | null;
	readonly scope: ReturnType<typeof useOverlayCommandScope>;
	readonly label: string;
	readonly placeholder: string;
	readonly closeLabel: string;
}) {
	const [query, setQuery] = useState("");
	const { top, scope } = props;
	// The popup's element: a row's ⋯ draws its menu inside it, above the dialog's backdrop and inside its modal scope.
	const [element, setElement] = useState<HTMLElement | null>(null);
	const ref = useCallback(
		(popup: HTMLDivElement | null) => {
			setElement(popup);
			return scope.ref(popup);
		},
		[scope],
	);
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
					<SearchDialog.Form onSubmit={(event) => event.preventDefault()}>
						<SearchDialog.Input placeholder={props.placeholder} />
						<SearchDialog.Close aria-label={props.closeLabel} data-command-close="" />
					</SearchDialog.Form>
					<SearchDialog.Results>
						<SearchDialog.List aria-label={props.label}>
							<MenuQuery value={query}>
								{top.kind === "root" ? (
									<RootPage beneath={scope.scope} focused={props.focused} query={query} />
								) : (
									top.page
								)}
							</MenuQuery>
						</SearchDialog.List>
						<SearchDialog.Status />
					</SearchDialog.Results>
				</PopupElement>
			</CommandScopeProvider>
		</SearchDialog.Popup>
	);
}

/** The menu's popup element, where a row's ⋯ menu draws. */
const PopupElement = createContext<HTMLElement | null>(null);

/** A command the root page offers: where it is handled, its declaration, its title as written for the reader. */
type Offered = {
	readonly handled: HandledCommand;
	readonly declaration: Command<unknown>;
	readonly title: string;
	readonly score: number;
};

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
			const score = rankLabel(query, title);
			if (score > 0) found.push({ handled: each, declaration, title, score });
		}
		// An empty query keeps the walk's order (the nearest scope's first); a typed one ranks.
		return query.trim() === "" ? found : found.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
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
						<Menu.Item data-command-change-keys="" onClick={() => menu.pick(command, () => openKeysFor(command))}>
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
