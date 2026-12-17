// Whether the session's agent can use the subagent tool.

import type { SessionId } from "@earendil-works/p4/v1";
import { SubagentToolsKind, messages as subagentsMessages } from "@earendil-works/p4/v1/subagents";
import { SmartToyIcon, useManagedThings, useMessages, useRegistry, ValueRow } from "@earendil-works/p4/v1/web";
import { ThingPages } from "@earendil-works/p4/v1/web/kit";
import { LoadoutHeader } from "./loadout-header.tsx";
import { SessionOverrideSettings } from "./loadout-override.tsx";
import { messages } from "./messages.ts";

/** Opens this session's subagent settings. */
export function SubagentsSettingsRow({
	session,
	onOpen,
}: {
	readonly session: SessionId;
	readonly onOpen: () => void;
}) {
	const { t } = useMessages(messages);
	const { t: subagents } = useMessages(subagentsMessages);
	const pages = useRegistry(ThingPages);
	const listed = useManagedThings(session, { kind: SubagentToolsKind });
	if (pages?.get(SubagentToolsKind.name) === undefined) return null;
	const nearest = listed.kind === "ready" ? listed.rows.at(-1) : undefined;
	return (
		<ValueRow
			data={{ "data-loadout-subagents": "" }}
			Icon={SmartToyIcon}
			label={subagents("kindTitle")}
			onChoose={onOpen}
			value={
				nearest === undefined
					? undefined
					: nearest.available && nearest.blocked === null && !nearest.hidden
						? t("loadoutOn")
						: t("loadoutOff")
			}
		/>
	);
}

/** The subagent tool's source and session-level controls, independent of the conversation tray. */
export function SubagentsSettingsScreen({
	session,
	onBack,
	backLabel,
	onMake,
}: {
	readonly session: SessionId;
	readonly onBack: () => void;
	readonly backLabel: string;
	readonly onMake: () => void;
}) {
	const { t } = useMessages(messages);
	const { t: subagents } = useMessages(subagentsMessages);
	return (
		<>
			<LoadoutHeader
				Icon={SmartToyIcon}
				backLabel={backLabel}
				onBack={onBack}
				subtitle={t("loadoutSubagentsNote")}
				title={subagents("kindTitle")}
			/>
			<SessionOverrideSettings
				disabledNote={subagents("hiddenLine")}
				label={subagents("tickUse")}
				onMake={onMake}
				session={session}
				setting={SubagentToolsKind}
			/>
		</>
	);
}
