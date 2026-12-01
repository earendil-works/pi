// The "Max roam" workspace view (area `page`): the whole p2 Elanor app around a workspace's sessions. p2 Elanor's shell
// (sidebar with the session list, "+ New", Settings) frames p2 Elanor's conversation UI; selecting rows and making
// sessions drive p3's things ("things.contents" for what is here, `Workspace.make` for a new session). The selection is
// page state: a plugin reload keeps it.
//
// The default: as the only registered workspace view this is what every workspace would open with (`Chosen` falls back
// to the first registered view). Only a workspace whose own `view` names this one gets the p2 Elanor app by default;
// any other falls through to the Settings view, exactly as before this plugin. Opening a workspace with "Open with… →
// Max roam" adopts it as that workspace's own view (one `configure`, by a caller who may Configure): from then on the
// workspace opens as the p2 Elanor app, whatever the root workspace would say.

import {
	BACKGROUND_CONTEXT,
	type Context,
	SessionObject,
	Workspace,
	WorkspaceChildren,
	WorkspaceContents,
	withGranted,
} from "@earendil-works/p3/v1";
import type { ThingViewProps } from "@earendil-works/p3/v1/web";
import {
	redirect,
	targetPath,
	useHold,
	useLive,
	usePageState,
	useRoute,
	useScreenId,
	useWatch,
} from "@earendil-works/p3/v1/web";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChatView } from "./chat/chat-view.tsx";
import { RoamComposer } from "./composer.tsx";
import { type FirstMessage, RoamSessionView } from "./session-view.tsx";
import { NewSessionPane, Shell, type SidebarSession } from "./shell/index.ts";

const SESSION_KIND = "sessions.session";
const MACHINE_KIND = "environments.machine";
const VIEW = "max-roam.workspace";

/** Holds session `session` just long enough to archive it, then reports done: a row's menu action. */
function ArchiveAction(props: { readonly session: string; readonly onDone: () => void }) {
	const held = withGranted(
		useLive(useHold(SessionObject, { workspace: props.session, thing: props.session })),
		"archive",
	);
	const started = useRef(false);
	const { onDone } = props;
	useEffect(() => {
		if (held === undefined || started.current) return;
		started.current = true;
		void held
			.archive(BACKGROUND_CONTEXT)
			.catch(() => {})
			.finally(onDone);
	}, [held, onDone]);
	return null;
}

/**
 * The workspace `thing` in this view, or what it would have shown without this plugin: the p2 Elanor app only where the
 * workspace's own `view` names it or the route asks for it (which adopts it as the workspace's own).
 */
export function RoamWorkspaceView(props: ThingViewProps) {
	const workspace = props.thing;
	const route = useRoute();
	const explicit = route.kind === "target" && route.view === VIEW;
	const held = useLive(useHold(Workspace, { workspace }));
	const info = useWatch(held?.info);
	const configurer = withGranted(held, "configure");
	// Opened by name ("Open with…"): the workspace adopts this view as its own, once, where the caller may.
	const adopted = useRef(false);
	useEffect(() => {
		if (!explicit || adopted.current || configurer === undefined || info === undefined) return;
		if (info.view === VIEW) return;
		adopted.current = true;
		void configurer.configure({ thing: workspace, view: VIEW }, BACKGROUND_CONTEXT).catch(() => {});
	}, [explicit, configurer, info, workspace]);
	const shell = explicit || info?.view === VIEW;
	// Not this workspace's view: back to what the workspace opened with before this plugin, its Settings view (with
	// the navigator). A redirect, not a render: the chrome lays the page out by the shown view's area.
	useEffect(() => {
		if (info !== undefined && !shell) redirect(targetPath({ kind: "workspace", workspace }, { settings: true }));
	}, [info, shell, workspace]);
	const maker = withGranted(held, "make");
	const makes = useWatch(held?.makes);
	const screen = useScreenId();
	const contents = useWatch(useLive(useHold(WorkspaceContents, { workspace, view: screen }))?.list);
	// Sessions are the workspace's children (sub-workspaces), not its contents.
	const children = useWatch(useLive(useHold(WorkspaceChildren, { workspace, view: screen }))?.list);
	const rows = useMemo(() => (contents?.rows ?? []).filter((row) => !row.hidden), [contents]);
	const sessions = useMemo<readonly SidebarSession[] | undefined>(
		() =>
			children === undefined
				? undefined
				: children.rows
						.filter((row) => row.kind === SESSION_KIND)
						.map((row) => ({ id: row.workspace, title: row.name })),
		[children],
	);
	const machine = useMemo(() => rows.find((row) => row.kind === MACHINE_KIND)?.thing, [rows]);
	const [selected, setSelected] = usePageState<string | undefined>(`max-roam.selected.${workspace}`, undefined);
	// The chosen row must still be here (archived or unlinked rows leave the list).
	const open = selected !== undefined && sessions?.some((session) => session.id === selected) ? selected : undefined;
	const title = sessions?.find((session) => session.id === open)?.title;
	// The new-session screen's folder, and the first message a just-made session sends once its transcript admits it.
	const [folder, setFolder] = useState("");
	const [first, setFirst] = useState<{ readonly session: string } & FirstMessage>();
	const [archiving, setArchiving] = useState<readonly string[]>([]);
	// A refused make rejects: the composer puts the message back and says why above its field.
	const create = async (by: NonNullable<typeof maker>, text: string, ctx: Context) => {
		// A folder names where the session works; `Location.folder` is required, so without one (or without a machine to
		// pin it to) the kind's own default applies (a folder of the session's own).
		const named = folder.trim();
		const location = named !== "" && machine !== undefined ? { machine, folder: named } : undefined;
		// The kind's create input is an object, required even when empty.
		const session = await by.make({ kind: SESSION_KIND, input: location === undefined ? {} : { location } }, ctx);
		setFirst({ session, text, requestId: crypto.randomUUID() });
		setFolder("");
		setSelected(session);
	};
	// The first message's send, kept with it: a session view mounted again meanwhile shows that send, never a second one.
	// Settled, whatever its answer (a refusal is the composer's to show), it is done.
	const firstSent = useCallback((session: string, sent: Promise<unknown>) => {
		setFirst((now) => (now?.session === session ? { ...now, sent } : now));
		const done = () => setFirst((now) => (now?.session === session ? undefined : now));
		void sent.then(done, done);
	}, []);
	// Nothing while the workspace is unknown or the redirect above is on its way.
	if (!shell) return null;
	return (
		<div data-max-roam="" style={{ blockSize: "100%", minBlockSize: 0 }}>
			{archiving.map((id) => (
				<ArchiveAction
					key={id}
					session={id}
					onDone={() => setArchiving((now) => now.filter((each) => each !== id))}
				/>
			))}
			<Shell
				data={{
					sessions,
					selected: open,
					onSelect: (id: string) => setSelected(id),
					onNew: () => setSelected(undefined),
					onRename:
						configurer === undefined
							? undefined
							: (id: string, title: string) => {
									void configurer.configure({ thing: id, name: title }, BACKGROUND_CONTEXT).catch(() => {});
								},
					onArchive: (id: string) => setArchiving((now) => (now.includes(id) ? now : [...now, id])),
				}}
			>
				{open !== undefined ? (
					<RoamSessionView
						key={open}
						session={open}
						title={title}
						firstMessage={first?.session === open ? first : undefined}
						onFirstMessageSent={firstSent}
					/>
				) : (
					<NewSessionPane folder={folder} onFolderChange={setFolder}>
						<ChatView>
							{/* Who may not make a session here gets no composer (Max's Composer spec). */}
							{maker !== undefined && (makes ?? []).includes(SESSION_KIND) ? (
								<RoamComposer
									draft={`${workspace}.new-session`}
									send={(text, ctx) => create(maker, text, ctx)}
									workspace={workspace}
								/>
							) : null}
						</ChatView>
					</NewSessionPane>
				)}
			</Shell>
		</div>
	);
}
