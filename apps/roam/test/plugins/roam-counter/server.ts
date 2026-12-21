// The kind and its MCP contribution share the declarations. No MCP-specific implementation.
import { defineFacet, editor, int, method, participant, viewer } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { expose, exposeWorkspace, McpThings } from "@earendil-works/pi-roam/v1/server/roam-mcp";
import { counterPlugin } from "./plugin.ts";

const labels = counterPlugin.messages({ en: { read: "Read", count: "Count" } });
const members = { state: { count: int() }, methods: { increment: method() } };
const Counter = counterPlugin.thing("counter", {
	version: 1,
	make: { atLeast: editor },
	...members,
	ticks: {
		read: { label: labels.message("read"), gives: ["count"], atLeast: viewer },
		write: { label: labels.message("count"), gives: ["read", "increment"], atLeast: participant },
	},
});
const Count = counterPlugin.thingValue(Counter, "count", { version: 1, schema: int(), empty: 0 });
export default defineFacet((host, self) => {
	self.contribute(McpThings, [
		expose(Counter, { ...members, make: true, rename: true, remove: true }),
		exposeWorkspace("pi.test-places.place", { make: true, rename: true }),
	]);
	thingServer(host, Counter, {
		policy: { restrict: {} },
		values: [Count],
		implement: ({ self, thing }) => {
			const count = Count.at(self, thing);
			return { count: () => count.value, increment: (ctx) => count.update((n) => n + 1, ctx) };
		},
	});
});
