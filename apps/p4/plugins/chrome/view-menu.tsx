// The View menu (target §21 "The View menu"): it belongs to the page's owner (the top view's `opens`, else the target)
// and lists exactly what `useViewChoices(owner, "page")` answers, the shown one marked: for a workspace the
// all-workspace views, its kind's own and the inherited app where the app shows it, then Settings; for a thing its
// kind's views, its interface's, then Settings; for a person or group their views. None at home, and none with fewer
// than two choices. Choosing pushes the owner's address with that view (or its Settings face), never `setView`.

import { Button, Menu } from "@earendil-works/elanor-react";
import {
	CheckIcon,
	KeyboardArrowDownIcon,
	type MenuPick,
	navigate,
	type PageShown,
	type Target,
	targetPath,
	useMenuPick,
	useMessages,
	useMessageText,
	useViewChoices,
	type ViewChoice,
} from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";

/** The page's View menu: its owner, its choices, the shown one. */
export type ViewMenuChoices = {
	readonly owner: Target;
	readonly choices: readonly ViewChoice[];
	readonly shown: ViewChoice | undefined;
};

/**
 * The View menu of `page`; `undefined` at home, on `/me`, while it loads, when denied, or with fewer than two choices.
 */
export function useViewMenu(page: PageShown): ViewMenuChoices | undefined {
	const owner = page.kind === "target" ? page.owner : undefined;
	const choices = useViewChoices(owner, "page");
	if (page.kind !== "target" || choices === undefined || choices.length < 2) return undefined;
	// The menu shows the owner's choices; the shown face is the target's, the same as the owner's unless an app opened
	// another workspace, where the app view is among the opened workspace's choices (its inherited app).
	const { face } = page;
	const shown = choices.find((choice) =>
		choice.kind === "settings" ? face.kind === "settings" : face.kind === "view" && face.view === choice.view,
	);
	return { owner: page.owner, choices, shown };
}

/** `owner`'s address in `choice`. */
export function choicePath(owner: Target, choice: ViewChoice): string {
	return targetPath(owner, choice.kind === "settings" ? { kind: "settings" } : { kind: "view", view: choice.view });
}

/** Navigates to `owner` in `choice`: a history entry. */
export function choose(owner: Target, choice: ViewChoice): void {
	navigate(choicePath(owner, choice));
}

/** A choice's key: its view id, or Settings'. */
export function choiceKey(choice: ViewChoice): string {
	return choice.kind === "settings" ? "settings" : `view:${choice.view}`;
}

/** A choice's title, in the reader's language. */
export function useChoiceTitle(): (choice: ViewChoice) => string {
	const { t } = useMessages(messages);
	const text = useMessageText();
	return (choice) => (choice.kind === "settings" ? t("settings") : text(choice.title));
}

/** The desktop's View menu: its trigger names the shown choice. */
export function ViewMenu({ menu }: { readonly menu: ViewMenuChoices }) {
	const pick = useMenuPick();
	const { t } = useMessages(messages);
	const title = useChoiceTitle();
	return (
		<Menu.Root {...pick.root}>
			<Menu.Trigger
				data-view-menu=""
				render={<Button density="compact" hierarchy="tertiary" iconEnd={<KeyboardArrowDownIcon />} />}
			>
				{menu.shown === undefined ? t("view") : title(menu.shown)}
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="start" sideOffset={4}>
					<Menu.Popup data-view-popup="">
						<ChoiceItems menu={menu} pick={pick.pick} />
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/** The View menu's choices as a menu's items, the shown one checked; a pick navigates (the View menu, the corner's). */
export function ChoiceItems({ menu, pick }: { readonly menu: ViewMenuChoices; readonly pick: MenuPick["pick"] }) {
	const title = useChoiceTitle();
	return menu.choices.map((choice) => (
		<Menu.Item
			data-view-choice={choiceKey(choice)}
			icon={choice === menu.shown ? <CheckIcon /> : undefined}
			key={choiceKey(choice)}
			onClick={() => pick(() => choose(menu.owner, choice))}
		>
			{title(choice)}
		</Menu.Item>
	));
}
