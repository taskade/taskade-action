import { CONTENT_TYPES, MAX_CONTENT_LENGTH, createClient } from './taskade.js';

// The API keeps a task and a note on one line. A line break in the task text
// makes a second task, and a note with a line break is refused.
export function toOneLine(text) {
  return text.replace(/\s*[\r\n]+\s*/g, ' ').trim();
}

// `core` is @actions/core. Tests pass a fake with the same functions.
export async function run(core, { fetchImpl, sleep, baseUrl } = {}) {
  let token = '';
  try {
    token = core.getInput('token', { required: true });
    core.setSecret(token);
    const projectId = core.getInput('project-id', { required: true });
    const content = toOneLine(core.getInput('content'));
    const note = toOneLine(core.getInput('note'));
    const contentType = core.getInput('content-type') || 'text/markdown';
    const completeTaskId = core.getInput('complete-task-id');

    if (/[\r\n]/.test(token)) {
      throw new Error('"token" has a line break. Store only the token in the secret.');
    }
    if (!CONTENT_TYPES.includes(contentType)) {
      throw new Error(`content-type must be one of: ${CONTENT_TYPES.join(', ')}.`);
    }
    if (content === '' && completeTaskId === '') {
      throw new Error('Set "content" to create a task, or "complete-task-id" to complete a task.');
    }
    if (note !== '' && content === '') {
      throw new Error('"note" needs "content". A note is added to the new task.');
    }
    if (content.length > MAX_CONTENT_LENGTH) {
      throw new Error(`"content" has ${content.length} characters. The limit is ${MAX_CONTENT_LENGTH}.`);
    }

    const client = createClient({ token, baseUrl, fetchImpl, sleep });

    if (content !== '') {
      const taskId = await client.createTask(projectId, content, contentType);
      // Set the output first, so later steps get the id even if the note fails.
      core.setOutput('task-id', taskId);
      core.info(`Created task ${taskId} in project ${projectId}.`);
      if (note !== '') {
        await client.setNote(projectId, taskId, note, contentType);
        core.info(`Added a note to task ${taskId}.`);
      }
    }

    if (completeTaskId !== '') {
      await client.completeTask(projectId, completeTaskId);
      core.info(`Completed task ${completeTaskId} in project ${projectId}.`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // fetch puts an invalid header value in its error, and that value holds the token.
    core.setFailed(token === '' ? message : message.replaceAll(token, '***'));
  }
}
