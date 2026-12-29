'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {mkdtempSync, rmSync} = require('node:fs');
const {join} = require('node:path');
const {tmpdir} = require('node:os');
const {once} = require('node:events');
const {createChat} = require('../xxxtra-chat-server.cjs');

const origin = 'https://site.test';

async function setup(t, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'chat-'));
  const state = {now: Date.now()};
  let server, base;
  const start = async () => {
    server = createChat({dbPath: join(dir, 'chat.db'), origin, adminToken: 'admin', blockedWords: 'interdit', clock: () => state.now, ...options});
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = `http://127.0.0.1:${server.address().port}`;
  };
  const stop = async () => { server.close(); server.closeAllConnections(); await once(server, 'close'); };
  await start();
  t.after(async () => { await stop(); rmSync(dir, {recursive: true}); });
  const call = async (path, {body, ip = '1.1.1.1', headers = {}, method} = {}) => {
    state.now += 2000;
    const res = await fetch(base + path, {
      method: method || (body === undefined ? 'GET' : 'POST'),
      headers: {origin, 'content-type': 'application/json', 'x-forwarded-for': ip, ...headers},
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    return {status: res.status, data: await res.json(), cookie: (res.headers.get('set-cookie') || '').split(';')[0]};
  };
  const say = (name, text, options = {}) => call('/api/chat', {...options, body: {name, text, adult: true}});
  return {state, call, say, restart: async () => { await stop(); await start(); }};
}
const admin = {authorization: 'Bearer admin'};

test('keeps the existing contract and survives a restart', async t => {
  const chat = await setup(t);
  const sent = await chat.say('Alex', 'Salut');
  assert.equal(sent.status, 201);
  assert.deepEqual(sent.data, {ok: true});
  await chat.restart();
  const {data} = await chat.call('/api/chat');
  assert.equal(data.length, 1);
  assert.deepEqual(Object.keys(data[0]), ['id', 'name', 'text', 'time']);
  assert.equal((await chat.say('Alex', 'Encore', {headers: {cookie: sent.cookie}})).status, 201);
});

test('a name belongs to one browser for 24 hours', async t => {
  const chat = await setup(t);
  await chat.say('Alex', 'un');
  assert.equal((await chat.say('ALEX', 'deux', {ip: '2.2.2.2'})).status, 409);
  assert.equal((await chat.say('A\u200blex', 'deux', {ip: '2.2.2.2'})).status, 409);
  chat.state.now += 25 * 3600 * 1000;
  assert.deepEqual((await chat.call('/api/chat')).data, []);
  assert.equal((await chat.say('Alex', 'trois', {ip: '2.2.2.2'})).status, 201);
});

test('three people hide a message, an admin can restore it', async t => {
  const chat = await setup(t);
  await chat.say('Alex', 'un');
  const [{id}] = (await chat.call('/api/chat')).data;
  const report = ip => chat.call('/api/chat/report', {ip, body: {id, reason: 'spam'}});
  for (const ip of ['2.2.2.2', '2.2.2.2', '3.3.3.3']) assert.equal((await report(ip)).status, 201);
  assert.equal((await chat.call('/api/chat')).data.length, 1);
  await report('4.4.4.4');
  assert.equal((await chat.call('/api/chat')).data.length, 0);
  const {data} = await chat.call('/api/chat/admin/reports', {headers: admin});
  assert.equal(data[0].reports, 3);
  assert.equal(data[0].hidden, true);
  await chat.call('/api/chat/admin/moderate', {headers: admin, body: {id, action: 'restore'}});
  for (const ip of ['5.5.5.5', '6.6.6.6', '7.7.7.7']) await report(ip);
  assert.equal((await chat.call('/api/chat')).data.length, 1);
});

test('delete and ban', async t => {
  const chat = await setup(t);
  const {cookie} = await chat.say('Alex', 'un');
  await chat.say('Sam', 'deux', {ip: '2.2.2.2'});
  const [first, second] = (await chat.call('/api/chat')).data;
  await chat.call('/api/chat/admin/moderate', {headers: admin, body: {id: first.id, action: 'ban'}});
  await chat.call('/api/chat/admin/moderate', {headers: admin, body: {id: second.id, action: 'delete'}});
  assert.deepEqual((await chat.call('/api/chat')).data, []);
  assert.equal((await chat.say('Autre', 'x')).status, 403);
  assert.equal((await chat.say('Autre', 'x', {ip: '9.9.9.9', headers: {cookie}})).status, 403);
  assert.equal((await chat.say('Sam2', 'x', {ip: '2.2.2.2'})).status, 201);
});

test('admin routes stay closed without the right token', async t => {
  const chat = await setup(t, {adminToken: ''});
  for (const headers of [{}, {authorization: 'Bearer '}, admin]) {
    assert.equal((await chat.call('/api/chat/admin/reports', {headers})).status, 401);
  }
});

test('refuses invalid requests', async t => {
  const chat = await setup(t);
  const bad = async (status, body, options = {}) => assert.equal((await chat.call('/api/chat', {body, ...options})).status, status);
  await bad(400, {name: 'A', text: 'x'});
  await bad(400, {name: '\u200b', text: 'x', adult: true});
  await bad(400, 'null');
  await bad(400, '{');
  await bad(413, {name: 'A', text: 'x'.repeat(5000), adult: true});
  await bad(422, {name: 'A', text: 'I N T E R D I T', adult: true});
  await bad(403, {name: 'A', text: 'x', adult: true}, {headers: {origin: 'https://evil.test'}});
  assert.equal((await chat.call('/api/chat', {method: 'DELETE'})).status, 405);
  assert.equal((await chat.call('/toString')).status, 404);
});

test('keeps the 100 newest messages and limits the rate', async t => {
  const chat = await setup(t);
  for (let i = 0; i < 103; i++) assert.equal((await chat.say('u' + i, String(i), {ip: '10.0.0.' + i})).status, 201);
  const {data} = await chat.call('/api/chat');
  assert.equal(data.length, 100);
  assert.equal(data[0].text, '3');
  await chat.say('Vite', 'un');
  chat.state.now -= 2000;
  assert.equal((await chat.say('Vite2', 'deux')).status, 429);
});
