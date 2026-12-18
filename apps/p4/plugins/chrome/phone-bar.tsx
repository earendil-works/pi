// The phone bar's end: the same statuses as on desktop, then the account. In a bar shared with the host, a menu
// replaces the account. Its drawer is a sheet: Back dismisses it, a destination takes its entry.

import { Drawer, IconButton } from "@earendil-works/elanor-react";
import type { PluginsStatus } from "@earendil-works/p4/v1/control";
import {
	ChoiceRow,
	CloseIcon,
	HomeIcon,
	homePath,
	MenuIcon,
	PersonIcon,
	RowList,
	useLinkHref,
	useMessages,
	useSheet,
} from "@earendil-works/p4/v1/web";
import { CommandScopeProvider, useModalRouteHref, useOverlayCommandScope } from "@earendil-works/p4/v1/web/kit";
import { PhoneBarAccount } from "./account.tsx";
import { ConnectionStatus } from "./connection.tsx";
import { MeModalRoute, meRoute, type PhoneNavigation } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { PluginsChip } from "./plugins-chip.tsx";
import { useTitleBar } from "./title-bar.tsx";
import styles from "./top-bar.module.css";

/** The phone's own end items: the two statuses, then the account or the shared bar's menu. */
export function PhoneBarActions({ chip }: { readonly chip: PluginsStatus }) {
	const { left, setSpan, navigation } = useTitleBar();
	return (
		<>
			<div className={styles.statuses}>
				{chip.kind === "none" ? null : <PluginsChip compact state={chip} />}
				<ConnectionStatus />
			</div>
			{left === null ? (
				<PhoneBarAccount />
			) : (
				<div className={styles.span} ref={setSpan}>
					<PhoneMenu navigation={navigation} />
				</div>
			)}
		</>
	);
}

/** Home, the person's profile, and the drawing app's own row, on the right at every writing direction. */
function PhoneMenu({ navigation }: { readonly navigation: PhoneNavigation | undefined }) {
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
					<Drawer.Popup className={styles.drawer} data-phone-navigation="" ref={scope.ref}>
						<CommandScopeProvider scope={scope}>
							<div className={styles.head}>
								<Drawer.Title>{t("menu")}</Drawer.Title>
								<Drawer.Close render={<IconButton aria-label={t("close")} density="default" />}>
									<CloseIcon />
								</Drawer.Close>
							</div>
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
