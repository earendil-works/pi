// The account (target §21 "The chrome"): the person signed in, a link to their own modal route (`MeModalRoute`) over
// the page shown, where their profile, preferences, sign-ins and Sign out are. One link at both widths, at the end of
// the bar of every app, named by the person's name and what it opens.

import { ButtonLink } from "@earendil-works/elanor-react";
import { PersonIcon, useMe, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useModalRouteHref } from "@earendil-works/pi-roam/v1/web/kit";
import { useMemo } from "react";
import styles from "./account.module.css";
import { MeModalRoute, PersonInitial } from "./contract.web.ts";
import { messages } from "./messages.ts";
import touch from "./top-bar.module.css";

/** The account in a wide viewport's bar: the person's name. */
export function BarAccount() {
	const account = useAccount();
	if (account === undefined) return null;
	return (
		<ButtonLink
			aria-label={account.label}
			className={styles.trigger}
			data-account=""
			density="compact"
			hierarchy="tertiary"
			href={account.href}
		>
			<span className={styles.name}>{account.name}</span>
		</ButtonLink>
	);
}

/** The phone account link names the person; the initial or icon is decorative. */
export function PhoneBarAccount({ mark }: { readonly mark: "initial" | "icon" }) {
	const account = useAccount();
	if (account === undefined) return null;
	return (
		<ButtonLink
			aria-label={account.label}
			className={touch.touch}
			data-account=""
			hierarchy="tertiary"
			href={account.href}
			iconStart={mark === "icon" ? <PersonIcon /> : undefined}
		>
			{mark === "initial" ? <PersonInitial name={account.name} size="small" /> : null}
		</ButtonLink>
	);
}

/**
 * The person signed in (`undefined` while no one is): their name, the address of their modal route over the page shown
 * and the account's accessible name (their name first, as it shows, then what it opens).
 */
function useAccount(): { readonly name: string; readonly label: string; readonly href: string } | undefined {
	const me = useMe();
	const { t } = useMessages(messages);
	const href = useModalRouteHref();
	const name = me?.kind === "person" ? me.name : undefined;
	return useMemo(
		() => (name === undefined ? undefined : { name, label: t("account", name), href: href(MeModalRoute) }),
		[name, t, href],
	);
}
