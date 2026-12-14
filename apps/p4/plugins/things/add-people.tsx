// Share's Add people (target §14, §18), in a sheet on the make step's frame and the settings rows: Who (People and
// groups, or Agents: the picker's `people` or the sessions' agents, `useAgentsPicker`), the one to add picked from the
// searched rows (✓ on it; a new search drops the pick, so Add never gives a role to someone the rows no longer show),
// Their role (a pick of the rungs, Viewer first, the least), then one Add in the foot (held with "Pick someone
// first." until one is picked): one `setRole` here or on the thing, keeping the plugin roles of a party Share lists
// already (`rows`: the rung changes, nothing else). A session's agents given a role
// outside their session make that session Private in the same commit (target §11, "A setup agent"): the sheet says so
// before Add, as Private's switch names who stops coming in, unless the session is Private already; while that is
// unknown it says so and Add waits. A refusal (a party no longer offered, a group outside its subtree) is shown in
// words and the sheet stays.

import { Button, Text } from "@earendil-works/elanor-react";
import type { PickerRow, Rung, ShareRow, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { RUNGS } from "@earendil-works/p4/v1";
import {
	PickRow,
	RowList,
	RowNote,
	SheetFrame,
	useAction,
	useMessages,
	useNarrowViewport,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { useDialog } from "@earendil-works/p4/v1/web/kit";
import { type ReactNode, useState } from "react";
import { ErrorLine } from "./error-line.tsx";
import makeStyles from "./make-step.module.css";
import { page, RUNG_WORD } from "./page-messages.ts";
import { usePartyLabel } from "./party-label.ts";
import { PartyPicker } from "./party-picker.tsx";
import type { ShareTicks } from "./share-ticks.ts";
import { INFO } from "./workspace-info.ts";

/** Add people to `workspace` (or to `thing` there, living at `home`), for Share holder `share`. */
export function AddPeople({
	workspace,
	thing,
	home,
	share,
	rows,
	onClose,
}: {
	readonly workspace: WorkspaceId;
	readonly thing: ThingId | undefined;
	/** Share's parties now (`undefined` while they load): one picked who is among them keeps their plugin roles. */
	readonly rows: readonly ShareRow[] | undefined;
	/** Where the row sits: `workspace`, or the thing's home (where the World judges a session's agents' row). */
	readonly home: WorkspaceId;
	readonly share: ShareTicks;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const label = usePartyLabel();
	const narrow = useNarrowViewport();
	const { sheet, open } = useDialog(onClose);
	const action = useAction(share);
	const [among, setAmong] = useState<"people" | "agents">("people");
	const [picked, setPicked] = useState<PickerRow | undefined>(undefined);
	const [role, setRole] = useState<Rung>("viewer");
	if (!open) return null;
	return (
		<SheetFrame onClose={sheet.close} title={t("addPeople")}>
			<div className={makeStyles.step} data-things-add-people-sheet="">
				<RowList>
					<PickRow
						data={{ "data-things-add-among": among }}
						label={t("addPeopleAmong")}
						onPick={(value) => {
							setAmong(value);
							setPicked(undefined);
						}}
						options={[
							{ value: "people", label: t("addPeoplePeople") },
							{ value: "agents", label: t("addPeopleAgents") },
						]}
						value={among}
					/>
				</RowList>
				<PartyPicker
					disabled={action.pending}
					key={among}
					label={among === "agents" ? t("addAgentsFind") : t("addPeopleFind")}
					onPick={setPicked}
					onSearch={() => setPicked(undefined)}
					picked={picked?.partyKey}
					purpose={among}
					workspace={workspace}
				/>
				<RowList>
					<PickRow
						data={{ "data-things-add-role": role }}
						label={t("addPeopleRole")}
						onPick={setRole}
						options={RUNGS.map((rung) => ({ value: rung, label: t(RUNG_WORD[rung]) }))}
						value={role}
					/>
				</RowList>
				<SessionPrivacy session={picked === undefined ? undefined : outsideSession(picked, home)}>
					{(privacy) => (
						<>
							{privacy === "stays" || picked === undefined ? null : (
								<RowNote data={{ "data-things-add-agent-private": "" }}>
									{t("addAgentPrivate", label(picked.party, picked.name))}
								</RowNote>
							)}
							<div className={makeStyles.foot} data-narrow={narrow ? "" : undefined}>
								<ErrorLine text={action.error} />
								{picked === undefined ? (
									<Text className={makeStyles.missing} data-things-make-missing="">
										{t("addPeopleMissing")}
									</Text>
								) : null}
								<Button
									data-things-add-go=""
									disabled={picked === undefined || action.pending || privacy === "unknown"}
									onClick={() =>
										picked === undefined
											? undefined
											: action.run(async (ctx) => {
													const listed = rows?.find((row) => row.partyKey === picked.partyKey);
													await share.setRole(
														{
															party: picked.party,
															role,
															extras: listed === undefined ? [] : [...listed.extras],
															...(thing === undefined ? {} : { thing }),
														},
														ctx,
													);
													sheet.close();
												})
									}
								>
									{t("addPeopleGo")}
								</Button>
							</div>
						</>
					)}
				</SessionPrivacy>
			</div>
		</SheetFrame>
	);
}

/**
 * What the row does to a session's Private: `goes` (the session goes Private with it), `stays` (no session's agents
 * given a row outside it, or the session Private already), `unknown` (its info still loading: the sheet warns and Add
 * waits).
 */
type Privacy = "goes" | "stays" | "unknown";

/** The session whose agents `picked` names when the row sits outside it (`home`: where it sits), else none. */
function outsideSession(picked: PickerRow, home: WorkspaceId): WorkspaceId | undefined {
	if (picked.party.kind !== "agent") return undefined;
	const session = picked.party.session;
	return session === home ? undefined : session;
}

/** `children` drawn with what the row does to `session`'s Private (see `Privacy`); no session: it stays. */
function SessionPrivacy({
	session,
	children,
}: {
	readonly session: WorkspaceId | undefined;
	readonly children: (privacy: Privacy) => ReactNode;
}) {
	return session === undefined ? children("stays") : <HeldPrivacy session={session}>{children}</HeldPrivacy>;
}

/**
 * `children` drawn with `session`'s Private as its workspace's live info says: `unknown` while it loads; `goes` where
 * the info doesn't tell (the reader inert there, or refused it), as the write may make it Private.
 */
function HeldPrivacy({
	session,
	children,
}: {
	readonly session: WorkspaceId;
	readonly children: (privacy: Privacy) => ReactNode;
}) {
	const held = useWorkspace(session, INFO);
	if (held.kind === "loading") return children("unknown");
	// The session's info broke: why, and Add waits as while it loads (inert or refused: the warning, as it may go).
	if (held.kind === "failed")
		return (
			<>
				<ErrorLine text={held.error} />
				{children("unknown")}
			</>
		);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	if (info?.present === true && info.private) return children("stays");
	return children("goes");
}
