// `Settings` (target §18): the generic Settings view of a workspace or a thing, its sections stacked and each
// collapsible (all open on a wide viewport, the first on a phone's; a collapsed section renders nothing, so it holds no
// list). A workspace: General (its name with Rename and Opens with where its parent gives them, Archive where the
// parent gives Link: archived, it is unreadable until restored from its parent's archive), What is here, Who is here,
// Who may. A thing as seen from the workspace it is linked in or comes down to: its name; linked there, Rename, Opens
// with and, unless fixed, Remove or Delete by `onlyHere` (with `expect`), a fixed one a line saying why it has none
// (worded by its workspace kind); from above, its Hide switch and where it comes from; then its kind's Settings part,
// then Who may. A bare row shows Who may only (a Manage ticks holder's).

import {
	Button,
	Collapsible,
	Dropdown,
	Field,
	Heading,
	Input,
	SelectionControlAndLabel,
	Stack,
	Switch,
	Text,
} from "@earendil-works/elanor-react";
import { type Context, type WithTicks, type Workspace, withTicks } from "@earendil-works/p4/v1";
import {
	ChevronRightIcon,
	FromLabel,
	LockIcon,
	type SettingsTarget,
	ShareAndTicks,
	SheetFrame,
	ThingPart,
	useAction,
	useLocate,
	useMessages,
	useMessageText,
	useNames,
	useNarrowViewport,
	useRegistry,
	useViewChoices,
	useViewHost,
	useWatch,
	useWorkspace,
	WhatIsHere,
	WhoIsHere,
} from "@earendil-works/p4/v1/web";
import { type ReactNode, useState } from "react";
import { ActionError } from "./action-error.tsx";
import { useDialog } from "./dialog.ts";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { messageOf } from "./texts.ts";
import { WorkspacePages } from "./thing-page.ts";

/** The Settings view of `target`. */
export function Settings({ target }: { readonly target: SettingsTarget }) {
	const narrow = useNarrowViewport();
	return (
		<div className={styles.part} data-narrow={narrow ? "" : undefined} data-things-settings={target.kind}>
			{target.kind === "workspace" ? (
				<WorkspaceSettings narrow={narrow} workspace={target.workspace} />
			) : (
				<ThingSettings narrow={narrow} thing={target.thing} workspace={target.workspace} />
			)}
		</div>
	);
}

/** A workspace's sections. */
function WorkspaceSettings({ workspace, narrow }: { readonly workspace: string; readonly narrow: boolean }) {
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
					target={{ kind: "workspace", workspace }}
					view={info.view}
				/>
				{parent === undefined ? null : <ArchiveButton parent={parent} workspace={workspace} />}
			</Section>
			<Section marker="what" narrow={narrow} title={t("whatIsHere")}>
				<WhatIsHere workspace={workspace} />
			</Section>
			<Section marker="who" narrow={narrow} title={t("whoIsHere")}>
				<WhoIsHere workspace={workspace} />
			</Section>
			<Section marker="who-may" narrow={narrow} title={t("whoMay")}>
				<ShareAndTicks thing={workspace} workspace={workspace} />
			</Section>
		</>
	);
}

/** A thing's sections, as seen from `workspace`. */
function ThingSettings({
	workspace,
	thing,
	narrow,
}: {
	readonly workspace: string;
	readonly thing: string;
	readonly narrow: boolean;
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const located = useLocate({ workspace, thing });
	const held = useWorkspace(workspace);
	const ws = held.kind === "ready" ? held.ref : undefined;
	const hide = ws && withTicks(ws, "hide");
	const action = useAction();
	if (located.kind !== "ready" || located.placement === "people" || located.placement === "workspace") return null;
	const { row } = located;
	const whoMay = (
		<Section marker="who-may" narrow={narrow} title={t("whoMay")}>
			<ShareAndTicks thing={thing} workspace={workspace} />
		</Section>
	);
	// A bare row: Who may only (the management listing's rule).
	if (!row.letIn) return whoMay;
	return (
		<>
			<Section first marker="general" narrow={narrow} title={t("general")}>
				{row.from === null ? (
					<>
						<General
							kind={row.kind}
							name={row.name}
							parent={workspace}
							target={{ kind: "thing", workspace, thing }}
							view={row.view}
						/>
						{row.fixed ? (
							<FixedLine workspace={workspace} />
						) : (
							<Unlink
								name={names.thing(row.kind, row.name)}
								onlyHere={row.onlyHere}
								thing={thing}
								workspace={workspace}
							/>
						)}
					</>
				) : (
					<Stack gap="small">
						<Heading level={4}>{names.thing(row.kind, row.name)}</Heading>
						<FromLabel from={row.from} />
						{hide === undefined ? null : (
							<SelectionControlAndLabel
								control={
									<Switch.Root
										checked={!row.hidden}
										data-things-hide={thing}
										onCheckedChange={(shown) => action.run((ctx) => hide.hideThing({ thing, shown }, ctx))}
									>
										<Switch.Thumb />
									</Switch.Root>
								}
							>
								{t("shownHere")}
							</SelectionControlAndLabel>
						)}
						<ActionError text={action.error} />
					</Stack>
				)}
				<ThingPart part="Settings" thing={thing} workspace={workspace} />
			</Section>
			{whoMay}
		</>
	);
}

/**
 * Why a fixed thing has no Remove, Delete or Move (target §8, "Things a workspace is made with"): one line under its
 * name, worded by the kind of `workspace`, the workspace it belongs to (`workspacePage`'s `fixedLine`), else the things
 * layer's generic one; nothing until that kind is known, so the line never changes its words.
 */
function FixedLine({ workspace }: { readonly workspace: string }) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const pages = useRegistry(WorkspacePages);
	const held = useWorkspace(workspace);
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	if (info === undefined || pages === undefined) return null;
	const line = pages.get(info.kind)?.value.fixedLine;
	return (
		<Text className={styles.fixed} data-things-fixed-line={info.kind}>
			<LockIcon size={16} />
			{line === undefined ? t("fixedLine") : text(line)}
		</Text>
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
 * workspace kind) and the view its Opens with shows; Opens with offers the page's view choices for it.
 */
type GeneralProps = {
	readonly name: string;
	readonly target: SettingsTarget;
	readonly kind: string;
	readonly view: string | null;
};

/**
 * The name and, where `parent`'s reference gives them (Rename), Rename and Opens with: a workspace's on its parent, a
 * thing's on the workspace it is linked in. No parent (a root, a parent the reader isn't present in): the name only.
 */
function General({ parent, ...props }: GeneralProps & { readonly parent: string | undefined }) {
	return parent === undefined ? (
		<GeneralView {...props} parentHeld rename={undefined} />
	) : (
		<GeneralOf parent={parent} {...props} />
	);
}

/** General, with `parent` held for its Rename. */
function GeneralOf({ parent, ...props }: GeneralProps & { readonly parent: string }) {
	const held = useWorkspace(parent);
	return (
		<GeneralView
			{...props}
			parentHeld={held.kind !== "loading"}
			rename={held.kind === "ready" ? withTicks(held.ref, "rename") : undefined}
		/>
	);
}

/**
 * General as shown; Opens with offers the views the page offers for `target` (its View menu's, Settings aside): a
 * workspace's kind's own views, the all-workspace views offered on its kind and those on every kind; a thing's kind's
 * and interface's.
 */
function GeneralView({
	name,
	target,
	kind,
	view,
	rename,
	parentHeld,
}: GeneralProps & {
	readonly rename: WithTicks<typeof Workspace, ["rename"]> | undefined;
	/** Whether the parent's reference is in (or there is none): Rename's absence means no Rename only then. */
	readonly parentHeld: boolean;
}) {
	const { t } = useMessages(page);
	const names = useNames();
	// Rename and Opens with on the parent: a workspace's own methods for the workspace, a thing's for the thing.
	type Renamer = NonNullable<typeof rename>;
	const renamed = (by: Renamer, next: string, ctx: Context) =>
		target.kind === "workspace"
			? by.renameWorkspace({ workspace: target.workspace, name: next }, ctx)
			: by.renameThing({ thing: target.thing, name: next }, ctx);
	const opensWith = (by: Renamer, next: string, ctx: Context) =>
		target.kind === "workspace"
			? by.setWorkspaceView({ workspace: target.workspace, view: next }, ctx)
			: by.setView({ thing: target.thing, view: next }, ctx);
	const choices = (useViewChoices(target, "page") ?? []).flatMap((choice) => (choice.kind === "view" ? [choice] : []));
	const text = useMessageText();
	const action = useAction();
	const [draft, setDraft] = useState<string | undefined>(undefined);
	const shown = names.thing(kind, name);
	return (
		<Stack data-things-general={parentHeld ? "held" : "loading"} gap="small">
			{rename === undefined ? (
				<Heading data-things-name="" level={4}>
					{shown}
				</Heading>
			) : (
				<Stack align="end" direction="row" gap="small" wrap="wrap">
					<Field.Root>
						<Field.Label>{t("name")}</Field.Label>
						<Input
							data-things-rename-input=""
							onValueChange={(value: string) => setDraft(value)}
							value={draft ?? name}
						/>
					</Field.Root>
					<Button
						data-things-rename=""
						disabled={draft === undefined || draft.trim() === "" || draft.trim() === name || action.pending}
						hierarchy="secondary"
						onClick={() =>
							action.run(async (ctx) => {
								await renamed(rename, (draft ?? name).trim(), ctx);
								setDraft(undefined);
							})
						}
					>
						{t("rename")}
					</Button>
				</Stack>
			)}
			{rename === undefined || choices.length === 0 ? null : (
				<Dropdown.Root
					items={[
						{ value: "", label: t("opensWithDefault") },
						...choices.map((choice) => ({ value: choice.view, label: text(choice.title) })),
					]}
					onValueChange={(value: string | null) => action.run((ctx) => opensWith(rename, value ?? "", ctx))}
					value={view ?? ""}
				>
					<Dropdown.Label>{t("opensWith")}</Dropdown.Label>
					<Dropdown.Trigger data-things-opens-with="">
						<Dropdown.Value />
						<Dropdown.Icon />
					</Dropdown.Trigger>
					<Dropdown.Portal>
						<Dropdown.Positioner>
							<Dropdown.Popup>
								<Dropdown.List>
									<Dropdown.Item data-things-view="" value="">
										<Dropdown.ItemText>{t("opensWithDefault")}</Dropdown.ItemText>
									</Dropdown.Item>
									{choices.map((choice) => (
										<Dropdown.Item data-things-view={choice.view} key={choice.view} value={choice.view}>
											<Dropdown.ItemText>{text(choice.title)}</Dropdown.ItemText>
										</Dropdown.Item>
									))}
								</Dropdown.List>
							</Dropdown.Popup>
						</Dropdown.Positioner>
					</Dropdown.Portal>
				</Dropdown.Root>
			)}
			<ActionError text={action.error} />
		</Stack>
	);
}

/**
 * Archive a workspace right below `parent`, where `parent`'s reference gives Link: it leaves this page's reach (the
 * page shows it not available), restored from the parent's archive.
 */
function ArchiveButton({ workspace, parent }: { readonly workspace: string; readonly parent: string }) {
	const { t } = useMessages(page);
	const held = useWorkspace(parent);
	const link = held.kind === "ready" ? withTicks(held.ref, "link") : undefined;
	const action = useAction();
	if (link === undefined) return null;
	return (
		<Stack gap="xSmall">
			<Button
				data-things-archive="archive"
				hierarchy="secondary"
				onClick={() => action.run((ctx) => link.archiveWorkspace({ workspace, archived: true }, ctx))}
			>
				{t("archive")}
			</Button>
			<ActionError text={action.error} />
		</Stack>
	);
}

/**
 * Remove from here or Delete (by `onlyHere`), behind a confirm that sends what the person confirmed (`expect`); a
 * Remove refused as the last link (`last_link`) asks again with Delete. Done, it opens the workspace's Settings
 * (pushed, so Back returns to the removed thing's address): the navigation leaves the confirm's sheet first.
 */
function Unlink({
	workspace,
	thing,
	name,
	onlyHere,
}: {
	readonly workspace: string;
	readonly thing: string;
	readonly name: string;
	readonly onlyHere: boolean;
}) {
	const { t } = useMessages(page);
	const held = useWorkspace(workspace);
	const link = held.kind === "ready" ? withTicks(held.ref, "link") : undefined;
	const [asking, setAsking] = useState<"remove" | "delete" | undefined>(undefined);
	if (link === undefined) return null;
	const expect = onlyHere ? "delete" : "remove";
	return (
		<>
			<Button
				data-things-unlink={expect}
				hierarchy="secondary"
				onClick={() => setAsking(expect)}
				semantic="negative"
			>
				{expect === "delete" ? t("delete") : t("remove")}
			</Button>
			{asking === undefined ? null : (
				<Confirm
					expect={asking}
					name={name}
					onClose={() => setAsking(undefined)}
					onConfirm={(ctx) => link.unlinkThing({ thing, expect: asking }, ctx)}
					onLastLink={() => setAsking("delete")}
					workspace={workspace}
				/>
			)}
		</>
	);
}

/** The Remove or Delete confirm, in a sheet. */
function Confirm({
	workspace,
	name,
	expect,
	onConfirm,
	onLastLink,
	onClose,
}: {
	readonly workspace: string;
	readonly name: string;
	readonly expect: "remove" | "delete";
	readonly onConfirm: (ctx: Context) => Promise<unknown>;
	readonly onLastLink: () => void;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const host = useViewHost();
	const { sheet, open } = useDialog(onClose);
	const action = useAction();
	if (!open) return null;
	return (
		<SheetFrame onClose={sheet.close} title={expect === "delete" ? t("delete") : t("remove")}>
			<Stack data-things-confirm={expect} gap="medium">
				<Text>{expect === "delete" ? t("confirmDelete", name) : t("confirmRemove", name)}</Text>
				<ActionError text={action.error} />
				<Stack direction="row" gap="small">
					<Button
						data-things-confirm-yes=""
						disabled={action.pending}
						onClick={() =>
							action.run(async (ctx) => {
								try {
									await onConfirm(ctx);
								} catch (failure) {
									// What was the second link is the last one now: ask again, with Delete.
									if (expect === "remove" && isLastLink(failure)) {
										onLastLink();
										return;
									}
									throw failure;
								}
								host.openTarget({ kind: "workspace", workspace }, "settings");
							})
						}
						semantic="negative"
					>
						{expect === "delete" ? t("delete") : t("remove")}
					</Button>
					<Button hierarchy="secondary" onClick={sheet.close}>
						{t("cancel")}
					</Button>
				</Stack>
			</Stack>
		</SheetFrame>
	);
}

/** Whether `failure` is the store's refusal of a Remove on what became the last link (its message's key). */
function isLastLink(failure: unknown): boolean {
	return messageOf(failure)?.key === "lastLink";
}
