# Secrets: Bitwarden Secrets Manager

All API keys and tokens live in Bitwarden Secrets Manager, not in `.env` files or git.

## Projects

| Project            | Used by                                                   |
|--------------------|-----------------------------------------------------------|
| `valuation-engine` | repo root, `Centralbank-Compass/`, `KOSPI/`, `NEER/`      |
| `automation`       | `Automation/` (Telegram bot, Gmail, CFO)                  |
| `onchain`          | `On-chain-analysis/`                                      |

Each machine (your laptop, the Oracle server) and each AI agent gets its own
**machine account**, with access only to the projects it needs. Revoke one
account's token and nothing else breaks.

## One-time setup (you, not an agent)

1. Sign up at bitwarden.com, open **Secrets Manager** (free plan).
2. Create the three projects above.
3. Create a machine account, give it **write** access to all three, and make an
   access token. This one is only for the import.
4. Install the CLI: `cargo install bws --locked` (official, from github.com/bitwarden/sdk-sm; or download a release zip from that repo). It is not in Homebrew.
5. In your own terminal:

   ```bash
   export BWS_ACCESS_TOKEN=...            # paste, don't save in a file
   python3 scripts/secrets/bws_import_env.py --dry-run
   python3 scripts/secrets/bws_import_env.py
   unset BWS_ACCESS_TOKEN
   ```

6. Check the secrets in the web app, then delete the import token and the local
   `.env` files.
7. Create the long-lived machine accounts with **read-only** access, e.g.
   `oracle-prod` (all projects it runs) and `agent-<name>` (only what that agent needs).

## Running code with secrets

`bws run` injects a project's secrets as environment variables for one command:

```bash
bws run --project-id <PROJECT_ID> -- python3 app.py
bws run --project-id <PROJECT_ID> -- npm start
```

On Oracle, set `BWS_ACCESS_TOKEN` for the `oracle-prod` account in the service's
environment (systemd `EnvironmentFile` with mode 600, or a Docker secret), and
wrap the start command with `bws run`.

## Rules for AI agents

- Never ask for, print, log, or commit a secret value. Refer to secrets by key name.
- To run code that needs secrets, wrap it: `bws run --project-id <id> -- <cmd>`.
- Do not run `bws secret get` or `bws secret list` and show the output; it contains values.
- To add a new secret, tell the user the key name and project; the user adds it
  in the Bitwarden web app.
- Never write a `.env` file with real values. `.env.example` with empty values is fine.
