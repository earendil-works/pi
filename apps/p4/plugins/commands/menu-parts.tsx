// The command menu's parts (target §21, "Commands and keys"): what the open menu tells its parts (`MenuContext`: how a
// pick runs), a titled group of choices (`CommandGroup`'s implementation) and one choice (`CommandItem`'s, and the root
// page's rows). The menu draws a page inside its one list (Elanor's `SearchDialog.List`, which numbers its results for
// the arrows and Enter: a second list would number its own from 0 again), so a group is a titled part of that list,
// never a list of its own. A choice is Elanor's result, a link by default: a command is no address, so it renders a
// button, and a press or Enter on it runs the pick.

import { SearchDialog } from "@earendil-works/elanor-react";
import type { MessageData } from "@earendil-works/p4/v1";
import { type CommandResult, useMessageText } from "@earendil-works/p4/v1/web";
import { type ComponentType, createContext, type MouseEvent, type ReactNode, use, useId } from "react";
import styles from "./menu-parts.module.css";

/** The open menu as its parts read it. */
export type Menu = {
	/**
	 * Runs a pick of `name` (a command's id, a page's choice's title: what a failure is reported with): the menu closes,
	 * the focus goes back to where it was, `onPick` runs; an answer with `page` keeps the menu open on that page.
	 */
	readonly pick: (name: string, onPick: () => CommandResult) => void;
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

/** `CommandItem`'s implementation: one choice, picked by a press or Enter. */
export function CommandItemPart(props: {
	readonly title: string;
	readonly hint?: string | undefined;
	readonly icon?: ComponentType | undefined;
	readonly onPick: () => CommandResult;
}) {
	return (
		<MenuRow hint={props.hint} icon={props.icon} name={props.title} onPick={props.onPick} title={props.title}>
			{null}
		</MenuRow>
	);
}

/**
 * One row of the menu: its icon, title, hint, and what follows (a command's keys); a press or Enter picks it, unless it
 * is `disabled` (shown, and neither does anything: Elanor's result ignores them, and the pick itself is refused).
 */
export function MenuRow(props: {
	readonly title: string;
	/** What a failure of the pick is reported with: a command's id, a choice's title. */
	readonly name: string;
	readonly hint?: string | undefined;
	readonly icon?: ComponentType | undefined;
	readonly disabled?: boolean | undefined;
	readonly onPick: () => CommandResult;
	readonly children: ReactNode;
}) {
	const menu = useMenu();
	const Icon = props.icon;
	const onClick = (event: MouseEvent) => {
		// Elanor's result closes the dialog on its click, and Base UI's item selects its value: neither for a pick, which
		// closes the menu itself. A disabled row picks nothing, whatever lets a click through to it.
		event.preventDefault();
		if (props.disabled !== true) menu.pick(props.name, props.onPick);
	};
	return (
		<SearchDialog.Result
			className={styles.row}
			data-command-row={props.title}
			disabled={props.disabled}
			href=""
			nativeButton
			onClick={onClick}
			render={renderButton}
			value={props.title}
		>
			<span aria-hidden="true" className={styles.icon}>
				{Icon === undefined ? null : <Icon />}
			</span>
			<span className={styles.title}>{props.title}</span>
			{props.hint === undefined ? null : <span className={styles.hint}>{props.hint}</span>}
			<span className={styles.end}>{props.children}</span>
		</SearchDialog.Result>
	);
}

/** A result as a button: its `href` (Elanor's result asks for one) unused. */
function renderButton({ href: _href, children, ...props }: { readonly href?: string; readonly children?: ReactNode }) {
	return (
		<button type="button" {...props}>
			{children}
		</button>
	);
}
