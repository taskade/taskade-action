import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { run, toOneLine } from '../src/main.js';
import { isRetryUseless, retryDelayMs } from '../src/taskade.js';

const TOKEN = 'tskdp_test_token_value';

function fakeCore(inputs) {
  const state = { outputs: {}, secrets: [], logs: [], failed: null };
  return {
    state,
    getInput(name, options) {
      const value = String(inputs[name] ?? '').trim();
      if (options?.required && value === '') {
        throw new Error(`Input required and not supplied: ${name}`);
      }
      return value;
    },
    setOutput(name, value) {
      state.outputs[name] = value;
    },
    setSecret(value) {
      state.secrets.push(value);
    },
    info(message) {
      state.logs.push(message);
    },
    setFailed(message) {
      state.failed = message;
    },
  };
}

// Returns a fetch stub that answers with the queued responses in order.
function fakeFetch(responses) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, ...init, json: init.body ? JSON.parse(init.body) : undefined });
    const next = responses.shift();
    if (next == null) throw new Error(`Unexpected request: ${init.method} ${url}`);
    return new Response(JSON.stringify(next.body), {
      status: next.status ?? 200,
      headers: { 'Content-Type': 'application/json', ...(next.headers ?? {}) },
    });
  };
  return { fetchImpl, calls };
}

const BASE = 'https://www.taskade.com/api/v1';

describe('run', () => {
  it('creates a task and sets the task-id output', async () => {
    const core = fakeCore({ token: TOKEN, 'project-id': 'proj123', content: 'Fix the login bug' });
    const { fetchImpl, calls } = fakeFetch([{ body: { ok: true, item: [{ id: 'task-1' }] } }]);

    await run(core, { fetchImpl });

    assert.equal(core.state.failed, null);
    assert.equal(core.state.outputs['task-id'], 'task-1');
    assert.deepEqual(core.state.secrets, [TOKEN]);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, 'POST');
    assert.equal(calls[0].url, `${BASE}/projects/proj123/tasks`);
    assert.equal(calls[0].headers.Authorization, `Bearer ${TOKEN}`);
    assert.equal(calls[0].headers['Content-Type'], 'application/json');
    assert.deepEqual(calls[0].json, {
      tasks: [{ contentType: 'text/markdown', content: 'Fix the login bug', placement: 'beforeend' }],
    });
  });

  it('adds a note on one line and uses the chosen content type', async () => {
    const core = fakeCore({
      token: TOKEN,
      'project-id': 'proj123',
      content: 'Release v1.2.0\n',
      note: 'Line one\r\nLine two\n\nLine three',
      'content-type': 'text/plain',
    });
    const { fetchImpl, calls } = fakeFetch([
      { body: { ok: true, item: [{ id: 'task-2' }] } },
      { body: { ok: true, item: { type: 'text/plain', value: 'Line one Line two Line three' } } },
    ]);

    await run(core, { fetchImpl });

    assert.equal(core.state.failed, null);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].json.tasks[0].contentType, 'text/plain');
    assert.equal(calls[1].method, 'PUT');
    assert.equal(calls[1].url, `${BASE}/projects/proj123/tasks/task-2/note`);
    assert.deepEqual(calls[1].json, { type: 'text/plain', value: 'Line one Line two Line three' });
  });

  it('completes a task by id without creating one', async () => {
    const core = fakeCore({ token: TOKEN, 'project-id': 'proj123', 'complete-task-id': 'task-9' });
    const { fetchImpl, calls } = fakeFetch([{ body: { ok: true, item: { id: 'task-9', completed: true } } }]);

    await run(core, { fetchImpl });

    assert.equal(core.state.failed, null);
    assert.equal(core.state.outputs['task-id'], undefined);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, 'POST');
    assert.equal(calls[0].url, `${BASE}/projects/proj123/tasks/task-9/complete`);
    assert.equal(calls[0].body, undefined);
  });

  it('creates a task and completes another one in the same step', async () => {
    const core = fakeCore({
      token: TOKEN,
      'project-id': 'proj123',
      content: 'Ship v2',
      'complete-task-id': 'task-old',
    });
    const { fetchImpl, calls } = fakeFetch([
      { body: { ok: true, item: [{ id: 'task-new' }] } },
      { body: { ok: true, item: { id: 'task-old', completed: true } } },
    ]);

    await run(core, { fetchImpl });

    assert.equal(core.state.failed, null);
    assert.equal(core.state.outputs['task-id'], 'task-new');
    assert.deepEqual(
      calls.map((call) => `${call.method} ${call.url}`),
      [`POST ${BASE}/projects/proj123/tasks`, `POST ${BASE}/projects/proj123/tasks/task-old/complete`],
    );
  });

  it('encodes ids in the URL path', async () => {
    const core = fakeCore({ token: TOKEN, 'project-id': 'a/b', 'complete-task-id': 'c d' });
    const { fetchImpl, calls } = fakeFetch([{ body: { ok: true, item: null } }]);

    await run(core, { fetchImpl });

    assert.equal(calls[0].url, `${BASE}/projects/a%2Fb/tasks/c%20d/complete`);
  });

  it('fails when there is nothing to do', async () => {
    const core = fakeCore({ token: TOKEN, 'project-id': 'proj123' });
    const { fetchImpl, calls } = fakeFetch([]);

    await run(core, { fetchImpl });

    assert.match(core.state.failed, /Set "content" to create a task/);
    assert.equal(calls.length, 0);
  });

  it('fails when a note has no task content', async () => {
    const core = fakeCore({ token: TOKEN, 'project-id': 'proj123', note: 'x', 'complete-task-id': 't' });
    const { fetchImpl, calls } = fakeFetch([]);

    await run(core, { fetchImpl });

    assert.match(core.state.failed, /"note" needs "content"/);
    assert.equal(calls.length, 0);
  });

  it('fails before any request when content is too long', async () => {
    const core = fakeCore({ token: TOKEN, 'project-id': 'proj123', content: 'a'.repeat(2001) });
    const { fetchImpl, calls } = fakeFetch([]);

    await run(core, { fetchImpl });

    assert.match(core.state.failed, /2001 characters\. The limit is 2000/);
    assert.equal(calls.length, 0);
  });

  it('fails on an unknown content type', async () => {
    const core = fakeCore({ token: TOKEN, 'project-id': 'p', content: 'x', 'content-type': 'text/html' });
    const { fetchImpl, calls } = fakeFetch([]);

    await run(core, { fetchImpl });

    assert.match(core.state.failed, /content-type must be one of/);
    assert.equal(calls.length, 0);
  });

  it('fails when the token or project id is missing', async () => {
    const core = fakeCore({ 'project-id': 'p', content: 'x' });
    await run(core, { fetchImpl: fakeFetch([]).fetchImpl });
    assert.match(core.state.failed, /Input required and not supplied: token/);

    const core2 = fakeCore({ token: TOKEN, content: 'x' });
    await run(core2, { fetchImpl: fakeFetch([]).fetchImpl });
    assert.match(core2.state.failed, /Input required and not supplied: project-id/);
  });

  it('reports the API error message and never the token', async () => {
    const core = fakeCore({ token: TOKEN, 'project-id': 'proj123', content: 'x' });
    const { fetchImpl } = fakeFetch([
      {
        status: 401,
        body: { ok: false, message: 'Unauthorized', code: 'UNAUTHORIZED', statusMessage: 'Unauthorized' },
      },
    ]);

    await run(core, { fetchImpl });

    assert.equal(core.state.failed, 'Taskade API POST /projects/proj123/tasks failed with HTTP 401: Unauthorized');
    assert.ok(!core.state.failed.includes(TOKEN));
  });

  it('refuses a token with a line break and does not print it', async () => {
    const core = fakeCore({ token: `${TOKEN}\nsecond-line`, 'project-id': 'proj123', content: 'x' });
    const { fetchImpl, calls } = fakeFetch([]);

    await run(core, { fetchImpl });

    assert.match(core.state.failed, /^"token" has a line break/);
    assert.ok(!core.state.failed.includes(TOKEN));
    assert.equal(calls.length, 0);
  });

  it('masks the token when the error of fetch holds it', async () => {
    // A null character makes the header invalid. The real fetch then throws
    // before it opens a connection, and its message holds the header value.
    const token = `${TOKEN}\0x`;
    const core = fakeCore({ token, 'project-id': 'proj123', content: 'x' });

    await run(core, { baseUrl: 'http://127.0.0.1:1' });

    assert.match(core.state.failed, /Bearer \*\*\*/);
    assert.ok(!core.state.failed.includes(TOKEN));
  });

  it('sends the version of package.json in the User-Agent header', async () => {
    const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    const core = fakeCore({ token: TOKEN, 'project-id': 'proj123', content: 'x' });
    const { fetchImpl, calls } = fakeFetch([{ body: { ok: true, item: [{ id: 'task-1' }] } }]);

    await run(core, { fetchImpl });

    assert.equal(calls[0].headers['User-Agent'], `taskade-action/${version}`);
  });

  it('fails when a 200 response has no task id', async () => {
    const core = fakeCore({ token: TOKEN, 'project-id': 'proj123', content: 'x' });
    const { fetchImpl } = fakeFetch([{ body: { ok: true, item: [] } }]);

    await run(core, { fetchImpl });

    assert.match(core.state.failed, /returned no task id/);
  });

  it('keeps the task-id output when the note fails', async () => {
    const core = fakeCore({ token: TOKEN, 'project-id': 'proj123', content: 'x', note: 'y' });
    const { fetchImpl } = fakeFetch([
      { body: { ok: true, item: [{ id: 'task-3' }] } },
      { status: 400, body: { ok: false, message: 'Bad Request', code: 'BAD_REQUEST', statusMessage: 'Bad Request' } },
    ]);

    await run(core, { fetchImpl });

    assert.equal(core.state.outputs['task-id'], 'task-3');
    assert.match(core.state.failed, /PUT \/projects\/proj123\/tasks\/task-3\/note failed with HTTP 400/);
  });

  it('waits and retries after HTTP 429', async () => {
    const core = fakeCore({ token: TOKEN, 'project-id': 'proj123', content: 'x' });
    const waits = [];
    const { fetchImpl, calls } = fakeFetch([
      { status: 429, headers: { 'Retry-After': '3' }, body: { ok: false, message: 'Too Many Requests' } },
      { body: { ok: true, item: [{ id: 'task-4' }] } },
    ]);

    await run(core, { fetchImpl, sleep: async (ms) => waits.push(ms) });

    assert.equal(core.state.failed, null);
    assert.equal(core.state.outputs['task-id'], 'task-4');
    assert.equal(calls.length, 2);
    assert.deepEqual(waits, [3000]);
  });

  it('stops after 3 retries on HTTP 429', async () => {
    const core = fakeCore({ token: TOKEN, 'project-id': 'proj123', content: 'x' });
    const limited = { status: 429, body: { ok: false, message: 'Too Many Requests' } };
    const { fetchImpl, calls } = fakeFetch([limited, limited, limited, limited]);

    await run(core, { fetchImpl, sleep: async () => {} });

    assert.equal(calls.length, 4);
    assert.match(core.state.failed, /HTTP 429: Too Many Requests/);
  });

  it('does not wait when Retry-After is longer than all retries', async () => {
    const core = fakeCore({ token: TOKEN, 'project-id': 'proj123', content: 'x' });
    const waits = [];
    const { fetchImpl, calls } = fakeFetch([
      { status: 429, headers: { 'Retry-After': '7200' }, body: { ok: false, message: 'You reached the daily limit' } },
    ]);

    await run(core, { fetchImpl, sleep: async (ms) => waits.push(ms) });

    assert.equal(calls.length, 1);
    assert.deepEqual(waits, []);
    assert.match(core.state.failed, /HTTP 429: You reached the daily limit/);
  });

  it('does not retry a server error, so a task is never created twice', async () => {
    const core = fakeCore({ token: TOKEN, 'project-id': 'proj123', content: 'x' });
    const { fetchImpl, calls } = fakeFetch([{ status: 502, body: { ok: false, message: 'Bad Gateway' } }]);

    await run(core, { fetchImpl, sleep: async () => {} });

    assert.equal(calls.length, 1);
    assert.match(core.state.failed, /HTTP 502/);
  });
});

describe('toOneLine', () => {
  it('joins lines with one space and trims', () => {
    assert.equal(toOneLine('  a\n\n  b\r\nc  '), 'a b c');
    assert.equal(toOneLine(''), '');
  });
});

describe('retryDelayMs', () => {
  it('uses Retry-After seconds, capped at 60 s', () => {
    assert.equal(retryDelayMs('5', 0), 5000);
    assert.equal(retryDelayMs('600', 0), 60000);
  });

  it('backs off exponentially without Retry-After', () => {
    assert.equal(retryDelayMs(null, 0), 2000);
    assert.equal(retryDelayMs(null, 1), 4000);
    assert.equal(retryDelayMs('soon', 2), 8000);
  });
});

describe('isRetryUseless', () => {
  it('compares Retry-After with the 60 s of each retry that is left', () => {
    assert.equal(isRetryUseless('180', 3), false);
    assert.equal(isRetryUseless('181', 3), true);
    assert.equal(isRetryUseless('61', 1), true);
  });

  it('allows a retry without a number in Retry-After', () => {
    assert.equal(isRetryUseless(null, 3), false);
    assert.equal(isRetryUseless('soon', 3), false);
  });
});
