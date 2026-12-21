// A widget's send in the transcript (`send-row.tsx`) on page stand-ins: the widget named by its mention (its words outside a
// transcript, where no chip opens anything), the version its frame showed, and the value laid out as JSON. Run with `node --conditions=source --import @earendil-works/pi-roam/v1/testing/page --test
// plugins/html-widgets/test/send-row.stand-ins.test.tsx`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { WidgetKind, WidgetSend } from "../contract.ts";
import { WidgetSendBody } from "../send-row.tsx";

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** The body of a send of `json` from version 2 of widget "Quick poll". */
function Send({ json }: { readonly json: string }) {
	const entry = {
		id: 1,
		kind: WidgetSend.kind,
		data: { widget: ids.thing("pg1", WidgetKind), name: "Quick poll", version: 2, json },
	};
	const props = { entry, session: ids.session("s1"), conversation: ids.conversation("1") } as unknown as Parameters<
		typeof WidgetSendBody
	>[0];
	return <WidgetSendBody {...props} />;
}

describe("a widget's send", () => {
	it("names its widget and version, and lays its value out as JSON", async () => {
		page = await pageStandIns({ builtIns: ["things", "transcript", "mentions", "preferences"] }, context);
		page.render(<Send json='{"pick":"inbox"}' />);
		await waitFor(() => assert.ok(document.querySelector("[data-html-widgets-send]")));
		const send = document.querySelector("[data-html-widgets-send]")!;
		assert.equal(send.querySelector("[data-mention-words]")?.textContent, "@Quick poll", "outside a transcript");
		assert.match(send.textContent ?? "", /Version 2/);
		assert.equal(send.querySelector("pre")?.textContent, '{\n  "pick": "inbox"\n}');
		assert.deepEqual(page.errors, []);
	});
});
