# Orchestrator 变更记录

每次提交一行，记录改了什么、验证了什么、已知限制。用于回溯和定位 bug。

## 2026-11-30 — feat(coding-agent): add orchestrator checkpoint store

- 分支：`feat/orchestrator-state`
- 提交：`893be1e9c`
- 范围：M1 状态与任务图
- 新增：
  - `src/core/orchestrator/types.ts`：Plan / TaskSpec / TaskStatus / AttemptStatus / Report / Verdict / Evidence / OrcEntry
  - `src/core/orchestrator/store.ts`：append-only JSONL 断点存储，校验状态转换，重开时重放
  - `src/core/orchestrator/plan.ts`：DAG 校验、环检测、写集冲突检测、初始状态、就绪判定、拓扑排序
  - `docs/superagent-design.md`：整体技术方案
- 测试：`test/orchestrator/plan.test.ts`、`test/orchestrator/store.test.ts`，共 31 个
- 验证：31 tests 通过；`npm run check` 通过
- 已知限制：
  - 没有 worker、verifier、worktree、CLI，不能作为产品运行
  - 写集冲突检查是任务两两比较，复杂度 O(n^2)
  - 状态文件单写者，没有跨进程锁

## 2026-11-30 — docs(coding-agent): start orchestrator change log

- 提交：见 `git log`
- 新增：本文件
- 说明：后续每个提交在这里追加一节

## 2026-11-30 — feat(coding-agent): add orchestrator worktree, verifier, and scheduler

- 分支：`feat/orchestrator-state`
- 范围：M2 执行闭环
- 新增：
  - `artifacts.ts`：内容寻址存储，命令输出/diff/证据按 sha256 存盘
  - `worktree.ts`：worker 分支 worktree、verifier detached worktree、移除与 prune
  - `verifier.ts`：在精确 commit 上重跑验收命令；写集/受保护路径检查；flaky 重跑；contract 未实现时返回 inconclusive
  - `report-tool.ts`：`submit_report` 工具与 sink 校验
  - `scheduler.ts`：依赖调度、并发槽、超时、重试、重启恢复（遗留 attempt 标记 crashed 后重跑）
- 修复：
  - `plan.ts` 的 `readyTaskIds` 之前会跳过初始状态为 `ready` 的任务，导致调度器不派发
  - verifier 适配 `BashOperations.exec` 返回 `{ exitCode }` 的实际接口
- 测试：新增 26 个，总计 57 个通过
- 验证：`npm run check` 通过（EXIT=0）
- 已知限制：
  - 外部契约测试未实现，带 contract 的任务返回 inconclusive
  - worker/verifier 是注入接口，真实 `AgentSession` 接入在 M3
  - 没有 planner，也没有 CLI/扩展命令
  - `needs-person` 还没有回答恢复的入口

## 2026-11-30 — feat(coding-agent): wire orchestrate command with real worker sessions

- 分支：`feat/orchestrator-state`
- 范围：M3 接入 coding-agent
- 新增：
  - `plan-file.ts`：计划 JSON 的信任边界校验；`HEAD` 解析为 commit sha；复用 DAG 校验
  - `session-worker.ts`：每个 attempt 建 worktree、起真实 `AgentSession`、限制工具集、挂 `submit_report`
  - `session-verifier.ts`：detached worktree 上调用 verifier，结束后清理
  - `cli/orchestrate-args.ts`：无依赖的参数解析，便于单测
  - `cli/orchestrate.ts`：`pi orchestrate plan|validate|run|status`
- 修改：`main.ts` 接入 orchestrate 子命令
- 测试：新增 plan-file 7 个、orchestrate-args 8 个；总计 72 个通过
- 验证：`npm run check` 通过（EXIT=0）；源码方式跑通 `orchestrate validate` 和 `orchestrate status`
- 已知限制：
  - 契约测试仍未实现
  - planner 的拆解质量取决于模型；失败时只报错，不会自动重试
  - `needs-person` 仍没有回答后恢复的入口
  - 真实 worker 路径没有自动化测试（需要模型），只测了装配相关部分

## 2026-11-30 — feat(coding-agent): add /orchestrate interactive command

- 分支：`feat/orchestrator-state`
- 范围：交互式入口
- 新增：
  - `core/orchestrator/planner.ts`：从 CLI 抽出的计划生成，只读会话 + JSON 校验
  - `extensions/orchestrator/index.ts`：`/orchestrate <需求>`，先生成计划并确认，再执行并汇报分支
  - `extensions/index.ts`：作为内置扩展注册，进入交互界面即可用
- 修改：
  - `scheduler.ts`：新增 `onTaskStatus` 回调，供 TUI 实时显示任务状态
  - `session-worker.ts`：允许传入当前会话的模型
  - `cli/orchestrate.ts`：复用 planner，删除重复的提示词代码
- 测试：新增状态回调用例；总计 73 个通过
- 验证：`npm run check` 通过（EXIT=0）
- 已知限制：
  - `/orchestrate` 只支持交互模式；脚本仍用 `pi orchestrate`
  - 一次只能跑一个计划（同一个 `.pi/orchestrator`）
  - 没有取消按钮，Ctrl+C 的行为取决于当前命令执行

## 2026-11-30 — feat(coding-agent): initialize git repositories for orchestrate

- 分支：`feat/orchestrator-state`
- 范围：首次使用体验
- 新增：
  - `core/orchestrator/repository.ts`：检测仓库根目录、判断是否有 commit、初始化仓库、创建空初始提交（用临时身份，不改全局 git 配置）
  - `test/orchestrator/repository.test.ts`
- 修改：
  - `extensions/orchestrator/index.ts`：不是仓库时弹确认并初始化；没有 commit 时询问是否创建空初始提交
  - `cli/orchestrate-args.ts` / `cli/orchestrate.ts`：新增 `--init`；没有它时不静默初始化，报错给出命令
  - `validate` 也会先把工作目录解析到仓库根
- 测试：总计 79 个通过
- 验证：`npm run check` 通过（EXIT=0）
- 已知限制：
  - 非 git 目录的 `run` 仍需要 `--init` 或先在交互模式初始化
  - 真正无 git 的顺序执行模式未实现

## 2026-11-30 — fix(coding-agent): repair and retry invalid planner JSON

- 分支：`feat/orchestrator-state`
- 问题：planner 返回带尾逗号、代码块、智能引号或被截断的文本时，`JSON.parse` 直接报错，整个计划失败
- 新增：
  - `core/orchestrator/planner-output.ts`：去除代码块、取第一个完整对象（正确跳过字符串内的花括号）、去尾逗号、转换智能引号
  - `test/orchestrator/planner-output.test.ts`：8 个解析用例
- 修改：`planner.ts` 解耦解析；解析或校验失败时，向同一会话追加一次纠正提示再试一次
- 测试：总计 87 个通过
- 验证：`npm run check` 通过（EXIT=0）
- 已知限制：输出被模型截断时仍会失败；第二次失败会报“after one retry”，需要重新发起或缩短需求

## 2026-11-30 — fix(coding-agent): speed up orchestrate planning

- 分支：`feat/orchestrator-state`
- 问题：planner 启动慢：加载项目扩展/技能/AGENTS.md，继承高 thinking 级别，并鼓励多轮探索
- 修改：
  - planner 使用最小 `DefaultResourceLoader`：无扩展、无 skills、无提示模板、无主题、无 AGENTS.md
  - planner 默认 `thinkingLevel: "low"`（worker 仍用当前会话的级别）
  - 提示词限制探索轮数：仓库为空或很小时直接出计划
  - planner 通过 `onProgress` 把工具调用显示在 footer，不再只是一直显示 planning
- 测试：92 个通过；`npm run check` 通过（EXIT=0）

## 2026-11-30 — fix(coding-agent): ignore contracts in plan files too

- 分支：`feat/orchestrator-state`
- 问题：旧计划文件里如果有非法 `contracts` 项，`run`/`validate` 仍会失败
- 修改：`loadPlanFile` 使用 `allowContracts: false`，与 planner 一致；契约检查未实现期间不再阻断
- 测试：新增 1 个，总计 93 个通过
- 验证：`npm run check` 通过（EXIT=0）

## 2026-11-30 — fix(coding-agent): shorten orchestrate confirmation

- 分支：`feat/orchestrator-state`
- 问题：确认对话框把整段计划放进标题，计划长时 Yes/No 选项被挤到看不见；且它用 ↑↓ + Enter，不是输入 y
- 修改：
  - 新增 `formatPlanSummary`：每个任务一行，无写集，依赖用编号
  - 确认前先把完整计划写入 `.pi/orchestrator/plan.json`，对话框提示文件路径
  - 取消时提示计划已保存，不执行
- 测试：新增 1 个，总计 94 个通过
- 验证：`npm run check` 通过（EXIT=0）

## 2026-11-30 — fix(coding-agent): report orchestrate failures and lockfiles

- 分支：`feat/orchestrator-state`
- 问题：失败时只显示“1 failed”，看不到原因；下游任务因阻塞不计入统计；Node 项目第一条任务常因 `package-lock.json` 越界失败
- 修改：
  - 结束通知附带前 3 个失败任务的 `kind: detail` 和 blocked 数量，并提示状态目录
  - `pi orchestrate status` 输出失败原因、阻塞依赖、问题文本和 commit
  - 解析计划时，写 `package.json` 的任务自动获得 `package-lock.json`、`pnpm-lock.yaml`、`yarn.lock` 写权限
  - planner 与 worker 提示词补充锁文件规则；worker 明确不提交 `node_modules`
- 测试：新增锁文件用例，总计 95 个通过
- 验证：`npm run check` 通过（EXIT=0）

## 2026-11-30 — fix(coding-agent): plan from a repository overview

- 分支：`feat/orchestrator-state`
- 问题：planner 仍是 agent 循环，每次工具调用都是一次模型往返；仓库大或含 `node_modules` 时尤其慢
- 修改：
  - 默认不给 planner 工具：启动时收集受控的仓库概览（`git ls-files` 前 300 个、`package.json`/`README.md`/`AGENTS.md` 前 4KB），一次请求出计划
  - `/orchestrate --explore <需求>` 保留读工具，用于需要深入看代码的场景
  - 提示词从 2-6 个任务改为 2-4 个，减少输出长度
  - footer 显示 planning 已用秒数，并显示会话建立耗时
  - 新增 `repository-overview.ts` 与 4 个测试
- 测试：总计 99 个通过
- 验证：`npm run check` 通过（EXIT=0）
- 已知限制：概览只含 tracked 文件和三个顶层文档；需要读具体实现时用 `--explore`

## 2026-11-30 — fix(coding-agent): show worker progress during orchestration

- 分支：`feat/orchestrator-state`
- 问题：worker 在独立会话里运行，主界面只显示 `task: running`，看起来像卡死
- 修改：
  - `WorkerAttemptContext` 新增 `onProgress`；`SchedulerOptions` 新增 `onWorkerProgress`
  - `session-worker` 订阅 worker 会话的 `tool_execution_start`，转成进度行
  - footer 显示 `task: 工具名 (已用秒数)`，每秒刷新；任务结束清除
  - CLI 不输出进度，保持脚本输出稳定
- 测试：新增进度转发用例，总计 100 个通过
- 验证：`npm run check` 通过（EXIT=0）

## 2026-11-30 — fix(coding-agent): install deps before verification and retry failed tasks

- 分支：`feat/orchestrator-state`
- 问题：Verifier 在干净的 detached worktree 里跑 `npm test`，但没有 `node_modules`，导致 `failed checks: test`；失败后也无法重试已有计划
- 修改：
  - Verifier 在验收前检测 `package.json`：有锁文件用 `npm ci --ignore-scripts`，否则 `npm install --ignore-scripts`，失败再回退到 `npm install`
  - 安装失败返回 `environment` 原因，并附输出尾部
  - 命令检查失败的原因里附上输出尾部，不再只有命令名
  - 调度器新增 `retryFailed`；CLI 新增 `--retry-failed`，可重跑上次失败的任务
- 测试：新增 retryFailed 和参数用例，总计 101 个通过
- 验证：`npm run check` 通过（EXIT=0）
- 已知限制：依赖安装目前只覆盖 npm；其他包管理器需要对应的安装命令

## 2026-11-30 — fix(coding-agent): start a new state file when the plan changes

- 分支：`feat/orchestrator-state`
- 问题：同一状态目录里换计划后，旧 plan id 已存在，新任务 id 在 store 里未知，报 `unknown task scaffold`
- 修改：
  - 新增 `openPlanState`：计划内容不同（同 id 不同任务，或不同 id）时，把旧 `state.jsonl` 重命名为 `state-<时间戳>.jsonl`，新计划从空状态开始
  - CLI 和 `/orchestrate` 都使用它，并提示归档路径
  - `ensurePlan` 在直接遇到计划不匹配时给出明确错误，而不是 `unknown task`
- 测试：新增 3 个归档用例，总计 104 个通过
- 验证：`npm run check` 通过（EXIT=0）

## 2026-11-30 — fix(coding-agent): run dependency install scripts during verification

- 分支：`feat/orchestrator-state`
- 问题：Verifier 用 `npm ci --ignore-scripts` 安装依赖，`better-sqlite3` 这类原生模块缺少 bindings，测试在 `new Database()` 处失败
- 修改：
  - 验证安装改用 `npm ci` / `npm install`，运行依赖的生命周期脚本
  - 失败详情尾部从 600 字符提高到 1600，能看到真正的错误行而不只是代码帧
- 理由：Verifier 本来就会执行 worker 的测试命令，跳过安装脚本并不能提供实际隔离
- 测试：104 个通过；`npm run check` 通过（EXIT=0）

## 2026-11-30 — fix(coding-agent): show verification progress

- 分支：`feat/orchestrator-state`
- 问题：验证阶段安装原生依赖（better-sqlite3）可能几分钟，期间没有任何进度，看起来像卡死
- 修改：
  - `VerifierRunner.verify` 新增 `onProgress`；验证器在检查写集、安装依赖、每个验收命令前上报
  - `session-verifier` 转发，调度器通过 `onWorkerProgress` 送出
  - `/orchestrate` footer 显示 `installing dependencies`、`check: test` 和已用秒数；verifying 状态也会更新标签
  - CLI `orchestrate run` 把任务状态和进度打印到 stderr，不再全程静默
- 测试：新增验证进度转发用例，总计 105 个通过
- 验证：`npm run check` 通过（EXIT=0）

## 2026-11-30 — fix(coding-agent): stack dependent tasks on dependency commits

- 分支：`feat/orchestrator-state`
- 问题：依赖任务仍从计划基础提交开始，看不到前置任务的代码；验证 diff 也用计划基础，导致依赖任务无效或验错
- 修改：
  - `WorkerAttemptContext` 新增 `dependencyCommits`；scheduler 从已完成依赖的 `done.commit` 汇总
  - worker 从第一个依赖提交创建 worktree，多个依赖依次 `git merge --no-edit`；返回实际 `baseCommit`
  - 验证使用 attempt 的 `baseCommit`，不是计划基础
  - 分支和验证 worktree 名字加入计划 id，避免重新规划后 `agent/<task>-1` 碰撞
  - 结束汇总的分支名同步带上计划 id
- 测试：新增依赖基线和命名用例，总计 107 个通过
- 验证：`npm run check` 通过（EXIT=0）
- 已知限制：多个依赖合并冲突会直接失败，尚无自动解决

## 2026-11-30 — feat(coding-agent): allow retrying a specific task

- 分支：`feat/orchestrator-state`
- 问题：`needs-person` 的任务（例如 worker 询问是否重试）无法用 `--retry-failed` 重跑
- 修改：
  - 调度器新增 `retryTasks`；对 `failed` 和 `needs-person` 状态的任务生效
  - CLI 新增 `--retry-task <id>`，可重复使用
- 测试：新增参数与 needs-person 重试用例，总计 109 个通过
- 验证：`npm run check` 通过（EXIT=0）

## 2026-11-30 — fix(coding-agent): clarify orchestrate plan confirmation

- 分支：`feat/orchestrator-state`
- 问题：计划确认框把任务、依赖和写集挤在一行，可读性差
- 新增：
  - `core/orchestrator/plan-format.ts`：按拓扑顺序编号，依赖用编号引用，标题和写集按宽度换行，只读任务标记 read-only
  - `test/orchestrator/plan-format.test.ts`
- 修改：`extensions/orchestrator/index.ts` 使用新的格式化输出
- 测试：总计 92 个通过
- 验证：`npm run check` 通过（EXIT=0）

## 2026-11-30 — fix(coding-agent): ignore planner contract entries

- 分支：`feat/orchestrator-state`
- 问题：planner 在 `acceptance.contracts` 里放非对象值，导致整个计划解析失败，而契约检查本来就未实现
- 修改：
  - `parsePlanJson` 新增 `allowContracts` 选项；planner 生成时忽略 contracts，手写计划仍校验
  - planner 提示词明确要求 `contracts` 始终为 `[]`
  - 缺少 `acceptance` 时默认为空验收
- 测试：新增 2 个；总计 89 个通过
- 验证：`npm run check` 通过（EXIT=0）
