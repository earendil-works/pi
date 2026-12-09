// The test app's server facet: its workspace kinds registered; `TestApp` and `TestNested` workspaces open with their
// apps from their first commit (`making` answers `opensWith`).

import { defineFacet } from "@earendil-works/p4/v1";
import { workspaceServer } from "@earendil-works/p4/v1/server";
import { TestApp, TestAppApp, TestChild, TestNested, TestNestedApp, TestOther } from "./contract.ts";

export default defineFacet((host) => {
	workspaceServer(host, TestApp, { making: async () => ({ opensWith: { kind: "app", app: TestAppApp } }) });
	workspaceServer(host, TestNested, { making: async () => ({ opensWith: { kind: "app", app: TestNestedApp } }) });
	for (const Kind of [TestChild, TestOther]) workspaceServer(host, Kind, {});
});
