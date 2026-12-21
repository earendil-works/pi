// The corner button: a whole-page view (`area: "page"`, no bar) keeps one button no view can hide, with Home.
// The frame mounts the menu or the phone's sheet by the viewport, so the sheet's history entry goes with the phone's
// button when the viewport widens (no sheet stays open unseen).

import { IconButton } from "@earendil-works/elanor-react";
import {
	Apps,
	CheckIcon,
	homePath,
	Menu,
	MenuIcon,
	PersonIcon,
	PiMark,
	ShapesIcon,
	useLinkHref,
	useMessages,
	useMessageText,
	usePopup,
	useRegistry,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { type PageShown, useModalRouteHref } from "@earendil-works/pi-roam/v1/web/kit";
import { MeModalRoute } from "./contract.web.ts";
import styles from "./corner-button.module.css";
import { messages } from "./messages.ts";
import { AppsSheet } from "./page-sheets.tsx";
import { PLUGINS_PAGE, useOwner } from "./plugins-chip.tsx";
import { useSwitcherEntries } from "./switcher.ts";

/**
 * The corner button on a phone: it opens the apps sheet (Home, the apps, the person's own modal route, an owner's
 * Plugins).
 */
export function PhoneCorner({ page }: { readonly page: PageShown }) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	return (
		<>
			<div className={styles.corner}>
				<IconButton
					aria-label={t("menu")}
					className={styles.touch}
					data-corner-button="phone"
					hierarchy="secondary"
					onClick={() => sheet.open("apps")}
				>
					<MenuIcon />
				</IconButton>
			</div>
			{sheet.isOpen("apps") ? <AppsSheet page={page} sheet={sheet} /> : null}
		</>
	);
}

/**
 * The corner button on a wide viewport: a menu of Home, the apps (the drawing one ✓), the person's own modal route over
 * the page shown and an owner's Plugins (the Plugins page is no listed app).
 */
export function DesktopCorner({ page }: { readonly page: PageShown }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const entries = useSwitcherEntries(page, useRegistry(Apps));
	const href = useLinkHref();
	const modalRouteHref = useModalRouteHref();
	const popup = usePopup();
	const drawing = page.kind === "app" ? page.app.id : undefined;
	const owner = useOwner();
	return (
		<div className={styles.corner}>
			<Menu.Root popup={popup}>
				<Menu.Trigger
					data-corner-button="desktop"
					render={<IconButton aria-label={t("menu")} hierarchy="secondary" />}
				>
					<MenuIcon />
				</Menu.Trigger>
				<Menu.Portal>
					<Menu.Positioner align="end" sideOffset={4}>
						<Menu.Popup data-corner-popup="">
							<Menu.Group>
								<Menu.LinkItem
									closeOnClick
									data-switcher-home=""
									href={href(homePath([]))}
									icon={<PiMark size={16} />}
								>
									{t("home")}
								</Menu.LinkItem>
								{entries.map((entry) => (
									<Menu.LinkItem
										aria-current={entry.app.id === drawing ? "page" : undefined}
										closeOnClick
										data-switcher-app={entry.app.id}
										endAdornment={entry.app.id === drawing ? <CheckIcon /> : undefined}
										href={entry.href}
										icon={<entry.app.icon />}
										key={entry.app.id}
									>
										{text(entry.app.title)}
									</Menu.LinkItem>
								))}
							</Menu.Group>
							<Menu.Separator />
							<Menu.LinkItem
								closeOnClick
								data-account-me=""
								href={modalRouteHref(MeModalRoute)}
								icon={<PersonIcon />}
							>
								{t("me")}
							</Menu.LinkItem>
							{owner ? (
								<Menu.LinkItem
									closeOnClick
									data-corner-plugins=""
									href={href(PLUGINS_PAGE)}
									icon={<ShapesIcon />}
								>
									{t("plugins")}
								</Menu.LinkItem>
							) : null}
						</Menu.Popup>
					</Menu.Positioner>
				</Menu.Portal>
			</Menu.Root>
		</div>
	);
}
