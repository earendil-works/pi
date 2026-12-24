// The navigation probe's page: sheets and links, with no server facet. The base probe's Counter keeps its server
// per case; these probes need only their own browser context and history. `?probe=sheets` opens two owners' sheets
// with one id and drives navigation, unmount and a late open. `?probe=links` gives the page's click listener links
// to follow or leave to the browser.

import { Menu } from "@earendil-works/elanor-react";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import {
	navigate,
	plugin,
	redirect,
	SheetFrame,
	useLinkHref,
	usePopup,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { PageRoot, useModalRouteHref, useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { startTransition, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

/** A modal route's id no plugin registers: a link to it moves the address alone. */
const ProbeModalRoute = plugin("roam-test-navigation-probe").modalRoute("probe");

export default defineFacet((_host, self) => {
	self.contribute(PageRoot, NavigationProbe);
});

function NavigationProbe() {
	const route = useRoute();
	const probe = new URLSearchParams(location.search).get("probe");
	return (
		<main data-navigation-probe={route.kind}>
			{probe === "sheets" && <SheetsProbe />}
			{probe === "links" && <LinksProbe />}
		</main>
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
			setOutcome(`${history.state?.roamSheet === undefined ? "nothing pushed" : "pushed"}, ended ${ended}`);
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

/**
 * Links, each marked `data-link` by what it is, one per line, the menu first; the base's listener follows `plain`,
 * `based`, `removed`, `self`, `modal-route` (over the page shown) and `menu` alone.
 */
function LinksProbe() {
	const href = useLinkHref();
	const modalRouteHref = useModalRouteHref();
	const [removed, setRemoved] = useState(false);
	return (
		<ul>
			<li>
				<LinkMenu href={href("/?menu=1")} />
			</li>
			<li>
				<a data-link="plain" href="/?plain=1">
					plain
				</a>
			</li>
			<li>
				<a data-link="based" href={href("/?based=1")}>
					under the link base
				</a>
			</li>
			<li>
				<a data-link="prevented" href="/?prevented=1" onClick={(event) => event.preventDefault()}>
					prevented
				</a>
			</li>
			<li>
				{removed ? null : (
					// Gone from the document, synchronously, before the click reaches the document's listeners.
					<a data-link="removed" href="/?removed=1" onClick={() => flushSync(() => setRemoved(true))}>
						removed by its own handler
					</a>
				)}
			</li>
			<li>
				<a contentEditable data-link="editable" href="/?editable=1" suppressContentEditableWarning>
					editable
				</a>
			</li>
			<li>
				<a data-link="self" href="/?self=1" target="_SELF">
					its own target
				</a>
			</li>
			<li>
				<a data-link="blank" href="/?blank=1" rel="noopener" target="_blank">
					blank
				</a>
			</li>
			<li>
				<a data-link="top" href="/?top=1" target="_top">
					top
				</a>
			</li>
			<li>
				<a data-link="download" download href="/?download=1">
					download
				</a>
			</li>
			<li>
				<a data-link="modal-route" href={modalRouteHref(ProbeModalRoute)}>
					a modal route over the page shown
				</a>
			</li>
			<li>
				<a data-link="hash" href="#here">
					hash
				</a>
			</li>
			<li>
				<a data-link="other" href="https://other.example/x">
					elsewhere
				</a>
			</li>
			<li>
				<a data-link="plugin" href="/x/pi.markdown-documents/save">
					a plugin's route
				</a>
			</li>
			<li>
				<a data-link="base-route" href="/_pi-roam/probe">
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
