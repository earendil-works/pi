// The corner button (decision 64): a view that takes the whole page (`area: "page"`) keeps one button no view can
// hide, with Home (no π is drawn there), the app switcher's apps and the account's entries: a menu on a wide viewport
// (`DesktopCorner`, Home and the apps its link items: Ctrl or middle click opens them elsewhere, Copy link copies them),
// the apps sheet on a phone (`PhoneCorner`). The frame mounts one of the two by the viewport, so the sheet's history
// entry goes with the phone's button when the viewport widens (no sheet stays open unseen). A failed Sign out shows
// under Sign out, in the menu on a wide viewport (it stays open), in the sheet on a phone.

import { IconButton, Menu } from "@earendil-works/elanor-react";
import {
	Apps,
	CheckIcon,
	homePath,
	MenuIcon,
	PiMark,
	useAction,
	useLinkHref,
	useMessages,
	useMessageText,
	usePopup,
	useRegistry,
	useSheet,
} from "@earendil-works/p4/v1/web";
import type { PageShown } from "@earendil-works/p4/v1/web/kit";
import { AccountItems } from "./account-menu.tsx";
import styles from "./corner-button.module.css";
import { messages } from "./messages.ts";
import { AppsSheet } from "./page-sheets.tsx";
import { useSwitcherEntries } from "./switcher.ts";

/** The corner button on a phone: it opens the apps sheet (Home, the apps, the account's entries). */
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

/** The corner button on a wide viewport: a menu of Home, the apps (the drawing one ✓) and the account's entries. */
export function DesktopCorner({ page }: { readonly page: PageShown }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const entries = useSwitcherEntries(page, useRegistry(Apps));
	const href = useLinkHref();
	const action = useAction();
	const popup = usePopup();
	const drawing = page.kind === "app" ? page.app.id : undefined;
	return (
		<div className={styles.corner}>
			<Menu.Root {...popup}>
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
							<AccountItems action={action} />
						</Menu.Popup>
					</Menu.Positioner>
				</Menu.Portal>
			</Menu.Root>
		</div>
	);
}
