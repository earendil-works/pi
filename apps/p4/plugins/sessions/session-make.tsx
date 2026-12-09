// The session kind's make form (`SessionMake`, target §18 "Built-in kinds an app makes", §20; `MakeProps`), as rows,
// under a frame that asks no name (the kind's page says `namedLater`: the kind's title is a stand-in the session's
// first message replaces, so the form sends `nameFromFirstMessage`): the model new sessions' agents start with (the
// model picker's rows over `useNewSessionModels`, prefilled from the nearest defaults the person reads, else the first
// model the nearest provider offers), Private (people from above don't see it; prefilled from those defaults'
// `shared`; sent as `shared`, which the kind's making turns into Private in the make's one commit), and the
// first-login ask while no model reaches a new session there. Both are always sent as shown, never left out: the
// server's nearest defaults may be ones the person can't read (a None row on them), and the session must be what the
// form showed (a Private shown must be Private). The form waits until those defaults are known. Where new sessions
// work isn't shown, so the server takes it from the nearest defaults. One column, desktop and phone alike; the frame's
// Make sends the input.

import type { ModelChoice, ProviderRows } from "@earendil-works/p4/v1";
import {
	FirstLogin,
	type MakeProps,
	type MakeState,
	ModelPicker,
	PrivateChoice,
	RowList,
	useMakeState,
	useNewSessionModels,
} from "@earendil-works/p4/v1/web";
import { useMemo, useState } from "react";
import { useNearestDefaults } from "./nearest-defaults.ts";

/** What the form hands on: the model and the privacy it shows; the name from the session's first message. */
type SessionInput = {
	readonly model: ModelChoice | null;
	readonly shared: boolean;
	readonly nameFromFirstMessage: true;
};

/** The make form (see the file's head). */
export function SessionMake({ workspace, onState }: MakeProps<SessionInput>) {
	const models = useNewSessionModels(workspace);
	const { defaults, known } = useNearestDefaults(workspace);
	// Untouched, each shows the nearest readable defaults' value, and that is what is sent.
	const [model, setModel] = useState<ModelChoice | null | undefined>(undefined);
	const [priv, setPrivate] = useState<boolean | undefined>(undefined);
	// Where the Defaults name no model, the first one the nearest provider offers: a session made never lacks one.
	const first = useMemo(() => firstOffered(models), [models]);
	const shownModel = model === undefined ? (defaults?.model ?? first) : model;
	const shownPrivate = priv ?? defaults?.shared === false;
	useMakeState(
		onState,
		(): MakeState<SessionInput> =>
			known
				? { kind: "ready", input: { model: shownModel, shared: !shownPrivate, nameFromFirstMessage: true } }
				: { kind: "waiting" },
		[known, shownModel, shownPrivate],
	);
	return (
		<div data-sessions-make="">
			<FirstLogin workspace={workspace} />
			<RowList>
				<ModelPicker models={models} onChange={setModel} value={shownModel} variant="rows" />
				<PrivateChoice checked={shownPrivate} onChange={setPrivate} />
			</RowList>
		</div>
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
