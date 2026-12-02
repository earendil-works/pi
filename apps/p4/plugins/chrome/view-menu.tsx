// The View menu (target §21 "The View menu"): it belongs to the page's owner (the top view's `opens`, else the target;
// at home, home) and lists exactly what `useViewChoices(owner, "page")` answers, the shown one marked: for a workspace
// the all-workspace views, its kind's own and the inherited app where the app shows it, then Settings; for a thing its
// kind's views, its interface's, then Settings; for a person or group their views; at home the home views. None with
// fewer than two choices. Choosing pushes the owner's address with that view (or its Settings face), never `setView`.
// At home an owner (`HomeDefault`'s `set`) also gets "Use as home for everyone", which makes the shown home view the
// install's default; its failure shows under it, the menu kept open.

import { Button, Menu } from "@earendil-works/elanor-react";
import { type Context, HomeDefault, type Reference, withTicks } from "@earendil-works/p4/v1";
import {
	CheckIcon,
	homePath,
	KeyboardArrowDownIcon,
	type LiveRef,
	navigate,
	type PageShown,
	targetPath,
	useAction,
	useHeld,
	useLive,
	useMessages,
	useMessageText,
	usePopup,
	useViewChoices,
	useWatch,
	type ViewChoice,
	type ViewOwner,
} from "@earendil-works/p4/v1/web";
import { ErrorLine } from "./error-line.tsx";
import { messages } from "./messages.ts";

/**
 * The page's View menu: its owner, its choices, the shown one, and at home for an owner the call that makes the shown
 * home view everyone's (none: elsewhere, for anyone else, or while it is the install's default already).
 */
export type ViewMenuChoices = {
	readonly owner: ViewOwner;
	readonly choices: readonly ViewChoice[];
	readonly shown: ViewChoice | undefined;
	readonly setHome: ((context: Context) => Promise<null>) | undefined;
};

/**
 * The View menu of `page`; `undefined` on `/me`, while it (or home's view) loads, when denied, or with fewer than two
 * choices.
 */
export function useViewMenu(page: PageShown): ViewMenuChoices | undefined {
	// Home owns the menu once it shows a view, as a target owns it once its page is shown.
	const shownHome = page.kind === "home" && page.home.kind === "shown" ? page.home.entry.view : undefined;
	const owner = page.kind === "target" ? page.owner : shownHome === undefined ? undefined : HOME;
	const choices = useViewChoices(owner, "page");
	const setHome = useSetHome(shownHome);
	if (owner === undefined || choices === undefined || choices.length < 2) return undefined;
	const shown = choices.find((choice) => isShown(page, choice));
	return { owner, choices, shown, setHome };
}

const HOME = { kind: "home" } as const;

/**
 * At home, the call that makes `view` (the shown home view) the install's default: only for a holder of
 * `HomeDefault`'s `set` (an owner), and only while another view, or none, is the default.
 */
function useSetHome(view: string | undefined): ViewMenuChoices["setHome"] {
	// The things plugin holds `HomeDefault` for the page's life: this is that reference.
	const held = useHeld(HomeDefault, view === undefined ? undefined : {});
	// Live while its grant stands, a new grant rendering again (the owner flag given or taken). Remote: it has `granted`.
	const live = useLive(held as (Reference<typeof HomeDefault> & LiveRef) | undefined);
	const current = useWatch(held?.view);
	const setter = held !== undefined && live !== undefined ? withTicks(held, "set") : undefined;
	if (setter === undefined || view === undefined || current === undefined || current === view) return undefined;
	return (context) => setter.setView({ view }, context);
}

/** Whether `choice` is what `page` shows (a target's face: the same as its owner's unless an app opened another). */
function isShown(page: PageShown, choice: ViewChoice): boolean {
	switch (page.kind) {
		case "home":
			return choice.kind === "view" && page.home.kind === "shown" && page.home.entry.view === choice.view;
		case "target":
			// The app view is among the opened workspace's choices (its inherited app).
			return choice.kind === "settings"
				? page.face.kind === "settings"
				: page.face.kind === "view" && page.face.view === choice.view;
		case "me":
		case "unknown":
		case "loading":
		case "denied":
			return false;
	}
}

/** `owner`'s address in `choice` (home has no Settings face: its choices are views). */
export function choicePath(owner: ViewOwner, choice: ViewChoice): string {
	if (owner.kind === "home") return homePath([], choice.kind === "view" ? choice.view : undefined);
	return targetPath(owner, choice.kind === "settings" ? { kind: "settings" } : { kind: "view", view: choice.view });
}

/** Navigates to `owner` in `choice`: a history entry. */
export function choose(owner: ViewOwner, choice: ViewChoice): void {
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
						{menu.setHome === undefined ? null : <SetHomeItem setHome={menu.setHome} />}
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
			onClick={() => choose(menu.owner, choice)}
		>
			{title(choice)}
		</Menu.Item>
	));
}

/**
 * "Use as home for everyone" in a menu: the menu stays open while it runs, so its failure shows under it; once it
 * succeeded the shown view is the default and the item goes.
 */
function SetHomeItem({ setHome }: { readonly setHome: NonNullable<ViewMenuChoices["setHome"]> }) {
	const { t } = useMessages(messages);
	const action = useAction();
	return (
		<>
			<Menu.Separator />
			<Menu.Item
				closeOnClick={false}
				data-view-set-home=""
				disabled={action.pending}
				onClick={() => action.run(setHome)}
			>
				{t("useAsHome")}
			</Menu.Item>
			<ErrorLine text={action.error} />
		</>
	);
}
