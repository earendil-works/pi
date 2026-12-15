// The reader's own account as rows: Profile (their name at its end), Preferences and Sign-ins, each a link to the
// chrome's modal route of the person's own at that section, over the page shown. The modal route is the one place a
// person edits themself; Pi's Settings face (its You group) and the person's own page lead there with these rows, so
// "settings" found anywhere reaches it in one press.

import { KeyIcon, PersonIcon, RowList, SettingsIcon, useMe, useMessages, ValueRow } from "@earendil-works/p4/v1/web";
import { MeModalRoute, type MeSection, meRoute } from "@earendil-works/p4/v1/web/chrome";
import { useModalRouteHref } from "@earendil-works/p4/v1/web/kit";
import { page } from "./page-messages.ts";

/** The reader's account rows (see the file's head); nothing for a reader who is no person. */
export function AccountRows() {
	const { t } = useMessages(page);
	const href = useModalRouteHref();
	const me = useMe();
	if (me?.kind !== "person") return null;
	const link = (section: MeSection) => href(MeModalRoute, meRoute.format(section));
	return (
		<RowList data={{ "data-things-account": "" }}>
			<ValueRow
				data={{ "data-things-account-row": "profile" }}
				href={link(PROFILE)}
				Icon={PersonIcon}
				label={t("profile")}
				value={me.name}
			/>
			<ValueRow
				data={{ "data-things-account-row": "preferences" }}
				href={link(PREFERENCES)}
				Icon={SettingsIcon}
				label={t("preferences")}
			/>
			<ValueRow
				data={{ "data-things-account-row": "sign-ins" }}
				href={link(SIGN_INS)}
				Icon={KeyIcon}
				label={t("signIns")}
			/>
		</RowList>
	);
}

/** The sections the rows open. */
const PROFILE = { kind: "profile" } as const;
const PREFERENCES = { kind: "preferences" } as const;
const SIGN_INS = { kind: "sign-ins" } as const;
