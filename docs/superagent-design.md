# 技术方案：coding-agent 内的自主开发编排器

状态：草案，待评审
范围：单仓库、git 工作流、需求到 PR 的自动化
参考：DeepSeek Harness 的 `dsh-superagent` 两层模型（Main Session / Executor Session）

## 1. 问题与目标

目标是让一个 agent 接收一条开发需求，自己完成拆解、实现、联调、测试和交付。长任务意味着可能要跑几十分钟到几天，期间会重启、限流、失败、等待外部结果。把这一切塞进一个会话的上下文里不可行：上下文会爆，进程一挂状态就没了，而且 agent 自述“做完了”无法作为验收依据。

方案把系统分成两层，再加一个独立验证角色：

- 第一层 `Orchestrator`：只做计划、调度、裁决、合并、汇报，不写代码。
- 第二层 `Worker`：一个任务一个执行会话，在独立 worktree 里干活，只对第一层负责。
- `Verifier`：独立判定任务是否通过，只对第一层汇报证据。它不调用 worker，也不复用 worker 的结论。

目标：

1. 需求拆成有依赖的任务图，任务之间不直接通信。
2. 每个任务有不可变的写集和验收标准，worker 不能改自己的验收。
3. 内部测试和外部契约测试都由 verifier 在固定 commit 上重跑。
4. 全流程状态可恢复：进程重启后知道哪些任务在跑、哪些要重试、哪些在等人。
5. 模块边界可检查：越界修改在验证阶段失败，而不是靠提示词约束。

非目标：

- 多租户托管服务、浏览器操作、跨仓库编排。
- 无人值守自动合并到主分支。默认需要人工批准，自动合并是显式策略。
- 通用沙箱。worker 以当前用户权限运行，方案不提供安全隔离。

## 2. 总体架构

```mermaid
flowchart TB
    REQ[需求: issue/CLI/webhook] --> O

    subgraph L1[第一层: Orchestrator]
        O[Plan + 调度 + 裁决]
        STORE[(会话状态: Plan/Task/Attempt/Report)]
        O <--> STORE
    end

    O -->|派发 Task| W1[Worker A / worktree]
    O -->|派发 Task| W2[Worker B / worktree]
    O -->|派发 Task| W3[Worker C / worktree]

    W1 -->|Report + artifacts| O
    W2 -->|Report + artifacts| O
    W3 -->|Report + artifacts| O

    O -->|验收请求| V[Verifier]
    V -->|Verdict + Evidence| O
    V -->|命令 / HTTP 契约| EXT[被测系统或外部接口]

    O -->|集成| I[Integrator / plan branch]
    I --> PR[Pull Request]
```

关键约束：

- worker 之间没有通道。需要协作时，由 Orchestrator 创建新任务或依赖边。
- worker 只提交 `Report` 和产物引用，不修改任务状态。
- Orchestrator 不读 worker 的完整会话，只读结构化 Report、diff 统计和证据摘要。
- `ready` 不等于 `done`。只有 Verifier 的 `pass` 才能推进到 `done`。

### 2.1 与 DSH 原型的差异

DSH 是事件驱动的主动型 agent（GitHub/Feishu 事件 → Ticket），没有任务依赖图和独立验证器；验收主要靠 worker 自报和 PR 规则。本方案保留它的两层会话、Ticket/Assignment/Report 状态机和“worker 只对第一层负责”，并补三件事：

- 任务 DAG：支持有先后依赖的需求拆解。
- 独立 Verifier：pass/fail 由证据决定。
- 集成分支：多任务合并后再验证和交付。

### 2.2 完成信号与状态真相

“事件驱动”不是感知完成的唯一方式。Orchestrator 只需要一个等待句柄、一个截止时间、一份统一结果契约。事件只用于通知 UI；状态转换由 Orchestrator 提交。

| worker 形态 | 结束信号 | 失败 | 超时 |
|---|---|---|---|
| 进程内子会话（`createAgentSession`） | `prompt()` 在 run 结束时 resolve；`message_end` 给出权威 assistant 消息；`agent_settled` 表示不会自动续跑 | `prompt()` 抛错，或最后消息 `stopReason` 为 `error` | 截止时间到后 `session.abort()` + `waitForIdle()`；bash 工具在 abort/timeout 时杀掉整个进程树 |
| 子进程（`pi --mode json` 或 `RpcClient`） | 退出码加最后一条 JSON 事件；stderr 保留诊断 | 非零退出码、`stopReason: "error"` | 先 SIGTERM，五秒后 SIGKILL；`examples/extensions/subagent` 已实现 |
| Durable（后续可选） | 提交的 `wait()` 返回；任务状态 `pending/running/waiting/sleeping/completing` | 任务 outcome 为失败 | `sleep` 的 `until` 加 signals，重启后按存储时间重算 |

完成判定不解析自然语言：

- worker 必须调用 `submit_report` 工具，参数通过 schema 校验后才算一次有效结束。
- run 结束但没有调用 `submit_report`，记为 `no-report`，按失败处理。
- `submit_report` 在调用时校验：commit 存在、diff 非空、至少一条证据。校验失败返回工具错误，worker 可以继续修。
- `ready` 只是 worker 的声明；Verifier 的 `pass` 才是任务完成。

超时：

- 截止时间写入状态，定时器只负责唤醒。
- 进程重启后比较当前时间和截止时间；已过期直接判 `timed-out`，不重新等。
- 超时后保留 worktree 和已有证据，供重试或人工查看。

## 3. 领域模型

所有状态用带 `kind` 的 tagged union。

```ts
import type { JsonValue } from "@earendil-works/pi-ai";

type TaskId = string;
type AttemptId = string;
type ArtifactId = string;
type EvidenceId = string;
type CommitSha = string;

interface Question {
  text: string;
  options?: string[];
}

interface AssertionResult {
  name: string;
  pass: boolean;
  detail?: string;
}

type TaskKind = "implement" | "verify" | "integrate" | "investigate";

interface Plan {
  id: string;
  requirement: string;
  baseCommit: CommitSha;
  policyVersion: number;
  tasks: TaskSpec[];
}

// 计划冻结后不可修改。需求变化产生新的 Plan 版本。
interface TaskSpec {
  id: TaskId;
  kind: TaskKind;
  title: string;
  dependsOn: TaskId[];
  /** 仓库相对路径；worker 只能改这里面的文件。 */
  writeScope: string[];
  acceptance: Acceptance;
  budget: Budget;
}

interface CommandCheck {
  name: string;
  command: string;
  timeoutMs: number;
}

interface ContractCheck {
  name: string;
  request: {
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    url: string;
    headers?: Record<string, string>;
    body?: JsonValue;
  };
  expect: {
    status?: number;
    jsonSchema?: JsonValue;
    assertions: AssertionResult[];
  };
  /** 只写密钥名称，值由 Verifier 解析。 */
  secrets: string[];
  idempotencyKey?: string;
}

interface Acceptance {
  commands: CommandCheck[];
  contracts: ContractCheck[];
  /** 即使 writeScope 包含也不允许改的路径。 */
  protectedPaths: string[];
  /** 允许失败几次后判为不稳定。 */
  flakyReruns: number;
}

interface Budget {
  maxMinutes: number;
  maxTurns: number;
  maxCostUsd: number;
}
```

运行态与规格分离：

```ts
type TaskStatus =
  | { kind: "blocked"; on: TaskId[] }
  | { kind: "ready" }
  | { kind: "running"; attemptId: AttemptId }
  | { kind: "verifying"; attemptId: AttemptId }
  | { kind: "needs-person"; question: Question }
  | { kind: "done"; commit: CommitSha }
  | { kind: "failed"; reason: FailureReason }
  | { kind: "cancelled"; reason: string };

type AttemptStatus =
  | { kind: "queued" }
  | { kind: "preparing" }
  | { kind: "running" }
  | { kind: "reported" }
  | { kind: "ended"; outcome: AttemptOutcome };

type AttemptOutcome =
  | { kind: "reported"; report: Report }
  | { kind: "no-report" }
  | { kind: "crashed"; detail: string }
  | { kind: "timed-out" }
  | { kind: "aborted" };

type Report =
  | { kind: "progress"; note: string }
  | {
      kind: "ready";
      summary: string;
      commit: CommitSha;
      evidence: EvidenceId[];
      artifacts: ArtifactId[];
    }
  | { kind: "blocked"; question: Question }
  | { kind: "failed"; reason: FailureReason; evidence: EvidenceId[] }
  | { kind: "dropped"; reason: string };

type FailureReason =
  | { kind: "product"; detail: string }
  | { kind: "contract"; detail: string }
  | { kind: "environment"; detail: string }
  | { kind: "budget"; detail: string };
```

证据必须机器判定，并绑定具体 commit：

```ts
type Evidence =
  | {
      kind: "command";
      command: string;
      cwd: string;
      commit: CommitSha;
      exitCode: number;
      durationMs: number;
      stdout: ArtifactId;
      stderr: ArtifactId;
    }
  | {
      kind: "contract";
      name: string;
      commit: CommitSha;
      request: ArtifactId;   // 脱敏后的请求
      response: ArtifactId;  // 脱敏后的响应
      assertions: AssertionResult[];
      outcome: "pass" | "fail" | "inconclusive";
    };

type Verdict =
  | { kind: "pass"; evidence: EvidenceId[] }
  | { kind: "fail"; evidence: EvidenceId[]; reason: FailureReason }
  | { kind: "inconclusive"; evidence: EvidenceId[]; retryAfterMs: number };
```

### 3.1 状态机

```mermaid
stateDiagram-v2
    [*] --> blocked
    blocked --> ready: 依赖完成
    ready --> running: 派发
    running --> verifying: Report ready
    running --> needs_person: Report blocked
    running --> failed: Report failed 或超预算
    verifying --> done: Verdict pass
    verifying --> running: Verdict fail，新 Attempt
    verifying --> needs_person: Verdict inconclusive 且重试耗尽
    needs_person --> running: 人工回答或重试
    failed --> running: 人工重试
    ready --> cancelled: 人工取消
    blocked --> cancelled: 人工取消
```

不变量：

1. `TaskSpec`、`Acceptance` 在派发前冻结；worker 只能读。
2. 只有 Orchestrator 修改 `TaskStatus`；worker 只调用 `submit_report` 追加 Report。
3. `done` 必须引用 Verifier 的 `pass`，不能引用 worker 的 `ready`。
4. 每个 Evidence 绑定 `commit`；验证器检出该 commit 后重跑，不接受 worker 提供的测试结果。
5. 重试创建新的 `Attempt`，不修改旧 Attempt；旧 Attempt 的证据保留。
6. 外部副作用先落盘再执行，并用幂等键去重。

## 4. 两层职责

### 4.1 Orchestrator（第一层）

输入：需求、仓库状态、策略、任务图、Report/Evidence 摘要。

输出：Plan 版本、任务派发、人工问题、集成与 PR。

它做：

- 用 Planner 把需求拆成任务，校验 DAG 无环、写集合法、验收可执行。
- 按依赖和并发槽派发任务。
- 裁决冲突：两个任务写同一路径时，先调整计划或插入依赖边。
- 处理 `blocked`：向人提问，收到回答后恢复。
- 汇总证据，决定重试、放弃、升级人工。
- 触发集成任务，生成 PR。

它不做：

- 不写代码，不跑测试，不直接改 worktree。
- 不把 worker 的完整 transcript 放进上下文。
- 不把“worker 说完成了”当作验收。

上下文预算：每次决策只注入任务规格、Report 摘要、证据判定、diff 统计；完整日志和响应体放在 artifact 存储里，按 ID 引用。

### 4.2 Worker（第二层）

一个 Attempt 一个子会话和一个独立 worktree：

```bash
git worktree add .worktrees/<attemptId> -b agent/<planId>/<taskId>-<n> <baseCommit>
```

worker 用 `createAgentSession` 创建：

- `cwd` 指向 worktree。
- 工具限定为读、写、编辑、bash、测试相关工具；不提供 git push、合并、发布命令。
- `maxTurns` 和超时来自 `Budget`。
- 系统提示只包含任务规格、模块约定、验收命令；不包含其他任务的上下文。
- resource loader 必须排除 orchestrator 扩展本身，避免 worker 再启动编排器。

写入范围由 `beforeTool` 钩子拦截，验证阶段再做一次 diff 检查作为权威判定。

Report 规则：

- 结束前必须调用 `submit_report`，给出 `ready`、`blocked`、`failed` 或 `dropped` 之一。
- `ready` 必须带 commit、变更摘要、自测证据引用。
- 不能因为“看起来没问题”报告 ready；没有可执行证据只能报 `blocked` 或 `failed`。

### 4.3 Verifier（独立角色）

Verifier 不读 worker 会话，不信任 worker 的证据。它在干净的 detached worktree 上检出目标 commit，重跑：

1. `Acceptance.commands`：类型检查、单测、lint、边界检查。
2. `Acceptance.contracts`：HTTP 契约测试。
3. 写集检查：`git diff --name-only <base>..<commit>` 必须落在 `writeScope`，且不碰 `protectedPaths`。

外部契约检查的失败分类：

| 分类 | 例子 | 处理 |
|---|---|---|
| `product` | 断言失败、返回业务错误 | 任务失败 |
| `contract` | schema 不匹配、字段缺失 | 任务失败，可能生成“适配上游”新任务 |
| `environment` | DNS、连接拒绝、5xx、超时 | 不计产品失败，退避重试；耗尽后转人工 |

契约测试的凭据只以名称引用，由 Verifier 从环境或密钥存储解析；请求和响应脱敏后作为 artifact 保存。外部环境不稳定时使用录制回放 fixture，保证重跑可复现。

## 5. 运行时、状态与恢复

### 5.1 调度器

Orchestrator 不依赖事件总线，而是一个 supervisor 循环：

```text
loop:
  ready = tasks whose deps are done and whose write scopes do not overlap running tasks
  for task in ready[0 : freeSlots]:
    attempt = createAttempt(task)
    outcome = await runWorker(attempt, deadline)   // prompt() + timer
    record(outcome)
  if all tasks terminal:
    run integration and delivery
  else:
    await nextSignalOrTimer()                      // 人工回答、外部事件、截止时间
```

`runWorker` 的三条出口：

- `submit_report` 被调用并通过校验。
- `prompt()` 抛错或 session 报错。
- 截止时间到，`abort()` 并等待 idle。

没有第四条“模型自己说完成”。

### 5.2 状态持久化

MVP 不引入 Durable，复用 `coding-agent` 现有的会话持久化：

- Orchestrator 每次状态转换通过扩展 API 的 `pi.appendEntry("orchestrator/task", ...)` 写入；如果调度器作为核心模块直接持有 `SessionManager`，则用等价的条目追加接口。custom entry 不进入模型上下文，只用于重放。
- `session_start` 时用 `ctx.sessionManager.getEntries()` 或 `getBranch()` 重建任务图；不要用 `getEntries()` 的废弃分支。
- Worker 用 `SessionManager.create(cwd, sessionDir)` 持久化；重启后 `SessionManager.findById` 找回。Attempt 记录 session id 和 worktree 路径。
- 大对象（日志、HTTP 响应、diff）写 artifact 文件，状态里只存引用。

等以后需要多进程、Cloudflare 或跨任务原子提交，再把状态后端换成 Durable；领域模型不变。

### 5.3 重启恢复

进程重启时：

1. 重放 Orchestrator 的 custom entries，得到最后已知状态。
2. 处于 `running` 的 Attempt 标记 `crashed`，对应 Task 回到 `ready` 或 `needs-person`。
3. 新 Attempt 带恢复说明：先检查 worktree、git 历史、已存在的分支/PR/构建，再继续。
4. 比较当前时间和持久化的截止时间；已过期的直接判 `timed-out`。
5. 外部副作用使用 outbox：先在状态中记录“要创建分支/PR”，再执行；幂等键用 `planId + taskId + attemptNo`。

### 5.4 并发与预算

- 配置 `maxWorkers`；一个 Attempt 占一个槽。
- 保留一个“人工优先槽”，人的回答或状态查询不被新任务挤占。
- 每个 Attempt 有 `maxMinutes`、`maxTurns`、`maxCostUsd`。
- 超预算不是“失败重试”，而是 `needs-person`，由人决定加预算还是缩小范围。
- 外部等待有独立超时，超时后转 `inconclusive`，不直接判产品失败。

## 6. 集成与交付

- 每个 Plan 一个集成分支：`agent/<planId>/integration`。
- 每个任务一个分支：`agent/<planId>/<taskId>-<n>`。
- 任务完成后由 Integrator 按依赖顺序合并到集成分支；冲突产生新的集成 Attempt，反复冲突转人工。
- 集成分支上重跑完整验收（包括跨任务集成测试），通过后开一个 PR。
- 默认不自动合并。自动合并策略至少要求：
  - 所有必需检查通过；
  - diff 小于阈值；
  - 未触碰 `protectedPaths`；
  - 有要求的批准；
  - 不是首次贡献者的外部 PR。
- PR 上的评论、CI 结果、review 作为信号，重新进入 Orchestrator，不直接唤醒 worker。

## 7. 模块封装

封装不是靠文档约定，而是三层检查：

1. **派发前**：Planner 必须为每个任务声明 `writeScope`；写集互相重叠的任务不能并行。
2. **执行中**：`beforeTool` 钩子拒绝写集外的文件修改。
3. **验证时**：Verifier 用 diff 做权威检查；越界即失败。

跨模块修改的处理：

- 需要改共享模块时，单独建任务，写集是该模块；原任务通过 `dependsOn` 等待它。
- 模块的约定放在模块目录的 `AGENTS.md` 或技能文件里，由 Orchestrator 在派发时显式注入 worker 的 instructions。
- 仓库已有的边界检查（`npm run check`、entry graph 检查）直接作为验收命令复用。

## 8. 与 Pi 组件的映射

| 本方案 | Pi 现有能力 | 落点 |
|---|---|---|
| Orchestrator 会话 | `createAgentSession`、`SessionManager` | `coding-agent` |
| Worker 子会话 | `createAgentSession({ cwd, sessionManager, tools })` | `coding-agent` |
| 完成信号 | `prompt()` resolve、`message_end`、`agent_settled` | `AgentSession` |
| 超时与中止 | `abort()`、`waitForIdle()`、bash 进程树 kill | `AgentSession` / `core/tools/bash.ts` |
| 状态持久化 | `pi.appendEntry`、`SessionManager` | `coding-agent` |
| 工具 | `src/core/tools`、`customTools` | `coding-agent` |
| 扩展 | `src/extensions/*`、`DefaultResourceLoader` | `coding-agent` |
| CLI | `src/cli/*`、`main.ts` | `coding-agent` |
| 多提供商模型 | `packages/ai` | 已有 |
| 执行 shell | 内置 bash 工具 | 已有 |
| HTTP 契约 | `undici` 或 bash | 已有依赖 |
| 后台常驻 | `apps/p3` supervisor | 后续可选 |
| Durable 后端 | `packages/durable` | 后续可选，不进入 MVP |

`packages/agent` 不需要修改。它只负责单会话循环；子会话、持久化、worktree、验证都属于宿主层。

## 9. 代码落点

不新建包。功能放入 `coding-agent`：

```text
packages/coding-agent/src/core/orchestrator/
  types.ts        # TaskSpec / Report / Evidence / Verdict
  state.ts        # appendEntry 事件重放
  plan.ts         # 计划生成与 DAG 校验
  scheduler.ts    # 派发、等待、超时、重试、并发槽
  worker.ts       # createAgentSession + cwd + 工具限制
  report-tool.ts  # submit_report 工具与校验
  verifier.ts     # 命令与契约检查
  worktree.ts     # git worktree 生命周期
  artifacts.ts    # 内容寻址的日志与响应存储

packages/coding-agent/src/extensions/orchestrator/
  index.ts        # 注册工具与 /orchestrate 命令

packages/coding-agent/src/cli/
  orchestrator.ts # CLI 参数与运行入口
```

工具与核心的边界：

| 能力 | 形态 | 原因 |
|---|---|---|
| `plan` | 工具或命令 | 一次生成计划，结果可校验 |
| `delegate_worker` | 工具 | 一次派发，返回 attempt id |
| `submit_report` | worker 侧工具 | 结构化完成信号 |
| `verify_task` | 工具或命令 | 一次验证，返回 Verdict |
| `status` / `answer` / `stop` | 命令或工具 | 单步操作 |
| 任务图、并发、超时、恢复 | 核心模块 | 需要跨调用持有状态和 OS 资源，不能放在一次工具调用里 |

CLI 最小接口：

```bash
pi orchestrate plan --requirement "..."     # 只生成计划，不执行
pi orchestrate run --requirement "..."      # 执行到 PR 或人工问题
pi orchestrate status                       # 任务图与等待项
pi orchestrate answer <taskId> "..."        # 回答 blocked 的问题
pi orchestrate stop <taskId>                # 取消任务
```

## 10. 里程碑

### M0：可验证的骨架

- `worktree.ts`、`artifacts.ts`、命令 Verifier、`submit_report`。
- 给定固定的 TaskSpec，能执行一个任务并产出报告。
- 验收：命令失败时 Verifier 返回 fail；worker 不调用 `submit_report` 时任务失败。

### M1：单需求线性执行

- Planner 生成任务图，Orchestrator 串行派发。
- 支持 `blocked` 提问、超时和重试。
- 验收：fixture 仓库上从需求到 PR；杀掉进程后能恢复且不重复开 PR。

### M2：DAG 与并行

- 依赖调度、写集冲突检测、并发槽。
- 集成任务与集成分支。
- 验收：两个无依赖任务并行；写集重叠时拒绝并行；冲突可升级人工。

### M3：外部契约测试

- HTTP 契约检查、失败分类、退避重试、录制回放。
- 验收：stub 服务返回正确/错误/超时三种情况，分别得到 pass/fail/inconclusive。

### M4：常驻与面板

- 接入 `apps/p3` 的 supervisor，支持后台运行。
- 任务图面板、人工问题列表、成本统计。
- 验收：连续运行 24 小时，重启后任务继续，无重复副作用。

## 11. 风险

| 风险 | 说明 | 应对 |
|---|---|---|
| 计划质量 | 任务拆得太粗或依赖错误 | 先只支持单仓库、小需求；计划必须过 DAG 和写集校验；保留人工改计划入口 |
| 验收可被绕过 | worker 改测试或自述通过 | Verifier 独立检出 commit 重跑；保护测试文件；diff 写集检查 |
| 外部环境不稳定 | 联调接口超时、限流 | 失败分类 + 退避 + fixture 回放；环境失败不判产品失败 |
| 合并冲突 | 并行任务改同一区域 | 写集先行约束；集成任务兜底；反复冲突转人工 |
| 成本失控 | 长任务反复重试 | 每任务预算；计划总预算；超预算转人工 |
| 安全边界 | worker 以用户权限运行 | 明确声明非沙箱；不可信仓库改用独立进程或容器；保护敏感路径 |
| 上下文污染 | L1 读入过多 worker 输出 | 只读结构化摘要和证据；完整内容存 artifact |
| 单进程崩溃 | 所有 in-process worker 一起停 | 状态重放 + Attempt 重试；需要硬隔离时改用子进程 worker |

## 12. 待确认

1. 一个 Plan 对应一个 PR，还是每个任务一个 PR？当前方案选前者。
2. 外部契约测试的凭据由谁管理：进程环境、系统密钥链，还是单独的 secret 服务？
3. 自动合并是否一开始就关闭？当前方案默认关闭。
4. Orchestrator、Worker、Verifier 是否使用不同模型？建议 Worker 用能力强的模型，Planner 用较强模型，Verifier 只做执行与判定。
5. worker 默认用进程内子会话还是子进程？当前方案 MVP 用进程内，后续按隔离需求切换。
