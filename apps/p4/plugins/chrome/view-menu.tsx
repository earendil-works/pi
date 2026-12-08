// The View menu (target §21 "The View menu"): it belongs to the address's target (none at home) and lists exactly what
// `useViewChoices(target, "page")` answers, the shown one marked: for a workspace its kind's own views and the
// all-workspace views offered on it, then Settings; for a thing its kind's views, its interface's, then Settings; for
// a person or group their views. While an app draws, nothing is marked. None with fewer than two choices. Choosing
// pushes the target's address with that view (`?view=`: no app) or its Settings face, never `setWorkspaceView`.

import { Button, Menu } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/p4/v1";
import {
	CheckIcon,
	KeyboardArrowDownIcon,
	navigate,
	type PageShown,
	type Target,
	targetPath,
	useMessages,
	useMessageText,
	usePopup,
	useViewChoices,
	type ViewChoice,
} from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";

/** The page's View menu: its target, the target's path ids, its choices and the shown one (none while an app draws). */
export type ViewMenuChoices = {
	readonly owner: Target;
	readonly path: readonly WorkspaceId[];
	readonly choices: readonly ViewChoice[];
	readonly shown: ViewChoice | undefined;
};

/** The View menu of `page`; none at home, on `/me`, while it loads, when denied, or with fewer than two choices. */
export function useViewMenu(page: PageShown): ViewMenuChoices | undefined {
	const owner = page.kind === "target" || page.kind === "app" ? page.target : undefined;
	const choices = useViewChoices(owner, "page");
	if (owner === undefined || choices === undefined || choices.length < 2) return undefined;
	const path = page.kind === "target" || page.kind === "app" ? page.path.map(({ workspace }) => workspace) : [];
	const shown = choices.find((choice) => isShown(page, choice));
	return { owner, path, choices, shown };
}

/** Whether `choice` is what `page` shows (an app draws none of them). */
function isShown(page: PageShown, choice: ViewChoice): boolean {
	if (page.kind !== "target") return false;
	return choice.kind === "settings"
		? page.face.kind === "settings"
		: page.face.kind === "view" && page.face.view === choice.view;
}

/** The menu's target's address in `choice`: its view (`?view=`), or its Settings face. */
export function choicePath(menu: ViewMenuChoices, choice: ViewChoice): string {
	return targetPath(
		menu.path,
		menu.owner,
		choice.kind === "settings" ? SETTINGS : { kind: "view", view: choice.view },
	);
}

const SETTINGS = { kind: "settings" } as const;

/** Navigates to the menu's target in `choice`: a history entry. */
export function choose(menu: ViewMenuChoices, choice: ViewChoice): void {
	navigate(choicePath(menu, choice));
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
	const popup = usePopup();
	const { t } = useMessages(messages);
	const title = useChoiceTitle();
	return (
		<Menu.Root {...popup}>
			<Menu.Trigger
				data-view-menu=""
				render={<Button density="compact" hierarchy="tertiary" iconEnd={<KeyboardArrowDownIcon />} />}
			>
				{menu.shown === undefined ? t("view") : title(menu.shown)}
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="start" sideOffset={4}>
					<Menu.Popup data-view-popup="">
						<ChoiceItems menu={menu} />
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/** The View menu's choices as a menu's items, the shown one checked; a pick navigates (the View menu, the corner's). */
export function ChoiceItems({ menu }: { readonly menu: ViewMenuChoices }) {
	const title = useChoiceTitle();
	return menu.choices.map((choice) => (
		<Menu.Item
			data-view-choice={choiceKey(choice)}
			icon={choice === menu.shown ? <CheckIcon /> : undefined}
			key={choiceKey(choice)}
			onClick={() => choose(menu, choice)}
		>
			{title(choice)}
		</Menu.Item>
	));
}
