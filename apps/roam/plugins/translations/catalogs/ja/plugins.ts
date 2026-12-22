// The built-in plugins' titles and descriptions in Japanese, by plugin name (their `plugin.json`s' English otherwise).

import type { PluginTextsEntry } from "@earendil-works/pi-roam/v1/web";

/** Every built-in plugin's Japanese title and description. */
export const pluginTexts: PluginTextsEntry = {
	locale: "ja",
	plugins: {
		"pi.agent-to-agent": {
			title: "エージェント間通信",
			description:
				"セッションのメインエージェントが、エージェントネットワーク内の他のセッションのエージェントにメッセージを送り、質問し、停止させ、メッセージを送ってきた相手に返信できるようにします。",
		},
		"pi.auth": {
			title: "サインイン方法",
			description:
				"モデルプロバイダー、MCPサーバー、Radiusなど外部サービスへのサインイン。サインインフォームと、ブラウザーからPiへの戻りを扱います。",
		},
		"pi.backup": {
			title: "バックアップ",
			description:
				"このPiのセッションとデータを、Piのマシン上のフォルダーまたはRadiusにバックアップし、バックアップから新しいPiを復元します。",
		},
		"pi.canvas": {
			title: "キャンバス",
			description:
				"ユーザーとエージェントがリアルタイムに一緒にスケッチする共有ボード。全員のカーソルが表示されます。",
		},
		"pi.chrome": {
			title: "ページの枠",
			description: "アプリの切り替えとタイル、プラグインページ、外観や言語など各ユーザー自身の設定。",
		},
		"pi.coding": {
			title: "コーディング",
			description: "コーディングアプリとそのワークスペースの種類：プロジェクトとそのセッション。",
		},
		"pi.commands": {
			title: "コマンドとキー",
			description:
				"コマンド、コマンドパレット、キーボードショートカット。ユーザーごとのキーを編集するエディター付き。",
		},
		"pi.control": {
			title: "プラグイン",
			description:
				"オーナーとエージェントが、各プラグインの状態を確認し、npm、Git、フォルダーからプラグインを追加し、変更を適用してPiを再起動できます。",
		},
		"pi.context": {
			title: "コンテキストツール",
			description:
				"エージェントが自分のコンテキストに使うツール：会話の過去のメッセージの検索と読み取り、新しいコンテキストへの引き継ぎ。",
		},
		"pi.debug": {
			title: "セッション情報",
			description:
				"セッションのデバッグ用ビュー。会話、実際に使われるプロンプトとツール、各実行のトレース、Durableのタスクとドキュメント、保存場所を表示します。",
		},
		"pi.docs": {
			title: "ドキュメント",
			description:
				"PiとPi Roamとは何かをすべてのエージェントに伝え、Pi Roamとすべてのプラグインのドキュメントを読めるようにします。",
		},
		"pi.environments": {
			title: "マシン",
			description:
				"セッションが作業するマシン（このデバイスを含む）：誰がマシンを使えるか、マシンへの接続、マシンから送るHTTPリクエスト。",
		},
		"pi.files": {
			title: "ファイル",
			description:
				"セッションから見たマシンのファイル：閲覧、プレビュー、ダウンロードとアップロード、メッセージ入力欄の添付ファイル。",
		},
		"pi.harness": {
			title: "エージェントハーネス",
			description:
				"セッションのエージェントを実行し、ツールを提供します。各種類が追加するツールと、アイテムや場所を扱うツールです。",
		},
		"pi.home": {
			title: "ホーム",
			description:
				"ホームアプリ。新しいPiではPi Roamの紹介とモデルプロバイダーの選択、その後はアプリ、グローバルのアイテム、モデルを表示します。",
		},
		"pi.host-bridge": {
			title: "デスクトップアプリ連携",
			description: "デスクトップアプリとRadiusシェルへの通信チャネルの、ページ側。",
		},
		"pi.html-widgets": {
			title: "HTMLウィジェット",
			description:
				"エージェントが書くHTMLウィジェット。すべてのバージョンが保存され、それぞれ専用のサンドボックス化されたフレームに表示されます。",
		},
		"pi.layout": {
			title: "ペインのレイアウト",
			description: "ページのペインのグリッド：分割、チップ、ペインの移動。",
		},
		"pi.markdown-documents": {
			title: "Markdownドキュメント",
			description:
				"エージェントとユーザーがリアルタイムで一緒に編集するMarkdownドキュメント。コメントはセッションのエージェントに送られます。",
		},
		"pi.mcp": {
			title: "MCPサーバー",
			description:
				"Piが接続するModel Context Protocolサーバー、そのサインインとツール、mcp.jsonファイルのサーバー。",
		},
		"pi.mentions": {
			title: "メンション",
			description:
				"メッセージ入力欄のメンション：@でユーザー、エージェント、その他の種類をメンションし、送信時にエージェント向けに展開します。",
		},
		"pi.model-tools": {
			title: "モデルツール",
			description: "モデルプロバイダーが提供するモデルを使う、エージェントの画像生成ツールと分類ツール。",
		},
		"pi.onboarding": {
			title: "Piを組み立てる",
			description:
				"オーナー向けにPiを案内するガイドツアー：グローバルのアイテム、セッションとそのエージェント、エージェントが作るもの、スマートフォンからのPi。ホームのタイルから、またはコーディングの新しいセッションで「ツアーを見る」から始めます。",
		},
		"pi.ports": {
			title: "ポート転送",
			description: "マシンのポートで待ち受けるプログラムに、専用のアドレス（非公開または公開）を割り当てます。",
		},
		"pi.preferences": {
			title: "環境設定",
			description:
				"テーマや言語など、各ユーザー自身の設定。サインインするどのブラウザーにも引き継がれます。プラグインが設定を追加することもできます。",
		},
		"pi.prompt": {
			title: "プロンプト",
			description: "エージェントのプロンプトに入るもの：指示、AGENTS.mdファイル、スキル、プロンプトテンプレート。",
		},
		"pi.providers": {
			title: "モデルプロバイダー",
			description:
				"サブスクリプションまたはAPIキーでPiをプロバイダーのモデルにサインインさせるか、任意のアドレスの互換エンドポイントに接続します。",
		},
		"pi.public-address": {
			title: "公開アドレス",
			description:
				"このPiがlocalhost以外で応答するホスト名。リバースプロキシやトンネルがこのPiに転送するホスト名など。",
		},
		"pi.radius": {
			title: "Radius",
			description: "PiのRadiusへのサインイン：そのモデル、MCPサーバー、マシン、Radius経由のリモートアクセス。",
		},
		"pi.runner": {
			title: "セッションランナー",
			description: "各セッションのワーカーを、それぞれ独立したプロセスとして実行します。",
		},
		"pi.search": {
			title: "セッション検索",
			description: "Piのデータと一緒に保持するインデックスを使った、セッションのトランスクリプトの検索。",
		},
		"pi.secrets": {
			title: "シークレット",
			description: "暗号化された値、回復キー、ファイル・macOSキーチェーン・プラグインの保管庫間の移行。",
		},
		"pi.sessions": {
			title: "セッション",
			description: "セッションというワークスペースの種類と、そのエージェント。",
		},
		"pi.shell-env": {
			title: "シェル環境",
			description: "サーバーのマシンのログインシェルの環境。起動ファイルの変更に追従します。",
		},
		"pi.sign-in": {
			title: "サインイン",
			description: "トークンによるサインイン、オーナーリンク、招待ページ。",
		},
		"pi.ssh": {
			title: "SSHホスト",
			description: "マシンとしてのSSHホスト：その接続、鍵、オーナーのSSHエイリアス。",
		},
		"pi.subagents": {
			title: "サブエージェント",
			description:
				"セッションのエージェントが開始するサブエージェント：トランスクリプト内のカード、サブエージェントの会話への切り替え。",
		},
		"pi.git": {
			title: "Git",
			description:
				"Gitリポジトリから、既定のブランチから分岐して以降のブランチのコミット、未コミットの変更、それらの差分を読み取り、「変更」ペインに表示します。",
		},
		"pi.terminals": {
			title: "ターミナル",
			description: "マシンのデーモンが実行し続けるセッションのターミナルと、エージェントのターミナルツール。",
		},
		"pi.things": {
			title: "ワークスペース",
			description: "ワークスペースとアイテムの設定と共有、追加・招待・管理・移動のダイアログ、ユーザーとグループ。",
		},
		"pi.tools": {
			title: "コーディングツール",
			description: "コーディングツールのread、write、edit、bashと、トランスクリプト内のそのカード。",
		},
		"pi.transcript": {
			title: "トランスクリプト",
			description: "会話のトランスクリプトとメッセージ入力欄。ボタン、入力補完、添付ファイル付き。",
		},
		"pi.vcs": {
			title: "バージョン管理",
			description:
				"セッションの変更をレビューとして表示：ベースブランチから作業コピーまでのスタック、差分、ユーザーとエージェントの間のコメント。Gitなどのバックエンドは他のプラグインが提供します。",
		},
		"pi.translations": { title: "翻訳", description: "組み込みプラグインのテキストを英語以外の言語に翻訳したもの。" },
	},
};
