// The session kind's make form (`SessionMake`, target §18 "Built-in kinds an app makes", §20; `MakeProps`): the sheet's
// name field, the model new sessions' agents start with (the model picker over `useNewSessionModels`, prefilled from
// the nearest defaults; left untouched it is left out and the server takes the nearest defaults'), Private (people
// from above don't see it; prefilled from the nearest defaults' `shared`, left out untouched; sent as `shared`, which
// the kind's making turns into Private in the make's one commit), and the first-login ask while no model reaches a new
// session there. One column, desktop and phone alike; one Make (the sheet makes with the input).

import { Button, Fieldset, Stack } from "@earendil-works/elanor-react";
import type { ModelChoice } from "@earendil-works/p4/v1";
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

/** What the form hands on: the fields the person set (each left out untouched). */
type SessionInput = { readonly model?: ModelChoice | null; readonly shared?: boolean };

/** The make form (see the file's head). */
export function SessionMake({ workspace, name, submit, blocked, onReady }: MakeProps<SessionInput>) {
	const { t } = useMessages(messages);
	const models = useNewSessionModels(workspace);
	const { defaults } = useNearestDefaults(workspace);
	// Left untouched, each is left out: the server takes the nearest defaults' (what the form shows).
	const [model, setModel] = useState<ModelChoice | undefined>(undefined);
	const [priv, setPrivate] = useState<boolean | undefined>(undefined);
	const shownPrivate = priv ?? defaults?.shared === false;
	return (
		<Stack data-sessions-make="" gap="small">
			{/* Outside the form: the sign-in's own sheet submits its own form, which must never reach this one (a submit
			    bubbles through the sheet's portal along the React tree). */}
			<FirstLogin workspace={workspace} />
			<form
				onSubmit={(event) => {
					event.preventDefault();
					if (blocked) return;
					onReady({
						...(model === undefined ? {} : { model }),
						...(priv === undefined ? {} : { shared: !priv }),
					});
				}}
			>
				<Stack gap="small">
					{name}
					<Fieldset.Root>
						<Fieldset.Legend>{t("model")}</Fieldset.Legend>
						<ModelPicker models={models} onChange={setModel} value={model ?? defaults?.model ?? null} />
					</Fieldset.Root>
					<PrivateChoice checked={shownPrivate} onChange={setPrivate} />
					<div>
						<Button data-sessions-make-go="" disabled={blocked} type="submit">
							{submit}
						</Button>
					</div>
				</Stack>
			</form>
		</Stack>
	);
}
