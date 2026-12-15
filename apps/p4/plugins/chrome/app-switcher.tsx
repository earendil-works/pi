// `AppSwitcher`: the chrome's one switcher, the same wherever it is drawn (the title bar, an app's drawer).
// The Pi mark is the one way Home. Everything it reads is a page-wide hold, so opening it fetches nothing.

import { IconButton, ProjectSwitcher } from "@earendil-works/elanor-react";
import {
	Apps,
	CheckIcon,
	homePath,
	PiMark,
	useLinkHref,
	useMessages,
	useMessageText,
	usePopup,
	useRegistry,
} from "@earendil-works/p4/v1/web";
import type { PageShown } from "@earendil-works/p4/v1/web/kit";
import { type ReactNode, useContext } from "react";
import styles from "./app-switcher.module.css";
import { messages } from "./messages.ts";
import { OwnBar, ShownPage } from "./shown-page.ts";
import { switcherLabel, useSwitcherEntries } from "./switcher.ts";

/** The switcher of the page the frame draws, among the chrome's own items (see the file's head). */
export function AppSwitcherPart() {
	const page = useContext(ShownPage);
	return page === undefined ? null : <Switcher page={page} />;
}

/**
 * The switcher an app places itself (`AppSwitcher`'s implementation): drawn only while the frame draws the app's items
 * (`OwnBar`), so an app that hid the chrome, or one whose view failed, shows none.
 */
export function PlacedSwitcher() {
	return useContext(OwnBar) === undefined ? null : <AppSwitcherPart />;
}

/** Home's address: the install's home, no app named. */
const HOME = homePath([]);

/** The switcher of `page`. */
function Switcher({ page }: { readonly page: PageShown }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const apps = useRegistry(Apps);
	const entries = useSwitcherEntries(page, apps);
	const current = switcherLabel(page, apps, { home: t("home"), apps: t("apps") }, text);
	const popup = usePopup();
	const href = useLinkHref();
	const drawing = page.kind === "app" ? page.app.id : undefined;
	return (
		<div className={styles.switcher} data-app-switcher="">
			<IconButton
				aria-label={t("home")}
				className={styles.home}
				data-switcher-pi=""
				hierarchy="tertiary"
				nativeButton={false}
				// biome-ignore lint/a11y/useAnchorContent: Elanor's IconButton renders the mark inside, named by its label.
				render={<a href={href(HOME)} />}
			>
				<PiMark size={22} />
			</IconButton>
			<ProjectSwitcher.Root {...popup}>
				<ProjectSwitcher.Trigger className={styles.trigger} data-switcher="">
					<span className={styles.label}>{current}</span>
				</ProjectSwitcher.Trigger>
				<ProjectSwitcher.Portal>
					<ProjectSwitcher.Positioner align="start" sideOffset={4}>
						<ProjectSwitcher.Popup data-switcher-popup="">
							{entries.map((entry) => (
								<SwitcherLink
									current={entry.app.id === drawing}
									data={{ "data-switcher-app": entry.app.id }}
									href={entry.href}
									icon={<entry.app.icon />}
									key={entry.app.id}
								>
									{text(entry.app.title)}
								</SwitcherLink>
							))}
						</ProjectSwitcher.Popup>
					</ProjectSwitcher.Positioner>
				</ProjectSwitcher.Portal>
			</ProjectSwitcher.Root>
		</div>
	);
}

/**
 * A menu entry that is a link at `href` (the owner's `useLinkHref()` of its path: under the host's link base in a frame
 * that gives one, so what Copy Link copies is what a Ctrl click opens), with its icon, ✓ while `current`: the base's
 * listener follows a plain pick on the page, any other click is the browser's.
 */
function SwitcherLink(props: {
	readonly href: string;
	readonly icon: ReactNode;
	readonly current: boolean;
	readonly data: Readonly<Record<string, string>>;
	readonly children: ReactNode;
}) {
	return (
		<ProjectSwitcher.LinkItem
			{...props.data}
			aria-current={props.current ? "page" : undefined}
			closeOnClick
			endAdornment={props.current ? <CheckIcon /> : undefined}
			href={props.href}
			icon={props.icon}
		>
			{props.children}
		</ProjectSwitcher.LinkItem>
	);
}
