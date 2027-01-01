// The menu that takes the account's place in a phone bar shared with the host (`TitleBarViewProps.account` there): Home,
// the person's profile and the drawing app's own row. Its drawer is a sheet: Back dismisses it, a destination takes its
// entry.

import { Drawer, IconButton } from "@earendil-works/elanor-react";
import {
	ChoiceRow,
	HomeIcon,
	homePath,
	MenuIcon,
	PersonIcon,
	RowList,
	useLinkHref,
	useMessages,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { CommandScopeProvider, useModalRouteHref, useOverlayCommandScope } from "@earendil-works/pi-roam/v1/web/kit";
import { MeModalRoute, type PhoneNavigation } from "./contract.web.ts";
import { meRoute } from "./me-route.ts";
import { messages } from "./messages.ts";
import styles from "./top-bar.module.css";

/** Home, the person's profile, and the drawing app's own row, on the right at every writing direction. */
export function PhoneMenu({ navigation }: { readonly navigation: PhoneNavigation | undefined }) {
	const { t } = useMessages(messages);
	const href = useLinkHref();
	const modal = useModalRouteHref();
	const sheet = useSheet();
	const scope = useOverlayCommandScope();
	const notice = navigation?.notice;
	return (
		<Drawer.Root
			swipeDirection="right"
			open={sheet.isOpen("menu")}
			onOpenChange={(open) => (open ? sheet.open("menu") : sheet.close())}
		>
			<Drawer.Trigger
				render={
					<IconButton
						density="default"
						hierarchy="tertiary"
						aria-label={notice === undefined ? t("menu") : `${t("menu")}, ${notice}`}
						data-phone-menu=""
					/>
				}
			>
				<MenuIcon />
				{notice ? <span className={styles.notice} aria-hidden="true" data-notice="" /> : null}
			</Drawer.Trigger>
			<Drawer.Portal>
				<Drawer.Backdrop className={styles.belowBar} />
				<Drawer.Viewport className={styles.belowBar}>
					<Drawer.Popup aria-label={t("menu")} className={styles.drawer} data-phone-navigation="" ref={scope.ref}>
						<CommandScopeProvider scope={scope}>
							<RowList>
								<ChoiceRow
									Icon={HomeIcon}
									href={href(homePath([]))}
									name={t("home")}
									data={{ "data-switcher-home": "" }}
								/>
								<ChoiceRow
									Icon={PersonIcon}
									href={modal(MeModalRoute, meRoute.format({ kind: "profile" }))}
									name={t("profile")}
									data={{ "data-account": "" }}
								/>
								{navigation?.row}
							</RowList>
						</CommandScopeProvider>
					</Drawer.Popup>
				</Drawer.Viewport>
			</Drawer.Portal>
		</Drawer.Root>
	);
}
