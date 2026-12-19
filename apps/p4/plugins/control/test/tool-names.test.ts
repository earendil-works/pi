// The control plugin's agent tools' installed names (`tool-names.ts`): its inventory, under `pi__control__plugins`.
// A name changing here changes what scripts call: it is the agents' API.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	APPLY_TOOL,
	CHECK_UPDATES_TOOL,
	CONFIG_TOOL,
	CONTROL_TOOLS,
	ERRORS_TOOL,
	INSTALL_TOOL,
	NEW_TOOL,
	REMOVE_TOOL,
	RESTART_TOOL,
	RETRY_TOOL,
	SOURCES_TOOL,
	UPDATE_TOOL,
} from "../tool-names.ts";

describe("the control plugin's tools", () => {
	it("are apply, restart, config, errors, the six plugin source tools and new, under pi__control__plugins", () => {
		assert.equal(CONTROL_TOOLS, "pi__control__plugins");
		assert.deepEqual(
			[
				APPLY_TOOL,
				RESTART_TOOL,
				CONFIG_TOOL,
				ERRORS_TOOL,
				SOURCES_TOOL,
				INSTALL_TOOL,
				REMOVE_TOOL,
				UPDATE_TOOL,
				RETRY_TOOL,
				CHECK_UPDATES_TOOL,
				NEW_TOOL,
			],
			[
				"pi__control__plugins__apply",
				"pi__control__plugins__restart",
				"pi__control__plugins__config",
				"pi__control__plugins__errors",
				"pi__control__plugins__sources",
				"pi__control__plugins__install",
				"pi__control__plugins__remove",
				"pi__control__plugins__update",
				"pi__control__plugins__retry",
				"pi__control__plugins__check_updates",
				"pi__control__plugins__new",
			],
		);
	});
});
