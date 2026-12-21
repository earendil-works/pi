// The chrome's commands beside the text size's (target §21, "Commands and keys"): the person's Theme and Language (each
// a menu page of the choices their rows in the person's settings offer, the current one checked, a pick writing the
// preference), the way to the person's own settings (`MeModalRoute`, opened over the page shown), Home, Sign out (the
// one at the foot of the person's settings), and Switch app: a menu page of the apps the page offers (every listed
// app, in plugin order, by its title and icon), a pick moving to the shown page's target in that app, or home in it
// where the page shows none (where the corner button's entries go). None has default keys: each is a press of the menu's
// key away. All of them act on the page, not on a view, so they are handled at the page level, where they run from
// every app that shows the chrome: the first five in the chrome's page hold (`ChromeCommandsHold`), Switch app by the
// frame (`PageCommands`), which knows the page it shows. Your settings and Sign out only for a signed-in person, as the
// account offers them, and Sign out not where the page's host keeps its sign-in (`useSignOutOffered`). A menu page draws inside the menu, not where its handler is mounted, so whatever a page needs
// from its handler's place (the shown page) it gets as props. Sign out and a page's pick answer their call's promise,
// so a refusal is said in the base's failure notice: the menu that picked it has closed by then. The owner's plugin
// commands are `plugins-commands.tsx`'s; Copy link and Share… are the things plugin's, handled by each hosted view with
// its target.

import { type FacetSelf, Translations, type ViewId } from "@earendil-works/pi-roam/v1";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import {
	Apps,
	AppsIcon,
	AutoAwesomeIcon,
	CheckIcon,
	type Command,
	type CommandResult,
	command,
	HomeIcon,
	homePath,
	LogoutIcon,
	navigate,
	PersonIcon,
	PublicIcon,
	useAction,
	useCommand,
	useLinks,
	useMe,
	useMessages,
	useMessageText,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import { CommandGroup, CommandItem, useCommandMenuQuery } from "@earendil-works/pi-roam/v1/web/commands";
import { openModalRoute, type PageShown } from "@earendil-works/pi-roam/v1/web/kit";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { type ComponentType, useMemo } from "react";
import { MeModalRoute } from "./contract.web.ts";
import { offeredLanguages } from "./language.tsx";
import { Language } from "./language-preference.ts";
import { messages } from "./messages.ts";
import { chromePlugin } from "./plugin.ts";
import { Theme } from "./preferences.ts";
import { signingOut, useSignOutOffered } from "./sign-out.ts";
import { THEMES } from "./theme.tsx";

/** Theme: a menu page of System, Light and Dark; a pick writes the person's Theme. */
export const ChangeTheme: Command = {
	id: chromePlugin.id("theme"),
	title: messages.message("theme"),
	icon: AutoAwesomeIcon,
};

/** Language: a menu page of the browser's language and each offered one; a pick writes the person's Language. */
export const ChangeLanguage: Command = {
	id: chromePlugin.id("language"),
	title: messages.message("language"),
	icon: PublicIcon,
};

/** Your settings: opens the person's own modal route (`MeModalRoute`) over the page shown. */
export const OpenMe: Command = { id: chromePlugin.id("me"), title: messages.message("openMe"), icon: PersonIcon };

/** Home: goes to the install's home, no app named. */
export const GoHome: Command = { id: chromePlugin.id("home"), title: messages.message("home"), icon: HomeIcon };

/** Sign out: the one at the foot of the person's settings. */
export const SignOut: Command = {
	id: chromePlugin.id("sign-out"),
	title: messages.message("signOut"),
	icon: LogoutIcon,
};

/** Switch app…: a menu page of the listed apps; a pick moves to the shown target in that app. */
export const SwitchApp: Command = {
	id: chromePlugin.id("switch-app"),
	title: messages.message("switchApp"),
	icon: AppsIcon,
};

/** Declares the chrome's commands (see the file's head) from its web facet. */
export function chromeCommands(self: FacetSelf): void {
	for (const each of [ChangeTheme, ChangeLanguage, OpenMe, GoHome, SignOut, SwitchApp]) command(self, each);
}

/** The page hold: the handlers of the commands that need nothing of the page shown, for the page's life. */
export function ChromeCommandsHold() {
	const me = useMe();
	// Sign out's call: the page hold's, so it runs on after the menu that picked it closed.
	const action = useAction();
	const person = me?.kind === "person";
	const offered = useSignOutOffered();
	useCommand(ChangeTheme, () => ({ page: <ThemePage /> }));
	useCommand(ChangeLanguage, () => ({ page: <LanguagePage /> }));
	useCommand(GoHome, () => navigate(homePath([])));
	useCommand(OpenMe, person ? () => openModalRoute(MeModalRoute) : undefined);
	useCommand(SignOut, person && offered ? () => action.run(signingOut) : undefined);
	return null;
}

/** The commands the frame handles for the page it shows: Switch app (the shown target's). */
export function PageCommands({ page }: { readonly page: PageShown }) {
	const target = page.kind === "app" || page.kind === "target" ? page.target : undefined;
	useCommand(SwitchApp, () => ({ page: <AppsPage target={target} /> }));
	return null;
}

/** One choice on a page: its value, its words and its icon. */
type Choice<V extends string> = {
	readonly value: V;
	readonly label: string;
	readonly icon: ComponentType | undefined;
};

/** The choices whose words match the menu's query, in their order, under `title`; a pick runs `onPick` with it. */
function Choices<V extends string>(props: {
	readonly title: "theme" | "language" | "apps";
	readonly choices: readonly Choice<V>[];
	readonly onPick: (value: V) => CommandResult;
}) {
	const query = useCommandMenuQuery();
	return (
		<CommandGroup title={messages.message(props.title)}>
			{props.choices
				.filter((choice) => rankLabel(query, choice.label) > 0)
				.map((choice) => (
					<CommandItem
						icon={choice.icon}
						key={choice.value}
						onPick={() => props.onPick(choice.value)}
						title={choice.label}
					/>
				))}
		</CommandGroup>
	);
}

/** The theme's choices (`ThemePicker`'s), the current one checked; a pick writes the person's Theme. */
function ThemePage() {
	const [theme, set] = usePreference(Theme);
	const { t } = useMessages(messages);
	const action = useAction();
	const choices = THEMES.map((value) => ({ value, label: t(value), icon: value === theme ? CheckIcon : undefined }));
	return <Choices choices={choices} onPick={(value) => action.run((ctx) => set(value, ctx))} title="theme" />;
}

/**
 * The languages (`LanguagePicker`'s: the browser's, then each one a catalog offers, in its own words), the current one
 * checked; a pick writes the person's Language (the browser's: none).
 */
function LanguagePage() {
	const [language, set] = usePreference(Language);
	const { t } = useMessages(messages);
	const action = useAction();
	const locales = useRegistry(Translations)?.locales ?? NO_LOCALES;
	const offered = useMemo(() => offeredLanguages(locales), [locales]);
	const choices = [
		{ value: "", label: t("browserLanguage"), icon: language === null ? CheckIcon : undefined },
		...offered.map(({ value, label }) => ({ value, label, icon: value === language ? CheckIcon : undefined })),
	];
	return (
		<Choices choices={choices} onPick={(value) => action.run((ctx) => set(value || null, ctx))} title="language" />
	);
}

/** No catalog's languages. */
const NO_LOCALES: readonly string[] = [];

/**
 * The listed apps (in plugin order, by its title and icon); a pick moves to `target` in that app, or home in it where
 * the page shows none.
 */
function AppsPage({ target }: { readonly target: PageTarget }) {
	const apps = useRegistry(Apps);
	const links = useLinks();
	const text = useMessageText();
	const choices = useMemo(() => {
		const listed: Choice<ViewId>[] = [];
		for (const { value: app } of apps?.byId.values() ?? [])
			if (app.listed) listed.push({ value: app.id, label: text(app.title), icon: app.icon });
		return listed;
	}, [apps, text]);
	const go = (app: ViewId) => {
		if (target === undefined) navigate(homePath([], app));
		else links.open(target, { kind: "app", app });
	};
	return <Choices choices={choices} onPick={go} title="apps" />;
}

/** The target a shown page shows: none at home, at an unknown path, loading or nowhere. */
type PageTarget = Extract<PageShown, { readonly kind: "target" }>["target"] | undefined;
