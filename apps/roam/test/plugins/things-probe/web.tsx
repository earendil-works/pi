// The things components' probe page (`plugins/things/test/*-view tests`): the page's one slot showing one component as
// written, chosen by the address's `?probe=` (`settings`, `settings-thing`, `settings-hosted` and
// `settings-thing-hosted` (the same as an app with Move, Archive and Delete of its own hosts them: `manage` Opens with
// and Inherit things only, as the coding app's place faces), `settings-part-read-only` (thing `t`'s
// Settings part shown read-only, as a level's screen shows a thing from above), `share`, `add` (AddThing open, narrowed
// by `of`), `add-closed` and `add-opens` (AddThing behind its button, `[data-open-dialog="add"]`, the second with
// `opens`), `add-override` (AddThing opened on the make form of `?kind=`, overriding thing `t`: Override here),
// `add-and-open` (its `onAdded` navigating to the thing made), `add-start` (on the make form of `?start=`, overriding
// `?overrides=`), `manage-share`, `two-dialogs` (Share's Manage and Add, each behind its own button), `share-thing`,
// `from` (of `?from=`, a workspace's id, none for here), `text-row` (`?text=` in a `TextRow` as it is,
// `[data-probe-text="clamped"]`, and whole, `[data-probe-text="whole"]`), `person` and `group` (the person or group views of `p` or `g`
// hosted, by the view order as a host's tab shows them; `useLinks().open` from inside shows that target there instead, as a
// host's tabs do), `person-details` (of `p`), `unused` (a reader of `w`'s info that uses nothing of it but its state:
// `onPages` must report it, `test/page-tools.test.ts`)) on workspace `w` (thing `t`, `of=documents` or `of=providers` where it
// narrows); the page's holds rendered as every frame renders them (the command menu among them); a dialog's close and
// add are shown (`[data-closed]`, `[data-added]`); `window.titleReads` counts the host's reads of the plugins' titles
// registry (one per subscriber: what a list of people reads it with). Test code: plain elements around the components.

import {
	defineFacet,
	type GroupId,
	type KindName,
	type PersonId,
	type ThingId,
	type ThingOrWorkspaceId,
	type ViewId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import {
	AddThing,
	HostedView,
	ManageDialog,
	navigate,
	PersonDetails,
	RowList,
	Settings,
	Share,
	type Target,
	TextRow,
	ThingPart,
	useHost,
	useRegistry,
	useWorkspace,
	ViewHostProvider,
} from "@earendil-works/pi-roam/v1/web";
import { MeAddress } from "@earendil-works/pi-roam/v1/web/chrome";
import { FromLabel, PageHolds, PageRoot, useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useEffect, useMemo, useRef, useState } from "react";

export default defineFacet((host, self) => {
	// The probe is the page's root in the chrome's place, which says where the person's settings are in the address.
	host.serve(MeAddress, { compose: () => ({ format: (at) => [at.kind === "section" ? at.name : at.kind] }) });
	self.contribute(PageRoot, ThingsProbe);
});

/** What `?of=` narrows a component to: documents, or the model providers' interface. */
const OF: Readonly<Record<string, typeof DocumentKind | typeof ModelProvider>> = {
	documents: DocumentKind,
	providers: ModelProvider,
};

/** What an app with its own Move, Archive and Delete offers on its Settings faces (the coding app's choice). */
const HOSTED = ["opensWith", "inheritThings"] as const;

/** The page's window with the probe's counter of reads of the plugins' titles. */
type Counted = Window & { titleReads?: number };

/** The component the address names. */
function ThingsProbe() {
	const route = useRoute();
	countTitleReads(useHost());
	const query = new URLSearchParams(location.search);
	// The address is where the probe's ids come from: made here, once.
	const w = (query.get("w") ?? "") as WorkspaceId;
	const t = (query.get("t") ?? "") as ThingId;
	const of = OF[query.get("of") ?? ""];
	const party = { p: (query.get("p") ?? "") as PersonId, g: (query.get("g") ?? "") as GroupId };
	const from = query.get("from");
	const text = query.get("text") ?? "";
	const kind = query.get("start");
	const overrides = query.get("overrides");
	const start =
		kind === null
			? undefined
			: overrides === null
				? { kind: kind as KindName }
				: { kind: kind as KindName, overrides: overrides as ThingId };
	const holds = useRegistry(PageHolds) ?? [];
	return (
		<>
			{/* The page's holds, as every frame renders them: the command menu's among them (the folder picker opens it). */}
			{holds.map(({ key, component: Hold }) => (
				<Hold key={key} />
			))}
			{/* Scrolls within the viewport (the page's root doesn't): a long component's last rows reachable, as in a pane. */}
			<main data-things-probe={route.kind} style={{ blockSize: "100dvh", overflow: "auto" }}>
				<Probe
					of={of}
					party={party}
					probe={query.get("probe") ?? ""}
					text={text}
					t={t}
					w={w}
					from={from === null ? null : (from as WorkspaceId)}
					start={start}
				/>
			</main>
		</>
	);
}

/** Counts on `window.titleReads` each read of the plugins' titles registry from `host` (wrapped once per page). */
function countTitleReads(host: ReturnType<typeof useHost>): void {
	const counted = window as Counted;
	if (counted.titleReads !== undefined) return;
	counted.titleReads = 0;
	const read = host.registry.bind(host);
	host.registry = ((registry, ctx) => {
		if (registry.name === "pi.things.plugin-titles") counted.titleReads = (counted.titleReads ?? 0) + 1;
		return read(registry, ctx);
	}) as typeof host.registry;
}

/** One component. */
function Probe({
	probe,
	w,
	t,
	of,
	from,
	start,
	party,
	text,
}: {
	readonly probe: string;
	readonly text: string;
	readonly w: WorkspaceId;
	readonly t: ThingId;
	readonly party: { readonly p: PersonId; readonly g: GroupId };
	readonly of: typeof DocumentKind | typeof ModelProvider | undefined;
	readonly from: WorkspaceId | null;
	readonly start: { readonly kind: KindName; readonly overrides?: ThingId } | undefined;
}) {
	switch (probe) {
		case "settings":
			return <Settings target={{ kind: "workspace", workspace: w }} />;
		case "settings-thing":
			return <Settings target={{ kind: "thing", workspace: w, thing: t }} />;
		case "settings-hosted":
			return <Settings manage={HOSTED} target={{ kind: "workspace", workspace: w }} />;
		case "settings-thing-hosted":
			return <Settings manage={HOSTED} target={{ kind: "thing", workspace: w, thing: t }} />;
		case "settings-part-read-only":
			return <ThingPart part="Settings" readOnly thing={t} workspace={w} />;
		case "share":
			return <Share workspace={w} />;
		case "add-and-open":
			return (
				<Dialog
					render={(close, added) => (
						<AddThing
							workspace={w}
							onClose={close}
							onAdded={(made) => {
								// A thing is made here (the probe offers things only).
								const thing = made.kind === "thing" ? made.thing : made.workspace;
								added(thing);
								navigate(`/w/${w}/t/${thing}`);
							}}
						/>
					)}
				/>
			);
		case "add":
			return (
				<Dialog
					render={(close, added) => (
						<AddThing
							kind={of}
							onAdded={(made) => added(made.kind === "thing" ? made.thing : made.workspace)}
							onClose={close}
							workspace={w}
						/>
					)}
				/>
			);
		case "add-closed":
			return (
				<Dialog
					closed
					name="add"
					render={(close, added) => (
						<AddThing
							onAdded={(made) => added(made.kind === "thing" ? made.thing : made.workspace)}
							onClose={close}
							workspace={w}
						/>
					)}
				/>
			);
		case "add-opens":
			return (
				<Dialog
					closed
					name="add"
					render={(close, added) => (
						<AddThing
							onAdded={(made) => added(made.kind === "thing" ? made.thing : made.workspace)}
							onClose={close}
							opens
							workspace={w}
						/>
					)}
				/>
			);
		case "add-override":
			return (
				<Dialog
					render={(close, added) => (
						<AddThing
							onAdded={(made) => added(made.kind === "thing" ? made.thing : made.workspace)}
							onClose={close}
							start={{ kind: new URLSearchParams(location.search).get("kind") as KindName, overrides: t }}
							workspace={w}
						/>
					)}
				/>
			);
		case "add-start":
			return (
				<Dialog
					render={(close, added) => (
						<AddThing
							onAdded={(made) => added(made.kind === "thing" ? made.thing : made.workspace)}
							onClose={close}
							start={start}
							workspace={w}
						/>
					)}
				/>
			);
		case "two-dialogs":
			return (
				<>
					<Dialog closed name="manage" render={(close) => <ManageDialog onClose={close} workspace={w} />} />
					<Dialog
						closed
						name="add"
						render={(close, added) => (
							<AddThing
								onAdded={(made) => added(made.kind === "thing" ? made.thing : made.workspace)}
								onClose={close}
								workspace={w}
							/>
						)}
					/>
				</>
			);
		case "manage-share":
			// No `t`: the workspace's own Share.
			return (
				<Dialog
					render={(close) => <ManageDialog onClose={close} workspace={w} {...(t === "" ? {} : { thing: t })} />}
				/>
			);
		case "share-thing":
			return <Share thing={t} workspace={w} />;
		case "from":
			return <FromLabel from={from} />;
		case "unused":
			return <UnusedRead workspace={w} />;
		case "text-row":
			return (
				<RowList>
					<TextRow data={{ "data-probe-text": "clamped" }} empty="" text={text} />
					<TextRow data={{ "data-probe-text": "whole" }} empty="" text={text} whole />
				</RowList>
			);
		case "person":
			return <Tab target={{ kind: "person", workspace: w, person: party.p }} />;
		case "group":
			return <Tab target={{ kind: "group", workspace: w, group: party.g }} />;
		case "person-details":
			return <PersonDetails person={party.p} />;
		default:
			return null;
	}
}

/** A person's or group's view hosted as a host's tab: a target opened inside replaces it (`[data-tab]`: its kind). */
function Tab({ target }: { readonly target: Target }) {
	const [shown, setShown] = useState<Target>(target);
	const host = useMemo(() => ({ open: (next: Target) => setShown(next) }), []);
	const view = (
		shown.kind === "person" ? "pi.things.person" : shown.kind === "group" ? "pi.things.group" : ""
	) as ViewId;
	return (
		<ViewHostProvider value={host}>
			<div data-tab={shown.kind}>
				<HostedView onPiece={() => {}} piece={[]} target={shown} view={view} />
			</div>
		</ViewHostProvider>
	);
}

/**
 * A dialog, open until it closes (`[data-closed]`), a button opening it again (`[data-open-dialog]`); what it added is
 * shown (`[data-added]`); `[data-dialog-effects]` counts the commits whose effects ran, the dialog's own first (React
 * runs a sibling's effects after those of the one before it), so a test waits for a dialog's open to have been asked.
 * `name` tells two apart (the attributes' value); `closed` starts it closed.
 */
function Dialog({
	render,
	name = "",
	closed = false,
}: {
	readonly render: (close: () => void, added: (made: ThingOrWorkspaceId) => void) => React.ReactNode;
	readonly name?: string;
	readonly closed?: boolean;
}) {
	const [state, setState] = useState<{ open: boolean; added: ThingOrWorkspaceId | "" }>({ open: !closed, added: "" });
	return (
		<>
			<button type="button" data-open-dialog={name} onClick={() => setState({ ...state, open: true })}>
				open
			</button>
			{state.open ? (
				render(
					() => setState({ ...state, open: false }),
					(added) => setState({ open: false, added }),
				)
			) : (
				<p data-closed={name} />
			)}
			<p data-added={name}>{state.added}</p>
			<EffectsRan name={name} />
		</>
	);
}

/** Counts its commits on `[data-dialog-effects]` once their effects ran (see `Dialog`). */
function EffectsRan({ name }: { readonly name: string }) {
	const marker = useRef<HTMLParagraphElement>(null);
	useEffect(() => {
		const element = marker.current!;
		element.dataset.dialogEffects = String(Number(element.dataset.dialogEffects ?? "0") + 1);
	});
	return <p data-dialog-effects-of={name} hidden ref={marker} />;
}

/** Reads workspace `workspace`'s info and uses nothing of it but its state: a member read and never used. */
function UnusedRead({ workspace }: { readonly workspace: WorkspaceId }) {
	return <p data-things-probe-unused={useWorkspace(workspace, ["info"]).kind} />;
}
