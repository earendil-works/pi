// A workspace view that picks its own default page (test code): at a piece naming none it replaces it with `list`,
// as a view with pages does at its start. Hosted in the coding app's main area, it must not move the address while the
// settings sheet owns it. `data-` hooks.

import { defineFacet, plugin } from "@earendil-works/pi-roam/v1";
import { type WorkspaceViewProps, workspaceView } from "@earendil-works/pi-roam/v1/web";
import { useEffect } from "react";

const hostedPick = plugin("roam-test-hosted-pick");

const messages = hostedPick.messages({ en: { title: "Pick" } });

/** The view's token. */
export const PickView = hostedPick.view("pick");

export default defineFacet((_host, self) => {
	workspaceView<readonly [], string | undefined>(self, {
		id: PickView,
		title: messages.message("title"),
		route: {
			parse: ([first, ...inner]) => ({ value: first, inner }),
			format: (page: string | undefined) => (page === undefined ? [] : [page]),
		},
		component: Pick,
	});
});

/** The view: its page, `list` once it started. */
function Pick({ route }: WorkspaceViewProps<readonly [], string | undefined>) {
	useEffect(() => {
		if (route.value === undefined) route.replace("list");
	}, [route]);
	return <div data-test-pick={route.value ?? ""} />;
}
