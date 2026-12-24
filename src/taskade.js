// Small client for the Taskade REST API v1.
// Docs: https://www.taskade.com/docs/rest
// Spec: https://www.taskade.com/api/documentation/v1/json

export const DEFAULT_BASE_URL = 'https://www.taskade.com/api/v1';
export const MAX_CONTENT_LENGTH = 2000;
export const CONTENT_TYPES = ['text/markdown', 'text/plain'];

// A test compares this version with package.json.
const USER_AGENT = 'taskade-action/1.1.1';
const MAX_RETRY_WAIT_MS = 60_000;

export class TaskadeApiError extends Error {
  constructor(message, { status, code } = {}) {
    super(message);
    this.name = 'TaskadeApiError';
    this.status = status;
    this.code = code;
  }
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Wait time before a retry after HTTP 429. Uses Retry-After (seconds) when present.
export function retryDelayMs(retryAfter, attempt) {
  const seconds = Number(retryAfter);
  if (retryAfter != null && retryAfter !== '' && Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, MAX_RETRY_WAIT_MS);
  }
  return Math.min(2000 * 2 ** attempt, MAX_RETRY_WAIT_MS);
}

// True when the retries that are left end before the Retry-After time. Each of
// them fails again, for example after the daily limit of a Free workspace.
export function isRetryUseless(retryAfter, retriesLeft) {
  return Number(retryAfter) * 1000 > retriesLeft * MAX_RETRY_WAIT_MS;
}

export function createClient({
  token,
  baseUrl = DEFAULT_BASE_URL,
  fetchImpl = globalThis.fetch,
  sleep = defaultSleep,
  maxRetries = 3,
}) {
  async function request(method, path, body) {
    for (let attempt = 0; ; attempt++) {
      const response = await fetchImpl(`${baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          'User-Agent': USER_AGENT,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });

      // Only a 429 is retried. The server did not run the request, so a retry
      // cannot create a second task.
      if (response.status === 429 && attempt < maxRetries) {
        const retryAfter = response.headers.get('retry-after');
        if (!isRetryUseless(retryAfter, maxRetries - attempt)) {
          await sleep(retryDelayMs(retryAfter, attempt));
          continue;
        }
      }

      const text = await response.text();
      let data = null;
      try {
        data = text === '' ? {} : JSON.parse(text);
      } catch {
        data = null;
      }

      if (!response.ok || data == null || data.ok !== true) {
        const detail = data?.message ?? data?.statusMessage ?? text.slice(0, 200);
        throw new TaskadeApiError(
          `Taskade API ${method} ${path} failed with HTTP ${response.status}${detail ? `: ${detail}` : ''}`,
          { status: response.status, code: data?.code },
        );
      }
      return data;
    }
  }

  const taskPath = (projectId, taskId) =>
    `/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}`;

  return {
    // Adds one task at the end of the project. Returns the new task id.
    async createTask(projectId, content, contentType) {
      const data = await request('POST', `/projects/${encodeURIComponent(projectId)}/tasks`, {
        tasks: [{ contentType, content, placement: 'beforeend' }],
      });
      const id = data.item?.[0]?.id;
      if (typeof id !== 'string' || id === '') {
        throw new TaskadeApiError('Taskade API created the task but returned no task id.');
      }
      return id;
    },

    async setNote(projectId, taskId, note, contentType) {
      await request('PUT', `${taskPath(projectId, taskId)}/note`, { type: contentType, value: note });
    },

    async completeTask(projectId, taskId) {
      await request('POST', `${taskPath(projectId, taskId)}/complete`);
    },
  };
}
