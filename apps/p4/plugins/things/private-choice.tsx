// A make form's Private choice (`PrivateChoice`'s component, target §8 "A private make", §18): one switch row,
// "Private", with what it means under it, in the form's row list. A private make is one commit (no row from above
// ever sees what it made), so the choice is made at the make, never switched after; the session's, a project's and a
// plain workspace's make forms draw it.

import { useMessages } from "@earendil-works/p4/v1/web";
import { page } from "./page-messages.ts";
import { SwitchRow } from "./rows.tsx";

/** The Private switch row, `checked`, reporting each change to `onChange`. */
export function PrivateChoice({
	checked,
	onChange,
}: {
	readonly checked: boolean;
	readonly onChange: (checked: boolean) => void;
}) {
	const { t } = useMessages(page);
	return (
		<SwitchRow
			checked={checked}
			data={{ "data-things-private-choice": "" }}
			description={t("privateChoiceHint")}
			label={t("privateChoice")}
			onChange={onChange}
		/>
	);
}
