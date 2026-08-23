# The Britt Truthful Execution Repair

## Goal

Make every capability advertised by The Britt real, reachable from the desktop chat, permissioned without routine friction, and evidenced by tool results. No advertised capability will be removed.

## Architecture

One tool registry is the source of truth for the prompt, health endpoint, permission classification, and dispatcher. Each entry defines its input contract, handler, risk category, and readiness probe. The prompt is generated from that registry instead of maintaining a second fictional list.

The desktop chat submits execution requests with automatic execution enabled. Read-only operations and ordinary writes inside trusted folders run immediately. An approval card appears only for destructive operations, credential access, privilege escalation, persistence, Drive transfers, or writes outside trusted folders. Approval resubmits the exact proposed tool call; rejection performs nothing.

## Capabilities

The registry will implement the currently advertised tools: directory listing, file reading/writing/appending/search/copy/move/delete, directory creation, PowerShell, application launch, folder opening, clipboard writing, screenshot capture, system information, diagnostics, Google Drive upload/list/search/download, and scheduler list/create/run/delete.

Windows PowerShell remains the local command bridge. Ubuntu work uses explicit SSH commands through that bridge, with `ichabodcrane` as the configured host. Read-only Ubuntu diagnostics run without approval. Package installation, privilege escalation, destructive disk operations, and persistence require approval.

## Model Behavior

Operational requests use the general chat model unless an explicitly selected model is supplied. The system prompt requires execution JSON for action verbs and forbids tutorial-only responses when a matching tool exists. Malformed or missing tool calls are reported honestly and never presented as completed work.

## Testing and Audit

Node's built-in test runner will cover registry/prompt parity, all handler contracts, trusted routine execution, approval boundaries, exact-call approval replay, unknown tools, kill switch behavior, execution-mode chat routing, model selection, and failure reporting. External services and GUI effects are dependency-injected for deterministic tests; live readiness is separately reported.

Each implementation stage follows red-green-refactor, then a falsifiable evidence check. The final hostile audit compares every prompt claim with the registry, tests all risk classes, scans for bypasses or dead tools, verifies the widget's human-facing execution and approval paths, and repeats until no deficiency remains.

## Safety Boundary

The Britt operates only on targets the operator explicitly puts in scope. Secrets are redacted from logs. Routine trusted work is not approval-gated. High-impact actions remain gated because owner-first control requires preventing accidental destructive execution, not disabling the assistant.
