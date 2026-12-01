const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');
const { after, before, test } = require('node:test');
const jwt = require('jsonwebtoken');

const User = require('../src/models/User');
const authRoutes = require('../src/routes/authRoutes');
const adminRoutes = require('../src/routes/adminRoutes');
const { protect, authorize } = require('../src/middleware/authMiddleware');
const { errorHandler } = require('../src/middleware/errorMiddleware');
const { ROLES, PUBLIC_REGISTRATION_ROLES } = require('../src/utils/roles');

const usersByEmail = new Map();
const usersById = new Map();
const originalMethods = {
  create: User.create,
  findOne: User.findOne,
  findById: User.findById,
  find: User.find,
  countDocuments: User.countDocuments,
};
const originalJwtSecret = process.env.JWT_SECRET;
const testJwtSecret = 'registration-route-test-secret';
let server;
let baseUrl;
let nextUserId = 1;

const addUser = async (details) => {
  const user = {
    _id: `registration-test-user-${nextUserId++}`,
    ...details,
    matchPassword: async (password) => password === user.password,
    save: async function () {
      if (this.password !== details.password) {
        details.password = this.password;
      }
      return this;
    },
  };
  usersByEmail.set(user.email, user);
  usersById.set(String(user._id), user);
  return user;
};

before(async () => {
  process.env.JWT_SECRET = testJwtSecret;
  User.findOne = async ({ email }) => usersByEmail.get(email) || null;
  User.create = addUser;
  User.findById = (id) => ({ select: async () => usersById.get(String(id)) || null });
  User.find = () => ({
    select() { return this; },
    sort() { return this; },
    skip() { return this; },
    limit() { return this; },
    lean: async () => [...usersByEmail.values()],
  });
  User.countDocuments = async () => usersByEmail.size;

  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRoutes);
  app.get('/api/admin/overview', protect, authorize(ROLES.ADMIN), (req, res) => {
    res.status(200).json({ success: true, role: req.user.role });
  });
  app.use('/api/admin', adminRoutes);
  app.get('/api/operational', protect, authorize(ROLES.VOLUNTEER, ROLES.NGO, ROLES.HOSPITAL), (req, res) => {
    res.status(200).json({ success: true, role: req.user.role });
  });
  app.use(errorHandler);

  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) {
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections?.();
    });
  }
  User.create = originalMethods.create;
  User.findOne = originalMethods.findOne;
  User.findById = originalMethods.findById;
  User.find = originalMethods.find;
  User.countDocuments = originalMethods.countDocuments;
  if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalJwtSecret;
});

const postJson = (path, payload) => fetch(`${baseUrl}${path}`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(payload),
});

test('registration requires a role and a valid public role registers and can log in', async () => {
  const credentials = {
    name: 'Normal Registration Test',
    email: 'normal-registration@example.invalid',
    password: 'normal-registration-password',
  };
  const missingRoleResponse = await postJson('/api/auth/register', credentials);
  assert.equal(missingRoleResponse.status, 400);
  assert.equal(usersByEmail.has(credentials.email), false);

  const emptyRequestResponse = await fetch(`${baseUrl}/api/auth/register`, { method: 'POST' });
  assert.equal(emptyRequestResponse.status, 400);

  credentials.role = ROLES.VICTIM;
  const registrationResponse = await postJson('/api/auth/register', credentials);
  const registration = await registrationResponse.json();

  assert.equal(registrationResponse.status, 201);
  assert.equal(registration.user.role, ROLES.VICTIM);
  assert.equal(usersByEmail.get(credentials.email).role, ROLES.VICTIM);

  const loginResponse = await postJson('/api/auth/login', credentials);
  const login = await loginResponse.json();
  assert.equal(loginResponse.status, 200);
  assert.equal(login.user.role, ROLES.VICTIM);
  assert.equal(jwt.verify(login.token, testJwtSecret).role, undefined);

  const anonymousResponse = await fetch(`${baseUrl}/api/admin/overview`);
  const normalResponse = await fetch(`${baseUrl}/api/admin/overview`, {
    headers: { Authorization: `Bearer ${login.token}` },
  });
  assert.equal(anonymousResponse.status, 401);
  assert.equal(normalResponse.status, 403);
});

test('public operational roles are stored pending and blocked until approved', async () => {
  assert.deepEqual(PUBLIC_REGISTRATION_ROLES, [ROLES.VICTIM, ROLES.VOLUNTEER, ROLES.NGO, ROLES.HOSPITAL]);
  const publicOperationalRoles = [ROLES.VOLUNTEER, ROLES.NGO, ROLES.HOSPITAL];

  for (const role of publicOperationalRoles) {
    const email = `pending-${role}@example.invalid`;
    const response = await postJson('/api/auth/register', {
      name: `${role} Registration Test`,
      email,
      password: 'pending-registration-password',
      role,
      approvalStatus: 'approved',
      isActive: true,
    });
    const registration = await response.json();
    const storedUser = usersByEmail.get(email);

    assert.equal(response.status, 201);
    assert.equal(registration.user.role, role);
    assert.equal(registration.user.approvalStatus, 'pending');
    assert.equal(storedUser.role, role);
    assert.equal(storedUser.approvalStatus, 'pending');
    assert.equal(registration.token, undefined);

    const loginResponse = await postJson('/api/auth/login', { email, password: 'pending-registration-password' });
    assert.equal(loginResponse.status, 403);

    const token = jwt.sign({ id: storedUser._id, role: ROLES.ADMIN }, testJwtSecret);
    const pendingOperationalResponse = await fetch(`${baseUrl}/api/operational`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const forgedAdminResponse = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(pendingOperationalResponse.status, 403);
    assert.equal(forgedAdminResponse.status, 403);

    storedUser.approvalStatus = 'approved';
    const approvedOperationalResponse = await fetch(`${baseUrl}/api/operational`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(approvedOperationalResponse.status, 200);

    const approvedForgedAdminResponse = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(approvedForgedAdminResponse.status, 403);

    const approvedLoginResponse = await postJson('/api/auth/login', {
      email,
      password: 'pending-registration-password',
    });
    const approvedLogin = await approvedLoginResponse.json();
    assert.equal(approvedLoginResponse.status, 200);
    assert.equal(approvedLogin.user.role, role);
    assert.equal(jwt.verify(approvedLogin.token, testJwtSecret).role, undefined);
  }
});

test('public registration rejects admin, authority, empty, and unknown roles', async () => {
  const unauthorizedRoles = [ROLES.ADMIN, ROLES.AUTHORITY, 'superadmin', 'not-a-role', ''];

  for (const role of unauthorizedRoles) {
    const email = `role-escalation-${role}@example.invalid`;
    const response = await postJson('/api/auth/register', {
      name: 'Role Escalation Test',
      email,
      password: 'role-escalation-password',
      role,
    });
    const registration = await response.json();

    assert.equal(response.status, 400, `${role || 'empty'} registration must be rejected`);
    assert.equal(usersByEmail.has(email), false, `${role} account must not be created`);
    assert.equal(registration.token, undefined, `${role} request must not receive a token`);
  }
});

test('four public role registrations appear in the protected admin users API', async () => {
  const adminCredentials = {
    name: 'Admin User List Test',
    email: 'admin-user-list@example.invalid',
    password: 'admin-user-list-password',
  };
  const admin = await addUser({ ...adminCredentials, role: ROLES.ADMIN, approvalStatus: 'not_required', isActive: true });
  const rolesToRegister = [ROLES.VICTIM, ROLES.VOLUNTEER, ROLES.NGO, ROLES.HOSPITAL];
  const testEmails = new Map();

  for (const role of rolesToRegister) {
    const email = `admin-list-${role}@example.invalid`;
    testEmails.set(role, email);
    const response = await postJson('/api/auth/register', {
      name: `Admin List ${role}`,
      email,
      password: 'admin-list-test-password',
      role,
    });
    assert.equal(response.status, 201);
  }

  const adminLoginResponse = await postJson('/api/auth/login', {
    email: adminCredentials.email,
    password: adminCredentials.password,
  });
  const adminLogin = await adminLoginResponse.json();
  assert.equal(adminLoginResponse.status, 200);

  const listResponse = await fetch(`${baseUrl}/api/admin/users`, {
    headers: { Authorization: `Bearer ${adminLogin.token}` },
  });
  const list = await listResponse.json();
  assert.equal(listResponse.status, 200);
  for (const [role, email] of testEmails) {
    const entry = list.users.find((candidate) => candidate.email === email);
    assert.ok(entry, `${role} registration should appear in the admin users list`);
    assert.equal(entry.role, role);
  }
  assert.ok(list.users.some((entry) => String(entry.id) === String(admin._id)));
  assert.equal(JSON.stringify(list).toLowerCase().includes('password'), false);
  assert.equal(JSON.stringify(list).toLowerCase().includes('token'), false);
});

test('an existing server-created admin can log in and access the admin API', async () => {
  const credentials = {
    name: 'Existing Admin Test',
    email: 'existing-admin@example.invalid',
    password: 'existing-admin-password',
    role: ROLES.ADMIN,
  };
  await addUser(credentials);

  const loginResponse = await postJson('/api/auth/login', {
    email: credentials.email,
    password: credentials.password,
  });
  const login = await loginResponse.json();
  assert.equal(loginResponse.status, 200);
  assert.equal(login.user.role, ROLES.ADMIN);
  assert.equal(jwt.verify(login.token, testJwtSecret).role, undefined);

  const adminResponse = await fetch(`${baseUrl}/api/admin/overview`, {
    headers: { Authorization: `Bearer ${login.token}` },
  });
  assert.equal(adminResponse.status, 200);
});

test('forgot-password flow is enumeration-safe and supports hashed OTP verification and reset', async () => {
  const email = 'forgot-password@example.invalid';
  const user = await addUser({
    name: 'Forgot Password Test',
    email,
    password: 'OldPassword1',
    role: ROLES.VICTIM,
  });

  const unknownResponse = await postJson('/api/auth/forgot-password', {
    email: 'unknown-reset@example.invalid',
  });
  assert.equal(unknownResponse.status, 200);
  assert.match((await unknownResponse.json()).message, /If an account exists/i);

  const otp = '123456';
  user.resetOtpHash = crypto.createHash('sha256')
    .update(`relieflink-reset-development-pepper:${otp}`)
    .digest('hex');
  user.resetOtpExpires = new Date(Date.now() + 5 * 60 * 1000);
  user.resetOtpAttempts = 0;
  user.resetOtpResendAt = new Date(Date.now() - 1000);

  const wrongOtpResponse = await postJson('/api/auth/verify-reset-otp', { email, otp: '000000' });
  assert.equal(wrongOtpResponse.status, 400);
  assert.equal(user.resetOtpAttempts, 1);

  const verifyResponse = await postJson('/api/auth/verify-reset-otp', { email, otp });
  const verified = await verifyResponse.json();
  assert.equal(verifyResponse.status, 200);
  assert.equal(typeof verified.resetToken, 'string');
  assert.equal(user.resetOtpHash, null);

  const weakResponse = await postJson('/api/auth/reset-password', {
    email,
    resetToken: verified.resetToken,
    password: 'weak',
    confirmPassword: 'weak',
  });
  assert.equal(weakResponse.status, 400);

  const mismatchResponse = await postJson('/api/auth/reset-password', {
    email,
    resetToken: verified.resetToken,
    password: 'NewPassword2',
    confirmPassword: 'DifferentPassword3',
  });
  assert.equal(mismatchResponse.status, 400);

  const resetResponse = await postJson('/api/auth/reset-password', {
    email,
    resetToken: verified.resetToken,
    password: 'NewPassword2',
    confirmPassword: 'NewPassword2',
  });
  assert.equal(resetResponse.status, 200);
  assert.equal(await user.matchPassword('NewPassword2'), true);
  assert.equal(user.resetAuthorizationHash, null);

  const reusedResponse = await postJson('/api/auth/reset-password', {
    email,
    resetToken: verified.resetToken,
    password: 'AnotherPassword3',
    confirmPassword: 'AnotherPassword3',
  });
  assert.equal(reusedResponse.status, 400);
});

test('authenticated profile response contains account details but no authentication secrets', async () => {
  const credentials = {
    name: 'Profile Details Test',
    email: 'profile-details@example.invalid',
    password: 'ProfilePassword1',
    role: ROLES.VICTIM,
    phone: '+1 555 0199',
    createdAt: new Date('2025-03-15T12:00:00.000Z'),
    resetOtpHash: 'secret-otp-hash',
    resetAuthorizationHash: 'secret-reset-hash',
  };
  await addUser(credentials);

  const loginResponse = await postJson('/api/auth/login', {
    email: credentials.email,
    password: credentials.password,
  });
  const login = await loginResponse.json();
  assert.equal(loginResponse.status, 200);

  const profileResponse = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: `Bearer ${login.token}` },
  });
  const profile = await profileResponse.json();
  assert.equal(profileResponse.status, 200);
  assert.equal(profile.user.name, credentials.name);
  assert.equal(profile.user.email, credentials.email);
  assert.equal(profile.user.phone, credentials.phone);
  assert.equal(new Date(profile.user.createdAt).toISOString(), credentials.createdAt.toISOString());
  assert.equal(JSON.stringify(profile).includes('secret-otp-hash'), false);
  assert.equal(JSON.stringify(profile).includes('secret-reset-hash'), false);
  assert.equal(JSON.stringify(profile).toLowerCase().includes('password'), false);
});