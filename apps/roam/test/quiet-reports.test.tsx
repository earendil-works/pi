// The page's reporter's filter (`src/web/quiet-reports.ts`) over a stand-in `OffPlugins`: a report about an excluded
// plugin's registry or type made before the names are known is held, then dropped once they come, one about another
// plugin reported then; once known, each is judged at once; from the link's loss they are held again until the names
// come anew; every other report goes on at once; a hold that ended reports what it held.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	allow,
	ChordError,
	constant,
	BACKGROUND_CONTEXT as context,
	type HostError,
	OffPlugins,
	type PluginName,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { QuietReports } from "../src/web/quiet-reports.ts";

/** A registry of `plugin` no plugin serves, reported. */
const undeclared = (plugin: string): { readonly kind: "host"; readonly error: HostError } => ({
	kind: "host",
	error: { kind: "registry_undeclared", registry: `${plugin}.cards`, plugins: ["pins"] },
});

/** A wait for `type` unbound for long, reported. */
const unbound = (type: string): { readonly kind: "host"; readonly error: HostError } => ({
	kind: "host",
	error: {
		kind: "unbound_long",
		waitingFor: type,
		error: new ChordError({ code: "unavailable", reason: "undeclared", message: "not served here" }),
		since: 0,
	},
});

describe("the page's reports about plugins turned off", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	/** A page whose `OffPlugins` names `off` (settable), and the filter over it with what it reported. */
	async function started(off: readonly PluginName[]) {
		const names = standInValue<PluginName[]>([...off]);
		const served: StandIn = {
			serve: (host) =>
				host.serve(OffPlugins, (_params, _principal, _admitted, self) => ({ names: names.watch(self) }), {
					admit: () => constant(allow({})),
				}),
		};
		page = await pageStandIns({ builtIns: [], serve: [served] }, context);
		const reported: string[] = [];
		const quiet = new QuietReports((error) =>
			reported.push(error.kind === "host" ? `${error.error.kind} ${waitedOn(error.error)}` : error.kind),
		);
		return { names, quiet, reported, host: page.host };
	}

	it("holds a report until the names come, then drops one about a plugin turned off and reports the rest", async () => {
		const { quiet, reported, host } = await started([ids.plugin("acme.board")]);
		quiet.error(undeclared("acme.board"));
		quiet.error(undeclared("acme.polls"));
		quiet.error({ kind: "update_failed", error: new Error("x") });
		assert.deepEqual(reported, ["update_failed"], "every other report at once, the two held");
		quiet.started(host);
		await waitFor(() => assert.deepEqual(reported, ["update_failed", "registry_undeclared acme.polls.cards"]));
		quiet.error(undeclared("acme.board"));
		quiet.error(unbound("acme.board.Card"));
		quiet.error(unbound("acme.polls.Vote"));
		assert.deepEqual(
			reported,
			["update_failed", "registry_undeclared acme.polls.cards", "unbound_long acme.polls.Vote"],
			"once known, judged at once: a wait for the excluded plugin's type dropped too, another plugin's reported",
		);
	});

	it("holds again from the link's loss until the names come anew", async () => {
		const { names, quiet, reported, host } = await started([]);
		quiet.started(host);
		quiet.error(undeclared("acme.board"));
		await waitFor(() => assert.deepEqual(reported, ["registry_undeclared acme.board.cards"]));
		quiet.connection("waiting");
		quiet.error(undeclared("acme.board"));
		quiet.error(undeclared("acme.polls"));
		assert.equal(reported.length, 1, "held while the link is down");
		names.set([ids.plugin("acme.board")]);
		await waitFor(() =>
			assert.deepEqual(
				reported,
				["registry_undeclared acme.board.cards", "registry_undeclared acme.polls.cards"],
				"judged by the new names: the board's dropped, the polls' reported",
			),
		);
	});
});

/** What a judged report is about: its registry, or what it waits for. */
function waitedOn(error: HostError): string {
	return error.kind === "registry_undeclared" ? error.registry : error.kind === "unbound_long" ? error.waitingFor : "";
}
