// The command menu's page hold (target §21, "Commands and keys"), for the page's life, in the page-level command scope:
// it handles the plugin's own commands there (`OpenMenu`: opens the menu, and closes it pressed again while open, the
// menu's popup a modal scope whose walk goes on to this one; `LogKeys`: the key log on and off), keeps the menu's state
// (where the focus was as it opened, its stack of pages) and draws it, one sheet (`useSheet`: Back closes it whole).
// What opens it from elsewhere comes through the facet's channel: its button, which an app places
// (`CommandMenuButton`), a handler's `{ page }` answer (the base's `CommandMenu`) and a control's titled page
// (`useOpenCommandMenu`), each opening the menu on that page, or, open, showing it on top. A pick closes the menu's
// sheet and, once that close landed, gives the focus back to where it was and runs it (`runCommand`, the base's one
// invocation boundary: a throw is a failure too), so what the handler opens or writes stays; an answer with `page`
// opens the menu again on that page above the one picked from, titled by the row picked, so Backspace goes back up; up
// from a page the menu opened on closes it. A command that failed, from a key or a pick, shows as a notice (`failure-notices.tsx`).

import { type CommandResult, useCommand, useSheet } from "@earendil-works/pi-roam/v1/web";
import { runCommand } from "@earendil-works/pi-roam/v1/web/kit";
import { useCallback, useEffect, useState } from "react";
import { LogKeys, OpenMenu } from "./contract.web.ts";
import { FAILURES_SHOWN, type Failure, FailureNotices } from "./failure-notices.tsx";
import { toggleKeyLog } from "./key-log.ts";
import { CommandMenuView, type MenuEntry } from "./menu.tsx";
import type { MenuAsk, MenuChannel } from "./menu-channel.ts";
import type { Menu, PickRow } from "./menu-parts.tsx";

/** The open menu: where the focus was as it opened (`null`: nothing focused), its pages, the topmost last. */
type Opened = { readonly focused: Element | null; readonly stack: readonly MenuEntry[] };

/**
 * A pick of the open menu's: the menu as it was, the pick's name (what a failure is reported with), its row's title (a
 * page it answers is titled so) and its run.
 */
type Picked = {
	readonly opened: Opened;
	readonly row: PickRow;
	readonly onPick: () => CommandResult;
};

/** The page hold: the menu and its commands; `channel` is how the facet's other parts reach it. */
export function MenuHold({ channel }: { readonly channel: MenuChannel }) {
	const sheet = useSheet();
	const [menu, setMenu] = useState<Opened | undefined>(undefined);
	const show = useCallback(
		(next: (open: Opened | undefined) => Opened) => {
			setMenu(next);
			if (!sheet.isOpen("menu")) sheet.open("menu", { ended: () => setMenu(undefined) });
		},
		[sheet],
	);
	// The commands that failed, shown as notices: from a key (the base's `CommandMenu.failed`) or a pick.
	const [failures, setFailures] = useState<readonly Failure[]>(NO_FAILURES);
	const fail = useCallback(
		(command: string, error: unknown) =>
			setFailures((now) => [...now, { at: (now.at(-1)?.at ?? 0) + 1, command, error }].slice(-FAILURES_SHOWN)),
		[],
	);
	const dismiss = useCallback((at: number) => setFailures((now) => now.filter((failure) => failure.at !== at)), []);
	const ask = useCallback(
		(asked: MenuAsk) => {
			if (asked.kind === "failed") {
				fail(asked.command, asked.error);
				return;
			}
			show((open) => {
				if (asked.kind === "root") return open ?? opening(asked.focused, ROOT);
				const page: MenuEntry = { kind: "page", page: asked.page, title: asked.title };
				return open === undefined ? opening(focusedNow(), page) : { ...open, stack: [...open.stack, page] };
			});
		},
		[show, fail],
	);
	useEffect(() => channel.listen(ask), [channel, ask]);
	useCommand(OpenMenu, () => {
		// `isOpen` asks the page's sheets at the press: pressed again while open, it closes.
		if (sheet.isOpen("menu")) sheet.close();
		else ask({ kind: "root", focused: focusedNow() });
	});
	useCommand(LogKeys, toggleKeyLog);
	// A pick waiting for the menu's sheet to close: the handler runs once that close landed (`ended`), so a sheet it
	// opens or an address it writes is the page's, never the menu's entry's, which the close would take with it.
	const [picked, setPicked] = useState<Picked | undefined>(undefined);
	const pick = useCallback<Menu["pick"]>(
		(row, onPick) => {
			if (menu === undefined) return;
			setPicked({ opened: menu, row, onPick });
			sheet.close();
		},
		[menu, sheet],
	);
	useEffect(() => {
		if (picked === undefined || menu !== undefined) return;
		setPicked(undefined);
		const { opened } = picked;
		if (opened.focused instanceof HTMLElement && opened.focused.isConnected) opened.focused.focus();
		runCommand(picked.row.name, picked.onPick, {
			open: (page) =>
				show(() => ({
					...opened,
					stack: [
						...opened.stack,
						{
							kind: "page",
							page,
							title: picked.row.title,
							query: picked.row.query,
							placeholder: picked.row.placeholder,
						},
					],
				})),
			failed: fail,
		});
	}, [picked, menu, show, fail]);
	// A menu opened on a page (a control's, a key's handler's) has nothing below that page: going up from it closes the
	// menu, never landing on the root page's commands, which the person never asked for.
	const back = useCallback(
		(depth: number) => {
			if (depth === 0 && menu?.stack[0]?.kind === "page") return sheet.close();
			setMenu((open) =>
				open === undefined ? open : { ...open, stack: depth === 0 ? [ROOT] : open.stack.slice(0, depth) },
			);
		},
		[menu, sheet],
	);
	const close = useCallback(() => sheet.close(), [sheet]);
	return (
		<>
			{menu === undefined || !sheet.isOpen("menu") ? null : (
				<CommandMenuView back={back} close={close} focused={menu.focused} pick={pick} stack={menu.stack} />
			)}
			<FailureNotices dismiss={dismiss} failures={failures} />
		</>
	);
}

const ROOT: MenuEntry = { kind: "root" };

const NO_FAILURES: readonly Failure[] = [];

/** The menu opening on `entry` with the focus at `focused`. */
function opening(focused: Element | null, entry: MenuEntry): Opened {
	return { focused, stack: [entry] };
}

/** The element focused now; `null` for none (the page's body). */
function focusedNow(): Element | null {
	const focused = document.activeElement;
	return focused === null || focused === document.body ? null : focused;
}
