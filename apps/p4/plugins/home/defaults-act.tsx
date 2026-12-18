// The act once a provider landed (`DefaultsAct`): Global's Session defaults as settings rows (the model and its thinking
// level, the providers' own picker), each pick saved at once (`setFields`, the defaults' square flashing as it saves);
// Continue into the app that asked, the other app as a quiet way out; and, signed in to Radius, what else Radius gives
// (`RadiusRows`). While no model is chosen the rows show what a new session uses: the first one offered (as the
// coding app's start screen shows it), nothing written until the person picks.

import { Button } from "@earendil-works/elanor-react";
import { idOf, type WorkspaceId } from "@earendil-works/p4/v1";
import type { ModelChoice } from "@earendil-works/p4/v1/harness";
import { SessionDefaultsKind } from "@earendil-works/p4/v1/sessions";
import { ErrorLine, RowList, useAction, useMessages, useThing } from "@earendil-works/p4/v1/web";
import { firstOffered, ModelPicker, useSessionModels } from "@earendil-works/p4/v1/web/providers";
import type { ReactNode } from "react";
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
	/** The app that asked: Continue opens it. */
	readonly origin: FirstApp;
	/** The tile beside Coding's title (none: no tile, so Coding has no way out beside Continue). */
	readonly tileTitle: string | undefined;
	readonly onContinue: (app: FirstApp) => void;
	/** A pick saved (the square flashes). */
	readonly onSaved: () => void;
	/** Radius's rows under the actions, signed in to Radius; none: no rows. */
	readonly radius?: ReactNode;
};

/** What the act reads of the Session defaults thing. */
const DEFAULTS = ["defaults"] as const;

/** The act (see the file's head). */
export function DefaultsAct({ pi, defaults, origin, tileTitle, onContinue, onSaved, radius }: DefaultsActProps) {
	const { t } = useMessages(messages);
	const other: FirstApp = origin === "tile" ? "coding" : "tile";
	const way = other === "coding" ? t("codingInstead") : tileTitle;
	return (
		<>
			<DefaultsRows defaults={defaults} onSaved={onSaved} pi={pi} />
			<div className={styles.actions}>
				<Button className={styles.continue} hierarchy="primary" onClick={() => onContinue(origin)}>
					{t("continue")}
				</Button>
				{way === undefined ? null : (
					<Button className={styles.quiet} hierarchy="tertiary" onClick={() => onContinue(other)}>
						{way}
					</Button>
				)}
			</div>
			{radius}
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
