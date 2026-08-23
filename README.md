# The Britt

The Britt is a Windows-first local execution assistant backed by Ollama. It provides real file, PowerShell, desktop, scheduling, Google Drive, memory, diagnostics, and configured Ubuntu SSH tools through a local web interface.

## Start

1. Install Node.js 20 or newer and Ollama.
2. From `app/backend`, run `npm install`.
3. Pull the default model with `ollama pull llama3.2`.
4. Run `Launch-TheBritt-Backend.ps1`.
5. Open `Talk-TheBritt.html` or run `Talk-TheBritt.cmd`.

The backend listens on `http://127.0.0.1:8788`.

## Test

```powershell
cd app\backend
npm test
```

Runtime memory, logs, credentials, tokens, SSH state, and operator workspace files are intentionally excluded from version control.
