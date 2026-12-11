// `AppSwitcher` (the token is the chrome's contract's, `/v1/web/chrome`): the chrome's one switcher, the same wherever
// it is drawn (the chrome's bar, an app's drawer): π, a link Home (the Pi mark, named "Home": the one way Home), then
// Elanor's project switcher as the app switcher (`switcher.ts`): its trigger the app drawing the page with ▾, its menu
// only the apps, every listed one with its icon, in plugin order, each a link to its destination, the drawing one ✓. It
// draws the page the chrome's frame draws (`ShownPage`); nothing outside it. An app places it in its own bar
// (`PlacedSwitcher`), drawn only while the frame draws that bar (`OwnBar`); in a collapsed sidebar compact (π over the
// drawing app's icon, which still opens the menu), the same controls kept mounted so a focus on them stays, each named
// in a tooltip (`CompactTip`). Everything it reads is a page-wide hold, so opening it fetches nothing.

import { IconButton, ProjectSwitcher } from "@earendil-works/elanor-react";
import {
	CheckIcon,
	homePath,
	type PageShown,
	PiMark,
	useLinkHref,
	useMessages,
	useMessageText,
	usePopup,
} from "@earendil-works/p4/v1/web";
import { type ReactNode, useContext } from "react";
import styles from "./app-switcher.module.css";
import { CompactTip } from "./compact-tip.tsx";
import type { ChromeVariant } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { OwnBar, ShownPage } from "./shown-page.ts";
import { useSwitcher } from "./switcher.ts";

/** The switcher of the page the frame draws, in the chrome's own bars (see the file's head). */
export function AppSwitcherPart({ variant = "default" }: { readonly variant?: ChromeVariant }) {
	const page = useContext(ShownPage);
	return page === undefined ? null : <Switcher page={page} variant={variant} />;
}

/**
 * The switcher an app places in its own bar (`AppSwitcher`'s implementation): drawn only while the frame draws that
 * bar (`OwnBar`), so an app that hid the chrome, or one whose view failed under the chrome's bar, shows none.
 */
export function PlacedSwitcher({ variant }: { readonly variant?: ChromeVariant }) {
	return useContext(OwnBar) === undefined ? null : <AppSwitcherPart variant={variant} />;
}

/** Home's address: the install's home, no app named. */
const HOME = homePath([]);

/** The switcher of `page`; compact, π over the drawing app's icon, each named in a tooltip. */
function Switcher({ page, variant }: { readonly page: PageShown; readonly variant: ChromeVariant }) {
	const { t } = useMessages(messages);
	const switcher = useSwitcher(page);
	const text = useMessageText();
	const popup = usePopup();
	const href = useLinkHref();
	const drawing = page.kind === "app" ? page.app.app : undefined;
	// Compact, the trigger shows the drawing app's icon (its title in the tooltip and as its name); a page no app draws
	// has no icon, and keeps its words.
	const Icon = variant === "compact" && page.kind === "app" ? page.app.Icon : undefined;
	return (
		<div
			className={variant === "compact" ? `${styles.switcher} ${styles.compact}` : styles.switcher}
			data-app-switcher=""
		>
			<CompactTip label={t("home")} shown={variant === "compact"}>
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
			</CompactTip>
			<ProjectSwitcher.Root {...popup}>
				<CompactTip label={switcher.current} shown={Icon !== undefined}>
					<ProjectSwitcher.Trigger
						aria-label={Icon === undefined ? undefined : switcher.current}
						className={styles.trigger}
						data-switcher=""
						indicator={Icon === undefined ? undefined : null}
					>
						{Icon === undefined ? <span className={styles.label}>{switcher.current}</span> : <Icon />}
					</ProjectSwitcher.Trigger>
				</CompactTip>
				<ProjectSwitcher.Portal>
					<ProjectSwitcher.Positioner align="start" sideOffset={4}>
						<ProjectSwitcher.Popup data-switcher-popup="">
							{switcher.entries.map((entry) => (
								<SwitcherLink
									current={entry.app.app === drawing}
									data={{ "data-switcher-app": entry.app.app }}
									href={href(entry.path)}
									icon={<entry.app.Icon />}
									key={entry.app.app}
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
