// The account menu (target §21 "The chrome"): who is signed in, their own page (`/me`), for an owner Admin (Super
// Admin, `p4.admin.app`, which no switcher or tile lists, at home: `/?app=p4.admin.app`, while it is registered) and
// Sign out: only what is about the person (Pi's settings are reached as any place's; the start app is Pi's settings'
// own). Signing out ends the page's sign-in on the server and loads the page signed out (`signingOut`); a failure (the
// server down or refusing) shows in the menu under Sign out, the page stays signed in and Sign out stays offered. A
// wide viewport's: its trigger the person's name, at most a sidebar's width and truncating when the bar is short of
// room (a phone has the account sheet, `page-sheets.tsx`). `AccountItems` are its entries, which the corner button's
// menu shows too.

import { Button, Menu } from "@earendil-works/elanor-react";
import { AdminApp } from "@earendil-works/p4/v1";
import {
	AccountTreeIcon,
	type Action,
	Apps,
	homePath,
	KeyboardArrowDownIcon,
	LogoutIcon,
	navigate,
	PersonIcon,
	useAction,
	useMe,
	useMessages,
	usePopup,
	useRegistry,
} from "@earendil-works/p4/v1/web";
import styles from "./account-menu.module.css";
import { ErrorLine } from "./error-line.tsx";
import { messages } from "./messages.ts";
import { signingOut } from "./sign-out.ts";

/** The account menu of a wide viewport's bar: the person's name. */
export function AccountMenu() {
	const { t } = useMessages(messages);
	const me = useMe();
	const action = useAction();
	const popup = usePopup();
	if (me?.kind !== "person") return null;
	return (
		<Menu.Root {...popup}>
			<Menu.Trigger
				data-account-menu=""
				render={
					<Button
						className={styles.trigger}
						density="compact"
						hierarchy="tertiary"
						iconEnd={<KeyboardArrowDownIcon />}
					/>
				}
			>
				<span className={styles.name}>{me.name}</span>
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup data-account-popup="">
						<Menu.Group>
							<Menu.GroupLabel>{t("signedInAs", me.name)}</Menu.GroupLabel>
						</Menu.Group>
						<AccountItems action={action} />
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/**
 * The account's entries in a menu: the person's own page, Admin for an owner (`useAdminPath`), and Sign out through
 * `action`. Sign out leaves the menu open
 * (a success loads the page anew), so its failure shows under it, whole, with Sign out beside it to try again;
 * reopened, the menu still shows it.
 */
export function AccountItems({ action }: { readonly action: Action }) {
	const { t } = useMessages(messages);
	const admin = useAdminPath();
	return (
		<>
			<Menu.Item data-account-me="" icon={<PersonIcon />} onClick={() => navigate("/me")}>
				{t("me")}
			</Menu.Item>
			{admin === undefined ? null : (
				<Menu.Item data-account-admin="" icon={<AccountTreeIcon />} onClick={() => navigate(admin)}>
					{t("admin")}
				</Menu.Item>
			)}
			<Menu.Item
				closeOnClick={false}
				data-account-sign-out=""
				disabled={action.pending}
				icon={<LogoutIcon />}
				onClick={() => action.run(signingOut)}
			>
				{t("signOut")}
			</Menu.Item>
			<ErrorLine text={action.error} />
		</>
	);
}

/**
 * The address of Super Admin at home (the Plugins chip's form: `/?app=p4.admin.app`) for an owner while the app is
 * registered; none for anyone else (the chrome can't import another plugin's files: it names the app by its id).
 */
export function useAdminPath(): string | undefined {
	const me = useMe();
	const registered = useRegistry(Apps)?.byId.has(AdminApp) === true;
	return me?.kind === "person" && me.owner && registered ? ADMIN : undefined;
}

const ADMIN = homePath([], { kind: "app", app: AdminApp });
