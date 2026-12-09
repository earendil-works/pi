// The Radius thing's model switch, below its sign-in in its Settings part while the Pi is signed in, beside the
// machines' switch: "Add Radius models to Pi" (an owner's to turn; anyone else reads it), saying that a Radius model
// provider shows in Pi while signed in, and that deleting it there turns the switch off.

import type { WithTicks } from "@earendil-works/p4/v1";
import { ErrorLine, RowHeading, RowList, SwitchRow, useAction, useMessages, useWatch } from "@earendil-works/p4/v1/web";
import type { RadiusAccount } from "./contract.ts";
import { messages } from "./messages.ts";

/** The Radius thing as Manage gives it. */
type Managed = WithTicks<typeof RadiusAccount.contract, ["manage"]>;

/** The model switch: see the file's head. `owner`: the reader is an owner. */
export function AccountModels({ manage, owner }: { readonly manage: Managed; readonly owner: boolean }) {
	const { t } = useMessages(messages);
	const on = useWatch(manage.models);
	const action = useAction();
	if (on === undefined) return null;
	return (
		<>
			<RowHeading>{t("models")}</RowHeading>
			<RowList>
				<SwitchRow
					checked={on}
					data={{ "data-radius-models": "" }}
					description={t("modelsHint")}
					disabled={action.pending}
					label={t("modelsSwitch")}
					onChange={owner ? (next) => action.run((ctx) => manage.setModels({ on: next }, ctx)) : undefined}
				/>
			</RowList>
			<ErrorLine text={action.error} />
		</>
	);
}
