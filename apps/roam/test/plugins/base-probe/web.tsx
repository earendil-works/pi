// The base probe's page: component tokens (`component`), `useLinks` under a provider (`host`), two readers of one
// Counter (`held`), a hold with invalid params (`refused`), a reader of a member it never uses (`unused`), and a
// reader of `useNarrowViewport` (`viewport`). Sheets and links use the separate navigation probe.

import { defineFacet, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	Components,
	componentOf,
	plugin,
	useHeld,
	useLinks,
	useNarrowViewport,
	type ViewHost,
	ViewHostProvider,
} from "@earendil-works/pi-roam/v1/web";
import { PageRoot, useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useState } from "react";
import { Counter } from "./contract.ts";

/** The probe's names on the page: its component tokens. */
const baseProbeWeb = plugin("roam-test-base-probe");

/** A token with an implementation (below). */
const Placed = baseProbeWeb.component<{ readonly label: string }>("placed");

/** A token no plugin implements. */
const Unplaced = baseProbeWeb.component<{ readonly label: string }>("unplaced");

export default defineFacet((_host, self) => {
	self.contribute(PageRoot, BaseProbe);
	self.contribute(Components, [componentOf(Placed, ({ label }) => <p data-placed>{label}</p>)]);
});

/** The probe the address names. */
function BaseProbe() {
	const route = useRoute();
	const probe = new URLSearchParams(location.search).get("probe");
	return (
		<main data-base-probe={route.kind}>
			{probe === "component" && <ComponentProbe />}
			{probe === "host" && <HostProbe />}
			{probe === "held" && <HeldProbe />}
			{probe === "unused" && <UnusedProbe />}
			{probe === "refused" && <RefusedProbe />}
			{probe === "viewport" && <ViewportProbe />}
		</main>
	);
}

/** Tokens rendered as written. */
function ComponentProbe() {
	return (
		<div data-component-probe>
			<Placed label="placed" />
			<Unplaced label="unplaced" />
		</div>
	);
}

/** A provider that records what its part asks, each call counted (`data-recorded`: the count and the last call). */
function HostProbe() {
	const [recorded, setRecorded] = useState({ calls: 0, last: "" });
	const opening: ViewHost = {
		open: (target, to) =>
			setRecorded((was) => ({ calls: was.calls + 1, last: `open:${target.workspace}:${to?.kind ?? "view"}` })),
	};
	return (
		<>
			<ViewHostProvider value={opening}>
				<OpenButton name="provided" />
			</ViewHostProvider>
			<p data-recorded>{`${recorded.calls} ${recorded.last}`}</p>
		</>
	);
}

/**
 * `useNarrowViewport`'s reader, mounted until `[data-viewport-unmount]` is clicked: its form (`data-viewport`) and a
 * count it renders again for at each click on it, nothing to do with the viewport.
 */
function ViewportProbe() {
	const [shown, setShown] = useState(true);
	return (
		<>
			<button type="button" data-viewport-unmount onClick={() => setShown(false)}>
				unmount
			</button>
			{shown ? <ViewportReader /> : null}
		</>
	);
}

/** Its form and a count of its renders by click. */
function ViewportReader() {
	const narrow = useNarrowViewport();
	const [count, setCount] = useState(0);
	return (
		<button
			type="button"
			data-viewport={narrow ? "phone" : "wide"}
			data-count={count}
			onClick={() => setCount(count + 1)}
		>
			{count}
		</button>
	);
}

/** Buttons asking the nearest view host to open workspace `w2`'s Settings, and to replace what shows with it. */
function OpenButton({ name }: { readonly name: string }) {
	const links = useLinks();
	const w2 = { kind: "workspace", workspace: "w2" as WorkspaceId } as const;
	return (
		<>
			<button type="button" data-open-target={name} onClick={() => links.open(w2, { kind: "settings" })}>
				{name}
			</button>
			<button type="button" data-replace-target={name} onClick={() => links.replace(w2, { kind: "settings" })}>
				{`${name} replace`}
			</button>
		</>
	);
}

/** Two components holding one `Counter`, shown or not. */
function HeldProbe() {
	const [shown, setShown] = useState(true);
	return (
		<>
			<button type="button" data-held-toggle onClick={() => setShown(!shown)}>
				toggle
			</button>
			{shown && <HeldCounter name="first" />}
			{shown && <HeldCounter name="second" />}
		</>
	);
}

/**
 * A reader of `Counter { id: "y" }` reading `made` and never using it, shown until `[data-unused-unmount]` is clicked:
 * its hold's state alone shows (`data-unused`), so the read member is reported when it unmounts or the page hides.
 */
function UnusedProbe() {
	const [shown, setShown] = useState(true);
	return (
		<>
			<button type="button" data-unused-unmount onClick={() => setShown(false)}>
				unmount
			</button>
			{shown ? <UnusedReader /> : null}
		</>
	);
}

/** Reads `made` and uses nothing of the hold but its state. */
function UnusedReader() {
	const hold = useHeld(Counter, { id: "y" }, MADE);
	return <p data-unused={hold.kind} />;
}

/** `Counter { id: "x" }` through `useHeld`: how many objects the server made. */
function HeldCounter({ name }: { readonly name: string }) {
	const hold = useHeld(Counter, { id: "x" }, MADE);
	const made = hold.kind === "ready" ? hold.held.data.made : undefined;
	return <p data-held={name}>{made === undefined ? "" : String(made)}</p>;
}

/** What a counter's reader reads. */
const MADE = ["made"] as const;

/** Two readers of one refused hold, then none, then one. */
function RefusedProbe() {
	const [readers, setReaders] = useState(2);
	return (
		<>
			<button type="button" data-refused-toggle onClick={() => setReaders(0)}>
				none
			</button>
			<button type="button" data-refused-one onClick={() => setReaders(1)}>
				one
			</button>
			{readers >= 1 ? <RefusedReader /> : null}
			{readers >= 2 ? <RefusedReader /> : null}
		</>
	);
}

/** `Counter` with params its schema refuses (`id` a number): the host refuses the hold. */
function RefusedReader() {
	const hold = useHeld(Counter, { id: 1 } as never, MADE);
	return hold.kind === "failed" ? <p data-refused /> : null;
}
