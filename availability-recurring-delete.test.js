import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('./app.js', import.meta.url), 'utf8');
const helperStart = source.indexOf('function getAvailabilityRecurringSeriesKey(');
const helperEnd = source.indexOf('function normalizeAvailabilityRequestIds(', helperStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart);

const context = vm.createContext({
  days: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  getDayFromDate: () => 'Monday',
  normalizeAvailabilityRequestStatus: (status) => String(status || 'pending').trim().toLowerCase()
});
vm.runInContext(source.slice(helperStart, helperEnd), context);

const requestsForFullSeries = (seedRequest, requests) => Array.from(
  context.getAvailabilityRecurringSeriesRequestIds(seedRequest, requests)
);

test('full recurring deletion includes all weekdays in one submission', () => {
  const requests = [
    {
      id: 1,
      agentId: 7,
      unavailabilityType: 'Availability',
      recurrenceType: 'weekly',
      recurrenceDay: 'Monday',
      recurrenceGroupId: 'monday-series',
      recurrenceSubmissionId: 'submission-1',
      status: 'pending'
    },
    {
      id: 2,
      agentId: 7,
      unavailabilityType: 'Availability',
      recurrenceType: 'weekly',
      recurrenceDay: 'Wednesday',
      recurrenceGroupId: 'wednesday-series',
      recurrenceSubmissionId: 'submission-1',
      status: 'pending'
    },
    {
      id: 3,
      agentId: 7,
      unavailabilityType: 'Availability',
      recurrenceType: 'weekly',
      recurrenceDay: 'Friday',
      recurrenceGroupId: 'friday-series',
      recurrenceSubmissionId: 'submission-2',
      status: 'pending'
    },
    {
      id: 4,
      agentId: 7,
      unavailabilityType: 'Availability',
      recurrenceType: 'weekly',
      recurrenceDay: 'Wednesday',
      recurrenceGroupId: 'wednesday-series',
      recurrenceSubmissionId: 'submission-1',
      status: 'deleted'
    }
  ];

  assert.deepEqual(requestsForFullSeries(requests[0], requests), [1, 2]);
});

test('legacy recurring requests without a submission id are correlated by submission metadata', () => {
  const requests = [
    {
      id: 10,
      agentId: 7,
      unavailabilityType: 'Availability',
      recurrenceType: 'weekly',
      recurrenceDay: 'Monday',
      recurrenceGroupId: 'legacy-monday',
      recurrenceEndDate: '2026-12-31',
      unavailableStart: '09:00',
      unavailableEnd: '12:00',
      note: 'Class',
      requestedAt: '2026-01-01T10:00:00.000Z',
      status: 'pending'
    },
    {
      id: 11,
      agentId: 7,
      unavailabilityType: 'Availability',
      recurrenceType: 'weekly',
      recurrenceDay: 'Wednesday',
      recurrenceGroupId: 'legacy-wednesday',
      recurrenceEndDate: '2026-12-31',
      unavailableStart: '09:00',
      unavailableEnd: '12:00',
      note: 'Class',
      requestedAt: '2026-01-01T10:00:00.000Z',
      status: 'pending'
    },
    {
      id: 12,
      agentId: 7,
      unavailabilityType: 'Availability',
      recurrenceType: 'weekly',
      recurrenceDay: 'Friday',
      recurrenceGroupId: 'another-submission',
      recurrenceEndDate: '2026-12-31',
      unavailableStart: '09:00',
      unavailableEnd: '12:00',
      note: 'Class',
      requestedAt: '2026-01-02T10:00:00.000Z',
      status: 'pending'
    }
  ];

  assert.deepEqual(requestsForFullSeries(requests[0], requests), [10, 11]);
});
