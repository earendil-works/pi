import { defineProvider } from "../define.ts";
import { finalizeOpencodeModel, OPENCODE_COMPLETIONS_COMPAT, opencodeClassifiers, opencodeModels } from "./opencode.ts";

export default defineProvider({
	id: "opencode-go",
	models: opencodeModels,
	classifiers: opencodeClassifiers,
	compat: { "openai-completions": OPENCODE_COMPLETIONS_COMPAT },
	finalize: finalizeOpencodeModel,
});
