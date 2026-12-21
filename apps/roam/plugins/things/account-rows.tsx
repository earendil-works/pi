// The reader's own account as rows: Profile (their name at its end) and Preferences, each a link to the chrome's modal
// route of the person's own at that section, over the page shown. The modal route is the one place a person edits
// themself; Pi's Settings face (its You group) and the person's own page lead there with these rows, so "settings"
// found anywhere reaches it in one press. Sign-ins are not among them: the person's own page adds its row after them.

import { PersonIcon, RowList, SettingsIcon, useMe, useMessages, ValueRow } from "@earendil-works/pi-roam/v1/web";
import { MeModalRoute, type MeSection, meRoute } from "@earendil-works/pi-roam/v1/web/chrome";
import { useModalRouteHref } from "@earendil-works/pi-roam/v1/web/kit";
import type { ReactNode } from "react";
import { page } from "./page-messages.ts";

/** The reader's account rows, then `children` in the same list; nothing for a reader who is no person. */
export function AccountRows({ children }: { readonly children?: ReactNode }) {
	const { t } = useMessages(page);
	const href = useModalRouteHref();
	const me = useMe();
	if (me?.kind !== "person") return null;
	return (
		<RowList data={{ "data-things-account": "" }}>
			<ValueRow
				data={{ "data-things-account-row": "profile" }}
				href={href(MeModalRoute, meRoute.format(PROFILE))}
				Icon={PersonIcon}
				label={t("profile")}
				value={me.name}
			/>
			<ValueRow
				data={{ "data-things-account-row": "preferences" }}
				href={href(MeModalRoute, meRoute.format(PREFERENCES))}
				Icon={SettingsIcon}
				label={t("preferences")}
			/>
			{children}
		</RowList>
	);
}

/** The sections the rows open. */
const PROFILE: MeSection = { kind: "profile" };
const PREFERENCES: MeSection = { kind: "preferences" };
