import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('./app.js', import.meta.url), 'utf8');
const notificationsSource = source.slice(source.indexOf('function getAdminNotifications('), source.indexOf('function getMeetingFollowUps('));
const agents = {
  1: { name: 'Test Agent', department: 'Audience Services' },
  2: { name: 'Other Agent', department: 'Box Office' }
};
const makeContext = (extra = {}) => vm.createContext({
  isAgentInDepartmentScope: (id, scope) => !scope || agents[id]?.department === scope,
  getAgent: (id) => agents[id],
  ...extra
});

test('builds ordered request and saved time-entry activity within department scope', () => {
  const context = makeContext();
  vm.runInContext(notificationsSource, context);
  const requests = [
    { id: 1, agentId: 1, unavailabilityType: 'PTO', unavailableDate: '2026-12-01',
      requestedAt: '2026-11-01T10:00:00Z', agentDeletedAt: '2026-11-02T10:00:00Z', deletedAt: '2026-11-03T10:00:00Z' },
    { id: 2, agentId: 2, unavailabilityType: 'Availability', requestedAt: '2026-11-04T10:00:00Z' },
    { id: 3, agentDeletedByAgentId: 1, requestedAt: '2026-11-01T09:00:00Z', agentDeletedAt: '2026-11-03T09:00:00Z' }
  ];
  const entries = [
    { id: 'one', agentId: 1, status: 'stopped', project: 'Research', stoppedAt: '2026-11-05T10:00:00Z' },
    { id: 'running', agentId: 1, status: 'running', project: 'Current', startedAt: '2026-11-06T10:00:00Z' },
    { id: 'other', agentId: 2, status: 'stopped', project: 'Other', stoppedAt: '2026-11-06T10:00:00Z' }
  ];
  const result = context.getAdminNotifications(requests, entries, 'Audience Services');
  assert.deepEqual(Array.from(result, (item) => item.title), [
    'Time tracking entry saved', 'PTO request deleted', 'Availability request canceled',
    'PTO request canceled', 'New PTO request', 'New Availability request'
  ]);
  assert.deepEqual(Array.from(result, (item) => item.category), [
    'Time Tracking', 'PTO', 'Availability', 'PTO', 'PTO', 'Availability'
  ]);
  assert.match(result[0].detail, /Test Agent - Research/);
  assert.equal(new Set(result.map((item) => item.id)).size, result.length);
  assert.deepEqual(Array.from(context.getAdminNotifications(requests, entries, 'Box Office'), (item) => item.title),
    ['Time tracking entry saved', 'New Availability request']);
});

test('notifications are admin-only and marking all read persists per account without modifying activity', () => {
  const storage = new Map();
  const root = { innerHTML: '' };
  const buttons = {};
  const requests = [{ id: 1, agentId: 1, unavailabilityType: 'PTO', requestedAt: '2026-11-01T10:00:00Z' }];
  const entries = [{ id: 'entry', agentId: 1, status: 'stopped', project: '<test>', stoppedAt: '2026-11-02T10:00:00Z' }];
  const original = JSON.stringify({ requests, entries });
  const firstId = JSON.stringify(['request', '1', '2026-11-01T10:00:00Z']);
  let renders = 0;
  const context = makeContext({
    root, console,
    isAdminUser: (user) => user.role === 'admin',
    localStorage: { getItem: (key) => storage.get(key) || null },
    safeSetLocalStorage: (key, value) => { storage.set(key, value); return true; },
    adminNotificationsReadKey: 'seen',
    getProjectTimeEntries: () => entries,
    getAllAvailabilityRequests: () => requests,
    getUserDepartment: () => 'Audience Services',
    renderAdminNavigationLinks: () => '',
    renderUserNavChip: () => '',
    renderProjectSyncStatus: () => '',
    escapeHtml: (text) => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
    formatEasternDateTime: (value) => value,
    bindEvents: () => {},
    render: () => { renders += 1; },
    document: {
      getElementById: (id) => ({
        addEventListener: (event, callback) => { buttons[id] = callback; }
      }),
      querySelectorAll: () => [{
        getAttribute: () => firstId,
        addEventListener: (event, callback) => { buttons.individual = callback; }
      }]
    }
  });
  vm.runInContext(notificationsSource, context);
  context.renderAdminNotificationsPage({ id: 5, role: 'agent' });
  assert.match(root.innerHTML, /available for admin accounts only/);
  const admin = { id: 5, role: 'admin' };
  context.renderAdminNotificationsPage(admin);
  assert.match(root.innerHTML, /Activity \(2 unread\)/);
  assert.match(root.innerHTML, /&lt;test>/);
  assert.match(root.innerHTML, /<details open style="margin-bottom:16px;">\s*<summary style="cursor:pointer; margin-bottom:8px;"><strong>PTO \(1\)<\/strong><\/summary>/);
  assert.match(root.innerHTML, /<details open style="margin-bottom:16px;">\s*<summary style="cursor:pointer; margin-bottom:8px;"><strong>Time Tracking \(1\)<\/strong><\/summary>/);
  assert.doesNotMatch(root.innerHTML, /<strong>Availability \(/);
  assert.ok(root.innerHTML.indexOf('<strong>PTO (1)</strong>') < root.innerHTML.indexOf('<strong>Time Tracking (1)</strong>'));
  buttons.individual();
  assert.equal(renders, 1);
  context.renderAdminNotificationsPage(admin);
  assert.match(root.innerHTML, /Activity \(1 unread\)/);
  buttons['mark-all-notifications-read']();
  assert.equal(renders, 2);
  assert.equal(JSON.stringify({ requests, entries }), original);
  context.renderAdminNotificationsPage(admin);
  assert.match(root.innerHTML, /Activity \(0 unread\)/);
  context.renderAdminNotificationsPage({ id: 6, role: 'admin' });
  assert.match(root.innerHTML, /Activity \(2 unread\)/);
});

test('request notifications still sync if the dedicated time-entry endpoint is unavailable', async () => {
  const fetchSource = source.slice(source.indexOf('async function fetchBackendSnapshot('), source.indexOf('async function performLocalSnapshotPush('));
  const store = { requests: 'available' };
  const context = vm.createContext({
    pageMode: 'notifications',
    requestBackend: async () => ({ json: async () => ({ store }) }),
    fetchProjectTimeEntriesFromBackend: async () => null,
    projectTimeEntriesKey: 'entries'
  });
  vm.runInContext(fetchSource, context);
  assert.equal((await context.fetchBackendSnapshot()).requests, 'available');
  context.pageMode = 'projects';
  assert.equal(await context.fetchBackendSnapshot(), null);
});
