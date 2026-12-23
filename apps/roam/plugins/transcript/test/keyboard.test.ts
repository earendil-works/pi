// Whether a keyboard is up, from the viewport's sizes alone (`keyboard.ts`): as it comes and goes, with a browser's bar
// changing the height too, and over a turn of the phone. The sizes are an iPhone's, as its web view gave them.

import assert from "node:assert/strict";
import { it } from "node:test";
import { KeyboardRoom } from "../keyboard.ts";

it("is up while the viewport is much shorter than it was at its width, not for a browser's bar", () => {
	const room = new KeyboardRoom("phone");
	assert.equal(room.keyboardUp(402, 814), false);
	assert.equal(room.keyboardUp(402, 874), false);
	assert.equal(room.keyboardUp(402, 814), false);
	assert.equal(room.keyboardUp(402, 490), true);
	assert.equal(room.keyboardUp(402, 874), false);
});

it("stays up as the phone is turned with it, goes with it, and knows each side again", () => {
	const room = new KeyboardRoom("phone");
	room.keyboardUp(402, 874);
	assert.equal(room.keyboardUp(402, 490), true);
	// The web view turns first, whole, then the keyboard takes its room again.
	assert.equal(room.keyboardUp(874, 402), true);
	assert.equal(room.keyboardUp(874, 122), true);
	assert.equal(room.keyboardUp(402, 490), true);
	assert.equal(room.keyboardUp(874, 122), true);
	assert.equal(room.keyboardUp(874, 402), false);
	assert.equal(room.keyboardUp(874, 122), true);
	assert.equal(room.keyboardUp(402, 874), false);
});
