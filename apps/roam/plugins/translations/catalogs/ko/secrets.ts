// Korean catalog for pi.secrets.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/secrets";

export const catalog = {
	namespace: "pi.secrets",
	locale: "ko",
	messages: {
		itemMissing: "저장된 값을 더 이상 사용할 수 없습니다.",
		itemUnreadable: "저장된 값을 더 이상 읽을 수 없습니다.",
		keyMissing: "저장된 값을 더 이상 잠금 해제할 수 없습니다.",
		accessDenied: "이 저장된 값에 접근할 권한이 없습니다.",
		vaultFailed: "저장된 값에 접근하지 못했습니다. 다시 시도하세요.",
		recoveryKeyWrong: "이 키로는 이 백업의 로그인 정보를 열 수 없습니다.",
		noRecoveryKey: "이 Pi의 로그인 정보는 자체 키가 있는 보관소에 보관됩니다. 표시할 복구 키가 없습니다.",
		recoveryKey: "복구 키",
		recoveryKeyShow: "보기",
		recoveryKeyWhy:
			"로그인 정보는 이 키로 암호화되며, 이 키는 백업에 포함되지 않습니다. 안전한 곳에 보관하세요. 이 Pi를 복원할 때 로그인 정보를 되살리려면 이 키가 필요합니다.",
		recoveryKeyCopy: "복사",
		recoveryKeyCopied: "복사됨",
		vault: "보관소",
		inventory: "저장된 시크릿",
		thing: "항목",
		kind: "종류",
		account: "계정",
		settings: "설정",
		openThingSettings: (name: string) => `${name} 설정 열기`,
		noSecrets: "저장된 시크릿 없음",
		noSecretsDetail: "플러그인이 자격 증명을 저장하면 여기에 표시됩니다.",
		inventoryLoading: "저장된 시크릿을 불러오는 중…",
		inventoryFailed: "저장된 시크릿 목록을 불러오지 못했습니다.",
		currentVault: "현재 보관소",
		fileVault: "파일 보관소",
		macKeychainVault: "macOS 키체인",
		macKeychainPrompt: "macOS가 접근 권한을 요청하면 Pi가 실행 중인 Mac에서 응답하세요.",
		macKeychainUnavailable: "이 서버는 이 보관소의 키가 있는 macOS 키체인을 읽을 수 없습니다.",
		restoreNeedsFileVault: "백업을 복원하기 전에 진행 중인 보관소 변경을 마치고 이 Pi를 파일 보관소로 전환하세요.",
		vaultUnavailable: "현재 보관소를 사용할 수 없습니다.",
		vaultLoading: "보관소 설정을 불러오는 중…",
		vaultChanged: "다른 창에서 보관소가 변경되었습니다. 현재 보관소를 확인하고 다시 시도하세요.",
		vaultPluginHelp: "호환되는 보관소 플러그인을 만들고 이 Pi를 다시 불러오면 여기에 표시됩니다.",
		vaultChangeNotice: (destination: string) =>
			`Pi가 ${destination}에 새 키를 만들고 저장된 모든 시크릿을 다시 암호화합니다. 기존 백업을 위해 이전 키를 보관하세요.`,
		keychainChangeNotice: (destination: string) =>
			`Pi가 ${destination}에 새 키를 만들고 저장된 모든 시크릿을 다시 암호화합니다. 기존 백업을 위해 이전 키를, 앞으로의 복원을 위해 키체인 항목을 보관하세요.`,
		migrateQuestion: "보관소를 이전할까요?",
		rotateQuestion: "키를 교체할까요?",
		migrate: "보관소 이전",
		rotate: "키 교체",
		resumeMigration: "보관소 이전 계속",
		cancelMigration: "보관소 이전 취소",
		migrationPreparing: "보관소 변경이 전환을 기다리고 있습니다. 여기서 계속하거나 취소하세요.",
		migrationTransferring:
			"보관소 변경이 완료되기 전에 새 보관소로 전환되었습니다. 나머지 시크릿을 다시 암호화하려면 이전을 계속하세요.",
		migrationWorking: "키 스토리지를 업데이트하는 중…",
		migrationFailed: "보관소 변경을 완료하지 못했습니다. 현재 보관소를 확인하고 다시 시도하세요.",
		migrationComplete: "보관소 이전 완료",
		keyRotated: "키 교체됨",
		newVaultKey: (vault: string) => `이제 ${vault}에 새 암호화 키가 있습니다.`,
		saveNewKey: "새 복구 키 저장",
		newKeyWarning:
			"이 키와 백업을 가진 사람은 누구나 저장된 시크릿을 복호화할 수 있습니다. 이 창을 닫기 전에 따로 저장하세요.",
		revealNewKey: "키 보기",
		oldBackupKey: "이 변경 전에 만든 백업에는 여전히 원래 복구 키가 필요합니다.",
		done: "완료",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
