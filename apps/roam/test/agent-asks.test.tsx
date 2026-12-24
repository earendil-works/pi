// `agentAsks` (`/v1/testing`), as the component test of a plugin with a request type of its own uses it: a request only a
// session's agents may raise is open, in the Inbox of who may answer it, drawn in its form and answered on the page.
// roam-test: plugins test/plugins/request-types

import assert from "node:assert/strict";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	Request,
	type RequestId,
	RequestInbox,
	sessionOf,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { RequestSheet, useRequest } from "@earendil-works/pi-roam/v1/web";
import { asksAbout } from "./agent-asks.node.ts";
import { AgentsOnly } from "./plugins/request-types/contract.ts";
import requestTypes from "./plugins/request-types/web.tsx";

const BY = { kind: "system", as: "owner" } as const;

function Sheet({ request }: { readonly request: RequestId }) {
	return <RequestSheet state={useRequest(request)} />;
}

it("opens a session's request, which its person finds in the Inbox and answers on the page", async () => {
	const page = await componentPage({ as: "participant", facets: [{ name: "request-types", facet: requestTypes }] });
	const session = sessionOf(
		await page.things.makeWorkspace({
			kind: SessionWorkspace.name,
			workspace: page.team,
			name: "Deploy",
			input: {},
			by: BY,
		}),
	);
	const request = await asksAbout(session, "Deploy to production?");
	const { rows } = await (await page.host.get(RequestInbox, {}, context)).page({ closed: false, limit: 10 }, context);
	assert.deepEqual(
		rows.map(({ request, type, why, canAnswer, conversation }) => [
			request,
			type,
			why,
			canAnswer,
			conversation?.session,
		]),
		[[request, AgentsOnly.name, "Before I go on", true, session]],
	);
	page.render(<Sheet request={request} />);
	await page.screen.findByText("Deploy to production?");
	await page.user.click(await page.screen.findByRole("button", { name: "Yes" }));
	await page.screen.findByText("You already answered");
	const view = withTicks(await page.host.get(Request, { request }, context), "view");
	const { outcome } = await view!.read({}, context);
	assert.equal(outcome?.kind, "resolved");
});
