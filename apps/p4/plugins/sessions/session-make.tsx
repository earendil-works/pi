// The session kind's make form (`SessionMake`, target §18 "Built-in kinds an app makes", §20; `MakeProps`): the sheet's
// name field, the model new sessions' agents start with (the model picker over `useNewSessionModels`, prefilled from
// the nearest defaults the person reads, else the first model the nearest provider offers), Private (people from above
// don't see it; prefilled from those defaults' `shared`; sent as `shared`, which the kind's making turns into Private
// in the make's one commit), and the first-login ask while no model reaches a new session there. Both are always sent
// as shown, never left out: the server's nearest defaults may be ones the person can't read (a None row on them), and
// the session must be what the form showed (a Private shown must be Private). Make waits until those defaults are
// known. Where new sessions work isn't shown, so the server takes it from the nearest defaults. One column, desktop and
// phone alike; one Make (the sheet makes with the input).

import { Button, Fieldset, Stack } from "@earendil-works/elanor-react";
import type { ModelChoice, ProviderRows } from "@earendil-works/p4/v1";
import {
	FirstLogin,
	type MakeProps,
	ModelPicker,
	PrivateChoice,
	useMessages,
	useNewSessionModels,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";
import { useNearestDefaults } from "./nearest-defaults.ts";

/** What the form hands on: the model and the privacy it shows. */
type SessionInput = { readonly model: ModelChoice | null; readonly shared: boolean };

/** The make form (see the file's head). */
export function SessionMake({ workspace, name, submit, blocked, onReady }: MakeProps<SessionInput>) {
	const { t } = useMessages(messages);
	const models = useNewSessionModels(workspace);
	const { defaults, known } = useNearestDefaults(workspace);
	// Untouched, each shows the nearest readable defaults' value, and that is what is sent.
	const [model, setModel] = useState<ModelChoice | null | undefined>(undefined);
	const [priv, setPrivate] = useState<boolean | undefined>(undefined);
	// Where the Defaults name no model, the first one the nearest provider offers: a session made never lacks one.
	const shownModel = model === undefined ? (defaults?.model ?? firstOffered(models)) : model;
	const shownPrivate = priv ?? defaults?.shared === false;
	const held = blocked || !known;
	return (
		<Stack data-sessions-make="" gap="small">
			{/* Outside the form: the sign-in's own sheet submits its own form, which must never reach this one (a submit
			    bubbles through the sheet's portal along the React tree). */}
			<FirstLogin workspace={workspace} />
			<form
				onSubmit={(event) => {
					event.preventDefault();
					if (held) return;
					onReady({ model: shownModel, shared: !shownPrivate });
				}}
			>
				<Stack gap="small">
					{name}
					<Fieldset.Root>
						<Fieldset.Legend>{t("model")}</Fieldset.Legend>
						<ModelPicker models={models} onChange={setModel} value={shownModel} />
					</Fieldset.Root>
					<PrivateChoice checked={shownPrivate} onChange={setPrivate} />
					<div>
						<Button data-sessions-make-go="" disabled={held} type="submit">
							{submit}
						</Button>
					</div>
				</Stack>
			</form>
		</Stack>
	);
}

/** The first model the nearest provider with models offers (rows come nearest last); `null` with none. */
function firstOffered(rows: readonly ProviderRows[] | undefined): ModelChoice | null {
	const row = rows?.findLast((each) => each.models.length > 0);
	const info = row?.models[0];
	return row === undefined || info === undefined
		? null
		: { provider: row.provider, model: info.model, thinking: "medium" };
}
