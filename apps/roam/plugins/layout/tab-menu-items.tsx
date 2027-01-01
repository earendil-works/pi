// The plugins' items in an open menu of a tab (`TabMenuActions`), the same rules in the desktop's menus and a phone's
// sheet, each drawing them with its own rows: a press runs the item for that tab; while its call is out the menu
// stays open, its items held; done, the menu closes; refused, it stays and says why above them.

import type { MessageData } from "@earendil-works/pi-roam/v1";
import { ErrorLine, Menu, useAction, useLinks, useMessageText, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { type ComponentType, type ReactNode, useEffect, useRef, useState } from "react";
import { actionsOf, TabMenuActions, type TabShows } from "./tab-menu-actions.ts";

/**
 * One item as a menu draws it: its words in the reader's language, its press (nothing while a call is
 * out), whether a call holds it and whether that call is its own.
 */
export type DrawnItem = {
	readonly id: string;
	readonly label: string;
	readonly Icon: ComponentType;
	readonly disabled: boolean;
	readonly running: boolean;
	readonly run: () => void;
};

/**
 * The items of the tab showing `shows`, handed to `children` to draw; nothing where it has none. Mounted while the menu
 * is open only: a refusal goes with it. `close` closes the menu once an item is done.
 */
export function TabMenuItems({
	shows,
	close,
	children,
}: {
	readonly shows: TabShows | undefined;
	readonly close: () => void;
	readonly children: (items: readonly DrawnItem[]) => ReactNode;
}) {
	const actions = actionsOf(useRegistry(TabMenuActions), shows);
	const action = useAction();
	const [pressed, setPressed] = useState<string>();
	const text: (message: MessageData) => string = useMessageText();
	const links = useLinks();
	// A call answering once this opening's items are gone closes no menu opened since.
	const shown = useRef(false);
	useEffect(() => {
		shown.current = true;
		return () => {
			shown.current = false;
		};
	}, []);
	if (shows === undefined || actions.length === 0) return null;
	return (
		<>
			<ErrorLine text={action.error} />
			{children(
				actions.map(({ id, title, icon, run }) => ({
					id,
					label: text(title),
					Icon: icon ?? NoIcon,
					disabled: action.pending,
					running: action.pending && pressed === id,
					run: () => {
						if (action.pending) return;
						setPressed(id);
						void action
							.run((ctx) => run(shows, ctx, links))
							.then((result) => {
								if (result.kind === "done" && shown.current) close();
							});
					},
				})),
			)}
		</>
	);
}

/** An item in a menu or a context menu (one part for both), which stays open while its call is out. */
export function menuItem({ id, label, Icon, disabled, run }: DrawnItem) {
	return (
		<Menu.Item closeOnClick={false} data-tab-action={id} disabled={disabled} icon={<Icon />} key={id} onClick={run}>
			{label}
		</Menu.Item>
	);
}

/** No icon, its room kept: the words of a menu's items start at one edge, the close actions' among them. */
export function NoIcon() {
	return null;
}
