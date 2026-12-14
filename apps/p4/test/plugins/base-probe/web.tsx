// The base probe's page: the page's one slot filled with what the base's page pieces' browser tests drive, chosen by
// the address's `?probe=`: `component` (a component token rendered as written, one with no implementation rendering
// nothing), `sheets` (two components opening sheets with one id, in `SheetFrame`; a sheet's address replaced in place
// while it is open; two replaces or pushes in a row; the owners unmounted; a sheet's close and a navigation in one task,
// to the address shown and to another; a menu's open state; a late open from the continuation of the owners' unmount,
// right after its commit, its outcome in `data-late`), `host` (`useLinks().open` and `replace` under a provider),
// `held` (two components holding one `Counter` through `useHeld`, unmounted and mounted again), `hosts` (one reader
// moved from one Chord host to another: each render's host and value kept in `window.heldReads`), `refused` (two
// readers of one hold the host refuses, its params outside the schema; hidden and one shown again), `viewport` (a
// reader of `useNarrowViewport`, rendering again on a click, and unmounted), `links` (links the base's listener follows
// or leaves to the browser: to an address of the page's own, under the link base, prevented by a handler, with a
// target, a download, a fragment of this page, elsewhere, to a plugin's or the base's route, one its own handler
// removes, an editable one, one targeting `_SELF`, and an Elanor menu's link item that closes on a click), `unused` (a
// reader of a member it never uses, unmounted on a click). Test code:
// plain elements where Elanor's would add nothing to what is tested.

import { Menu } from "@earendil-works/elanor-react";
import {
	BACKGROUND_CONTEXT,
	constant,
	createHost,
	defineFacet,
	type Host,
	type P4Principal,
	Server,
	str,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import {
	Components,
	componentOf,
	HostProvider,
	navigate,
	plugin,
	redirect,
	SheetFrame,
	useHeld,
	useLinkHref,
	useLinks,
	useNarrowViewport,
	usePopup,
	useSheet,
	type ViewHost,
	ViewHostProvider,
} from "@earendil-works/p4/v1/web";
import { PageRoot, useRoute } from "@earendil-works/p4/v1/web/kit";
import { startTransition, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Counter } from "./contract.ts";

/** The probe's names on the page: its component tokens. */
const baseProbeWeb = plugin("p4-test-base-probe");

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
			{probe === "sheets" && <SheetsProbe />}
			{probe === "host" && <HostProbe />}
			{probe === "held" && <HeldProbe />}
			{probe === "unused" && <UnusedProbe />}
			{probe === "hosts" && <HostsProbe />}
			{probe === "refused" && <RefusedProbe />}
			{probe === "viewport" && <ViewportProbe />}
			{probe === "links" && <LinksProbe />}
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

/**
 * Two components opening sheets with one id; the second opens a second sheet over its first. Outside them: two
 * replaces in a row, two pushes in a row, and the owners unmounted (`data-unmount`).
 */
function SheetsProbe() {
	const [mounted, setMounted] = useState(true);
	// Owner a's `open` and its layout cleanup's signal, for the late open.
	const late = useRef<Late>({ open: undefined, left: undefined });
	const [outcome, setOutcome] = useState<string>();
	const openLate = () => {
		const left = new Promise<void>((resolve) => {
			late.current.left = resolve;
		});
		const open = late.current.open!;
		startTransition(() => setMounted(false));
		// Right after the unmount's commit (its layout cleanup), before its passive effects.
		void left.then(() => {
			let ended = 0;
			open("same", { ended: () => ended++ });
			setOutcome(`${history.state?.p4sheet === undefined ? "nothing pushed" : "pushed"}, ended ${ended}`);
		});
	};
	return (
		<>
			{mounted ? (
				<>
					<SheetOwner name="a" late={late.current} />
					<SheetOwner name="b" />
				</>
			) : (
				<p data-unmounted />
			)}
			{outcome === undefined ? null : <p data-late>{outcome}</p>}
			<button type="button" data-open-late onClick={openLate}>
				unmount, then open late
			</button>
			<button
				type="button"
				data-replace-twice
				onClick={() => {
					redirect("/w/pi?probe=sheets&v=1");
					redirect("/w/pi?probe=sheets&v=2");
				}}
			>
				replace twice
			</button>
			<button
				type="button"
				data-push-twice
				onClick={() => {
					navigate("/first");
					navigate("/w/pi?probe=sheets&newest=1");
				}}
			>
				push twice
			</button>
			<button type="button" data-unmount onClick={() => setMounted(false)}>
				unmount
			</button>
		</>
	);
}

/** Owner a's `open` as its last commit had it, and what its layout cleanup tells. */
type Late = {
	open: ((id: string, options?: { readonly ended?: () => void }) => void) | undefined;
	left: (() => void) | undefined;
};

/**
 * One component's sheets: "same", and "over" opened from inside it; a close and a navigation in one task; a menu's
 * open state (`usePopup`), shown while open.
 */
function SheetOwner({ name, late }: { readonly name: string; readonly late?: Late }) {
	const sheet = useSheet();
	const popup = usePopup();
	useLayoutEffect(() => {
		if (late === undefined) return;
		late.open = sheet.open;
		return () => late.left?.();
	}, [late, sheet.open]);
	return (
		<section data-owner={name}>
			<button type="button" data-open onClick={() => sheet.open("same")}>
				open
			</button>
			<button type="button" data-open-popup onClick={() => popup.onOpenChange(true)}>
				menu
			</button>
			{popup.open ? <p data-popup-open={name} /> : null}
			<button
				type="button"
				data-close-and-stay
				onClick={() => {
					sheet.open("same");
					sheet.close();
					navigate(location.pathname + location.search);
				}}
			>
				open, close and go where it is
			</button>
			<button
				type="button"
				data-close-and-go
				onClick={() => {
					sheet.open("same");
					sheet.close();
					navigate("/w/pi?probe=sheets&v=b");
				}}
			>
				open, close and go elsewhere
			</button>
			{sheet.isOpen("same") && (
				<SheetFrame title={`sheet ${name}`} onClose={sheet.close}>
					<div data-sheet={name}>
						<button type="button" data-normalize onClick={() => redirect("/w/pi?probe=sheets&v=canonical")}>
							normalize
						</button>
						<button type="button" data-open-over onClick={() => sheet.open("over")}>
							over
						</button>
						<button type="button" data-finish onClick={() => navigate("/w/done")}>
							finish
						</button>
					</div>
				</SheetFrame>
			)}
			{sheet.isOpen("over") && (
				<SheetFrame title={`over ${name}`} onClose={sheet.close}>
					<div data-sheet-over={name} />
				</SheetFrame>
			)}
		</section>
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

/** A local object per host, its value the host's name. */
const Who = baseProbeWeb.local("who", { version: 1, params: {}, members: { who: str() } });

/** Two Chord hosts of the page's own, each serving `Who` as its name; one reader under the first, then the second. */
function HostsProbe() {
	const [hosts, setHosts] = useState<readonly Host<P4Principal>[] | undefined>(undefined);
	const [at, setAt] = useState(0);
	useEffect(() => {
		const made = ["A", "B"].map((name) => {
			const host = createHost<P4Principal>({ address: Server(), principal: { kind: "server" }, onError: () => {} });
			void host.load(
				[{ name: "who", facet: defineFacet((served) => served.serve(Who, () => ({ who: constant(name) }))) }],
				BACKGROUND_CONTEXT,
			);
			return host;
		});
		setHosts(made);
		return () => {
			for (const host of made) void host.close(BACKGROUND_CONTEXT);
		};
	}, []);
	if (hosts === undefined) return null;
	return (
		<>
			<button type="button" data-switch-host onClick={() => setAt(1)}>
				B
			</button>
			<HostProvider host={hosts[at]!}>
				<WhoReader host={at === 0 ? "A" : "B"} />
			</HostProvider>
		</>
	);
}

/** What a counter's reader reads. */
const MADE = ["made"] as const;

/** `Who` through `useHeld` under the nearest host, each render's (host, value) kept. */
function WhoReader({ host }: { readonly host: string }) {
	const hold = useHeld(Who, {}, WHO);
	const who = hold.kind === "ready" ? hold.held.data.who : "";
	const kept = globalThis as { heldReads?: [string, string][] };
	kept.heldReads ??= [];
	kept.heldReads.push([host, who]);
	return <span data-who={who} />;
}

/** What `Who`'s reader reads. */
const WHO = ["who"] as const;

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

/**
 * Links, each marked `data-link` by what it is, one per line, the menu first; the base's listener follows `plain`,
 * `based`, `removed`, `self` and `menu` alone.
 */
function LinksProbe() {
	const href = useLinkHref();
	const [removed, setRemoved] = useState(false);
	return (
		<ul>
			<li>
				<LinkMenu href={href("/me?menu=1")} />
			</li>
			<li>
				<a data-link="plain" href="/me?plain=1">
					plain
				</a>
			</li>
			<li>
				<a data-link="based" href={href("/me?based=1")}>
					under the link base
				</a>
			</li>
			<li>
				<a data-link="prevented" href="/me?prevented=1" onClick={(event) => event.preventDefault()}>
					prevented
				</a>
			</li>
			<li>
				{removed ? null : (
					// Gone from the document, synchronously, before the click reaches the document's listeners.
					<a data-link="removed" href="/me?removed=1" onClick={() => flushSync(() => setRemoved(true))}>
						removed by its own handler
					</a>
				)}
			</li>
			<li>
				<a contentEditable data-link="editable" href="/me?editable=1" suppressContentEditableWarning>
					editable
				</a>
			</li>
			<li>
				<a data-link="self" href="/me?self=1" target="_SELF">
					its own target
				</a>
			</li>
			<li>
				<a data-link="blank" href="/me?blank=1" rel="noopener" target="_blank">
					blank
				</a>
			</li>
			<li>
				<a data-link="top" href="/me?top=1" target="_top">
					top
				</a>
			</li>
			<li>
				<a data-link="download" download href="/me?download=1">
					download
				</a>
			</li>
			<li>
				<a data-link="hash" href="#here">
					hash
				</a>
			</li>
			<li>
				<a data-link="other" href="https://other.example/me">
					elsewhere
				</a>
			</li>
			<li>
				<a data-link="plugin" href="/x/pi.notes/export">
					a plugin's route
				</a>
			</li>
			<li>
				<a data-link="base-route" href="/_p4/probe">
					the base's route
				</a>
			</li>
		</ul>
	);
}

/** An Elanor menu whose one item is a link at `href`, closing the menu on a click. */
function LinkMenu({ href }: { readonly href: string }) {
	return (
		<Menu.Root {...usePopup()}>
			<Menu.Trigger data-link-menu="">menu</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner>
					<Menu.Popup data-link-menu-popup="">
						<Menu.LinkItem closeOnClick data-link="menu" href={href}>
							in a menu
						</Menu.LinkItem>
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}
