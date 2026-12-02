import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { mergeProjectTimeStore, projectTimeEntriesKey, registerProjectTimeRoutes } from './backend/project-time.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// DATA_DIR points at a persistent disk mount in production so data survives restarts/redeploys.
const dataDir = process.env.DATA_DIR || path.join(__dirname, 'backend');
const dataFilePath = path.join(dataDir, 'data.json');
const dataBackupsDirPath = path.join(dataDir, 'data-backups');
const seedDataFilePaths = [
  path.join(__dirname, 'backend', 'seed-data.json'),
  path.join(__dirname, 'seed-data.json'),
  path.join(dataDir, 'seed-data.json')
];
const policyFilesDirPath = path.join(dataDir, 'policy-files');
const port = Number(process.env.PORT || 8787);

const allowedKeys = new Set([
  'agent-scheduler-state-v4',
  'agent-scheduler-users-v1',
  'agent-scheduler-resources-v1',
  'agent-scheduler-meeting-follow-ups-v1',
  projectTimeEntriesKey,
  'agent-scheduler-availability-requests-v1',
  'agent-scheduler-availability-inbox-v1',
  'agent-scheduler-availability-ledger-v1',
  'agent-scheduler-password-reset-requests-v1',
  'agent-scheduler-app-login-url-v1',
  'agent-scheduler-profile-photos-v1',
  'agent-scheduler-email-outbox-v1',
  'agent-scheduler-email-delivery-settings-v1'
]);

const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function ensureDataFile() {
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  if (!fs.existsSync(dataFilePath)) {
    fs.writeFileSync(dataFilePath, getSeedDataFileContent(), 'utf8');
    return;
  }
  if (isStoreCacheCurrent() && storeCache.agentCount > 0) {
    return;
  }
  if (getStoredAgentCountFromFile(dataFilePath) === 0 && getSeedAgentCount() > 0) {
    fs.writeFileSync(dataFilePath, getSeedDataFileContent(), 'utf8');
  }
}

function ensurePolicyFilesDir() {
  if (!fs.existsSync(policyFilesDirPath)) {
    fs.mkdirSync(policyFilesDirPath, { recursive: true });
  }
}

function getPolicyFileRecordPath(policyId) {
  const safeId = String(policyId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeId) return '';
  return path.join(policyFilesDirPath, `${safeId}.json`);
}

function writePolicyFileRecord(policyId, payload) {
  const recordPath = getPolicyFileRecordPath(policyId);
  if (!recordPath) return false;
  ensurePolicyFilesDir();
  try {
    fs.writeFileSync(recordPath, JSON.stringify(payload, null, 2), 'utf8');
    return true;
  } catch {
    return false;
  }
}

function readPolicyFileRecord(policyId) {
  const recordPath = getPolicyFileRecordPath(policyId);
  if (!recordPath || !fs.existsSync(recordPath)) {
    return null;
  }
  try {
    const raw = fs.readFileSync(recordPath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function deletePolicyFileRecord(policyId) {
  const recordPath = getPolicyFileRecordPath(policyId);
  if (!recordPath || !fs.existsSync(recordPath)) {
    return true;
  }
  try {
    fs.unlinkSync(recordPath);
    return true;
  } catch {
    return false;
  }
}

// Parsed copy of data.json, reused until the file changes so frequent polling does not re-read and re-parse it.
let storeCache = { mtimeMs: 0, size: 0, store: null, agentCount: 0, body: null, gzipBody: null };
let lastGoodStore = null;

function isStoreCacheCurrent() {
  if (!storeCache.store) return false;
  try {
    const stat = fs.statSync(dataFilePath);
    return stat.mtimeMs === storeCache.mtimeMs && stat.size === storeCache.size;
  } catch {
    return false;
  }
}

function parseStoreFile(filePath) {
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  return parsed?.store && typeof parsed.store === 'object' ? parsed.store : null;
}

// If data.json is unreadable, fall back to the newest readable backup instead of treating the data as empty.
function readLatestBackupStore() {
  try {
    const backups = fs.readdirSync(dataBackupsDirPath)
      .filter((name) => /^data-.*\.json$/.test(name))
      .map((name) => ({ filePath: path.join(dataBackupsDirPath, name), mtimeMs: fs.statSync(path.join(dataBackupsDirPath, name)).mtimeMs }))
      .sort((left, right) => right.mtimeMs - left.mtimeMs);
    for (const backup of backups) {
      try {
        const store = parseStoreFile(backup.filePath);
        if (store && getStoredAgentCount(store) > 0) return store;
      } catch {
        // Try the next backup.
      }
    }
  } catch {
    // No backups available.
  }
  return null;
}

function readStore() {
  if (isStoreCacheCurrent()) {
    return { ...storeCache.store };
  }
  ensureDataFile();
  try {
    const stat = fs.statSync(dataFilePath);
    const store = parseStoreFile(dataFilePath) || {};
    storeCache = { mtimeMs: stat.mtimeMs, size: stat.size, store, agentCount: getStoredAgentCount(store), body: null, gzipBody: null };
    if (storeCache.agentCount > 0) lastGoodStore = store;
    return { ...store };
  } catch (error) {
    console.error('Failed to read data file; falling back to the last good copy or latest backup.', error);
    storeCache = { mtimeMs: 0, size: 0, store: null, agentCount: 0, body: null, gzipBody: null };
    return { ...(lastGoodStore || readLatestBackupStore() || {}) };
  }
}

function writeDataFileAtomically(contents) {
  const tempPath = `${dataFilePath}.tmp`;
  fs.writeFileSync(tempPath, contents, 'utf8');
  fs.renameSync(tempPath, dataFilePath);
}

function backupCurrentDataFile() {
  ensureDataFile();
  if (getStoredAgentCountFromFile(dataFilePath) === 0) return;
  if (!fs.existsSync(dataBackupsDirPath)) {
    fs.mkdirSync(dataBackupsDirPath, { recursive: true });
  }
  const newestBackupMs = fs.readdirSync(dataBackupsDirPath)
    .filter((name) => /^data-.*\.json$/.test(name))
    .reduce((newest, name) => Math.max(newest, fs.statSync(path.join(dataBackupsDirPath, name)).mtimeMs), 0);
  if (Date.now() - newestBackupMs < 2 * 60 * 1000) return;
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  fs.copyFileSync(dataFilePath, path.join(dataBackupsDirPath, `data-${timestamp}.json`));

  const backups = fs.readdirSync(dataBackupsDirPath)
    .filter((name) => /^data-.*\.json$/.test(name))
    .map((name) => ({ name, path: path.join(dataBackupsDirPath, name), mtimeMs: fs.statSync(path.join(dataBackupsDirPath, name)).mtimeMs }))
    .sort((left, right) => right.mtimeMs - left.mtimeMs);
  backups.slice(25).forEach((backup) => fs.rmSync(backup.path, { force: true }));
}

function getStoredAgentCount(store) {
  const rawState = store?.['agent-scheduler-state-v4'];
  if (typeof rawState !== 'string') return 0;
  try {
    const parsed = JSON.parse(rawState);
    return Array.isArray(parsed?.agents) ? parsed.agents.length : 0;
  } catch {
    return 0;
  }
}

function getStoredAuthUserCount(store) {
  const rawUsers = store?.['agent-scheduler-users-v1'];
  if (typeof rawUsers !== 'string') return 0;
  try {
    const parsed = JSON.parse(rawUsers);
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

function parseStoredJson(rawValue) {
  if (typeof rawValue !== 'string') return null;
  try {
    return JSON.parse(rawValue);
  } catch {
    return null;
  }
}

function getAvailabilityRequestKey(request) {
  if (request?.id != null) return String(request.id);
  return [
    request?.agentId,
    request?.requestedAt,
    request?.unavailableDate,
    request?.unavailableStart,
    request?.unavailableEnd,
    request?.unavailabilityType,
    request?.note
  ].map((value) => String(value || '')).join('|');
}

function getAvailabilityRequestUpdatedAt(request) {
  return [
    request?.updatedAt,
    request?.deletedAt,
    request?.rejectedAt,
    request?.approvedAt,
    request?.requestedAt
  ].reduce((latestTimestamp, value) => {
    const timestamp = Date.parse(String(value || ''));
    return Number.isFinite(timestamp) ? Math.max(latestTimestamp, timestamp) : latestTimestamp;
  }, 0);
}

function isDeletedAvailabilityRequest(request) {
  const status = String(request?.status || '').trim().toLowerCase();
  return status === 'deleted' || status === 'removed';
}

function mergeAvailabilityRequestsInStore(currentStore, incomingStore) {
  const stateKey = 'agent-scheduler-state-v4';
  const requestKeys = [
    'agent-scheduler-availability-requests-v1',
    'agent-scheduler-availability-inbox-v1'
  ];
  const currentState = parseStoredJson(currentStore?.[stateKey]);
  const incomingState = parseStoredJson(incomingStore?.[stateKey]);
  const requestSources = [
    currentState?.availabilityRequests,
    ...requestKeys.map((key) => parseStoredJson(currentStore?.[key])),
    incomingState?.availabilityRequests,
    ...requestKeys.map((key) => parseStoredJson(incomingStore?.[key]))
  ].filter(Array.isArray);

  if (requestSources.length === 0) return { ...currentStore, ...incomingStore };

  const requestsById = new Map();
  requestSources.flat().forEach((request) => {
    if (!request || typeof request !== 'object') return;
    const requestKey = getAvailabilityRequestKey(request);
    if (!requestKey) return;
    const previous = requestsById.get(requestKey);
    if (!previous
      || (isDeletedAvailabilityRequest(request) && !isDeletedAvailabilityRequest(previous))
      || (isDeletedAvailabilityRequest(request) === isDeletedAvailabilityRequest(previous)
        && getAvailabilityRequestUpdatedAt(request) >= getAvailabilityRequestUpdatedAt(previous))) {
      requestsById.set(requestKey, request);
    }
  });

  const availabilityRequests = Array.from(requestsById.values());
  const nextStore = { ...currentStore, ...incomingStore };
  for (const key of requestKeys) {
    if (typeof currentStore?.[key] === 'string' || typeof incomingStore?.[key] === 'string') {
      nextStore[key] = JSON.stringify(availabilityRequests);
    }
  }
  if (currentState || incomingState) {
    nextStore[stateKey] = JSON.stringify({
      ...(currentState || {}),
      ...(incomingState || {}),
      availabilityRequests
    });
  }
  return nextStore;
}

function getStoredAgentCountFromFile(filePath) {
  if (!fs.existsSync(filePath)) return 0;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return getStoredAgentCount(parsed?.store || {});
  } catch {
    return 0;
  }
}

function getSeedDataFileContent() {
  const seedDataFilePath = seedDataFilePaths.find((filePath) => getStoredAgentCountFromFile(filePath) > 0);
  if (seedDataFilePath) {
    return fs.readFileSync(seedDataFilePath, 'utf8');
  }
  return JSON.stringify({ store: {} }, null, 2);
}

function getSeedAgentCount() {
  return seedDataFilePaths.reduce((best, filePath) => Math.max(best, getStoredAgentCountFromFile(filePath)), 0);
}

function getAgentRecencyMs(agent) {
  const timestamp = Date.parse(String(agent?.profileUpdatedAt || agent?.updatedAt || ''));
  return Number.isFinite(timestamp) ? timestamp : 0;
}

// Keep the stored version of any agent that is strictly newer than the incoming one, so a stale client cannot revert a recent edit.
function preserveNewerAgents(currentStore, incomingStore) {
  const stateKey = 'agent-scheduler-state-v4';
  if (typeof currentStore?.[stateKey] !== 'string' || typeof incomingStore?.[stateKey] !== 'string') return incomingStore;
  try {
    const currentState = JSON.parse(currentStore[stateKey]);
    const incomingState = JSON.parse(incomingStore[stateKey]);
    if (!Array.isArray(currentState?.agents) || !Array.isArray(incomingState?.agents)) return incomingStore;
    const currentById = new Map(currentState.agents.map((agent) => [String(agent?.id), agent]));
    let didChange = false;
    const agents = incomingState.agents.map((agent) => {
      const currentAgent = currentById.get(String(agent?.id));
      if (currentAgent && getAgentRecencyMs(currentAgent) > getAgentRecencyMs(agent)) {
        didChange = true;
        return currentAgent;
      }
      return agent;
    });
    if (!didChange) return incomingStore;
    return { ...incomingStore, [stateKey]: JSON.stringify({ ...incomingState, agents }) };
  } catch {
    return incomingStore;
  }
}

function writeStore(incomingStore) {
  ensureDataFile();
  const currentStore = readStore();
  const store = preserveNewerAgents(currentStore, incomingStore);
  const nextStore = mergeAvailabilityRequestsInStore(currentStore, store);
  const currentAgentCount = getStoredAgentCount(currentStore);
  const nextAgentCount = getStoredAgentCount(nextStore);
  const currentAuthUserCount = getStoredAuthUserCount(currentStore);
  const nextAuthUserCount = getStoredAuthUserCount(nextStore);
  if (nextAgentCount === 0 && getSeedAgentCount() > 0) {
    throw new Error('Refusing to overwrite seeded agent data with an empty agent list.');
  }
  if (currentAgentCount >= 10 && nextAgentCount < 10 && nextAgentCount < currentAgentCount - 3) {
    throw new Error(`Refusing to overwrite ${currentAgentCount} agents with ${nextAgentCount} agents.`);
  }
  if (currentAuthUserCount > 0 && nextAuthUserCount === 0) {
    throw new Error(`Refusing to overwrite ${currentAuthUserCount} accounts with an empty account list.`);
  }
  backupCurrentDataFile();
  const next = { store: nextStore };
  writeDataFileAtomically(JSON.stringify(next, null, 2));
}

function filterAllowedStore(store) {
  const next = {};
  Object.entries(store || {}).forEach(([key, value]) => {
    if (!allowedKeys.has(key)) return;
    if (typeof value !== 'string') return;
    next[key] = value;
  });
  return next;
}

function parseJsonString(rawValue, fallbackValue) {
  if (typeof rawValue !== 'string') return fallbackValue;
  try {
    const parsed = JSON.parse(rawValue);
    return parsed ?? fallbackValue;
  } catch {
    return fallbackValue;
  }
}

function formatUtcDateTimeForIcs(dateValue) {
  return dateValue.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function getEventSyncMetadata(shift, fallbackDate) {
  const source = String(
    shift?.updatedAt
    || shift?.publishedAt
    || shift?.createdAt
    || ''
  ).trim();
  const parsed = source ? new Date(source) : null;
  const validDate = parsed && !Number.isNaN(parsed.getTime()) ? parsed : fallbackDate;
  const millis = validDate instanceof Date ? validDate.getTime() : Date.now();
  const sequence = Math.max(0, Math.floor((Number.isFinite(millis) ? millis : Date.now()) / 1000));
  return {
    lastModified: formatUtcDateTimeForIcs(validDate instanceof Date ? validDate : new Date()),
    sequence
  };
}

function parseShiftLocalDateTimeParts(dateValue, timeValue) {
  const normalizedDate = String(dateValue || '').slice(0, 10);
  const normalizedTime = String(timeValue || '').trim();
  const match = normalizedTime.match(/^(\d{1,2}):(\d{2})$/);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalizedDate) || !match) {
    return '';
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    return '';
  }
  return {
    date: normalizedDate,
    hours,
    minutes
  };
}

function addDaysToIsoDate(dateValue, dayCount) {
  const parsed = new Date(`${String(dateValue || '').slice(0, 10)}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) {
    return '';
  }
  parsed.setDate(parsed.getDate() + Number(dayCount || 0));
  return parsed.toISOString().slice(0, 10);
}

function formatShiftLocalDateTimeForIcs(localParts) {
  if (!localParts || !localParts.date) return '';
  const ymd = String(localParts.date || '').replace(/-/g, '');
  if (!/^\d{8}$/.test(ymd)) return '';
  const hh = String(Number(localParts.hours)).padStart(2, '0');
  const mm = String(Number(localParts.minutes)).padStart(2, '0');
  return `${ymd}T${hh}${mm}00`;
}

function getShiftFeedDate(shift) {
  const shiftDate = String(shift?.date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(shiftDate)) {
    return '';
  }
  const dayLabel = String(shift?.day || '').trim();
  const targetDayIndex = days.indexOf(dayLabel);
  if (targetDayIndex < 0) {
    return shiftDate;
  }
  const parsed = new Date(`${shiftDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) {
    return shiftDate;
  }
  const currentDayIndex = (parsed.getDay() + 6) % 7;
  if (currentDayIndex === targetDayIndex) {
    return shiftDate;
  }
  parsed.setDate(parsed.getDate() - currentDayIndex + targetDayIndex);
  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const dayOfMonth = String(parsed.getDate()).padStart(2, '0');
  return `${year}-${month}-${dayOfMonth}`;
}

function escapeIcsText(value) {
  return String(value || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function foldIcsLine(line, maxLineLength = 74) {
  const source = String(line || '');
  if (source.length <= maxLineLength) {
    return [source];
  }
  const folded = [];
  let cursor = 0;
  while (cursor < source.length) {
    const nextChunk = source.slice(cursor, cursor + maxLineLength);
    if (cursor === 0) {
      folded.push(nextChunk);
    } else {
      folded.push(` ${nextChunk}`);
    }
    cursor += maxLineLength;
  }
  return folded;
}

function buildAgentCalendarFeed(store, token) {
  const parsedUsers = parseJsonString(store['agent-scheduler-users-v1'], []);
  const parsedState = parseJsonString(store['agent-scheduler-state-v4'], {});
  if (!Array.isArray(parsedUsers)) {
    return { status: 404, ics: '' };
  }

  const agentUser = parsedUsers.find((user) => {
    const hasAgentId = Number.isFinite(Number(user?.agentId));
    const role = String(user?.role || '').trim().toLowerCase();
    const isAgentLikeRole = role === 'agent' || role === 'team-lead';
    return hasAgentId && isAgentLikeRole && String(user?.calendarFeedToken || '').trim() === token;
  });
  if (!agentUser) {
    return { status: 404, ics: '' };
  }

  const shifts = Array.isArray(parsedState?.shifts) ? parsedState.shifts : [];
  const agentShifts = shifts
    .filter((shift) => Number(shift?.agentId) === Number(agentUser.agentId))
    .filter((shift) => String(shift?.status || 'draft') === 'published')
    .map((shift) => {
      const normalizedFeedDate = getShiftFeedDate(shift);
      return normalizedFeedDate
        ? {
            ...shift,
            _feedDate: normalizedFeedDate
          }
        : null;
    })
    .filter(Boolean)
    .sort((left, right) => `${left._feedDate || ''}${left.start || ''}`.localeCompare(`${right._feedDate || ''}${right.start || ''}`));

  const nowStamp = formatUtcDateTimeForIcs(new Date());
  const generatedAtIso = new Date().toISOString();
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'PRODID:-//Audience Services Scheduling//Agent Schedule//EN',
    `X-WR-CALNAME:${escapeIcsText(`${agentUser.name || agentUser.username || 'Agent'} - Work Schedule`)}`,
    `X-WR-CALDESC:${escapeIcsText(`Auto-updating personal schedule feed. Generated at ${generatedAtIso} (UTC).`)}`,
    `X-AUDIENCE-SCHEDULING-FEED-BUILD:${escapeIcsText(nowStamp)}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT5M',
    'X-PUBLISHED-TTL:PT5M',
    'X-WR-WEEKSTART:MO',
    'X-WR-TIMEZONE:America/New_York',
    'BEGIN:VTIMEZONE',
    'TZID:America/New_York',
    'X-LIC-LOCATION:America/New_York',
    'BEGIN:DAYLIGHT',
    'TZOFFSETFROM:-0500',
    'TZOFFSETTO:-0400',
    'TZNAME:EDT',
    'DTSTART:19700308T020000',
    'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU',
    'END:DAYLIGHT',
    'BEGIN:STANDARD',
    'TZOFFSETFROM:-0400',
    'TZOFFSETTO:-0500',
    'TZNAME:EST',
    'DTSTART:19701101T020000',
    'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU',
    'END:STANDARD',
    'END:VTIMEZONE'
  ];

  agentShifts.forEach((shift, index) => {
    const shiftDate = String(shift._feedDate || shift.date || '').slice(0, 10);
    const startParts = parseShiftLocalDateTimeParts(shiftDate, shift.start);
    const endParts = parseShiftLocalDateTimeParts(shiftDate, shift.end);
    if (!startParts || !endParts) {
      return;
    }
    const startMinutes = (startParts.hours * 60) + startParts.minutes;
    const endMinutes = (endParts.hours * 60) + endParts.minutes;
    const endDateValue = endMinutes <= startMinutes
      ? addDaysToIsoDate(startParts.date, 1)
      : startParts.date;
    const resolvedEndParts = {
      ...endParts,
      date: endDateValue || startParts.date
    };
    const dtStart = formatShiftLocalDateTimeForIcs(startParts);
    const dtEnd = formatShiftLocalDateTimeForIcs(resolvedEndParts);
    if (!dtStart || !dtEnd) {
      return;
    }
    const uid = `${shift.id || `${agentUser.id || agentUser.agentId}-${index}`}@audience-services-scheduling`;
    const summary = `Work Shift - ${shift.role || 'Scheduled Shift'}`;
    const syncMetadata = getEventSyncMetadata(shift, new Date());
    const statusText = shift.status ? `Status: ${shift.status}` : 'Status: scheduled';
    const description = [
      shift.day ? `Day: ${shift.day}` : '',
      statusText,
      shift.location ? `Location: ${shift.location}` : ''
    ].filter(Boolean).join('\\n');

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${escapeIcsText(uid)}`);
    lines.push(`DTSTAMP:${nowStamp}`);
    lines.push(`LAST-MODIFIED:${syncMetadata.lastModified}`);
    lines.push(`SEQUENCE:${syncMetadata.sequence}`);
    lines.push(`DTSTART;TZID=America/New_York:${dtStart}`);
    lines.push(`DTEND;TZID=America/New_York:${dtEnd}`);
    lines.push(`SUMMARY:${escapeIcsText(summary)}`);
    if (description) {
      lines.push(`DESCRIPTION:${escapeIcsText(description)}`);
    }
    if (shift.location) {
      lines.push(`LOCATION:${escapeIcsText(shift.location)}`);
    }
    lines.push('END:VEVENT');
  });

  lines.push('END:VCALENDAR');
  const foldedLines = lines.flatMap((line) => foldIcsLine(line));
  return { status: 200, ics: `${foldedLines.join('\r\n')}\r\n` };
}

const app = express();
app.use(cors());
app.use(express.json({ limit: '40mb' }));
registerProjectTimeRoutes(app, { readStore, writeStore });

app.get('/api/health', (_req, res) => {
  const store = readStore();
  res.json({
    ok: true,
    dataProtectionVersion: 1,
    projectTimeTrackingVersion: 1,
    agentCount: getStoredAgentCount(store),
    seedAgentCount: getSeedAgentCount()
  });
});

app.get('/api/snapshot', (req, res) => {
  const store = readStore();
  if (!storeCache.store) {
    res.json({ store });
    return;
  }
  if (storeCache.body === null) {
    storeCache.body = JSON.stringify({ store: storeCache.store });
  }
  const etag = `"${storeCache.mtimeMs}-${storeCache.size}"`;
  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Vary', 'Accept-Encoding');
  res.type('application/json');
  if (req.fresh) {
    res.status(304).end();
    return;
  }
  if (/\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) {
    if (storeCache.gzipBody === null) {
      storeCache.gzipBody = zlib.gzipSync(storeCache.body);
    }
    res.setHeader('Content-Encoding', 'gzip');
    res.send(storeCache.gzipBody);
    return;
  }
  res.send(storeCache.body);
});

app.put('/api/snapshot', (req, res) => {
  const incomingStore = filterAllowedStore(req.body?.store || {});
  try {
    writeStore(mergeProjectTimeStore(readStore(), incomingStore));
    res.json({ ok: true, keys: Object.keys(incomingStore).length });
  } catch (error) {
    res.status(409).json({ ok: false, error: error.message || 'Snapshot would discard existing agent data.' });
  }
});

app.put('/api/store/:key', (req, res) => {
  const key = String(req.params.key || '');
  if (!allowedKeys.has(key)) {
    res.status(400).json({ ok: false, error: 'Unsupported key' });
    return;
  }

  const value = req.body?.value;
  if (typeof value !== 'string') {
    res.status(400).json({ ok: false, error: 'Value must be a JSON string' });
    return;
  }

  const store = readStore();
  try {
    writeStore(mergeProjectTimeStore(store, { [key]: value }));
    res.json({ ok: true });
  } catch (error) {
    res.status(409).json({ ok: false, error: error.message || 'Store update would discard existing agent data.' });
  }
});

app.put('/api/policy-files/:id', (req, res) => {
  const policyId = String(req.params.id || '').trim();
  if (!policyId) {
    res.status(400).json({ ok: false, error: 'Missing policy id' });
    return;
  }

  const mimeType = String(req.body?.mimeType || 'application/octet-stream').trim() || 'application/octet-stream';
  const contentBase64 = String(req.body?.contentBase64 || '').trim();
  if (!contentBase64) {
    res.status(400).json({ ok: false, error: 'Missing contentBase64' });
    return;
  }

  const didWrite = writePolicyFileRecord(policyId, {
    id: policyId,
    mimeType,
    contentBase64,
    updatedAt: new Date().toISOString()
  });
  if (!didWrite) {
    res.status(500).json({ ok: false, error: 'Failed to persist policy file' });
    return;
  }

  res.json({ ok: true });
});

app.get('/api/policy-files/:id', (req, res) => {
  const policyId = String(req.params.id || '').trim();
  if (!policyId) {
    res.status(400).json({ ok: false, error: 'Missing policy id' });
    return;
  }

  const record = readPolicyFileRecord(policyId);
  if (!record || !record.contentBase64) {
    res.status(404).json({ ok: false, error: 'Policy file not found' });
    return;
  }

  res.json({
    ok: true,
    id: policyId,
    mimeType: String(record.mimeType || 'application/octet-stream'),
    contentBase64: String(record.contentBase64 || ''),
    updatedAt: String(record.updatedAt || '')
  });
});

app.get('/api/policy-files/:id/raw', (req, res) => {
  const policyId = String(req.params.id || '').trim();
  if (!policyId) {
    res.status(400).send('Missing policy id');
    return;
  }

  const record = readPolicyFileRecord(policyId);
  if (!record || !record.contentBase64) {
    res.status(404).send('Policy file not found');
    return;
  }

  const mimeType = String(record.mimeType || 'application/octet-stream').trim() || 'application/octet-stream';
  let fileBytes;
  try {
    fileBytes = Buffer.from(String(record.contentBase64 || ''), 'base64');
  } catch {
    res.status(500).send('Invalid policy file encoding');
    return;
  }

  res.setHeader('Content-Type', mimeType);
  res.setHeader('Content-Length', String(fileBytes.length));
  res.setHeader('Content-Disposition', `inline; filename="policy-${policyId}"`);
  res.send(fileBytes);
});

app.delete('/api/policy-files/:id', (req, res) => {
  const policyId = String(req.params.id || '').trim();
  if (!policyId) {
    res.status(400).json({ ok: false, error: 'Missing policy id' });
    return;
  }

  const didDelete = deletePolicyFileRecord(policyId);
  if (!didDelete) {
    res.status(500).json({ ok: false, error: 'Failed to delete policy file' });
    return;
  }

  res.json({ ok: true });
});

app.get('/api/calendar-feed/:token.ics', (req, res) => {
  const token = String(req.params.token || '').trim();
  if (!token) {
    res.status(400).send('Missing token');
    return;
  }

  try {
    const store = readStore();
    const payload = buildAgentCalendarFeed(store, token);
    if (payload.status !== 200) {
      res.status(404).send('Calendar feed not found');
      return;
    }

    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.send(payload.ics);
  } catch (error) {
    console.error('Failed to generate calendar feed', error);
    res.status(500).send('Calendar feed generation failed');
  }
});

// Keep serving after an unexpected error in a single request instead of dropping every client.
process.on('uncaughtException', (error) => console.error('Uncaught exception', error));
process.on('unhandledRejection', (error) => console.error('Unhandled rejection', error));

app.listen(port, () => {
  console.log(`Scheduler backend running on http://localhost:${port}`);
});
