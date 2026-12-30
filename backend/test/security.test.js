// No database or network: model lookups are stubbed, routes and middleware are real.
process.env.JWT_SECRET = 'test-secret-only';
process.env.FLUTTERWAVE_SECRET_KEY = 'test-only';
process.env.PAYSTACK_SECRET_KEY = 'test-only';

const { test, before, after, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const Admin = require('../models/Admin');
const Submission = require('../models/Submission');
const { assertRequiredEnv } = require('../config/env');
const app = require('../app');

// A lookup we forgot to stub should fail at once, not wait for a database
mongoose.set('bufferCommands', false);

const realFetch = globalThis.fetch;
const adminId = new mongoose.Types.ObjectId().toString();
const recordId = new mongoose.Types.ObjectId().toString();
let server;
let base;
let admins;
let stored;
let provider;

const token = (payload = { id: adminId }, secret = process.env.JWT_SECRET, options = { expiresIn: '1h' }) =>
  jwt.sign(payload, secret, options);

const call = async (method, path, { auth, body } = {}) => {
  const res = await realFetch(base + path, {
    method,
    headers: {
      ...(auth ? { Authorization: `Bearer ${auth}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    body: body && JSON.stringify(body)
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};

const form = (extra = {}) => ({
  first_name: 'Ada', last_name: 'Obi', email: 'ada@example.com',
  relationship_to_author: 'Self', about_aurthor: 'Bio', author_name: 'Ada Obi',
  book_title: 'Book', genre: 'Fantasy', payment_reference: 'TALA_1',
  payment_currency: 'USD', ...extra
});

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

beforeEach(() => {
  admins = { [adminId]: new Admin({ _id: adminId, username: 'boss', password: 'x' }) };
  stored = null;
  provider = null;
  mock.method(Admin, 'findById', (id) => {
    const found = admins[id] || null;
    return { select: async () => found, then: (resolve) => resolve(found) };
  });
  mock.method(Submission, 'findOne', async () => stored);
  // Model.create() goes through $save, document.save() through save
  for (const name of ['save', '$save']) {
    mock.method(Submission.prototype, name, async function save() {
      await this.validate();
      stored = this;
      return this;
    });
  }
  mock.method(globalThis, 'fetch', async () => ({
    ok: Boolean(provider), json: async () => provider
  }));
  for (const level of ['error', 'warn']) mock.method(console, level, () => {});
});
afterEach(() => mock.restoreAll());

const adminRoutes = [
  ['GET', '/api/submissions'],
  ['PATCH', `/api/submissions/${recordId}`],
  ['DELETE', `/api/submissions/${recordId}`],
  ['GET', '/api/admin/profile'],
  ['POST', '/api/award-books'], ['PATCH', `/api/award-books/${recordId}`], ['DELETE', `/api/award-books/${recordId}`],
  ['POST', '/api/blogs'], ['PATCH', `/api/blogs/${recordId}`], ['DELETE', `/api/blogs/${recordId}`],
  ['POST', '/api/judges'], ['PATCH', `/api/judges/${recordId}`], ['DELETE', `/api/judges/${recordId}`],
  ['POST', '/api/podcasts'], ['PATCH', `/api/podcasts/${recordId}`], ['DELETE', `/api/podcasts/${recordId}`],
  ['GET', '/api/cold-email/contacts'], ['GET', '/api/cold-email/mailboxes'],
  ['GET', '/api/cold-email/campaigns'], ['GET', '/api/cold-email/replies'],
  ['GET', '/api/cold-email/suppression'], ['GET', '/api/cold-email/stats']
];

for (const [method, path] of adminRoutes) {
  test(`logged out: ${method} ${path.replace(recordId, ':id')} is refused`, async () => {
    assert.equal((await call(method, path)).status, 401);
  });
}

test('invalid admin tokens are refused', async (t) => {
  const cases = {
    'garbage': 'abc',
    'signed with another secret': token(undefined, 'wrong'),
    'expired': token(undefined, undefined, { expiresIn: -10 }),
    'unsigned': jwt.sign({ id: adminId }, '', { algorithm: 'none' }),
    'cold-email unsubscribe token': token({ email: 'a@example.com', campaignId: recordId }),
    'deleted admin': token({ id: new mongoose.Types.ObjectId().toString() })
  };
  for (const [name, auth] of Object.entries(cases)) {
    await t.test(name, async () => {
      assert.equal((await call('GET', '/api/submissions', { auth })).status, 401);
    });
  }
});

test('an account without the admin role is refused', async () => {
  admins[adminId].role = 'viewer';
  assert.equal((await call('GET', '/api/submissions', { auth: token() })).status, 403);
});

test('a real admin can list submissions', async () => {
  mock.method(Submission, 'find', () => ({ sort: async () => [{ book_title: 'Book' }] }));
  const res = await call('GET', '/api/submissions', { auth: token() });
  assert.equal(res.status, 200);
  assert.equal(res.body.count, 1);
});

test('admin update only touches review status and notes', async () => {
  const update = mock.method(Submission, 'findByIdAndUpdate', async () => ({}));
  const res = await call('PATCH', `/api/submissions/${recordId}`, {
    auth: token(),
    body: { submission_status: 'approved', admin_notes: 'ok', payment_status: 'completed', payment_amount: 1 }
  });
  assert.equal(res.status, 200);
  assert.deepEqual(update.mock.calls[0].arguments[1], { $set: { submission_status: 'approved', admin_notes: 'ok' } });
});

test('existing admins can log in; public registration is gone', async () => {
  const existing = new Admin({ _id: adminId, username: 'boss', password: await bcrypt.hash('correct horse', 4) });
  mock.method(Admin, 'findOne', async () => existing);
  const ok = await call('POST', '/api/admin/login', { body: { username: 'boss', password: 'correct horse' } });
  assert.equal(ok.status, 200);
  assert.equal((await call('GET', '/api/admin/profile', { auth: ok.body.token })).status, 200);
  assert.equal((await call('POST', '/api/admin/login', { body: { username: 'boss', password: 'no' } })).status, 401);
  assert.equal((await call('POST', '/api/admin/register', { body: { username: 'x', password: 'y' } })).status, 404);
});

test('an author can submit logged out, but cannot set paid status, amount, role or review fields', async () => {
  const res = await call('POST', '/api/submissions', {
    body: form({
      payment_status: 'completed', payment_amount: 9999, submission_status: 'approved',
      admin_notes: 'hi', role: 'admin', ebook_url: '/uploads/../.env'
    })
  });
  assert.equal(res.status, 202);
  assert.equal(stored.first_name, 'Ada');
  assert.equal(stored.payment_status, 'verification_pending');
  assert.equal(stored.payment_amount, 50);
  assert.equal(stored.submission_status, 'pending');
  assert.equal(stored.admin_notes, undefined);
  assert.equal(stored.ebook_url, undefined);
  assert.equal(stored.get('role'), undefined);
});

test('payments the provider confirms are still completed', async (t) => {
  await t.test('Flutterwave USD', async () => {
    provider = { status: 'success', data: { status: 'successful', amount: 50, currency: 'USD', tx_ref: 'TALA_1' } };
    const res = await call('POST', '/api/submissions', { body: form() });
    assert.equal(res.status, 201);
    assert.equal(res.body.data.payment_status, 'completed');
    assert.equal(res.body.data.book_title, 'Book');
  });
  await t.test('Paystack NGN', async () => {
    stored = null;
    provider = { status: true, data: { status: 'success', amount: 2000000, currency: 'NGN', reference: 'TALA_1' } };
    const res = await call('POST', '/api/submissions', { body: form({ payment_currency: 'NGN' }) });
    assert.equal(res.status, 201);
    assert.equal(res.body.data.payment_amount, 20000);
  });
});

test('someone else reusing a reference gets no details and changes nothing', async () => {
  for (const status of ['completed', 'verification_pending']) {
    stored = new Submission({ ...form(), payment_status: status, pen_name: 'Secret' });
    const res = await call('POST', '/api/submissions', { body: form({ email: 'thief@example.com', book_title: 'Mine' }) });
    assert.equal(res.status, 409);
    assert.ok(!JSON.stringify(res.body).includes('Secret'));
    assert.equal(stored.book_title, 'Book');
  }
});

test('the public reply never includes stored details the request did not send', async () => {
  stored = new Submission({ ...form(), payment_status: 'completed', pen_name: 'Secret', admin_notes: 'private' });
  const res = await call('POST', '/api/submissions', { body: form({ email: 'ADA@example.com' }) });
  assert.equal(res.status, 200);
  assert.equal(res.body.alreadyCompleted, true);
  assert.ok(!/Secret|private/.test(JSON.stringify(res.body)));
});

test('the server refuses to start without its secrets', () => {
  const good = { MONGODB_URI: 'a', JWT_SECRET: 'b', UNSUBSCRIBE_SECRET: 'c' };
  assert.doesNotThrow(() => assertRequiredEnv(good));
  assert.doesNotThrow(() => assertRequiredEnv({ ...good, UNSUBSCRIBE_OLD_SECRET: 'd' }));
  for (const name of Object.keys(good)) {
    assert.throws(() => assertRequiredEnv({ ...good, [name]: ' ' }), new RegExp(name));
  }
  assert.throws(() => assertRequiredEnv({ ...good, UNSUBSCRIBE_SECRET: 'b' }), /UNSUBSCRIBE_SECRET must be different/);
  assert.throws(() => assertRequiredEnv({ ...good, UNSUBSCRIBE_OLD_SECRET: 'b' }), /UNSUBSCRIBE_OLD_SECRET must be different/);
});

test('admin passwords are hashed once, and saving another field keeps the login working', async () => {
  mock.method(Admin.collection, 'insertOne', async () => ({ acknowledged: true }));
  mock.method(Admin.collection, 'updateOne', async () => ({ acknowledged: true, matchedCount: 1 }));
  mock.method(Admin.collection, 'findOne', async () => ({ _id: adminId }));
  const admin = new Admin({ username: 'new', password: 'correct horse battery' });
  await admin.save();
  assert.notEqual(admin.password, 'correct horse battery');
  assert.ok(await admin.matchPassword('correct horse battery'));
  admin.username = 'renamed';
  await admin.save();
  assert.ok(await admin.matchPassword('correct horse battery'));
});
