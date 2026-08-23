# The Britt Truthful Execution — Hostile Audit

## HOSTILE AUDIT

- Claim: Desktop chat requests can produce and execute real tools.
- Evidence: Live `/chat` request selected `llama3.2`, emitted `system_info`, executed it, and returned hostname `JustinLenovo`, 12 CPUs, memory, uptime, and Node version.
- Failures found: The original widget sent `autoExecute: false`; operational keywords selected the 1.5B coder model; oversized episodic memory delayed inference.
- Fixes applied: Widget and CLI now enable execution; normal operational requests use the chat model; retrieved context is capped at 6,000 characters; missing tool JSON is labeled `not_executed`.
- Residual risk: Local model execution takes roughly 40 seconds for the audited request.

- Claim: Every tool advertised in the generated prompt resolves to an executable handler.
- Evidence: Registry/prompt parity test covers 26 named tools; live `/health` reports the same 26 tools; file, scheduler, desktop screenshot, Windows system, and Ubuntu paths were exercised by automated or live tests.
- Failures found: The original prompt advertised tools absent from the dispatcher; scheduler runs only changed timestamps.
- Fixes applied: One registry now generates the prompt and dispatcher; missing handlers were implemented; scheduled PowerShell jobs now return stdout/stderr evidence.
- Residual risk: Google Drive handlers are executable but Drive OAuth credentials are not currently installed; they fail with an explicit configuration error until connected.

- Claim: Routine owner work is not trapped behind approvals.
- Evidence: A live trusted workspace write/read completed without approval. Read-only diagnostics, ordinary PowerShell, and desktop helpers are auto-approved.
- Failures found: Original `ask_first` policy blocked every write and command; desktop helpers were still over-gated after the first repair.
- Fixes applied: `owner_operator` is the active and fresh-install default. Approval is limited to destructive operations, sensitive/credential paths, privilege escalation, persistence, Drive transfers, scheduled creation/change, and writes outside trusted folders.
- Residual risk: Classification is pattern-based; unknown tools default to requiring approval.

- Claim: Approval protects state without becoming a blanket handcuff.
- Evidence: Live deletion without approval returned `approvalRequired: true` and left the file present; replaying the exact call with approval deleted it. The widget sends only `pendingApprovalCalls` during replay.
- Failures found: Original widget had no approval controls; permanent denials were initially mislabeled as approval prompts.
- Fixes applied: Visible exact-action Approve/Reject card and exact-call replay.
- Residual risk: The current approval queue is held by the browser response rather than durable server storage, so refreshing discards it safely.

- Claim: Ubuntu execution and disk inspection are real.
- Evidence: Live SSH execution on `ichabodcrane` returned block-device and filesystem data. It identified a 119.2 GB SanDisk SSD and a 931.5 GB WD HDD; the large storage filesystem is mounted at `/mnt/storage` with 763 GB free.
- Failures found: Initial sandbox-owned backend lacked the normal user's SSH context; host-key state was not isolated; `smartctl` is absent on Ubuntu.
- Fixes applied: Backend runs in the normal user context; SSH uses a dedicated known-host file with accept-new semantics; host allowlisting, timeouts, stdout/stderr, and failure evidence are implemented.
- Residual risk: SMART attributes remain unavailable until an authenticated administrator installs `smartmontools`; passwordless administration is not enabled, and the tool reports this instead of claiming SMART success.

- Claim: Memory does not silently preserve model inventions.
- Evidence: Final live model-mediated execution returned `storedMemories: []`; the unsolicited false preference created during audit was removed.
- Failures found: Model memory candidates were previously stored before verification.
- Fixes applied: Candidates are stored only when the operator explicitly asks The Britt to remember something.
- Residual risk: Explicit memory requests still depend on the model producing an accurate candidate and remain operator-directed.

## Verification Summary

- Automated tests: 17 passed, 0 failed.
- Source syntax: every `app/backend/src/*.js` file passed `node --check`.
- Backend: online at `127.0.0.1:8788` under PID 19156 at audit time.
- Ollama: online with `llama3.2` and `qwen2.5-coder:1.5b` installed.
- Human-facing client module: HTTP 200.
- Screenshot proof: `workspace/hostile-audit-screen.png` exists.
- Trusted write proof: `workspace/capability-proof.txt` contains the exact live write result.

VERDICT: READY

## Ubuntu Capability Expansion — 2026-08-23

- Claim: Normal language can select explicit Ubuntu tools rather than relying on a generic shell prompt.
- Evidence: A live chat request selected and executed `ubuntu_system_info` and `ubuntu_disk_health` on `ichabodcrane` with no approval.
- Claim: Remote file operations and transfers are real.
- Evidence: Live SSH write/read with a path containing spaces returned exact content; blocked deletion preserved the file; exact approval deleted it; SCP upload/download returned identical content and remote cleanup succeeded.
- Claim: Ubuntu scheduling is real.
- Evidence: A benign user cron job was created, listed, executed with `schedule-proof` output, blocked from deletion without approval, deleted with exact approval, and confirmed absent afterward.
- Claim: Remote graphical tools are honest.
- Evidence: Screenshot execution returned a concrete `DISPLAY is not set` failure rather than claiming an image existed.
- Permission audit: Routine reads, ordinary remote writes, diagnostics, graphical helpers, and existing schedule runs execute immediately. Deletion, transfers, sensitive paths, privilege escalation, and schedule creation/deletion require approval.
- Registry audit: 46 prompt-advertised tools resolve to executable handlers from the single registry.
- Automated verification: 21 tests passed, 0 failed before final publication.

VERDICT: READY
