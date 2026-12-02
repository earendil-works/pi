// The things components' probe page (`plugins/things/test/*-view tests`): the page's one slot showing one component
// as written, chosen by the address's `?probe=` (`settings`, `settings-thing`, `what`, `who`, `add`, `add-and-open`
// (its `onAdded` navigating to the thing made), `manage-what`, `manage-share`, `who-may-cards` (Who may of `t` with
// `layout="cards"`, in a slot 300 px wide), `from`, `button`) on workspace `w` (thing `t`, `of=notes` where it
// narrows); a dialog's close and add are shown (`[data-closed]`, `[data-added]`). Test code: plain elements around the
// components.

import { defineFacet, NotesKind, type Origin } from "@earendil-works/p4/v1";
import {
	AddThing,
	FromLabel,
	ManageDialog,
	navigate,
	PageRoot,
	Settings,
	SettingsButton,
	ShareAndTicks,
	useRoute,
	WhatIsHere,
	WhoIsHere,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";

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
	return (
		<main data-things-probe={route.kind}>
			<Probe of={of} probe={query.get("probe") ?? ""} t={t} w={w} origin={query.get("origin") ?? ""} />
		</main>
	);
}

/** One component. */
function Probe({
	probe,
	w,
	t,
	of,
	origin,
}: {
	readonly probe: string;
	readonly w: string;
	readonly t: string;
	readonly of: typeof NotesKind | undefined;
	readonly origin: string;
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
		case "manage-share":
			return <Dialog render={(close) => <ManageDialog onClose={close} part="share" thing={t} workspace={w} />} />;
		case "who-may-cards":
			return (
				<div style={{ width: 300 }}>
					<ShareAndTicks layout="cards" thing={t} workspace={w} />
				</div>
			);
		case "from":
			return <FromLabel origin={JSON.parse(origin) as Origin} />;
		case "button":
			return <SettingsButton workspace={w} />;
		default:
			return null;
	}
}

/** A dialog, open until it closes (`[data-closed]`); what it added is shown (`[data-added]`). */
function Dialog({
	render,
}: {
	readonly render: (close: () => void, added: (thing: string) => void) => React.ReactNode;
}) {
	const [state, setState] = useState<{ open: boolean; added: string }>({ open: true, added: "" });
	return (
		<>
			<button type="button" data-open-dialog onClick={() => setState({ ...state, open: true })}>
				open
			</button>
			{state.open ? (
				render(
					() => setState({ ...state, open: false }),
					(added) => setState({ open: false, added }),
				)
			) : (
				<p data-closed />
			)}
			<p data-added>{state.added}</p>
		</>
	);
}
