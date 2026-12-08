// `Settings` (target §18): the generic Settings view of a workspace or a thing. A workspace: its sections stacked and
// each collapsible (all open on a wide viewport, the first on a phone's; a collapsed section renders nothing, so it
// holds no list): General (its name with Rename and Opens with, its views and the apps (`OpensWithChoice`), on itself
// with its own Rename, read-only without it; Archive where the parent gives Move: archived, it is unreadable until
// restored from its parent's archive), What is here, Share. A thing: its Settings face as one list of rows
// (`thing-settings.tsx`).

import { Button, Collapsible, Heading, Stack } from "@earendil-works/elanor-react";
import {
	type Context,
	type KindName,
	type OpensWith,
	type WithTicks,
	type Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	ChevronRightIcon,
	type SettingsTarget,
	Share,
	useAction,
	useMessages,
	useNames,
	useNarrowViewport,
	useWatch,
	useWorkspace,
	WhatIsHere,
} from "@earendil-works/p4/v1/web";
import { type ReactNode, useState } from "react";
import { ActionError } from "./action-error.tsx";
import { OpensWithChoice } from "./opens-with-choice.tsx";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { RenameField } from "./rename-field.tsx";
import { ThingSettings } from "./thing-settings.tsx";

/** The Settings view of `target`; `titled: "host"`, a thing's face without its head (the host names it). */
export function Settings({ target, titled }: { readonly target: SettingsTarget; readonly titled?: "host" }) {
	const narrow = useNarrowViewport();
	return (
		<div className={styles.part} data-narrow={narrow ? "" : undefined} data-things-settings={target.kind}>
			{target.kind === "workspace" ? (
				<WorkspaceSettings narrow={narrow} workspace={target.workspace} />
			) : (
				<ThingSettings thing={target.thing} titled={titled} workspace={target.workspace} />
			)}
		</div>
	);
}

/** A workspace's sections. */
function WorkspaceSettings({ workspace, narrow }: { readonly workspace: WorkspaceId; readonly narrow: boolean }) {
	const { t } = useMessages(page);
	const held = useWorkspace(workspace);
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	// An inert holder has no settings (nothing here is theirs to change).
	if (info?.present !== true) return null;
	const parent = info.parent ?? undefined;
	return (
		<>
			<Section first marker="general" narrow={narrow} title={t("general")}>
				<General
					kind={info.kind}
					name={info.name}
					parent={parent}
					opensWith={info.opensWith}
					target={{ kind: "workspace", workspace }}
				/>
				{parent === undefined ? null : <ArchiveButton parent={parent} workspace={workspace} />}
			</Section>
			<Section marker="what" narrow={narrow} title={t("whatIsHere")}>
				<WhatIsHere workspace={workspace} />
			</Section>
			<Section marker="share" narrow={narrow} title={t("share")}>
				<Share workspace={workspace} />
			</Section>
		</>
	);
}

/**
 * One collapsible section: open at first on a wide viewport, only the first on a phone's; its open state is page
 * state only. A closed section renders nothing inside, so it holds nothing.
 */
function Section({
	title,
	marker,
	first,
	narrow,
	children,
}: {
	readonly title: string;
	readonly marker: string;
	readonly first?: boolean;
	readonly narrow: boolean;
	readonly children: ReactNode;
}) {
	const [chosen, setOpen] = useState<boolean | undefined>(undefined);
	const open = chosen ?? (first === true || !narrow);
	return (
		<Collapsible.Root className={styles.section} data-things-section={marker} onOpenChange={setOpen} open={open}>
			<Collapsible.Trigger className={styles.toggle} data-things-section-toggle={marker}>
				<ChevronRightIcon />
				<Heading level={3}>{title}</Heading>
			</Collapsible.Trigger>
			<Collapsible.Panel>
				{open ? (
					<div className={styles.fields} data-things-section-fields={marker}>
						{children}
					</div>
				) : null}
			</Collapsible.Panel>
		</Collapsible.Root>
	);
}

/**
 * What General shows of `target` (a workspace, or a thing seen from a workspace): its name, its kind (a thing kind or a
 * workspace kind) and what it opens with (a thing: a view, or its default).
 */
type GeneralProps = {
	readonly name: string;
	readonly target: SettingsTarget;
	readonly kind: KindName;
	readonly opensWith: OpensWith;
};

/**
 * The name and, where the holder's reference gives them (Rename), Rename and Opens with: a workspace's on itself
 * (Rename there renames it), a thing's on the workspace it lives in.
 */
function General({ parent, ...props }: GeneralProps & { readonly parent: WorkspaceId | undefined }) {
	const holder = props.target.kind === "workspace" ? props.target.workspace : parent;
	return holder === undefined ? (
		<GeneralView {...props} parentHeld rename={undefined} />
	) : (
		<GeneralOf holder={holder} {...props} />
	);
}

/** General, with `holder` held for its Rename. */
function GeneralOf({ holder, ...props }: GeneralProps & { readonly holder: WorkspaceId }) {
	const held = useWorkspace(holder);
	return (
		<GeneralView
			{...props}
			parentHeld={held.kind !== "loading"}
			rename={held.kind === "ready" ? withTicks(held.ref, "rename") : undefined}
		/>
	);
}

/**
 * General as shown: the name with Rename, and Opens with (`OpensWithChoice`: a workspace's views and apps, a thing's
 * views), both given by the holder's Rename and shown read-only without it (the name as text, the choice disabled).
 */
function GeneralView({
	name,
	target,
	kind,
	opensWith,
	rename,
	parentHeld,
}: GeneralProps & {
	readonly rename: WithTicks<typeof Workspace, ["rename"]> | undefined;
	/** Whether the parent's reference is in (or there is none): Rename's absence means no Rename only then. */
	readonly parentHeld: boolean;
}) {
	const names = useNames();
	// Rename and Opens with: a workspace's own (`setName`, `setOpensWith`), a thing's on the workspace it lives in.
	type Renamer = NonNullable<typeof rename>;
	const renamed = (by: Renamer, next: string, ctx: Context) =>
		target.kind === "workspace"
			? by.setName({ name: next }, ctx)
			: by.renameThing({ thing: target.thing, name: next }, ctx);
	const opened = (by: Renamer, next: OpensWith, ctx: Context) =>
		target.kind === "workspace"
			? by.setOpensWith({ opensWith: next }, ctx)
			: by.setView({ thing: target.thing, view: next?.kind === "view" ? next.view : null }, ctx);
	const action = useAction();
	return (
		<Stack data-things-general={parentHeld ? "held" : "loading"} gap="small">
			{rename === undefined ? (
				<Heading data-things-name="" level={4}>
					{names.thing(kind, name)}
				</Heading>
			) : (
				<RenameField name={name} onRename={(next, ctx) => renamed(rename, next, ctx)} />
			)}
			<OpensWithChoice
				onChoose={rename === undefined ? undefined : (next) => action.run((ctx) => opened(rename, next, ctx))}
				opensWith={opensWith}
				target={target}
			/>
			<ActionError text={action.error} />
		</Stack>
	);
}

/**
 * Archive a workspace right below `parent`, where `parent`'s reference gives Move: it leaves this page's reach (the
 * page shows it not available), restored from the parent's archive.
 */
function ArchiveButton({ workspace, parent }: { readonly workspace: WorkspaceId; readonly parent: WorkspaceId }) {
	const { t } = useMessages(page);
	const held = useWorkspace(parent);
	const move = held.kind === "ready" ? withTicks(held.ref, "move") : undefined;
	const action = useAction();
	if (move === undefined) return null;
	return (
		<Stack gap="xSmall">
			<Button
				data-things-archive="archive"
				hierarchy="secondary"
				onClick={() => action.run((ctx) => move.archiveWorkspace({ workspace, archived: true }, ctx))}
			>
				{t("archive")}
			</Button>
			<ActionError text={action.error} />
		</Stack>
	);
}
