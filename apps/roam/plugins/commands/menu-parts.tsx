// The command menu's parts (target §21, "Commands and keys"): what the open menu tells its parts (`MenuContext`: how a
// pick runs), a titled group of choices (`CommandGroup`'s implementation) and one choice (`CommandItem`'s, and the root
// page's rows). The menu draws a page inside its one list (Elanor's `SearchDialog.List`, which numbers its results for
// the arrows and Enter: a second list would number its own from 0 again), so a group is a titled part of that list,
// never a list of its own. A choice is Elanor's result, a link by default: a command is no address, so it renders a
// button, and a press or Enter on it runs the pick, or, for a choice that only goes on within its page, its continue.
// A choice that goes on keeps its continue where the field's Tab finds it (`Menu.continues`, by the row's element,
// which the field names as its active descendant).

import { Chip, SearchDialog, Stack, Text } from "@earendil-works/elanor-react";
import { type EpochMs, type MessageData, NO_TIME } from "@earendil-works/pi-roam/v1";
import { type CommandResult, useMessages, useMessageText } from "@earendil-works/pi-roam/v1/web";
import {
	type ComponentType,
	createContext,
	type MouseEvent,
	type ReactNode,
	type RefCallback,
	use,
	useCallback,
	useId,
	useLayoutEffect,
	useRef,
} from "react";
import type { CommandItemProps, CommandResultContentProps } from "./contract.web.ts";
import styles from "./menu-parts.module.css";
import { messages } from "./messages.ts";

/** A pick names the action and supplies the title and initial field of any page it answers. */
export type PickRow = {
	readonly name: string;
	readonly title: string;
	readonly query?: string;
	readonly placeholder?: string | undefined;
};

/** The open menu as its parts read it. */
export type Menu = {
	/**
	 * Runs a pick of the row named `name` (a command's id, a page's choice's title: what a failure is reported with)
	 * titled `title`: the menu closes, the focus goes back to where it was, `onPick` runs; an answer with `page` opens
	 * the menu again on that page, `title` its chip.
	 */
	readonly pick: (row: PickRow, onPick: () => CommandResult) => void;
	/** The continues of the rows drawn now, by their elements: what Tab in the field runs on the highlighted one. */
	readonly continues: Map<Element, () => void>;
};

/** The open menu, read by its parts; only this plugin's code renders them. */
export const MenuContext = createContext<Menu | undefined>(undefined);

/** The open menu; its parts render only inside it. */
export function useMenu(): Menu {
	const menu = use(MenuContext);
	if (menu === undefined) throw new Error("commands: a menu part outside the menu");
	return menu;
}

/** `CommandGroup`'s implementation: choices under a heading. */
export function CommandGroupPart({ title, children }: { readonly title: MessageData; readonly children: ReactNode }) {
	const text = useMessageText();
	const id = useId();
	return (
		// A listbox's group of options is a role no element has (a fieldset groups a form's controls).
		// biome-ignore lint/a11y/useSemanticElements: see above
		<div aria-labelledby={id} className={styles.group} data-command-group="" role="group">
			<div className={styles.heading} id={id}>
				{text(title)}
			</div>
			{children}
		</div>
	);
}

/** The icon column keeps its intrinsic width. A blank line of Text sets its height even when the result wraps. */
export function CommandResultContentPart({ icon, children, timestamp }: CommandResultContentProps) {
	const content = (
		<Stack direction="row" align="start" gap="small">
			<Text render={<div />} aria-hidden="true">
				<Stack direction="row" align="center" gap="xSmall">
					<Chip.Icon>{icon}</Chip.Icon>
					<Text>
						<br />
					</Text>
				</Stack>
			</Text>
			{children}
		</Stack>
	);
	if (timestamp === undefined || timestamp === NO_TIME) return content;
	return (
		<Stack direction="row" align="start" gap="auto">
			{content}
			<ResultTime at={timestamp} />
		</Stack>
	);
}

/** Use the reader's calendar day. Keep the date together beside the first line, even on a phone. */
function ResultTime({ at }: { readonly at: EpochMs }) {
	const { t } = useMessages(messages);
	const date = new Date(at);
	const today = new Date();
	const format =
		date.toDateString() === today.toDateString()
			? "time"
			: date.getFullYear() === today.getFullYear()
				? "date"
				: "year";
	return (
		<Text render={<time dateTime={date.toISOString()} />}>
			<SearchDialog.ResultContext>
				{t("resultTime", at, format).replaceAll(" ", "\u00a0")}
			</SearchDialog.ResultContext>
		</Text>
	);
}

/** `CommandItem`'s implementation: one choice, picked by a press or Enter, going on by Tab. */
export function CommandItemPart(props: CommandItemProps) {
	return (
		<MenuRow
			disabled={props.disabled}
			hint={props.hint}
			icon={props.icon}
			name={props.title}
			onContinue={props.onContinue}
			onPick={props.onPick}
			title={props.title}
		>
			{null}
		</MenuRow>
	);
}

/**
 * One row of the menu: its icon, title, hint, and what follows (a command's keys); a press or Enter picks it (or, with
 * no `onPick`, runs its `onContinue`), unless it is `disabled` (shown, and neither does anything: Elanor's result
 * ignores them, and the pick itself is refused).
 */
export function MenuRow(props: {
	readonly title: string;
	readonly placeholder?: string | undefined;
	readonly href?: string | undefined;
	/** What a failure of the pick is reported with: a command's id, a choice's title. */
	readonly name: string;
	readonly hint?: string | undefined;
	readonly icon?: ComponentType | undefined;
	readonly disabled?: boolean | undefined;
	readonly onPick?: (() => CommandResult) | undefined;
	readonly onContinue?: (() => void) | undefined;
	readonly children: ReactNode;
}) {
	const menu = useMenu();
	const Icon = props.icon;
	const { onPick, onContinue } = props;
	const ref = useContinue(onContinue, menu);
	const onClick = (event: MouseEvent) => {
		// Elanor's result closes the dialog on its click, and Base UI's item selects its value: neither for a pick, which
		// closes the menu itself. A disabled row picks nothing, whatever lets a click through to it.
		if (props.href && !props.disabled && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
		event.preventDefault();
		if (props.disabled === true) return;
		if (onPick !== undefined)
			menu.pick({ name: props.name, title: props.title, placeholder: props.placeholder }, onPick);
		else onContinue?.();
	};
	const label = (
		<>
			<span data-command-label="" className={styles.title}>
				{props.title}
			</span>
			{props.hint === undefined ? null : (
				<span data-command-hint="" className={styles.hint}>
					{props.hint}
				</span>
			)}
		</>
	);
	return (
		<SearchDialog.Result
			className={styles.row}
			data-command-continue={onContinue === undefined ? undefined : ""}
			data-command-row={props.title}
			disabled={props.disabled}
			href={props.disabled ? "" : (props.href ?? "")}
			nativeButton={props.href === undefined}
			onClick={onClick}
			onMouseMove={props.disabled && onContinue ? (event) => event.preventBaseUIHandler() : undefined}
			ref={ref}
			render={props.href === undefined ? renderButton : undefined}
			value={props.href === undefined ? props.title : props.name}
		>
			<span aria-hidden="true" className={styles.icon}>
				{Icon === undefined ? null : <Icon />}
			</span>
			{/* A destination title can fill the space left after the icon. Its hint gives way first. */}
			{props.href === undefined ? (
				label
			) : (
				<Stack
					direction="row"
					align="center"
					gap="small"
					title={props.hint ? `${props.title} · ${props.hint}` : props.title}
				>
					{label}
				</Stack>
			)}
			<span className={styles.end}>{props.children}</span>
		</SearchDialog.Result>
	);
}

/** A row's ref keeping its newest `onContinue` in `menu.continues` while it is drawn (none: nothing kept). */
function useContinue(onContinue: (() => void) | undefined, menu: Menu): RefCallback<HTMLElement> | undefined {
	const latest = useRef(onContinue);
	useLayoutEffect(() => {
		latest.current = onContinue;
	});
	const goes = onContinue !== undefined;
	const { continues } = menu;
	const ref = useCallback(
		(element: HTMLElement | null) => {
			if (element === null || !goes) return;
			continues.set(element, () => latest.current?.());
			return () => {
				continues.delete(element);
			};
		},
		[continues, goes],
	);
	return goes ? ref : undefined;
}

/** A result as a button: its `href` (Elanor's result asks for one) unused. */
function renderButton({ href: _href, children, ...props }: { readonly href?: string; readonly children?: ReactNode }) {
	return (
		<button type="button" {...props}>
			{children}
		</button>
	);
}
