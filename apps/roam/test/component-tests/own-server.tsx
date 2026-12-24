// A file whose cases each ask for a server of their own (`test/component-tests.test.ts`).
// roam-test: own server (what a first start does)
import { it } from "node:test";
import "@earendil-works/pi-roam/v1/testing/component";
import { port } from "./late.node.ts";

for (const name of ["green one", "green two"])
	it(name, async () => {
		console.log(`own server ${await port()}`);
	});
