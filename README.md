<p align="center">
  <img src="assets/social-preview.png" alt="Banner for taskade/taskade-action with the line Create Taskade tasks from any GitHub Actions workflow. A code card shows a workflow step that uses taskade/taskade-action@v1 with the content Review the new build. Chips name GitHub Actions and REST API." width="640">
</p>

# Taskade GitHub Action

[![GitHub Marketplace](https://img.shields.io/badge/Marketplace-Taskade-7c3aed?logo=github)](https://github.com/marketplace/actions/taskade)
[![Release](https://img.shields.io/github/v/release/taskade/taskade-action)](https://github.com/taskade/taskade-action/releases)
[![CI](https://github.com/taskade/taskade-action/actions/workflows/ci.yml/badge.svg)](https://github.com/taskade/taskade-action/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Use the Taskade GitHub Action to create, note and complete Taskade tasks from any GitHub Actions workflow.

Each step can add a task to a [Taskade](https://www.taskade.com) project, add a note to the new task, and mark a task as complete. The action calls the [Taskade REST API v1](https://www.taskade.com/docs/rest) with a personal access token. It works on every Taskade plan.

Common uses:

- Turn each new GitHub issue into a Taskade task.
- Add a task for each published release.
- Complete a Taskade task when a pull request merges.
- Add a recurring task on a schedule.

## Quick start

1. Create a personal access token in Taskade at [Settings > API](https://www.taskade.com/settings/api).
2. In your repository, open **Settings > Secrets and variables > Actions**. Add the token as the secret `TASKADE_TOKEN`. Do not write the token in the workflow file, because it can do everything that your account can do.
3. Open the Taskade project that gets the tasks. Copy the project ID from the URL, `https://www.taskade.com/d/<project-id>`. Add it as the variable `TASKADE_PROJECT_ID`.
4. Add this step to a workflow:

```yaml
- uses: taskade/taskade-action@v1
  with:
    token: ${{ secrets.TASKADE_TOKEN }}
    project-id: ${{ vars.TASKADE_PROJECT_ID }}
    content: Review the new build
```

The step needs no GitHub permission, so you can set `permissions: {}` in the workflow. The [examples](#examples) are complete workflow files.

`@v1` gets each v1 update. For a fixed version, use a full commit SHA in place of `v1`.

## Inputs

| Name | Required | Default | Description |
| --- | --- | --- | --- |
| `token` | Yes | | Taskade personal access token. Create one at https://www.taskade.com/settings/api and store it as a secret. |
| `project-id` | Yes | | ID of the Taskade project. It is the last part of the project URL, `https://www.taskade.com/d/<project-id>`. |
| `content` | No | | Text of the new task, up to 2000 characters. Line breaks become spaces. Leave it empty to only complete a task. |
| `note` | No | | Note for the new task. Line breaks become spaces. |
| `content-type` | No | `text/markdown` | Format of content and note, text/markdown or text/plain. |
| `complete-task-id` | No | | ID of a task in the same project to mark as complete. |

Set `content`, `complete-task-id`, or both. A `note` needs `content`, because the action adds the note to the new task.

## Outputs

| Name | Description |
| --- | --- |
| `task-id` | ID of the new task. Empty when the step created no task. |

## Examples

Each example is a complete workflow file. Put it in `.github/workflows/` in your repository.

### Create a Taskade task for each new GitHub issue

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

### Create a Taskade task for each published release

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

### Complete a Taskade task when a pull request merges

Add a line such as `Taskade task: <task-id>` to the pull request description. When the pull request merges, this workflow completes that task.

```yaml
name: Complete the Taskade task of a merged pull request

on:
  pull_request:
    types: [closed]

permissions: {}

jobs:
  taskade:
    if: github.event.pull_request.merged == true
    runs-on: ubuntu-latest
    steps:
      - name: Find the task ID in the description
        id: find
        env:
          BODY: ${{ github.event.pull_request.body }}
        run: |
          task_id=$(printf '%s\n' "$BODY" | sed -n 's/^Taskade task: *\([A-Za-z0-9_-]\{1,64\}\).*$/\1/p' | head -n 1)
          echo "task-id=$task_id" >> "$GITHUB_OUTPUT"

      - name: Complete the Taskade task
        if: steps.find.outputs.task-id != ''
        uses: taskade/taskade-action@v1
        with:
          token: ${{ secrets.TASKADE_TOKEN }}
          project-id: ${{ vars.TASKADE_PROJECT_ID }}
          complete-task-id: ${{ steps.find.outputs.task-id }}
```

The description comes from the author of the pull request. The workflow reads it through an environment variable and keeps only letters, digits, `-` and `_`. Thus the text cannot run as a command.

### Add a weekly reminder task on a schedule

```yaml
name: Weekly Taskade reminder

on:
  schedule:
    - cron: "0 9 * * 1"
  workflow_dispatch:

permissions: {}

jobs:
  taskade:
    runs-on: ubuntu-latest
    steps:
      - name: Get the date
        id: date
        run: echo "today=$(date -u +%Y-%m-%d)" >> "$GITHUB_OUTPUT"

      - uses: taskade/taskade-action@v1
        with:
          token: ${{ secrets.TASKADE_TOKEN }}
          project-id: ${{ vars.TASKADE_PROJECT_ID }}
          content: "Review open pull requests, week of ${{ steps.date.outputs.today }}"
          note: "[Open pull requests](${{ github.server_url }}/${{ github.repository }}/pulls)"
```

The schedule uses UTC. This one runs at 09:00 UTC each Monday. `workflow_dispatch` lets you start it by hand to test it.

## Behavior

- The action adds the new task at the end of the project.
- The Taskade API keeps a task and its note on one line. The action changes each line break to a space.
- If you set `content` and `complete-task-id` in one step, the action creates the new task first, then completes the other task.
- The action masks the token in the workflow log.
- If the API answers HTTP 429 (rate limit), the action waits for the `Retry-After` time, up to 60 seconds, and tries again, up to 3 times. If `Retry-After` is longer than all the retries that are left, the step fails immediately.
- The action does not retry other errors, so it does not create the same task twice in one step. If you run the workflow again, the step creates a new task.
- If the note fails after the task is created, the step fails, but `task-id` is still set.

## FAQ

### How do I get a Taskade API token?

1. Sign in to Taskade and verify your email address. Taskade creates tokens only for a verified email address.
2. Open [Settings > API](https://www.taskade.com/settings/api).
3. Under **Personal access tokens**, select **Create token**. Give the token a name, such as `github-actions`.
4. Copy the token. Taskade shows it only once. It starts with `tskdp_`.
5. Store it as a repository secret, for example `TASKADE_TOKEN`. Do not put it in the workflow file.

To stop a token, revoke it on the same page. A password reset also revokes each token of the account. See [Personal access tokens](https://www.taskade.com/docs/getting-started/personal-tokens) in the Taskade docs.

### What are the Taskade API rate limits?

The Taskade API counts requests per minute for each IP address and for each user. Each response carries the `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset` headers. Over a limit, the API answers HTTP 429 with a `Retry-After` header. The action then waits and tries again, up to 3 times. On a Free workspace, the calls also count in a [daily limit](https://www.taskade.com/docs/getting-started/action-api-guide#daily-limit-on-the-free-plan). At that limit, the step fails, and the message gives the reset time. One step sends 1 to 3 requests: create the task, add the note, and complete a task.

### Can a task or a note have more than one line?

No. The Taskade API keeps a task and its note on one line. The action changes each line break to a space, so a `content: |` block becomes one line. To keep lines apart, add one task for each line in separate steps. You can also put a link to the full text in the note. A task can have up to 2000 characters.

### Which permissions does the workflow need?

On GitHub, none. The action calls only the Taskade API and does not use `GITHUB_TOKEN`, so `permissions: {}` is enough.

In Taskade, the token acts as you. To create a task or add a note, your role in the project or its workspace must be Owner, Admin or Editor. To complete a task, the Checker role is also enough.

### Does the Taskade GitHub Action work on the Free plan?

Yes. A personal access token and the REST API are available on every Taskade plan. On a Free workspace, the calls of the token count in a [daily limit](https://www.taskade.com/docs/getting-started/action-api-guide#daily-limit-on-the-free-plan) for each person. The action uses no AI credits. The source is open under the MIT license. Plan details are on [taskade.com/pricing](https://www.taskade.com/pricing).

### How do I find a project ID or a task ID?

The project ID is the last part of the project URL, `https://www.taskade.com/d/<project-id>`. A task ID comes from the `task-id` output of the step that created the task. You can also list the tasks of a project with the API: [`GET /projects/{projectId}/tasks`](https://www.taskade.com/docs/rest/project-tasks-get).

## Troubleshooting

| Message or symptom | Cause | Fix |
| --- | --- | --- |
| `Input required and not supplied: token` | The secret is missing, or the run is for a pull request from a fork. GitHub does not give secrets to those runs. | Add the `TASKADE_TOKEN` secret. Run the workflow from a branch in the same repository. |
| `Input required and not supplied: project-id` | The variable is missing or empty. | Add the `TASKADE_PROJECT_ID` variable. |
| `"token" has a line break. Store only the token in the secret.` | The secret holds more than one line. | Update the secret with the token only. |
| `failed with HTTP 400` for a path that ends in `/complete` | The task is already complete. | No action is necessary. To let the workflow continue, set `continue-on-error: true` on the step. |
| `failed with HTTP 401: Unauthorized` | The token is wrong or revoked. A password reset revokes each token. | Create a new token and update the secret. |
| `failed with HTTP 404` | The project ID or the task ID is wrong, or your account cannot see the project. | Copy the ID from the project URL again. Use the `task-id` output for a task ID. Open the project with the account that owns the token. |
| `failed with HTTP 403` | Your role cannot do this in the project. | Ask an owner of the project for the Editor role or higher. To only complete a task, the Checker role is enough. |
| `"content" has 2400 characters. The limit is 2000.` | The task text is too long. | Make `content` shorter. Put the long text in the note or behind a link. |
| `content-type must be one of: text/markdown, text/plain.` | `content-type` has a different value. | Use one of the two values. |
| `"note" needs "content". A note is added to the new task.` | The step has a note but no task text. | Set `content` in the same step. |
| `Set "content" to create a task, or "complete-task-id" to complete a task.` | Both inputs are empty, often because an expression gave an empty value. | Check the expressions in `content` and `complete-task-id`. |
| `failed with HTTP 429` | The step was over the rate limit after 3 retries. | Run fewer Taskade steps at the same time. |
| `failed with HTTP 429` and a message about a daily limit | The calls reached the [daily limit](https://www.taskade.com/docs/getting-started/action-api-guide#daily-limit-on-the-free-plan) of the Free workspace. | Run the step again after the reset time in the message, or ask the owner of the workspace to upgrade the plan. |
| The task shows Markdown symbols, or text you did not want as a link | `content-type` is `text/markdown`. | Set `content-type: text/plain`. |
| A scheduled workflow does not run | GitHub runs a schedule only from the default branch. In a public repository, GitHub turns off a schedule after 60 days with no activity. | Merge the workflow to the default branch. Turn the workflow on again in the **Actions** tab. |

## Development

```bash
npm ci
npm test
npm run build   # writes dist/index.js with ncc
```

Commit `dist/` with each change. The CI workflow fails when `dist/` does not match the source.

### Release

A maintainer makes each release by hand. No workflow creates a tag.

1. Set the new version in `package.json`, `package-lock.json` and `USER_AGENT` in `src/taskade.js`. Run `npm test` and `npm run build`, then merge the change to `main`.
2. When CI is green on `main`, open **Releases**, then **Draft a new release**. Create the tag, for example `v1.1.1`, on `main`.
3. Select **Publish this Action to the GitHub Marketplace**. Set the categories to **Project management** and **Utilities**, then publish the release.
4. Move the tag `v1` to the same commit:

```bash
git fetch origin --tags --force
git tag -f v1 'v1.1.1^{commit}'
git push --force origin refs/tags/v1
```

A change that breaks an input or an output needs a new major version, and `v1` does not move to it.

## About Taskade

Taskade is an AI-native workspace. Taskade Genesis turns one prompt into a live, hosted app with its own data, AI agents and automations.

A Taskade Genesis app can be a CRM, client portal, booking page, dashboard or internal tool. Each app has four parts: projects that hold the data, AI agents that read the data and take action, automations that run across your integrations, and an app interface that you share with your team or your customers. Taskade EVE builds the app from your prompt and changes it when you ask.

Teams also use Taskade for task management, notes, mind maps and real-time collaboration, with multiple project views and role-based access from Owner to Viewer. Developers connect AI tools through the hosted MCP server and the public API. The hosted MCP server works on every plan, with a daily call limit for each person that depends on the plan.

Taskade runs on the web, iOS, Android, macOS, Windows, Linux and browser extensions. See [pricing](https://www.taskade.com/pricing) for the plans. Taskade is made by TASKCADE INC. in San Francisco. It was founded in 2017 and is a Y Combinator company (Summer 2019 batch).

- Website: [www.taskade.com](https://www.taskade.com)
- API docs: [Taskade REST API v1](https://www.taskade.com/docs/rest), with the [OpenAPI reference](https://www.taskade.com/api/documentation/v1)
- Developer docs: [taskade.com/docs](https://www.taskade.com/docs)
- MCP server: [taskade.com/mcp](https://www.taskade.com/mcp), with the setup for each client in the [MCP docs](https://www.taskade.com/docs/mcp)
- MCP server source: [taskade/mcp](https://github.com/taskade/mcp)
- CLI: [taskade/cli](https://github.com/taskade/cli), `npx @taskade/cli plug` lists your AI clients and the command to connect each one
- Agent skills: [taskade/skills](https://github.com/taskade/skills), `npx skills add taskade/skills`
- App kit template: [taskade/app-kit-template](https://github.com/taskade/app-kit-template)
- Integrations: [taskade/integrations](https://github.com/taskade/integrations)

## License

[MIT](LICENSE)
