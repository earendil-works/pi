// Korean catalog for pi.model-tools.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/model-tools";

export const catalog = {
	namespace: "pi.model-tools",
	locale: "ko",
	messages: {
		kindTitle: "모델 도구",
		hiddenLine: "여기서 비활성화됨: 여기와 그 아래의 에이전트에게는 모델 도구가 제공되지 않습니다.",
		tickRead: "켜진 도구 보기",
		tickUse: "켜진 도구 사용",
		tickEdit: "도구 켜고 끄기",
		toolsNote: "에이전트는 모델 제공자를 통해 사용할 수 있는 이미지 모델과 분류 모델을 사용합니다.",
		toolClassifiers: "텍스트 및 이미지 분류",
		toolClassifiersLine: "레이블, 점수 또는 예/아니요 답변을 반환합니다.",
		toolImages: "이미지 생성",
		toolImagesLine: "생성된 이미지를 세션의 머신에 저장합니다.",
		cardClassifying: (model: string) => `${model}(으)로 분류 중`,
		cardClassifyingNothing: "분류 중",
		cardClassified: (model: string) => `${model}(으)로 분류 완료`,
		cardClassifiedNothing: "분류 완료",
		cardGenerating: (model: string) => `${model}(으)로 이미지 생성 중`,
		cardGeneratingNothing: "이미지 생성 중",
		cardGenerated: (model: string) => `${model}(으)로 이미지 생성 완료`,
		cardGeneratedNothing: "이미지 생성 완료",
		itemGenerated: "생성됨",
		cardListingImage: "이미지 모델 목록 조회 중",
		cardListingClassifier: "분류 모델 목록 조회 중",
		cardListingNothing: "모델 목록 조회 중",
		cardListedImage: "이미지 모델 목록 조회 완료",
		cardListedClassifier: "분류 모델 목록 조회 완료",
		cardListedNothing: "모델 목록 조회 완료",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
