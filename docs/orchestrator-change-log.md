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
