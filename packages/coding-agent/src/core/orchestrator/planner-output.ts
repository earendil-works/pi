/**
 * Parse a planner reply into JSON.
 *
 * Models return JSON with fences, prose, trailing commas, or smart quotes.
 * Parse what they meant before giving up; the caller still validates the
 * resulting plan.
 */

function stripCodeFences(text: string): string {
	return text.replace(/```(?:json)?\s*/gi, "").replace(/```/g, "");
}

/** The first complete JSON object in `text`, tracking braces inside strings. */
function findJsonObject(text: string): string | undefined {
	const start = text.indexOf("{");
	if (start === -1) return undefined;
	let depth = 0;
	let inString = false;
	let escaped = false;
	for (let index = start; index < text.length; index++) {
		const char = text[index];
		if (inString) {
			if (escaped) escaped = false;
			else if (char === "\\") escaped = true;
			else if (char === '"') inString = false;
			continue;
		}
		if (char === '"') {
			inString = true;
		} else if (char === "{") {
			depth++;
		} else if (char === "}") {
			depth--;
			if (depth === 0) return text.slice(start, index + 1);
		}
	}
	return undefined;
}

/** Drop commas directly before a closing brace or bracket, outside strings. */
function removeTrailingCommas(json: string): string {
	let result = "";
	let inString = false;
	let escaped = false;
	for (let index = 0; index < json.length; index++) {
		const char = json[index];
		if (inString) {
			result += char;
			if (escaped) escaped = false;
			else if (char === "\\") escaped = true;
			else if (char === '"') inString = false;
			continue;
		}
		if (char === '"') {
			inString = true;
			result += char;
			continue;
		}
		if (char === ",") {
			let next = index + 1;
			while (next < json.length && /\s/.test(json[next] ?? "")) next++;
			if (json[next] === "}" || json[next] === "]") continue;
		}
		result += char;
	}
	return result;
}

/**
 * Parse the planner's reply: strip fences, take the first balanced object,
 * normalize smart quotes, and retry without trailing commas.
 */
export function parsePlannerOutput(text: string): unknown {
	const source = stripCodeFences(text).replace(/[\u201c\u201d]/g, '"');
	const object = findJsonObject(source);
	if (object === undefined) throw new Error("the planner did not return a complete JSON object");
	try {
		return JSON.parse(object);
	} catch (firstError) {
		try {
			return JSON.parse(removeTrailingCommas(object));
		} catch {
			throw new Error(
				`the planner returned invalid JSON: ${firstError instanceof Error ? firstError.message : String(firstError)}`,
			);
		}
	}
}
