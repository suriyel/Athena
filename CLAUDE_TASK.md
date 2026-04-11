# Athena Pipeline Fix Task

## Context

This is a continuation of the pipeline fix. Read `/home/finch/.openclaw/workspace/tmp/athena-task-prompt.md` for the full task description.

## Summary

1. Fix `src/utils/proxy-fetch.ts` - add timeout protection (15s) to all requests
2. Test proxy connectivity:
   - `curl -x http://127.0.0.1:10809 -m 5 -s -o /dev/null -w "%{http_code}" https://github.com`
   - `curl -x socks5://127.0.0.1:10808 -m 5 -s -o /dev/null -w "%{http_code}" https://github.com`
3. Choose correct proxy protocol based on test results
4. Restart Athena and verify `sourcesSuccess >= 1`

## How to use Claude Code in this session

When you run `/usr/local/bin/claude` in this directory, it will automatically read this CLAUDE_TASK.md file at startup. Execute the tasks described above.

After completing the work, summarize what was done and the verification results.
