# The Britt Truthful Execution Repair Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every advertised The Britt capability executable from the desktop chat with evidence and proportionate owner-first permissions.

**Architecture:** A single executable tool registry supplies handlers, prompt descriptions, permissions, and health reporting. The chat executes safe calls immediately and returns exact pending calls for one-click approval when risk is genuinely high.

**Tech Stack:** Node.js 20+, ES modules, `node:test`, Express, PowerShell, Ollama, Google Drive API.

**Spec:** `docs/superpowers/specs/2026-08-23-truthful-execution-repair-design.md`

## Global Constraints

- No advertised capability may be removed.
- Operate only on targets the operator explicitly puts in scope.
- Routine trusted work and read-only diagnostics run without approval.
- Destructive actions, credential access, privilege escalation, persistence, Drive transfer, and untrusted writes require approval.
- No completion claim without concrete tool evidence.

---

### Task 1: Truthful executable tool registry

**Files:**
- Create: `app/backend/test/tools.test.js`
- Modify: `app/backend/src/tools.js`
- Modify: `app/backend/src/agentPrompt.js`
- Modify: `app/backend/package.json`

**Interfaces:**
- Produces: `TOOL_DEFINITIONS`, `describeTools()`, `executeToolCall(call, options)`.
- Each definition exposes `description`, `input`, `risk`, and `handler`.

- [ ] Write failing tests proving every currently advertised tool is registered and prompt output is generated from the registry.
- [ ] Run `npm test` and confirm failures identify missing registry entries.
- [ ] Implement file search/copy/move/delete, desktop helpers, system information, diagnostics, Drive search/download, and scheduler handlers.
- [ ] Generate the prompt tool list from `describeTools()`.
- [ ] Run `npm test` and confirm Task 1 tests pass.

### Task 2: Owner-first permissions

**Files:**
- Create: `app/backend/test/permissions.test.js`
- Modify: `app/backend/src/permissions.js`
- Modify: `data/permissions.json`

**Interfaces:**
- Produces: `evaluateToolPermission(name, args, options)` returning `{allowed, requiresApproval, reason, risk}`.
- Consumes registry risk metadata through tool name and arguments.

- [ ] Write failing table tests for immediate trusted writes/read-only diagnostics and gated destructive, privileged, credential, persistence, Drive-transfer, and untrusted operations.
- [ ] Run `npm test` and confirm routine shell/trusted write cases fail under the old policy.
- [ ] Implement `owner_operator` policy with trusted-path and read-only-command classification plus immutable ODIN target denial.
- [ ] Run `npm test` and confirm the permission matrix passes.

### Task 3: Reliable execution routing and approval replay

**Files:**
- Create: `app/backend/src/app.js`
- Create: `app/backend/test/chat.test.js`
- Modify: `app/backend/src/server.js`
- Modify: `app/backend/src/llm.js`

**Interfaces:**
- Produces: `createApp(dependencies)` for integration tests.
- Chat response includes `toolCalls`, `toolResults`, `pendingApprovalCalls`, and `needsApproval`.

- [ ] Write failing integration tests for automatic safe execution, pending exact-call approval, approved replay, kill switch, and malformed model execution output.
- [ ] Run `npm test` and confirm chat routing tests fail against current behavior.
- [ ] Extract the Express app factory and implement pending-call response/replay without broad approval state.
- [ ] Keep operational routing on the chat model unless `role: "coder"` is explicitly requested.
- [ ] Run `npm test` and confirm integration tests pass.

### Task 4: Human-facing widget execution

**Files:**
- Create: `app/backend/test/widget.test.js`
- Modify: `Talk-TheBritt.html`

**Interfaces:**
- Consumes `/chat` responses and `/tools/execute-batch` exact calls.
- Renders execution results plus Approve and Reject controls only when `needsApproval` is true.

- [ ] Write a failing behavioral DOM-contract test that submits with `autoExecute: true`, renders pending calls, and replays only those exact calls with `approved: true`.
- [ ] Run `npm test` and confirm the widget contract fails because execution is disabled and controls are absent.
- [ ] Implement automatic execution and approval cards with explicit risk/path/command display.
- [ ] Run `npm test` and confirm the widget contract passes.

### Task 5: Ubuntu execution and disk-health workflow

**Files:**
- Create: `app/backend/test/ubuntu.test.js`
- Modify: `app/backend/src/tools.js`
- Modify: `app/backend/src/agentPrompt.js`

**Interfaces:**
- Produces: `ubuntu_exec {host, command}` and `ubuntu_disk_health {host}` tools.
- Disk-health handler performs read-only discovery and SMART status commands over SSH and returns stdout/stderr/exit evidence.

- [ ] Write failing tests for host validation, read-only disk-health command construction, SSH failure reporting, and approval requirements for privileged/mutating remote commands.
- [ ] Run `npm test` and confirm Ubuntu tools are absent.
- [ ] Implement SSH execution with argument-safe `execFile`, configured-host allowlisting, timeouts, and structured evidence.
- [ ] Run `npm test` and confirm Ubuntu tests pass.

### Task 6: Hostile audit loop and live smoke verification

**Files:**
- Create: `app/backend/test/claims-audit.test.js`
- Create: `docs/audits/2026-08-23-truthful-execution-hostile-audit.md`

**Interfaces:**
- Audit consumes system prompt, tool registry, permission matrix, widget contract, and `/health` readiness output.

- [ ] Write a failing audit test that invokes every registered tool with a controlled valid or intentional readiness fixture and rejects undocumented/dead handlers.
- [ ] Run the full suite and record the initial failures.
- [ ] Fix each deficiency one at a time, rerunning the focused test after every change.
- [ ] Run `npm test`, `node --check` on production modules, backend health smoke, and a safe real workspace write/read round trip.
- [ ] Record claims, evidence, failures, applied fixes, and residual external-service readiness in the audit document.
- [ ] Repeat the audit until no code or wiring deficiency remains.
