# CLI error fixtures (claude 2.1.332)

- signed-out: recorded (`npx tsx scripts/fixtures/record-cli-errors.ts`, run with `CLAUDE_CONFIG_DIR` set to an empty temp folder)
- offline: synthetic sample (`tests/samples/cli-errors/offline.json`); a live run with `HTTPS_PROXY`/`HTTP_PROXY` = `http://127.0.0.1:9` retried until the 30 s timeout and classified as timeout
- timeout: recorded (same recorder, real argv with a 1 ms timeout; only the timeout flag and kill are kept)
- limit: synthetic sample (`tests/samples/cli-errors/limit.json`); a usage limit cannot be triggered on demand
