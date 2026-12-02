import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const requestKey = 'agent-scheduler-availability-requests-v1';
const inboxKey = 'agent-scheduler-availability-inbox-v1';
const stateKey = 'agent-scheduler-state-v4';
const deletedRequest = {
  id: 42,
  status: 'deleted',
  requestedAt: '2026-11-01T10:00:00.000Z',
  updatedAt: '2026-11-02T10:00:00.000Z',
  deletedAt: '2026-11-02T10:00:00.000Z'
};
const activeRequest = {
  id: 42,
  status: 'pending',
  requestedAt: '2026-11-01T10:00:00.000Z'
};
const getStoredRequests = (rawValue) => {
  const parsed = JSON.parse(rawValue);
  return Array.isArray(parsed) ? parsed : parsed.availabilityRequests;
};

for (const serverPath of ['server.js', 'backend/server.js']) {
  test(`${serverPath} preserves deleted availability requests over stale active snapshots`, () => {
    const source = readFileSync(new URL(`./${serverPath}`, import.meta.url), 'utf8');
    assert.match(source, /const nextStore = mergeAvailabilityRequestsInStore\(currentStore, store\);/);
    const helperStart = source.indexOf('function parseStoredJson(');
    const helperEnd = source.indexOf('function getStoredAgentCountFromFile(');
    assert.ok(helperStart >= 0 && helperEnd > helperStart);
    const context = vm.createContext({});
    vm.runInContext(source.slice(helperStart, helperEnd), context);

    const currentStore = {
      [stateKey]: JSON.stringify({ availabilityRequests: [activeRequest] }),
      [requestKey]: JSON.stringify([activeRequest]),
      [inboxKey]: JSON.stringify([activeRequest])
    };
    const mergedDeletion = context.mergeAvailabilityRequestsInStore(currentStore, {
      [requestKey]: JSON.stringify([deletedRequest])
    });

    for (const rawValue of [mergedDeletion[stateKey], mergedDeletion[requestKey], mergedDeletion[inboxKey]]) {
      assert.equal(getStoredRequests(rawValue)[0]?.status, 'deleted');
    }

    const staleActiveRequest = {
      ...activeRequest,
      updatedAt: '2030-01-01T00:00:00.000Z'
    };
    const mergedStaleSnapshot = context.mergeAvailabilityRequestsInStore(mergedDeletion, {
      [stateKey]: JSON.stringify({ availabilityRequests: [staleActiveRequest] }),
      [requestKey]: JSON.stringify([staleActiveRequest]),
      [inboxKey]: JSON.stringify([staleActiveRequest])
    });
    for (const rawValue of [mergedStaleSnapshot[stateKey], mergedStaleSnapshot[requestKey], mergedStaleSnapshot[inboxKey]]) {
      assert.equal(getStoredRequests(rawValue)[0]?.status, 'deleted');
    }
  });
}
