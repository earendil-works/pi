// The reader's own account as rows: Profile (their name at its end), Preferences, Pi on the device they hold (Add to home
// screen on a phone, Open Pi as an app on a computer, where that can be offered: `useDeviceWay`), Sign in another device
// and Sign-ins, each a link to the chrome's modal route of the person's own at that section, over the page shown. The
// modal route is the one place a person edits themself; Pi's Settings face (its You group) and the person's own page
// lead there with these rows, so "settings" found anywhere reaches it in one press.

import {
	AddToHomeScreenIcon,
	ComputerIcon,
	KeyIcon,
	LinkIcon,
	PersonIcon,
	RowList,
	SettingsIcon,
	useMe,
	useMessages,
	useRegistry,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import {
	isPhoneWay,
	MeAddress,
	MeModalRoute,
	type MeSection,
	ThisDeviceSection,
	useDeviceWay,
} from "@earendil-works/pi-roam/v1/web/chrome";
import { useModalRouteHref } from "@earendil-works/pi-roam/v1/web/kit";
import type { ComponentType } from "react";
import { page } from "./page-messages.ts";

/** The reader's account rows; nothing for a reader who is no person. */
export function AccountRows() {
	const { t } = useMessages(page);
	const href = useModalRouteHref();
	const me = useMe();
	const way = useDeviceWay();
	const address = useRegistry(MeAddress);
	if (me?.kind !== "person" || address === undefined) return null;
	const row = (section: MeSection, label: string, Icon: ComponentType, value?: string) => (
		<ValueRow
			data={{ "data-things-account-row": address.format(section)[0]! }}
			href={href(MeModalRoute, address.format(section))}
			Icon={Icon}
			label={label}
			{...(value === undefined ? {} : { value })}
		/>
	);
	return (
		<RowList data={{ "data-things-account": "" }}>
			{row({ kind: "profile" }, t("profile"), PersonIcon, me.name)}
			{row({ kind: "preferences" }, t("preferences"), SettingsIcon)}
			{way === undefined
				? null
				: isPhoneWay(way)
					? row(ThisDeviceSection, t("toHomeScreen"), AddToHomeScreenIcon)
					: row(ThisDeviceSection, t("asApp"), ComputerIcon)}
			{row({ kind: "another-device" }, t("anotherDevice"), LinkIcon)}
			{row({ kind: "sign-ins" }, t("signIns"), KeyIcon)}
		</RowList>
	);
}
