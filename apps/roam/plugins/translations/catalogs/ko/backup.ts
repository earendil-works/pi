// Korean catalog for pi.backup.

import { formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/backup";

/** How a time shows (a state's start, a backup's last one): one options object, so one formatter per language. */
const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

/** How the time of day shows, 오늘 and 어제. */
const CLOCK: Intl.DateTimeFormatOptions = { timeStyle: "short" };

export const catalog = {
	namespace: "pi.backup",
	locale: "ko",
	messages: {
		kindTitle: "백업",
		tickManage: "관리",
		enabled: "이 Pi 백업",
		enabledSoon: "곧 제공됩니다. 아직 백업을 켤 수 없습니다.",
		where: "백업 위치",
		saveRecoveryKey: "복구 키를 안전한 곳에 보관하세요. 로그인 정보를 복원하려면 복구 키가 필요합니다.",
		newPlace: "다른 폴더나 머신을 선택하면 새 백업이 시작되고 모든 세션이 처음부터 전부 업로드됩니다.",
		chooseTarget: "선택",
		otherTarget: (type: string) => `${type} 유형의 대상`,
		clear: "지우기",
		notYet: "아직 백업 안 됨",
		sessions: "세션",
		sessionsSynced: "백업됨",
		sessionsRetrying: "다시 시도 중",
		sessionsPaused: "일시 중지됨",
		sessionsStopped: "중지됨",
		stateCount: (count: number) => formatNumber(count),
		sessionSynced: "백업됨",
		sessionStoppedWhy: (error: string) => `중지됨: ${error}`,
		piSynced: "백업됨",
		piStoppedWhy: (error: string) => `중지됨: ${error}`,
		uploading: "업로드 중",
		retryingWhy: (error: string) => `다시 시도 중: ${error}`,
		pausedOff: "일시 중지됨: 백업이 꺼져 있음",
		pausedNoTarget: "백업 위치를 선택할 때까지 일시 중지됨",
		since: (at: number) => `${formatTime(at, WHEN)}부터`,
		more: "세션 더 보기",
		aSession: "세션",
		noSession: "이 세션은 더 이상 없습니다.",
		targetSuperseded: "더 최근에 선택한 백업 위치가 저장되었습니다.",
		policyWaitsForTarget: "대상이 유효해질 때까지 백업은 꺼진 상태로 유지됩니다.",
		policyNameOrganization: "Radius 대상에 조직을 추가하세요. 파일에서는 어느 계정에 백업할지 적어야 합니다.",
		policyTargetFailed: "백업 대상을 열지 못했습니다.",
		policyMachineByKey: '폴더가 있는 머신을 키로 지정하세요: { "thing": "<kind>:<key>" }.',
		folder: "폴더",
		radius: "내 Radius 계정",
		useRadius: "내 Radius 계정에 백업",
		radiusSetup: "여기에 백업하려면 전역 → Radius 연결에서 로그인하세요.",
		radiusOwner: "여기에 백업하려면 소유자가 전역 → Radius 연결에서 로그인해야 합니다.",
		restoreWhy: "백업에서 Pi 복원",
		restoreFolder: "폴더",
		restoreOnMachine: "이 Pi의 머신 중 하나에서 백업 폴더를 선택하세요. 그 머신이 목록에 없으면 먼저 추가하세요.",
		restoreOnlyThisDevice:
			"이 기기만 연결되어 있습니다. 백업이 다른 컴퓨터에 있다면 먼저 '머신 추가'로 그 컴퓨터를 추가하세요.",
		restoreMachineReady: "준비됨",
		restoreMachineUnavailable: "사용할 수 없음",
		restoreAddMachine: "머신 추가",
		restoreWhose: "어떤 Pi를 복원할까요?",
		restoreNone: "선택한 폴더나 계정에 Pi 백업이 없습니다.",
		restoreDetails: (at: number | null, days: number, sessions: number) =>
			`${
				at === null
					? "마지막 백업 시각 알 수 없음"
					: days <= 0
						? `마지막 백업: 오늘 ${formatTime(at, CLOCK)}`
						: days === 1
							? `마지막 백업: 어제 ${formatTime(at, CLOCK)}`
							: `마지막 백업: ${formatTime(at, WHEN)}`
			} · 세션 ${formatNumber(sessions)}개`,
		restoreUnnamed: "이름 없는 Pi",
		restoreKey: "복구 키",
		restoreKeyNote:
			"선택 사항입니다. 이전 Pi의 복구 키를 입력하면 로그인 정보가 유지됩니다. 입력하지 않으면 각 서비스에 다시 로그인해야 합니다.",
		restoreKeyShow: "보기",
		restoreKeyHide: "숨기기",
		restoreKeyWrong:
			"이 복구 키로는 이 백업의 로그인 정보를 열 수 없습니다. 키를 확인하거나, 로그인 정보 없이 복원하려면 비워 두세요. 아무것도 바뀌지 않았습니다.",
		restoreBack: "뒤로",
		restoreDone: "Pi를 복원하는 중… 준비되면 이 페이지를 다시 불러옵니다.",
		radiusSignedOut: "이 Pi는 Radius에 로그인되어 있지 않습니다. 전역 → Radius 연결에서 로그인하세요.",
		radiusOtherOrganization:
			"이 Pi는 백업이 있는 조직이 아닌 다른 Radius 조직에 로그인되어 있습니다. 전역 → Radius 연결에서 그 조직으로 로그인하세요.",
		noTargetType: (type: string) => `이 Pi에는 ${type} 유형의 백업 대상이 없습니다.`,
		badTargetSettings: (reason: string) => `이 설정은 백업 대상에 맞지 않습니다: ${reason}`,
		machineUnavailable: "이 폴더가 있는 머신에 연결할 수 없습니다. 머신이 온라인인지 확인하세요.",
		folderMissing: (path: string) =>
			`${path} 폴더를 찾을 수 없습니다. 드라이브나 네트워크 공유가 연결되어 있는지 확인하세요.`,
		notAFolder: (path: string) => `${path}은(는) 폴더가 아닙니다.`,
		noAccess: (path: string) => `Pi에는 ${path}에 쓸 권한이 없습니다. 다른 폴더를 선택하세요.`,
		notAbsolute: (path: string) =>
			`${path}은(는) 전체 경로가 아닙니다. /로 시작하는 경로(Windows에서는 C:\\ 같은 드라이브로 시작)를 입력하세요.`,
		insidePiData: "Pi 자체 데이터 폴더 밖의 폴더를 선택하세요.",
		noTarget: "먼저 백업 위치를 선택하세요.",
		notNewPi: "이 Pi에는 이미 세션이 있습니다. 백업은 새 Pi에만 복원할 수 있습니다.",
		noBackupThere: (device: string) => `여기에는 ${device}의 백업이 없습니다.`,
		restoring: "이미 복원이 진행 중입니다.",
		uploadFailed: "업로드하지 못했습니다.",
		stoppedDiverged: "다른 Pi가 이 세션을 먼저 변경해서 백업이 더 이상 이 세션과 일치하지 않습니다.",
		stoppedBehind: "백업에 이 세션에는 더 이상 없는 변경 사항이 있습니다.",
		stoppedRefused: "백업 대상이 업로드를 거부했습니다.",
		invalidTarget: "백업 대상을 변경할 때까지 사용할 수 없습니다.",
		catchUpFailed: "이 세션을 7일 동안 백업하지 못했습니다. 다시 시도하려면 세션을 여세요.",
		restoreCancelled: "복원이 취소되었습니다. 아무것도 바뀌지 않았습니다.",
		restoreFailed: "복원하지 못했습니다. 아무것도 바뀌지 않았습니다. 다시 시도하세요.",
		restoreStaged: "복원이 완료되었습니다. Pi를 다시 시작하는 중…",
		restoreReloaded:
			"백업 플러그인을 다시 불러와서 복원이 중지되었습니다. 아무것도 바뀌지 않았습니다. 다시 시도하세요.",
		restoreStuck:
			"복원이 도중에 실패했고 되돌리지 못했습니다. Pi는 다시 시작할 때까지 변경 사항을 받지 않으며, 다시 시작하면 복원된 Pi로 시작될 수 있습니다.",
		restorePulling: (done: number, total: number) =>
			total === 0
				? "Pi를 복원하는 중…"
				: `Pi를 복원하는 중… 세션 ${formatNumber(total)}개 중 ${formatNumber(done)}개`,
		restoreElsewhere: "복원하는 동안 다른 곳에서 한 변경 사항은 유지되지 않습니다.",
		restoreCancel: "취소",
		notSupervised:
			"Pi가 포그라운드(pi-roam server)에서 실행 중이라 복원 후 다시 시작해 줄 것이 없습니다. pi-roam start로 시작한 뒤 복원하세요.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
