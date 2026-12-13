// The account menu (target §21 "The chrome"): who is signed in, their own page (`/me`) and Sign out: only what is
// about the person (Pi's settings are reached as any place's; the start app is Pi's settings' own). Signing out ends
// the page's sign-in on the server and loads the page signed out (`signingOut`); a failure (the server down or
// refusing) shows in the menu under Sign out, the page stays signed in and Sign out stays offered. A wide viewport's
// bar: its trigger the person's name, at most a sidebar's width and truncating when the bar is short of room (a phone
// has the account sheet, `page-sheets.tsx`). `Account` (`AccountPart`) is the person for an app that places the
// account itself (the coding app's rail foot): their initial and name, the menu opening upward on a desktop, the
// account sheet on a phone; compact (a collapsed sidebar's) the initial alone, the same button named by the name, which
// a tooltip shows (`CompactTip`).
// `AccountItems` are the menu's entries, which the corner button's menu shows too.

import { Button, Menu } from "@earendil-works/elanor-react";
import {
	type Action,
	ErrorLine,
	KeyboardArrowDownIcon,
	LogoutIcon,
	PersonIcon,
	type Sheet,
	useAction,
	useLinkHref,
	useMe,
	useMessages,
	useNarrowViewport,
	usePopup,
	useSheet,
} from "@earendil-works/p4/v1/web";
import type { ReactElement, ReactNode } from "react";
import styles from "./account-menu.module.css";
import { CompactTip } from "./compact-tip.tsx";
import { type ChromeVariant, PersonInitial } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { AccountSheet } from "./page-sheets.tsx";
import { usePluginsChip } from "./plugins-chip.tsx";
import { signingOut } from "./sign-out.ts";

/** The account menu of a wide viewport's bar: the person's name. */
export function AccountMenu() {
	const me = useMe();
	if (me?.kind !== "person") return null;
	return (
		<AccountPopup
			name={me.name}
			side="bottom"
			variant="default"
			trigger={
				<Button
					className={styles.trigger}
					density="compact"
					hierarchy="tertiary"
					iconEnd={<KeyboardArrowDownIcon />}
				/>
			}
		>
			<span className={styles.name}>{me.name}</span>
		</AccountPopup>
	);
}

/**
 * `Account` (the token is the chrome's contract's, `/v1/web/chrome`): the person's initial and name, opening on a
 * desktop the account menu (upward: it sits at the foot of an app's rail), on a phone the account sheet with its status
 * lines; compact, the initial alone, the button named by the name.
 */
export function AccountPart({ variant = "default" }: { readonly variant?: ChromeVariant }) {
	const me = useMe();
	const narrow = useNarrowViewport();
	if (me?.kind !== "person") return null;
	const compact = variant === "compact";
	const label = compact ? me.name : undefined;
	const className = compact ? `${styles.person} ${styles.compact}` : styles.person;
	const person = (
		<>
			<PersonInitial name={me.name} />
			{compact ? null : <span className={styles.name}>{me.name}</span>}
		</>
	);
	if (narrow)
		return (
			<PhoneAccount className={className} label={label}>
				{person}
			</PhoneAccount>
		);
	return (
		<AccountPopup
			name={me.name}
			side="top"
			trigger={<button aria-label={label} className={className} type="button" />}
			variant={variant}
		>
			{person}
		</AccountPopup>
	);
}

/** A phone's `Account`: `children` the button opening the account sheet (a history entry), named `label` if given. */
function PhoneAccount({
	className,
	label,
	children,
}: {
	readonly className: string;
	readonly label: string | undefined;
	readonly children: ReactNode;
}) {
	const sheet = useSheet();
	return (
		<>
			<button
				aria-label={label}
				className={className}
				data-account-menu=""
				onClick={() => sheet.open("account")}
				type="button"
			>
				{children}
			</button>
			{sheet.isOpen("account") ? <OpenAccountSheet sheet={sheet} /> : null}
		</>
	);
}

/** The account sheet while open: only then does it read the plugins' state its rows say (a drawer kept mounted reads none). */
function OpenAccountSheet({ sheet }: { readonly sheet: Sheet }) {
	return <AccountSheet chip={usePluginsChip()} sheet={sheet} />;
}

/**
 * The account menu: `trigger` drawn with `children`, its popup on `side` of it: who is signed in, then its entries;
 * compact, the trigger named by `name` in a tooltip too.
 */
function AccountPopup({
	name,
	side,
	variant,
	trigger,
	children,
}: {
	readonly name: string;
	readonly side: "top" | "bottom";
	readonly variant: ChromeVariant;
	readonly trigger: ReactElement;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const popup = usePopup();
	return (
		<Menu.Root {...popup}>
			<CompactTip label={name} shown={variant === "compact"}>
				<Menu.Trigger data-account-menu="" render={trigger}>
					{children}
				</Menu.Trigger>
			</CompactTip>
			<Menu.Portal>
				<Menu.Positioner align={side === "top" ? "start" : "end"} side={side} sideOffset={4}>
					<Menu.Popup data-account-popup="">
						<Menu.Group>
							<Menu.GroupLabel>{t("signedInAs", name)}</Menu.GroupLabel>
						</Menu.Group>
						<AccountItems action={action} />
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/**
 * The account's entries in a menu: the person's own page (a link item) and Sign out through `action`. Sign out leaves the menu open
 * (a success loads the page anew), so its failure shows under it, whole, with Sign out beside it to try again;
 * reopened, the menu still shows it.
 */
export function AccountItems({ action }: { readonly action: Action }) {
	const { t } = useMessages(messages);
	const href = useLinkHref();
	return (
		<>
			<Menu.LinkItem closeOnClick data-account-me="" href={href("/me")} icon={<PersonIcon />}>
				{t("me")}
			</Menu.LinkItem>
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
