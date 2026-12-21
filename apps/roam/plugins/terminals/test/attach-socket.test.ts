// The attach socket's address (`attach-socket.ts`): a path `attach` answers is made a WebSocket address of the page's
// own origin (`wss` under https), and a whole address is taken as it is, an http one as its WebSocket form.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { socketUrl } from "../attach-socket.ts";

const PATH = "/x/pi.terminals/attach/s1/t1?sign-in=abc";

describe("the socket's address", () => {
	it("is a path of the page's origin", () => {
		assert.equal(socketUrl(PATH, { protocol: "https:", host: "pi.example:8443" }), `wss://pi.example:8443${PATH}`);
		assert.equal(socketUrl(PATH, { protocol: "http:", host: "localhost:3000" }), `ws://localhost:3000${PATH}`);
	});

	it("is a whole address as it is", () => {
		const page = { protocol: "https:", host: "pi.example" };
		assert.equal(socketUrl(`wss://other.example${PATH}`, page), `wss://other.example${PATH}`);
		assert.equal(socketUrl(`https://other.example${PATH}`, page), `wss://other.example${PATH}`);
	});
});
