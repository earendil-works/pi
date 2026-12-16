import type {
	ClassifierApi,
	ClassifierContext,
	ClassifierFunction,
	ClassifierModel,
	ClassifierOptions,
	ClassifierResult,
} from "./types.ts";

export type ClassifierApiFunction = (
	model: ClassifierModel<ClassifierApi>,
	context: ClassifierContext,
	options?: ClassifierOptions,
) => Promise<ClassifierResult>;

export interface ClassifierApiProvider<
	TApi extends ClassifierApi = ClassifierApi,
	TOptions extends ClassifierOptions = ClassifierOptions,
> {
	api: TApi;
	classify: ClassifierFunction<TOptions>;
}

interface ClassifierApiProviderInternal {
	api: ClassifierApi;
	classify: ClassifierApiFunction;
}

type RegisteredClassifierApiProvider = {
	provider: ClassifierApiProviderInternal;
	sourceId?: string;
};

const classifierApiProviderRegistry = new Map<string, RegisteredClassifierApiProvider>();

function wrapClassify<TOptions extends ClassifierOptions>(
	api: ClassifierApi,
	classify: ClassifierFunction<TOptions>,
): ClassifierApiFunction {
	return (model, context, options) => {
		if (model.api !== api) {
			throw new Error(`Mismatched api: ${model.api} expected ${api}`);
		}
		return classify(model, context, options as TOptions);
	};
}

export function registerClassifierApiProvider<TApi extends ClassifierApi, TOptions extends ClassifierOptions>(
	provider: ClassifierApiProvider<TApi, TOptions>,
	sourceId?: string,
): void {
	classifierApiProviderRegistry.set(provider.api, {
		provider: {
			api: provider.api,
			classify: wrapClassify(provider.api, provider.classify),
		},
		sourceId,
	});
}

export function getClassifierApiProvider(api: ClassifierApi): ClassifierApiProviderInternal | undefined {
	return classifierApiProviderRegistry.get(api)?.provider;
}
