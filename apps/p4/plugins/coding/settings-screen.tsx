// The coding app's flat settings screen of one level (ERNDL-1279; target §20, "Flat settings screens"): Coding, a
// project, a session (any workspace the app focuses), opened by the app's gear in its piece (`-/~settings`). Generic:
// it imports no kind. One whole list of the things at or above the level (`useThings`) feeds Applies here (the
// effective thing of each nearest-stacking kind), Here (the other things linked here, with their Settings parts) and
// Model providers; From above is the management listing's (bare rows too, a Hide switch each), People `WhoIsHere`. "All
// settings" opens the base's Settings face of the level (General, Who may), outside the app. Gone or archived for the
// reader, it is "Not available" in place.

import { Button, Heading, Stack } from "@earendil-works/elanor-react";
import {
	type KindView,
	type Makes,
	type Reference,
	ThingKindsView,
	type ThingListRow,
	type Workspace,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import {
	useHeld,
	useMessages,
	useThings,
	useViewHost,
	useWatch,
	useWorkspace,
	WhoIsHere,
} from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";
import { RailButton } from "./app-frame.tsx";
import { AppliesHere } from "./applies-here.tsx";
import styles from "./coding.module.css";
import { ContextList } from "./context-list.tsx";
import { Empty } from "./empty.tsx";
import { HereThings } from "./here-things.tsx";
import { messages } from "./messages.ts";
import { ModelProviders } from "./model-providers.tsx";

/**
 * What a section reads of its level: the things at or above it (nearest last; `undefined` while loading), every kind's
 * data, what the reader may make there, and the level's reference (`undefined` while loading).
 */
export type LevelThings = {
	readonly level: WorkspaceId;
	readonly rows: readonly ThingListRow[] | undefined;
	readonly kinds: Readonly<Record<string, KindView>> | undefined;
	readonly makes: Makes | undefined;
	readonly ws: Reference<typeof Workspace> | undefined;
};

/** The settings screen of workspace `level`. */
export function SettingsScreen({ level }: { readonly level: WorkspaceId }) {
	const { t } = useMessages(messages);
	const host = useViewHost();
	const held = useWorkspace(level);
	const ws = held.kind === "ready" ? held.ref : undefined;
	const makes = useWatch(ws?.makes);
	const listed = useThings(level);
	const kinds = useWatch(useHeld(ThingKindsView, {})?.kinds);
	if (held.kind === "denied") return <Empty data="not-available" text={t("notAvailable")} />;
	const rows = listed.kind === "ready" ? listed.rows : undefined;
	return (
		<div
			className={styles.screen}
			data-coding-settings={level}
			// Set once the level's reference, its `makes`, its things and the kinds are in: what the controls come from.
			data-coding-held={
				ws === undefined || makes === undefined || rows === undefined || kinds === undefined ? undefined : ""
			}
		>
			<div className={styles.header}>
				<RailButton />
				<LevelName ws={ws} />
				<Button
					data-coding-all-settings=""
					hierarchy="secondary"
					onClick={() => host.openTarget({ kind: "workspace", workspace: level }, { kind: "settings" })}
				>
					{t("allSettings")}
				</Button>
			</div>
			<Section marker="applies" title={t("appliesHere")}>
				<AppliesHere kinds={kinds} level={level} makes={makes} rows={rows} ws={ws} />
			</Section>
			<Section marker="here" title={t("hereSection")}>
				<HereThings kinds={kinds} level={level} makes={makes} rows={rows} ws={ws} />
			</Section>
			<Section marker="providers" title={t("modelProviders")}>
				<ModelProviders kinds={kinds} level={level} makes={makes} rows={rows} ws={ws} />
			</Section>
			<Section marker="from-above" title={t("fromAbove")}>
				<ContextList level={level} ws={ws} />
			</Section>
			<Section marker="people" title={t("people")}>
				<WhoIsHere workspace={level} />
			</Section>
		</div>
	);
}

/**
 * The screen's title, the level's name: the one part reading the level's `info`, which every report of a session's
 * activity changes, so a report re-renders the title and not the sections.
 */
function LevelName({ ws }: { readonly ws: Reference<typeof Workspace> | undefined }) {
	const { t } = useMessages(messages);
	const info = useWatch(ws?.info);
	return (
		<Heading className={styles.title} level={2}>
			{info === undefined ? "" : t("settingsOf", info.name)}
		</Heading>
	);
}

/** One section of the screen: its heading, then its rows. */
function Section({
	marker,
	title,
	children,
}: {
	readonly marker: string;
	readonly title: string;
	readonly children: ReactNode;
}) {
	return (
		<section data-coding-settings-section={marker}>
			<Stack gap="small">
				<Heading level={3}>{title}</Heading>
				{children}
			</Stack>
		</section>
	);
}
