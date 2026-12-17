// The Radius row of the person's own profile (`ProfileRows`, the preferences plugin's): shown only while they are
// linked to Radius (`MyRadiusLink`), its end a link to their account's settings at Radius, opened outside the page;
// "Linked" where the Pi knows no Radius shell of its gateway.

import { Link } from "@earendil-works/elanor-react";
import { ErrorLine, NotAvailable, useHeld, useMessages } from "@earendil-works/p4/v1/web";
import { ProfileValueRow } from "@earendil-works/p4/v1/web/preferences";
import { messages } from "./messages.ts";
import { MyRadiusLink } from "./own.ts";

/** What the row's hold reads: the link (its first answer carries it). */
const LINK = ["link"] as const;

/** The row's mark, for tests. */
const ROW = { "data-radius-profile": "" };

/** The person's Radius row: see the file's head. */
export function RadiusProfileRow() {
	const { t } = useMessages(messages);
	const hold = useHeld(MyRadiusLink, {}, LINK);
	switch (hold.kind) {
		case "loading":
			return null;
		case "unavailable":
			return <ProfileValueRow data={ROW} label={t("profileLabel")} value={<NotAvailable />} />;
		case "failed":
			return <ProfileValueRow data={ROW} label={t("profileLabel")} value={<ErrorLine text={hold.error} />} />;
		case "ready": {
			const { link } = hold.held.data;
			if (link.kind === "none") return null;
			return (
				<ProfileValueRow
					data={ROW}
					label={t("profileLabel")}
					value={
						link.account === null ? (
							t("profileLinked")
						) : (
							<Link data-radius-profile-account="" href={link.account} rel="noopener noreferrer" target="_blank">
								{t("profileAccount")}
							</Link>
						)
					}
				/>
			);
		}
	}
}
