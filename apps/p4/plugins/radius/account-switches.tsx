// The Radius thing's switch keeping Radius's MCP server in Pi, below its connection in its Settings part while the Pi
// is connected: "Add Radius tools to Pi", an owner's to turn (anyone else reads it), saying what shows in Pi while
// connected, and that deleting it there turns the switch off.

import { ErrorLine, RowHeading, RowList, SwitchRow, useAction, useMessages, useWatch } from "@earendil-works/p4/v1/web";
import type { HeldAccount, Managed } from "./account-settings.tsx";
import { messages } from "./messages.ts";

/** The tools' switch: see the file's head. `owner`: the reader is an owner. */
export function AccountTools({
	held,
	manage,
	owner,
}: {
	readonly held: HeldAccount;
	readonly manage: Managed;
	readonly owner: boolean;
}) {
	const { t } = useMessages(messages);
	const checked = useWatch(manage.tools);
	const action = useAction(held);
	if (checked === undefined) return null;
	return (
		<>
			<RowHeading>{t("tools")}</RowHeading>
			<RowList>
				<SwitchRow
					checked={checked}
					data={{ "data-radius-tools": "" }}
					description={t("toolsHint")}
					disabled={action.pending}
					label={t("toolsSwitch")}
					onChange={owner ? (next) => action.run((ctx) => manage.setTools({ on: next }, ctx)) : undefined}
				/>
			</RowList>
			<ErrorLine text={action.error} />
		</>
	);
}
