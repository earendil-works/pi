// The Radius thing's switches keeping things in Pi, below its sign-in in its Settings part while the Pi is signed in,
// beside the machines' switch: "Add Radius models to Pi" (a Radius model provider) and "Add Radius tools to Pi"
// (Radius's MCP server), each an owner's to turn (anyone else reads it), saying what shows in Pi while signed in, and
// that deleting it there turns the switch off.

import type { Context, Watchable } from "@earendil-works/p4/v1";
import { ErrorLine, RowHeading, RowList, SwitchRow, useAction, useMessages, useWatch } from "@earendil-works/p4/v1/web";
import type { HeldAccount, Managed } from "./account-settings.tsx";
import { messages } from "./messages.ts";

/** What a switch shows: the reader is an owner (`owner`), and the Radius thing (held, and as Manage gives it). */
type SwitchProps = { readonly held: HeldAccount; readonly manage: Managed; readonly owner: boolean };

/** The models' switch: see the file's head. */
export function AccountModels({ held, manage, owner }: SwitchProps) {
	return (
		<KeepSwitch
			heading="models"
			held={held}
			hint="modelsHint"
			label="modelsSwitch"
			name="models"
			on={manage.models}
			owner={owner}
			set={(on, ctx) => manage.setModels({ on }, ctx)}
		/>
	);
}

/** The tools' switch: see the file's head. */
export function AccountTools({ held, manage, owner }: SwitchProps) {
	return (
		<KeepSwitch
			heading="tools"
			held={held}
			hint="toolsHint"
			label="toolsSwitch"
			name="tools"
			on={manage.tools}
			owner={owner}
			set={(on, ctx) => manage.setTools({ on }, ctx)}
		/>
	);
}

/** One switch keeping a thing in Pi: its heading, its label and hint (message keys), and whether it is on. */
function KeepSwitch({
	name,
	heading,
	label,
	hint,
	on,
	set,
	owner,
	held,
}: {
	readonly name: string;
	readonly heading: "models" | "tools";
	readonly label: "modelsSwitch" | "toolsSwitch";
	readonly hint: "modelsHint" | "toolsHint";
	readonly on: Watchable<boolean>;
	readonly set: (on: boolean, context: Context) => Promise<unknown>;
	readonly owner: boolean;
	readonly held: HeldAccount;
}) {
	const { t } = useMessages(messages);
	const checked = useWatch(on);
	const action = useAction(held);
	if (checked === undefined) return null;
	return (
		<>
			<RowHeading>{t(heading)}</RowHeading>
			<RowList>
				<SwitchRow
					checked={checked}
					data={{ [`data-radius-${name}`]: "" }}
					description={t(hint)}
					disabled={action.pending}
					label={t(label)}
					onChange={owner ? (next) => action.run((ctx) => set(next, ctx)) : undefined}
				/>
			</RowList>
			<ErrorLine text={action.error} />
		</>
	);
}
