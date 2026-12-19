// The act once a provider landed (`DefaultsAct`): Global's Session defaults as settings rows (the model and its thinking
// level, the providers' own picker), each pick saved at once (`setFields`, the defaults' square flashing as it saves);
// Add more providers (All model providers' add sheet, over the act; only for whoever may make one) and Continue into
// Coding, the app that asked (the map's tiles open either app). While no model is chosen the rows show what a new session uses: the first one offered (as the
// coding app's start screen shows it), nothing written until the person picks.

import { Button } from "@earendil-works/elanor-react";
import { idOf, ThingKindsView, type WorkspaceId } from "@earendil-works/p4/v1";
import type { ModelChoice } from "@earendil-works/p4/v1/harness";
import { ModelProviderV5 } from "@earendil-works/p4/v1/providers";
import { SessionDefaultsKind } from "@earendil-works/p4/v1/sessions";
import {
	AddThing,
	ErrorLine,
	RowList,
	useAction,
	useHeld,
	useMessages,
	useThing,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { firstOffered, ModelPicker, useSessionModels } from "@earendil-works/p4/v1/web/providers";
import { useState } from "react";
import styles from "./defaults-act.module.css";
import type { GlobalThing } from "./global-things.ts";
import { messages } from "./messages.ts";

/** The first run's two apps: Coding and the tile beside it (another plugin's, `HomeTile`). */
export type FirstApp = "coding" | "tile";

/** What the act takes (see `DefaultsAct`). */
export type DefaultsActProps = {
	readonly pi: WorkspaceId;
	/** Global's Session defaults thing (none: not listed, the rows wait). */
	readonly defaults: GlobalThing | undefined;
	/** Continue: opens Coding, the app that asked. */
	readonly onContinue: () => void;
	/** A pick saved (the square flashes). */
	readonly onSaved: () => void;
};

/** What the act reads of the Session defaults thing. */
const DEFAULTS = ["defaults"] as const;

/** The act (see the file's head). */
export function DefaultsAct({ pi, defaults, onContinue, onSaved }: DefaultsActProps) {
	const { t } = useMessages(messages);
	const maker = useMakesProviders(pi);
	const [adding, setAdding] = useState(false);
	return (
		<>
			<DefaultsRows defaults={defaults} onSaved={onSaved} pi={pi} />
			<div className={styles.actions}>
				{maker ? (
					<Button data-home-add-providers="" hierarchy="secondary" onClick={() => setAdding(true)}>
						{t("addMoreProviders")}
					</Button>
				) : null}
				<Button className={styles.continue} hierarchy="primary" onClick={onContinue}>
					{t("continue")}
				</Button>
			</div>
			{adding ? (
				<AddThing
					kind={ModelProviderV5}
					onAdded={() => setAdding(false)}
					onClose={() => setAdding(false)}
					workspace={pi}
				/>
			) : null}
		</>
	);
}

/** The model rows over Global's Session defaults (see the file's head). */
export function DefaultsRows({
	pi,
	defaults,
	onSaved,
}: {
	readonly pi: WorkspaceId;
	readonly defaults: GlobalThing | undefined;
	readonly onSaved: () => void;
}) {
	const hold = useThing(SessionDefaultsKind, pi, defaults && idOf(SessionDefaultsKind, defaults), DEFAULTS);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const offered = useSessionModels(pi, "new");
	const models = offered.kind === "ready" ? offered.rows : undefined;
	const edit = held?.can.edit;
	const value = held === undefined ? null : (held.data.defaults.model ?? firstOffered(models));
	return (
		<>
			<RowList data={{ "data-home-defaults": "" }}>
				<ModelPicker
					models={models}
					onChange={
						edit === undefined
							? undefined
							: (model) =>
									// Live picks: one while the last is out goes too, the latest wins.
									void action
										.overlap((ctx) => edit.setFields({ model }, ctx))
										.then((done) => {
											if (done.kind === "done") onSaved();
										})
					}
					value={value}
					variant="rows"
				/>
			</RowList>
			<ErrorLine text={action.error} />
		</>
	);
}

/** The model chosen in Session defaults `defaults` (`null`: none chosen; `undefined` while not read). */
export function useChosenModel(pi: WorkspaceId, defaults: GlobalThing | undefined): ModelChoice | null | undefined {
	const hold = useThing(SessionDefaultsKind, pi, defaults && idOf(SessionDefaultsKind, defaults), DEFAULTS);
	return hold.kind === "ready" ? hold.held.data.defaults.model : undefined;
}

/** What the workspace hold reads: nothing (its `present` is a call). */
const NO_READ = [] as const;

/** What the kinds view is read for: which interface each kind implements. */
const KINDS = ["kinds"] as const;

/** Whether the person may make a model provider in Pi (Present's makes, watched as the sessions' first-login ask does). */
export function useMakesProviders(pi: WorkspaceId): boolean {
	const held = useWorkspace(pi, NO_READ);
	const makes = useWatch(held.kind === "ready" ? held.held.can.present?.makes : undefined);
	const view = useHeld(ThingKindsView, {}, KINDS);
	const kinds = view.kind === "ready" ? view.held.data.kinds : undefined;
	return makes?.some((kind) => kinds?.[kind]?.implements === ModelProviderV5.name) === true;
}
