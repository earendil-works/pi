// Share's Add people (target §14, §18), in a sheet: the persons and groups the reader may give a role here (the
// picker's `people`) or the sessions' agents (`useAgentsPicker`), searched; one picked, then its rung (Viewer first,
// the least), then Add: one `setRole` here or on the thing. A session's agents given a role outside their session make
// that session Private in the same commit (target §11, "A setup agent"): the sheet says so before Add, as Private's
// switch names who stops coming in, unless the session is Private already; while that is unknown it says so and Add
// waits. A refusal (a party no longer offered, a group outside its subtree) is shown in words and the sheet stays.

import { Button, SegmentedControl, Stack, Text } from "@earendil-works/elanor-react";
import type { PickerRow, Rung, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import {
	SheetFrame,
	useAction,
	useMessages,
	useNarrowViewport,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { type ReactNode, useState } from "react";
import { ActionError } from "./action-error.tsx";
import { sessionWorkspace } from "./contract.ts";
import { useDialog } from "./dialog.ts";
import { page, RUNG_WORD } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { usePartyLabel } from "./party-label.ts";
import { PartyPicker } from "./party-picker.tsx";
import { RUNGS } from "./rungs.ts";
import type { ShareTicks } from "./share-ticks.ts";

/** Add people to `workspace` (or to `thing` there, living at `home`), for Share holder `share`. */
export function AddPeople({
	workspace,
	thing,
	home,
	share,
	onClose,
}: {
	readonly workspace: WorkspaceId;
	readonly thing: ThingId | undefined;
	/** Where the row sits: `workspace`, or the thing's home (where the World judges a session's agents' row). */
	readonly home: WorkspaceId;
	readonly share: ShareTicks;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const label = usePartyLabel();
	const { sheet, open } = useDialog(onClose);
	// A phone's segments are 48 px tall (page.md's touch targets).
	const segment = useNarrowViewport() ? styles.touch : undefined;
	const action = useAction();
	const [among, setAmong] = useState<"people" | "agents">("people");
	const [picked, setPicked] = useState<PickerRow | undefined>(undefined);
	const [role, setRole] = useState<Rung>("viewer");
	if (!open) return null;
	return (
		<SheetFrame onClose={sheet.close} title={t("addPeople")}>
			<div className={styles.fields} data-things-add-people-sheet="">
				<SegmentedControl.Root
					onValueChange={(value) => setAmong(value[0] === "agents" ? "agents" : "people")}
					value={[among]}
				>
					<SegmentedControl.Item className={segment} data-things-add-among="people" value="people">
						{t("addPeoplePeople")}
					</SegmentedControl.Item>
					<SegmentedControl.Item className={segment} data-things-add-among="agents" value="agents">
						{t("addPeopleAgents")}
					</SegmentedControl.Item>
				</SegmentedControl.Root>
				<PartyPicker
					disabled={action.pending}
					key={among}
					label={t("addPeopleFind")}
					onPick={setPicked}
					purpose={among}
					workspace={workspace}
				/>
				{picked === undefined ? null : (
					<SessionPrivacy session={outsideSession(picked, home)}>
						{(privacy) => (
							<Stack gap="small">
								<Text data-things-add-picked={picked.partyKey}>
									{t("addPeopleChosen", label(picked.party, picked.name))}
								</Text>
								{privacy === "stays" ? null : (
									<Text className={styles.hint} data-things-add-agent-private="">
										{t("addAgentPrivate", label(picked.party, picked.name))}
									</Text>
								)}
								<Text>{t("addPeopleRole")}</Text>
								<SegmentedControl.Root
									onValueChange={(value) => setRole(RUNGS.find((each) => each === value[0]) ?? "viewer")}
									value={[role]}
								>
									{RUNGS.map((each) => (
										<SegmentedControl.Item
											className={segment}
											data-things-add-role={each}
											key={each}
											value={each}
										>
											{t(RUNG_WORD[each])}
										</SegmentedControl.Item>
									))}
								</SegmentedControl.Root>
								<ActionError text={action.error} />
								<Button
									data-things-add-go=""
									disabled={action.pending || privacy === "unknown"}
									onClick={() =>
										action.run(async (ctx) => {
											await share.setRole(
												{ party: picked.party, role, ...(thing === undefined ? {} : { thing }) },
												ctx,
											);
											sheet.close();
										})
									}
								>
									{t("addPeopleGo")}
								</Button>
							</Stack>
						)}
					</SessionPrivacy>
				)}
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
	const session = sessionWorkspace(picked.party.session);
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
	const held = useWorkspace(session);
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	if (held.kind === "loading" || (held.kind === "ready" && info === undefined)) return children("unknown");
	if (info?.present === true && info.private) return children("stays");
	return children("goes");
}
