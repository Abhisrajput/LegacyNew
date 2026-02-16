# Parallel Runner Contract (Stage 6)

Stage 6 local mode posts to:

- `POST {VITE_PARALLEL_RUNNER_URL}/parallel-run`

## Request

```json
{
  "projectId": "string",
  "timeoutSeconds": 900,
  "scenarios": ["Scenario A", "Scenario B"],
  "legacy": {
    "path": "/absolute/path/to/legacy/repo",
    "setupCommand": "npm ci",
    "testCommand": "npm test -- --run"
  },
  "modernized": {
    "sourceType": "in_memory | local_path",
    "path": "/absolute/path/to/modernized/repo",
    "setupCommand": "npm ci",
    "testCommand": "npm test -- --run",
    "files": [
      { "path": "src/app.ts", "content": "..." }
    ]
  }
}
```

Notes:

- `modernized.sourceType` controls how target code is resolved.
- `in_memory`: use `modernized.files`.
- `local_path`: require `modernized.path`.
- If `modernized.path` is omitted in `in_memory` mode, the runner should materialize `modernized.files` into a temp workspace before executing commands.
- The same `testCommand` should run against both codebases for aligned matrix comparison.

## Response

```json
{
  "legacyResults": [
    { "name": "Scenario A", "status": "pass", "duration": 123 }
  ],
  "modernResults": [
    { "name": "Scenario A", "status": "pass", "duration": 98 }
  ],
  "assessment": "string",
  "matrix": [
    {
      "name": "Scenario A",
      "legacyStatus": "pass",
      "modernStatus": "pass",
      "legacyDuration": 123,
      "modernDuration": 98,
      "durationDelta": -25
    }
  ],
  "logs": {
    "legacy": "stdout/stderr",
    "modernized": "stdout/stderr"
  }
}
```

Minimum required fields are `legacyResults`, `modernResults`, and `assessment`.
