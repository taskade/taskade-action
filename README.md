# Taskade Task action

Create a task in a [Taskade](https://www.taskade.com) project from a GitHub Actions workflow. The action can also add a note to the new task and mark a task as complete.

The action calls the [Taskade REST API v1](https://www.taskade.com/api/documentation/v1) with a personal access token.

## Setup

1. Create a personal access token at [taskade.com/settings/api](https://www.taskade.com/settings/api).
2. In your repository, open **Settings > Secrets and variables > Actions**. Add the token as the secret `TASKADE_TOKEN`.
3. Open the Taskade project that gets the tasks. Copy the project ID from the URL: `https://www.taskade.com/d/<project-id>`. Add it as the variable `TASKADE_PROJECT_ID`.

## Example: a task for each new issue

```yaml
name: Issue to Taskade

on:
  issues:
    types: [opened]

permissions: {}

jobs:
  taskade:
    runs-on: ubuntu-latest
    steps:
      - name: Create a Taskade task
        id: taskade
        uses: taskade/taskade-action@v1
        with:
          token: ${{ secrets.TASKADE_TOKEN }}
          project-id: ${{ vars.TASKADE_PROJECT_ID }}
          content: "Issue #${{ github.event.issue.number }}: ${{ github.event.issue.title }}"
          content-type: text/plain
          note: ${{ github.event.issue.html_url }}

      - name: Show the task ID
        env:
          TASK_ID: ${{ steps.taskade.outputs.task-id }}
        run: echo "Created Taskade task $TASK_ID"
```

Anyone can open an issue, so this example sends the title as `text/plain`. Taskade then shows the title as typed and does not read it as Markdown.

## Example: a task for each published release

```yaml
name: Release to Taskade

on:
  release:
    types: [published]

permissions: {}

jobs:
  taskade:
    runs-on: ubuntu-latest
    steps:
      - uses: taskade/taskade-action@v1
        with:
          token: ${{ secrets.TASKADE_TOKEN }}
          project-id: ${{ vars.TASKADE_PROJECT_ID }}
          content: "Announce release ${{ github.event.release.tag_name }}"
          note: "[Release notes](${{ github.event.release.html_url }})"
```

## Complete a task

Set `complete-task-id` to mark a task in the same project as complete. Leave `content` empty to only complete a task.

```yaml
      - uses: taskade/taskade-action@v1
        with:
          token: ${{ secrets.TASKADE_TOKEN }}
          project-id: ${{ vars.TASKADE_PROJECT_ID }}
          complete-task-id: ${{ steps.taskade.outputs.task-id }}
```

If you set `content` and `complete-task-id` in one step, the action creates the new task first, then completes the other task.

## Inputs

| Name | Required | Default | Description |
| --- | --- | --- | --- |
| `token` | Yes | | Taskade personal access token. Store it as a secret. |
| `project-id` | Yes | | ID of the Taskade project. |
| `content` | No | | Text of the new task, up to 2000 characters. Line breaks become spaces. |
| `note` | No | | Note for the new task. Line breaks become spaces. Needs `content`. |
| `content-type` | No | `text/markdown` | Format of `content` and `note`: `text/markdown` or `text/plain`. |
| `complete-task-id` | No | | ID of a task in the same project to mark as complete. |

Set `content`, `complete-task-id`, or both.

## Outputs

| Name | Description |
| --- | --- |
| `task-id` | ID of the new task. Empty when the step created no task. |

## Behavior

- The action adds the new task at the end of the project.
- The Taskade API keeps a task and its note on one line. The action changes each line break to a space.
- The action masks the token in the workflow log.
- If the API answers HTTP 429 (rate limit), the action waits for the `Retry-After` time and tries again, up to 3 times. It does not retry other errors, so a step never creates the same task twice.
- If the note fails after the task is created, the step fails, but `task-id` is still set.

## Development

```bash
npm ci
npm test
npm run build   # writes dist/index.js with ncc
```

Commit `dist/` with each change. The CI workflow fails when `dist/` does not match the source.

## License

[MIT](LICENSE)
