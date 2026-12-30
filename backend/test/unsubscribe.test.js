// No database or network: model calls are stubbed, routes and middleware are real.
const JWT_SECRET = 'new-login-secret';
const NEW = 'new-unsubscribe-secret';
const OLD = 'old-login-secret';
Object.assign(process.env, { JWT_SECRET, UNSUBSCRIBE_SECRET: NEW, UNSUBSCRIBE_OLD_SECRET: OLD });

const { test, before, after, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const Admin = require('../models/Admin');
const ColdSuppressionList = require('../models/ColdSuppressionList');
const ColdContact = require('../models/ColdContact');
const ColdSend = require('../models/ColdSend');
const { signUnsubscribeToken } = require('../utils/unsubscribeToken');
const app = require('../app');

mongoose.set('bufferCommands', false);

const adminId = new mongoose.Types.ObjectId().toString();
const campaignId = new mongoose.Types.ObjectId().toString();
// Exactly what the engine put in links before this change
const oldLink = (payload = { email: 'Reader@example.com', campaignId }, options = { expiresIn: '90d' }) =>
  jwt.sign(payload, OLD, options);

let server;
let base;
let suppress;

const open = async (token) => {
  const res = await fetch(`${base}/api/cold-email/unsubscribe/${token}`);
  return { status: res.status, html: await res.text() };
};
const asAdmin = async (path, token) =>
  (await fetch(base + path, { headers: { Authorization: `Bearer ${token}` } })).status;

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

beforeEach(() => {
  process.env.UNSUBSCRIBE_OLD_SECRET = OLD;
  suppress = mock.method(ColdSuppressionList, 'findOneAndUpdate', async () => ({}));
  mock.method(ColdContact, 'updateMany', async () => ({}));
  mock.method(ColdSend, 'updateMany', async () => ({}));
  // A real admin exists, so only the signature can keep the tokens below out
  const admin = new Admin({ _id: adminId, username: 'boss', password: 'x' });
  mock.method(Admin, 'findById', () => ({
    select: async () => admin, then: (resolve) => resolve(admin)
  }));
});
afterEach(() => mock.restoreAll());

test('a new link is signed with the unsubscribe secret, not the login secret, and works', async () => {
  const link = signUnsubscribeToken({ email: 'reader@example.com', campaignId });
  assert.doesNotThrow(() => jwt.verify(link, NEW));
  assert.throws(() => jwt.verify(link, JWT_SECRET));
  assert.equal((await open(link)).status, 200);
  assert.deepEqual(suppress.mock.calls[0].arguments[0], { email: 'reader@example.com' });
});

test('a link sent before the change still unsubscribes the reader', async () => {
  assert.equal((await open(oldLink())).status, 200);
  assert.deepEqual(suppress.mock.calls[0].arguments[0], { email: 'reader@example.com' });
  assert.equal(ColdContact.updateMany.mock.callCount(), 1);
  assert.equal(ColdSend.updateMany.mock.callCount(), 1);
});

test('old links stop working once the old secret is removed', async () => {
  delete process.env.UNSUBSCRIBE_OLD_SECRET;
  assert.equal((await open(oldLink())).status, 400);
  assert.equal(suppress.mock.callCount(), 0);
});

test('bad links change nothing', async (t) => {
  const cases = {
    'expired old link': oldLink(undefined, { expiresIn: -10 }),
    'unknown secret': jwt.sign({ email: 'a@example.com', campaignId }, 'other'),
    'admin login token': jwt.sign({ id: adminId }, JWT_SECRET),
    'login secret used for a link': jwt.sign({ email: 'a@example.com', campaignId }, JWT_SECRET),
    'query object instead of an email': oldLink({ email: { $ne: null }, campaignId })
  };
  for (const [name, link] of Object.entries(cases)) {
    await t.test(name, async () => {
      assert.equal((await open(link)).status, 400);
      assert.equal(suppress.mock.callCount(), 0);
    });
  }
});

test('neither unsubscribe secret can open an admin route', async (t) => {
  assert.equal(await asAdmin('/api/admin/profile', jwt.sign({ id: adminId }, JWT_SECRET)), 200);
  const cases = {
    'old link': oldLink(),
    'new link': signUnsubscribeToken({ email: 'reader@example.com', campaignId }),
    'admin token forged with the old secret': oldLink({ id: adminId, role: 'admin' }),
    'admin token forged with the new unsubscribe secret': jwt.sign({ id: adminId, role: 'admin' }, NEW)
  };
  for (const [name, token] of Object.entries(cases)) {
    await t.test(name, async () => {
      for (const path of ['/api/admin/profile', '/api/submissions', '/api/cold-email/contacts']) {
        assert.equal(await asAdmin(path, token), 401, path);
      }
    });
  }
});

test('login tokens are signed with JWT_SECRET only', async () => {
  const admin = new Admin({ _id: adminId, username: 'boss', password: 'x' });
  mock.method(admin, 'matchPassword', async () => true);
  mock.method(Admin, 'findOne', async () => admin);
  const res = await fetch(`${base}/api/admin/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'boss', password: 'x' })
  });
  const { token } = await res.json();
  assert.doesNotThrow(() => jwt.verify(token, JWT_SECRET));
  assert.throws(() => jwt.verify(token, OLD));
  assert.throws(() => jwt.verify(token, NEW));
});

test('a forged old link cannot put a script on the page', async () => {
  const { status, html } = await open(oldLink({ email: '<script>alert(1)</script>', campaignId }));
  assert.equal(status, 200);
  assert.ok(!html.includes('<script>'));
});
