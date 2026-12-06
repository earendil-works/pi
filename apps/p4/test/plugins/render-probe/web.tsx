// The render probe (Super Admin's `tab-renders.test.ts`): the all-workspace view `p4-test-render-probe.count`, which
// counts its renders per workspace in `window.renderProbe` and draws them as `data-render-probe` / `data-renders`, so a
// test sees which tabs a change rendered again. Test code: plain elements.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { type WorkspaceViewProps, workspaceView } from "@earendil-works/p4/v1/web";
import { renderProbePlugin } from "./plugin.ts";

/** The probe's title, a catalog of its own, so a page that names the view reports nothing. */
const messages = renderProbePlugin.messages({ en: { count: "Renders" } });

/** Each workspace's renders so far, on the page. */
declare global {
	interface Window {
		renderProbe?: Record<string, number>;
	}
}

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	workspaceView(self, { view: renderProbePlugin.view("count"), title: messages.message("count"), View: Count });
});

/** Workspace `workspace`'s view: one more render counted at each render. */
function Count({ workspace }: WorkspaceViewProps) {
	window.renderProbe ??= {};
	const counts = window.renderProbe;
	counts[workspace] = (counts[workspace] ?? 0) + 1;
	return <p data-render-probe={workspace} data-renders={counts[workspace]} />;
}
