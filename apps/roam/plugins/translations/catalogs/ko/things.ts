// Korean catalog for pi.things.

import type { MessagesOf, thingsMessages as messages, Translation } from "@earendil-works/pi-roam/v1";

export const catalog = {
	namespace: "pi.things",
	locale: "ko",
	messages: {
		notGiven: "여기서 이 항목에 접근할 권한이 없습니다.",
		notAvailable: "사용할 수 없음",
		noView: "아직 이 항목을 표시할 보기가 없습니다.",
		selectionUnknown: "이 목록을 사용할 수 없습니다.",
		targetNamesTooMany: "한 번에 요청한 이름이 너무 많습니다.",
		catchingUp: "방금 업데이트되었습니다. 잠시 후 다시 시도하세요.",
		restoreInProgress: "복원이 진행 중입니다. 완료될 때까지 Pi는 변경 사항을 받지 않습니다.",
		restoreUnderway: "이미 복원이 진행 중입니다.",
		restartToContinue: "Pi가 실행되는 동안 업데이트되었습니다. 이 세션을 사용하려면 Pi를 다시 시작하세요.",
		unknownError: "문제가 발생했습니다.",
		versionNeeded: (title: string, version: string, owner: boolean) =>
			`여기에는 ${title}의 다른 버전이 필요합니다${version === "" ? "" : ` (설치됨: ${version})`}. ${title} 또는 이 항목을 표시하는 플러그인을 ${owner ? "업데이트하세요" : "업데이트해 달라고 소유자에게 요청하세요"}.`,
		versionNeededWithin: (title: string, owner: boolean) =>
			`${title}에서 사용하는 플러그인의 다른 버전이 필요합니다. ${owner ? "플러그인을 업데이트하세요." : "플러그인을 업데이트해 달라고 소유자에게 요청하세요."}`,
		pluginMissing: (title: string, owner: boolean) =>
			`여기에는 ${title} 플러그인이 필요하지만 설치되어 있지 않습니다. ${owner ? "사용하려면 설치하세요." : "설치해 달라고 소유자에게 요청하세요."}`,
		pluginOff: (title: string, owner: boolean) =>
			`여기에는 ${title} 플러그인이 필요하지만 꺼져 있습니다. ${owner ? "사용하려면 켜세요." : "켜 달라고 소유자에게 요청하세요."}`,
		notReachable: "여기서는 이 항목에 접근할 수 없습니다.",
		tickPresent: "참여",
		tickRequest: "요청",
		tickMake: "만들기",
		tickMove: "이동",
		tickHide: "비활성화",
		tickRename: "이름 바꾸기",
		tickShare: "공유",
		tickSetHome: "모든 사용자의 홈 설정",
		tickChange: "그룹 관리",
		requestPlaceUnavailable: "워크스페이스를 사용할 수 없습니다.",
		requestSessionUnavailable: "요청한 세션이 더 이상 없습니다.",
		requestAskerUnavailable: "요청한 사용자가 더 이상 없습니다.",
		requestTypeUnavailable: "이 요청 유형을 사용할 수 없습니다.",
		requestLifetime: "요청을 그렇게 오래 열어 둘 수 없습니다.",
		requestRecipients: "받는 사람 중 하나 이상이 이 요청에 응답할 수 없습니다.",
		requestNobody: "이 요청에 응답할 수 있는 사람이 없습니다.",
		requestQuorum: "이 요청에 필요한 응답 수가 받는 사람 수보다 많습니다.",
		requestSettled: "이 요청은 이미 처리되었습니다.",
		requestExpired: "이 요청은 만료되었습니다.",
		requestNotReadable: "이 요청을 더 이상 사용할 수 없습니다.",
		requestInputInvalid: "요청 입력이 올바르지 않습니다.",
		requestAnswerInvalid: "응답이 올바르지 않습니다.",
		requestChooseAnswer: "제시된 응답 중 하나를 선택하세요.",
		notOffered: "이 사용자를 여기에 추가할 수 없습니다. 먼저 함께 속한 위치에서 역할을 부여하거나 초대하세요.",
		groupNotOffered: "이 동기화된 그룹에는 새 접근 권한을 부여할 수 없습니다. 다른 받는 사람을 선택하세요.",
		markBelow: "여기에 이미 더 새로운 값이 저장되어 있습니다.",
		groupNotManaged: "이 그룹의 멤버는 여기가 아니라 그룹을 관리하는 곳에서 변경됩니다.",
		ownersOnly: "소유자만 이 작업을 할 수 있습니다.",
		ownerNotRemoved: "여기서는 소유자를 제거할 수 없습니다.",
		personPluginManaged: "이 사용자는 플러그인에서 관리합니다.",
		personLocallyManaged: "이 사용자는 Pi에서 관리합니다.",
		machineOwnerStays: "이 Pi의 원래 소유자는 계속 소유자입니다. 소유자 링크가 이 사용자로 로그인합니다.",
		fromAboveOnly: "여기서는 상속된 항목만 비활성화하거나 활성화할 수 있습니다.",
		staysPrivate: "이 위치의 에이전트가 이 위치 밖에서 역할을 가지고 있는 동안에는 비공개로 유지됩니다.",
		ownerRow: "전역에서의 소유자 역할은 소유자에게 자동으로 주어지므로 여기서 변경할 수 없습니다.",
		roleUnknown: "여기서는 이 역할을 부여할 수 없습니다.",
		noRoleThere: "이 사용자는 여기에 역할이 없습니다. 먼저 역할을 부여하세요.",
		linkNotShown:
			"이 링크로 들어온 사람을 지금은 표시할 수 없습니다(아직 이 링크로 로그인 중이거나 대상 항목이 없습니다). 사람을 제거하지 말고 취소하세요.",
		leafHoldsNoWorkspaces: "여기에는 워크스페이스를 둘 수 없습니다.",
		appliesOnlyBelow: "이 항목은 그 아래에 만든 워크스페이스에만 적용되는데, 이 위치에는 워크스페이스가 없습니다.",
		mayNotMake: "여기서 이 항목을 만들 권한이 없습니다.",
		makePeopleOnly: "사용자만 이 항목을 만들 수 있습니다. 사용자에게 요청하세요.",
		makeAgentsNoUse: "에이전트는 이 종류를 사용할 수 없으므로 만들지도 않습니다.",
		needsViewer: "여기서 뷰어 역할이 필요합니다.",
		needsParticipant: "여기서 참여자 역할이 필요합니다.",
		needsEditor: "여기서 편집자 역할이 필요합니다.",
		needsAdmin: "여기서 관리자 역할이 필요합니다.",
		makePrivateNeedsAdmin: "에이전트는 자신이 관리자인 곳에서만 이 항목을 비공개로 만들 수 있습니다.",
		elevationEnded: "지금 이후의 종료 시점을 선택하세요.",
		oneHere: "이 위치에는 이미 하나가 있습니다. 그 항목을 편집하세요.",
		notWorkspaceBelow: "이 워크스페이스 아래에 있는 워크스페이스가 아닙니다.",
		stillMaking: "아직 설정 중입니다. 잠시 후 다시 시도하세요.",
		restoreFromNearest: "보관되지 않은 가장 가까운 상위 워크스페이스에서 복원하세요.",
		mayNotMove: "이 항목을 이동하려면 여기와 현재 위치에서 이동 권한이 있어야 하고, 이 항목의 관리자여야 합니다.",
		mayNotMoveWorkspace:
			"이 워크스페이스를 이동하려면 현재 위치와 이동할 위치에서 이동 권한이 있어야 하고, 이 워크스페이스의 관리자여야 합니다.",
		notMovedHere: "이 종류의 워크스페이스는 여기로 이동할 수 없습니다.",
		moveIntoItself: "워크스페이스는 자기 자신이나 그 아래의 워크스페이스로 이동할 수 없습니다.",
		makeRefused: "만들지 못했습니다. 그사이 변경된 내용이 있습니다. 다시 시도하세요.",
		keptArchived: "보관된 항목입니다. 다시 사용하려면 복원하세요.",
		fixedStays: "워크스페이스에 속한 항목이므로 제거하거나 이동할 수 없습니다.",
		keptStaysPi: (file: string) => `이 Pi의 ${file}에서 설정되었습니다. 변경하거나 제거하려면 파일을 편집하세요.`,
		keptStaysAdmin: (file: string) => `이 머신의 시스템 관리자가 ${file}에서 설정했습니다.`,
		keptStaysOrganization: (file: string) => `조직에서 ${file}에 설정했습니다.`,
		staleConfig: "그사이 구성 파일이 변경되었습니다. 더 새로운 상태가 적용됩니다.",
		keptOtherwise: "다른 항목이 이미 이 ID를 사용하고 있어 이 파일로 관리되지 않습니다.",
		keptChanged: "더 이상 이 파일로 관리되지 않습니다.",
		requirementLost: "만들지 못했습니다. 필요한 것을 더 이상 사용할 수 없습니다. 다시 시도하세요.",
		aThing: "항목",
		workspaces: "워크스페이스",
		root: "전역",
		anAgent: "에이전트",
		groupOutsideSubtree: "이 그룹은 다른 워크스페이스에 속해 있어 그곳과 그 아래에서만 사용할 수 있습니다.",
		notHere: "여기에 없습니다.",
		close: "닫기",
		policyNoMake: (by: string) =>
			by === "organization"
				? "조직 정책에서 이 항목을 만드는 것을 허용하지 않습니다."
				: "기기 정책에서 이 항목을 만드는 것을 허용하지 않습니다.",
		policyNotListed: (by: string) =>
			by === "organization"
				? "조직 정책은 정책 파일에 나열된 것만 허용합니다."
				: "기기 정책은 정책 파일에 나열된 것만 허용합니다.",
		policyNotAllowed: (by: string) =>
			by === "organization" ? "조직 정책에서 허용하지 않음" : "기기 정책에서 허용하지 않음",
		policyBeingChecked: "확인 중",
		policyInvalid: (by: string) =>
			by === "organization"
				? "이 항목에 대한 조직 정책을 적용할 수 없어 사용할 수 없습니다."
				: "이 항목에 대한 기기 정책을 적용할 수 없어 사용할 수 없습니다.",
		policyGone: "더 이상 존재하지 않습니다.",
		policyUnregistered: "플러그인을 불러오지 않은 동안에는 사용할 수 없습니다.",
		policyLocked: (by: string) =>
			by === "pi" ? "pi.json에서 설정됨" : by === "organization" ? "조직 정책으로 설정됨" : "기기 정책으로 설정됨",
		policyUnavailable: "정책이 아직 적용되지 않았습니다. 잠시 후 다시 시도하세요.",
		policyNotAppliedHere: "여기서 적용되지 않음",
		policyBeingApplied: "적용 중",
		policyNotApplied: (by: string) =>
			by === "pi"
				? "pi.json을 적용할 수 없음"
				: by === "organization"
					? "조직 정책을 적용할 수 없음"
					: "기기 정책을 적용할 수 없음",
		policyLayerUnreadable: (by: string) =>
			by === "organization"
				? "조직 정책을 읽을 수 없습니다. 이 정책이 제한하는 항목은 사용할 수 없습니다."
				: "기기 정책을 읽을 수 없습니다. 이 정책이 제한하는 항목은 사용할 수 없습니다.",
		policyBadMatcher: "호스트가 있는 웹 주소가 아니므로 이 종류를 사용할 수 없습니다.",
		policyWorkspaceKind: "워크스페이스 종류는 제한할 수 없습니다.",
		policyNotRestrictable: "이 종류는 제한할 수 없습니다.",
		policyValueNotSeeded: "값과 잠금은 Pi가 항목을 하나만 두는 종류에만 사용할 수 있습니다.",
		policyNoSuchField: "이 종류에는 그런 필드가 없습니다.",
		policyFieldInvalid: "이 필드에 올바른 값이 아닙니다.",
		policyNoLock: "이 종류는 값만 받으며 잠금은 받지 않습니다.",
		policyNotAThing: '항목 이름이 아닙니다. "<kind>:<key>" 또는 "<kind>" 형식으로 입력하세요.',
		policyFieldOverridden: (by: string): string =>
			by === "admin"
				? "대신 기기 정책으로 설정됩니다."
				: by === "organization"
					? "대신 조직 정책으로 설정됩니다."
					: "대신 pi.json에서 설정됩니다.",
		policyPushUnanswered: "반영이 완료되지 않았습니다.",
		policyPushFailed: "반영하지 못했습니다. 다시 시도합니다.",
		policyLockWaiting: (seed: string): string => `${seed} 대기 중`,
		policyLockFieldFailed: (field: string): string => `${field}을(를) 적용할 수 없음`,
		policyLockNotHeld: "스토어에 잠긴 값이 없습니다.",
		policyLockFailed: "적용하지 못했습니다.",
		policyNeedsRuns: (field: string): string =>
			`이 종류는 만들기를 막는 것만 가능합니다. ${field === "deny" ? "거부" : "허용"}할 대상이 없으므로 사용할 수 없습니다.`,
		policyKept: (by: string) =>
			by === "pi"
				? "pi.json에서 관리하는 항목입니다."
				: by === "organization"
					? "조직 정책에서 관리하는 항목입니다."
					: "기기 정책에서 관리하는 항목입니다.",
		policyKeptInside: (by: string) =>
			by === "pi"
				? "안에 pi.json에서 관리하는 항목이 있습니다. 먼저 밖으로 옮기세요."
				: by === "organization"
					? "안에 조직 정책에서 관리하는 항목이 있습니다. 먼저 밖으로 옮기세요."
					: "안에 기기 정책에서 관리하는 항목이 있습니다. 먼저 밖으로 옮기세요.",
		renameFailed: (why: string) => `이름을 바꾸지 못했습니다: ${why}`,
		textTooLong: "텍스트가 허용된 길이보다 길어집니다.",
		textUnconfirmed: "이 페이지의 연결이 오랫동안 끊긴 사이에 한 편집은 확인할 수 없어 저장되지 않았습니다.",
		textSplitsCharacter: "바꾸면 한 문자가 중간에서 나뉩니다.",
		textMoved: "그사이 텍스트가 재구성되었습니다. 다시 시도하세요.",
		textAgent: "에이전트",
		textNotFound: "바꿀 텍스트가 본문에 없습니다.",
		textNotUnique: "바꿀 텍스트가 본문에 두 번 이상 나옵니다.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
