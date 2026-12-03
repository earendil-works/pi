// The things components' probe page (`plugins/things/test/*-view tests`): the page's one slot showing one component as
// written, chosen by the address's `?probe=` (`settings`, `settings-thing`, `what`, `who`, `add`, `add-and-open` (its
// `onAdded` navigating to the thing made), `manage-what`, `manage-share`, `two-dialogs` (What is here's Manage and Add,
// each behind its own button), `who-may-cards` (Who may of `t` with `layout="cards"`, in a slot 300 px wide), `from`
// (of `?from=`, a workspace's id, none for here), `button`, `person` and `group` (the person or group views of `p` or
// `g` hosted, by the view order as a host's tab shows them), `person-details` (of `p`)) on workspace `w` (thing `t`,
// `of=notes` where it narrows);
// a dialog's close and add are shown (`[data-closed]`, `[data-added]`). Test code: plain elements around the
// components.

import { defineFacet, NotesKind } from "@earendil-works/p4/v1";
import {
	AddThing,
	FromLabel,
	HostedView,
	ManageDialog,
	navigate,
	PageRoot,
	PersonDetails,
	Settings,
	SettingsButton,
	ShareAndTicks,
	useRoute,
	WhatIsHere,
	WhoIsHere,
} from "@earendil-works/p4/v1/web";
import { useEffect, useRef, useState } from "react";

export default defineFacet((_host, self) => {
	self.contribute(PageRoot, ThingsProbe);
});

/** The component the address names. */
function ThingsProbe() {
	const route = useRoute();
	const query = new URLSearchParams(location.search);
	const w = query.get("w") ?? "";
	const t = query.get("t") ?? "";
	const of = query.get("of") === "notes" ? NotesKind : undefined;
	const party = { p: query.get("p") ?? "", g: query.get("g") ?? "" };
	return (
		<main data-things-probe={route.kind}>
			<Probe of={of} party={party} probe={query.get("probe") ?? ""} t={t} w={w} from={query.get("from")} />
		</main>
	);
}

/** One component. */
function Probe({
	probe,
	w,
	t,
	of,
	from,
	party,
}: {
	readonly probe: string;
	readonly w: string;
	readonly t: string;
	readonly party: { readonly p: string; readonly g: string };
	readonly of: typeof NotesKind | undefined;
	readonly from: string | null;
}) {
	switch (probe) {
		case "settings":
			return <Settings target={{ kind: "workspace", workspace: w }} />;
		case "settings-thing":
			return <Settings target={{ kind: "thing", workspace: w, thing: t }} />;
		case "what":
			return <WhatIsHere of={of} workspace={w} />;
		case "who":
			return <WhoIsHere workspace={w} />;
		case "add-and-open":
			return (
				<Dialog
					render={(close, added) => (
						<AddThing
							workspace={w}
							onClose={close}
							onAdded={(id) => {
								added(id);
								navigate(`/w/${w}/t/${id}`);
							}}
						/>
					)}
				/>
			);
		case "add":
			return (
				<Dialog render={(close, added) => <AddThing of={of} onAdded={added} onClose={close} workspace={w} />} />
			);
		case "manage-what":
			return <Dialog render={(close) => <ManageDialog onClose={close} part="what" workspace={w} />} />;
		case "two-dialogs":
			return (
				<>
					<Dialog
						closed
						name="manage"
						render={(close) => <ManageDialog onClose={close} part="what" workspace={w} />}
					/>
					<Dialog
						closed
						name="add"
						render={(close, added) => <AddThing onAdded={added} onClose={close} workspace={w} />}
					/>
				</>
			);
		case "manage-share":
			return <Dialog render={(close) => <ManageDialog onClose={close} part="share" thing={t} workspace={w} />} />;
		case "who-may-cards":
			return (
				<div style={{ width: 300 }}>
					<ShareAndTicks layout="cards" thing={t} workspace={w} />
				</div>
			);
		case "from":
			return <FromLabel from={from} />;
		case "button":
			return <SettingsButton workspace={w} />;
		case "person":
			return (
				<HostedView
					onPiece={() => {}}
					piece={[]}
					target={{ kind: "person", workspace: w, person: party.p }}
					view="things.person"
				/>
			);
		case "group":
			return (
				<HostedView
					onPiece={() => {}}
					piece={[]}
					target={{ kind: "group", workspace: w, group: party.g }}
					view="things.group"
				/>
			);
		case "person-details":
			return <PersonDetails person={party.p} />;
		default:
			return null;
	}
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
	readonly render: (close: () => void, added: (thing: string) => void) => React.ReactNode;
	readonly name?: string;
	readonly closed?: boolean;
}) {
	const [state, setState] = useState<{ open: boolean; added: string }>({ open: !closed, added: "" });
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
