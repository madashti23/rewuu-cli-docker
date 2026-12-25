import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PUBLIC_FILES, scanPublicCopy } from '../scripts/wording-scan.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cliPath = path.join(root, 'bin', 'rewuu');
const UUID = '11111111-1111-4111-8111-111111111111';

function cleanEnv(overrides = {}) {
  const env = { ...process.env };
  delete env.REWUU_API_KEY;
  delete env.REWUU_API_BASE;
  return { ...env, ...overrides };
}

function runCli(args, { env = {}, input } = {}) {
  return spawnSync('sh', [cliPath, ...args], {
    cwd: root,
    input,
    encoding: 'utf8',
    env: cleanEnv(env),
    timeout: 15000,
  });
}

function makeCurlStub(responseBody, statusCode = 200) {
  const dir = mkdtempSync(path.join(tmpdir(), 'rewuu-curl-'));
  const binDir = path.join(dir, 'bin');
  mkdirSync(binDir);
  const bodyFile = path.join(dir, 'body.json');
  const statusFile = path.join(dir, 'status.txt');
  const argsFile = path.join(dir, 'args.txt');
  writeFileSync(bodyFile, responseBody);
  writeFileSync(statusFile, String(statusCode));

  const stubPath = path.join(binDir, 'curl');
  const script = `#!/bin/sh
printf '%s\\n' "$@" > "${argsFile}"
out=""
while [ $# -gt 0 ]; do
  case "$1" in
    --output) out="$2"; shift 2 ;;
    --request|--header|--data-binary|--max-time|--connect-timeout|--proto|--proto-redir|--write-out|--user-agent) shift 2 ;;
    --*) shift ;;
    *) shift ;;
  esac
done
if [ -n "$out" ]; then
  cat "${bodyFile}" > "$out"
fi
cat "${statusFile}"
`;
  writeFileSync(stubPath, script);
  chmodSync(stubPath, 0o755);

  return {
    env: { PATH: `${binDir}:${process.env.PATH}` },
    args: () => {
      try {
        return readFileSync(argsFile, 'utf8').split('\n').filter((line) => line !== '');
      } catch {
        return [];
      }
    },
  };
}

function headersOf(args) {
  return args.filter((value, index) => args[index - 1] === '--header');
}

test('bin/rewuu passes POSIX shell syntax checking', () => {
  const run = spawnSync('sh', ['-n', cliPath], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
});

test('help prints usage and exits 0 without an API key', () => {
  for (const args of [['help'], ['--help'], ['-h'], []]) {
    const run = runCli(args);
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /conversations/);
    assert.match(run.stdout, /get-conversation/);
    assert.match(run.stdout, /send-event/);
    assert.match(run.stdout, /REWUU_API_KEY/);
  }
});

test('version prints the CLI version', () => {
  for (const args of [['version'], ['--version'], ['-v']]) {
    const run = runCli(args);
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout.trim(), 'rewuu 1.0.0');
  }
});

test('fails closed when REWUU_API_KEY is missing', () => {
  for (const args of [
    ['conversations'],
    ['get-conversation', UUID],
    ['send-event', `{"form_id":"${UUID}","type":"order.delivered","details":{}}`],
  ]) {
    const run = runCli(args);
    assert.notEqual(run.status, 0, args.join(' '));
    assert.match(run.stderr, /REWUU_API_KEY/);
  }
});

test('rejects non-https and unsafe REWUU_API_BASE values', () => {
  const bases = [
    'http://rewuu.com',
    'ftp://rewuu.com',
    'rewuu.com',
    'https://',
    'https://user:pass@rewuu.com',
    'https://rewuu.com/api',
    'https://rewuu.com/?x=1',
    'https://rewuu.com/#frag',
    'https://rewuu.com:abc',
    'https://rewuu .com',
  ];
  for (const base of bases) {
    const run = runCli(['conversations'], {
      env: { REWUU_API_KEY: 'test-key', REWUU_API_BASE: base },
    });
    assert.notEqual(run.status, 0, base);
    assert.match(run.stderr, /REWUU_API_BASE/, base);
  }
});

test('conversations calls the documented REST endpoint with bearer auth', () => {
  const stub = makeCurlStub('{"data":[{"id":"abc"}],"next_cursor":null}');
  const run = runCli(['conversations', '--form', UUID, '--limit', '2'], {
    env: { ...stub.env, REWUU_API_KEY: 'test-key' },
  });
  assert.equal(run.status, 0, run.stderr);

  const args = stub.args();
  assert.equal(args.at(-1), `https://rewuu.com/api/rest/v1/conversations?form_id=${UUID}&limit=2`);
  assert.ok(headersOf(args).includes('Authorization: Bearer test-key'));
  assert.equal(JSON.parse(run.stdout).data[0].id, 'abc');
});

test('REWUU_API_BASE overrides the default https origin', () => {
  const stub = makeCurlStub('{"data":[],"next_cursor":null}');
  const run = runCli(['conversations', '--limit', '5'], {
    env: {
      ...stub.env,
      REWUU_API_KEY: 'test-key',
      REWUU_API_BASE: 'https://stage.example.test/',
    },
  });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(stub.args().at(-1), 'https://stage.example.test/api/rest/v1/conversations?limit=5');
});

test('get-conversation reads one conversation by UUID', () => {
  const stub = makeCurlStub('{"id":"' + UUID + '"}');
  const run = runCli(['get-conversation', UUID], {
    env: { ...stub.env, REWUU_API_KEY: 'test-key' },
  });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(stub.args().at(-1), `https://rewuu.com/api/rest/v1/conversations/${UUID}`);
});

test('send-event posts an event with an idempotency key', () => {
  const payload = `{"form_id":"${UUID}","type":"order.delivered","details":{"order_id":"1234"}}`;
  const stub = makeCurlStub('{"started":true}');
  const run = runCli(['send-event', payload], {
    env: { ...stub.env, REWUU_API_KEY: 'test-key' },
  });
  assert.equal(run.status, 0, run.stderr);

  const args = stub.args();
  assert.equal(args.at(-1), 'https://rewuu.com/api/rest/v1/events');
  assert.equal(args[args.indexOf('--request') + 1], 'POST');
  assert.equal(args[args.indexOf('--data-binary') + 1], payload);

  const headers = headersOf(args);
  assert.ok(headers.includes('Content-Type: application/json'));
  const idempotency = headers.find((header) => header.startsWith('Idempotency-Key: '));
  assert.ok(idempotency, 'missing Idempotency-Key header');
  assert.match(
    idempotency.slice('Idempotency-Key: '.length),
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
  );
});

test('send-event accepts a JSON file and stdin', () => {
  const payload = `{"form_id":"${UUID}","type":"order.delivered","details":{}}`;
  const dir = mkdtempSync(path.join(tmpdir(), 'rewuu-event-'));
  const eventFile = path.join(dir, 'event.json');
  writeFileSync(eventFile, `${payload}\n`);

  const fileStub = makeCurlStub('{"started":true}');
  const fromFile = runCli(['send-event', eventFile], {
    env: { ...fileStub.env, REWUU_API_KEY: 'test-key' },
  });
  assert.equal(fromFile.status, 0, fromFile.stderr);
  assert.equal(fileStub.args().at(-1), 'https://rewuu.com/api/rest/v1/events');

  const stdinStub = makeCurlStub('{"started":true}');
  const fromStdin = runCli(['send-event', '-'], {
    env: { ...stdinStub.env, REWUU_API_KEY: 'test-key' },
    input: payload,
  });
  assert.equal(fromStdin.status, 0, fromStdin.stderr);
  assert.equal(stdinStub.args().at(-1), 'https://rewuu.com/api/rest/v1/events');
});

test('send-event rejects payloads that do not match the event shape', () => {
  for (const payload of ['not json', '{}', `{"form_id":"${UUID}","type":"order.delivered"}`]) {
    const run = runCli(['send-event', payload], {
      env: { REWUU_API_KEY: 'test-key' },
    });
    assert.notEqual(run.status, 0, payload);
    assert.match(run.stderr, /event/i);
  }
});

test('surfaces the Rewuu API error message and exits non-zero', () => {
  const stub = makeCurlStub(
    '{"error":{"code":"unauthorized","message":"The API key is not valid."}}',
    401,
  );
  const run = runCli(['conversations'], {
    env: { ...stub.env, REWUU_API_KEY: 'bad-key' },
  });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /The API key is not valid\./);
});

test('usage errors exit 2', () => {
  const unknown = runCli(['nope']);
  assert.equal(unknown.status, 2);
  const badId = runCli(['get-conversation', 'not-a-uuid'], {
    env: { REWUU_API_KEY: 'test-key' },
  });
  assert.equal(badId.status, 2);
  const badLimit = runCli(['conversations', '--limit', '0'], {
    env: { REWUU_API_KEY: 'test-key' },
  });
  assert.equal(badLimit.status, 2);
});

test('Dockerfile builds a minimal non-root Alpine image', () => {
  const dockerfile = readFileSync(path.join(root, 'Dockerfile'), 'utf8');
  assert.match(dockerfile, /^FROM alpine:3\.21$/m);
  assert.match(dockerfile, /apk add --no-cache[^\n]*\bcurl\b/);
  assert.match(dockerfile, /apk add --no-cache[^\n]*\bjq\b/);
  assert.match(dockerfile, /COPY bin\/rewuu \/usr\/local\/bin\/rewuu/);
  assert.match(dockerfile, /ENTRYPOINT \["rewuu"\]/);

  const users = [...dockerfile.matchAll(/^\s*USER\s+(\S+)\s*$/gm)].map((match) => match[1]);
  assert.ok(users.length > 0, 'Dockerfile must set USER');
  assert.equal(users.at(-1), 'rewuu');
  assert.ok(!users.some((user) => /^(root|0|0:0)$/.test(user)), `root USER found: ${users}`);
  assert.match(dockerfile, /adduser[^\n]*-u 10001[^\n]*rewuu/);
});

test('no API key literals are committed', () => {
  for (const file of ['bin/rewuu', 'Dockerfile', 'README.md', '.github/workflows/publish.yml']) {
    const text = readFileSync(path.join(root, file), 'utf8');
    assert.doesNotMatch(text, /rwu_[A-Za-z0-9]{8,}/, file);
  }
});

test('public copy follows the wording contract', () => {
  for (const file of PUBLIC_FILES) {
    const hits = scanPublicCopy(readFileSync(path.join(root, file), 'utf8'));
    assert.deepEqual(hits, [], file);
  }
});

test('the wording scanner catches banned terms', () => {
  assert.ok(scanPublicCopy('Book an interview').includes('interview'));
  assert.ok(scanPublicCopy('CSAT and NPS').length >= 2);
  assert.ok(scanPublicCopy('dofollow backlinks').length >= 2);
  assert.ok(scanPublicCopy('Typeform').includes('competitor name'));
});

test('scripts/wording-scan.mjs passes', () => {
  const run = spawnSync('node', [path.join(root, 'scripts', 'wording-scan.mjs')], {
    encoding: 'utf8',
  });
  assert.equal(run.status, 0, run.stderr + run.stdout);
});
