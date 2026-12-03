// The page's entry (the base bundle the web surface builds from it at the first page request): Chord's page host with
// p3's web modules (the icons p3 offers among them), the host packages web facets import (`KINDS.web` in app.ts: React,
// React DOM, Elanor, the Base UI parts Elanor is built on, Marked) and the base's page facet, which serves the
// registries every page has (`PageRoot`, `PageConnection`, `Components`). It renders the one slot, `PageRoot`, which
// the chrome plugin fills; everything else on the page is a plugin. Light and dark follow the system through Elanor's
// tokens, so Chord's own themes are off.

import "./page.css";
import * as BaseUiAccordion from "@base-ui/react/accordion";
import * as BaseUiButton from "@base-ui/react/button";
import * as BaseUiCollapsible from "@base-ui/react/collapsible";
import * as BaseUiContextMenu from "@base-ui/react/context-menu";
import { CSPProvider } from "@base-ui/react/csp-provider";
import * as BaseUiMergeProps from "@base-ui/react/merge-props";
import * as BaseUiPopover from "@base-ui/react/popover";
import * as BaseUiTooltip from "@base-ui/react/tooltip";
import * as BaseUiUseRender from "@base-ui/react/use-render";
import { startPage } from "@earendil-works/chord/web";
import * as Elanor from "@earendil-works/elanor-react";
import * as v1 from "@earendil-works/p3/v1";
import { type ConnectionState, contribute, defineFacet, keyedEntries, type P3Principal } from "@earendil-works/p3/v1";
import * as v1web from "@earendil-works/p3/v1/web";
import { Components, HostProvider, PageConnection, PageRoot, useRegistry } from "@earendil-works/p3/v1/web";
import * as Marked from "marked";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import * as ReactDom from "react-dom";
import { createRoot } from "react-dom/client";

/** The connection's state, kept from the first report on: the page facet's object may go live after it. */
let connection: ConnectionState = "connecting";
let setConnection: ((state: ConnectionState) => void) | undefined;

/**
 * The base's page facet: `PageRoot` (the first by plugin name; a second is reported), `Components` (each
 * component's first contribution by plugin name) and `PageConnection`, which it contributes itself.
 */
const pageFacet = defineFacet((host) => {
	host.serve(PageRoot, {
		compose: ([first, ...others], { report }) => {
			for (const other of others) {
				report({ message: "a second page root is contributed", plugins: [first!.plugin, other.plugin] });
			}
			return first?.value;
		},
	});
	host.serve(Components, {
		compose: (table, { report }) =>
			keyedEntries(
				table,
				(entries) => Object.fromEntries(entries.map((entry) => [entry.token.name, entry])),
				report,
			),
	});
	host.serve(PageConnection, { compose: ([first]) => first?.value ?? "connecting" });
	contribute(host, "p3.page-connection", (self) => {
		const state = self.writable(connection);
		setConnection = (next) => state.set(next);
		self.contribute(PageConnection, state);
	});
});

/** The page: the chrome's root once its plugin loaded. */
function Root() {
	const Page = useRegistry(PageRoot);
	return Page === undefined ? null : <Page />;
}

void startPage<P3Principal>({
	connect: () => new WebSocket(`${location.origin.replace(/^http/, "ws")}/chord`),
	modules: {
		"@earendil-works/p3/v1": v1,
		"@earendil-works/p3/v1/web": v1web,
		react: React,
		"react/jsx-runtime": jsx,
		"react-dom": ReactDom,
		"@earendil-works/elanor-react": Elanor,
		marked: Marked,
		"@base-ui/react/accordion": BaseUiAccordion,
		"@base-ui/react/button": BaseUiButton,
		"@base-ui/react/collapsible": BaseUiCollapsible,
		"@base-ui/react/context-menu": BaseUiContextMenu,
		"@base-ui/react/merge-props": BaseUiMergeProps,
		"@base-ui/react/popover": BaseUiPopover,
		"@base-ui/react/tooltip": BaseUiTooltip,
		"@base-ui/react/use-render": BaseUiUseRender,
	},
	core: [{ name: "p3.page", facet: pageFacet }],
	themes: false,
	onConnection: (state) => {
		connection = state;
		setConnection?.(state);
	},
	render: (host) => {
		// The entry's page template has the root element. Chord's CSP (`style-src 'self'`) blocks the inline `<style>`
		// Base UI renders to hide native scrollbars, so it renders none and reset.css carries those rules. One provider
		// here covers every plugin: the Base UI parts on the page are the page bundle's (Elanor's and the host
		// packages), one instance with one context.
		createRoot(document.getElementById("root")!).render(
			<CSPProvider disableStyleElements>
				<HostProvider host={host}>
					<Root />
				</HostProvider>
			</CSPProvider>,
		);
	},
});
