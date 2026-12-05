// The session frame's header (ERNDL-1278): on a phone the rail's ☰ first; the session's name and its status mark
// (from its row facts in `info`), the gear (the session's settings screen, in the app), then the header items the
// coding app's registry holds, in plugin order. No model chip: the composer's pickers are the one place to see and set
// the model.

import { Heading } from "@earendil-works/elanor-react";
import type { SessionId, Workspace } from "@earendil-works/p4/v1";
import { SessionMark, type ThingHold, useWatch } from "@earendil-works/p4/v1/web";
import { RailButton } from "./app-frame.tsx";
import styles from "./coding.module.css";
import type { CodingSessionPart } from "./contract.web.ts";
import { SettingsGear } from "./settings-gear.tsx";

/** No marks: the frame shows the session, so its header never says unread. */
const NO_MARKS = {};

/** The header of session `session` (held as `workspace`), with the registry's `items`. */
export function SessionHeader({
	session,
	workspace,
	items,
}: {
	readonly session: SessionId;
	readonly workspace: ThingHold<typeof Workspace>;
	readonly items: readonly Extract<CodingSessionPart, { readonly slot: "header" }>[];
}) {
	const info = useWatch(workspace.kind === "ready" ? workspace.ref.info : undefined);
	return (
		<div className={styles.header} data-coding-session-header="">
			<RailButton />
			{info?.present === true ? (
				<SessionMark row={{ attention: info.attention, summary: info.summary, marks: NO_MARKS }} />
			) : null}
			<Heading className={styles.title} level={2}>
				{info?.name ?? ""}
			</Heading>
			<SettingsGear name={info?.name} />
			{items.map(({ part, Item }) => (
				<span data-coding-header-item={part} key={part}>
					<Item session={session} />
				</span>
			))}
		</div>
	);
}
