const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const roleOptions = ['Booth Duty', 'Booth Duty (Form)', 'Booth Duty Back-up'];
const retiredTeamLabels = new Set(['patron services representative', 'patron services', 'patron services associate']);
const defaultTeamOptions = ['Patron Services Associate', 'Audience Services Management', 'Box Office'];
let teamOptions = [...defaultTeamOptions];
const departmentOptions = ['Audience Services', 'Box Office'];
const agentSkillOptions = [
  { value: 'single-tickets', label: 'Single Tickets' },
  { value: 'subscrptions', label: 'Subscriptions' },
  { value: 'groups', label: 'Groups' },
  { value: 'emails', label: 'Emails' },
  { value: 'booth-duty', label: 'Booth Duty' }
];
const boothDutySkillValue = 'booth-duty';
const shiftLocationOptions = ['Academy of Music', 'Kimmel Center', 'Miller Theater'];
const agentLocationOptions = ['In Person/ TP', 'Work From Home'];
const storageKey = 'agent-scheduler-state-v4';
const authUsersKey = 'agent-scheduler-users-v1';
const sessionKey = 'agent-scheduler-session-v1';
const resourcesKey = 'agent-scheduler-resources-v1';
const meetingFollowUpsKey = 'agent-scheduler-meeting-follow-ups-v1';
const projectTimeEntriesKey = 'agent-scheduler-project-time-entries-v1';
const pendingProjectTimeSyncKey = 'agent-scheduler-pending-project-time-sync-v1';
const availabilityRequestsKey = 'agent-scheduler-availability-requests-v1';
const availabilityInboxKey = 'agent-scheduler-availability-inbox-v1';
const availabilityRequestLedgerKey = 'agent-scheduler-availability-ledger-v1';
const auxiliaryAvailabilityKeys = [availabilityRequestsKey, availabilityInboxKey, availabilityRequestLedgerKey];
let skipAuxiliaryAvailabilityCaches = false;
const passwordResetRequestsKey = 'agent-scheduler-password-reset-requests-v1';
const rememberedLoginKey = 'agent-scheduler-remembered-login-v1';
const emailOutboxKey = 'agent-scheduler-email-outbox-v1';
const dashboardMessageSeenKey = 'agent-scheduler-dashboard-message-seen-v1';
const cancellationNoticesSeenKey = 'agent-scheduler-cancellation-notices-seen-v1';
const adminNotificationsReadKey = 'agent-scheduler-admin-notifications-read-v1';
const emailDeliverySettingsKey = 'agent-scheduler-email-delivery-settings-v1';
const profilePhotosKey = 'agent-scheduler-profile-photos-v1';
const maxPolicyUploadBytes = 25 * 1024 * 1024;
const policyFilesDbName = 'agent-scheduler-policy-files-v1';
const policyFilesStoreName = 'policy-files';
const backendUrlKey = 'agent-scheduler-backend-url-v1';
const appLoginUrlKey = 'agent-scheduler-app-login-url-v1';
const syncStatusKey = 'agent-scheduler-sync-status-v1';
const calendarFeedSyncStatusKey = 'agent-scheduler-calendar-feed-sync-status-v1';
const pendingStateSnapshotSyncKey = 'agent-scheduler-pending-state-sync-v1';
const uiStateKey = 'agent-scheduler-ui-state-v1';
const fixedEmailSenderName = 'Audience Services Manager';
const appTimeZone = 'America/New_York';
const emailDeliveryProviders = ['generic', 'sendgrid', 'mailgun'];
const agentPasswordMaxAgeDays = 90;
const defaultPasswordUpdatedAt = '2026-01-01T00:00:00.000Z';
const shiftStatuses = {
  draft: 'draft',
  published: 'published'
};
const shiftAbsenceReasonOptions = ['sick', 'emergency', 'no reason', 'transportation issue'];
const userRoles = {
  admin: 'admin',
  adminAssistant: 'admin-assistant',
  adminAssistantProfiles: 'admin-assistant-profiles',
  agent: 'agent',
  teamLead: 'team-lead'
};
const defaultBackendApiBase = 'https://scheduling-app-backend-l66q.onrender.com/api';
const sharedStorageKeys = [
  storageKey,
  authUsersKey,
  resourcesKey,
  meetingFollowUpsKey,
  projectTimeEntriesKey,
  availabilityRequestsKey,
  availabilityInboxKey,
  availabilityRequestLedgerKey,
  passwordResetRequestsKey,
  appLoginUrlKey,
  profilePhotosKey,
  emailOutboxKey,
  emailDeliverySettingsKey
];
let policyFilesDbPromise = null;
const sharedKeyWriteQueues = new Map();

function openPolicyFilesDb() {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (policyFilesDbPromise) {
    return policyFilesDbPromise;
  }
  policyFilesDbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(policyFilesDbName, 1);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(policyFilesStoreName)) {
          database.createObjectStore(policyFilesStoreName, { keyPath: 'id' });
        }
      };
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return policyFilesDbPromise;
}

function bytesToBase64(bytes) {
  const source = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || 0);
  if (!source.length) return '';
  const chunkSize = 0x8000;
  let binary = '';
  for (let index = 0; index < source.length; index += chunkSize) {
    const chunk = source.subarray(index, Math.min(source.length, index + chunkSize));
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToBytes(base64Value) {
  const base64 = String(base64Value || '').trim();
  if (!base64) return null;
  try {
    const binaryString = atob(base64);
    const bytes = new Uint8Array(binaryString.length);
    for (let index = 0; index < binaryString.length; index += 1) {
      bytes[index] = binaryString.charCodeAt(index);
    }
    return bytes;
  } catch {
    return null;
  }
}

async function savePolicyFileBytes(policyId, mimeType, bytes) {
  const normalizedId = String(policyId || '').trim();
  if (!normalizedId || !(bytes instanceof Uint8Array) || bytes.length === 0) {
    return false;
  }
  const database = await openPolicyFilesDb();
  const normalizedMimeType = String(mimeType || 'application/octet-stream').trim() || 'application/octet-stream';

  if (!database) {
    return uploadPolicyFileToBackend(normalizedId, normalizedMimeType, bytes);
  }

  const didSaveLocal = await new Promise((resolve) => {
    try {
      const transaction = database.transaction(policyFilesStoreName, 'readwrite');
      const store = transaction.objectStore(policyFilesStoreName);
      store.put({
        id: normalizedId,
        mimeType: normalizedMimeType,
        bytes,
        updatedAt: getCurrentIsoTimestamp()
      });
      transaction.oncomplete = () => resolve(true);
      transaction.onerror = () => resolve(false);
      transaction.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });

  if (!didSaveLocal) return false;
  if (!isApplyingRemoteSnapshot && backendApiBase) {
    const didSyncRemote = await uploadPolicyFileToBackend(normalizedId, normalizedMimeType, bytes);
    if (!didSyncRemote) {
      return false;
    }
  }
  return true;
}

async function loadPolicyFileBytes(policyId) {
  const normalizedId = String(policyId || '').trim();
  if (!normalizedId) return null;
  const database = await openPolicyFilesDb();

  if (database) {
    const localBytes = await new Promise((resolve) => {
      try {
        const transaction = database.transaction(policyFilesStoreName, 'readonly');
        const store = transaction.objectStore(policyFilesStoreName);
        const request = store.get(normalizedId);
        request.onsuccess = () => {
          const record = request.result;
          if (record?.bytes instanceof Uint8Array) {
            resolve(record.bytes);
            return;
          }
          if (record?.bytes instanceof ArrayBuffer) {
            resolve(new Uint8Array(record.bytes));
            return;
          }
          resolve(null);
        };
        request.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    if (localBytes && localBytes.length > 0) {
      return localBytes;
    }
  }

  const remoteFile = await fetchPolicyFileFromBackend(normalizedId);
  if (!remoteFile?.bytes || remoteFile.bytes.length === 0) {
    return null;
  }
  if (database) {
    await savePolicyFileBytes(normalizedId, remoteFile.mimeType || 'application/octet-stream', remoteFile.bytes);
  }
  return remoteFile.bytes;
}

async function deletePolicyFileBytes(policyId) {
  const normalizedId = String(policyId || '').trim();
  if (!normalizedId) return true;
  const database = await openPolicyFilesDb();
  if (!database) {
    return deletePolicyFileFromBackend(normalizedId);
  }

  const didDeleteLocal = await new Promise((resolve) => {
    try {
      const transaction = database.transaction(policyFilesStoreName, 'readwrite');
      const store = transaction.objectStore(policyFilesStoreName);
      store.delete(normalizedId);
      transaction.oncomplete = () => resolve(true);
      transaction.onerror = () => resolve(false);
      transaction.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
  if (!didDeleteLocal) return false;
  void deletePolicyFileFromBackend(normalizedId);
  return true;
}

function sanitizePoliciesForStorage(policies) {
  return (Array.isArray(policies) ? policies : [])
    .map((policy) => ({
      id: Number(policy?.id) || createId(),
      name: String(policy?.name || '').trim(),
      mimeType: String(policy?.mimeType || 'application/octet-stream').trim() || 'application/octet-stream',
      sizeBytes: Number(policy?.sizeBytes) || 0,
      department: normalizeDepartment(policy?.department),
      uploadedAt: String(policy?.uploadedAt || '').trim() || getCurrentIsoTimestamp()
    }))
    .filter((policy) => policy.name);
}

async function migrateLegacyPolicyContentToIndexedDb() {
  const policies = Array.isArray(state.policies) ? state.policies : [];
  if (!policies.length) return;
  let didMigrateAny = false;

  for (const policy of policies) {
    const policyId = Number(policy?.id) || 0;
    if (!policyId) continue;
    const existingBytes = await loadPolicyFileBytes(policyId);
    if (existingBytes && existingBytes.length > 0) continue;
    const legacyBase64 = String(policy?.legacyContentBase64 || policy?.contentBase64 || '').trim();
    if (!legacyBase64) continue;
    const legacyBytes = base64ToBytes(legacyBase64);
    if (!legacyBytes) continue;
    const didSave = await savePolicyFileBytes(policyId, policy?.mimeType || 'application/octet-stream', legacyBytes);
    if (didSave) {
      didMigrateAny = true;
    }
  }

  if (didMigrateAny) {
    state.policies = sanitizePoliciesForStorage(state.policies);
    saveState();
  }
}

function normalizeBackendUrl(url) {
  return String(url || '').trim().replace(/\/$/, '');
}

function getCurrentIsoTimestamp() {
  return new Date().toISOString();
}

function formatEasternDateTime(value) {
  const dateValue = value instanceof Date ? value : new Date(String(value || ''));
  if (Number.isNaN(dateValue.getTime())) return '';
  return dateValue.toLocaleString('en-US', { timeZone: appTimeZone });
}

function getTimestampScore(value) {
  const parsed = new Date(String(value || ''));
  const timestamp = parsed.getTime();
  return Number.isNaN(timestamp) ? 0 : timestamp;
}

function getAuthUserPrimaryUpdatedAtScore(user) {
  const candidateValues = [user?.profileUpdatedAt, user?.updatedAt, user?.createdAt];
  let best = 0;
  candidateValues.forEach((value) => {
    const timestamp = getTimestampScore(value);
    if (timestamp > best) {
      best = timestamp;
    }
  });
  return best;
}

function getAuthUserPasswordUpdatedAtScore(user) {
  return getTimestampScore(user?.passwordUpdatedAt);
}

function parseAuthUsersForMerge(rawValue) {
  try {
    const parsed = JSON.parse(String(rawValue || '[]'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function mergeAuthUsersSnapshotByRecency(localRawValue, remoteRawValue) {
  const localUsers = parseAuthUsersForMerge(localRawValue);
  const remoteUsers = parseAuthUsersForMerge(remoteRawValue);
  const mergedById = new Map();

  remoteUsers.forEach((user) => {
    const id = String(user?.id ?? '');
    if (!id) return;
    mergedById.set(id, user);
  });

  localUsers.forEach((localUser) => {
    const id = String(localUser?.id ?? '');
    if (!id) return;
    const remoteUser = mergedById.get(id);
    if (!remoteUser) {
      mergedById.set(id, localUser);
      return;
    }

    // Prefer explicit profile/account update timestamps over password-only timestamps.
    const localPrimaryScore = getAuthUserPrimaryUpdatedAtScore(localUser);
    const remotePrimaryScore = getAuthUserPrimaryUpdatedAtScore(remoteUser);
    if (localPrimaryScore > 0 || remotePrimaryScore > 0) {
      if (localPrimaryScore >= remotePrimaryScore) {
        mergedById.set(id, localUser);
      }
      return;
    }

    const localScore = getAuthUserPasswordUpdatedAtScore(localUser);
    const remoteScore = getAuthUserPasswordUpdatedAtScore(remoteUser);
    if (localScore >= remoteScore) {
      mergedById.set(id, localUser);
    }
  });

  return JSON.stringify(Array.from(mergedById.values()));
}

function parseProfilePhotosForMerge(rawValue) {
  try {
    const parsed = JSON.parse(String(rawValue || '{}'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed;
  } catch {
    return {};
  }
}

function mergeProfilePhotosSnapshotByRecency(localPhotosRawValue, remotePhotosRawValue, localAuthUsersRawValue, remoteAuthUsersRawValue) {
  const localPhotos = parseProfilePhotosForMerge(localPhotosRawValue);
  const remotePhotos = parseProfilePhotosForMerge(remotePhotosRawValue);
  const localUsersById = new Map(parseAuthUsersForMerge(localAuthUsersRawValue).map((user) => [String(user?.id ?? ''), user]));
  const remoteUsersById = new Map(parseAuthUsersForMerge(remoteAuthUsersRawValue).map((user) => [String(user?.id ?? ''), user]));

  const mergedPhotos = { ...remotePhotos };
  const allIds = new Set([...Object.keys(localPhotos), ...Object.keys(remotePhotos)]);

  allIds.forEach((id) => {
    if (!id) return;
    const localPhoto = String(localPhotos[id] || '').trim();
    const remotePhoto = String(remotePhotos[id] || '').trim();
    if (localPhoto === remotePhoto) {
      if (localPhoto) {
        mergedPhotos[id] = localPhoto;
      } else {
        delete mergedPhotos[id];
      }
      return;
    }

    const localUser = localUsersById.get(id);
    const remoteUser = remoteUsersById.get(id);
    const localScore = getAuthUserPrimaryUpdatedAtScore(localUser);
    const remoteScore = getAuthUserPrimaryUpdatedAtScore(remoteUser);

    if (localScore > remoteScore) {
      if (localPhoto) {
        mergedPhotos[id] = localPhoto;
      } else {
        delete mergedPhotos[id];
      }
      return;
    }
    if (remoteScore > localScore) {
      if (remotePhoto) {
        mergedPhotos[id] = remotePhoto;
      } else {
        delete mergedPhotos[id];
      }
      return;
    }

    // Fallback when timestamps are equal or missing: prefer the side that still has photo data.
    if (localPhoto && !remotePhoto) {
      mergedPhotos[id] = localPhoto;
    } else if (!localPhoto && remotePhoto) {
      mergedPhotos[id] = remotePhoto;
    } else if (localPhoto && remotePhoto) {
      mergedPhotos[id] = localPhoto.length >= remotePhoto.length ? localPhoto : remotePhoto;
    } else {
      delete mergedPhotos[id];
    }
  });

  return JSON.stringify(mergedPhotos);
}

function normalizePasswordUpdatedAt(value) {
  const normalized = String(value || '').trim();
  if (!normalized) return defaultPasswordUpdatedAt;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return defaultPasswordUpdatedAt;
  return parsed.toISOString();
}

function isAgentPasswordExpired(user) {
  if (!isAgentLikeUser(user)) return false;
  const updatedAt = normalizePasswordUpdatedAt(user?.passwordUpdatedAt);
  const parsed = new Date(updatedAt);
  if (Number.isNaN(parsed.getTime())) return false;
  const expiresAt = new Date(parsed.getTime() + (agentPasswordMaxAgeDays * 24 * 60 * 60 * 1000));
  return Date.now() >= expiresAt.getTime();
}

function normalizeAppLoginUrl(url) {
  const trimmed = String(url || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    parsed.hash = '';
    parsed.search = '';
    if (!parsed.pathname || parsed.pathname.endsWith('/')) {
      parsed.pathname = `${parsed.pathname || '/'}index.html`.replace(/\/+/g, '/');
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

function loadConfiguredAppLoginUrl() {
  const fromWindow = normalizeAppLoginUrl(window.__SCHEDULER_APP_LOGIN_URL__);
  if (fromWindow) return fromWindow;
  return normalizeAppLoginUrl(localStorage.getItem(appLoginUrlKey));
}

function getBackendApiBase() {
  const fromWindow = normalizeBackendUrl(window.__SCHEDULER_API_URL__);
  if (fromWindow) return fromWindow;
  const fromLocalStorage = normalizeBackendUrl(localStorage.getItem(backendUrlKey));
  if (fromLocalStorage) return fromLocalStorage;
  const isLocalHost = ['localhost', '127.0.0.1'].includes(window.location.hostname);
  return isLocalHost ? 'http://localhost:8787/api' : defaultBackendApiBase;
}

const backendApiBase = getBackendApiBase();
let isApplyingRemoteSnapshot = false;
let lastRemoteSnapshotHash = '';
const pageMode = (() => {
  const queryMode = new URLSearchParams(window.location.search).get('view');
  if (queryMode === 'calendar') return 'calendar';
  if (queryMode === 'agents') return 'agents';
  if (queryMode === 'pending-requests' || queryMode === 'agent-requests' || queryMode === 'availability-pto-requests') return 'availability-pto-requests';
  if (queryMode === 'request-time-off') return 'request-time-off';
  if (queryMode === 'profile') return 'profile';
  if (queryMode === 'email-outbox') return 'email-outbox';
  if (queryMode === 'availability-requests') return 'availability-requests';
  if (queryMode === 'public-availability-request') return 'public-availability-request';
  if (queryMode === 'public-availability-view') return 'public-availability-view';
  if (queryMode === 'public-policies') return 'public-policies';
  if (queryMode === 'admin-options') return 'admin-options';
  if (queryMode === 'resources') return 'resources';
  if (queryMode === 'meeting-follow-ups') return 'meeting-follow-ups';
  if (queryMode === 'projects') return 'projects';
  if (queryMode === 'time-tracking-entries') return 'time-tracking-entries';
  if (queryMode === 'notifications') return 'notifications';
  if (queryMode === 'policies') return 'policies';
  const mode = document.body?.dataset?.page;
  if (mode === 'calendar') return 'calendar';
  if (mode === 'agents') return 'agents';
  if (mode === 'pending-requests' || mode === 'agent-requests' || mode === 'availability-pto-requests') return 'availability-pto-requests';
  if (mode === 'request-time-off') return 'request-time-off';
  if (mode === 'profile') return 'profile';
  if (mode === 'email-outbox') return 'email-outbox';
  if (mode === 'availability-requests') return 'availability-requests';
  if (mode === 'public-availability-request') return 'public-availability-request';
  if (mode === 'public-availability-view') return 'public-availability-view';
  if (mode === 'public-policies') return 'public-policies';
  if (mode === 'admin-options') return 'admin-options';
  if (mode === 'resources') return 'resources';
  if (mode === 'meeting-follow-ups') return 'meeting-follow-ups';
  if (mode === 'projects') return 'projects';
  if (mode === 'time-tracking-entries') return 'time-tracking-entries';
  if (mode === 'notifications') return 'notifications';
  if (mode === 'policies') return 'policies';
  return 'dashboard';
})();

const defaultState = {
  agents: [
    { id: 1, name: 'Maya', email: 'maya@scheduler.local', team: 'Patron Services Representative', department: 'Audience Services', role: '', location: 'In Person/ TP', payRate: 24, attendancePoints: 0, pronouns: '', shiftboardId: '', maxInOfficeShifts: null, maxShiftsPerWeek: null, availability: 'Available' },
    { id: 2, name: 'Luis', email: 'luis@scheduler.local', team: 'Patron Services Associate', department: 'Audience Services', role: '', location: 'Work From Home', payRate: 18, attendancePoints: 0, pronouns: '', shiftboardId: '', maxInOfficeShifts: null, maxShiftsPerWeek: null, availability: 'Available' },
    { id: 3, name: 'Nina', email: 'nina@scheduler.local', team: 'Patron Services Representative', department: 'Box Office', role: 'Booth Duty', location: '', payRate: 15, attendancePoints: 0, pronouns: '', shiftboardId: '', maxInOfficeShifts: null, maxShiftsPerWeek: null, availability: 'Unavailable' }
  ],
  templates: [
    { id: 1, name: 'Full Time 6pm', start: '09:10', end: '18:00', durationHours: 8.8 },
    { id: 2, name: 'Full Time 8pm', start: '09:40', end: '18:40', durationHours: 9 },
    { id: 3, name: 'Part Time AM', start: '09:40', end: '15:00', durationHours: 5.3 },
    { id: 4, name: 'Part Time PM 6pm', start: '13:00', end: '18:00', durationHours: 5 },
    { id: 5, name: 'Part Time PM 8m', start: '15:00', end: '20:00', durationHours: 5 },
    { id: 6, name: 'Full Time Weekend', start: '10:50', end: '20:00', durationHours: 9.2 },
    { id: 7, name: 'Part Time Weekend AM', start: '10:50', end: '16:00', durationHours: 5.2 },
    { id: 8, name: 'Part Time Weekend PM', start: '15:00', end: '20:00', durationHours: 5 }
  ],
  shifts: [
    { id: 1, day: 'Mon', date: '2026-09-14', agentId: 1, role: 'WFH', start: '08:00', end: '16:00', durationHours: 8, location: 'Academy of Music', status: shiftStatuses.draft },
    { id: 2, day: 'Wed', date: '2026-09-16', agentId: 2, role: 'WFH', start: '16:00', end: '22:00', durationHours: 6, location: 'Academy of Music', status: shiftStatuses.draft }
  ],
  swapRequests: [],
  availabilityRequests: [],
  holidays: [],
  dashboardMessageBoard: {
    text: '',
    selectedTeams: [],
    updatedAt: '',
    updatedBy: ''
  },
  policies: [],
  blackoutDates: [],
  teamCatalog: [...defaultTeamOptions],
  teamColors: {},
  teamDepartments: {},
  roleColors: {},
  agentLocationColors: {},
  roleDepartments: {},
  roleCatalog: [...roleOptions],
  locationCatalog: [...shiftLocationOptions],
  agentLocationCatalog: [...agentLocationOptions],
  agentLocationDepartments: {},
  locationDepartments: {},
  ui: {
    agentSearch: '',
    agentSort: 'name',
    agentRoleFilter: 'All',
    agentsCollapsed: false,
    availabilityRequestsCollapsed: false,
    swapAlertsCollapsed: false,
    agentScheduleView: 'week',
    agentScheduleDay: 'Mon',
    agentScheduleWeekReference: '',
    agentScheduleMonth: '',
    availabilityCalendarMonth: '',
    availabilityAllFrom: '',
    availabilityAllTo: '',
    availabilityAllAgentId: 'All',
    availabilityAllStatus: 'All',
    availabilityAllType: 'All',
    availabilityAllRequestsHidden: false,
    availabilitySwapFrom: '',
    availabilitySwapTo: '',
    availabilitySwapAgentId: 'All',
    availabilitySwapStatus: 'All',
    availabilitySwapRequestsHidden: false,
    availabilityDebugToolsVisible: false,
    availabilityDebugAgentId: '',
    swapRequestToAgentId: '',
    swapRequestToShiftId: '',
    accessMode: 'admin',
    currentAgentId: 1,
    calendar: {
      search: '',
      day: 'All',
      agentId: 'All',
      role: 'All',
      team: 'All',
      agentName: '',
      date: '',
      weekReference: '',
      location: 'All',
      addAvailabilityCollapsed: false
    }
  }
};

const defaultAuthUsers = [
  { id: 1001, username: 'admin', name: 'System Admin', jobTitle: 'Scheduling Administrator', department: 'Audience Services', email: 'jbintliff@ensembleartsphilly.org', phone: '215-555-0100', password: 'Admin123!', passwordUpdatedAt: defaultPasswordUpdatedAt, role: userRoles.admin },
  { id: 1002, username: 'maya', email: 'maya@scheduler.local', phone: '215-555-0101', password: 'Agent123!', passwordUpdatedAt: defaultPasswordUpdatedAt, role: userRoles.agent, agentId: 1 },
  { id: 1003, username: 'luis', email: 'luis@scheduler.local', phone: '215-555-0102', password: 'Agent123!', passwordUpdatedAt: defaultPasswordUpdatedAt, role: userRoles.agent, agentId: 2 },
  { id: 1004, username: 'nina', email: 'nina@scheduler.local', phone: '215-555-0103', password: 'Agent123!', passwordUpdatedAt: defaultPasswordUpdatedAt, role: userRoles.agent, agentId: 3 }
];

const state = loadState();
teamOptions = normalizeTeamCatalog(state.teamCatalog);
let authUsers = loadAuthUsers();
let currentSession = loadSession();
// While true, background/periodic render() calls must not replace the pre-session password recovery screens.
let isPasswordRecoveryFlowActive = false;
let draggedShiftId = null;
let copiedShiftTemplate = null;
let copiedScheduleTemplate = null;
let selectedCalendarShiftIds = new Set();
let selectedAgentIds = new Set();
let memoryAvailabilityInbox = [];
let memoryEmailOutbox = [];
let lastSuccessfulSyncAt = loadLastSuccessfulSyncAt();
let lastCalendarFeedSyncAt = loadLastCalendarFeedSyncAt();
const pendingSharedWriteKeys = new Set();
let backendSnapshotSyncTimer = null;
let isPushingLocalSnapshot = false;
let backendSnapshotWriteChain = Promise.resolve();
let adminManagerNotice = null;
let adminProfileNotice = null;
const attemptedResetTokenLookups = new Set();
let activePolicyPreviewBlobUrl = '';
let activePolicyPreviewRequestId = 0;
let docxPreviewLibraryPromise = null;
const defaultEmailDeliverySettings = {
  outgoingEnabled: true,
  enabled: false,
  provider: 'generic',
  webhookUrl: '',
  authToken: '',
  fromEmail: 'no-reply@scheduler.local',
  fromName: fixedEmailSenderName
};
let emailDeliverySettings = loadEmailDeliverySettings();
let availabilitySubmitFallbackBound = false;
const root = document.getElementById('root');

function normalizeOptionCatalog(values, fallbackValues = []) {
  const source = Array.isArray(values) ? values : [];
  const normalized = source
    .map((value) => String(value || '').trim())
    .filter(Boolean);
  const fallback = Array.isArray(fallbackValues)
    ? fallbackValues.map((value) => String(value || '').trim()).filter(Boolean)
    : [];
  return Array.from(new Set(normalized.length > 0 ? normalized : fallback));
}

function normalizeRoleCatalog(values) {
  return normalizeOptionCatalog(values, roleOptions).filter((role) => !['in-person', 'wfh'].includes(role.toLowerCase()));
}

function normalizeShiftAbsenceReason(value) {
  const normalized = String(value || '').trim().toLowerCase();
  return shiftAbsenceReasonOptions.includes(normalized) ? normalized : '';
}

function normalizeUserRole(value) {
  const normalized = String(value || '').trim().toLowerCase();
  if (normalized === userRoles.admin) return userRoles.admin;
  if (normalized === userRoles.adminAssistant || normalized === 'admin assistant') return userRoles.adminAssistant;
  if (normalized === userRoles.adminAssistantProfiles || normalized === 'admin assistant profiles') return userRoles.adminAssistantProfiles;
  if (normalized === userRoles.teamLead || normalized === 'absence-manager') return userRoles.teamLead;
  return userRoles.agent;
}

function isAdminUser(user) {
  return normalizeUserRole(user?.role) === userRoles.admin;
}

function isAdminAssistantUser(user) {
  return normalizeUserRole(user?.role) === userRoles.adminAssistant;
}

function isAdminAssistantProfilesUser(user) {
  return normalizeUserRole(user?.role) === userRoles.adminAssistantProfiles;
}

function canManageAvailability(user) {
  return isAdminUser(user) || isAdminAssistantUser(user) || isAdminAssistantProfilesUser(user);
}

function isAgentUser(user) {
  return normalizeUserRole(user?.role) === userRoles.agent;
}

function isTeamLeadUser(user) {
  return normalizeUserRole(user?.role) === userRoles.teamLead;
}

function isAgentLikeUser(user) {
  return isAgentUser(user) || isTeamLeadUser(user);
}

function canMarkShiftAbsences(user) {
  return isAdminUser(user) || isTeamLeadUser(user);
}

function canManageSchedule(user) {
  return isAdminUser(user) || isAdminAssistantUser(user) || isAdminAssistantProfilesUser(user);
}

function normalizeLocationCatalog(values) {
  return normalizeOptionCatalog(values, shiftLocationOptions);
}

function getRoleCatalog() {
  return normalizeRoleCatalog(state?.roleCatalog);
}

function getTeamDepartment(teamName) {
  const key = String(teamName || '').trim().toLowerCase();
  if (!key) return '';
  return normalizeDepartment(state.teamDepartments?.[key]);
}

function setTeamDepartment(teamName, department) {
  const key = String(teamName || '').trim().toLowerCase();
  if (!key) return;
  state.teamDepartments = { ...(state.teamDepartments || {}), [key]: normalizeDepartment(department) };
}

function removeTeamDepartment(teamName) {
  const key = String(teamName || '').trim().toLowerCase();
  if (!key || !state.teamDepartments || !(key in state.teamDepartments)) return;
  const nextTeamDepartments = { ...state.teamDepartments };
  delete nextTeamDepartments[key];
  state.teamDepartments = nextTeamDepartments;
}

function getRoleDepartment(roleName) {
  const key = String(roleName || '').trim().toLowerCase();
  if (!key) return '';
  return normalizeDepartment(state.roleDepartments?.[key]);
}

function setRoleDepartment(roleName, department) {
  const key = String(roleName || '').trim().toLowerCase();
  if (!key) return;
  state.roleDepartments = { ...(state.roleDepartments || {}), [key]: normalizeDepartment(department) };
}

function removeRoleDepartment(roleName) {
  const key = String(roleName || '').trim().toLowerCase();
  if (!key || !state.roleDepartments || !(key in state.roleDepartments)) return;
  const nextRoleDepartments = { ...state.roleDepartments };
  delete nextRoleDepartments[key];
  state.roleDepartments = nextRoleDepartments;
}

function getRoleCatalogForScope(departmentScope) {
  if (departmentScope === 'Box Office') {
    return getRoleCatalog().filter((role) => getRoleDepartment(role) === 'Box Office');
  }
  return getRoleCatalog().filter((role) => isDateEntryInDepartmentScope(getRoleDepartment(role), departmentScope));
}

function isRoleInDepartmentScope(role, departmentScope = getCurrentUserDepartmentScope()) {
  if (!departmentScope) return true;
  const roleDepartment = getRoleDepartment(role);
  return departmentScope === 'Box Office'
    ? roleDepartment === 'Box Office'
    : isDateEntryInDepartmentScope(roleDepartment, departmentScope);
}

function bulkAssignUnassignedRolesToDepartment(department) {
  const nextDepartment = normalizeDepartment(department);
  if (!nextDepartment) return;
  getRoleCatalog().forEach((role) => {
    if (!getRoleDepartment(role)) {
      setRoleDepartment(role, nextDepartment);
    }
  });
}

function getPrimaryRole() {
  return getRoleCatalog()[0] || roleOptions[0];
}

function getLocationCatalog() {
  return normalizeLocationCatalog(state?.locationCatalog);
}

function getAgentLocationCatalog() {
  return normalizeOptionCatalog(state?.agentLocationCatalog, agentLocationOptions);
}

function getAgentLocationDepartment(location) {
  const key = String(location || '').trim().toLowerCase();
  if (!key) return '';
  return normalizeDepartment(state?.agentLocationDepartments?.[key]);
}

function setAgentLocationDepartment(location, department) {
  const key = String(location || '').trim().toLowerCase();
  if (!key) return;
  state.agentLocationDepartments = { ...(state.agentLocationDepartments || {}), [key]: normalizeDepartment(department) };
}

function removeAgentLocationDepartment(location) {
  const key = String(location || '').trim().toLowerCase();
  if (!key || !state.agentLocationDepartments || !(key in state.agentLocationDepartments)) return;
  const nextDepartments = { ...state.agentLocationDepartments };
  delete nextDepartments[key];
  state.agentLocationDepartments = nextDepartments;
}

function getLocationDepartment(location) {
  const key = String(location || '').trim().toLowerCase();
  if (!key) return '';
  return normalizeDepartment(state?.locationDepartments?.[key]);
}

function getLocationCatalogForScope(departmentScope = getCurrentUserDepartmentScope()) {
  return getLocationCatalog();
}

function setLocationDepartment(location, department) {
  const key = String(location || '').trim().toLowerCase();
  if (!key) return;
  const nextDepartments = { ...(state.locationDepartments || {}) };
  const normalizedDepartment = normalizeDepartment(department);
  if (normalizedDepartment) {
    nextDepartments[key] = normalizedDepartment;
  } else {
    delete nextDepartments[key];
  }
  state.locationDepartments = nextDepartments;
}

function isTemplateActive(template) {
  return template?.active !== false;
}

function getDefaultUiState() {
  return {
    agentSearch: '',
    agentSort: 'name',
    agentRoleFilter: 'All',
    agentsCollapsed: false,
    availabilityRequestsCollapsed: false,
    swapAlertsCollapsed: false,
    agentScheduleView: 'week',
    agentScheduleDay: 'Mon',
    agentScheduleWeekReference: '',
    agentScheduleMonth: '',
    availabilityCalendarMonth: '',
    availabilityAllFrom: '',
    availabilityAllTo: '',
    availabilityAllAgentId: 'All',
    availabilityAllStatus: 'All',
    availabilityAllType: 'All',
    availabilityAllRequestsHidden: false,
    availabilitySwapFrom: '',
    availabilitySwapTo: '',
    availabilitySwapAgentId: 'All',
    availabilitySwapStatus: 'All',
    availabilitySwapRequestsHidden: false,
    availabilityDebugToolsVisible: false,
    availabilityDebugAgentId: '',
    dashboardMessageTimelineCollapsed: false,
    adminOptionsCollapsedPanels: {},
    collapsedManagerCards: {},
    accessMode: 'admin',
    currentAgentId: defaultState.agents[0]?.id ?? null,
    calendar: {
      search: '',
      day: 'All',
      agentId: 'All',
      role: 'All',
      agentName: '',
      date: '',
      weekReference: '',
      location: 'All',
      addAvailabilityCollapsed: false
    }
  };
}

function normalizeUiState(source) {
  const defaults = getDefaultUiState();
  const sourceAdminOptionsCollapsedPanels = source?.adminOptionsCollapsedPanels;
  const normalizedAdminOptionsCollapsedPanels = (!sourceAdminOptionsCollapsedPanels || typeof sourceAdminOptionsCollapsedPanels !== 'object' || Array.isArray(sourceAdminOptionsCollapsedPanels))
    ? {}
    : Object.fromEntries(
        Object.entries(sourceAdminOptionsCollapsedPanels)
          .map(([key, value]) => [String(key || '').trim(), Boolean(value)])
          .filter(([key]) => Boolean(key))
      );
  const sourceCollapsedManagerCards = source?.collapsedManagerCards;
  const normalizedCollapsedManagerCards = (!sourceCollapsedManagerCards || typeof sourceCollapsedManagerCards !== 'object' || Array.isArray(sourceCollapsedManagerCards))
    ? {}
    : Object.fromEntries(
        Object.entries(sourceCollapsedManagerCards)
          .map(([key, value]) => [String(key || '').trim(), Boolean(value)])
          .filter(([key]) => Boolean(key))
      );
  return {
    agentSearch: source?.agentSearch || defaults.agentSearch,
    agentSort: source?.agentSort || defaults.agentSort,
    agentRoleFilter: source?.agentRoleFilter || defaults.agentRoleFilter,
    agentsCollapsed: Boolean(source?.agentsCollapsed),
    availabilityRequestsCollapsed: Boolean(source?.availabilityRequestsCollapsed),
    swapAlertsCollapsed: Boolean(source?.swapAlertsCollapsed),
    agentScheduleView: source?.agentScheduleView || defaults.agentScheduleView,
    agentScheduleDay: source?.agentScheduleDay || defaults.agentScheduleDay,
    agentScheduleWeekReference: source?.agentScheduleWeekReference || defaults.agentScheduleWeekReference,
    agentScheduleMonth: source?.agentScheduleMonth || defaults.agentScheduleMonth,
    availabilityCalendarMonth: source?.availabilityCalendarMonth || defaults.availabilityCalendarMonth,
    availabilityAllFrom: source?.availabilityAllFrom || defaults.availabilityAllFrom,
    availabilityAllTo: source?.availabilityAllTo || defaults.availabilityAllTo,
    availabilityAllAgentId: source?.availabilityAllAgentId || defaults.availabilityAllAgentId,
    availabilityAllStatus: source?.availabilityAllStatus || defaults.availabilityAllStatus,
    availabilityAllType: source?.availabilityAllType || defaults.availabilityAllType,
    availabilityAllRequestsHidden: Boolean(source?.availabilityAllRequestsHidden),
    availabilitySwapFrom: source?.availabilitySwapFrom || defaults.availabilitySwapFrom,
    availabilitySwapTo: source?.availabilitySwapTo || defaults.availabilitySwapTo,
    availabilitySwapAgentId: source?.availabilitySwapAgentId || defaults.availabilitySwapAgentId,
    availabilitySwapStatus: source?.availabilitySwapStatus || defaults.availabilitySwapStatus,
    availabilitySwapRequestsHidden: Boolean(source?.availabilitySwapRequestsHidden),
    availabilityDebugToolsVisible: Boolean(source?.availabilityDebugToolsVisible),
    availabilityDebugAgentId: source?.availabilityDebugAgentId || defaults.availabilityDebugAgentId,
    dashboardMessageTimelineCollapsed: Boolean(source?.dashboardMessageTimelineCollapsed),
    adminOptionsCollapsedPanels: normalizedAdminOptionsCollapsedPanels,
    collapsedManagerCards: normalizedCollapsedManagerCards,
    swapRequestToAgentId: source?.swapRequestToAgentId || defaults.swapRequestToAgentId,
    swapRequestToShiftId: source?.swapRequestToShiftId || defaults.swapRequestToShiftId,
    accessMode: source?.accessMode || defaults.accessMode,
    currentAgentId: source?.currentAgentId ?? defaults.currentAgentId,
    calendar: {
      search: source?.calendar?.search || defaults.calendar.search,
      day: source?.calendar?.day || defaults.calendar.day,
      agentId: source?.calendar?.agentId || defaults.calendar.agentId,
      role: source?.calendar?.role || defaults.calendar.role,
      team: source?.calendar?.team || defaults.calendar.team,
      agentName: source?.calendar?.agentName || defaults.calendar.agentName,
      date: source?.calendar?.date || defaults.calendar.date,
      weekReference: source?.calendar?.weekReference || defaults.calendar.weekReference,
      location: source?.calendar?.location || defaults.calendar.location,
      addAvailabilityCollapsed: Boolean(source?.calendar?.addAvailabilityCollapsed)
    }
  };
}

function loadUiState(legacyUi) {
  let localUi = null;
  try {
    const saved = localStorage.getItem(uiStateKey);
    if (saved) {
      localUi = JSON.parse(saved);
    }
  } catch {
    localUi = null;
  }
  return normalizeUiState(localUi || legacyUi || {});
}

function saveUiState() {
  try {
    localStorage.setItem(uiStateKey, JSON.stringify(normalizeUiState(state.ui)));
  } catch {
    // UI persistence is local-only and non-critical.
  }
}

function loadLastSuccessfulSyncAt() {
  try {
    const saved = localStorage.getItem(syncStatusKey);
    if (!saved) return '';
    const parsed = JSON.parse(saved);
    const at = String(parsed?.at || '');
    return at ? at : '';
  } catch {
    return '';
  }
}

function markSyncSuccess() {
  const nowIso = new Date().toISOString();
  lastSuccessfulSyncAt = nowIso;
  lastCalendarFeedSyncAt = nowIso;
  try {
    localStorage.setItem(syncStatusKey, JSON.stringify({ at: nowIso }));
    localStorage.setItem(calendarFeedSyncStatusKey, JSON.stringify({ at: nowIso }));
  } catch {
    // Ignore storage write errors for sync metadata.
  }
  const statusElement = document.getElementById('calendar-sync-status');
  if (statusElement) {
    statusElement.textContent = getCalendarFeedSyncStatusText();
  }
}

function loadLastCalendarFeedSyncAt() {
  try {
    const saved = localStorage.getItem(calendarFeedSyncStatusKey);
    if (!saved) return '';
    const parsed = JSON.parse(saved);
    const at = String(parsed?.at || '');
    return at ? at : '';
  } catch {
    return '';
  }
}

function markCalendarFeedSyncSuccess() {
  const nowIso = new Date().toISOString();
  lastCalendarFeedSyncAt = nowIso;
  try {
    localStorage.setItem(calendarFeedSyncStatusKey, JSON.stringify({ at: nowIso }));
  } catch {
    // Ignore storage write errors for sync metadata.
  }
  const statusElement = document.getElementById('calendar-sync-status');
  if (statusElement) {
    statusElement.textContent = getCalendarFeedSyncStatusText();
  }
}

function getLastSyncStatusText() {
  if (!backendApiBase) {
    return 'Sync status: Local-only mode (no shared backend configured).';
  }
  if (!lastSuccessfulSyncAt) {
    return 'Last synced: Waiting for first successful backend sync.';
  }
  const syncDate = new Date(lastSuccessfulSyncAt);
  if (Number.isNaN(syncDate.getTime())) {
    return 'Last synced: Waiting for first successful backend sync.';
  }
  return `Last synced: ${formatEasternDateTime(syncDate)} ET`;
}

function getCalendarFeedSyncStatusText() {
  if (!backendApiBase) {
    return 'Schedule sync: Local-only mode (no shared backend configured).';
  }
  if (localStorage.getItem(pendingStateSnapshotSyncKey) === '1') {
    return 'Schedule sync: Changes saved on this device; shared sync is pending.';
  }
  const syncTimestamp = lastCalendarFeedSyncAt || lastSuccessfulSyncAt;
  if (!syncTimestamp) {
    return 'Schedule sync: Waiting for first successful backend sync.';
  }
  const syncDate = new Date(syncTimestamp);
  if (Number.isNaN(syncDate.getTime())) {
    return 'Schedule sync: Waiting for first successful backend sync.';
  }
  return `Schedule sync: ${formatEasternDateTime(syncDate)} ET`;
}

function clearPendingStateSnapshotSyncIfCurrent(snapshotValue) {
  try {
    if (typeof snapshotValue === 'string' && localStorage.getItem(storageKey) === snapshotValue) {
      localStorage.removeItem(pendingStateSnapshotSyncKey);
      const statusElement = document.getElementById('calendar-sync-status');
      if (statusElement) statusElement.textContent = 'Schedule sync: Changes saved to the shared backend.';
    }
  } catch {
    // Keep the pending marker if local storage is unavailable.
  }
}

// The availability request caches duplicate data already held in the main state and on the server.
// When browser storage is full they are dropped so the agent/schedule state can still be saved.
function evictAuxiliaryAvailabilityCaches() {
  skipAuxiliaryAvailabilityCaches = true;
  auxiliaryAvailabilityKeys.forEach((key) => {
    try {
      localStorage.removeItem(key);
    } catch {
      // Nothing else to free if removal fails.
    }
  });
}

function safeSetLocalStorage(key, value) {
  if (skipAuxiliaryAvailabilityCaches && auxiliaryAvailabilityKeys.includes(key)) {
    return false;
  }
  try {
    if (key === projectTimeEntriesKey && !isApplyingRemoteSnapshot) {
      localStorage.setItem(pendingProjectTimeSyncKey, '1');
      setProjectSyncStatus('Time entries saved on this device; waiting for backend confirmation.');
    }
    try {
      localStorage.setItem(key, value);
    } catch (error) {
      if (key !== storageKey && key !== authUsersKey) throw error;
      evictAuxiliaryAvailabilityCaches();
      localStorage.setItem(key, value);
    }
    if (key === storageKey) {
      try {
        localStorage.setItem(pendingStateSnapshotSyncKey, '1');
      } catch {
        // The state snapshot can still sync even if the marker cannot be stored.
      }
    }
    if (!isApplyingRemoteSnapshot && sharedStorageKeys.includes(key)) {
      pendingSharedWriteKeys.add(key);
      const waitForSnapshotSync = key === storageKey || key === authUsersKey;
      void pushSharedKeyToBackend(key, value).then((didPush) => {
        if (didPush && key === storageKey && localStorage.getItem(key) === value) {
          pendingSharedWriteKeys.delete(key);
          clearPendingStateSnapshotSyncIfCurrent(value);
        } else if (didPush && !waitForSnapshotSync && localStorage.getItem(key) === value) {
          pendingSharedWriteKeys.delete(key);
        }
      });
    }
    return true;
  } catch {
    return false;
  }
}

async function syncSharedSnapshotToBackend() {
  if (!backendApiBase) return false;
  if (getLocalAgentCount() === 0 || !localStorage.getItem(storageKey)) return false;
  try {
    const store = {};
    sharedStorageKeys.forEach((key) => {
      const value = localStorage.getItem(key);
      if (value !== null) {
        store[key] = value;
      }
    });
    const response = await requestBackend('/snapshot', {
      method: 'PUT',
      body: JSON.stringify({ store })
    });
    const didSync = Boolean(response);
    if (didSync) {
      Array.from(pendingSharedWriteKeys).forEach((key) => {
        if (key !== projectTimeEntriesKey) pendingSharedWriteKeys.delete(key);
      });
      markSyncSuccess();
    }
    return didSync;
  } catch {
    return false;
  }
}

async function requestBackend(path, options = {}) {
  if (!backendApiBase) return null;
  try {
    const method = String(options.method || 'GET').trim().toUpperCase() || 'GET';
    const nextHeaders = {
      ...(options.headers || {})
    };
    const hasBody = options.body !== undefined && options.body !== null;
    const hasContentTypeHeader = Object.keys(nextHeaders).some((headerName) => headerName.toLowerCase() === 'content-type');
    if (hasBody && method !== 'GET' && method !== 'HEAD' && !hasContentTypeHeader) {
      nextHeaders['Content-Type'] = 'application/json';
    }

    const response = await fetch(`${backendApiBase}${path}`, {
      ...options,
      method,
      headers: nextHeaders
    });
    if (!response.ok) return null;
    return response;
  } catch {
    return null;
  }
}

async function uploadPolicyFileToBackend(policyId, mimeType, bytes) {
  if (!backendApiBase || !(bytes instanceof Uint8Array) || bytes.length === 0) return false;
  const response = await requestBackend(`/policy-files/${encodeURIComponent(String(policyId || ''))}`, {
    method: 'PUT',
    body: JSON.stringify({
      mimeType: String(mimeType || 'application/octet-stream').trim() || 'application/octet-stream',
      contentBase64: bytesToBase64(bytes)
    })
  });
  const didSync = Boolean(response);
  if (didSync) {
    markSyncSuccess();
  }
  return didSync;
}

async function fetchPolicyFileFromBackend(policyId) {
  if (!backendApiBase) return null;
  const response = await requestBackend(`/policy-files/${encodeURIComponent(String(policyId || ''))}`);
  if (!response) return null;
  try {
    const payload = await response.json();
    const bytes = base64ToBytes(payload?.contentBase64);
    if (!bytes || bytes.length === 0) return null;
    return {
      mimeType: String(payload?.mimeType || 'application/octet-stream').trim() || 'application/octet-stream',
      bytes
    };
  } catch {
    return null;
  }
}

async function deletePolicyFileFromBackend(policyId) {
  if (!backendApiBase) return true;
  const response = await requestBackend(`/policy-files/${encodeURIComponent(String(policyId || ''))}`, {
    method: 'DELETE'
  });
  const didDelete = Boolean(response);
  if (didDelete) {
    markSyncSuccess();
  }
  return didDelete;
}

async function performSharedKeyPush(key, rawValue) {
  if (!backendApiBase) return false;
  if (key === storageKey) {
    try {
      const parsedState = JSON.parse(String(rawValue || '{}'));
      if (!Array.isArray(parsedState.agents) || parsedState.agents.length === 0) {
        return false;
      }
    } catch {
      return false;
    }
  }
  if (key === authUsersKey) {
    try {
      const parsedUsers = JSON.parse(String(rawValue || '[]'));
      if (!Array.isArray(parsedUsers) || parsedUsers.length === 0) {
        return false;
      }
    } catch {
      return false;
    }
  }
  const previousWrite = sharedKeyWriteQueues.get(key) || Promise.resolve();
  const nextWrite = previousWrite.catch(() => {}).then(async () => {
    try {
      const isProjectTimeWrite = key === projectTimeEntriesKey;
      const requestBody = JSON.stringify(isProjectTimeWrite
        ? { entries: getProjectTimeEntries(rawValue) }
        : { value: rawValue });
      const canUseKeepalive = new Blob([requestBody]).size <= 60 * 1024;
      const response = await requestBackend(isProjectTimeWrite ? '/project-time-entries' : `/store/${encodeURIComponent(key)}`, {
        method: 'PUT',
        keepalive: canUseKeepalive,
        body: requestBody
      });
      const ok = Boolean(response);
      if (key === projectTimeEntriesKey) {
        if (!ok) {
          setProjectSyncStatus('Time entries are saved only on this device. Backend sync failed; admins may not see them. Retry sync or ask an admin to check the backend deployment.', true);
          return false;
        }
        return await confirmProjectTimeSync(rawValue);
      }
      if (ok) {
        markSyncSuccess();
      }
      return ok;
    } catch (error) {
      if (key === projectTimeEntriesKey) {
        console.error('Unable to sync project time entries.', error);
        setProjectSyncStatus('Unable to confirm time entries on the backend. Local entries are retained; retry sync.', true);
      }
      return false;
    }
  });
  sharedKeyWriteQueues.set(key, nextWrite);
  try {
    return await nextWrite;
  } finally {
    if (sharedKeyWriteQueues.get(key) === nextWrite) {
      sharedKeyWriteQueues.delete(key);
    }
  }
}

function enqueueBackendWrite(writeOperation) {
  const nextWrite = backendSnapshotWriteChain.then(writeOperation);
  backendSnapshotWriteChain = nextWrite.catch(() => false);
  return nextWrite;
}

function pushSharedKeyToBackend(key, rawValue) {
  return enqueueBackendWrite(() => performSharedKeyPush(key, rawValue));
}

async function fetchBackendSnapshot() {
  const response = await requestBackend('/snapshot');
  if (!response) {
    if (pageMode === 'projects' || pageMode === 'time-tracking-entries' || pageMode === 'notifications') {
      setProjectSyncStatus('Cannot reach the time tracking backend. Entries shown may be out of date; local entries are retained. Retry sync.', true);
    }
    return null;
  }
  const payload = await response.json();
  const store = payload?.store && typeof payload.store === 'object' ? payload.store : null;
  if (store && (pageMode === 'projects' || pageMode === 'time-tracking-entries' || pageMode === 'notifications')) {
    const entries = await fetchProjectTimeEntriesFromBackend();
    if (entries === null && pageMode !== 'notifications') return null;
    if (entries !== null) store[projectTimeEntriesKey] = JSON.stringify(entries);
  }
  return store;
}

async function performLocalSnapshotPush() {
  if (!backendApiBase) return false;
  if (getLocalAgentCount() === 0) return false;
  const store = {};
  sharedStorageKeys.forEach((key) => {
    const value = localStorage.getItem(key);
    if (value !== null) {
      store[key] = value;
    }
  });
  const requestBody = JSON.stringify({ store });
  const canUseKeepalive = new Blob([requestBody]).size <= 60 * 1024;
  const response = await requestBackend('/snapshot', {
    method: 'PUT',
    keepalive: canUseKeepalive,
    body: requestBody
  });
  const didSync = Boolean(response);
  if (didSync) {
    Array.from(pendingSharedWriteKeys).forEach((key) => {
      if (key !== projectTimeEntriesKey && localStorage.getItem(key) === store[key]) {
        pendingSharedWriteKeys.delete(key);
      }
    });
    clearPendingStateSnapshotSyncIfCurrent(store[storageKey]);
  }
  return didSync;
}

function pushLocalSnapshotToBackend() {
  return enqueueBackendWrite(() => performLocalSnapshotPush());
}

async function flushLocalSnapshotSync() {
  if (!backendApiBase || isApplyingRemoteSnapshot || isPushingLocalSnapshot) {
    return false;
  }
  isPushingLocalSnapshot = true;
  try {
    const didSync = await pushLocalSnapshotToBackend();
    if (didSync) {
      markSyncSuccess();
      markCalendarFeedSyncSuccess();
    }
    return didSync;
  } finally {
    isPushingLocalSnapshot = false;
  }
}

function queueImmediateBackendSnapshotSync() {
  if (!backendApiBase || isApplyingRemoteSnapshot) {
    return;
  }
  if (backendSnapshotSyncTimer) {
    window.clearTimeout(backendSnapshotSyncTimer);
  }
  // Short debounce so the flush is in-flight (and keepalive-protected) before a nav-link click can abort it.
  backendSnapshotSyncTimer = window.setTimeout(() => {
    backendSnapshotSyncTimer = null;
    void flushLocalSnapshotSync();
  }, 30);
}

function flushPendingBackendWritesOnUnload() {
  if (!backendApiBase || pendingSharedWriteKeys.size === 0) return;
  pendingSharedWriteKeys.forEach((key) => {
    const value = localStorage.getItem(key);
    if (value === null) return;
    void pushSharedKeyToBackend(key, value);
  });
}

function mergeRemoteSnapshotWithPendingLocal(remoteStore) {
  if (!remoteStore || typeof remoteStore !== 'object') {
    return { store: remoteStore, preservedLocalKeys: [] };
  }
  const mergedStore = { ...remoteStore };
  const preservedLocalKeys = [];

  const localProjectEntries = localStorage.getItem(projectTimeEntriesKey);
  const remoteProjectEntries = remoteStore[projectTimeEntriesKey];
  if (localProjectEntries !== null && localProjectEntries !== remoteProjectEntries) {
    try {
      const mergedEntries = mergeProjectTimeEntries(remoteProjectEntries, localProjectEntries);
      mergedStore[projectTimeEntriesKey] = mergedEntries;
      if (mergedEntries !== remoteProjectEntries) {
        preservedLocalKeys.push(projectTimeEntriesKey);
        pendingSharedWriteKeys.add(projectTimeEntriesKey);
      }
    } catch (error) {
      console.error('Unable to merge project time entries. Keeping the local copy unchanged.', error);
      delete mergedStore[projectTimeEntriesKey];
    }
  }

  // Auth users are critical for profile persistence; keep the most recently updated version per account.
  const localAuthUsers = localStorage.getItem(authUsersKey);
  const remoteAuthUsers = typeof remoteStore[authUsersKey] === 'string' ? remoteStore[authUsersKey] : null;
  if (localAuthUsers !== null && remoteAuthUsers !== null && localAuthUsers !== remoteAuthUsers) {
    mergedStore[authUsersKey] = mergeAuthUsersSnapshotByRecency(localAuthUsers, remoteAuthUsers);
  }

  // Profile photos are stored separately from auth users; merge by account recency to avoid stale snapshot overwrites.
  const localProfilePhotos = localStorage.getItem(profilePhotosKey);
  const remoteProfilePhotos = typeof remoteStore[profilePhotosKey] === 'string' ? remoteStore[profilePhotosKey] : null;
  const effectiveLocalAuthUsers = localAuthUsers;
  const effectiveRemoteAuthUsers = remoteAuthUsers;
  if (localProfilePhotos !== null && remoteProfilePhotos !== null && localProfilePhotos !== remoteProfilePhotos) {
    mergedStore[profilePhotosKey] = mergeProfilePhotosSnapshotByRecency(
      localProfilePhotos,
      remoteProfilePhotos,
      effectiveLocalAuthUsers,
      effectiveRemoteAuthUsers
    );
  }

  if (localStorage.getItem(pendingStateSnapshotSyncKey) === '1' && localStorage.getItem(storageKey) !== null) {
    pendingSharedWriteKeys.add(storageKey);
  }

  pendingSharedWriteKeys.forEach((key) => {
    if (key === projectTimeEntriesKey) return;
    const localValue = localStorage.getItem(key);
    const remoteValue = typeof remoteStore[key] === 'string' ? remoteStore[key] : null;
    const hasPendingLocalState = key === storageKey && localStorage.getItem(pendingStateSnapshotSyncKey) === '1';
    if (localValue !== null && (localValue !== remoteValue || hasPendingLocalState)) {
      if (key === storageKey) {
        try {
          const localState = JSON.parse(localValue || '{}');
          const remoteState = JSON.parse(remoteValue || '{}');
          const localAgentCount = Array.isArray(localState.agents) ? localState.agents.length : 0;
          const remoteAgentCount = Array.isArray(remoteState.agents) ? remoteState.agents.length : 0;
          if (localAgentCount === 0 && remoteAgentCount > 0) {
            mergedStore[key] = JSON.stringify({
              ...remoteState,
              ...localState,
              agents: remoteState.agents
            });
            preservedLocalKeys.push(key);
            return;
          }
        } catch {
          // Fall through to the normal pending-write handling.
        }
      }
      mergedStore[key] = localValue;
      preservedLocalKeys.push(key);
    }
  });
  return { store: mergedStore, preservedLocalKeys };
}

function getSnapshotHash(store) {
  try {
    return JSON.stringify(store || {});
  } catch {
    return '';
  }
}

function applyRemoteSnapshot(store) {
  if (!store || typeof store !== 'object') return;
  isApplyingRemoteSnapshot = true;
  try {
    sharedStorageKeys.forEach((key) => {
      if (!Object.prototype.hasOwnProperty.call(store, key)) return;
      const value = store[key];
      if (typeof value === 'string') {
        if (skipAuxiliaryAvailabilityCaches && auxiliaryAvailabilityKeys.includes(key)) return;
        try {
          localStorage.setItem(key, value);
        } catch {
          if (key !== storageKey && key !== authUsersKey) return;
          evictAuxiliaryAvailabilityCaches();
          try {
            localStorage.setItem(key, value);
          } catch {
            console.warn('Unable to store the shared snapshot locally.');
          }
        }
      }
    });
  } finally {
    isApplyingRemoteSnapshot = false;
  }
}

function getLocalAgentCount() {
  try {
    const parsedState = JSON.parse(localStorage.getItem(storageKey) || '{}');
    return Array.isArray(parsedState.agents) ? parsedState.agents.length : 0;
  } catch {
    return 0;
  }
}

async function initializeBackendSync() {
  if (!backendApiBase) return;
  const remoteStore = await fetchBackendSnapshot();
  if (!remoteStore) return;

  const hasRemoteData = sharedStorageKeys.some((key) => typeof remoteStore[key] === 'string' && remoteStore[key].length > 0);
  const hasLocalData = sharedStorageKeys.some((key) => {
    const value = localStorage.getItem(key);
    return value !== null && value.length > 0;
  });

  if (hasRemoteData) {
    const mergeResult = mergeRemoteSnapshotWithPendingLocal(remoteStore);
    applyRemoteSnapshot(mergeResult.store);
    lastRemoteSnapshotHash = getSnapshotHash(remoteStore);
    markSyncSuccess();
    syncFromStorage();
    if (mergeResult.preservedLocalKeys.length > 0) {
      const pushed = await pushLocalSnapshotToBackend();
      if (pushed) {
        markSyncSuccess();
      }
    }
  } else if (hasLocalData && getLocalAgentCount() > 0) {
    const pushed = await pushLocalSnapshotToBackend();
    if (pushed) {
      markSyncSuccess();
    }
  }
}

async function pollBackendSync() {
  if (localStorage.getItem(pendingProjectTimeSyncKey) === '1') {
    pendingSharedWriteKeys.add(projectTimeEntriesKey);
  }
  if (!backendApiBase || document.hidden || isPushingLocalSnapshot || isSharedEditInProgress()) return;
  const remoteStore = await fetchBackendSnapshot();
  if (!remoteStore || isSharedEditInProgress()) {
    if (localStorage.getItem(pendingStateSnapshotSyncKey) === '1') {
      void flushLocalSnapshotSync();
    }
    return;
  }
  const nextHash = getSnapshotHash(remoteStore);
  if (!nextHash) return;
  if (nextHash === lastRemoteSnapshotHash) {
    if (pendingSharedWriteKeys.has(projectTimeEntriesKey)) {
      const value = localStorage.getItem(projectTimeEntriesKey);
      if (value !== null && await pushSharedKeyToBackend(projectTimeEntriesKey, value)
        && localStorage.getItem(projectTimeEntriesKey) === value) {
        pendingSharedWriteKeys.delete(projectTimeEntriesKey);
      }
    }
    if (localStorage.getItem(pendingStateSnapshotSyncKey) === '1') {
      await flushLocalSnapshotSync();
    }
    return;
  }
  lastRemoteSnapshotHash = nextHash;
  const mergeResult = mergeRemoteSnapshotWithPendingLocal(remoteStore);
  applyRemoteSnapshot(mergeResult.store);
  markSyncSuccess();
  if (mergeResult.preservedLocalKeys.length > 0) {
    const pushed = await pushLocalSnapshotToBackend();
    if (pushed) {
      markSyncSuccess();
    }
  }
  syncFromStorage();
  render();
}

function isCalendarEditInProgress() {
  if (pageMode !== 'calendar') return false;
  const activeElement = document.activeElement;
  return Boolean(
    document.querySelector('.calendar-view form[data-unsaved-edits="true"], #shift-edit-modal-overlay, #bulk-shift-edit-modal-overlay, #shift-absence-modal-overlay')
    || (activeElement?.matches('input, select, textarea') && activeElement.closest('.calendar-view'))
  );
}

function isSharedEditInProgress() {
  if (pageMode === 'agents' && (
    selectedAgentIds.size > 0
    || document.getElementById('agent-edit-modal-overlay')
    || document.getElementById('add-agent-modal-overlay')
    || document.getElementById('bulk-agent-edit-form')?.matches(':focus-within')
  )) {
    return true;
  }
  return isCalendarEditInProgress();
}

if (loadAvailabilityRequestsFromStorage().length === 0 && Array.isArray(state.availabilityRequests) && state.availabilityRequests.length > 0) {
  safeSetLocalStorage(availabilityRequestsKey, JSON.stringify(mergeAvailabilityRequests(state.availabilityRequests)));
}

function syncFromStorage() {
  const latestState = loadState();
  Object.assign(state, latestState);
  state.availabilityRequests = getAllAvailabilityRequests();
  authUsers = loadAuthUsers();
  const didReconcileAgentEmails = reconcileAgentEmailsWithAuthUsers();
  if (didReconcileAgentEmails) {
    saveAuthUsers();
    saveState();
  }
  currentSession = loadSession();
  emailDeliverySettings = loadEmailDeliverySettings();
}

function createId() {
  return Date.now() + Math.floor(Math.random() * 1000);
}

function loadAvailabilityRequestsFromStorage() {
  try {
    const saved = localStorage.getItem(availabilityRequestsKey);
    if (!saved) return [];
    const parsed = JSON.parse(saved);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadAvailabilityRequestsFromInbox() {
  try {
    const saved = localStorage.getItem(availabilityInboxKey);
    if (!saved) return [];
    const parsed = JSON.parse(saved);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadAvailabilityRequestsFromLedger() {
  try {
    const saved = localStorage.getItem(availabilityRequestLedgerKey);
    if (!saved) return [];
    const parsed = JSON.parse(saved);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveAvailabilityRequestsToLedger(requests) {
  try {
    const existingLedger = loadAvailabilityRequestsFromLedger();
    const mergedLedger = mergeAvailabilityRequests(existingLedger, requests);
    safeSetLocalStorage(availabilityRequestLedgerKey, JSON.stringify(mergedLedger));
  } catch {
    // Keep primary availability stores working even if ledger write fails.
  }
}

function loadAvailabilityRequestsFromLegacyStateStorage() {
  try {
    const savedState = localStorage.getItem(storageKey);
    if (!savedState) return [];
    const parsedState = JSON.parse(savedState);
    return Array.isArray(parsedState?.availabilityRequests) ? parsedState.availabilityRequests : [];
  } catch {
    return [];
  }
}

function normalizeAvailabilityRequestStatus(value) {
  const normalized = String(value || 'pending').trim().toLowerCase();
  if (normalized === 'approved') return 'approved';
  if (normalized === 'rejected' || normalized === 'denied' || normalized === 'declined') return 'rejected';
  if (normalized === 'agent-deleted' || normalized === 'agent deleted' || normalized === 'agent-canceled' || normalized === 'agent cancelled') return 'agent-deleted';
  if (normalized === 'deleted' || normalized === 'removed') return 'deleted';
  return 'pending';
}

function isAvailabilityRequestActive(request) {
  const status = normalizeAvailabilityRequestStatus(request?.status);
  return status !== 'deleted' && status !== 'agent-deleted';
}

function getAvailabilityRequestStatusLabel(status) {
  const normalizedStatus = normalizeAvailabilityRequestStatus(status);
  return normalizedStatus === 'agent-deleted' ? 'Agent canceled' : normalizedStatus;
}

function normalizeAvailabilityRequest(request, fallbackId) {
  if (!request) return null;
  return {
    ...request,
    id: request.id != null ? request.id : fallbackId,
    status: normalizeAvailabilityRequestStatus(request.status),
    requesterEmail: normalizeEmail(request.requesterEmail || ''),
    requesterName: String(request.requesterName || '').trim(),
    requesterUserId: request.requesterUserId != null ? Number(request.requesterUserId) || request.requesterUserId : request.requesterUserId
  };
}

function mergeAvailabilityRequests(...sources) {
  const merged = sources.flatMap((source) => (Array.isArray(source) ? source : []));
  const byId = new Map();
  merged.forEach((request, index) => {
    if (!request) return;
    const fallbackId = [
      request.agentId,
      request.requestedAt,
      request.unavailableDate,
      request.unavailableStart,
      request.unavailableEnd,
      request.unavailabilityType,
      request.note,
      index
    ].join('|');
    const requestId = request.id != null ? String(request.id) : fallbackId;
    const normalizedRequest = normalizeAvailabilityRequest(request, requestId);
    if (!normalizedRequest) return;
    byId.set(requestId, normalizedRequest);
  });
  return Array.from(byId.values());
}

function getAllAvailabilityRequests() {
  const canonicalRequests = mergeAvailabilityRequests(
    loadAvailabilityRequestsFromLedger(),
    loadAvailabilityRequestsFromLegacyStateStorage(),
    loadAvailabilityRequestsFromStorage(),
    state.availabilityRequests,
    memoryAvailabilityInbox,
    loadAvailabilityRequestsFromInbox()
  );
  if (canonicalRequests.length > 0) {
    safeSetLocalStorage(availabilityInboxKey, JSON.stringify(canonicalRequests));
    safeSetLocalStorage(availabilityRequestsKey, JSON.stringify(canonicalRequests));
    saveAvailabilityRequestsToLedger(canonicalRequests);
  }
  state.availabilityRequests = canonicalRequests;
  memoryAvailabilityInbox = canonicalRequests;
  return canonicalRequests;
}

function isAvailabilityRequestVisibleToUser(request, user) {
  if (!request || !user || !isAgentLikeUser(user)) {
    return false;
  }
  return Boolean(getAvailabilityRequestVisibilityReason(request, user));
}

function getAvailabilityRequestVisibilityReason(request, user) {
  if (!request || !user || !isAgentLikeUser(user)) {
    return '';
  }
  const requestAgentId = Number(request.agentId);
  const userAgentId = Number(user.agentId);
  const requestUserId = Number(request.requesterUserId);
  const currentUserId = Number(user.id);
  const requestEmail = normalizeEmail(request.requesterEmail || '');
  const userEmail = normalizeEmail(user.email || '');

  if (requestAgentId > 0) {
    return requestAgentId === userAgentId ? 'agentId' : '';
  }
  if (requestUserId > 0) {
    return requestUserId === currentUserId ? 'requesterUserId' : '';
  }
  if (requestEmail && userEmail && requestEmail === userEmail) {
    return 'requesterEmail';
  }
  return '';
}

function saveAvailabilityRequests(requests) {
  const canonicalRequests = mergeAvailabilityRequests(requests);
  state.availabilityRequests = canonicalRequests;
  memoryAvailabilityInbox = canonicalRequests;
  safeSetLocalStorage(availabilityInboxKey, JSON.stringify(canonicalRequests));
  safeSetLocalStorage(availabilityRequestsKey, JSON.stringify(canonicalRequests));
  saveAvailabilityRequestsToLedger(canonicalRequests);
  try {
    const savedState = localStorage.getItem(storageKey);
    if (savedState) {
      const parsedState = JSON.parse(savedState);
      parsedState.availabilityRequests = canonicalRequests;
      safeSetLocalStorage(storageKey, JSON.stringify(parsedState));
    }
  } catch {
    // Dedicated request storage remains the source of truth.
  }
}

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function normalizePhone(value) {
  return String(value || '').trim();
}

function getFallbackEmail(user) {
  const localPart = String(user?.username || `user${user?.id || createId()}`)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '');
  return `${localPart || 'user'}@scheduler.local`;
}

function createUniqueAgentUsername(email) {
  const localPart = String(email || '')
    .trim()
    .toLowerCase()
    .split('@')[0]
    .replace(/[^a-z0-9._-]+/g, '') || 'agent';
  let candidate = localPart;
  let suffix = 1;
  while (authUsers.some((user) => String(user.username || '').toLowerCase() === candidate)) {
    candidate = `${localPart}${suffix}`;
    suffix += 1;
  }
  return candidate;
}

function createUniqueAccountUsername(email, fallback = 'user') {
  const localPart = String(email || '')
    .trim()
    .toLowerCase()
    .split('@')[0]
    .replace(/[^a-z0-9._-]+/g, '') || fallback;
  let candidate = localPart;
  let suffix = 1;
  while (authUsers.some((user) => String(user.username || '').toLowerCase() === candidate)) {
    candidate = `${localPart}${suffix}`;
    suffix += 1;
  }
  return candidate;
}

function createTemporaryPassword() {
  return `Temp-${Math.random().toString(36).slice(2, 8)}A1!`;
}

function getNewPasswordPolicyError(passwordValue) {
  const password = String(passwordValue || '');
  if (password.length < 8) {
    return 'New password must be at least 8 characters and include at least one uppercase letter and one special character.';
  }
  if (!/[A-Z]/.test(password)) {
    return 'New password must include at least one uppercase letter and one special character.';
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return 'New password must include at least one special character.';
  }
  return '';
}

function createCalendarFeedToken() {
  if (globalThis.crypto?.randomUUID) {
    return `cal-${globalThis.crypto.randomUUID().replace(/-/g, '')}`;
  }
  return `cal-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 16)}`;
}

function normalizeCalendarFeedToken(value) {
  const normalized = String(value || '').trim();
  return normalized || createCalendarFeedToken();
}

function getAgentCalendarFeedUrl(feedToken) {
  const normalizedApiBase = normalizeBackendUrl(backendApiBase);
  const normalizedToken = String(feedToken || '').trim();
  if (!normalizedApiBase || !normalizedToken) {
    return '';
  }
  return `${normalizedApiBase}/calendar-feed/${encodeURIComponent(normalizedToken)}.ics`;
}

async function copyTextValue(textValue) {
  const normalizedText = String(textValue || '').trim();
  if (!normalizedText) {
    return false;
  }
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(normalizedText);
      return true;
    } catch {
      // Fall through to execCommand fallback.
    }
  }
  const input = document.createElement('input');
  input.value = normalizedText;
  document.body.appendChild(input);
  input.select();
  let didCopy = false;
  try {
    didCopy = document.execCommand('copy');
  } catch {
    didCopy = false;
  }
  document.body.removeChild(input);
  return didCopy;
}

function withRequiredEmail(user) {
  const normalizedEmail = normalizeEmail(user?.email);
  const normalizedPhone = normalizePhone(user?.phone);
  const calendarFeedToken = normalizeCalendarFeedToken(user?.calendarFeedToken);
  const fallbackEmail = normalizedEmail || (user?.email === '' ? '' : getFallbackEmail(user));
  return {
    ...user,
    email: fallbackEmail,
    phone: normalizedPhone,
    calendarFeedToken,
    managedTeams: normalizeManagedTeams(user?.managedTeams || []),
    passwordUpdatedAt: normalizePasswordUpdatedAt(user?.passwordUpdatedAt),
    mustChangePassword: Boolean(user?.mustChangePassword),
    isActive: user?.isActive !== false
  };
}

function loadProfilePhotos() {
  try {
    const saved = localStorage.getItem(profilePhotosKey);
    if (!saved) return {};
    const parsed = JSON.parse(saved);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function saveProfilePhotos(profilePhotos) {
  return safeSetLocalStorage(profilePhotosKey, JSON.stringify(profilePhotos && typeof profilePhotos === 'object' ? profilePhotos : {}));
}

function serializeAuthUsersForStorage(users) {
  return (Array.isArray(users) ? users : []).map((user) => {
    const { profilePhotoDataUrl, ...safeUser } = user || {};
    return safeUser;
  });
}

function loadAuthUsers() {
  try {
    const saved = localStorage.getItem(authUsersKey);
    const storedProfilePhotos = loadProfilePhotos();
    if (!saved) {
      return defaultAuthUsers.map((user) => {
        const normalizedUser = withRequiredEmail(user);
        const userPhoto = storedProfilePhotos[String(normalizedUser?.id || '')] || '';
        return userPhoto ? { ...normalizedUser, profilePhotoDataUrl: userPhoto } : normalizedUser;
      });
    }
    const parsed = JSON.parse(saved);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return defaultAuthUsers.map((user) => {
        const normalizedUser = withRequiredEmail(user);
        const userPhoto = storedProfilePhotos[String(normalizedUser?.id || '')] || '';
        return userPhoto ? { ...normalizedUser, profilePhotoDataUrl: userPhoto } : normalizedUser;
      });
    }
    return parsed.map((user) => {
      const normalizedUser = withRequiredEmail({
        ...user,
        department: normalizeDepartment(user?.department)
      });
      const userPhoto = normalizedUser?.profilePhotoDataUrl || storedProfilePhotos[String(normalizedUser?.id || '')] || '';
      return userPhoto
        ? { ...normalizedUser, profilePhotoDataUrl: userPhoto }
        : normalizedUser;
    });
  } catch {
    return defaultAuthUsers.map((user) => {
      const normalizedUser = withRequiredEmail(user);
      const userPhoto = storedProfilePhotos[String(normalizedUser?.id || '')] || '';
      return userPhoto ? { ...normalizedUser, profilePhotoDataUrl: userPhoto } : normalizedUser;
    });
  }
}

function saveAuthUsers({ persistProfilePhotos = true } = {}) {
  // Persist auth users through shared storage so profile edits sync across devices.
  const profilePhotos = (Array.isArray(authUsers) ? authUsers : []).reduce((accumulator, user) => {
    const userId = String(user?.id || '');
    const photoDataUrl = String(user?.profilePhotoDataUrl || '').trim();
    if (userId && photoDataUrl) {
      accumulator[userId] = photoDataUrl;
    }
    return accumulator;
  }, {});
  const didSavePhotos = persistProfilePhotos ? saveProfilePhotos(profilePhotos) : true;
  const didSave = safeSetLocalStorage(authUsersKey, JSON.stringify(serializeAuthUsersForStorage(authUsers)));
  if (didSave && didSavePhotos && !isApplyingRemoteSnapshot && backendApiBase) {
    // Auth updates are critical for login; push a full snapshot best-effort.
    void pushLocalSnapshotToBackend();
  }
  return didSave && didSavePhotos;
}

function saveAuthUsersToBackend() {
  const serializedUsers = serializeAuthUsersForStorage(authUsers);
  if (!backendApiBase || serializedUsers.length === 0) return Promise.resolve(false);
  const rawUsers = JSON.stringify(serializedUsers);
  return performSharedKeyPush(authUsersKey, rawUsers);
}

function loadPasswordResetRequests() {
  try {
    const saved = localStorage.getItem(passwordResetRequestsKey);
    if (!saved) return [];
    const parsed = JSON.parse(saved);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function savePasswordResetRequests(requests) {
  safeSetLocalStorage(passwordResetRequestsKey, JSON.stringify(requests));
  if (!isApplyingRemoteSnapshot && backendApiBase) {
    // Reset links are often opened on a different device/browser, so push tokens to shared backend.
    void pushLocalSnapshotToBackend();
  }
}

function loadRememberedLogin() {
  try {
    const saved = localStorage.getItem(rememberedLoginKey);
    if (!saved) return { email: '', password: '' };
    const parsed = JSON.parse(saved);
    return {
      email: normalizeEmail(parsed?.email || ''),
      password: String(parsed?.password || '')
    };
  } catch {
    return { email: '', password: '' };
  }
}

function saveRememberedLogin(email, password, shouldRemember) {
  try {
    if (!shouldRemember) {
      localStorage.removeItem(rememberedLoginKey);
      return;
    }
    const normalizedEmail = normalizeEmail(email);
    const passwordValue = String(password || '');
    if (!normalizedEmail || !passwordValue) {
      localStorage.removeItem(rememberedLoginKey);
      return;
    }
    localStorage.setItem(rememberedLoginKey, JSON.stringify({
      email: normalizedEmail,
      password: passwordValue
    }));
  } catch {
    // Remembered-login storage failures should never block sign-in.
  }
}

function syncRememberedLoginPassword(user, nextPassword) {
  const rememberedLogin = loadRememberedLogin();
  const rememberedEmail = normalizeEmail(rememberedLogin.email);
  const userEmail = normalizeEmail(user?.email);
  if (!rememberedEmail || !userEmail || rememberedEmail !== userEmail) {
    return;
  }
  saveRememberedLogin(userEmail, nextPassword, true);
}

function loadEmailOutbox() {
  try {
    const saved = localStorage.getItem(emailOutboxKey);
    if (!saved) return [...memoryEmailOutbox];
    const parsed = JSON.parse(saved);
    const fromStorage = Array.isArray(parsed) ? parsed : [];
    const merged = [...memoryEmailOutbox, ...fromStorage];
    const deduped = [];
    const seen = new Set();
    merged.forEach((item) => {
      const key = String(item?.id || `${item?.to || ''}|${item?.subject || ''}|${item?.createdAt || ''}`);
      if (seen.has(key)) return;
      seen.add(key);
      deduped.push(item);
    });
    memoryEmailOutbox = deduped;
    return deduped;
  } catch {
    return [...memoryEmailOutbox];
  }
}

function saveEmailOutbox(messages) {
  memoryEmailOutbox = Array.isArray(messages) ? [...messages] : [];
  safeSetLocalStorage(emailOutboxKey, JSON.stringify(memoryEmailOutbox));
}

function normalizeWebhookUrl(value) {
  return String(value || '').trim();
}

function loadEmailDeliverySettings() {
  try {
    const saved = localStorage.getItem(emailDeliverySettingsKey);
    if (!saved) return { ...defaultEmailDeliverySettings };
    const parsed = JSON.parse(saved);
    const provider = String(parsed?.provider || 'generic').toLowerCase();
    return {
      outgoingEnabled: parsed?.outgoingEnabled !== false,
      enabled: Boolean(parsed?.enabled),
      provider: emailDeliveryProviders.includes(provider) ? provider : 'generic',
      webhookUrl: normalizeWebhookUrl(parsed?.webhookUrl),
      authToken: String(parsed?.authToken || '').trim(),
      fromEmail: normalizeEmail(parsed?.fromEmail || defaultEmailDeliverySettings.fromEmail),
      fromName: fixedEmailSenderName
    };
  } catch {
    return { ...defaultEmailDeliverySettings };
  }
}

function saveEmailDeliverySettings(nextSettings) {
  const provider = String(nextSettings?.provider || 'generic').toLowerCase();
  emailDeliverySettings = {
    outgoingEnabled: nextSettings?.outgoingEnabled !== false,
    enabled: Boolean(nextSettings?.enabled),
    provider: emailDeliveryProviders.includes(provider) ? provider : 'generic',
    webhookUrl: normalizeWebhookUrl(nextSettings?.webhookUrl),
    authToken: String(nextSettings?.authToken || '').trim(),
    fromEmail: normalizeEmail(nextSettings?.fromEmail || defaultEmailDeliverySettings.fromEmail),
    fromName: fixedEmailSenderName
  };
  safeSetLocalStorage(emailDeliverySettingsKey, JSON.stringify(emailDeliverySettings));
}

function updateOutboxMessageById(messageId, partial) {
  const outbox = loadEmailOutbox();
  const index = outbox.findIndex((message) => String(message.id) === String(messageId));
  if (index < 0) return;
  outbox[index] = {
    ...outbox[index],
    ...partial,
    updatedAt: new Date().toISOString()
  };
  saveEmailOutbox(outbox);
}

function getEmailAuthHeaderValue(token) {
  const trimmed = String(token || '').trim();
  if (!trimmed) return '';
  if (/^(Bearer|Basic)\s+/i.test(trimmed)) {
    return trimmed;
  }
  return `Bearer ${trimmed}`;
}

function buildEmailDeliveryRequest(settings, message) {
  const htmlBody = String(message.body || '').replace(/\n/g, '<br />');
  if (settings.provider === 'sendgrid') {
    return {
      method: 'POST',
      contentType: 'application/json',
      body: JSON.stringify({
        personalizations: [
          {
            to: [{ email: message.to }]
          }
        ],
        from: {
          email: settings.fromEmail,
          name: settings.fromName
        },
        subject: message.subject,
        content: [
          { type: 'text/plain', value: String(message.body || '') },
          { type: 'text/html', value: htmlBody }
        ],
        custom_args: {
          type: message.type,
          createdAt: message.createdAt
        }
      })
    };
  }

  if (settings.provider === 'mailgun') {
    const form = new URLSearchParams();
    form.set('from', `${settings.fromName} <${settings.fromEmail}>`);
    form.set('to', message.to);
    form.set('subject', message.subject);
    form.set('text', String(message.body || ''));
    form.set('html', htmlBody);
    form.set('o:tag', String(message.type || 'notification'));
    return {
      method: 'POST',
      contentType: 'application/x-www-form-urlencoded;charset=UTF-8',
      body: form.toString()
    };
  }

  return {
    method: 'POST',
    contentType: 'application/json',
    body: JSON.stringify({
      to: message.to,
      subject: message.subject,
      text: message.body,
      html: htmlBody,
      fromEmail: settings.fromEmail,
      fromName: settings.fromName,
      senderName: settings.fromName,
      displayName: settings.fromName,
      replyToName: settings.fromName,
      type: message.type,
      createdAt: message.createdAt
    })
  };
}

async function sendEmailThroughWebhook(message) {
  const settings = loadEmailDeliverySettings();
  if (settings.outgoingEnabled === false || !settings.enabled || !settings.webhookUrl) {
    return;
  }

  try {
    const request = buildEmailDeliveryRequest(settings, message);
    const headers = {
      'Content-Type': request.contentType
    };
    const authHeader = getEmailAuthHeaderValue(settings.authToken);
    if (authHeader) {
      headers.Authorization = authHeader;
    }

    const response = await fetch(settings.webhookUrl, {
      method: request.method,
      headers,
      body: request.body
    });

    if (!response.ok) {
      throw new Error(`Webhook email failed (${response.status})`);
    }

    updateOutboxMessageById(message.id, {
      deliveryStatus: 'sent',
      deliveredAt: new Date().toISOString(),
      deliveryError: ''
    });
  } catch (error) {
    updateOutboxMessageById(message.id, {
      deliveryStatus: 'failed',
      deliveryError: String(error?.message || 'Email delivery failed')
    });
  }
}

function retryUndeliveredOutboxEmails() {
  const settings = loadEmailDeliverySettings();
  if (settings.outgoingEnabled === false) {
    return { attempted: 0, skipped: true, reason: 'outgoing-disabled' };
  }
  const emailDeliverySettings = loadEmailDeliverySettings();
  if (!settings.enabled || !settings.webhookUrl) {
    return { attempted: 0, skipped: true, reason: 'webhook-disabled' };
  }
  const retryableStatuses = new Set(['local-only', 'disabled', 'pending']);
  const retryableMessages = loadEmailOutbox().filter((message) => retryableStatuses.has(String(message.deliveryStatus || 'local-only')));
  retryableMessages.forEach((message) => {
    updateOutboxMessageById(message.id, {
      deliveryStatus: 'pending',
      deliveryProvider: settings.provider || 'generic',
      deliveryError: ''
    });
    void sendEmailThroughWebhook(message);
  });
  return { attempted: retryableMessages.length, skipped: false, reason: '' };
}

function isEmailQueuedWithoutWebhookDelivery(status) {
  const normalizedStatus = String(status || '').toLowerCase();
  return normalizedStatus === 'local-only' || normalizedStatus === 'disabled';
}

function sendEmailNotification({ to, subject, body, type }) {
  const settings = loadEmailDeliverySettings();
  const outgoingEnabled = settings.outgoingEnabled !== false;
  const shouldAttemptDelivery = outgoingEnabled && settings.enabled && Boolean(settings.webhookUrl);
  const message = {
    id: createId(),
    to: to || '(no email on account)',
    subject,
    body,
    type: type || 'notification',
    createdAt: new Date().toISOString(),
    deliveryStatus: shouldAttemptDelivery ? 'pending' : (outgoingEnabled ? 'local-only' : 'disabled'),
    deliveryProvider: settings.provider || 'generic',
    deliveryError: ''
  };
  const outbox = loadEmailOutbox();
  outbox.push(message);
  saveEmailOutbox(outbox);
  if (shouldAttemptDelivery) {
    void sendEmailThroughWebhook(message);
  }
  return message;
}

function getUserByAgentId(agentId) {
  const normalizedId = Number(agentId);
  return authUsers.find((user) => isAgentLikeUser(user) && Number(user.agentId) === normalizedId) || null;
}

function isAgentEmailInUse(email, agentId = null) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) return false;

  const normalizedAgentId = agentId === null ? null : Number(agentId);
  const hasAgentId = Number.isFinite(normalizedAgentId);
  const accountConflict = authUsers.some((user) => {
    if (normalizeEmail(user.email) !== normalizedEmail) return false;
    if (!isAgentLikeUser(user)) return true;
    if (hasAgentId && Number(user.agentId) === normalizedAgentId) return false;
    return Boolean(getAgent(Number(user.agentId)));
  });
  if (accountConflict) return true;

  return state.agents.some((agent) =>
    Number(agent.id) !== normalizedAgentId && normalizeEmail(agent.email) === normalizedEmail
  );
}

function removeStaleAgentAccountsForEmail(email) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) return;

  authUsers = authUsers.filter((user) => {
    const matchesEmail = normalizeEmail(user.email) === normalizedEmail;
    const isStaleAgentAccount = isAgentLikeUser(user) && !getAgent(Number(user.agentId));
    return !(matchesEmail && isStaleAgentAccount);
  });
}

function sendAgentInviteEmail(agentUser, agentName, temporaryPassword = '') {
  if (!agentUser?.id || !agentUser?.email) {
    return null;
  }
  const signInLink = getAppLoginUrl();
  const inviteTempPassword = String(temporaryPassword || agentUser.password || '').trim();
  const inviteMessage = sendEmailNotification({
    to: normalizeEmail(agentUser.email),
    subject: 'You have been invited to Agent Scheduler',
    body: `Hi ${agentName || 'Agent'}, your agent account is ready.\n\nTemporary password: ${inviteTempPassword || '(not available)'}\nSign in: ${signInLink}\n\nAfter your first sign in, you will be prompted to create your own password.`,
    type: 'agent-invite'
  });
  return {
    signInLink,
    temporaryPassword: inviteTempPassword,
    deliveryStatus: inviteMessage?.deliveryStatus || 'local-only'
  };
}

function sendAdminInviteEmail(adminUser) {
  if (!adminUser?.id || !adminUser?.email) {
    return null;
  }
  const passwordResetRequests = loadPasswordResetRequests();
  const token = createResetToken();
  const resetLink = getResetLink(token);
  passwordResetRequests.push({
    id: createId(),
    token,
    userId: adminUser.id,
    email: normalizeEmail(adminUser.email),
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + (24 * 60 * 60 * 1000)).toISOString(),
    used: false
  });
  savePasswordResetRequests(passwordResetRequests);
  const inviteMessage = sendEmailNotification({
    to: normalizeEmail(adminUser.email),
    subject: 'You have been invited as a manager',
    body: `Hi ${adminUser.name || adminUser.username || 'Manager'}, your manager account is ready. Use this link to create your password and sign in: ${resetLink}`,
    type: 'admin-invite'
  });
  return {
    resetLink,
    deliveryStatus: inviteMessage?.deliveryStatus || 'local-only'
  };
}

function sendShiftPublishedEmail(shift) {
  const agentId = Number(shift?.agentId);
  if (!agentId) return false;
  const agentUser = getUserByAgentId(agentId);
  const recipientEmail = normalizeEmail(agentUser?.email);
  if (!recipientEmail) return false;

  const agentName = getAgent(agentId)?.name || agentUser?.username || 'Agent';
  sendEmailNotification({
    to: recipientEmail,
    subject: 'New shift published',
    body: `Hi ${agentName}, your shift has been published: ${getShiftSummary(shift, true)}.`,
    type: 'shift-published'
  });
  return true;
}

function shouldSendPublishedScheduleEmails(shiftCount = 1) {
  const total = Math.max(1, Number(shiftCount) || 1);
  if (total === 1) {
    return confirm('Send a published schedule email to the assigned agent?');
  }
  return confirm(`Send published schedule emails to assigned agents for ${total} shifts?`);
}

function sendSwapNotificationEmails(request, mode, actingAgentId = null) {
  const fromAgentId = Number(request?.fromAgentId);
  const toAgentId = Number(request?.toAgentId);
  const fromAgentName = getAgent(fromAgentId)?.name || 'Agent';
  const toAgentName = getAgent(toAgentId)?.name || 'Agent';
  const fromShiftLabel = getSwapRequestShiftLabel(request, 'from');
  const toShiftLabel = getSwapRequestShiftLabel(request, 'to');
  const approvalState = getSwapApprovalText(request);
  const actingAgentName = actingAgentId ? (getAgent(actingAgentId)?.name || 'An agent') : 'An agent';
  const notifications = [
    { agentId: fromAgentId, name: fromAgentName },
    { agentId: toAgentId, name: toAgentName }
  ];

  let subject = 'Swap request update';
  let detail = `${actingAgentName} approved the swap request. Current approval state: ${approvalState}.`;
  let type = 'swap-approved';

  if (mode === 'submitted') {
    subject = 'Swap request submitted';
    detail = `${fromAgentName} requested a shift swap with ${toAgentName}. Current approval state: ${approvalState}.`;
    type = 'swap-request-submitted';
  } else if (mode === 'completed') {
    subject = 'Swap request approved';
    detail = `Both agents approved the swap request. The shifts have been exchanged.`;
    type = 'swap-approved';
  }

  notifications.forEach(({ agentId, name }) => {
    const recipientEmail = getAgentAccountEmail(agentId);
    if (!recipientEmail) return;
    sendEmailNotification({
      to: recipientEmail,
      subject,
      body: `Hi ${name}, ${detail}\n\nFrom shift: ${fromShiftLabel}\nTo shift: ${toShiftLabel}`,
      type
    });
  });
}

function getAppLoginUrl() {
  const configuredUrl = loadConfiguredAppLoginUrl();
  if (configuredUrl) {
    return configuredUrl;
  }
  try {
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    if (!url.pathname || url.pathname.endsWith('/')) {
      url.pathname = `${url.pathname || '/'}index.html`.replace(/\/+/g, '/');
    }
    const normalizedHref = String(url.href || '').trim();
    if (!normalizedHref || normalizedHref.startsWith('about:blank') || normalizedHref.startsWith('null/')) {
      throw new Error('Invalid runtime URL for login link generation.');
    }
    return normalizedHref;
  } catch {
    try {
      const appScript = document.querySelector('script[src*="app.js"]');
      const scriptSrc = appScript?.getAttribute('src') || '';
      if (scriptSrc) {
        const fromScript = normalizeAppLoginUrl(new URL('index.html', scriptSrc).toString());
        if (fromScript) return fromScript;
      }
    } catch {
      // Fall through to final fallback.
    }
    const hrefFallback = String(window.location.href || '').split('#')[0].split('?')[0];
    if (hrefFallback && !hrefFallback.startsWith('about:blank')) {
      return hrefFallback;
    }
    const origin = String(window.location.origin || '').trim();
    if (origin && origin !== 'null') {
      return `${origin}/index.html`;
    }
    return 'index.html';
  }
}

function getPublicAvailabilityRequestUrl(agentId = '') {
  const normalizedAgentId = Number(agentId);
  try {
    const url = new URL(getAppLoginUrl());
    url.searchParams.set('view', 'public-availability-request');
    if (Number.isFinite(normalizedAgentId) && normalizedAgentId > 0) {
      url.searchParams.set('agentId', String(normalizedAgentId));
    } else {
      url.searchParams.delete('agentId');
    }
    return url.toString();
  } catch {
    const agentParam = Number.isFinite(normalizedAgentId) && normalizedAgentId > 0
      ? `&agentId=${encodeURIComponent(String(normalizedAgentId))}`
      : '';
    return `${getAppLoginUrl()}?view=public-availability-request${agentParam}`;
  }
}

function getPublicAvailabilityViewUrl(agentId = '') {
  const normalizedAgentId = Number(agentId);
  try {
    const url = new URL(getAppLoginUrl());
    url.searchParams.set('view', 'public-availability-view');
    if (Number.isFinite(normalizedAgentId) && normalizedAgentId > 0) {
      url.searchParams.set('agentId', String(normalizedAgentId));
    } else {
      url.searchParams.delete('agentId');
    }
    return url.toString();
  } catch {
    const agentParam = Number.isFinite(normalizedAgentId) && normalizedAgentId > 0
      ? `&agentId=${encodeURIComponent(String(normalizedAgentId))}`
      : '';
    return `${getAppLoginUrl()}?view=public-availability-view${agentParam}`;
  }
}

function createResetToken() {
  return `reset-${createId()}-${Math.random().toString(36).slice(2, 10)}`;
}

function getResetLink(token) {
  try {
    const loginUrl = new URL(getAppLoginUrl());
    loginUrl.searchParams.set('resetToken', String(token || ''));
    return loginUrl.toString();
  } catch {
    const baseUrl = getAppLoginUrl();
    return `${baseUrl}?resetToken=${encodeURIComponent(token)}`;
  }
}

function loadSession() {
  try {
    const saved = localStorage.getItem(sessionKey);
    if (!saved) return null;
    const parsed = JSON.parse(saved);
    return parsed && parsed.userId ? parsed : null;
  } catch {
    return null;
  }
}

function saveSession() {
  safeSetLocalStorage(sessionKey, JSON.stringify(currentSession));
}

function clearSession() {
  currentSession = null;
  localStorage.removeItem(sessionKey);
}

if (!localStorage.getItem(authUsersKey)) {
  const serializedDefaultAuthUsers = JSON.stringify(serializeAuthUsersForStorage(authUsers));
  if (backendApiBase) {
    localStorage.setItem(authUsersKey, serializedDefaultAuthUsers);
  } else {
    safeSetLocalStorage(authUsersKey, serializedDefaultAuthUsers);
  }
}

function getCurrentUser() {
  if (!currentSession?.userId) return null;
  return authUsers.find((user) => user.id === currentSession.userId) || null;
}

function getActiveAdminCount() {
  return authUsers.filter((user) => isAdminUser(user) && user.isActive !== false).length;
}

function applyAccessForUser(user) {
  if (isAdminUser(user)) {
    const switchedIntoAdmin = state.ui.accessMode !== 'admin';
    state.ui.accessMode = 'admin';
    if (switchedIntoAdmin) {
      state.ui.availabilityAllFrom = '';
      state.ui.availabilityAllTo = '';
      state.ui.availabilityAllAgentId = 'All';
      state.ui.availabilityAllStatus = 'All';
      state.ui.availabilityAllType = 'All';
      state.ui.availabilitySwapFrom = '';
      state.ui.availabilitySwapTo = '';
      state.ui.availabilitySwapAgentId = 'All';
      state.ui.availabilitySwapStatus = 'All';
      state.ui.availabilityAllRequestsHidden = false;
      state.ui.availabilitySwapRequestsHidden = false;
      state.ui.availabilityRequestsCollapsed = false;
      state.ui.swapAlertsCollapsed = false;
      state.ui.calendar = {
        ...(state.ui.calendar || {}),
        search: '',
        day: 'All',
        agentId: 'All',
        role: 'All',
        agentName: '',
        date: '',
        weekReference: state.ui.calendar?.weekReference || '',
        location: 'All'
      };
    }
    return;
  }
  if (isAgentLikeUser(user)) {
    state.ui.accessMode = 'agent';
    state.ui.currentAgentId = Number(user.agentId);
    return;
  }
  state.ui.accessMode = 'agent';
  state.ui.currentAgentId = Number(user.agentId);
}

function getUserDisplayName(user) {
  if (!user) return '';
  if (isAgentLikeUser(user)) {
    return getAgent(Number(user.agentId))?.name || user.username;
  }
  return user.name || user.username;
}

function renderUserNavChip(user) {
  const displayName = getUserDisplayName(user) || 'User';
  const roleLabel = getUserRoleLabel(user?.role);
  const photoDataUrl = String(user?.profilePhotoDataUrl || '').trim();
  const fallbackInitial = String(displayName || 'U').trim().charAt(0).toUpperCase() || 'U';
  const avatarMarkup = photoDataUrl
    ? `<img src="${escapeHtml(photoDataUrl)}" alt="Profile" style="width:22px; height:22px; border-radius:999px; object-fit:cover; border:1px solid rgba(255,255,255,0.45);" />`
    : `<span style="display:inline-flex; align-items:center; justify-content:center; width:22px; height:22px; border-radius:999px; border:1px solid rgba(255,255,255,0.45); background:rgba(255,255,255,0.12); color:#fff; font-size:0.75rem; font-weight:700;">${escapeHtml(fallbackInitial)}</span>`;
  return `<a href="index.html?view=profile" class="chip" style="display:inline-flex; align-items:center; gap:6px; color:inherit; text-decoration:none;" title="Open your profile">${avatarMarkup}<span>${escapeHtml(displayName)} (${escapeHtml(roleLabel)})</span></a>`;
}

function getUserRoleLabel(roleValue) {
  const role = normalizeUserRole(roleValue);
  if (role === userRoles.admin) return 'admin';
  if (role === userRoles.adminAssistant) return 'admin assistant';
  if (role === userRoles.adminAssistantProfiles) return 'admin assistant + profiles';
  if (role === userRoles.teamLead) return 'team lead';
  return 'agent';
}

function renderLoginPage(errorMessage = '', infoMessage = '', resetLink = '') {
  isPasswordRecoveryFlowActive = false;
  const rememberedLogin = loadRememberedLogin();
  const rememberedEmail = rememberedLogin.email || '';
  const rememberedPassword = rememberedLogin.password || '';
  const shouldPrefillRememberedLogin = Boolean(rememberedEmail && rememberedPassword);
  const query = new URLSearchParams(window.location.search);
  const resetToken = query.get('resetToken');
  if (resetToken) {
    const passwordResetRequests = loadPasswordResetRequests();
    const matchingRequest = passwordResetRequests.find((request) => request.token === resetToken);
    const isValidRequest = Boolean(
      matchingRequest
      && !matchingRequest.used
      && matchingRequest.expiresAt
      && matchingRequest.expiresAt > new Date().toISOString()
    );

    if (!isValidRequest) {
      if (backendApiBase && !attemptedResetTokenLookups.has(resetToken)) {
        attemptedResetTokenLookups.add(resetToken);
        root.innerHTML = `
          <div class="app" style="max-width:560px; padding-top:48px;">
            <div class="panel">
              <h1>Reset password</h1>
              <div class="muted">Checking your invite link...</div>
            </div>
          </div>
        `;
        void fetchBackendSnapshot().then((remoteStore) => {
          if (remoteStore) {
            applyRemoteSnapshot(remoteStore);
            syncFromStorage();
          }
          render();
        });
        return;
      }

      root.innerHTML = `
        <div class="app" style="max-width:560px; padding-top:48px;">
          <div class="panel">
            <h1>Reset password</h1>
            <div class="card" style="border-color:#ef4444; margin-bottom:12px;">This password reset link is invalid or has expired.</div>
            <a href="index.html" style="color:#fff; text-decoration:none;"><button type="button">Back to sign in</button></a>
          </div>
        </div>
      `;
      return;
    }

    root.innerHTML = `
      <div class="app" style="max-width:560px; padding-top:48px;">
        <div class="panel">
          <h1>Create a new password</h1>
          <p class="muted">Set a new password for ${escapeHtml(matchingRequest.email || 'your account')}.</p>
          <form id="reset-password-form" class="stack">
            <input name="newPassword" type="password" placeholder="New password" required autocomplete="new-password" />
            <input name="confirmPassword" type="password" placeholder="Confirm new password" required autocomplete="new-password" />
            <button type="submit">Reset password</button>
          </form>
        </div>
      </div>
    `;

    document.getElementById('reset-password-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const formData = new FormData(event.currentTarget);
      const newPassword = formData.get('newPassword')?.toString() || '';
      const confirmPassword = formData.get('confirmPassword')?.toString() || '';

      const passwordPolicyError = getNewPasswordPolicyError(newPassword);
      if (passwordPolicyError) {
        alert(passwordPolicyError);
        return;
      }
      if (newPassword !== confirmPassword) {
        alert('New password and confirmation do not match.');
        return;
      }

      authUsers = authUsers.map((user) => user.id === Number(matchingRequest.userId)
        ? { ...user, password: newPassword, passwordUpdatedAt: getCurrentIsoTimestamp(), mustChangePassword: false }
        : user);
      saveAuthUsers();

      const updatedRequests = passwordResetRequests.map((request) => request.token === resetToken
        ? { ...request, used: true, usedAt: new Date().toISOString() }
        : request);
      savePasswordResetRequests(updatedRequests);
      attemptedResetTokenLookups.delete(resetToken);

      window.history.replaceState({}, '', window.location.pathname);
      renderLoginPage('', 'Password reset successful. You can now log in with your new password.');
    });
    return;
  }

  root.innerHTML = `
    <div class="app" style="max-width:560px; padding-top:48px;">
      <div class="panel">
        <h1>Sign in</h1>
        <p class="muted">Log in to access admin or agent scheduling pages.</p>
        ${errorMessage ? `<div class="card" style="border-color:#ef4444; margin-bottom:12px;">${escapeHtml(errorMessage)}</div>` : ''}
        ${infoMessage ? `<div class="card" style="border-color:#16a34a; margin-bottom:12px;">${escapeHtml(infoMessage)}${resetLink ? `<div style="margin-top:8px;"><a href="${escapeHtml(resetLink)}" style="color:#93c5fd;">Open reset link</a></div>` : ''}</div>` : ''}
        <form id="login-form" class="stack">
          <input name="email" type="text" placeholder="Email or username" required autocomplete="username" value="${escapeHtml(rememberedEmail)}" />
          <input name="password" type="password" placeholder="Password" required autocomplete="current-password" value="${escapeHtml(rememberedPassword)}" />
          <label class="row" style="justify-content:flex-start; align-items:center; gap:8px;">
            <input name="savePassword" type="checkbox" value="1" ${shouldPrefillRememberedLogin ? 'checked' : ''} />
            <span>Save password on this device</span>
          </label>
          <button type="submit">Log in</button>
        </form>
        ${shouldPrefillRememberedLogin ? '<button id="clear-saved-login" type="button" class="secondary" style="margin-top:10px;">Clear saved password on this device</button>' : ''}
        <form id="forgot-password-form" class="stack" style="margin-top:10px;">
          <input name="email" type="email" placeholder="Forgot password? Enter your email" required autocomplete="email" />
          <button type="submit" class="secondary">Recover account</button>
        </form>
        <div class="muted" style="margin-top:8px;">Enter your email to continue recovery in this browser with a temporary password.</div>
      </div>
    </div>
  `;

  const findUsersForLoginEmail = (targetEmail) => {
    const normalizedTarget = normalizeEmail(targetEmail);
    if (!normalizedTarget) return [];

    const directMatches = authUsers.filter((user) =>
      normalizeEmail(user?.email) === normalizedTarget
      || String(user?.username || '').trim().toLowerCase() === normalizedTarget
    );
    const agentMatches = state.agents.filter((agent) => normalizeEmail(agent?.email) === normalizedTarget);
    const linkedUsers = agentMatches
      .map((agent) => getUserByAgentId(agent.id))
      .filter((user) => user && !directMatches.some((directUser) => Number(directUser?.id) === Number(user.id)));

    const users = [...directMatches, ...linkedUsers];
    if (users.length === 0) {
      const staleLinkedUsers = authUsers.filter((user) => {
        if (!isAgentLikeUser(user) || !Number.isFinite(Number(user.agentId))) return false;
        const agentMatch = state.agents.find((agent) => Number(agent.id) === Number(user.agentId));
        return Boolean(agentMatch && normalizeEmail(agentMatch.email) === normalizedTarget);
      });
      return staleLinkedUsers;
    }
    return users;
  };

  const ensureRecoverableUserForEmail = (targetEmail) => {
    const normalizedTarget = normalizeEmail(targetEmail);
    if (!normalizedTarget) {
      return { user: null, error: '' };
    }

    const existingUser = findUsersForLoginEmail(normalizedTarget)[0] || null;
    if (existingUser) {
      const normalizedUserEmail = normalizeEmail(existingUser.email || '');
      if (normalizedUserEmail !== normalizedTarget) {
        const nextUser = { ...existingUser, email: normalizedTarget, updatedAt: getCurrentIsoTimestamp(), profileUpdatedAt: getCurrentIsoTimestamp() };
        authUsers = authUsers.map((user) => Number(user.id) === Number(existingUser.id) ? nextUser : user);
        saveAuthUsers();
        return { user: nextUser, error: '' };
      }
      return { user: existingUser, error: '' };
    }

    const linkedAgent = state.agents.find((agent) => normalizeEmail(agent?.email) === normalizedTarget);
    if (!linkedAgent) {
      return { user: null, error: '' };
    }

    const createdAt = getCurrentIsoTimestamp();
    const autoLinkedUser = withRequiredEmail({
      id: createId(),
      username: createUniqueAgentUsername(normalizedTarget),
      name: linkedAgent?.name || '',
      email: normalizedTarget,
      phone: '',
      password: createTemporaryPassword(),
      passwordUpdatedAt: createdAt,
      createdAt,
      profileUpdatedAt: createdAt,
      mustChangePassword: true,
      calendarFeedToken: createCalendarFeedToken(),
      role: userRoles.agent,
      agentId: Number(linkedAgent.id)
    });

    authUsers.push(autoLinkedUser);
    const didSaveAuthUsers = saveAuthUsers();
    if (!didSaveAuthUsers) {
      authUsers = authUsers.filter((user) => Number(user.id) !== Number(autoLinkedUser.id));
      return { user: null, error: 'save-failed' };
    }

    return { user: autoLinkedUser, error: '' };
  };

  document.getElementById('login-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const email = normalizeEmail(formData.get('email'));
    const password = formData.get('password')?.toString() || '';
    const shouldRememberLogin = Boolean(formData.get('savePassword'));
    let foundUser = findUsersForLoginEmail(email).find((user) => user.password === password);
    if (!foundUser && backendApiBase) {
      // If local auth data is stale, refresh once from backend before failing login.
      const remoteStore = await fetchBackendSnapshot();
      if (remoteStore) {
        applyRemoteSnapshot(remoteStore);
        syncFromStorage();
        foundUser = findUsersForLoginEmail(email).find((user) => user.password === password);
      }
    }
    if (!foundUser) {
      renderLoginPage('Invalid email or password.');
      return;
    }
    if (foundUser.isActive === false) {
      renderLoginPage('This manager account has been deactivated. Contact another admin for access.');
      return;
    }
    if (isAgentLikeUser(foundUser) && !state.agents.some((agent) => agent.id === Number(foundUser.agentId))) {
      const matchingAgents = state.agents.filter((agent) => normalizeEmail(agent?.email) === normalizeEmail(foundUser.email));
      if (matchingAgents.length !== 1) {
        renderLoginPage('This account is not linked to a valid agent record.');
        return;
      }

      const profileUpdatedAt = getCurrentIsoTimestamp();
      const repairedUser = {
        ...foundUser,
        agentId: Number(matchingAgents[0].id),
        updatedAt: profileUpdatedAt,
        profileUpdatedAt
      };
      authUsers = authUsers.map((user) => Number(user.id) === Number(foundUser.id) ? repairedUser : user);
      const didSaveRepairLocally = saveAuthUsers({ persistProfilePhotos: false });
      const didSaveRepairRemotely = await saveAuthUsersToBackend();
      if (!didSaveRepairLocally && !didSaveRepairRemotely) {
        renderLoginPage('This account could not be linked to its agent record. Please try again.');
        return;
      }
      foundUser = repairedUser;
    }
    saveRememberedLogin(email, password, shouldRememberLogin);
    currentSession = { userId: foundUser.id };
    saveSession();
    applyAccessForUser(foundUser);
    saveUiState();
    render();
  });

  document.getElementById('clear-saved-login')?.addEventListener('click', () => {
    saveRememberedLogin('', '', false);
    renderLoginPage('', 'Saved login was cleared on this device.');
  });

  document.getElementById('forgot-password-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const email = normalizeEmail(formData.get('email'));
    let recoverableResult = ensureRecoverableUserForEmail(email);
    let foundUser = recoverableResult.user;

    if (!foundUser && recoverableResult.error === 'save-failed') {
      renderLoginPage('Unable to prepare this account for recovery right now. Please contact an admin.');
      return;
    }

    if (!foundUser && backendApiBase) {
      // Match login behavior: refresh once from shared backend before treating the email as unknown.
      const remoteStore = await fetchBackendSnapshot();
      if (remoteStore) {
        applyRemoteSnapshot(remoteStore);
        syncFromStorage();
        recoverableResult = ensureRecoverableUserForEmail(email);
        foundUser = recoverableResult.user;
      }

      if (!foundUser && recoverableResult.error === 'save-failed') {
        renderLoginPage('Unable to prepare this account for recovery right now. Please contact an admin.');
        return;
      }
    }

    if (!foundUser) {
      renderLoginPage('Email not recognized. Please check the address or contact an admin for help.');
      return;
    }

    const temporaryPassword = createTemporaryPassword();
    const passwordUpdatedAt = getCurrentIsoTimestamp();
    authUsers = authUsers.map((user) => user.id === foundUser.id
      ? {
          ...user,
          password: temporaryPassword,
          passwordUpdatedAt,
          mustChangePassword: true
        }
      : user);
    const didSaveAuthUsers = saveAuthUsers();
    if (!didSaveAuthUsers) {
      renderLoginPage('Unable to generate a temporary password right now. Please try again or contact an admin.');
      return;
    }

    const refreshedUser = authUsers.find((user) => user.id === foundUser.id) || foundUser;
    renderForgotPasswordTempPasswordPage(refreshedUser, temporaryPassword, email);
  });
}

function renderForgotPasswordTempPasswordPage(user, temporaryPassword, emailAddress = '') {
  const tempPassword = String(temporaryPassword || '').trim();
  const normalizedEmail = normalizeEmail(emailAddress || user?.email || '');
  if (!user?.id || !tempPassword) {
    isPasswordRecoveryFlowActive = false;
    renderLoginPage('Unable to continue password recovery. Please try again.');
    return;
  }
  isPasswordRecoveryFlowActive = true;

  root.innerHTML = `
    <div class="app" style="max-width:560px; padding-top:48px;">
      <div class="panel">
        <h1>Temporary password issued</h1>
        <p class="muted">Account confirmed for ${escapeHtml(normalizedEmail || 'this email')}.</p>
        <div class="card" style="border-color:#16a34a; margin-bottom:12px;">
          <div class="row" style="justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
            <div><strong>Temporary password:</strong> <span id="forgot-password-issued-value" data-temp-password="${escapeHtml(tempPassword)}" style="font-family:monospace;">${escapeHtml(tempPassword)}</span></div>
            <button type="button" id="forgot-password-temp-toggle-display" class="secondary">Hide</button>
          </div>
        </div>
        <p class="muted" style="margin-bottom:10px;">Enter this temporary password below to continue to new password setup.</p>
        <form id="forgot-password-temp-form" class="stack">
          <div class="row" style="gap:8px; align-items:center;">
            <input id="forgot-password-temp-input" name="enteredTempPassword" type="password" placeholder="Enter temporary password" required autocomplete="one-time-code" />
            <button type="button" id="forgot-password-temp-toggle-input" class="secondary">Show</button>
          </div>
          <button type="submit">Continue</button>
        </form>
        <button id="forgot-password-temp-back" type="button" class="secondary" style="margin-top:10px;">Back to sign in</button>
      </div>
    </div>
  `;

  document.getElementById('forgot-password-temp-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const enteredTempPassword = String(formData.get('enteredTempPassword') || '').trim();
    if (enteredTempPassword !== tempPassword) {
      alert('Temporary password did not match. Please try again.');
      return;
    }

    const refreshedUser = authUsers.find((entry) => entry.id === user.id) || user;
    renderFirstLoginPasswordSetupPage(refreshedUser, {
      title: 'Create a new password',
      description: 'Temporary password verified. Create a new password to finish account recovery.'
    });
  });

  document.getElementById('forgot-password-temp-toggle-display')?.addEventListener('click', () => {
    const valueElement = document.getElementById('forgot-password-issued-value');
    const toggleButton = document.getElementById('forgot-password-temp-toggle-display');
    if (!(valueElement instanceof HTMLElement) || !(toggleButton instanceof HTMLButtonElement)) return;
    const sourcePassword = String(valueElement.getAttribute('data-temp-password') || '');
    const isMasked = valueElement.textContent === 'â€¢'.repeat(sourcePassword.length);
    if (isMasked) {
      valueElement.textContent = sourcePassword;
      toggleButton.textContent = 'Hide';
      return;
    }
    valueElement.textContent = 'â€¢'.repeat(sourcePassword.length);
    toggleButton.textContent = 'Show';
  });

  document.getElementById('forgot-password-temp-toggle-input')?.addEventListener('click', () => {
    const inputElement = document.getElementById('forgot-password-temp-input');
    const toggleButton = document.getElementById('forgot-password-temp-toggle-input');
    if (!(inputElement instanceof HTMLInputElement) || !(toggleButton instanceof HTMLButtonElement)) return;
    const shouldShow = inputElement.type === 'password';
    inputElement.type = shouldShow ? 'text' : 'password';
    toggleButton.textContent = shouldShow ? 'Hide' : 'Show';
  });

  document.getElementById('forgot-password-temp-back')?.addEventListener('click', () => {
    isPasswordRecoveryFlowActive = false;
    renderLoginPage();
  });
}

function renderFirstLoginPasswordSetupPage(currentUser, options = {}) {
  const title = options.title || 'Set your password';
  const description = options.description || 'For security, you must create your own password before continuing.';
  root.innerHTML = `
    <div class="app" style="max-width:560px; padding-top:48px;">
      <div class="panel">
        <h1>${escapeHtml(title)}</h1>
        <p class="muted">${escapeHtml(description)}</p>
        <form id="first-login-password-form" class="stack">
          <input name="newPassword" type="password" placeholder="New password" required autocomplete="new-password" />
          <input name="confirmPassword" type="password" placeholder="Confirm new password" required autocomplete="new-password" />
          <label class="row" style="justify-content:flex-start; align-items:center; gap:8px;">
            <input name="savePassword" type="checkbox" value="1" />
            <span>Save password on this device</span>
          </label>
          <div id="first-login-password-status" class="muted"></div>
          <button id="first-login-password-submit" type="submit">Save password and continue</button>
        </form>
      </div>
    </div>
  `;
  const formElement = document.getElementById('first-login-password-form');
  const statusElement = document.getElementById('first-login-password-status');
  const submitButton = document.getElementById('first-login-password-submit');
  const setStatus = (message, isError = false) => {
    if (!statusElement) return;
    statusElement.textContent = String(message || '');
    statusElement.style.color = isError ? '#fca5a5' : '';
  };

  const handleFirstLoginSubmit = () => {
    if (!(formElement instanceof HTMLFormElement)) return;
    try {
      const formData = new FormData(formElement);
      const newPassword = formData.get('newPassword')?.toString() || '';
      const confirmPassword = formData.get('confirmPassword')?.toString() || '';
      const shouldRememberLogin = Boolean(formData.get('savePassword'));

      const passwordPolicyError = getNewPasswordPolicyError(newPassword);
      if (passwordPolicyError) {
        setStatus(passwordPolicyError, true);
        return;
      }
      if (newPassword !== confirmPassword) {
        setStatus('New password and confirmation do not match.', true);
        return;
      }

      setStatus('Saving your new password...');
      if (submitButton instanceof HTMLButtonElement) {
        submitButton.disabled = true;
      }

      authUsers = authUsers.map((user) => user.id === currentUser.id
        ? {
            ...user,
            password: newPassword,
            passwordUpdatedAt: getCurrentIsoTimestamp(),
            mustChangePassword: false
          }
        : user);
      const didSaveAuthUsers = saveAuthUsers();
      if (!didSaveAuthUsers) {
        setStatus('Unable to save your new password right now. Please check browser storage settings and try again.', true);
        if (submitButton instanceof HTMLButtonElement) {
          submitButton.disabled = false;
        }
        return;
      }

      if (backendApiBase) {
        // Keep UI responsive; backend sync should be best-effort and non-blocking.
        void pushLocalSnapshotToBackend();
      }
      saveRememberedLogin(currentUser.email, newPassword, shouldRememberLogin);
      currentSession = { userId: currentUser.id };
      saveSession();
      isPasswordRecoveryFlowActive = false;
      window.history.replaceState({}, '', window.location.pathname);
      applyAccessForUser({ ...currentUser, mustChangePassword: false });
      saveUiState();
      render();
    } catch (error) {
      setStatus(`Unable to complete password setup: ${String(error?.message || 'Unknown error')}`, true);
      if (submitButton instanceof HTMLButtonElement) {
        submitButton.disabled = false;
      }
    }
  };

  formElement?.addEventListener('submit', (event) => {
    event.preventDefault();
    handleFirstLoginSubmit();
  });
  submitButton?.addEventListener('click', (event) => {
    event.preventDefault();
    handleFirstLoginSubmit();
  });
}

function createDefaultState() {
  return {
    ...defaultState,
    agents: defaultState.agents.map((agent) => ({ ...agent })),
    templates: defaultState.templates.map((template) => ({ ...template })),
    shifts: defaultState.shifts.map((shift) => ({ ...shift })),
    swapRequests: defaultState.swapRequests.map((request) => ({ ...request })),
    availabilityRequests: defaultState.availabilityRequests.map((request) => ({ ...request })),
    dashboardMessageBoard: {
      ...(defaultState.dashboardMessageBoard || {}),
      selectedTeams: [...(defaultState.dashboardMessageBoard?.selectedTeams || [])]
    },
    policies: defaultState.policies.map((policy) => ({ ...policy })),
    blackoutDates: [...defaultState.blackoutDates],
    teamCatalog: [...defaultState.teamCatalog],
    teamColors: { ...defaultState.teamColors },
    teamDepartments: { ...defaultState.teamDepartments },
    roleColors: { ...defaultState.roleColors },
    agentLocationColors: { ...defaultState.agentLocationColors },
    roleDepartments: { ...defaultState.roleDepartments },
    locationDepartments: { ...defaultState.locationDepartments },
    roleCatalog: [...defaultState.roleCatalog],
    locationCatalog: [...defaultState.locationCatalog],
    agentLocationCatalog: [...defaultState.agentLocationCatalog],
    agentLocationDepartments: { ...defaultState.agentLocationDepartments },
    ui: getDefaultUiState()
  };
}

function normalizeTeamCatalog(value) {
  const seed = Array.isArray(value) && value.length > 0 ? value : defaultTeamOptions;
  const normalized = Array.from(new Set(seed
    .map((team) => String(team || '').trim())
    .filter((team) => team && !retiredTeamLabels.has(team.toLowerCase()))));
  return normalized.length > 0 ? normalized : [...defaultTeamOptions];
}

function getTeamCatalog() {
  const fromState = Array.isArray(state?.teamCatalog) ? state.teamCatalog : [];
  const normalized = normalizeTeamCatalog(fromState.length > 0 ? fromState : teamOptions);
  if (Array.isArray(state?.teamCatalog)) {
    state.teamCatalog = normalized;
  }
  teamOptions = normalized;
  return normalized;
}

function getDefaultTeamColorMap() {
  return {
    'patron services representative': '#8FB9B5',
    'patron services': '#E3C47A',
    'patron services associate': '#D88676',
    'audience services management': '#AEB8D8',
    'box office': '#6F9495',
    default: '#C49583'
  };
}

function getTeamColor(team) {
  const normalizedTeam = String(team || '').trim();
  const lookupKey = normalizedTeam.toLowerCase();
  const savedColor = state.teamColors?.[lookupKey];
  if (savedColor) return savedColor;
  const defaultMap = getDefaultTeamColorMap();
  if (defaultMap[lookupKey]) return defaultMap[lookupKey];
  if (!normalizedTeam) return defaultMap.default;
  let hash = 0;
  for (let index = 0; index < normalizedTeam.length; index += 1) {
    hash = normalizedTeam.charCodeAt(index) + ((hash << 5) - hash);
  }
  const hue = Math.abs(hash) % 360;
  return `hsl(${hue}, 70%, 45%)`;
}

function normalizeRoleLabel(role, availableRoles = null) {
  const roleChoices = Array.isArray(availableRoles) && availableRoles.length > 0
    ? normalizeRoleCatalog(availableRoles)
    : normalizeRoleCatalog(roleOptions);
  const normalizedRole = String(role || '').trim().toLowerCase();
  if (!normalizedRole) return roleChoices[0] || roleOptions[0];
  if (normalizedRole === 'wfh') return '';
  const legacyRoleMap = {
    senior: 'WFH',
    mid: 'WFH',
    junior: 'Booth Duty',
    agent: 'WFH'
  };
  if (legacyRoleMap[normalizedRole]) {
    return legacyRoleMap[normalizedRole];
  }
  const matchedRole = roleChoices.find((item) => item.toLowerCase() === normalizedRole);
  return matchedRole || role;
}

function normalizeTeamLabel(team) {
  const normalizedTeam = String(team || '').trim().toLowerCase();
  const teamCatalog = getTeamCatalog();
  if (!normalizedTeam) return teamCatalog[0] || defaultTeamOptions[0];
  if (retiredTeamLabels.has(normalizedTeam)) return teamCatalog[0] || defaultTeamOptions[0];
  const matchedTeam = teamCatalog.find((item) => item.toLowerCase() === normalizedTeam);
  return matchedTeam || teamCatalog[0] || defaultTeamOptions[0];
}

function normalizeDepartment(department) {
  const normalizedDepartment = String(department || '').trim().toLowerCase();
  if (!normalizedDepartment) return '';
  if (normalizedDepartment === 'patron services') return 'Audience Services';
  const matchedDepartment = departmentOptions.find((item) => item.toLowerCase() === normalizedDepartment);
  return matchedDepartment || '';
}

function normalizeManagedTeamValue(value) {
  const normalizedTeam = String(value || '').trim();
  if (!normalizedTeam) return '';
  const matchedTeam = getTeamCatalog().find((item) => item.toLowerCase() === normalizedTeam.toLowerCase());
  return matchedTeam || '';
}

function normalizeManagedTeams(value) {
  const sources = Array.isArray(value) ? value : String(value || '').split(/[,;]+/);
  const normalizedTeams = sources
    .map((entry) => normalizeManagedTeamValue(entry))
    .filter(Boolean);
  return Array.from(new Set(normalizedTeams));
}

function normalizeDashboardMessageBoard(value) {
  const normalizedText = String(value?.text || '').trim();
  const sourceHistory = Array.isArray(value?.history) ? value.history : [];
  const history = sourceHistory.map((entry, index) => ({
    id: String(entry?.id || `${String(entry?.updatedAt || '').trim()}-${index}-${String(entry?.text || '').slice(0, 24)}`).trim(),
    text: String(entry?.text || '').trim(),
    selectedTeams: normalizeManagedTeams(entry?.selectedTeams || []),
    updatedAt: String(entry?.updatedAt || '').trim(),
    updatedBy: String(entry?.updatedBy || '').trim(),
    expiresAt: String(entry?.expiresAt || '').trim()
  })).filter((entry) => entry.text);
  if (history.length === 0 && normalizedText) {
    history.push({
      text: normalizedText,
      selectedTeams: normalizeManagedTeams(value?.selectedTeams || []),
      updatedAt: String(value?.updatedAt || '').trim(),
      updatedBy: String(value?.updatedBy || '').trim(),
      expiresAt: String(value?.expiresAt || '').trim()
    });
  }
  const latest = history[history.length - 1] || {};
  return {
    text: latest.text || normalizedText,
    selectedTeams: latest.selectedTeams || normalizeManagedTeams(value?.selectedTeams || []),
    updatedAt: latest.updatedAt || String(value?.updatedAt || '').trim(),
    updatedBy: latest.updatedBy || String(value?.updatedBy || '').trim(),
    expiresAt: latest.expiresAt || String(value?.expiresAt || '').trim(),
    history
  };
}

function getDashboardMessageBoardState() {
  const normalized = normalizeDashboardMessageBoard(state.dashboardMessageBoard || {});
  state.dashboardMessageBoard = normalized;
  return normalized;
}

function renderDashboardMessageTimeline(messageBoardState, user) {
  const history = (Array.isArray(messageBoardState?.history) ? messageBoardState.history : [])
    .filter((entry) => canUserViewDashboardMessage(user, entry))
    .sort((left, right) => String(right.updatedAt || '').localeCompare(String(left.updatedAt || '')));
  const isCollapsed = Boolean(state.ui.dashboardMessageTimelineCollapsed);
  const canDeleteMessages = isAdminUser(user);
  return `
    <div class="panel" style="margin-bottom:16px; border-color:#7AACAF;">
      <div class="row" style="justify-content:space-between; align-items:center; gap:8px; margin-bottom:${isCollapsed ? '0' : '8px'};">
        <div>
          <h2 style="margin:0;">Message board timeline</h2>
          <div class="muted">${history.length} message${history.length === 1 ? '' : 's'}</div>
        </div>
        <button type="button" id="toggle-dashboard-message-timeline" class="secondary" title="${isCollapsed ? 'Expand timeline' : 'Collapse timeline'}" aria-label="${isCollapsed ? 'Expand timeline' : 'Collapse timeline'}">${isCollapsed ? '\u25B6' : '\u25BC'}</button>
      </div>
      ${isCollapsed ? '' : `<div class="stack" style="gap:8px;">
        ${history.map((entry) => `
          <div class="card" style="padding:10px 12px;">
            <div style="white-space:pre-wrap;">${escapeHtml(entry.text)}</div>
            <div class="row" style="justify-content:space-between; align-items:center; gap:8px; margin-top:8px;">
              <div class="muted">Posted ${escapeHtml(entry.updatedAt ? new Date(entry.updatedAt).toLocaleString() : 'Unknown')}${entry.updatedBy ? ` by ${escapeHtml(entry.updatedBy)}` : ''}${entry.expiresAt ? ` · Expires ${escapeHtml(new Date(entry.expiresAt).toLocaleString())}` : ''}${entry.expiresAt && new Date(entry.expiresAt).getTime() <= Date.now() ? ' · Expired' : ''}</div>
              ${canDeleteMessages ? `<button type="button" class="danger" data-delete-dashboard-message="${escapeHtml(entry.id)}" style="padding:4px 8px; font-size:12px;">Delete</button>` : ''}
            </div>
          </div>
        `).join('') || '<div class="muted">No messages have been posted for your team yet.</div>'}
      </div>`}
    </div>
  `;
}

function getAllowedDashboardMessageTeamsForUser(user) {
  const userDepartment = getUserDepartment(user);
  if (userDepartment === 'Box Office') {
    return ['Box Office'];
  }
  return [...getTeamCatalog()];
}

function getDashboardMessageRecipientEmails(selectedTeams) {
  const normalizedTeams = normalizeManagedTeams(selectedTeams);
  if (normalizedTeams.length === 0) {
    return [];
  }
  const allowedTeamSet = new Set(normalizedTeams);
  const emails = state.agents
    .filter((agent) => allowedTeamSet.has(normalizeTeamLabel(agent?.team)))
    .map((agent) => getAgentAccountEmail(agent?.id))
    .map((email) => normalizeEmail(email))
    .filter(Boolean);
  return Array.from(new Set(emails));
}

function canUserViewDashboardMessage(user, messageBoardState) {
  if (!messageBoardState?.text) return false;
  const expiresAt = new Date(String(messageBoardState.expiresAt || '')).getTime();
  if (!isAdminUser(user) && Number.isFinite(expiresAt) && expiresAt <= Date.now()) return false;
  const selectedTeams = normalizeManagedTeams(messageBoardState.selectedTeams || []);
  if (selectedTeams.length === 0) return true;
  if (getUserDepartment(user) === 'Box Office') {
    return selectedTeams.length > 0 && selectedTeams.every((team) => team === 'Box Office');
  }
  if (isAdminUser(user)) return true;
  if (isTeamLeadUser(user)) {
    const managedTeams = getManagedTeamsForUser(user);
    return managedTeams.some((team) => selectedTeams.includes(team));
  }
  const currentAgentTeam = normalizeManagedTeamValue(getAgent(Number(user?.agentId))?.team || '');
  if (!currentAgentTeam) return false;
  return selectedTeams.includes(currentAgentTeam);
}

function showPendingDashboardMessagePopup(user) {
  if (!isAgentLikeUser(user)) return;
  const messageBoardState = getDashboardMessageBoardState();
  if (!canUserViewDashboardMessage(user, messageBoardState) || !messageBoardState.updatedAt) return;

  const userKey = String(user?.id || user?.agentId || user?.username || '').trim();
  if (!userKey) return;
  let seenMessages = {};
  try {
    seenMessages = JSON.parse(localStorage.getItem(dashboardMessageSeenKey) || '{}');
  } catch {
    seenMessages = {};
  }

  const messageVersion = `${messageBoardState.updatedAt}|${messageBoardState.text}`;
  if (seenMessages[userKey] === messageVersion) return;
  seenMessages[userKey] = messageVersion;
  safeSetLocalStorage(dashboardMessageSeenKey, JSON.stringify(seenMessages));

  const postedBy = messageBoardState.updatedBy ? `\n\nPosted by: ${messageBoardState.updatedBy}` : '';
  alert(`New dashboard message:\n\n${messageBoardState.text}${postedBy}`);
}

function showPendingCancellationPopup(user) {
  if (!canManageAvailability(user)) return;
  const userKey = String(user?.id || user?.username || '').trim();
  if (!userKey) return;

  let seenByUser = {};
  try {
    const stored = JSON.parse(localStorage.getItem(cancellationNoticesSeenKey) || '{}');
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) seenByUser = stored;
  } catch (error) {
    console.warn('Unable to read seen cancellation notices.', error);
  }
  const seen = new Set(Array.isArray(seenByUser[userKey]) ? seenByUser[userKey] : []);
  const departmentScope = getUserDepartment(user);
  const notices = getAllAvailabilityRequests().filter((request) => (
    request.notifyAdminOfCancellation
    && request.agentDeletedAt
    && isAgentInDepartmentScope(request.agentId || request.agentDeletedByAgentId, departmentScope)
    && !seen.has(`${request.id}|${request.agentDeletedAt}`)
  ));
  if (notices.length === 0) return;

  const details = notices.map((request) => {
    const name = getAgent(request.agentId || request.agentDeletedByAgentId)?.name || request.requesterName || 'Agent';
    const type = request.unavailabilityType || 'Availability';
    const date = request.unavailableDate || 'date not set';
    const time = `${request.unavailableStart || '--:--'} - ${request.unavailableEnd || '--:--'}`;
    const approval = request.agentCanceledAfterApproval ? ' (previously approved)' : '';
    return `${name}: ${type}, ${date}, ${time}${approval}`;
  }).join('\n');
  alert(`Agent request cancellation${notices.length === 1 ? '' : 's'}:\n\n${details}`);
  notices.forEach((request) => seen.add(`${request.id}|${request.agentDeletedAt}`));
  seenByUser[userKey] = Array.from(seen);
  if (!safeSetLocalStorage(cancellationNoticesSeenKey, JSON.stringify(seenByUser))) {
    console.warn('Unable to save seen cancellation notices; they may appear again.');
  }
}

function getManagedTeamsForUser(user) {
  return normalizeManagedTeams(user?.managedTeams || []);
}

function getUserDepartment(user) {
  if (!user) return '';
  if (user.agentId) {
    return normalizeDepartment(getAgent(Number(user.agentId))?.department);
  }
  return normalizeDepartment(user.department);
}

function getCurrentUserDepartmentScope() {
  return getUserDepartment(getCurrentUser());
}

function isAgentInDepartmentScope(agentOrId, departmentScope) {
  if (!departmentScope) return true;
  const agent = (agentOrId && typeof agentOrId === 'object') ? agentOrId : getAgent(agentOrId);
  if (!agent) return false;
  const agentDepartment = normalizeDepartment(agent.department);
  return agentDepartment === departmentScope;
}

function getManagersForTeam(teamName) {
  const normalizedTeam = normalizeManagedTeamValue(teamName);
  if (!normalizedTeam) return [];
  return (Array.isArray(authUsers) ? authUsers : []).filter((user) => {
    if (!isAdminUser(user) && !isTeamLeadUser(user)) return false;
    return getManagedTeamsForUser(user).includes(normalizedTeam);
  });
}

function getTeamManagerSummary(teamName) {
  const managers = getManagersForTeam(teamName);
  if (managers.length === 0) return 'No assigned manager';
  return managers.map((manager) => String(manager?.name || manager?.username || 'Manager').trim()).join(', ');
}

function getAgentManagerSummary(agent) {
  const directManagerId = Number(agent?.managerId) || 0;
  if (directManagerId) {
    const directManager = authUsers.find((user) => Number(user.id) === directManagerId);
    if (directManager) return String(directManager.name || directManager.username || 'Manager').trim();
  }
  return getTeamManagerSummary(agent?.team);
}

function normalizeMaxInOfficeShifts(value) {
  if (value === '' || value === null || typeof value === 'undefined') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.floor(parsed);
}

function normalizeMaxShiftsPerWeek(value) {
  if (value === '' || value === null || typeof value === 'undefined') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.floor(parsed);
}

function normalizeAttendancePoints(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.floor(parsed);
}

function normalizePronouns(value) {
  return String(value || '').trim().slice(0, 80);
}

function normalizeEmploymentType(value) {
  const employmentType = String(value || '').trim();
  return ['Full Time', 'Part Time'].includes(employmentType) ? employmentType : '';
}

function normalizeShiftboardId(value) {
  return String(value || '').trim().slice(0, 80);
}

function normalizeAgentLocation(value, catalog = null) {
  const normalized = String(value || '').trim().toLowerCase();
  if (!normalized) return '';
  const locations = Array.isArray(catalog) ? catalog : getAgentLocationCatalog();
  return locations.find((location) => location.toLowerCase() === normalized) || '';
}

function normalizeAgentSkills(value) {
  const allowedSkills = new Set(agentSkillOptions.map((skill) => skill.value));
  const skillOrder = new Map(agentSkillOptions.map((skill, index) => [skill.value, index]));
  const source = Array.isArray(value) ? value : [];
  const normalizedSkills = source
    .map((skill) => String(skill || '').trim().toLowerCase())
    .filter((skill) => allowedSkills.has(skill));
  return Array.from(new Set(normalizedSkills)).sort((left, right) => {
    const leftIndex = skillOrder.has(left) ? skillOrder.get(left) : Number.MAX_SAFE_INTEGER;
    const rightIndex = skillOrder.has(right) ? skillOrder.get(right) : Number.MAX_SAFE_INTEGER;
    return leftIndex - rightIndex;
  });
}

function agentHasSkill(agentId, skillValue) {
  const agentSkills = normalizeAgentSkills(getAgent(agentId)?.skills);
  return agentSkills.includes(String(skillValue || '').trim().toLowerCase());
}

function shiftRequiresBoothDutySkill(shift) {
  const roleText = String(shift?.role || '').trim().toLowerCase();
  return roleText.includes('booth duty');
}

function canAssignAgentToShiftRole(agentId, role) {
  const normalizedAgentId = Number(agentId);
  if (!Number.isFinite(normalizedAgentId) || normalizedAgentId <= 0) {
    return true;
  }
  if (!shiftRequiresBoothDutySkill({ role })) {
    return true;
  }
  return agentHasSkill(normalizedAgentId, boothDutySkillValue);
}

function getAgentSkillLabels(skills) {
  const selectedSkills = normalizeAgentSkills(skills);
  return selectedSkills
    .map((skillValue) => agentSkillOptions.find((skill) => skill.value === skillValue)?.label || '')
    .filter(Boolean);
}

function getAgentSkillsSummary(skills) {
  const labels = getAgentSkillLabels(skills);
  return labels.length ? labels.join(', ') : 'None assigned';
}

function parseCurrencyAmount(value) {
  const normalized = String(value || '').trim().replace(/[$,\s]/g, '');
  if (!normalized) return 0;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : NaN;
}

function normalizeBlackoutDateEntries(value) {
  const source = Array.isArray(value)
    ? value
    : String(value || '').split(/[\s,]+/);
  const seenKeys = new Set();
  const normalized = [];
  source.forEach((item) => {
    let dateValue = '';
    let department = '';
    if (item && typeof item === 'object') {
      dateValue = String(item.date || '').trim().slice(0, 10);
      department = normalizeDepartment(item.department);
    } else {
      dateValue = String(item || '').trim().slice(0, 10);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateValue)) return;
    const key = `${dateValue}|${department}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    normalized.push({ date: dateValue, department });
  });
  return normalized.sort((left, right) => left.date.localeCompare(right.date) || left.department.localeCompare(right.department));
}

function normalizeBlackoutDates(value) {
  const uniqueDates = new Set(normalizeBlackoutDateEntries(value).map((entry) => entry.date));
  return Array.from(uniqueDates).sort((left, right) => left.localeCompare(right));
}

function isDateEntryInDepartmentScope(entryDepartment, departmentScope) {
  if (!departmentScope) return true;
  if (!entryDepartment) return true;
  return entryDepartment === departmentScope;
}

function getBlackoutDatesForScope(departmentScope, source = state.blackoutDates) {
  const scopedEntries = normalizeBlackoutDateEntries(source)
    .filter((entry) => isDateEntryInDepartmentScope(entry.department, departmentScope));
  const uniqueDates = new Set(scopedEntries.map((entry) => entry.date));
  return Array.from(uniqueDates).sort((left, right) => left.localeCompare(right));
}

function updateBlackoutDateDepartment(date, oldDepartment, newDepartment) {
  const normalizedDate = String(date || '').trim().slice(0, 10);
  const normalizedOldDepartment = normalizeDepartment(oldDepartment);
  const normalizedNewDepartment = normalizeDepartment(newDepartment);
  state.blackoutDates = normalizeBlackoutDateEntries(state.blackoutDates).map((entry) => (
    entry.date === normalizedDate && entry.department === normalizedOldDepartment
      ? { date: normalizedDate, department: normalizedNewDepartment }
      : entry
  ));
}

function removeBlackoutDateEntry(date, department) {
  const normalizedDate = String(date || '').trim().slice(0, 10);
  const normalizedDepartment = normalizeDepartment(department);
  state.blackoutDates = normalizeBlackoutDateEntries(state.blackoutDates).filter((entry) => (
    !(entry.date === normalizedDate && entry.department === normalizedDepartment)
  ));
}

function isValidHolidayDateTime(value) {
  const match = String(value || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!match) return false;
  const [, yearValue, monthValue, dayValue, hourValue, minuteValue] = match;
  const year = Number(yearValue);
  const month = Number(monthValue);
  const day = Number(dayValue);
  const hour = Number(hourValue);
  const minute = Number(minuteValue);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day
    && hour <= 23
    && minute <= 59;
}

function normalizeHolidayEntries(value) {
  if (!Array.isArray(value)) return [];
  return value.reduce((holidays, item) => {
    if (!item || typeof item !== 'object') return holidays;
    const start = String(item.start || '').trim().slice(0, 16);
    const end = String(item.end || '').trim().slice(0, 16);
    if (!isValidHolidayDateTime(start) || !isValidHolidayDateTime(end) || end <= start) return holidays;
    holidays.push({
      id: String(item.id || `${start}|${end}`),
      name: String(item.name || '').trim().slice(0, 120) || 'Holiday',
      start,
      end
    });
    return holidays;
  }, []).sort((left, right) => left.start.localeCompare(right.start) || left.end.localeCompare(right.end));
}

function getHolidayConflictForShift(shift, holidays = state.holidays) {
  const date = String(shift?.date || '').trim().slice(0, 10);
  const startTime = normalizeTimeInputValue(shift?.start);
  const endTime = normalizeTimeInputValue(shift?.end);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !startTime || !endTime || toMinutes(endTime) <= toMinutes(startTime)) {
    return null;
  }
  const shiftStart = `${date}T${startTime}`;
  const shiftEnd = `${date}T${endTime}`;
  if (shiftEnd <= shiftStart) return null;
  return normalizeHolidayEntries(holidays).find((holiday) => shiftStart < holiday.end && holiday.start < shiftEnd) || null;
}

function getShiftsOverlappingHoliday(holiday, shifts = state.shifts) {
  return shifts.filter((shift) => {
    const date = String(shift?.date || '').trim().slice(0, 10);
    const startTime = normalizeTimeInputValue(shift?.start);
    const endTime = normalizeTimeInputValue(shift?.end);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !startTime || !endTime || toMinutes(endTime) <= toMinutes(startTime)) {
      return false;
    }
    const shiftStart = `${date}T${startTime}`;
    const shiftEnd = `${date}T${endTime}`;
    return shiftStart < holiday.end && holiday.start < shiftEnd;
  });
}

function getHolidaysForDate(dateValue) {
  const date = String(dateValue || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
  const [year, month, day] = date.split('-').map(Number);
  const nextDate = new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
  const dayStart = `${date}T00:00`;
  const nextDayStart = `${nextDate}T00:00`;
  return normalizeHolidayEntries(state.holidays)
    .filter((holiday) => holiday.start < nextDayStart && holiday.end > dayStart)
    .map((holiday) => {
      const start = holiday.start > dayStart ? holiday.start : dayStart;
      const end = holiday.end < nextDayStart ? holiday.end : nextDayStart;
      return {
        ...holiday,
        dayTime: start === dayStart && end === nextDayStart
          ? 'All day'
          : `${formatTime12Hour(start.slice(11))} – ${end === nextDayStart ? 'Midnight' : formatTime12Hour(end.slice(11))}`
      };
    });
}

function renderHolidayCalendarMarkers(dateValue) {
  const holidays = getHolidaysForDate(dateValue);
  if (holidays.length === 0) return '';
  return `
    <div style="display:grid; gap:4px; margin-top:6px;">
      ${holidays.map((holiday) => `
        <div class="holiday-calendar-marker" title="${escapeHtml(holiday.name)}: ${escapeHtml(holiday.dayTime)}" style="display:block; padding:5px 7px; border-radius:8px; background:#67E8F9; color:#083344; border:1px solid #22D3EE; font-size:0.72rem;">
          <strong>${escapeHtml(holiday.name)}</strong><br />${escapeHtml(holiday.dayTime)}
        </div>
      `).join('')}
    </div>
  `;
}

function isBlackoutDate(dateValue, departmentScope = getCurrentUserDepartmentScope()) {
  const normalizedDate = String(dateValue || '').trim().slice(0, 10);
  if (!normalizedDate) return false;
  return getBlackoutDatesForScope(departmentScope).includes(normalizedDate);
}

function getUpcomingBlackoutDates(dates) {
  const todayIso = getCurrentLocalIsoDate();
  return normalizeBlackoutDates(dates).filter((dateValue) => dateValue >= todayIso);
}

function getBlackoutDateMarker(dateValue, departmentScope = getCurrentUserDepartmentScope()) {
  if (!isBlackoutDate(dateValue, departmentScope)) {
    return '';
  }
  return '<div class="chip" style="margin-top:6px; background:#000; color:#fff; border:1px solid rgba(255,255,255,0.2);">Blackout date</div>';
}


function getClickableAvailabilityMarkerHtml(requests, label, styleValue, markerLabel = '') {
  const requestIds = (Array.isArray(requests) ? requests : [])
    .map((request) => Number(request?.id))
    .filter((requestId) => Number.isFinite(requestId));
  if (requestIds.length === 0) {
    return '';
  }
  const idsValue = requestIds.join(',');
  const modalLabel = markerLabel || label;
  return `<button type="button" class="chip" data-open-availability-marker="${escapeHtml(idsValue)}" data-open-availability-marker-label="${escapeHtml(modalLabel)}" style="${styleValue}; cursor:pointer; justify-content:center; font-size:0.75rem; padding:3px 8px; border-radius:999px; font-weight:600;" title="View ${escapeHtml(modalLabel)}">${escapeHtml(label)}</button>`;
}

function getAvailabilityRequestViewerLabel(request) {
  const currentUser = getCurrentUser();
  if (isAdminUser(currentUser) || isAdminAssistantUser(currentUser) || isAdminAssistantProfilesUser(currentUser)) {
    return String(getAgent(request?.agentId)?.name || request?.requesterName || 'Unknown').trim() || 'Unknown';
  }
  return 'Anonymous agent';
}

function canViewAvailabilityRequestOnAgentCalendar(request, user = getCurrentUser()) {
  if (!request || isAdminUser(user) || isAdminAssistantUser(user) || isAdminAssistantProfilesUser(user)) {
    return true;
  }
  return isAgentLikeUser(user) && Number.isFinite(Number(user.agentId));
}

function canViewAvailabilityRequestPrivateDetails(request, user = getCurrentUser()) {
  if (!request || !user) return false;
  if (isAdminUser(user) || isAdminAssistantUser(user) || isAdminAssistantProfilesUser(user)) return true;
  return isAgentLikeUser(user)
    && Number.isFinite(Number(user.agentId))
    && Number(request.agentId) === Number(user.agentId);
}

function getAvailabilityCalendarMarkers(dateValue) {
  const normalizedDate = String(dateValue || '').trim().slice(0, 10);
  if (!normalizedDate) return '';
  const requests = getAllAvailabilityRequests()
    .filter(isAvailabilityRequestActive)
    .filter((request) => isAgentInDepartmentScope(request?.agentId, getCurrentUserDepartmentScope()))
    .filter((request) => canViewAvailabilityRequestOnAgentCalendar(request))
    .filter((request) => String(request?.unavailableDate || '').slice(0, 10) === normalizedDate)
    .sort((left, right) => String(left?.requestedAt || '').localeCompare(String(right?.requestedAt || '')));

  if (requests.length === 0) return '';

  const categories = [
    {
      key: 'pto',
      label: 'PTO',
      style: 'background:#AB5C57; color:#FFF1EF; border:1px solid rgba(255,255,255,0.2);',
      match: (request) => String(request?.unavailabilityType || '').trim() === 'PTO'
    },
    {
      key: 'one-time-availability',
      label: 'One-time availability',
      style: 'background:#F4A997; color:#4A2F2A; border:1px solid rgba(74,47,42,0.2);',
      match: (request) => String(request?.unavailabilityType || '').trim() !== 'PTO' && String(request?.recurrenceType || '').trim().toLowerCase() !== 'weekly'
    },
    {
      key: 'repeating-availability',
      label: 'Repeating availability',
      style: 'background:#D6C7E8; color:#3D2F52; border:1px solid rgba(61,47,82,0.24);',
      match: (request) => String(request?.unavailabilityType || '').trim() !== 'PTO' && String(request?.recurrenceType || '').trim().toLowerCase() === 'weekly'
    }
  ];

  const markerHtml = categories.map((cat) => {
    const matchingRequests = requests.filter(cat.match);
    if (matchingRequests.length === 0) return '';

    const pendingCount = matchingRequests.filter((r) => normalizeAvailabilityRequestStatus(r?.status) === 'pending').length;
    let labelCount = `${matchingRequests.length}`;
    if (pendingCount > 0) {
      labelCount = pendingCount === matchingRequests.length
        ? `${matchingRequests.length} pending`
        : `${matchingRequests.length} â€¢ ${pendingCount} pending`;
    }
    const label = `${cat.label} (${labelCount})`;
    const modalLabel = `${cat.label} - ${normalizedDate}`;
    return getClickableAvailabilityMarkerHtml(matchingRequests, label, cat.style, modalLabel);
  }).filter(Boolean).join('');

  return markerHtml ? `<div style="display:flex; flex-direction:column; gap:4px; margin-top:6px;">${markerHtml}</div>` : '';
}

function getPtoDateMarkers(dateValue) {
  const normalizedDate = String(dateValue || '').trim().slice(0, 10);
  if (!normalizedDate) {
    return '';
  }

  const approvedPtoRequests = getAllAvailabilityRequests()
    .filter((request) => normalizeAvailabilityRequestStatus(request?.status) === 'approved')
    .filter((request) => String(request?.unavailabilityType || '').trim() === 'PTO')
    .filter((request) => isAgentInDepartmentScope(request?.agentId, getCurrentUserDepartmentScope()))
    .filter((request) => String(request?.unavailableDate || '').slice(0, 10) === normalizedDate)
    .sort((left, right) => {
      const leftName = String(getAgent(left?.agentId)?.name || left?.requesterName || '').trim();
      const rightName = String(getAgent(right?.agentId)?.name || right?.requesterName || '').trim();
      return leftName.localeCompare(rightName, undefined, { sensitivity: 'base' });
    });

  if (approvedPtoRequests.length === 0) {
    return '';
  }

  const requestsByLabel = new Map();
  approvedPtoRequests.forEach((request) => {
    const agentName = String(getAgent(request?.agentId)?.name || request?.requesterName || 'Agent').trim() || 'Agent';
    const label = `${agentName} PTO`;
    const existing = requestsByLabel.get(label) || [];
    existing.push(request);
    requestsByLabel.set(label, existing);
  });

  const markerHtml = Array.from(requestsByLabel.entries())
    .map(([label, matchingRequests]) => getClickableAvailabilityMarkerHtml(matchingRequests, label, 'background:#AB5C57; color:#FFF1EF; border:1px solid rgba(255,255,255,0.2);'))
    .filter(Boolean)
    .join('');

  return markerHtml ? `<div style="display:flex; flex-direction:column; gap:4px; margin-top:6px;">${markerHtml}</div>` : '';
}

function getPtoApprovalCapacityWarnings(requestsToApprove, allRequests, departmentScope) {
  const approvedAgentsByDate = new Map();
  const agentsBeingApprovedByDate = new Map();
  const addAgentForDate = (agentsByDate, dateValue, agentId) => {
    const normalizedDate = String(dateValue || '').slice(0, 10);
    const normalizedAgentId = Number(agentId);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(normalizedDate) || !Number.isFinite(normalizedAgentId) || normalizedAgentId <= 0) return;
    const agents = agentsByDate.get(normalizedDate) || new Set();
    agents.add(normalizedAgentId);
    agentsByDate.set(normalizedDate, agents);
  };

  allRequests
    .filter((request) => normalizeAvailabilityRequestStatus(request?.status) === 'approved')
    .filter((request) => String(request?.unavailabilityType || '').trim() === 'PTO')
    .filter((request) => isAgentInDepartmentScope(request?.agentId, departmentScope))
    .forEach((request) => addAgentForDate(approvedAgentsByDate, request?.unavailableDate, request?.agentId));

  requestsToApprove
    .filter((request) => normalizeAvailabilityRequestStatus(request?.status) === 'pending')
    .filter((request) => String(request?.unavailabilityType || '').trim() === 'PTO')
    .filter((request) => isAgentInDepartmentScope(request?.agentId, departmentScope))
    .forEach((request) => addAgentForDate(agentsBeingApprovedByDate, request?.unavailableDate, request?.agentId));

  return Array.from(agentsBeingApprovedByDate.entries())
    .map(([date, incomingAgents]) => {
      const alreadyApprovedAgents = approvedAgentsByDate.get(date) || new Set();
      const additionalAgents = Array.from(incomingAgents).filter((agentId) => !alreadyApprovedAgents.has(agentId));
      return {
        date,
        approvedCount: alreadyApprovedAgents.size,
        resultingCount: alreadyApprovedAgents.size + additionalAgents.length,
        additionalAgentNames: additionalAgents.map((agentId) => getAgent(agentId)?.name || 'Agent')
      };
    })
    .filter((entry) => entry.resultingCount > 2 && entry.additionalAgentNames.length > 0)
    .sort((left, right) => left.date.localeCompare(right.date));
}

function isRecurringAvailabilityRequestActive(request, referenceDateValue = '') {
  const normalizedStatus = normalizeAvailabilityRequestStatus(request?.status);
  if (normalizedStatus !== 'pending' && normalizedStatus !== 'approved') {
    return false;
  }
  if (String(request?.unavailabilityType || '').trim() !== 'Availability') {
    return false;
  }
  if (String(request?.recurrenceType || '').trim() !== 'weekly') {
    return false;
  }
  const recurrenceEndDate = String(request?.recurrenceEndDate || request?.unavailableDate || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(recurrenceEndDate)) {
    return false;
  }
  const referenceDate = String(referenceDateValue || getCurrentLocalIsoDate()).slice(0, 10);
  return recurrenceEndDate >= referenceDate;
}

function getRecurringAvailabilityDateMarkers(dateValue) {
  const normalizedDate = String(dateValue || '').trim().slice(0, 10);
  if (!normalizedDate) {
    return '';
  }

  const recurringAvailabilityRequests = getAllAvailabilityRequests()
    .filter((request) => isRecurringAvailabilityRequestActive(request, normalizedDate))
    .filter((request) => isAgentInDepartmentScope(request?.agentId, getCurrentUserDepartmentScope()))
    .filter((request) => String(request?.unavailableDate || '').slice(0, 10) === normalizedDate)
    .sort((left, right) => {
      const leftName = String(getAgent(left?.agentId)?.name || left?.requesterName || '').trim();
      const rightName = String(getAgent(right?.agentId)?.name || right?.requesterName || '').trim();
      return leftName.localeCompare(rightName, undefined, { sensitivity: 'base' });
    });

  if (recurringAvailabilityRequests.length === 0) {
    return '';
  }

  const requestsByLabel = new Map();
  recurringAvailabilityRequests.forEach((request) => {
    const agentName = String(getAgent(request?.agentId)?.name || request?.requesterName || 'Agent').trim() || 'Agent';
    const label = `${agentName} recurring availability`;
    const existing = requestsByLabel.get(label) || [];
    existing.push(request);
    requestsByLabel.set(label, existing);
  });

  const markerHtml = Array.from(requestsByLabel.entries())
    .map(([label, matchingRequests]) => getClickableAvailabilityMarkerHtml(matchingRequests, label, 'background:#FDD592; color:#4B3A1F; border:1px solid rgba(75,58,31,0.25);'))
    .filter(Boolean)
    .join('');

  return markerHtml ? `<div style="display:flex; flex-direction:column; gap:4px; margin-top:6px;">${markerHtml}</div>` : '';
}

function getActiveRecurringAvailabilityGroupsForAgent(agentId, referenceDateValue = '') {
  const normalizedAgentId = Number(agentId);
  if (!Number.isFinite(normalizedAgentId)) {
    return [];
  }

  const referenceDate = String(referenceDateValue || getCurrentLocalIsoDate()).slice(0, 10);
  const groupedRequests = new Map();

  getAllAvailabilityRequests()
    .filter((request) => Number(request?.agentId) === normalizedAgentId)
    .filter((request) => isRecurringAvailabilityRequestActive(request, referenceDate))
    .forEach((request) => {
      const recurrenceDay = days.includes(String(request?.recurrenceDay || ''))
        ? String(request.recurrenceDay)
        : getDayFromDate(String(request?.unavailableDate || '').slice(0, 10));
      const recurrenceEndDate = String(request?.recurrenceEndDate || request?.unavailableDate || '').slice(0, 10);
      const groupKey = String(request?.recurrenceGroupId || `${normalizedAgentId}-${recurrenceDay}-${request?.unavailableStart || ''}-${request?.unavailableEnd || ''}-${recurrenceEndDate}`);
      const requestDate = String(request?.unavailableDate || '').slice(0, 10);
      const normalizedStatus = normalizeAvailabilityRequestStatus(request?.status);

      if (!groupedRequests.has(groupKey)) {
        groupedRequests.set(groupKey, {
          id: groupKey,
          recurrenceDay,
          unavailableStart: String(request?.unavailableStart || ''),
          unavailableEnd: String(request?.unavailableEnd || ''),
          firstDate: requestDate,
          recurrenceEndDate,
          statuses: new Set([normalizedStatus])
        });
        return;
      }

      const existing = groupedRequests.get(groupKey);
      existing.statuses.add(normalizedStatus);
      if (requestDate && (!existing.firstDate || requestDate < existing.firstDate)) {
        existing.firstDate = requestDate;
      }
      if (recurrenceEndDate && (!existing.recurrenceEndDate || recurrenceEndDate > existing.recurrenceEndDate)) {
        existing.recurrenceEndDate = recurrenceEndDate;
      }
    });

  return Array.from(groupedRequests.values())
    .map((group) => ({
      ...group,
      status: group.statuses.has('pending') ? 'pending' : 'approved'
    }))
    .sort((left, right) => {
      const endCompare = String(left.recurrenceEndDate || '').localeCompare(String(right.recurrenceEndDate || ''));
      if (endCompare !== 0) return endCompare;
      const dayCompare = String(left.recurrenceDay || '').localeCompare(String(right.recurrenceDay || ''));
      if (dayCompare !== 0) return dayCompare;
      return String(left.unavailableStart || '').localeCompare(String(right.unavailableStart || ''));
    });
}

function getAgentAccountEmail(agentId) {
  const agent = getAgent(agentId);
  const agentEmail = normalizeEmail(agent?.email || '');
  if (agentEmail) {
    return agentEmail;
  }
  return normalizeEmail(getUserByAgentId(agentId)?.email || '');
}

function reconcileAgentEmailsWithAuthUsers() {
  let didChange = false;
  const linkedUsersByAgentId = new Map(
    authUsers
      .filter((user) => isAgentLikeUser(user) && Number.isFinite(Number(user.agentId)))
      .map((user) => [String(user.agentId), user])
  );

  state.agents = state.agents.map((agent) => {
    const linkedUser = linkedUsersByAgentId.get(String(agent.id));
    const agentEmail = normalizeEmail(agent.email || '');
    const linkedUserEmail = normalizeEmail(linkedUser?.email || '');

    if (agentEmail && linkedUser && !linkedUserEmail) {
      const profileUpdatedAt = agent.profileUpdatedAt || agent.updatedAt || getCurrentIsoTimestamp();
      authUsers = authUsers.map((user) => user.id === linkedUser.id
        ? { ...user, email: agentEmail, updatedAt: profileUpdatedAt, profileUpdatedAt }
        : user);
      didChange = true;
      return { ...agent, email: agentEmail, updatedAt: profileUpdatedAt, profileUpdatedAt };
    }

    if (linkedUser && linkedUserEmail !== agentEmail) {
      didChange = true;
      const profileUpdatedAt = linkedUser.profileUpdatedAt || linkedUser.updatedAt || agent.profileUpdatedAt || getCurrentIsoTimestamp();
      return { ...agent, email: linkedUserEmail, updatedAt: profileUpdatedAt, profileUpdatedAt };
    }

    if (!agentEmail && linkedUserEmail) {
      didChange = true;
      const profileUpdatedAt = linkedUser.profileUpdatedAt || linkedUser.updatedAt || agent.profileUpdatedAt || getCurrentIsoTimestamp();
      return { ...agent, email: linkedUserEmail, updatedAt: profileUpdatedAt, profileUpdatedAt };
    }

    return agent;
  });

  return didChange;
}

function normalizeTemplates(templates, roleCatalog = roleOptions, locationCatalog = shiftLocationOptions) {
  const defaultTemplates = createDefaultState().templates;
  const normalizedRoles = normalizeRoleCatalog(roleCatalog);
  const normalizedLocations = normalizeLocationCatalog(locationCatalog);
  if (!Array.isArray(templates)) {
    return defaultTemplates.map((template) => ({
      ...template,
      active: template?.active !== false
    }));
  }

  return templates.map((template) => {
    const requestedLocation = String(template?.location || '').trim();
    const normalizedStart = normalizeTimeInputValue(template?.start || '');
    const normalizedEnd = normalizeTimeInputValue(template?.end || '');
    return {
      ...template,
      active: template?.active !== false,
      start: normalizedStart || '08:00',
      end: normalizedEnd || '16:00',
      role: template?.role ? normalizeRoleLabel(template.role, normalizedRoles) : '',
      location: requestedLocation && normalizedLocations.includes(requestedLocation) ? requestedLocation : '',
      department: normalizeDepartment(template?.department)
    };
  });
}

function normalizePolicies(policies) {
  if (!Array.isArray(policies)) return [];
  return policies
    .map((policy) => ({
      id: Number(policy?.id) || createId(),
      name: String(policy?.name || '').trim(),
      mimeType: String(policy?.mimeType || 'application/octet-stream').trim(),
      legacyContentBase64: String(policy?.contentBase64 || '').trim(),
      sizeBytes: Number(policy?.sizeBytes) || 0,
      department: normalizeDepartment(policy?.department),
      uploadedAt: String(policy?.uploadedAt || '').trim() || new Date().toISOString()
    }))
    .filter((policy) => policy.name);
}

function loadState() {
  try {
    const saved = localStorage.getItem(storageKey);
    if (!saved) {
      return createDefaultState();
    }
    const parsed = JSON.parse(saved);
    const authUsersForLookup = loadAuthUsers();
    const normalizedRoleCatalog = normalizeRoleCatalog(parsed.roleCatalog);
    const normalizedLocationCatalog = normalizeLocationCatalog(parsed.locationCatalog);
    const normalizedAgentLocationCatalog = normalizeOptionCatalog(parsed.agentLocationCatalog, agentLocationOptions);
    const normalizedAgents = Array.isArray(parsed.agents)
      ? parsed.agents.map((agent) => {
          const maxInOfficeShiftsRaw = typeof agent.maxInOfficeShifts === 'undefined' ? null : agent.maxInOfficeShifts;
          const maxInOfficeShifts = normalizeMaxInOfficeShifts(maxInOfficeShiftsRaw);
          const maxShiftsPerWeek = normalizeMaxShiftsPerWeek(agent.maxShiftsPerWeek);
          const attendancePoints = normalizeAttendancePoints(agent.attendancePoints);
          const linkedUser = authUsersForLookup.find((user) => isAgentLikeUser(user) && Number(user.agentId) === Number(agent.id)) || null;
          const linkedUserPronouns = normalizePronouns(linkedUser?.pronouns || '');
          const pronouns = normalizePronouns(agent.pronouns || linkedUserPronouns);
          const shiftboardId = normalizeShiftboardId(agent.shiftboardId);
          const skills = normalizeAgentSkills(agent.skills);
          const linkedUserEmail = normalizeEmail(linkedUser?.email || '');
          return {
            ...agent,
            email: normalizeEmail(agent.email || linkedUserEmail),
            team: normalizeTeamLabel(agent.team),
            department: normalizeDepartment(agent.department),
            employmentType: normalizeEmploymentType(agent.employmentType),
            role: normalizeRoleLabel(agent.role, normalizedRoleCatalog),
            location: normalizeAgentLocation(agent.location, normalizedAgentLocationCatalog),
            attendancePoints,
            pronouns,
            shiftboardId,
            skills,
            maxInOfficeShifts,
            maxShiftsPerWeek
          };
        })
      : createDefaultState().agents;
    const roleByAgentId = normalizedAgents.reduce((acc, agent) => {
      acc[String(agent.id)] = agent.role;
      return acc;
    }, {});

    return {
      ...createDefaultState(),
      ...parsed,
      agents: normalizedAgents,
      templates: normalizeTemplates(parsed.templates, normalizedRoleCatalog, normalizedLocationCatalog),
      policies: normalizePolicies(parsed.policies),
      teamCatalog: normalizeTeamCatalog(parsed.teamCatalog),
      teamColors: parsed.teamColors && typeof parsed.teamColors === 'object' ? parsed.teamColors : createDefaultState().teamColors,
      teamDepartments: parsed.teamDepartments && typeof parsed.teamDepartments === 'object' && !Array.isArray(parsed.teamDepartments) ? parsed.teamDepartments : createDefaultState().teamDepartments,
      roleCatalog: normalizedRoleCatalog,
      locationCatalog: normalizedLocationCatalog,
      agentLocationCatalog: normalizedAgentLocationCatalog,
      agentLocationDepartments: parsed.agentLocationDepartments && typeof parsed.agentLocationDepartments === 'object' && !Array.isArray(parsed.agentLocationDepartments) ? parsed.agentLocationDepartments : createDefaultState().agentLocationDepartments,
      shifts: (Array.isArray(parsed.shifts)
        ? parsed.shifts.map((shift) => {
            const rawLocation = String(shift.location || '').trim();
          const rawRole = String(shift.role || '').trim();
            const linkedAgent = normalizedAgents.find((agent) => Number(agent.id) === Number(shift.agentId));
            const normalizedLocation = normalizedAgentLocationCatalog.includes(rawLocation)
              ? rawLocation
              : normalizeAgentLocation(linkedAgent?.location, normalizedAgentLocationCatalog);
            const normalizedVenue = String(shift.venue || '').trim()
              || (normalizedLocationCatalog.includes(rawLocation) ? rawLocation : '');
            const normalizedShift = {
              ...shift,
              location: normalizedLocation,
              venue: normalizedVenue,
              role: rawRole ? normalizeRoleLabel(rawRole, normalizedRoleCatalog) : '',
              status: shift.status === shiftStatuses.draft || shift.status === shiftStatuses.published
                ? shift.status
                : shiftStatuses.published
            };
            delete normalizedShift.title;
            delete normalizedShift.note;
            return normalizedShift;
          })
        : createDefaultState().shifts).filter((shift) => !isInOfficeRole(shift.role)),
      swapRequests: Array.isArray(parsed.swapRequests)
        ? parsed.swapRequests.map((request) => {
            const isCompleted = request.status === 'completed' || request.status === 'approved';
            const isRejected = request.status === 'rejected';
            return {
              ...request,
              fromApproved: typeof request.fromApproved === 'boolean' ? request.fromApproved : (isCompleted || (!isRejected && request.status === 'pending')),
              toApproved: typeof request.toApproved === 'boolean' ? request.toApproved : isCompleted,
              status: isCompleted ? 'completed' : (isRejected ? 'rejected' : 'pending')
            };
          })
        : createDefaultState().swapRequests,
      availabilityRequests: mergeAvailabilityRequests(
        Array.isArray(parsed.availabilityRequests) ? parsed.availabilityRequests : createDefaultState().availabilityRequests
      ),
      dashboardMessageBoard: normalizeDashboardMessageBoard(parsed.dashboardMessageBoard || createDefaultState().dashboardMessageBoard),
      blackoutDates: normalizeBlackoutDateEntries(parsed.blackoutDates),
      holidays: normalizeHolidayEntries(parsed.holidays),
      roleColors: parsed.roleColors && typeof parsed.roleColors === 'object' ? parsed.roleColors : createDefaultState().roleColors,
      agentLocationColors: parsed.agentLocationColors && typeof parsed.agentLocationColors === 'object' ? parsed.agentLocationColors : createDefaultState().agentLocationColors,
      roleDepartments: parsed.roleDepartments && typeof parsed.roleDepartments === 'object' && !Array.isArray(parsed.roleDepartments) ? parsed.roleDepartments : createDefaultState().roleDepartments,
      locationDepartments: parsed.locationDepartments && typeof parsed.locationDepartments === 'object' && !Array.isArray(parsed.locationDepartments) ? parsed.locationDepartments : createDefaultState().locationDepartments,
      ui: loadUiState(parsed.ui)
    };
  } catch {
    return createDefaultState();
  }
}

function getPersistableStateSnapshot() {
  state.availabilityRequests = getAllAvailabilityRequests();
  memoryAvailabilityInbox = state.availabilityRequests;
  const { ui, ...sharedState } = state;
  const sanitizedPolicies = sanitizePoliciesForStorage(sharedState.policies);
  sharedState.policies = sanitizedPolicies;
  state.policies = sanitizedPolicies;
  return {
    ...sharedState,
    availabilityRequests: state.availabilityRequests
  };
}

function saveState() {
  state.teamCatalog = normalizeTeamCatalog(Array.isArray(state.teamCatalog) && state.teamCatalog.length > 0 ? state.teamCatalog : teamOptions);
  teamOptions = [...state.teamCatalog];
  const persistableState = getPersistableStateSnapshot();
  const didSaveState = safeSetLocalStorage(storageKey, JSON.stringify(persistableState));
  const didSaveInbox = safeSetLocalStorage(availabilityInboxKey, JSON.stringify(state.availabilityRequests));
  const didSaveRequests = safeSetLocalStorage(availabilityRequestsKey, JSON.stringify(state.availabilityRequests));
  saveUiState();
  // The canonical state snapshot must remain usable even when an auxiliary request cache is full or unavailable.
  if (didSaveState) {
    queueImmediateBackendSnapshotSync();
  } else {
    // Keep shared schedule data durable when this browser's localStorage is full.
    void pushSharedKeyToBackend(storageKey, JSON.stringify(persistableState));
  }
  return didSaveState;
}

async function saveStateToBackendFallback() {
  const serializedState = JSON.stringify(getPersistableStateSnapshot());
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const didSave = await performSharedKeyPush(storageKey, serializedState);
    if (didSave) {
      return true;
    }
    if (attempt < 2) {
      await new Promise((resolve) => window.setTimeout(resolve, 750 * (attempt + 1)));
    }
  }
  return false;
}

function didPersistTemplates() {
  try {
    const savedState = localStorage.getItem(storageKey);
    if (!savedState) return false;
    const parsedState = JSON.parse(savedState);
    const savedTemplates = Array.isArray(parsedState?.templates) ? parsedState.templates : [];
    return JSON.stringify(savedTemplates) === JSON.stringify(state.templates);
  } catch {
    return false;
  }
}

function didPersistShifts() {
  try {
    const savedState = localStorage.getItem(storageKey);
    if (!savedState) return false;
    const parsedState = JSON.parse(savedState);
    const savedShifts = Array.isArray(parsedState?.shifts) ? parsedState.shifts : [];
    return JSON.stringify(savedShifts) === JSON.stringify(state.shifts);
  } catch {
    return false;
  }
}

function getAvailabilityRequestDate(request) {
  return (request?.unavailableDate || '').slice(0, 10) || (request?.requestedAt || '').slice(0, 10);
}

function getSwapRequestDate(request) {
  const fromShift = getShiftById(getSwapRequestFromShiftId(request));
  const toShift = getShiftById(getSwapRequestToShiftId(request));
  return (fromShift?.date || toShift?.date || request?.requestedAt || '').slice(0, 10);
}

function getSwapRequestFilterStatus(request) {
  const normalizedStatus = String(request?.status || 'pending').trim().toLowerCase();
  if (normalizedStatus === 'completed' || normalizedStatus === 'approved') return 'approved';
  if (normalizedStatus === 'rejected' || normalizedStatus === 'denied' || normalizedStatus === 'declined') return 'rejected';
  return 'pending';
}

function filterAvailabilityRequestsForAdminList(requests, filters = {}) {
  const from = String(filters.from || '').trim();
  const to = String(filters.to || '').trim();
  const agentId = String(filters.agentId || 'All');
  const status = String(filters.status || 'All');
  const type = String(filters.type || 'All');

  return (Array.isArray(requests) ? requests : []).filter((request) => {
    const requestDate = getAvailabilityRequestDate(request);
    const normalizedStatus = normalizeAvailabilityRequestStatus(request?.status);
    if (normalizedStatus === 'deleted') return false;
    const matchesFrom = !from || (requestDate && requestDate >= from);
    const matchesTo = !to || (requestDate && requestDate <= to);
    const matchesAgent = agentId === 'All' || String(request?.agentId || '') === agentId;
    const matchesStatus = status === 'All' || normalizedStatus === status;
    const matchesType = type === 'All' || getAvailabilityRequestTypeMeta(request).key === type;
    return matchesFrom && matchesTo && matchesAgent && matchesStatus && matchesType;
  });
}

function getAvailabilityRecurringSeriesKey(request) {
  const isRecurringAvailability = String(request?.unavailabilityType || '').trim() === 'Availability'
    && String(request?.recurrenceType || '').trim().toLowerCase() === 'weekly';
  if (!isRecurringAvailability) return '';

  const recurrenceDay = days.includes(String(request?.recurrenceDay || ''))
    ? String(request.recurrenceDay)
    : getDayFromDate(String(request?.unavailableDate || '').slice(0, 10));
  const recurrenceEndDate = String(request?.recurrenceEndDate || request?.unavailableDate || '').slice(0, 10);
  return String(request?.recurrenceGroupId || `${request?.agentId || 'agent'}-${recurrenceDay}-${request?.unavailableStart || ''}-${request?.unavailableEnd || ''}-${recurrenceEndDate}`);
}

function getAvailabilityRecurringSubmissionKey(request) {
  const submissionId = String(request?.recurrenceSubmissionId || '').trim();
  if (submissionId) return `submission:${submissionId}`;

  const requestedAt = String(request?.requestedAt || '').trim();
  if (!requestedAt) return `series:${getAvailabilityRecurringSeriesKey(request)}`;
  return [
    'legacy',
    request?.agentId || request?.requesterUserId || request?.requesterEmail || 'agent',
    requestedAt,
    request?.unavailableStart || '',
    request?.unavailableEnd || '',
    String(request?.recurrenceEndDate || request?.unavailableDate || '').slice(0, 10),
    request?.note || ''
  ].join('|');
}

function getAvailabilityRecurringSeriesRequestIds(seedRequest, requests = getAllAvailabilityRequests()) {
  const submissionKey = getAvailabilityRecurringSubmissionKey(seedRequest);
  if (!getAvailabilityRecurringSeriesKey(seedRequest)) {
    const singleId = Number(seedRequest?.id);
    return Number.isFinite(singleId) ? [singleId] : [];
  }
  return (Array.isArray(requests) ? requests : [])
    .filter((request) => normalizeAvailabilityRequestStatus(request?.status) !== 'deleted')
    .filter((request) => Boolean(getAvailabilityRecurringSeriesKey(request)))
    .filter((request) => getAvailabilityRecurringSubmissionKey(request) === submissionKey)
    .map((request) => Number(request?.id))
    .filter((id) => Number.isFinite(id));
}

function normalizeAvailabilityRequestIds(requestIds) {
  return Array.from(new Set((Array.isArray(requestIds) ? requestIds : [])
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value))));
}

function sendAvailabilityRequestActionNotifications(targetRequests, action) {
  const recipientGroups = new Map();

  targetRequests.forEach((request) => {
    const requestOwner = getUserByAgentId(request.agentId);
    const recipientEmail = String(request.requesterEmail || requestOwner?.email || '').trim();
    if (!recipientEmail) return;
    const recipientKey = recipientEmail.toLowerCase();
    if (!recipientGroups.has(recipientKey)) {
      recipientGroups.set(recipientKey, {
        email: recipientEmail,
        name: request.requesterName || requestOwner?.username || getAgent(request.agentId)?.name || 'Agent',
        requests: []
      });
    }
    recipientGroups.get(recipientKey).requests.push(request);
  });

  recipientGroups.forEach((recipient) => {
    const requestCount = recipient.requests.length;
    const requestLabel = requestCount === 1 ? 'request' : `${requestCount} requests`;
    const actionMeta = action === 'approved'
      ? {
          subject: 'Unavailability request approved',
          body: `Hi ${recipient.name}, your unavailability ${requestLabel} ${requestCount === 1 ? 'has' : 'have'} been approved.`,
          type: 'availability-approved'
        }
      : action === 'rejected'
        ? {
            subject: 'Unavailability request denied',
            body: `Hi ${recipient.name}, your unavailability ${requestLabel} ${requestCount === 1 ? 'was' : 'were'} denied by an admin.\n\nIf you have questions, contact your manager.`,
            type: 'availability-rejected'
          }
        : {
            subject: 'Unavailability submission deleted',
            body: `Hi ${recipient.name}, an admin deleted ${requestCount === 1 ? 'your unavailability submission' : `${requestCount} of your unavailability submissions`}.\n\nIf this was unexpected, contact your manager.`,
            type: 'availability-deleted'
          };

    sendEmailNotification({
      to: recipient.email,
      subject: actionMeta.subject,
      body: actionMeta.body,
      type: actionMeta.type
    });
  });

  return recipientGroups.size;
}

function approveAvailabilityRequestsByIds(requestIds) {
  if (!canManageAvailability(getCurrentUser())) return false;
  const ids = normalizeAvailabilityRequestIds(requestIds);
  if (ids.length === 0) return false;

  const allAvailabilityRequests = getAllAvailabilityRequests();
  const targetRequests = allAvailabilityRequests.filter((item) => ids.includes(Number(item.id)));
  if (targetRequests.length === 0) return false;

  const ptoCapacityWarnings = getPtoApprovalCapacityWarnings(
    targetRequests,
    allAvailabilityRequests,
    getCurrentUserDepartmentScope()
  );
  if (ptoCapacityWarnings.length > 0) {
    const warningDetails = ptoCapacityWarnings.map((entry) => {
      const additionLabel = entry.additionalAgentNames.join(', ');
      const currentLabel = `${entry.approvedCount} already approved`;
      return `${entry.date}: ${currentLabel}; approving ${additionLabel} would bring the total to ${entry.resultingCount}.`;
    }).join('\n');
    const shouldContinue = confirm(
      `PTO coverage warning: this approval will exceed two people with approved PTO on the following date${ptoCapacityWarnings.length === 1 ? '' : 's'}:\n\n${warningDetails}\n\nApprove anyway?`
    );
    if (!shouldContinue) return false;
  }

  const targetAgentIds = new Set(targetRequests.map((request) => Number(request.agentId)).filter((id) => Number.isFinite(id)));
  state.agents = state.agents.map((agent) => targetAgentIds.has(Number(agent.id))
    ? {
        ...agent,
        availability: 'Unavailable'
      }
    : agent);

  const updatedAt = getCurrentIsoTimestamp();
  const nextAvailabilityRequests = allAvailabilityRequests.map((item) => (
    ids.includes(Number(item.id)) ? { ...item, status: 'approved', updatedAt } : item
  ));
  saveAvailabilityRequests(nextAvailabilityRequests);
  saveState();

  const recipientCount = sendAvailabilityRequestActionNotifications(targetRequests, 'approved');
  const outboxCount = loadEmailOutbox().length;
  const emailStatus = recipientCount > 0
    ? ` Email outbox now has ${outboxCount} message${outboxCount === 1 ? '' : 's'}.`
    : ' No agent emails were found, so no notification emails were queued.';
  alert(`Request${targetRequests.length === 1 ? '' : 's'} approved.${emailStatus}`);
  render();
  return true;
}

function rejectAvailabilityRequestsByIds(requestIds) {
  if (!canManageAvailability(getCurrentUser())) return false;
  const ids = normalizeAvailabilityRequestIds(requestIds);
  if (ids.length === 0) return false;

  const allAvailabilityRequests = getAllAvailabilityRequests();
  const targetRequests = allAvailabilityRequests.filter((item) => ids.includes(Number(item.id)));
  if (targetRequests.length === 0) return false;

  const updatedAt = getCurrentIsoTimestamp();
  const nextAvailabilityRequests = allAvailabilityRequests.map((item) => (
    ids.includes(Number(item.id)) ? { ...item, status: 'rejected', updatedAt } : item
  ));
  saveAvailabilityRequests(nextAvailabilityRequests);
  saveState();

  const recipientCount = sendAvailabilityRequestActionNotifications(targetRequests, 'rejected');
  const outboxCount = loadEmailOutbox().length;
  const emailStatus = recipientCount > 0
    ? ` Email outbox now has ${outboxCount} message${outboxCount === 1 ? '' : 's'}.`
    : ' No agent emails were found, so no notification emails were queued.';
  alert(`Request${targetRequests.length === 1 ? '' : 's'} denied.${emailStatus}`);
  render();
  return true;
}

function deleteAvailabilityRequestsByIds(requestIds, options = {}) {
  const ids = normalizeAvailabilityRequestIds(requestIds);
  if (ids.length === 0) return false;

  const allAvailabilityRequests = getAllAvailabilityRequests();
  const targetRequests = allAvailabilityRequests.filter((item) => ids.includes(Number(item.id)));
  if (targetRequests.length === 0) return false;
  const primaryRequest = targetRequests[0];

  const agentName = getAgent(primaryRequest.agentId)?.name || primaryRequest.requesterName || 'this agent';
  const requestLabel = targetRequests.length > 1
    ? `${targetRequests.length} recurring availability submissions`
    : `${String(primaryRequest.unavailabilityType || '').trim() || 'availability'} submission`;
  const defaultConfirmMessage = `Delete ${requestLabel} for ${agentName}${targetRequests.length > 1 ? '' : ` on ${primaryRequest.unavailableDate || 'the selected date'}`}?`;
  const shouldDelete = confirm(String(options.confirmMessage || defaultConfirmMessage));
  if (!shouldDelete) return false;

  const deletedAt = getCurrentIsoTimestamp();
  const nextAvailabilityRequests = allAvailabilityRequests.map((item) => ids.includes(Number(item.id))
    ? {
        ...item,
        status: 'deleted',
        deletedAt,
        updatedAt: deletedAt
      }
    : item);
  saveAvailabilityRequests(nextAvailabilityRequests);
  saveState();

  const recipientCount = sendAvailabilityRequestActionNotifications(targetRequests, 'deleted');

  const outboxCount = loadEmailOutbox().length;
  const emailStatus = recipientCount > 0
    ? ` Email outbox now has ${outboxCount} message${outboxCount === 1 ? '' : 's'}.`
    : ' No agent emails were found, so no notification emails were queued.';
  alert(`Submission${targetRequests.length === 1 ? '' : 's'} deleted.${emailStatus}`);
  render();
  return true;
}

function cancelOwnAvailabilityRequest(requestId) {
  const currentUser = getCurrentUser();
  const currentAgentId = Number(currentUser?.agentId);
  const normalizedId = Number(requestId);
  if (!isAgentLikeUser(currentUser) || !Number.isFinite(currentAgentId) || currentAgentId <= 0 || !Number.isFinite(normalizedId)) {
    return false;
  }

  const allAvailabilityRequests = getAllAvailabilityRequests();
  const targetRequest = allAvailabilityRequests.find((request) => Number(request.id) === normalizedId);
  if (!targetRequest || !isAvailabilityRequestVisibleToUser(targetRequest, currentUser)) {
    return false;
  }
  const status = normalizeAvailabilityRequestStatus(targetRequest.status);
  if (status !== 'pending' && status !== 'approved') {
    return false;
  }

  const requestLabel = String(targetRequest.unavailabilityType || '').trim() || 'availability';
  const shouldCancel = confirm(`Cancel your ${requestLabel} request for ${targetRequest.unavailableDate || 'the selected date'}?`);
  if (!shouldCancel) return false;

  const agentDeletedAt = getCurrentIsoTimestamp();
  saveAvailabilityRequests(allAvailabilityRequests.map((request) => (
    Number(request.id) === normalizedId
      ? {
          ...request,
          status: 'agent-deleted',
          agentDeletedAt,
          agentDeletedByAgentId: currentAgentId,
          agentCanceledAfterApproval: status === 'approved',
          notifyAdminOfCancellation: true,
          updatedAt: agentDeletedAt
        }
      : request
  )));
  if (!saveState()) {
    alert('Unable to save your cancellation on this device. Check storage and backend sync, then try again.');
  }
  render();
  return true;
}

function groupAvailabilityRequestsForAdminList(requests) {
  const entries = [];
  const recurringGroups = new Map();

  (Array.isArray(requests) ? requests : []).forEach((request) => {
    const normalizedStatus = normalizeAvailabilityRequestStatus(request?.status);
    const isRecurringAvailability = String(request?.unavailabilityType || '').trim() === 'Availability'
      && String(request?.recurrenceType || '').trim().toLowerCase() === 'weekly';

    if (!isRecurringAvailability) {
      entries.push({
        id: `single-${request?.id || createId()}`,
        kind: 'single',
        representativeRequest: request,
        requestIds: [Number(request?.id)].filter((id) => Number.isFinite(id)),
        status: normalizedStatus,
        occurrenceCount: 1,
        rangeStart: String(request?.unavailableDate || '').slice(0, 10),
        rangeEnd: String(request?.unavailableDate || '').slice(0, 10),
        requestedAt: String(request?.requestedAt || '')
      });
      return;
    }

    const groupKey = `${getAvailabilityRecurringSeriesKey(request)}::${normalizedStatus}`;
    const requestDate = String(request?.unavailableDate || '').slice(0, 10);

    if (!recurringGroups.has(groupKey)) {
      recurringGroups.set(groupKey, {
        id: `group-${groupKey}`,
        kind: 'recurring-group',
        representativeRequest: request,
        requestIds: [Number(request?.id)].filter((id) => Number.isFinite(id)),
        statusSet: new Set([normalizedStatus]),
        occurrenceCount: 1,
        rangeStart: requestDate,
        rangeEnd: requestDate,
        requestedAt: String(request?.requestedAt || '')
      });
      return;
    }

    const group = recurringGroups.get(groupKey);
    const requestId = Number(request?.id);
    if (Number.isFinite(requestId) && !group.requestIds.includes(requestId)) {
      group.requestIds.push(requestId);
    }
    group.statusSet.add(normalizedStatus);
    group.occurrenceCount += 1;

    if (requestDate && (!group.rangeStart || requestDate < group.rangeStart)) {
      group.rangeStart = requestDate;
    }
    if (requestDate && (!group.rangeEnd || requestDate > group.rangeEnd)) {
      group.rangeEnd = requestDate;
    }

    const groupRequestedAt = String(group.requestedAt || '');
    const nextRequestedAt = String(request?.requestedAt || '');
    if (nextRequestedAt && (!groupRequestedAt || nextRequestedAt > groupRequestedAt)) {
      group.requestedAt = nextRequestedAt;
      group.representativeRequest = request;
    }
  });

  recurringGroups.forEach((group) => {
    entries.push({
      ...group,
      status: Array.from(group.statusSet)[0] || 'pending'
    });
  });

  return entries.sort((left, right) => String(right.requestedAt || '').localeCompare(String(left.requestedAt || '')));
}

function filterSwapRequestsForAdminList(requests, filters = {}) {
  const from = String(filters.from || '').trim();
  const to = String(filters.to || '').trim();
  const agentId = String(filters.agentId || 'All');
  const status = String(filters.status || 'All');

  return (Array.isArray(requests) ? requests : []).filter((request) => {
    const requestDate = getSwapRequestDate(request);
    const normalizedStatus = getSwapRequestFilterStatus(request);
    const matchesFrom = !from || (requestDate && requestDate >= from);
    const matchesTo = !to || (requestDate && requestDate <= to);
    const matchesAgent = agentId === 'All'
      || String(request?.fromAgentId || '') === agentId
      || String(request?.toAgentId || '') === agentId;
    const matchesStatus = status === 'All' || normalizedStatus === status;
    return matchesFrom && matchesTo && matchesAgent && matchesStatus;
  });
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getAgent(id) {
  const normalizedId = Number(id);
  return state.agents.find((agent) => Number(agent.id) === normalizedId);
}

function getAgentCatalogForUi() {
  const fromState = Array.isArray(state?.agents) ? state.agents : [];
  const fromDefault = Array.isArray(defaultState?.agents) ? defaultState.agents : [];
  const baseAgents = fromState.length > 0 ? fromState : fromDefault;
  const departmentScope = getCurrentUserDepartmentScope();
  return (Array.isArray(baseAgents) ? baseAgents : [])
    .map((agent) => ({ ...agent }))
    .filter((agent) => Number.isFinite(Number(agent?.id)) || String(agent?.name || '').trim())
    .filter((agent) => isAgentInDepartmentScope(agent, departmentScope));
}

const defaultRoleColorMap = {
  'in-person': '#D0645E',
  wfh: '#608186',
  'booth duty': '#7AACAF',
  'booth duty (form)': '#F4A997',
  'booth duty back-up': '#AB5C57',
  default: '#C49583'
};

function getGeneratedRoleColor(role) {
  const normalizedRole = String(role || '').toLowerCase();
  let hash = 0;
  for (let index = 0; index < normalizedRole.length; index += 1) {
    hash = normalizedRole.charCodeAt(index) + ((hash << 5) - hash);
  }
  const hue = Math.abs(hash) % 360;
  return `hsl(${hue}, 70%, 45%)`;
}

function getRoleColor(role) {
  const normalizedRole = String(role || '').trim().toLowerCase();
  const savedColor = state.roleColors?.[normalizedRole];
  if (savedColor) return savedColor;
  if (defaultRoleColorMap[normalizedRole]) return defaultRoleColorMap[normalizedRole];
  if (!normalizedRole) return defaultRoleColorMap.default;
  return getGeneratedRoleColor(normalizedRole);
}

const defaultLocationColorMap = {
  'in person/ tp': '#A9B4E4',
  'work from home': '#7AACAF',
  default: '#9BB7D4'
};

function getShiftLocationColor(shift) {
  return getAgentLocationColor(shift?.location);
}

function getAgentLocationColor(location) {
  const normalizedLocation = String(location || '').trim().toLowerCase();
  const savedColor = state.agentLocationColors?.[normalizedLocation];
  if (savedColor) return savedColor;
  return defaultLocationColorMap[normalizedLocation] || (normalizedLocation ? getGeneratedRoleColor(normalizedLocation) : defaultLocationColorMap.default);
}

function getShiftRoleOutlineColor(shift) {
  const role = String(shift?.role || '').trim();
  if (!role) return '';
  return getRoleColor(role);
}

function getReadableTextColor(backgroundColor) {
  const color = String(backgroundColor || '').trim().toLowerCase();
  let rgb = null;
  const hexMatch = color.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hexMatch) {
    const hex = hexMatch[1].length === 3
      ? hexMatch[1].split('').map((value) => `${value}${value}`).join('')
      : hexMatch[1];
    rgb = [0, 2, 4].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255);
  } else {
    const hslMatch = color.match(/^hsl\(\s*([+-]?[\d.]+)(?:deg)?\s*,\s*([\d.]+)%\s*,\s*([\d.]+)%\s*\)$/);
    if (hslMatch) {
      const hue = ((Number(hslMatch[1]) % 360) + 360) % 360 / 360;
      const saturation = Math.min(100, Number(hslMatch[2])) / 100;
      const lightness = Math.min(100, Number(hslMatch[3])) / 100;
      const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
      const hueSection = hue * 6;
      const secondary = chroma * (1 - Math.abs((hueSection % 2) - 1));
      const sector = Math.floor(hueSection);
      const channels = sector === 0 ? [chroma, secondary, 0]
        : sector === 1 ? [secondary, chroma, 0]
          : sector === 2 ? [0, chroma, secondary]
            : sector === 3 ? [0, secondary, chroma]
              : sector === 4 ? [secondary, 0, chroma]
                : [chroma, 0, secondary];
      const offset = lightness - chroma / 2;
      rgb = channels.map((channel) => channel + offset);
    }
  }

  if (!rgb) return '#fff';
  const luminance = rgb
    .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
    .reduce((total, channel, index) => total + channel * [0.2126, 0.7152, 0.0722][index], 0);
  const whiteContrast = 1.05 / (luminance + 0.05);
  const darkContrast = (luminance + 0.05) / (0.009 + 0.05);
  return darkContrast >= whiteContrast ? '#111827' : '#fff';
}

function isShiftOfferedForPickup(shift) {
  return Boolean(shift?.offeredForPickup) && isPublishedShift(shift);
}

function canAgentOfferShift(shift, agentId) {
  return isPublishedShift(shift) && Number(shift?.agentId) === Number(agentId);
}

function canAgentPickUpOfferedShift(shift, agentId) {
  return isShiftOfferedForPickup(shift)
    && Number(shift?.agentId) !== Number(agentId)
    && (!shiftRequiresBoothDutySkill(shift) || agentHasSkill(agentId, boothDutySkillValue))
    && Number(agentId) > 0;
}

function getShiftStyle(shift) {
  const hasAttentionBorder = isShiftOfferedForPickup(shift) || Boolean(normalizeShiftAbsenceReason(shift?.absenceReason));
  const attentionBorder = hasAttentionBorder ? ' border:2px dashed rgba(255,255,255,0.8);' : '';
  const absentStyle = normalizeShiftAbsenceReason(shift?.absenceReason) ? ' border:2px dashed rgba(255,255,255,0.9);' : '';
  const role = String(shift?.role || '').trim();
  const shiftColor = role ? getRoleColor(role) : getShiftLocationColor(shift);
  const roleOutline = getShiftRoleOutlineColor(shift);
  const outlineStyle = roleOutline ? ` outline:4px solid ${roleOutline}; outline-offset:-3px; border-left:3px solid rgba(255,255,255,0.65);` : '';
  const draftStyle = shift?.status === shiftStatuses.published ? '' : ' border:2px dashed rgba(255,255,255,0.9);';
  return `background:${shiftColor}; color:${getReadableTextColor(shiftColor)};${outlineStyle}${attentionBorder}${absentStyle}${draftStyle}`;
}

function getPlannerWeekIsoDateForDay(dayLabel) {
  const safeDay = String(dayLabel || '').trim();
  if (!days.includes(safeDay)) return '';
  const activeWeekDates = getCalendarWeekDates(getActiveCalendarWeekReference());
  return String(activeWeekDates?.[safeDay]?.iso || '').slice(0, 10);
}

function cloneShift(shift, dayOverride) {
  const nextDay = dayOverride || shift.day;
  const nextDate = dayOverride ? (getPlannerWeekIsoDateForDay(nextDay) || shift.date) : shift.date;
  const createdAt = getCurrentIsoTimestamp();
  return {
    ...shift,
    id: createId(),
    day: nextDay,
    date: nextDate,
    location: String(shift?.location || '').trim(),
    status: shiftStatuses.draft,
    createdAt,
    updatedAt: createdAt,
    publishedAt: ''
  };
}

function resolveShiftLocationValue(candidateLocation, currentLocation) {
  if (candidateLocation === '__clear__') {
    return '';
  }
  if (typeof candidateLocation === 'string') {
    const trimmedValue = candidateLocation.trim();
    if (trimmedValue === '') {
      return '';
    }
    return getAgentLocationCatalog().includes(trimmedValue) ? trimmedValue : currentLocation;
  }
  return currentLocation;
}

function getRoleLegendItems(departmentScope = getCurrentUserDepartmentScope()) {
  const normalizedBaseRoles = getRoleCatalogForScope(departmentScope);
  const assignedRoles = state.agents
    .filter((agent) => isAgentInDepartmentScope(agent, departmentScope))
    .map((agent) => String(agent.role || '').trim())
    .filter((role) => !departmentScope || (departmentScope === 'Box Office' ? getRoleDepartment(role) === 'Box Office' : isDateEntryInDepartmentScope(getRoleDepartment(role), departmentScope)))
    .filter((role) => !['in-person', 'wfh'].includes(role.toLowerCase()))
    .filter(Boolean);
  return Array.from(new Set([...normalizedBaseRoles, ...assignedRoles]));
}

function getSwapApprovalText(request) {
  const fromStatus = request.fromApproved ? 'approved' : 'pending';
  const toStatus = request.toApproved ? 'approved' : 'pending';
  return `From: ${fromStatus}, To: ${toStatus}`;
}

function getDurationHours(start, end) {
  const startMinutes = toMinutes(start);
  const endMinutes = toMinutes(end);
  const diff = endMinutes - startMinutes;
  return Math.max(1, Number((diff / 60).toFixed(1)) || 1);
}

function toMinutes(time) {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

function formatBytes(value) {
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}

function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Unable to read selected file.'));
    reader.readAsText(file);
  });
}

function getDataUrlApproxBytes(dataUrl) {
  const normalized = String(dataUrl || '');
  const commaIndex = normalized.indexOf(',');
  if (commaIndex < 0) return 0;
  const base64 = normalized.slice(commaIndex + 1);
  const padding = base64.endsWith('==') ? 2 : (base64.endsWith('=') ? 1 : 0);
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

function optimizeImageFileForProfilePhoto(file, maxDimension = 640, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const fileReader = new FileReader();
    fileReader.onerror = () => reject(new Error('Unable to read selected image.'));
    fileReader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error('Unable to process selected image.'));
      image.onload = () => {
        const sourceWidth = Math.max(1, Number(image.width) || 1);
        const sourceHeight = Math.max(1, Number(image.height) || 1);
        const scale = Math.min(1, maxDimension / Math.max(sourceWidth, sourceHeight));
        const targetWidth = Math.max(1, Math.round(sourceWidth * scale));
        const targetHeight = Math.max(1, Math.round(sourceHeight * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetWidth;
        canvas.height = targetHeight;
        const context = canvas.getContext('2d');
        if (!context) {
          reject(new Error('Unable to process selected image.'));
          return;
        }
        context.drawImage(image, 0, 0, targetWidth, targetHeight);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      image.src = String(fileReader.result || '');
    };
    fileReader.readAsDataURL(file);
  });
}

async function triggerPolicyDownload(policy) {
  const blob = await getPolicyBlob(policy);
  if (!blob) {
    alert('This policy file data is unavailable on this device. Upload it again to restore download and preview.');
    return;
  }
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = policy?.name || `policy-${policy?.id || createId()}`;
  link.click();
  URL.revokeObjectURL(blobUrl);
}

async function getPolicyDataUrl(policy) {
  const bytes = await getPolicyBytes(policy);
  if (!bytes) return '';
  const base64 = bytesToBase64(bytes);
  if (!base64) return '';
  const mimeType = resolvePolicyMimeType(policy);
  return `data:${mimeType};base64,${base64}`;
}

async function getPolicyBytes(policy) {
  const policyId = Number(policy?.id) || 0;
  if (!policyId) return null;
  const storedBytes = await loadPolicyFileBytes(policyId);
  if (storedBytes && storedBytes.length > 0) {
    if (backendApiBase && !isApplyingRemoteSnapshot) {
      const mimeType = String(policy?.mimeType || 'application/octet-stream').trim() || 'application/octet-stream';
      void uploadPolicyFileToBackend(policyId, mimeType, storedBytes);
    }
    return storedBytes;
  }
  const legacyBase64 = String(policy?.legacyContentBase64 || policy?.contentBase64 || '').trim();
  return base64ToBytes(legacyBase64);
}

async function getPolicyBlob(policy) {
  const bytes = await getPolicyBytes(policy);
  if (!bytes) return null;
  const mimeType = resolvePolicyMimeType(policy);
  return new Blob([bytes], { type: mimeType });
}

function getPolicyDirectPreviewUrl(policy) {
  const normalizedApiBase = normalizeBackendUrl(backendApiBase);
  const policyId = Number(policy?.id) || 0;
  if (!normalizedApiBase || !policyId) return '';
  return `${normalizedApiBase}/policy-files/${encodeURIComponent(String(policyId))}/raw`;
}

function isTextLikePolicy(policy) {
  if (isDocxPolicy(policy)) return false;
  const mimeType = String(policy?.mimeType || '').trim().toLowerCase();
  const policyName = String(policy?.name || '').trim().toLowerCase();
  if (mimeType.startsWith('text/')) return true;
  if (mimeType.includes('json') || mimeType.includes('xml') || mimeType.includes('csv')) return true;
  return /\.(txt|md|json|csv|xml)$/i.test(policyName);
}

function isDocxPolicy(policy) {
  const mimeType = String(policy?.mimeType || '').trim().toLowerCase();
  const policyName = String(policy?.name || '').trim().toLowerCase();
  return mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    || /\.docx$/i.test(policyName);
}

function getPolicyTypeLabel(policy) {
  if (isDocxPolicy(policy)) return 'DOCX';
  const mimeType = String(policy?.mimeType || '').trim().toLowerCase();
  const policyName = String(policy?.name || '').trim().toLowerCase();
  if (mimeType === 'application/pdf' || /\.pdf$/i.test(policyName)) return 'PDF';
  return String(policy?.mimeType || 'FILE').split('/')[0].toUpperCase() || 'FILE';
}

function canPreviewPolicyInline(policy) {
  const mimeType = String(policy?.mimeType || '').trim().toLowerCase();
  const policyName = String(policy?.name || '').trim().toLowerCase();
  if (mimeType.startsWith('image/')) return true;
  if (mimeType === 'application/pdf') return true;
  if (isTextLikePolicy(policy)) return true;
  if (isDocxPolicy(policy)) return true;
  if (/\.(pdf|png|jpg|jpeg|gif|webp|svg)$/i.test(policyName)) return true;
  return false;
}

function resolvePolicyMimeType(policy) {
  const rawMimeType = String(policy?.mimeType || '').trim().toLowerCase();
  const policyName = String(policy?.name || '').trim().toLowerCase();
  if (rawMimeType && rawMimeType !== 'application/octet-stream') {
    return rawMimeType;
  }
  if (/\.pdf$/i.test(policyName)) return 'application/pdf';
  if (/\.docx$/i.test(policyName)) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (/\.txt$/i.test(policyName)) return 'text/plain';
  if (/\.md$/i.test(policyName)) return 'text/markdown';
  if (/\.json$/i.test(policyName)) return 'application/json';
  if (/\.csv$/i.test(policyName)) return 'text/csv';
  if (/\.xml$/i.test(policyName)) return 'application/xml';
  return rawMimeType || 'application/octet-stream';
}

function loadPolicyPreviewScript(src, globalCheck) {
  if (globalCheck()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.referrerPolicy = 'no-referrer';
    script.onload = () => {
      if (globalCheck()) {
        resolve();
      } else {
        reject(new Error('The Word preview library did not initialize.'));
      }
    };
    script.onerror = () => reject(new Error('The Word preview library could not be loaded.'));
    document.head.appendChild(script);
  });
}

function loadDocxPreviewLibrary() {
  if (window.docx?.renderAsync) return Promise.resolve(window.docx);
  if (!docxPreviewLibraryPromise) {
    docxPreviewLibraryPromise = (async () => {
      await loadPolicyPreviewScript(
        'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js',
        () => Boolean(window.JSZip)
      );
      await loadPolicyPreviewScript(
        'https://cdn.jsdelivr.net/npm/docx-preview@0.4.1/dist/docx-preview.min.js',
        () => Boolean(window.docx?.renderAsync)
      );
      return window.docx;
    })().catch((error) => {
      docxPreviewLibraryPromise = null;
      throw error;
    });
  }
  return docxPreviewLibraryPromise;
}

function renderPolicyPreviewModal() {
  return `
    <div id="policy-preview-modal" style="display:none; position:fixed; inset:0; z-index:1000; background:rgba(0,0,0,0.58); padding:20px; align-items:center; justify-content:center;">
      <div class="panel" style="width:min(1100px, 96vw); height:92vh; max-height:92vh; margin:0; display:flex; flex-direction:column; gap:10px; overflow:hidden;">
        <div class="row" style="justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
          <strong id="policy-preview-title">Policy preview</strong>
          <div class="row" style="gap:8px;">
            <a id="policy-preview-open-tab" class="secondary" href="#" target="_blank" rel="noopener" style="text-decoration:none;"><button id="policy-preview-open-tab-label" class="secondary" type="button">Open in new tab</button></a>
            <button id="policy-preview-close" class="secondary" type="button">Close</button>
          </div>
        </div>
        <div class="card" style="padding:8px; flex:1; min-height:0; overflow:hidden;">
          <div id="policy-preview-body" style="width:100%; height:100%; min-height:0; overflow:auto; overscroll-behavior:contain; border-radius:8px; background:#fff;"></div>
        </div>
      </div>
    </div>
  `;
}

async function openPolicyPreviewModal(policy, options = {}) {
  const preopenedWindow = options?.preopenedWindow;
  const resolvedMimeType = resolvePolicyMimeType(policy);
  const isPdfPreview = resolvedMimeType === 'application/pdf';
  const directPreviewUrl = isPdfPreview ? getPolicyDirectPreviewUrl(policy) : '';
  const modal = document.getElementById('policy-preview-modal');
  const body = document.getElementById('policy-preview-body');
  const title = document.getElementById('policy-preview-title');
  const openTabLink = document.getElementById('policy-preview-open-tab');
  const openTabLabel = document.getElementById('policy-preview-open-tab-label');
  const canRenderInlineModal = (modal instanceof HTMLElement)
    && (body instanceof HTMLElement)
    && (title instanceof HTMLElement)
    && (openTabLink instanceof HTMLAnchorElement)
    && (openTabLabel instanceof HTMLButtonElement);

  if (canRenderInlineModal) {
    closePolicyPreviewModal();
  }

  const previewBlob = await getPolicyBlob(policy);
  if (!previewBlob) {
    if (preopenedWindow && !preopenedWindow.closed) {
      preopenedWindow.close();
    }
    alert('Preview data is unavailable for this file.');
    return;
  }
  const previewSrc = URL.createObjectURL(previewBlob);
  const previewDataUrl = isPdfPreview ? await getPolicyDataUrl(policy) : '';
  const bestPreviewSrc = directPreviewUrl || previewDataUrl || previewSrc;
  if (preopenedWindow && !preopenedWindow.closed) {
    preopenedWindow.location.href = bestPreviewSrc;
  }

  // Fallback for pages that do not render the inline preview modal.
  if (!canRenderInlineModal) {
    const newTabLink = document.createElement('a');
    newTabLink.href = bestPreviewSrc;
    newTabLink.target = '_blank';
    newTabLink.rel = 'noopener';
    newTabLink.click();
    window.setTimeout(() => {
      URL.revokeObjectURL(previewSrc);
    }, 60000);
    return;
  }

  activePolicyPreviewBlobUrl = previewSrc;
  const requestId = Date.now();
  activePolicyPreviewRequestId = requestId;
  title.textContent = policy?.name || 'Policy preview';
  body.innerHTML = '<div class="muted" style="padding:16px;">Loading preview...</div>';
  modal.style.display = 'flex';

  if (isTextLikePolicy(policy)) {
    const bytes = await getPolicyBytes(policy);
    let textContent = '';
    try {
      textContent = bytes ? new TextDecoder('utf-8', { fatal: false }).decode(bytes) : '';
    } catch {
      textContent = '';
    }
    const escapedText = escapeHtml(textContent || '[No preview text available]');
    if (requestId === activePolicyPreviewRequestId) {
      body.innerHTML = `<pre style="margin:0; padding:16px; font-family:Consolas, Menlo, Monaco, monospace; white-space:pre-wrap; word-break:break-word; color:#111;">${escapedText}</pre>`;
    }
  } else if (isDocxPolicy(policy)) {
    try {
      const docxViewer = await loadDocxPreviewLibrary();
      if (requestId !== activePolicyPreviewRequestId) return;
      body.innerHTML = '';
      const styles = document.createElement('div');
      const content = document.createElement('div');
      body.append(styles, content);
      await docxViewer.renderAsync(previewBlob, content, styles, {
        className: 'policy-docx',
        breakPages: true,
        ignoreLastRenderedPageBreak: false,
        useBase64URL: true
      });
    } catch (error) {
      console.error('Unable to render the Word policy preview.', error);
      if (requestId === activePolicyPreviewRequestId) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        body.innerHTML = `<div style="padding:16px; color:#111;" role="alert">The Word preview could not be rendered: ${escapeHtml(errorMessage)}. Try again, or download the file to open it in Word.</div>`;
      }
    }
  } else {
    if (requestId === activePolicyPreviewRequestId) {
      if (isPdfPreview) {
        body.innerHTML = `
          <object data="${escapeHtml(bestPreviewSrc)}" type="application/pdf" style="width:100%; height:100%; min-height:62vh; border:0; border-radius:8px; background:#fff;">
            <iframe src="${escapeHtml(bestPreviewSrc)}" title="${escapeHtml(policy?.name || 'Policy preview')}" style="width:100%; height:100%; min-height:62vh; border:0; border-radius:8px; background:#fff;"></iframe>
          </object>
        `;
      } else {
        body.innerHTML = `<iframe src="${escapeHtml(bestPreviewSrc)}" title="${escapeHtml(policy?.name || 'Policy preview')}" style="width:100%; height:100%; min-height:62vh; border:0; border-radius:8px; background:#fff;"></iframe>`;
      }
    }
  }
  if (requestId !== activePolicyPreviewRequestId) return;
  openTabLink.href = bestPreviewSrc;
  if (isDocxPolicy(policy)) {
    openTabLink.removeAttribute('target');
    openTabLink.download = policy?.name || 'policy.docx';
    openTabLabel.textContent = 'Download Word file';
  } else {
    openTabLink.target = '_blank';
    openTabLink.removeAttribute('download');
    openTabLabel.textContent = 'Open in new tab';
  }
}

function closePolicyPreviewModal() {
  const modal = document.getElementById('policy-preview-modal');
  const body = document.getElementById('policy-preview-body');
  const openTabLink = document.getElementById('policy-preview-open-tab');
  const openTabLabel = document.getElementById('policy-preview-open-tab-label');
  activePolicyPreviewRequestId += 1;
  if (body instanceof HTMLElement) {
    body.innerHTML = '';
  }
  if (openTabLink instanceof HTMLAnchorElement) {
    openTabLink.href = '#';
    openTabLink.removeAttribute('download');
    openTabLink.target = '_blank';
  }
  if (openTabLabel instanceof HTMLButtonElement) {
    openTabLabel.textContent = 'Open in new tab';
  }
  if (activePolicyPreviewBlobUrl) {
    URL.revokeObjectURL(activePolicyPreviewBlobUrl);
    activePolicyPreviewBlobUrl = '';
  }
  if (modal instanceof HTMLElement) {
    modal.style.display = 'none';
  }
}

function getApprovedTimeOffConflicts(agentId, date, start, end) {
  const normalizedAgentId = Number(agentId);
  if (!normalizedAgentId || !date || !start || !end) {
    return [];
  }
  const shiftStart = toMinutes(start);
  const shiftEnd = toMinutes(end);
  if (!Number.isFinite(shiftStart) || !Number.isFinite(shiftEnd) || shiftEnd <= shiftStart) {
    return [];
  }

  return getAllAvailabilityRequests().filter((request) => {
    if (Number(request.agentId) !== normalizedAgentId) return false;
    if (request.status !== 'approved') return false;
    if ((request.unavailableDate || '') !== date) return false;

    const requestStart = request.unavailableStart ? toMinutes(request.unavailableStart) : null;
    const requestEnd = request.unavailableEnd ? toMinutes(request.unavailableEnd) : null;
    if (!Number.isFinite(requestStart) || !Number.isFinite(requestEnd) || requestEnd <= requestStart) {
      return true;
    }

    return shiftStart < requestEnd && requestStart < shiftEnd;
  });
}

function promptInOfficeOverride(agentName, projectedInOfficeCount, maxInOfficeShifts) {
  return new Promise((resolve) => {
    const existingOverlay = document.getElementById('in-office-override-modal-overlay');
    if (existingOverlay) {
      existingOverlay.remove();
    }

    const overlay = document.createElement('div');
    overlay.id = 'in-office-override-modal-overlay';
    overlay.style.cssText = 'position:fixed; inset:0; background:rgba(2,6,23,0.72); display:flex; align-items:center; justify-content:center; z-index:10000; padding:16px;';
    overlay.innerHTML = `
      <div style="width:min(620px, 100%); max-height:90vh; overflow:auto; background:#0b1220; color:#e5e7eb; border:1px solid rgba(255,255,255,0.18); border-radius:14px; padding:18px; box-shadow:0 24px 64px rgba(0,0,0,0.5);">
        <h2 style="margin:0 0 12px;">In-person limit warning</h2>
        <p class="muted" style="margin:0 0 12px;">${escapeHtml(agentName || 'This agent')} would be scheduled for ${escapeHtml(projectedInOfficeCount)} in-office shift${projectedInOfficeCount === 1 ? '' : 's'} in that week, above the max of ${escapeHtml(maxInOfficeShifts)}.</p>
        <label style="display:flex; align-items:flex-start; gap:8px; margin-bottom:14px;">
          <input id="in-office-override-checkbox" type="checkbox" />
          <span>Override in-person limit and schedule anyway</span>
        </label>
        <div class="row" style="justify-content:flex-end; gap:8px;">
          <button id="in-office-override-cancel" type="button" class="secondary">Cancel</button>
          <button id="in-office-override-confirm" type="button" disabled>Schedule anyway</button>
        </div>
      </div>
    `;

    const cleanup = (result) => {
      document.removeEventListener('keydown', onEscape);
      overlay.remove();
      resolve(result);
    };

    const onEscape = (event) => {
      if (event.key === 'Escape') {
        cleanup(false);
      }
    };

    const checkbox = overlay.querySelector('#in-office-override-checkbox');
    const confirmButton = overlay.querySelector('#in-office-override-confirm');

    checkbox?.addEventListener('change', () => {
      if (confirmButton instanceof HTMLButtonElement) {
        confirmButton.disabled = !(checkbox instanceof HTMLInputElement && checkbox.checked);
      }
    });

    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) {
        cleanup(false);
      }
    });

    overlay.querySelector('#in-office-override-cancel')?.addEventListener('click', () => {
      cleanup(false);
    });

    overlay.querySelector('#in-office-override-confirm')?.addEventListener('click', () => {
      cleanup(true);
    });

    document.addEventListener('keydown', onEscape);
    document.body.appendChild(overlay);
  });
}

async function confirmShiftAssignmentWithTimeOffWarning(agentId, date, start, end, options = {}) {
  const holidayConflict = getHolidayConflictForShift({ date, start, end });
  if (holidayConflict) {
    alert(`This shift overlaps ${holidayConflict.name} (${holidayConflict.start.replace('T', ' ')} to ${holidayConflict.end.replace('T', ' ')}). Shifts cannot be scheduled during holidays.`);
    return false;
  }

  const activeUser = getCurrentUser();
  if (!canManageSchedule(activeUser)) {
    return true;
  }

  const replacingShiftId = Number(options.replacingShiftId) || null;

  const targetAgent = getAgent(agentId);
  const maxShiftsPerWeek = normalizeMaxShiftsPerWeek(targetAgent?.maxShiftsPerWeek);
  if (Number.isFinite(maxShiftsPerWeek) && maxShiftsPerWeek >= 0) {
    const projectedShiftCount = getAssignedShiftCount(agentId, date, { excludingShiftId: replacingShiftId }) + 1;
    if (projectedShiftCount > maxShiftsPerWeek) {
      const shouldContinue = confirm(`${targetAgent?.name || 'This agent'} would be scheduled for ${projectedShiftCount} shifts this week, above the maximum of ${maxShiftsPerWeek}. Schedule anyway?`);
      if (!shouldContinue) return false;
    }
  }

  if (isInOfficeShift({ location: options.location })) {
    const maxInOfficeShifts = normalizeMaxInOfficeShifts(targetAgent?.maxInOfficeShifts);
    if (Number.isFinite(maxInOfficeShifts) && maxInOfficeShifts >= 0) {
      const projectedInOfficeCount = getAssignedInOfficeShiftCount(agentId, date, {
        excludingShiftId: replacingShiftId,
        shifts: options.shifts
      }) + 1;
      if (projectedInOfficeCount > maxInOfficeShifts) {
        return promptInOfficeOverride(targetAgent?.name || 'This agent', projectedInOfficeCount, maxInOfficeShifts);
      }
    }
  }

  const approvedTimeOffConflicts = getApprovedTimeOffConflicts(agentId, date, start, end);
  if (approvedTimeOffConflicts.length === 0) {
    return true;
  }

  const firstConflict = approvedTimeOffConflicts[0];
  const conflictWindow = formatTimeRange(firstConflict.unavailableStart || start, firstConflict.unavailableEnd || end);
  return confirm(
    `${getAgent(agentId)?.name || 'This agent'} has approved time off on ${date} (${conflictWindow}).\n\nDo you still want to schedule this shift?`
  );
}

function openShiftEditModal(shift, onSave) {
  const existingOverlay = document.getElementById('shift-edit-modal-overlay');
  if (existingOverlay) {
    existingOverlay.remove();
  }

  const roleChoices = Array.from(new Set([...(getRoleLegendItems() || []), 'Booth Duty', 'Booth Duty (Form)', 'Booth Duty Back-up', shift.role || getPrimaryRole()])).filter((role) => role && !isInOfficeRole(role));
  const locationChoices = getAgentLocationCatalog();
  const venueChoices = getLocationCatalogForScope();
  const safeStatus = shift.status === shiftStatuses.published ? shiftStatuses.published : shiftStatuses.draft;
  const overlay = document.createElement('div');
  overlay.id = 'shift-edit-modal-overlay';
  overlay.style.cssText = 'position:fixed; inset:0; background:rgba(2,6,23,0.72); display:flex; align-items:center; justify-content:center; z-index:9999; padding:16px;';
  overlay.innerHTML = `
    <div style="width:min(720px, 100%); max-height:90vh; overflow:auto; background:#0b1220; color:#e5e7eb; border:1px solid rgba(255,255,255,0.18); border-radius:14px; padding:18px; box-shadow:0 24px 64px rgba(0,0,0,0.5);">
      <h2 style="margin:0 0 12px;">Edit shift</h2>
      <p class="muted" style="margin:0 0 14px;">Update all shift details in one place.</p>
      <form id="shift-edit-form" class="stack">
        <div class="row" style="flex-wrap:wrap;">
          <label style="display:flex; flex-direction:column; gap:6px; min-width:220px; flex:1;">
            <span>Agent</span>
            <select name="agentId">
              <option value="" ${!shift.agentId ? 'selected' : ''}>Unassigned</option>
              ${getFilteredAgents().sort((left, right) => String(left.name || '').localeCompare(String(right.name || ''), undefined, { sensitivity: 'base' })).map((agent) => `<option value="${agent.id}" ${Number(shift.agentId) === Number(agent.id) ? 'selected' : ''}>${escapeHtml(agent.name)}</option>`).join('')}
            </select>
          </label>
          <label style="display:flex; flex-direction:column; gap:6px; min-width:180px; flex:1;">
            <span>Date</span>
            <input name="date" type="date" value="${escapeHtml(shift.date || '')}" required />
          </label>
        </div>

        <div class="row" style="flex-wrap:wrap;">
          <label style="display:flex; flex-direction:column; gap:6px; min-width:150px; flex:1;">
            <span>Start</span>
            <input name="start" type="time" value="${escapeHtml(shift.start || '08:00')}" required />
          </label>
          <label style="display:flex; flex-direction:column; gap:6px; min-width:150px; flex:1;">
            <span>End</span>
            <input name="end" type="time" value="${escapeHtml(shift.end || '16:00')}" required />
          </label>
        </div>

        <div class="row" style="flex-wrap:wrap;">
          <label style="display:flex; flex-direction:column; gap:6px; min-width:220px; flex:1;">
            <span>Role</span>
            <select name="role">
              <option value="">No role</option>
              ${roleChoices.map((role) => `<option value="${escapeHtml(role)}" ${String(shift.role || '') === String(role) ? 'selected' : ''}>${escapeHtml(role)}</option>`).join('')}
            </select>
          </label>
          <label style="display:flex; flex-direction:column; gap:6px; min-width:220px; flex:1;">
            <span>Agent Location</span>
            <select name="agentLocation">
              <option value="">No location</option>
              ${getAgentLocationCatalog().map((location) => `<option value="${escapeHtml(location)}" ${normalizeAgentLocation(getAgent(shift.agentId)?.location) === location ? 'selected' : ''}>${escapeHtml(location)}</option>`).join('')}
            </select>
          </label>
          <label style="display:flex; flex-direction:column; gap:6px; min-width:220px; flex:1;">
            <span>Location</span>
            <select name="location" required>
              ${locationChoices.map((location) => `<option value="${escapeHtml(location)}" ${String(shift.location || '') === String(location) ? 'selected' : ''}>${escapeHtml(location)}</option>`).join('')}
            </select>
          </label>
          <label style="display:flex; flex-direction:column; gap:6px; min-width:220px; flex:1;">
            <span>Venue</span>
            <select name="venue">
              <option value="">No venue</option>
              ${venueChoices.map((location) => `<option value="${escapeHtml(location)}" ${String(shift.venue || '') === String(location) ? 'selected' : ''}>${escapeHtml(location)}</option>`).join('')}
            </select>
          </label>
        </div>

        <div class="row" style="flex-wrap:wrap;">
          <label style="display:flex; flex-direction:column; gap:6px; min-width:220px; flex:1;">
            <span>Status</span>
            <select name="status" required>
              <option value="${shiftStatuses.draft}" ${safeStatus === shiftStatuses.draft ? 'selected' : ''}>${shiftStatuses.draft}</option>
              <option value="${shiftStatuses.published}" ${safeStatus === shiftStatuses.published ? 'selected' : ''}>${shiftStatuses.published}</option>
            </select>
          </label>
        </div>

        <div class="row" style="justify-content:flex-end; margin-top:8px;">
          <button type="button" id="shift-edit-cancel" class="secondary">Cancel</button>
          <button type="submit">Save changes</button>
        </div>
      </form>
    </div>
  `;

  const closeModal = () => {
    document.removeEventListener('keydown', onEscape);
    overlay.remove();
  };

  const onEscape = (event) => {
    if (event.key === 'Escape') {
      closeModal();
    }
  };

  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) {
      closeModal();
    }
  });

  overlay.querySelector('#shift-edit-cancel')?.addEventListener('click', () => {
    closeModal();
  });

  overlay.querySelector('#shift-edit-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const nextAgentIdRaw = String(formData.get('agentId') || '').trim();
    const nextAgentId = nextAgentIdRaw ? Number(nextAgentIdRaw) : null;
    if (nextAgentIdRaw && (!Number.isFinite(nextAgentId) || !getAgent(nextAgentId))) {
      alert('Select a valid agent.');
      return;
    }

    const nextDate = String(formData.get('date') || '').trim();
    const nextDay = getDayFromDate(nextDate);
    if (!nextDay) {
      alert('Enter a valid shift date.');
      return;
    }

    const nextStart = String(formData.get('start') || '').trim();
    const nextEnd = String(formData.get('end') || '').trim();
    if (!nextStart || !nextEnd || toMinutes(nextEnd) <= toMinutes(nextStart)) {
      alert('End time must be later than start time.');
      return;
    }

    const requestedRole = String(formData.get('role') || '').trim();
    if (isInOfficeRole(requestedRole)) {
      alert('In-person shifts are no longer available.');
      return;
    }
    const nextRole = requestedRole ? normalizeRoleLabel(requestedRole, getRoleCatalog()) : '';
    const requestedLocation = String(formData.get('location') || '').trim();
    const nextLocation = resolveShiftLocationValue(requestedLocation, shift.location);
    const requestedVenue = String(formData.get('venue') || '').trim();
    const nextVenue = requestedVenue === '' ? '' : (getLocationCatalogForScope().includes(requestedVenue) ? requestedVenue : shift.venue || '');
    const nextStatus = String(formData.get('status') || '').trim() === shiftStatuses.published ? shiftStatuses.published : shiftStatuses.draft;

    if (!await confirmShiftAssignmentWithTimeOffWarning(nextAgentId, nextDate, nextStart, nextEnd, {
      replacingShiftId: Number(shift.id),
      durationHours: getDurationHours(nextStart, nextEnd),
      role: nextRole,
      location: nextLocation
    })) {
      return;
    }

    onSave({
      ...shift,
      agentId: nextAgentId,
      day: nextDay,
      date: nextDate,
      start: nextStart,
      end: nextEnd,
      role: nextRole,
      location: nextLocation,
      venue: nextVenue,
      status: nextStatus,
      durationHours: getDurationHours(nextStart, nextEnd),
      updatedAt: getCurrentIsoTimestamp(),
      publishedAt: nextStatus === shiftStatuses.published
        ? (shift.publishedAt || getCurrentIsoTimestamp())
        : ''
    });
    closeModal();
  });

  document.addEventListener('keydown', onEscape);
  document.body.appendChild(overlay);
}

function openShiftAbsenceModal(shift, onSave) {
  const existingOverlay = document.getElementById('shift-absence-modal-overlay');
  if (existingOverlay) {
    existingOverlay.remove();
  }

  const currentReason = normalizeShiftAbsenceReason(shift?.absenceReason) || shiftAbsenceReasonOptions[0];
  const overlay = document.createElement('div');
  overlay.id = 'shift-absence-modal-overlay';
  overlay.style.cssText = 'position:fixed; inset:0; background:rgba(2,6,23,0.72); display:flex; align-items:center; justify-content:center; z-index:9999; padding:16px;';
  overlay.innerHTML = `
    <div style="width:min(560px, 100%); max-height:90vh; overflow:auto; background:#0b1220; color:#e5e7eb; border:1px solid rgba(255,255,255,0.18); border-radius:14px; padding:18px; box-shadow:0 24px 64px rgba(0,0,0,0.5);">
      <h2 style="margin:0 0 12px;">Mark shift as absent</h2>
      <p class="muted" style="margin:0 0 14px;">${escapeHtml(getAgent(shift?.agentId)?.name || 'Agent')} â€¢ ${escapeHtml(shift?.date || shift?.day || '')} â€¢ ${escapeHtml(formatTimeRange(shift?.start || '00:00', shift?.end || '00:00'))}</p>
      <form id="shift-absence-form" class="stack">
        <label style="display:flex; flex-direction:column; gap:6px; min-width:220px; flex:1;">
          <span>Reason</span>
          <select name="absenceReason" required>
            ${shiftAbsenceReasonOptions.map((reason) => `<option value="${escapeHtml(reason)}" ${reason === currentReason ? 'selected' : ''}>${escapeHtml(reason)}</option>`).join('')}
          </select>
        </label>
        <div class="row" style="justify-content:flex-end; margin-top:8px;">
          <button type="button" id="shift-absence-cancel" class="secondary">Cancel</button>
          <button type="submit">Save absent reason</button>
        </div>
      </form>
    </div>
  `;

  const closeModal = () => {
    document.removeEventListener('keydown', onEscape);
    overlay.remove();
  };

  const onEscape = (event) => {
    if (event.key === 'Escape') {
      closeModal();
    }
  };

  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) {
      closeModal();
    }
  });

  overlay.querySelector('#shift-absence-cancel')?.addEventListener('click', () => {
    closeModal();
  });

  overlay.querySelector('#shift-absence-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const absenceReason = normalizeShiftAbsenceReason(formData.get('absenceReason'));
    if (!absenceReason) {
      alert('Select an absence reason.');
      return;
    }
    onSave(absenceReason);
    closeModal();
  });

  document.addEventListener('keydown', onEscape);
  document.body.appendChild(overlay);
}

function claimUnassignedShiftForAgent(shiftId, agentId) {
  const normalizedShiftId = Number(shiftId);
  const normalizedAgentId = Number(agentId);
  if (!normalizedShiftId || !normalizedAgentId || !getAgent(normalizedAgentId)) {
    return { ok: false, message: 'Unable to pick up this shift right now.' };
  }
  const shift = state.shifts.find((item) => Number(item.id) === normalizedShiftId);
  if (!shift) {
    return { ok: false, message: 'This shift is no longer available.' };
  }
  const holidayConflict = getHolidayConflictForShift(shift);
  if (holidayConflict) {
    return { ok: false, message: `This shift falls during ${holidayConflict.name} and cannot be picked up.` };
  }
  if (shift.agentId) {
    return { ok: false, message: 'This shift has already been picked up by another agent.' };
  }
  const targetAgent = getAgent(normalizedAgentId);
  const maxInOfficeShifts = normalizeMaxInOfficeShifts(targetAgent?.maxInOfficeShifts);
  if (isInOfficeShift(shift) && Number.isFinite(maxInOfficeShifts)
    && getAssignedInOfficeShiftCount(normalizedAgentId, shift.date) + 1 > maxInOfficeShifts) {
    return { ok: false, message: `${targetAgent?.name || 'You'} would exceed the weekly max in-office shifts by picking up this shift.` };
  }
  const maxShiftsPerWeek = normalizeMaxShiftsPerWeek(targetAgent?.maxShiftsPerWeek);
  if (Number.isFinite(maxShiftsPerWeek) && getAssignedShiftCount(normalizedAgentId, shift.date) + 1 > maxShiftsPerWeek) {
    const shouldContinue = confirm(`${targetAgent?.name || 'You'} would be scheduled for ${getAssignedShiftCount(normalizedAgentId, shift.date) + 1} shifts this week, above the maximum of ${maxShiftsPerWeek}. Pick up this shift anyway?`);
    if (!shouldContinue) return { ok: false, message: 'Shift pickup cancelled.' };
  }
  state.shifts = state.shifts.map((item) => Number(item.id) === normalizedShiftId
    ? { ...item, agentId: normalizedAgentId, updatedAt: getCurrentIsoTimestamp() }
    : item);
  const didSaveState = saveState();
  if (!didSaveState) {
    syncFromStorage();
    return { ok: false, message: 'Unable to save this change right now. Please check browser storage settings and try again.' };
  }
  void flushLocalSnapshotSync();
  return { ok: true };
}

async function saveAgentDetails(agentId, values) {
  const id = Number(agentId);
  const name = String(values?.name || '').trim();
  const email = normalizeEmail(values?.email);
  const profileUpdatedAt = getCurrentIsoTimestamp();
  const requestedAccessRole = normalizeUserRole(values?.accessRole);
  const accessRole = requestedAccessRole === userRoles.admin ? userRoles.agent : requestedAccessRole;
  const team = normalizeTeamLabel(String(values?.team || '').trim() || teamOptions[0]);
  const department = normalizeDepartment(values?.department);
  const employmentType = normalizeEmploymentType(values?.employmentType);
  const payRate = parseCurrencyAmount(String(values?.payRate ?? '0').trim());
  const attendancePoints = normalizeAttendancePoints(values?.attendancePoints);
  const pronouns = normalizePronouns(values?.pronouns);
  const shiftboardId = normalizeShiftboardId(values?.shiftboardId);
  const skills = normalizeAgentSkills(values?.skills);
  const maxInOfficeShifts = normalizeMaxInOfficeShifts(values?.maxInOfficeShifts);
  const maxShiftsPerWeek = normalizeMaxShiftsPerWeek(values?.maxShiftsPerWeek);

  if (!name) {
    return { ok: false, message: 'Name is required for each agent.' };
  }
  if (String(values?.employmentType || '').trim() && !employmentType) {
    return { ok: false, message: 'Select Full Time or Part Time for employment type.' };
  }
  if (!Number.isFinite(payRate) || payRate < 0) {
    return { ok: false, message: 'Pay rate must be a valid non-negative amount (example: $15.45).' };
  }
  if (isAgentEmailInUse(email, id)) {
    return { ok: false, message: 'That email is already in use by another account.' };
  }
  removeStaleAgentAccountsForEmail(email);

  state.agents = state.agents.map((agent) => Number(agent.id) === id
    ? {
        ...agent,
        id,
        name,
        email,
        team,
        department,
        employmentType,
        payRate,
        attendancePoints,
        pronouns,
        shiftboardId,
        skills,
        maxInOfficeShifts,
        maxShiftsPerWeek,
        updatedAt: profileUpdatedAt,
        profileUpdatedAt
      }
    : agent);

  const existingAgentUser = getUserByAgentId(id);
  if (existingAgentUser) {
    authUsers = authUsers.map((user) => user.id === existingAgentUser.id
      ? {
          ...user,
          email,
          pronouns,
          updatedAt: profileUpdatedAt,
          role: accessRole,
          profileUpdatedAt
        }
      : user);
  } else {
    const createdAt = profileUpdatedAt;
    authUsers.push(withRequiredEmail({
      id: createId(),
      username: createUniqueAgentUsername(email),
      email,
      phone: '',
      password: createTemporaryPassword(),
      passwordUpdatedAt: createdAt,
      createdAt,
      profileUpdatedAt: createdAt,
      mustChangePassword: true,
      calendarFeedToken: createCalendarFeedToken(),
      pronouns,
      role: accessRole,
      agentId: id
    }));
  }

  const didSaveState = saveState();
  if (!didSaveState) {
    const didSaveBackend = await saveStateToBackendFallback();
    if (!didSaveBackend) {
      syncFromStorage();
      return { ok: false, message: 'Unable to save agent details to browser storage or the shared backend. Please try again.' };
    }
  }

  const didSaveAuthUsers = saveAuthUsers({ persistProfilePhotos: false });
  if (!didSaveAuthUsers) {
    // The agent profile is already durable in the main state snapshot. Retry
    // account metadata through the backend without discarding that profile edit.
    void saveAuthUsersToBackend();
    console.warn('Agent profile saved, but account metadata could not be saved locally.');
  }

  // Wait for the shared backend (with retries for brief outages) so "saved" reflects what other devices will see.
  let didSyncBackend = true;
  if (backendApiBase) {
    didSyncBackend = false;
    const rawState = JSON.stringify(getPersistableStateSnapshot());
    const rawUsers = JSON.stringify(serializeAuthUsersForStorage(authUsers));
    for (let attempt = 0; attempt < 4 && !didSyncBackend; attempt += 1) {
      if (attempt > 0) {
        await new Promise((resolve) => window.setTimeout(resolve, 1000 * attempt));
      }
      didSyncBackend = await performSharedKeyPush(storageKey, rawState)
        && await performSharedKeyPush(authUsersKey, rawUsers);
    }
    if (didSyncBackend) {
      clearPendingStateSnapshotSyncIfCurrent(rawState);
      markSyncSuccess();
    }
  }

  let warning = '';
  if (!didSyncBackend) {
    warning = 'The agent profile was saved on this device, but it could not be synced to the shared backend. Other devices will not see the change until sync succeeds; keep this page open and check again shortly.';
  } else if (!didSaveAuthUsers) {
    warning = 'The agent profile was saved, but account access details may take a moment to synchronize.';
  }

  return { ok: true, warning };
}

function openAddAgentModal(onSubmit) {
  document.getElementById('add-agent-modal-overlay')?.remove();

  const overlay = document.createElement('div');
  overlay.id = 'add-agent-modal-overlay';
  overlay.style.cssText = 'position:fixed; inset:0; background:rgba(2,6,23,0.72); display:flex; align-items:center; justify-content:center; z-index:9999; padding:16px;';
  overlay.innerHTML = `
    <div style="width:min(720px, 100%); max-height:90vh; overflow:auto; background:#0b1220; color:#e5e7eb; border:1px solid rgba(255,255,255,0.18); border-radius:14px; padding:18px; box-shadow:0 24px 64px rgba(0,0,0,0.5);">
      <h2 style="margin:0 0 12px;">Add agent</h2>
      <p class="muted" style="margin:0 0 14px;">Create a new agent and their login account.</p>
      <form id="add-agent-form" class="stack">
        <div class="row" style="flex-wrap:wrap;">
          <label style="display:flex; flex-direction:column; gap:6px; min-width:220px; flex:1;">
            <span>Name</span>
            <input name="name" required />
          </label>
          <label style="display:flex; flex-direction:column; gap:6px; min-width:220px; flex:1;">
            <span>Email (optional)</span>
            <input name="email" type="email" />
          </label>
        </div>
        <div class="row" style="flex-wrap:wrap;">
          <label style="display:flex; flex-direction:column; gap:6px; min-width:220px; flex:1;">
            <span>Access level</span>
            <select name="accessRole" required>
              <option value="${userRoles.agent}">Agent</option>
              <option value="${userRoles.teamLead}">Team lead</option>
            </select>
          </label>
          <label style="display:flex; flex-direction:column; gap:6px; min-width:220px; flex:1;">
            <span>Team</span>
            <select name="team" required>
              ${teamOptions.map((team) => `<option value="${escapeHtml(team)}">${escapeHtml(team)}</option>`).join('')}
            </select>
          </label>
          <label style="display:flex; flex-direction:column; gap:6px; min-width:220px; flex:1;">
            <span>Department</span>
            <select name="department">
              <option value="">No department</option>
              ${departmentOptions.map((department) => `<option value="${escapeHtml(department)}">${escapeHtml(department)}</option>`).join('')}
            </select>
          </label>
        </div>
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(160px, 1fr)); gap:12px;">
          <label style="display:flex; flex-direction:column; gap:6px;">
            <span>Pay rate</span>
            <input name="payRate" type="text" inputmode="decimal" placeholder="$15.45" />
          </label>
          <label style="display:flex; flex-direction:column; gap:6px;">
            <span>Employment Type</span>
            <select name="employmentType">
              <option value="">Select employment type</option>
              <option value="Full Time">Full Time</option>
              <option value="Part Time">Part Time</option>
            </select>
          </label>
          <label style="display:flex; flex-direction:column; gap:6px;">
            <span>Attendance points</span>
            <input name="attendancePoints" type="number" inputmode="numeric" step="1" min="0" value="0" />
          </label>
          <label style="display:flex; flex-direction:column; gap:6px;">
            <span>Pronouns</span>
            <input name="pronouns" placeholder="e.g. she/her" maxlength="80" />
          </label>
          <label style="display:flex; flex-direction:column; gap:6px;">
            <span>Shiftboard ID</span>
            <input name="shiftboardId" placeholder="Shiftboard ID" maxlength="80" />
          </label>
          <label style="display:flex; flex-direction:column; gap:6px;">
            <span>Max in-office shifts</span>
            <input name="maxInOfficeShifts" type="number" inputmode="numeric" step="1" min="0" />
          </label>
          <label style="display:flex; flex-direction:column; gap:6px;">
            <span>Max shifts per week</span>
            <input name="maxShiftsPerWeek" type="number" inputmode="numeric" step="1" min="0" />
          </label>
        </div>
        <div class="card" style="padding:10px; margin-top:2px;">
          <div style="font-weight:600; margin-bottom:6px;">Skills</div>
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(160px, 1fr)); gap:8px;">
            ${agentSkillOptions.map((skill) => `
              <label style="display:flex; align-items:center; gap:8px;">
                <input type="checkbox" name="skills" value="${escapeHtml(skill.value)}" />
                <span>${escapeHtml(skill.label)}</span>
              </label>
            `).join('')}
          </div>
        </div>
        <div class="row" style="justify-content:flex-end; margin-top:8px;">
          <button type="button" id="add-agent-cancel" class="secondary">Cancel</button>
          <button type="submit">Add agent</button>
        </div>
      </form>
    </div>
  `;

  const closeModal = () => {
    document.removeEventListener('keydown', onEscape);
    overlay.remove();
  };
  const onEscape = (event) => {
    if (event.key === 'Escape') closeModal();
  };

  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) closeModal();
  });
  overlay.querySelector('#add-agent-cancel')?.addEventListener('click', closeModal);
  overlay.querySelector('#add-agent-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    if (onSubmit(new FormData(event.currentTarget))) {
      closeModal();
    }
  });

  document.addEventListener('keydown', onEscape);
  document.body.appendChild(overlay);
  overlay.querySelector('input[name="name"]')?.focus();
}

function openAgentEditModal(agent, onSave) {
  const existingOverlay = document.getElementById('agent-edit-modal-overlay');
  if (existingOverlay) {
    existingOverlay.remove();
  }

  const linkedUser = getUserByAgentId(agent.id);
  const accessRole = normalizeUserRole(linkedUser?.role || userRoles.agent);
  const selectedSkills = normalizeAgentSkills(agent.skills);
  const overlay = document.createElement('div');
  overlay.id = 'agent-edit-modal-overlay';
  overlay.style.cssText = 'position:fixed; inset:0; background:rgba(2,6,23,0.72); display:flex; align-items:center; justify-content:center; z-index:9999; padding:16px;';
  overlay.innerHTML = `
    <div style="width:min(720px, 100%); max-height:90vh; overflow:auto; background:#0b1220; color:#e5e7eb; border:1px solid rgba(255,255,255,0.18); border-radius:14px; padding:18px; box-shadow:0 24px 64px rgba(0,0,0,0.5);">
      <h2 style="margin:0 0 12px;">Edit agent</h2>
      <p class="muted" style="margin:0 0 14px;">Update agent details and hours from one place.</p>
      <form id="agent-edit-form" class="stack">
        <div class="row" style="flex-wrap:wrap;">
          <label style="display:flex; flex-direction:column; gap:6px; min-width:220px; flex:1;">
            <span>Name</span>
            <input name="name" value="${escapeHtml(agent.name || '')}" required />
          </label>
          <label style="display:flex; flex-direction:column; gap:6px; min-width:220px; flex:1;">
            <span>Email</span>
            <input name="email" type="email" value="${escapeHtml(getAgentAccountEmail(agent.id) || '')}" />
          </label>
        </div>
        <div class="row" style="flex-wrap:wrap;">
          <label style="display:flex; flex-direction:column; gap:6px; min-width:220px; flex:1;">
            <span>Access level</span>
            <select name="accessRole" required>
              <option value="${userRoles.agent}" ${accessRole === userRoles.agent ? 'selected' : ''}>Agent</option>
              <option value="${userRoles.teamLead}" ${accessRole === userRoles.teamLead ? 'selected' : ''}>Team lead</option>
            </select>
          </label>
          <label style="display:flex; flex-direction:column; gap:6px; min-width:220px; flex:1;">
            <span>Team</span>
            <select name="team" required>
              ${teamOptions.map((team) => `<option value="${team}" ${(agent.team || teamOptions[0]) === team ? 'selected' : ''}>${escapeHtml(team)}</option>`).join('')}
            </select>
          </label>
          <label style="display:flex; flex-direction:column; gap:6px; min-width:220px; flex:1;">
            <span>Department</span>
            <select name="department">
              <option value="" ${!agent.department ? 'selected' : ''}>No department</option>
              ${departmentOptions.map((department) => `<option value="${department}" ${agent.department === department ? 'selected' : ''}>${escapeHtml(department)}</option>`).join('')}
            </select>
          </label>
        </div>
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(160px, 1fr)); gap:12px;">
          <label style="display:flex; flex-direction:column; gap:6px;">
            <span>Pay rate</span>
            <input name="payRate" type="text" inputmode="decimal" value="${escapeHtml(Number(agent.payRate || 0).toFixed(2))}" />
          </label>
          <label style="display:flex; flex-direction:column; gap:6px;">
            <span>Employment Type</span>
            <select name="employmentType">
              <option value="">Select employment type</option>
              <option value="Full Time" ${normalizeEmploymentType(agent.employmentType) === 'Full Time' ? 'selected' : ''}>Full Time</option>
              <option value="Part Time" ${normalizeEmploymentType(agent.employmentType) === 'Part Time' ? 'selected' : ''}>Part Time</option>
            </select>
          </label>
          <label style="display:flex; flex-direction:column; gap:6px;">
            <span>Attendance points</span>
            <input name="attendancePoints" type="number" inputmode="numeric" step="1" min="0" value="${escapeHtml(normalizeAttendancePoints(agent.attendancePoints))}" />
          </label>
          <label style="display:flex; flex-direction:column; gap:6px;">
            <span>Pronouns</span>
            <input name="pronouns" placeholder="e.g. she/her" value="${escapeHtml(normalizePronouns(agent.pronouns))}" maxlength="80" />
          </label>
          <label style="display:flex; flex-direction:column; gap:6px;">
            <span>Shiftboard ID</span>
            <input name="shiftboardId" placeholder="Shiftboard ID" value="${escapeHtml(normalizeShiftboardId(agent.shiftboardId))}" maxlength="80" />
          </label>
          <label style="display:flex; flex-direction:column; gap:6px;">
            <span>Max in-office shifts</span>
            <input name="maxInOfficeShifts" type="number" inputmode="numeric" step="1" min="0" value="${escapeHtml(agent.maxInOfficeShifts ?? '')}" />
          </label>
          <label style="display:flex; flex-direction:column; gap:6px;">
            <span>Max shifts per week</span>
            <input name="maxShiftsPerWeek" type="number" inputmode="numeric" step="1" min="0" value="${escapeHtml(agent.maxShiftsPerWeek ?? '')}" />
          </label>
        </div>
        <div class="card" style="padding:10px; margin-top:2px;">
          <div style="font-weight:600; margin-bottom:6px;">Skills</div>
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(160px, 1fr)); gap:8px;">
            ${agentSkillOptions.map((skill) => `
              <label style="display:flex; align-items:center; gap:8px;">
                <input type="checkbox" name="skills" value="${escapeHtml(skill.value)}" ${selectedSkills.includes(skill.value) ? 'checked' : ''} />
                <span>${escapeHtml(skill.label)}</span>
              </label>
            `).join('')}
          </div>
        </div>
        <div class="row" style="justify-content:flex-end; margin-top:8px;">
          <button type="button" id="agent-edit-cancel" class="secondary">Cancel</button>
          <button type="submit">Save changes</button>
        </div>
      </form>
    </div>
  `;

  const closeModal = () => {
    document.removeEventListener('keydown', onEscape);
    overlay.remove();
  };

  const onEscape = (event) => {
    if (event.key === 'Escape') {
      closeModal();
    }
  };

  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) {
      closeModal();
    }
  });

  overlay.querySelector('#agent-edit-cancel')?.addEventListener('click', () => {
    closeModal();
  });

  overlay.querySelector('#agent-edit-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submitButton = event.currentTarget.querySelector('button[type="submit"]');
    if (submitButton) submitButton.disabled = true;
    const formData = new FormData(event.currentTarget);
    let result;
    try {
      result = await onSave({
        name: formData.get('name'),
        email: formData.get('email'),
        accessRole: formData.get('accessRole'),
        team: formData.get('team'),
        department: formData.get('department'),
        employmentType: formData.get('employmentType'),
        payRate: formData.get('payRate'),
        attendancePoints: formData.get('attendancePoints'),
        pronouns: formData.get('pronouns'),
        shiftboardId: formData.get('shiftboardId'),
        skills: formData.getAll('skills'),
        maxInOfficeShifts: formData.get('maxInOfficeShifts'),
        maxShiftsPerWeek: formData.get('maxShiftsPerWeek')
      });
    } catch (error) {
      console.error('Unable to save agent details.', error);
      result = { ok: false, message: 'Unable to save agent details. Please try again.' };
    }
    if (!result?.ok) {
      if (submitButton) submitButton.disabled = false;
      alert(result?.message || 'Unable to save agent details.');
      return;
    }
    closeModal();
    if (result?.warning) {
      alert(result.warning);
    }
  });

  document.addEventListener('keydown', onEscape);
  document.body.appendChild(overlay);
}

function openBulkShiftEditModal(shifts, onSave) {
  const existingOverlay = document.getElementById('bulk-shift-edit-modal-overlay');
  if (existingOverlay) existingOverlay.remove();
  const overlay = document.createElement('div');
  overlay.id = 'bulk-shift-edit-modal-overlay';
  overlay.style.cssText = 'position:fixed; inset:0; background:rgba(2,6,23,0.72); display:flex; align-items:center; justify-content:center; z-index:9999; padding:16px;';
  overlay.innerHTML = `
    <div style="width:min(560px, 100%); background:#0b1220; color:#e5e7eb; border:1px solid rgba(255,255,255,0.18); border-radius:14px; padding:18px; box-shadow:0 24px 64px rgba(0,0,0,0.5);">
      <h2 style="margin:0 0 8px;">Edit ${shifts.length} selected shift${shifts.length === 1 ? '' : 's'}</h2>
      <p class="muted" style="margin:0 0 14px;">Leave a field blank to keep each shift's current value.</p>
      <form id="bulk-shift-edit-form" class="stack">
        <div class="row" style="flex-wrap:wrap;">
          <label style="display:flex; flex-direction:column; gap:6px; flex:1; min-width:150px;"><span>Start time</span><input name="start" type="time" /></label>
          <label style="display:flex; flex-direction:column; gap:6px; flex:1; min-width:150px;"><span>End time</span><input name="end" type="time" /></label>
        </div>
        <label style="display:flex; flex-direction:column; gap:6px;"><span>Role</span><select name="role"><option value="">Leave unchanged</option><option value="__clear__">Clear role</option>${getRoleLegendItems().map((role) => `<option value="${escapeHtml(role)}">${escapeHtml(role)}</option>`).join('')}</select></label>
        <label style="display:flex; flex-direction:column; gap:6px;"><span>Agent Location</span><select name="agentLocation"><option value="">Leave unchanged</option><option value="__clear__">Clear agent location</option>${getAgentLocationCatalog().map((location) => `<option value="${escapeHtml(location)}">${escapeHtml(location)}</option>`).join('')}</select></label>
        <label style="display:flex; flex-direction:column; gap:6px;"><span>Shift location</span><select name="location"><option value="">Leave unchanged</option><option value="__clear__">Clear shift location</option>${getLocationCatalogForScope().map((location) => `<option value="${escapeHtml(location)}">${escapeHtml(location)}</option>`).join('')}</select></label>
        <label style="display:flex; flex-direction:column; gap:6px;"><span>Venue</span><select name="venue"><option value="">Leave unchanged</option><option value="__clear__">Clear venue</option>${getLocationCatalogForScope().map((location) => `<option value="${escapeHtml(location)}">${escapeHtml(location)}</option>`).join('')}</select></label>
        <div class="row" style="justify-content:flex-end; margin-top:8px;"><button type="button" id="bulk-shift-edit-cancel" class="secondary">Cancel</button><button type="submit">Apply changes</button></div>
      </form>
    </div>
  `;
  const closeModal = () => overlay.remove();
  overlay.addEventListener('click', (event) => { if (event.target === overlay) closeModal(); });
  overlay.querySelector('#bulk-shift-edit-cancel')?.addEventListener('click', closeModal);
  overlay.querySelector('#bulk-shift-edit-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const start = String(formData.get('start') || '').trim();
    const end = String(formData.get('end') || '').trim();
    const roleValue = String(formData.get('role') || '').trim();
    const agentLocationValue = String(formData.get('agentLocation') || '').trim();
    const locationValue = String(formData.get('location') || '').trim();
    const venueValue = String(formData.get('venue') || '').trim();
    if (!start && !end && !roleValue && !agentLocationValue && !locationValue && !venueValue) {
      alert('Choose at least one field to change.');
      return;
    }
    if ((start && !end) || (!start && end) || (start && end && toMinutes(end) <= toMinutes(start))) {
      alert('Enter both times, with the end time later than the start time.');
      return;
    }
    const didSave = await onSave({
      start,
      end,
      role: roleValue === '__clear__' ? null : roleValue,
      agentLocation: agentLocationValue === '__clear__' ? null : agentLocationValue,
      location: locationValue === '__clear__' ? null : locationValue,
      venue: venueValue === '__clear__' ? null : venueValue
    });
    if (didSave) closeModal();
  });
  document.body.appendChild(overlay);
}

function openAvailabilityRequestEditModal(request, onSave) {
  const existingOverlay = document.getElementById('availability-request-edit-modal-overlay');
  if (existingOverlay) {
    existingOverlay.remove();
  }

  const overlay = document.createElement('div');
  overlay.id = 'availability-request-edit-modal-overlay';
  overlay.style.cssText = 'position:fixed; inset:0; background:rgba(2,6,23,0.72); display:flex; align-items:center; justify-content:center; z-index:9999; padding:16px;';
  overlay.innerHTML = `
    <div style="width:min(720px, 100%); max-height:90vh; overflow:auto; background:#0b1220; color:#e5e7eb; border:1px solid rgba(255,255,255,0.18); border-radius:14px; padding:18px; box-shadow:0 24px 64px rgba(0,0,0,0.5);">
      <h2 style="margin:0 0 12px;">Edit approved PTO request</h2>
      <p class="muted" style="margin:0 0 14px;">Update the approved PTO details for this request.</p>
      <form id="availability-request-edit-form" class="stack">
        <div class="row" style="flex-wrap:wrap;">
          <label style="display:flex; flex-direction:column; gap:6px; min-width:220px; flex:1;">
            <span>Agent</span>
            <input type="text" value="${escapeHtml(getAgent(request.agentId)?.name || 'Unknown')}" disabled />
          </label>
          <label style="display:flex; flex-direction:column; gap:6px; min-width:180px; flex:1;">
            <span>Date</span>
            <input name="unavailableDate" type="date" value="${escapeHtml(request.unavailableDate || '')}" required />
          </label>
        </div>

        <div class="row" style="flex-wrap:wrap;">
          <label style="display:flex; flex-direction:column; gap:6px; min-width:150px; flex:1;">
            <span>Start</span>
            <input name="unavailableStart" type="time" value="${escapeHtml(request.unavailableStart || '09:00')}" required />
          </label>
          <label style="display:flex; flex-direction:column; gap:6px; min-width:150px; flex:1;">
            <span>End</span>
            <input name="unavailableEnd" type="time" value="${escapeHtml(request.unavailableEnd || '17:00')}" required />
          </label>
        </div>

        <label style="display:flex; flex-direction:column; gap:6px;">
          <span>Note</span>
          <textarea name="note" rows="4" required>${escapeHtml(request.note || '')}</textarea>
        </label>

        <div class="row" style="justify-content:flex-end; margin-top:8px;">
          <button type="button" id="availability-request-edit-cancel" class="secondary">Cancel</button>
          <button type="submit">Save changes</button>
        </div>
      </form>
    </div>
  `;

  const closeModal = () => {
    document.removeEventListener('keydown', onEscape);
    overlay.remove();
  };

  const onEscape = (event) => {
    if (event.key === 'Escape') {
      closeModal();
    }
  };

  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) {
      closeModal();
    }
  });

  overlay.querySelector('#availability-request-edit-cancel')?.addEventListener('click', () => {
    closeModal();
  });

  overlay.querySelector('#availability-request-edit-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const nextDate = String(formData.get('unavailableDate') || '').trim();
    if (!getDayFromDate(nextDate)) {
      alert('Enter a valid PTO date.');
      return;
    }

    const nextStart = String(formData.get('unavailableStart') || '').trim();
    const nextEnd = String(formData.get('unavailableEnd') || '').trim();
    if (!nextStart || !nextEnd || toMinutes(nextEnd) <= toMinutes(nextStart)) {
      alert('End time must be later than start time.');
      return;
    }

    const nextNote = String(formData.get('note') || '').trim();
    if (!nextNote) {
      alert('Enter a note for this PTO request.');
      return;
    }

    onSave({
      ...request,
      unavailableDate: nextDate,
      unavailableStart: nextStart,
      unavailableEnd: nextEnd,
      note: nextNote,
      updatedAt: new Date().toISOString()
    });
    closeModal();
  });

  document.addEventListener('keydown', onEscape);
  document.body.appendChild(overlay);
}

function openAvailabilityRequestDetailsModal(request) {
  if (!request) return;
  const existingOverlay = document.getElementById('availability-request-details-modal-overlay');
  if (existingOverlay) {
    existingOverlay.remove();
  }

  const typeMeta = getAvailabilityRequestTypeMeta(request);
  const statusValue = String(request?.status || 'pending');
  const statusStyles = getAvailabilityStatusStyles(statusValue);
  const recurrenceLabel = getAvailabilityRecurrenceLabel(request);
  const agentName = getAgent(request?.agentId)?.name || request?.requesterName || 'Unknown';
  const currentUser = getCurrentUser();
  const canSeeRequestIdentity = isAdminUser(currentUser)
    || isAdminAssistantUser(currentUser)
    || isAdminAssistantProfilesUser(currentUser);
  const canSeePrivateDetails = canViewAvailabilityRequestPrivateDetails(request, currentUser);
  const visibleAgentName = canSeeRequestIdentity ? agentName : 'Anonymous agent';
  const canManageRequestDetails = canManageAvailability(currentUser);
  const isRecurringAvailability = String(request?.unavailabilityType || '').trim() === 'Availability'
    && String(request?.recurrenceType || '').trim().toLowerCase() === 'weekly';
  const recurringSeriesRequestIds = isRecurringAvailability ? getAvailabilityRecurringSeriesRequestIds(request) : [];

  const overlay = document.createElement('div');
  overlay.id = 'availability-request-details-modal-overlay';
  overlay.style.cssText = 'position:fixed; inset:0; background:rgba(2,6,23,0.72); display:flex; align-items:center; justify-content:center; z-index:9999; padding:16px;';
  overlay.innerHTML = `
    <div style="width:min(760px, 100%); max-height:90vh; overflow:auto; background:#0b1220; color:#e5e7eb; border:1px solid rgba(255,255,255,0.18); border-radius:14px; padding:18px; box-shadow:0 24px 64px rgba(0,0,0,0.5);">
      <div class="row" style="justify-content:space-between; align-items:center; margin-bottom:10px; gap:8px;">
        <h2 style="margin:0;">Availability request details</h2>
        <button type="button" id="availability-request-details-close" class="secondary">Close</button>
      </div>
      <div class="row" style="gap:8px; flex-wrap:wrap; margin-bottom:10px;">
        <span class="chip" style="${typeMeta.style}">${escapeHtml(typeMeta.label)}</span>
        <span class="chip" style="${statusStyles} border:1px solid rgba(255,255,255,0.2);">${escapeHtml(statusValue)}</span>
      </div>

      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:10px;">
        <div class="card" style="padding:10px;">
          <strong>Agent</strong>
          <div class="muted" style="margin-top:4px;">${escapeHtml(visibleAgentName)}</div>
        </div>
        <div class="card" style="padding:10px;">
          <strong>Date</strong>
          <div class="muted" style="margin-top:4px;">${escapeHtml(request?.unavailableDate || 'Not set')}</div>
        </div>
        <div class="card" style="padding:10px;">
          <strong>Time</strong>
          <div class="muted" style="margin-top:4px;">${escapeHtml(formatTimeRange(request?.unavailableStart || '--:--', request?.unavailableEnd || '--:--'))}</div>
        </div>
        <div class="card" style="padding:10px;">
          <strong>Recurrence</strong>
          <div class="muted" style="margin-top:4px;">${escapeHtml(recurrenceLabel)}</div>
        </div>
        <div class="card" style="padding:10px;">
          <strong>Requested by</strong>
          <div class="muted" style="margin-top:4px;">${escapeHtml(canSeeRequestIdentity ? (request?.requesterName || 'Unknown') : 'Hidden')}</div>
        </div>
        <div class="card" style="padding:10px;">
          <strong>Requester email</strong>
          <div class="muted" style="margin-top:4px;">${escapeHtml(canSeeRequestIdentity ? (request?.requesterEmail || 'Not set') : 'Hidden')}</div>
        </div>
      </div>

      <div class="card" style="padding:10px; margin-top:10px;">
        <strong>Submitted</strong>
        <div class="muted" style="margin-top:4px;">${escapeHtml(request?.requestedAt ? new Date(request.requestedAt).toLocaleString() : 'Unknown')}</div>
      </div>

      ${canSeePrivateDetails && request?.note ? `<div class="card" style="padding:10px; margin-top:10px;"><strong>Note</strong><div class="muted" style="margin-top:4px; white-space:pre-wrap;">${escapeHtml(request.note)}</div></div>` : ''}

      ${canManageRequestDetails ? `<div class="row" style="justify-content:flex-end; gap:8px; flex-wrap:wrap; margin-top:12px;">
        ${isRecurringAvailability ? `
          <span class="muted" style="margin-right:auto;">Recurring request: choose whether to delete one date or the full series.</span>
          <button type="button" id="availability-request-details-delete-one" class="danger">Delete this date</button>
          <button type="button" id="availability-request-details-delete-series" class="danger">Delete full recurring request</button>
        ` : `
          <button type="button" id="availability-request-details-delete-single" class="danger">Delete request</button>
        `}
      </div>` : ''}
    </div>
  `;

  const closeModal = () => {
    document.removeEventListener('keydown', onEscape);
    overlay.remove();
  };

  const onEscape = (event) => {
    if (event.key === 'Escape') {
      closeModal();
    }
  };

  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) {
      closeModal();
    }
  });

  overlay.querySelector('#availability-request-details-close')?.addEventListener('click', () => {
    closeModal();
  });

  overlay.querySelector('#availability-request-details-delete-single')?.addEventListener('click', () => {
    closeModal();
    deleteAvailabilityRequestsByIds([request.id], {
      confirmMessage: `Delete this ${String(request.unavailabilityType || '').trim() || 'availability'} submission for ${agentName} on ${request.unavailableDate || 'the selected date'}?`
    });
  });

  overlay.querySelector('#availability-request-details-delete-one')?.addEventListener('click', () => {
    closeModal();
    deleteAvailabilityRequestsByIds([request.id], {
      confirmMessage: `Delete this recurring availability date for ${agentName} on ${request.unavailableDate || 'the selected date'}?`
    });
  });

  overlay.querySelector('#availability-request-details-delete-series')?.addEventListener('click', () => {
    closeModal();
    deleteAvailabilityRequestsByIds(recurringSeriesRequestIds, {
      confirmMessage: `Delete the full recurring availability request for ${agentName} (${recurringSeriesRequestIds.length} date${recurringSeriesRequestIds.length === 1 ? '' : 's'})?`
    });
  });

  document.addEventListener('keydown', onEscape);
  document.body.appendChild(overlay);
}

function openAvailabilityRequestListModal(requests, dateLabel = '') {
  const requestList = Array.isArray(requests) ? requests.filter(Boolean) : [];
  if (requestList.length === 0) {
    alert('No requests were found for this date.');
    return;
  }

  const existingOverlay = document.getElementById('availability-request-list-modal-overlay');
  if (existingOverlay) {
    existingOverlay.remove();
  }

  const normalizedDateLabel = String(dateLabel || '').trim();
  const orderedRequests = [...requestList].sort((left, right) => compareAvailabilityRequestTypes(left, right)
    || String(left?.requestedAt || '').localeCompare(String(right?.requestedAt || '')));

  const overlay = document.createElement('div');
  overlay.id = 'availability-request-list-modal-overlay';
  overlay.style.cssText = 'position:fixed; inset:0; background:rgba(2,6,23,0.72); display:flex; align-items:center; justify-content:center; z-index:9999; padding:16px;';
  overlay.innerHTML = `
    <div style="width:min(760px, 100%); max-height:90vh; overflow:auto; background:#0b1220; color:#e5e7eb; border:1px solid rgba(255,255,255,0.18); border-radius:14px; padding:18px; box-shadow:0 24px 64px rgba(0,0,0,0.5);">
      <div class="row" style="justify-content:space-between; align-items:center; margin-bottom:10px; gap:8px;">
        <div>
          <h2 style="margin:0;">Requests for ${escapeHtml(normalizedDateLabel || 'selected date')}</h2>
          <div class="muted">${orderedRequests.length} request${orderedRequests.length === 1 ? '' : 's'} on this date</div>
        </div>
        <button type="button" id="availability-request-list-close" class="secondary">Close</button>
      </div>

      <div style="display:flex; flex-direction:column; gap:8px;">
        ${orderedRequests.map((request) => {
          const typeMeta = getAvailabilityRequestTypeMeta(request);
          const statusValue = normalizeAvailabilityRequestStatus(request?.status);
          const statusStyles = getAvailabilityStatusStyles(statusValue);
          const requesterLabel = getAvailabilityRequestViewerLabel(request);
          const canSeePrivateDetails = canViewAvailabilityRequestPrivateDetails(request);
          return `
            <button type="button" data-open-availability-request-from-list="${request.id}" style="text-align:left; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.14); color:#e5e7eb; border-radius:10px; padding:10px; cursor:pointer;">
              <div class="row" style="justify-content:space-between; align-items:flex-start; gap:8px;">
                <div>
                  <div class="row" style="gap:6px; flex-wrap:wrap; margin-bottom:4px;">
                    <span class="chip" style="${typeMeta.style}">${escapeHtml(typeMeta.label)}</span>
                    <span class="chip" style="${statusStyles} border:1px solid rgba(255,255,255,0.2);">${escapeHtml(statusValue)}</span>
                  </div>
                  <strong>${escapeHtml(requesterLabel)}</strong>
                  <div class="muted">${escapeHtml(formatTimeRange(request?.unavailableStart || '--:--', request?.unavailableEnd || '--:--'))}</div>
                  ${canSeePrivateDetails && request?.note ? `<div class="muted" style="margin-top:2px;">Note: ${escapeHtml(request.note)}</div>` : ''}
                </div>
                <span class="muted" style="font-size:12px;">View details</span>
              </div>
            </button>
          `;
        }).join('')}
      </div>
    </div>
  `;

  const closeModal = () => {
    document.removeEventListener('keydown', onEscape);
    overlay.remove();
  };

  const onEscape = (event) => {
    if (event.key === 'Escape') {
      closeModal();
    }
  };

  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) {
      closeModal();
    }
  });

  overlay.querySelector('#availability-request-list-close')?.addEventListener('click', () => {
    closeModal();
  });

  overlay.querySelectorAll('[data-open-availability-request-from-list]').forEach((button) => {
    button.addEventListener('click', () => {
      const requestId = Number(button.getAttribute('data-open-availability-request-from-list'));
      if (!requestId) return;
      const targetRequest = getAllAvailabilityRequests().find((entry) => Number(entry.id) === requestId);
      if (!targetRequest) return;
      closeModal();
      openAvailabilityRequestDetailsModal(targetRequest);
    });
  });

  document.addEventListener('keydown', onEscape);
  document.body.appendChild(overlay);
}

function openAgentPendingRequestEditModal(request, onSave) {
  if (!request) return;
  const statusValue = normalizeAvailabilityRequestStatus(request.status);
  if (statusValue !== 'pending') {
    alert('Only pending requests can be edited.');
    return;
  }

  const existingOverlay = document.getElementById('agent-pending-request-edit-modal-overlay');
  if (existingOverlay) {
    existingOverlay.remove();
  }

  const agentName = getAgent(request.agentId)?.name || request.requesterName || 'Agent';
  const unavailabilityType = String(request.unavailabilityType || 'Availability').trim();

  const overlay = document.createElement('div');
  overlay.id = 'agent-pending-request-edit-modal-overlay';
  overlay.style.cssText = 'position:fixed; inset:0; background:rgba(2,6,23,0.72); display:flex; align-items:center; justify-content:center; z-index:9999; padding:16px;';
  overlay.innerHTML = `
    <div style="width:min(600px, 100%); max-height:90vh; overflow:auto; background:#0b1220; color:#e5e7eb; border:1px solid rgba(255,255,255,0.18); border-radius:14px; padding:20px; box-shadow:0 24px 64px rgba(0,0,0,0.5);">
      <div class="row" style="justify-content:space-between; align-items:center; margin-bottom:12px;">
        <h2 style="margin:0;">Edit pending request</h2>
        <span class="chip" style="background:#FDD592; color:#4B3A1F; border:1px solid rgba(0,0,0,0.2);">Pending</span>
      </div>
      <p class="muted" style="margin:0 0 16px;">Update your request details before admin review.</p>

      <form id="agent-pending-request-edit-form" class="stack" style="display:flex; flex-direction:column; gap:12px;">
        <div class="row" style="flex-wrap:wrap; gap:12px;">
          <label style="display:flex; flex-direction:column; gap:6px; flex:1; min-width:200px;">
            <span style="font-size:0.9rem; font-weight:600;">Agent</span>
            <input type="text" value="${escapeHtml(agentName)}" disabled style="padding:8px; border-radius:6px; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.15); color:#9ca3af;" />
          </label>
          <label style="display:flex; flex-direction:column; gap:6px; flex:1; min-width:180px;">
            <span style="font-size:0.9rem; font-weight:600;">Request Type</span>
            <select name="unavailabilityType" style="padding:8px; border-radius:6px;">
              <option value="Availability" ${unavailabilityType === 'Availability' ? 'selected' : ''}>Availability</option>
              <option value="PTO" ${unavailabilityType === 'PTO' ? 'selected' : ''}>PTO / Time Off</option>
            </select>
          </label>
        </div>

        <div class="row" style="flex-wrap:wrap; gap:12px;">
          <label style="display:flex; flex-direction:column; gap:6px; flex:1; min-width:180px;">
            <span style="font-size:0.9rem; font-weight:600;">Date</span>
            <input name="unavailableDate" type="date" value="${escapeHtml(request.unavailableDate || '')}" required style="padding:8px; border-radius:6px;" />
          </label>
          <label style="display:flex; flex-direction:column; gap:6px; flex:1; min-width:140px;">
            <span style="font-size:0.9rem; font-weight:600;">Start time</span>
            <input name="unavailableStart" type="time" value="${escapeHtml(request.unavailableStart || '00:00')}" required style="padding:8px; border-radius:6px;" />
          </label>
          <label style="display:flex; flex-direction:column; gap:6px; flex:1; min-width:140px;">
            <span style="font-size:0.9rem; font-weight:600;">End time</span>
            <input name="unavailableEnd" type="time" value="${escapeHtml(request.unavailableEnd || '23:59')}" required style="padding:8px; border-radius:6px;" />
          </label>
        </div>

        <label style="display:flex; flex-direction:column; gap:6px;">
          <span style="font-size:0.9rem; font-weight:600;">Note / Reason</span>
          <textarea name="note" rows="3" required style="padding:8px; border-radius:6px;">${escapeHtml(request.note || '')}</textarea>
        </label>

        <div class="row" style="justify-content:space-between; align-items:center; margin-top:12px; gap:8px; flex-wrap:wrap;">
          <button type="button" id="agent-pending-request-delete" class="danger" style="background:#AB5C57; color:#fff; border:none; padding:8px 14px; border-radius:6px; cursor:pointer;">Cancel / Delete request</button>
          <div class="row" style="gap:8px;">
            <button type="button" id="agent-pending-request-cancel" class="secondary">Close</button>
            <button type="submit" style="padding:8px 16px;">Save changes</button>
          </div>
        </div>
      </form>
    </div>
  `;

  const closeModal = () => {
    document.removeEventListener('keydown', onEscape);
    overlay.remove();
  };

  const onEscape = (event) => {
    if (event.key === 'Escape') closeModal();
  };

  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) closeModal();
  });

  overlay.querySelector('#agent-pending-request-cancel')?.addEventListener('click', closeModal);

  overlay.querySelector('#agent-pending-request-delete')?.addEventListener('click', () => {
    const shouldDelete = confirm(`Are you sure you want to cancel and delete this pending ${request.unavailabilityType || 'availability'} request for ${request.unavailableDate}?`);
    if (!shouldDelete) return;

    deleteAvailabilityRequestsByIds([request.id], { confirmMessage: '' });
    closeModal();
    if (typeof onSave === 'function') onSave();
  });

  overlay.querySelector('#agent-pending-request-edit-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const nextDate = String(formData.get('unavailableDate') || '').trim();
    if (!getDayFromDate(nextDate)) {
      alert('Please enter a valid date.');
      return;
    }

    if (isBlackoutDate(nextDate, normalizeDepartment(getAgent(request.agentId)?.department))) {
      alert(`Cannot schedule for ${nextDate} due to a blackout date. Please check in with your manager directly.`);
      return;
    }

    const nextStart = String(formData.get('unavailableStart') || '').trim();
    const nextEnd = String(formData.get('unavailableEnd') || '').trim();
    if (!nextStart || !nextEnd || toMinutes(nextEnd) <= toMinutes(nextStart)) {
      alert('End time must be later than start time.');
      return;
    }

    const nextNote = String(formData.get('note') || '').trim();
    if (!nextNote) {
      alert('Please enter a note for this request.');
      return;
    }

    const nextType = String(formData.get('unavailabilityType') || 'Availability').trim();

    const allRequests = getAllAvailabilityRequests();
    const targetIndex = allRequests.findIndex((r) => String(r.id) === String(request.id));
    if (targetIndex >= 0) {
      allRequests[targetIndex] = {
        ...allRequests[targetIndex],
        unavailabilityType: nextType,
        unavailableDate: nextDate,
        unavailableStart: nextStart,
        unavailableEnd: nextEnd,
        note: nextNote,
        updatedAt: new Date().toISOString()
      };
      saveAvailabilityRequests(allRequests);
      saveState();
      alert('Pending request updated successfully.');
    }

    closeModal();
    if (typeof onSave === 'function') onSave();
  });

  document.addEventListener('keydown', onEscape);
  document.body.appendChild(overlay);
}

function openPublicAvailabilityDayModal(dateValue, requests, viewingAgentId) {
  const requestList = Array.isArray(requests)
    ? requests.filter(isAvailabilityRequestActive).sort(compareAvailabilityRequestTypes)
    : [];
  if (requestList.length === 0) {
    alert('No requests for this date.');
    return;
  }

  const existingOverlay = document.getElementById('public-availability-day-modal-overlay');
  if (existingOverlay) {
    existingOverlay.remove();
  }

  const overlay = document.createElement('div');
  overlay.id = 'public-availability-day-modal-overlay';
  overlay.style.cssText = 'position:fixed; inset:0; background:rgba(2,6,23,0.72); display:flex; align-items:center; justify-content:center; z-index:9999; padding:16px;';
  overlay.innerHTML = `
    <div style="width:min(680px, 100%); max-height:90vh; overflow:auto; background:#0b1220; color:#e5e7eb; border:1px solid rgba(255,255,255,0.18); border-radius:14px; padding:18px; box-shadow:0 24px 64px rgba(0,0,0,0.5);">
      <div class="row" style="justify-content:space-between; align-items:center; margin-bottom:12px; gap:8px;">
        <div>
          <h2 style="margin:0;">Submitted requests for ${escapeHtml(dateValue)}</h2>
          <div class="muted">${requestList.length} request${requestList.length === 1 ? '' : 's'} on this date</div>
        </div>
        <button type="button" id="public-availability-day-modal-close" class="secondary">Close</button>
      </div>

      <div style="display:flex; flex-direction:column; gap:8px;">
        ${requestList.map((request) => {
          const typeMeta = getAvailabilityRequestTypeMeta(request);
          const statusValue = normalizeAvailabilityRequestStatus(request?.status);
          const statusStyles = getAvailabilityStatusStyles(statusValue);
          const isOwnRequest = viewingAgentId > 0 && Number(request.agentId) === viewingAgentId;
          const isPending = statusValue === 'pending';
          const agentLabel = getPublicAvailabilityViewAgentLabel(request, viewingAgentId);

          return `
            <div class="card" style="padding:10px 12px; border-left:4px solid ${statusValue === 'approved' ? '#7AACAF' : statusValue === 'rejected' ? '#4A4A4D' : '#FDD592'};">
              <div class="row" style="justify-content:space-between; align-items:flex-start; gap:8px; flex-wrap:wrap;">
                <div>
                  <div class="row" style="gap:6px; flex-wrap:wrap; margin-bottom:4px;">
                    <span class="chip" style="${typeMeta.style}">${escapeHtml(typeMeta.label)}</span>
                    <span class="chip" style="${statusStyles} border:1px solid rgba(255,255,255,0.2);">${escapeHtml(statusValue)}</span>
                  </div>
                  <strong>${escapeHtml(agentLabel)}</strong>
                  <div class="muted">${escapeHtml(formatTimeRange(request?.unavailableStart || '--:--', request?.unavailableEnd || '--:--'))}</div>
                  ${isOwnRequest && request?.note ? `<div class="muted" style="margin-top:2px;">Note: ${escapeHtml(request.note)}</div>` : ''}
                </div>
                ${isOwnRequest && isPending ? `
                  <button type="button" data-edit-pending-from-modal="${request.id}" style="padding:4px 10px; font-size:12px;">âœï¸ Edit request</button>
                ` : ''}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;

  const closeModal = () => {
    document.removeEventListener('keydown', onEscape);
    overlay.remove();
  };

  const onEscape = (event) => {
    if (event.key === 'Escape') closeModal();
  };

  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) closeModal();
  });

  overlay.querySelector('#public-availability-day-modal-close')?.addEventListener('click', closeModal);

  overlay.querySelectorAll('[data-edit-pending-from-modal]').forEach((button) => {
    button.addEventListener('click', () => {
      const requestId = Number(button.getAttribute('data-edit-pending-from-modal'));
      const targetRequest = getAllAvailabilityRequests().find((r) => Number(r.id) === requestId);
      closeModal();
      if (targetRequest) {
        openAgentPendingRequestEditModal(targetRequest, () => {
          renderPublicAvailabilityViewPage();
        });
      }
    });
  });

  document.addEventListener('keydown', onEscape);
  document.body.appendChild(overlay);
}

function getDayFromDate(dateValue) {
  const parsedDate = new Date(`${dateValue}T00:00:00`);
  if (Number.isNaN(parsedDate.getTime())) {
    return '';
  }
  const mondayBasedIndex = (parsedDate.getDay() + 6) % 7;
  return days[mondayBasedIndex] || '';
}

function formatIsoDateLocal(dateValue) {
  if (!(dateValue instanceof Date) || Number.isNaN(dateValue.getTime())) {
    return '';
  }
  const year = dateValue.getFullYear();
  const month = String(dateValue.getMonth() + 1).padStart(2, '0');
  const dayOfMonth = String(dateValue.getDate()).padStart(2, '0');
  return `${year}-${month}-${dayOfMonth}`;
}

function getCurrentLocalIsoDate() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: appTimeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function getCurrentLocalMonthValue() {
  return getCurrentLocalIsoDate().slice(0, 7);
}

function getMonthDateValues(monthValue) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(monthValue || ''));
  if (!match) return [];
  const year = Number(match[1]);
  const month = Number(match[2]);
  const daysInMonth = new Date(year, month, 0).getDate();
  return Array.from({ length: daysInMonth }, (_, index) => `${match[1]}-${match[2]}-${String(index + 1).padStart(2, '0')}`);
}

function getNextDateForWeekdayOnOrAfter(anchorDate, weekdayLabel) {
  const parsedDate = new Date(`${String(anchorDate || '').slice(0, 10)}T00:00:00`);
  const targetIndex = days.indexOf(String(weekdayLabel || ''));
  if (Number.isNaN(parsedDate.getTime()) || targetIndex < 0) {
    return '';
  }
  const currentIndex = (parsedDate.getDay() + 6) % 7;
  const deltaDays = (targetIndex - currentIndex + 7) % 7;
  parsedDate.setDate(parsedDate.getDate() + deltaDays);
  return formatIsoDateLocal(parsedDate);
}

function buildWeeklyRecurringDates(startDate, weekdayLabel, endDate, maxOccurrences = 104) {
  const normalizedStartDate = String(startDate || '').slice(0, 10);
  const normalizedEndDate = String(endDate || '').slice(0, 10);
  if (!normalizedStartDate || !normalizedEndDate || !days.includes(String(weekdayLabel || ''))) {
    return { dates: [], truncated: false };
  }

  const parsedStartDate = new Date(`${normalizedStartDate}T00:00:00`);
  const parsedEndDate = new Date(`${normalizedEndDate}T00:00:00`);
  if (Number.isNaN(parsedStartDate.getTime()) || Number.isNaN(parsedEndDate.getTime()) || parsedEndDate < parsedStartDate) {
    return { dates: [], truncated: false };
  }

  let cursor = getNextDateForWeekdayOnOrAfter(normalizedStartDate, weekdayLabel);
  if (!cursor) {
    return { dates: [], truncated: false };
  }

  const dates = [];
  let truncated = false;
  while (cursor && cursor <= normalizedEndDate) {
    dates.push(cursor);
    if (dates.length >= maxOccurrences) {
      truncated = true;
      break;
    }
    const nextDate = new Date(`${cursor}T00:00:00`);
    nextDate.setDate(nextDate.getDate() + 7);
    cursor = formatIsoDateLocal(nextDate);
  }

  return { dates, truncated };
}

function buildWeeklyRecurringPlans(startDate, weekdayLabels, endDate) {
  const selectedDays = new Set((Array.isArray(weekdayLabels) ? weekdayLabels : []).map((day) => String(day || '').trim()));
  return days
    .filter((day) => selectedDays.has(day))
    .map((day) => ({
      day,
      ...buildWeeklyRecurringDates(startDate, day, endDate)
    }))
    .filter((plan) => plan.dates.length > 0);
}

function getSelectedWeekdays(formData, fieldName) {
  const selectedDays = new Set(formData.getAll(fieldName).map((value) => String(value || '').trim()));
  return days.filter((day) => selectedDays.has(day));
}

function buildDateRangeDates(startDate, endDate, maxDays = 366) {
  const normalizedStartDate = String(startDate || '').slice(0, 10);
  const normalizedEndDate = String(endDate || '').slice(0, 10);
  if (!normalizedStartDate || !normalizedEndDate) {
    return { dates: [], truncated: false };
  }

  const parsedStartDate = new Date(`${normalizedStartDate}T00:00:00`);
  const parsedEndDate = new Date(`${normalizedEndDate}T00:00:00`);
  if (Number.isNaN(parsedStartDate.getTime()) || Number.isNaN(parsedEndDate.getTime()) || parsedEndDate < parsedStartDate) {
    return { dates: [], truncated: false };
  }

  const dates = [];
  let cursor = new Date(parsedStartDate);
  let truncated = false;
  while (cursor <= parsedEndDate) {
    dates.push(formatIsoDateLocal(cursor));
    if (dates.length >= maxDays) {
      truncated = true;
      break;
    }
    cursor.setDate(cursor.getDate() + 1);
  }

  return { dates, truncated };
}

function getAvailabilityRecurrenceLabel(request) {
  if (request?.recurrenceType !== 'weekly') {
    return 'One-time request';
  }
  const recurrenceDay = days.includes(String(request.recurrenceDay || ''))
    ? request.recurrenceDay
    : getDayFromDate(request.unavailableDate || '');
  const recurrenceEndDate = String(request.recurrenceEndDate || '').slice(0, 10);
  if (recurrenceDay && recurrenceEndDate) {
    return `Repeats weekly on ${recurrenceDay} through ${recurrenceEndDate}`;
  }
  if (recurrenceDay) {
    return `Repeats weekly on ${recurrenceDay}`;
  }
  return 'Recurring weekly';
}

function getWeeklySpend(referenceDateValue = '', options = {}) {
  const weekDates = getCalendarWeekDates(referenceDateValue || getActiveCalendarWeekReference());
  const publishedOnly = Boolean(options.publishedOnly);
  const departmentScope = getCurrentUserDepartmentScope();
  return state.shifts
    .filter((shift) => (!publishedOnly || shift.status === shiftStatuses.published))
    .filter((shift) => shiftIsInWeek(shift, weekDates))
    .filter((shift) => isAgentInDepartmentScope(shift.agentId, departmentScope))
    .reduce((sum, shift) => {
    const agent = getAgent(shift.agentId);
    return sum + (agent ? agent.payRate * shift.durationHours : 0);
  }, 0);
}

function getSpendByDay() {
  const departmentScope = getCurrentUserDepartmentScope();
  return days.reduce((acc, day) => {
    const spend = state.shifts.filter((shift) => shift.day === day && isAgentInDepartmentScope(shift.agentId, departmentScope)).reduce((sum, shift) => {
      const agent = getAgent(shift.agentId);
      return sum + (agent ? agent.payRate * shift.durationHours : 0);
    }, 0);
    acc[day] = spend;
    return acc;
  }, {});
}

function getScheduleDaySummary(shifts) {
  const assignedAgentIds = new Set();
  const inPersonAgentIds = new Set();
  const workFromHomeAgentIds = new Set();
  let cost = 0;
  (Array.isArray(shifts) ? shifts : []).forEach((shift) => {
    const agentId = Number(shift?.agentId);
    const agent = getAgent(agentId);
    if (!agentId || !agent) return;
    assignedAgentIds.add(agentId);
    if (isInOfficeShift(shift)) inPersonAgentIds.add(agentId);
    if (isWorkFromHomeShift(shift)) workFromHomeAgentIds.add(agentId);
    cost += (Number(agent.payRate) || 0) * (Number(shift.durationHours) || getDurationHours(shift.start, shift.end));
  });
  return {
    agentCount: assignedAgentIds.size,
    inPersonCount: inPersonAgentIds.size,
    workFromHomeCount: workFromHomeAgentIds.size,
    cost
  };
}

function getAssignedHours(agentId, referenceDateValue = '') {
  const normalizedAgentId = Number(agentId);
  const weekDates = getCalendarWeekDates(referenceDateValue || getActiveCalendarWeekReference());
  return state.shifts
    .filter((shift) => Number(shift.agentId) === normalizedAgentId)
    .filter((shift) => shiftIsInWeek(shift, weekDates))
    .reduce((sum, shift) => sum + shift.durationHours, 0);
}

function getApprovedPtoCountsByAgent(weekDates, requests = getAllAvailabilityRequests()) {
  const ptoDatesByAgentId = new Map();
  requests.forEach((request) => {
    const agentId = Number(request?.agentId);
    const requestDate = String(request?.unavailableDate || '').slice(0, 10);
    if (!Number.isFinite(agentId) || agentId <= 0
      || normalizeAvailabilityRequestStatus(request?.status) !== 'approved'
      || String(request?.unavailabilityType || '').trim().toUpperCase() !== 'PTO'
      || !/^\d{4}-\d{2}-\d{2}$/.test(requestDate)
      || requestDate < weekDates.Mon.iso || requestDate > weekDates.Sun.iso) {
      return;
    }
    const dates = ptoDatesByAgentId.get(agentId) || new Set();
    dates.add(requestDate);
    ptoDatesByAgentId.set(agentId, dates);
  });
  return new Map(Array.from(ptoDatesByAgentId, ([agentId, dates]) => [agentId, dates.size]));
}

function getHolidayDayCountForWeek(weekDates) {
  const holidayEntries = normalizeHolidayEntries(state.holidays);
  const dates = new Set(days.map((day) => weekDates?.[day]?.iso).filter(Boolean));
  return Array.from(dates).filter((date) => {
    const nextDate = getShiftedWeekReference(date, 1);
    return holidayEntries.some((holiday) => holiday.start < `${nextDate}T00:00` && holiday.end > `${date}T00:00`);
  }).length;
}

function getAssignedShiftCount(agentId, referenceDateValue = '', options = {}) {
  const normalizedAgentId = Number(agentId);
  const weekDates = getCalendarWeekDates(referenceDateValue || getActiveCalendarWeekReference());
  const excludingShiftId = Number(options.excludingShiftId) || null;
  const assignedShiftCount = state.shifts
    .filter((shift) => Number(shift.agentId) === normalizedAgentId)
    .filter((shift) => shiftIsInWeek(shift, weekDates))
    .filter((shift) => !excludingShiftId || Number(shift.id) !== excludingShiftId)
    .length;
  const approvedPtoCount = getApprovedPtoCountsByAgent(weekDates).get(normalizedAgentId) || 0;
  const holidayCount = normalizeEmploymentType(getAgent(normalizedAgentId)?.employmentType) === 'Full Time'
    ? getHolidayDayCountForWeek(weekDates)
    : 0;
  return assignedShiftCount + approvedPtoCount + holidayCount;
}

function isInOfficeRole(role) {
  const normalizedRole = String(role || '').trim().toLowerCase();
  return normalizedRole === 'in-person'
    || normalizedRole === 'in person'
    || normalizedRole.includes('in-person')
    || normalizedRole.includes('in person')
    || normalizedRole === 'office';
}

function isInOfficeShift(shift) {
  return String(shift?.location || '').trim().toLowerCase() === 'in person/ tp';
}

function isWorkFromHomeShift(shift) {
  return String(shift?.location || '').trim().toLowerCase() === 'work from home';
}

function getAssignedInOfficeShiftCount(agentId, referenceDateValue = '', options = {}) {
  const normalizedAgentId = Number(agentId);
  const weekDates = getCalendarWeekDates(referenceDateValue || getActiveCalendarWeekReference());
  const excludingShiftId = Number(options.excludingShiftId) || null;
  return (options.shifts || state.shifts)
    .filter((shift) => Number(shift.agentId) === normalizedAgentId)
    .filter((shift) => shiftIsInWeek(shift, weekDates))
    .filter((shift) => !excludingShiftId || Number(shift.id) !== excludingShiftId)
    .filter(isInOfficeShift)
    .length;
}

function getApprovedPtoHours(agentId, referenceDateValue = '') {
  const normalizedAgentId = Number(agentId);
  const weekDates = getCalendarWeekDates(referenceDateValue || getActiveCalendarWeekReference());
  return getAllAvailabilityRequests()
    .filter((request) => Number(request.agentId) === normalizedAgentId)
    .filter((request) => request.status === 'approved')
    .filter((request) => String(request.unavailabilityType || '').trim() === 'PTO')
    .filter((request) => {
      const requestDate = String(request.unavailableDate || '').slice(0, 10);
      return requestDate && requestDate >= weekDates.Mon.iso && requestDate <= weekDates.Sun.iso;
    })
    .reduce((sum, request) => sum + getDurationHours(request.unavailableStart, request.unavailableEnd), 0);
}

function getAvailabilityStats() {
  const departmentScope = getCurrentUserDepartmentScope();
  const scopedAgents = state.agents.filter((agent) => isAgentInDepartmentScope(agent, departmentScope));
  return {
    available: scopedAgents.filter((agent) => agent.availability === 'Available').length,
    unavailable: scopedAgents.filter((agent) => agent.availability === 'Unavailable').length,
    timeOff: scopedAgents.filter((agent) => agent.timeOff).length,
    pendingRequests: state.swapRequests.filter((request) => request.status === 'pending' && (isAgentInDepartmentScope(request.fromAgentId, departmentScope) || isAgentInDepartmentScope(request.toAgentId, departmentScope))).length
  };
}

function getFilteredAgents() {
  const search = state.ui.agentSearch.trim().toLowerCase();
  const departmentScope = getCurrentUserDepartmentScope();
  return state.agents.filter((agent) => {
    const matchesName = !search || String(agent.name || '').toLowerCase().includes(search);
    const matchesDepartment = isAgentInDepartmentScope(agent, departmentScope);
    return matchesName && matchesDepartment;
  });
}

function getTeamBadgeStyle(team) {
  const normalizedTeam = normalizeTeamLabel(team);
  const color = getTeamColor(normalizedTeam);
  const textColor = normalizedTeam === 'Box Office' ? '#EAF3F3' : '#17383B';
  return `background:${color}; color:${textColor}; border:1px solid rgba(23,56,59,0.25);`;
}

function getCurrentAgentId() {
  const currentId = Number(state.ui.currentAgentId);
  if (currentId && state.agents.some((agent) => Number(agent.id) === currentId)) {
    return currentId;
  }
  return Number(state.agents[0]?.id) || null;
}

function getViewAgent() {
  const currentId = getCurrentAgentId();
  return state.agents.find((agent) => Number(agent.id) === currentId) || null;
}

function isPublishedShift(shift) {
  return String(shift?.status || shiftStatuses.draft) === shiftStatuses.published;
}

function getShiftById(shiftId) {
  return state.shifts.find((shift) => Number(shift.id) === Number(shiftId)) || null;
}

function getSwappableShiftsForAgent(agentId) {
  return state.shifts.filter((shift) => Number(shift.agentId) === Number(agentId) && isPublishedShift(shift));
}

function getWeekSwappableShiftsForAgent(agentId, referenceDateValue = getActiveCalendarWeekReference()) {
  const weekDates = getCalendarWeekDates(referenceDateValue);
  return getSwappableShiftsForAgent(agentId).filter((shift) => shiftIsInWeek(shift, weekDates));
}

function isSwapRestrictedAgent(agentOrAgentId) {
  const agent = typeof agentOrAgentId === 'object'
    ? agentOrAgentId
    : getAgent(agentOrAgentId);
  const normalizedName = String(agent?.name || '').trim().toLowerCase();
  return normalizedName === 'booth duty';
}

function getProjectedSwapHours(agentId, outgoingShift, incomingShift) {
  const currentHours = getAssignedHours(agentId, outgoingShift?.date || incomingShift?.date || '');
  const outgoingHours = Number(outgoingShift?.durationHours || 0);
  const incomingHours = Number(incomingShift?.durationHours || 0);
  return currentHours - outgoingHours + incomingHours;
}

function getProjectedSwapInOfficeShiftCount(agentId, outgoingShift, incomingShift) {
  const currentInOfficeCount = getAssignedInOfficeShiftCount(agentId, outgoingShift?.date || incomingShift?.date || '');
  const outgoingInOfficeCount = isInOfficeShift(outgoingShift) ? 1 : 0;
  const incomingInOfficeCount = isInOfficeShift(incomingShift) ? 1 : 0;
  return currentInOfficeCount - outgoingInOfficeCount + incomingInOfficeCount;
}

function getSwapRequestFromShiftId(request) {
  return Number(request?.fromShiftId || request?.shiftId || 0) || null;
}

function getSwapRequestToShiftId(request) {
  return Number(request?.toShiftId || request?.targetShiftId || 0) || null;
}

function getSwapRequestShiftLabel(request, side) {
  const shift = side === 'to' ? getShiftById(getSwapRequestToShiftId(request)) : getShiftById(getSwapRequestFromShiftId(request));
  return shift ? getShiftSummary(shift) : 'Unknown shift';
}

function isSwapRequestVisibleToAgent(request, agentId) {
  const isParticipant = Number(request?.fromAgentId) === Number(agentId) || Number(request?.toAgentId) === Number(agentId);
  if (!isParticipant) return false;
  const fromShift = getShiftById(getSwapRequestFromShiftId(request));
  const toShift = getShiftById(getSwapRequestToShiftId(request));
  return Boolean(fromShift || toShift || request?.status === 'pending' || request?.status === 'completed');
}

function getAgentViewShifts(options = {}) {
  const currentId = getCurrentAgentId();
  const publishedOnly = options.publishedOnly !== false;
  return state.shifts.filter((shift) => {
    if (Number(shift.agentId) !== currentId) return false;
    if (!isRoleInDepartmentScope(shift.role)) return false;
    if (!publishedOnly) return true;
    return isPublishedShift(shift);
  });
}

function getFilteredCalendarShifts() {
  const filters = state.ui.calendar || {};
  const search = pageMode === 'calendar' ? '' : (filters.search || '').trim().toLowerCase();
  const agentName = (filters.agentName || '').trim().toLowerCase();
  const selectedDate = (filters.date || '').trim();
  const selectedTeam = filters.team || 'All';
  const departmentScope = getCurrentUserDepartmentScope();
  return state.shifts.filter((shift) => {
    const matchesDay = pageMode === 'calendar' || filters.day === 'All' || shift.day === filters.day;
    const matchesRole = filters.role === 'All' || String(shift.role || '') === String(filters.role);
    const agent = getAgent(shift.agentId);
    const matchesTeam = selectedTeam === 'All' || (agent && normalizeTeamLabel(agent.team) === selectedTeam);
    const matchesAgentName = !agentName || String(agent?.name || '').trim().toLowerCase() === agentName;
    const matchesDate = !selectedDate || (shift.date || '') === selectedDate;
    const matchesLocation = filters.location === 'All' || shift.location === filters.location;
    const matchesDepartment = isAgentInDepartmentScope(shift.agentId, departmentScope);
    const matchesRoleDepartment = isRoleInDepartmentScope(shift.role, departmentScope);
    if (!matchesDay || !matchesRole || !matchesTeam || !matchesAgentName || !matchesDate || !matchesLocation || !matchesDepartment || !matchesRoleDepartment) return false;
    if (!search) return true;
    return [shift.role, shift.day, shift.location, shift.start, shift.end, agent?.name].join(' ').toLowerCase().includes(search);
  });
}

function getCalendarShiftSortMinutes(timeValue) {
  const [hoursPart, minutesPart] = String(timeValue || '').split(':');
  const hours = Number(hoursPart);
  const minutes = Number(minutesPart);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return Number.MAX_SAFE_INTEGER;
  return (hours * 60) + minutes;
}

function getAgentTeamSortPriority(agentId) {
  const normalizedTeam = normalizeTeamLabel(getAgent(agentId)?.team || '');
  if (normalizedTeam === 'Patron Services Representative') return 0;
  if (normalizedTeam === 'Patron Services') return 1;
  if (normalizedTeam === 'Patron Services Associate') return 2;
  if (normalizedTeam === 'Audience Services Management') return 3;
  return 4;
}

function compareCalendarShiftDisplayOrder(leftShift, rightShift) {
  const startDiff = getCalendarShiftSortMinutes(leftShift?.start) - getCalendarShiftSortMinutes(rightShift?.start);
  if (startDiff !== 0) return startDiff;

  const teamDiff = getAgentTeamSortPriority(leftShift?.agentId) - getAgentTeamSortPriority(rightShift?.agentId);
  if (teamDiff !== 0) return teamDiff;

  const locationDiff = String(leftShift?.location || '').localeCompare(String(rightShift?.location || ''), undefined, { sensitivity: 'base' });
  if (locationDiff !== 0) return locationDiff;

  const leftName = String(getAgent(leftShift?.agentId)?.name || '');
  const rightName = String(getAgent(rightShift?.agentId)?.name || '');
  const nameDiff = leftName.localeCompare(rightName, undefined, { sensitivity: 'base' });
  if (nameDiff !== 0) return nameDiff;

  return Number(leftShift?.id || 0) - Number(rightShift?.id || 0);
}

function formatTime12Hour(timeValue) {
  const [hoursPart, minutesPart] = String(timeValue || '').split(':');
  const hours = Number(hoursPart);
  const minutes = Number(minutesPart);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) {
    return '--:--';
  }
  const safeMinutes = String(Math.max(0, Math.min(59, minutes))).padStart(2, '0');
  const period = hours >= 12 ? 'PM' : 'AM';
  const normalizedHours = hours % 12 || 12;
  return `${normalizedHours}:${safeMinutes} ${period}`;
}

function parseTime12HourInput(timeValue) {
  const normalizedValue = String(timeValue || '').trim().toUpperCase();
  const matches = normalizedValue.match(/^(0?[1-9]|1[0-2]):([0-5][0-9])\s*(AM|PM)$/);
  if (!matches) return '';
  let hours = Number(matches[1]);
  const minutes = matches[2];
  const period = matches[3];
  if (period === 'AM' && hours === 12) {
    hours = 0;
  } else if (period === 'PM' && hours < 12) {
    hours += 12;
  }
  return `${String(hours).padStart(2, '0')}:${minutes}`;
}

function normalizeTimeInputValue(timeValue) {
  const normalizedValue = String(timeValue || '').trim();
  if (!normalizedValue) return '';
  if (/^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(normalizedValue)) {
    return normalizedValue.padStart(5, '0');
  }
  return parseTime12HourInput(normalizedValue);
}

function formatTimeRange(startTime, endTime) {
  return `${formatTime12Hour(startTime)} - ${formatTime12Hour(endTime)}`;
}

function getShiftRoleLocationText(shift) {
  const role = String(shift?.role || '').trim();
  const location = String(shift?.location || '').trim();
  const venue = String(shift?.venue || '').trim();
  return [role, location, venue].filter(Boolean).join(' â€¢ ');
}

function getShiftRoleLocationHtml(shift) {
  const role = String(shift?.role || '').trim();
  const location = String(shift?.location || '').trim();
  const venue = String(shift?.venue || '').trim();
  return [role, location, venue].filter(Boolean).map(escapeHtml).join('<br />');
}

function getShiftSummary(shift, includeDay = true) {
  if (!shift) return 'Shift';
  const segments = [];
  if (includeDay && shift.day) {
    segments.push(shift.day);
  }
  segments.push(getShiftRoleLocationText(shift));
  segments.push(formatTimeRange(shift.start, shift.end));
  return segments.join(' | ');
}

function getShiftTimeRangeKey(shift) {
  const start = String(shift?.start || '').trim();
  const end = String(shift?.end || '').trim();
  return `${start}|${end}`;
}

function renderCalendarShiftCard(shift, options = {}) {
  const canManageCalendar = Boolean(options.canManageCalendar);
  const isAgentView = Boolean(options.isAgentView);
  const canMarkAbsence = Boolean(options.canMarkAbsence);
  const currentAgentId = Number(options.currentAgentId) || null;
  const showRoleLocation = options.showRoleLocation !== false;
  const showTimeRange = options.showTimeRange !== false;
  const absenceReason = normalizeShiftAbsenceReason(shift?.absenceReason);
  const weeklyShiftCount = shift?.agentId ? getAssignedShiftCount(shift.agentId, getActiveCalendarWeekReference()) : 0;
  const weeklyShiftHours = shift?.agentId ? getAssignedHours(shift.agentId, getActiveCalendarWeekReference()) : 0;
  const canMarkThisShiftAbsent = canMarkAbsence && isPublishedShift(shift);

  return `
    <div class="shift ${canManageCalendar && selectedCalendarShiftIds.has(Number(shift.id)) ? 'selected' : ''}" draggable="${canManageCalendar ? 'true' : 'false'}" data-shift-id="${shift.id}" style="${getShiftStyle(shift)} user-select:text; -webkit-user-select:text;">
      <div class="row" style="justify-content:flex-start; align-items:center; gap:6px; margin-bottom:2px;">
        ${canManageCalendar ? `<input type="checkbox" data-shift-select-checkbox="${shift.id}" ${selectedCalendarShiftIds.has(Number(shift.id)) ? 'checked' : ''} aria-label="Select shift for bulk actions" />` : ''}
        <strong>${escapeHtml(getAgent(shift.agentId)?.name || 'Unassigned')}${shift?.agentId ? ` <span class="muted" style="font-weight:400;">(${weeklyShiftCount} shifts, ${Number(weeklyShiftHours).toFixed(2)} hrs)</span>` : ''}</strong>
      </div>
      ${showRoleLocation ? `${getShiftRoleLocationHtml(shift)}${showTimeRange ? `<br />${formatTimeRange(shift.start, shift.end)}` : ''}` : (showTimeRange ? `${formatTimeRange(shift.start, shift.end)}` : '')}
      ${!isAgentView ? `<div class="row calendar-shift-actions" style="align-items:center; gap:3px; margin-top:3px; flex-wrap:wrap;"><span class="muted" style="text-transform:capitalize;">${absenceReason ? `absent (${escapeHtml(absenceReason)})` : ''}</span>${canManageCalendar ? (shift.status === shiftStatuses.published ? `<button type="button" class="secondary" data-unpublish-shift="${shift.id}" style="padding:1px 4px; min-height:20px; font-size:0.62rem;">Unpublish</button>` : `<button type="button" class="success" data-publish-shift="${shift.id}" style="padding:1px 4px; min-height:20px; font-size:0.62rem;">Publish</button>`) : ''}${canMarkThisShiftAbsent ? `<button type="button" class="secondary" data-mark-shift-absent="${shift.id}" style="padding:1px 4px; min-height:20px; font-size:0.62rem;">${absenceReason ? 'Update absent' : 'Absent'}</button>${absenceReason ? `<button type="button" class="secondary" data-clear-shift-absent="${shift.id}" style="padding:1px 4px; min-height:20px; font-size:0.62rem;">Clear absent</button>` : ''}` : ''}</div>` : ''}
      ${isAgentView ? `
        ${(absenceReason || isShiftOfferedForPickup(shift)) ? `<div class="muted" style="margin-top:6px; text-transform:capitalize;">${absenceReason ? `absent (${escapeHtml(absenceReason)})` : ''}${absenceReason && isShiftOfferedForPickup(shift) ? ' â€¢ ' : ''}${isShiftOfferedForPickup(shift) ? 'offered for pickup' : ''}</div>` : ''}
        <div class="row" style="margin-top:6px;">
          ${canMarkThisShiftAbsent ? `<button type="button" class="secondary" data-mark-shift-absent="${shift.id}">${absenceReason ? 'Update absent' : 'Absent'}</button>${absenceReason ? `<button type="button" class="secondary" data-clear-shift-absent="${shift.id}">Clear absent</button>` : ''}` : ''}
          ${canAgentOfferShift(shift, currentAgentId) ? `<button type="button" class="secondary" data-offer-shift="${shift.id}">${isShiftOfferedForPickup(shift) ? 'Cancel offer' : 'Offer shift'}</button>` : ''}
          ${canAgentPickUpOfferedShift(shift, currentAgentId) ? `<button type="button" class="success" data-pickup-offered-shift="${shift.id}">Pick up shift</button>` : ''}
        </div>
      ` : ''}
    </div>
  `;
}

function isShiftAssignedToTeamLead(shift) {
  return isTeamLeadUser(getUserByAgentId(shift?.agentId));
}

function renderAdminScheduleDayShifts(dayShifts) {
  const shifts = Array.isArray(dayShifts) ? dayShifts : [];
  if (shifts.length === 0) return '<div class="muted">No shifts.</div>';

  const renderSection = (sectionShifts, heading) => {
    if (sectionShifts.length === 0) return '';
    const shiftsByTime = new Map();
    sectionShifts.forEach((shift) => {
      const timeKey = getShiftTimeRangeKey(shift);
      const existing = shiftsByTime.get(timeKey) || [];
      existing.push(shift);
      shiftsByTime.set(timeKey, existing);
    });
    const timeGroups = Array.from(shiftsByTime.entries()).sort(([leftKey], [rightKey]) => {
      const [leftStart] = String(leftKey).split('|');
      const [rightStart] = String(rightKey).split('|');
      return toMinutes(leftStart) - toMinutes(rightStart);
    });
    return `
      <div class="muted" style="font-weight:700; margin:10px 0 6px;">${escapeHtml(heading)}</div>
      ${timeGroups.map(([timeKey, timeGroupShifts]) => {
        const [startTime, endTime] = String(timeKey).split('|');
        const shiftsByTeam = new Map();
        timeGroupShifts.forEach((shift) => {
          const teamName = normalizeTeamLabel(getAgent(shift?.agentId)?.team || '') || 'No team';
          const existing = shiftsByTeam.get(teamName) || [];
          existing.push(shift);
          shiftsByTeam.set(teamName, existing);
        });
        const sortedTeamGroups = Array.from(shiftsByTeam.entries()).sort(([leftTeam], [rightTeam]) => {
          const leftPriority = leftTeam === 'Patron Services Representative' ? 0 : (leftTeam === 'Patron Services' ? 1 : (leftTeam === 'Patron Services Associate' ? 2 : (leftTeam === 'Audience Services Management' ? 3 : 4)));
          const rightPriority = rightTeam === 'Patron Services Representative' ? 0 : (rightTeam === 'Patron Services' ? 1 : (rightTeam === 'Patron Services Associate' ? 2 : (rightTeam === 'Audience Services Management' ? 3 : 4)));
          return leftPriority - rightPriority || leftTeam.localeCompare(rightTeam);
        });
        return `
          <div class="chip" style="display:block; margin:8px 0 6px; background:#6B7280; color:#FFFFFF; border:1px solid rgba(255,255,255,0.24);">${escapeHtml(formatTimeRange(startTime, endTime))}</div>
          ${sortedTeamGroups.map(([teamName, teamShifts]) => `
            <div class="muted" style="font-weight:600; margin:4px 0 6px;">${escapeHtml(teamName)}</div>
            ${[...teamShifts].sort((leftShift, rightShift) => String(getAgent(leftShift?.agentId)?.name || '').localeCompare(String(getAgent(rightShift?.agentId)?.name || ''), undefined, { sensitivity: 'base' })).map((shift) => `
              <div class="shift" draggable="true" data-shift-id="${shift.id}" style="${getShiftStyle(shift)}">
                <strong>${escapeHtml(getAgent(shift.agentId)?.name || 'Unassigned')}${shift?.agentId ? ` <span style="font-weight:400;">(${getAssignedShiftCount(shift.agentId, getActiveCalendarWeekReference())} shifts, ${Number(getAssignedHours(shift.agentId, getActiveCalendarWeekReference())).toFixed(2)} hrs)</span>` : ''}</strong><br />${getShiftRoleLocationHtml(shift)}
              </div>
            `).join('')}
          `).join('')}
        `;
      }).join('')}
    `;
  };

  const teamLeadShifts = shifts.filter((shift) => isShiftAssignedToTeamLead(shift));
  const otherShifts = shifts.filter((shift) => !isShiftAssignedToTeamLead(shift));
  return `${renderSection(teamLeadShifts, 'Team leads')}${renderSection(otherShifts, 'Agents')}`;
}

function renderCalendarDayShiftSections(dayShifts, options = {}) {
  const shifts = Array.isArray(dayShifts) ? dayShifts : [];
  if (shifts.length === 0) return options.showEmptyMessage ? '<div class="muted">No shifts.</div>' : '';

  const renderSection = (sectionShifts, heading) => {
    if (sectionShifts.length === 0) return '';
    const shiftsByTime = new Map();
    sectionShifts.forEach((shift) => {
      const timeKey = getShiftTimeRangeKey(shift);
      const existing = shiftsByTime.get(timeKey) || [];
      existing.push(shift);
      shiftsByTime.set(timeKey, existing);
    });
    const timeGroups = Array.from(shiftsByTime.entries()).sort(([leftKey], [rightKey]) => {
      const [leftStart] = String(leftKey).split('|');
      const [rightStart] = String(rightKey).split('|');
      return toMinutes(leftStart) - toMinutes(rightStart);
    });
    return `
      <div class="muted" style="font-weight:700; margin:10px 0 6px;">${escapeHtml(heading)}</div>
      ${timeGroups.map(([timeKey, timeGroupShifts]) => {
        const [startTime, endTime] = String(timeKey).split('|');
        const shiftsByTeam = new Map();
        timeGroupShifts.forEach((shift) => {
          const teamName = normalizeTeamLabel(getAgent(shift?.agentId)?.team || '') || 'No team';
          const existing = shiftsByTeam.get(teamName) || [];
          existing.push(shift);
          shiftsByTeam.set(teamName, existing);
        });
        const sortedTeamGroups = Array.from(shiftsByTeam.entries()).sort(([leftTeam], [rightTeam]) => {
          const leftPriority = leftTeam === 'Patron Services Representative' ? 0 : (leftTeam === 'Patron Services' ? 1 : (leftTeam === 'Patron Services Associate' ? 2 : (leftTeam === 'Audience Services Management' ? 3 : 4)));
          const rightPriority = rightTeam === 'Patron Services Representative' ? 0 : (rightTeam === 'Patron Services' ? 1 : (rightTeam === 'Patron Services Associate' ? 2 : (rightTeam === 'Audience Services Management' ? 3 : 4)));
          return leftPriority - rightPriority || leftTeam.localeCompare(rightTeam);
        });
        return `
          <div class="chip" style="display:block; margin:8px 0 6px; background:#6B7280; color:#FFFFFF; border:1px solid rgba(255,255,255,0.24);">${escapeHtml(formatTimeRange(startTime, endTime))}</div>
          ${sortedTeamGroups.map(([teamName, teamShifts]) => `
            <div class="muted" style="font-weight:600; margin:4px 0 6px;">${escapeHtml(teamName)}</div>
            ${[...teamShifts].sort((leftShift, rightShift) => String(getAgent(leftShift?.agentId)?.name || '').localeCompare(String(getAgent(rightShift?.agentId)?.name || ''), undefined, { sensitivity: 'base' })).map((shift) => renderCalendarShiftCard(shift, options)).join('')}
          `).join('')}
        `;
      }).join('')}
    `;
  };

  return `${renderSection(shifts.filter((shift) => isShiftAssignedToTeamLead(shift)), 'Team leads')}${renderSection(shifts.filter((shift) => !isShiftAssignedToTeamLead(shift)), 'Agents')}`;
}

function getAllLocations() {
  return Array.from(new Set([...getLocationCatalog(), ...state.shifts.map((shift) => shift.location).filter(Boolean)])).sort();
}

function getCalendarWeekDates(referenceDateValue) {
  const referenceDate = referenceDateValue ? new Date(`${referenceDateValue}T00:00:00`) : new Date();
  if (Number.isNaN(referenceDate.getTime())) {
    return getCalendarWeekDates('');
  }

  const mondayBasedIndex = (referenceDate.getDay() + 6) % 7;
  const monday = new Date(referenceDate);
  monday.setDate(referenceDate.getDate() - mondayBasedIndex);

  return days.reduce((acc, day, index) => {
    const dayDate = new Date(monday);
    dayDate.setDate(monday.getDate() + index);
    acc[day] = {
      iso: formatIsoDateLocal(dayDate),
      label: dayDate.toLocaleDateString('en-US', { timeZone: appTimeZone, month: 'short', day: 'numeric' })
    };
    return acc;
  }, {});
}

function getCalendarDayHeading(day, dateValue) {
  const [year, month, dayOfMonth] = dateValue.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, dayOfMonth));
  const monthName = date.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long' });
  const suffix = dayOfMonth % 100 >= 11 && dayOfMonth % 100 <= 13
    ? 'th'
    : ({ 1: 'st', 2: 'nd', 3: 'rd' }[dayOfMonth % 10] || 'th');
  return `${day} - ${monthName} ${dayOfMonth}${suffix}`;
}

function getCalendarWeekLabel(weekDates) {
  const orderedDates = days
    .map((day) => weekDates?.[day]?.iso)
    .filter(Boolean);
  if (orderedDates.length === 0) return 'Current week';
  const firstDate = new Date(`${orderedDates[0]}T00:00:00`);
  const lastDate = new Date(`${orderedDates[orderedDates.length - 1]}T00:00:00`);
  if (Number.isNaN(firstDate.getTime()) || Number.isNaN(lastDate.getTime())) {
    return 'Current week';
  }
  return `${firstDate.toLocaleDateString('en-US', { timeZone: appTimeZone, month: 'short', day: 'numeric' })} - ${lastDate.toLocaleDateString('en-US', { timeZone: appTimeZone, month: 'short', day: 'numeric' })}`;
}

function shiftIsInWeek(shift, weekDates) {
  const shiftDate = String(shift?.date || '').slice(0, 10);
  if (!shiftDate) return false;
  return days.some((day) => weekDates?.[day]?.iso === shiftDate);
}

function getShiftedWeekReference(referenceDateValue, dayOffset) {
  const baseDate = referenceDateValue ? new Date(`${referenceDateValue}T00:00:00`) : new Date();
  if (Number.isNaN(baseDate.getTime())) {
    return '';
  }
  baseDate.setDate(baseDate.getDate() + dayOffset);
  return formatIsoDateLocal(baseDate);
}

function getActiveCalendarWeekReference() {
  return state.ui.calendar?.weekReference || state.ui.calendar?.date || getCurrentLocalIsoDate();
}

async function exportData() {
  const exportState = {
    ...state,
    policies: await Promise.all((Array.isArray(state.policies) ? state.policies : []).map(async (policy) => {
      const bytes = await getPolicyBytes(policy);
      return {
        ...policy,
        contentBase64: bytes ? bytesToBase64(bytes) : ''
      };
    }))
  };
  const blob = new Blob([JSON.stringify(exportState, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'scheduler-export.json';
  link.click();
  URL.revokeObjectURL(url);
}

function escapeCsvValue(value) {
  const normalized = String(value ?? '');
  const safeValue = /^[\t\r\n ]*[=+\-@]/.test(normalized) ? `'${normalized}` : normalized;
  return /[",\r\n]/.test(safeValue) ? `"${safeValue.replace(/"/g, '""')}"` : safeValue;
}

function formatShiftDateForUpload(dateValue) {
  const normalized = String(dateValue || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) return normalized;
  const [year, month, day] = normalized.split('-');
  return `${Number(month)}/${Number(day)}/${year}`;
}

function exportPublishedScheduleCsv(fromDate, toDate) {
  const headers = ['Date', 'Start', 'End', 'Team', 'Quantity', 'Auto-Assign', 'Role', 'Location', 'Assigned', 'Subject', 'Details', 'Room / Floor', 'Publish'];
  const templateRows = [
    ['Standard Shift Upload Template'],
    ['Please paste your scheduled shifts into this format.  All columns are optional except Date and Team.'],
    ['If you do not want to use one of the columns, simply do not enter data into it.'],
    ['REQUIRED', 'OPTIONAL - defaults to anytime', 'OPTIONAL - defaults to open ended', 'REQUIRED - Enter the EXACT NAME of one of your existing teams', 'OPTIONAL - Enter the number of people needed to work (defaults to number of assignees or 1)', 'OPTIONAL - Enter "Yes" to automatically assign Team Members', 'OPTIONAL - Use Existing or New Team Roles', 'OPTIONAL - Enter the EXACT NAME/ID of one of your existing mapped locations (locations are required to print Sign-In Sheets)', 'OPTIONAL - To pre-assign the shifts, enter one or more comma separated users\' Shiftboard IDs or exact email addresses', 'OPTIONAL BUT RECOMMENDED - Enter a shift title to appear on the Calendar', 'OPTIONAL - Detailed Instructions & Position Requirements', 'OPTIONAL - Use this field to provide additional locations instructions', 'OPTIONAL - Enter "Yes" to publish the shift to the Calendar so all Team Members can see it or "No" to not publish'],
    headers
  ];
  const publishedShifts = [...state.shifts]
    .filter((shift) => isPublishedShift(shift))
    .filter((shift) => {
      const shiftDate = String(shift.date || '').slice(0, 10);
      return shiftDate >= fromDate && shiftDate <= toDate;
    })
    .sort(compareCalendarShiftDisplayOrder);
  const rows = publishedShifts.map((shift) => [
    formatShiftDateForUpload(shift.date),
    formatTime12Hour(shift.start),
    formatTime12Hour(shift.end),
    getAgent(shift.agentId)?.team || '',
    shift.agentId ? '1' : '',
    '',
    ['no role', 'unassigned'].includes(String(shift.role || '').trim().toLowerCase()) ? '' : String(shift.role || '').trim(),
    shift.location || '',
    normalizeShiftboardId(getAgent(shift.agentId)?.shiftboardId),
    shift.title || '',
    shift.details || '',
    shift.roomFloor || '',
    'No'
  ]);
  const csvRows = [...templateRows, ...rows].map((row) => [
    ...row,
    ...Array(Math.max(0, headers.length - row.length)).fill('')
  ]);
  const csv = csvRows.map((row) => row.map(escapeCsvValue).join(',')).join('\r\n');
  const blob = new Blob([`\uFEFF${csv}\r\n`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `ShiftboardShiftUpload-STANDARD-${fromDate}-to-${toDate}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

async function importData(file) {
  try {
    const fileText = await readFileAsText(file);
    const parsed = JSON.parse(fileText);
    const importedPolicies = normalizePolicies(parsed?.policies);
    const importedShifts = Array.isArray(parsed.shifts)
      ? parsed.shifts.filter((shift) => !isInOfficeRole(shift?.role))
      : [];
    const importedHolidays = parsed.holidays === undefined
      ? normalizeHolidayEntries(state.holidays)
      : normalizeHolidayEntries(parsed.holidays);
    const holidayConflictCount = importedHolidays.reduce(
      (count, holiday) => count + getShiftsOverlappingHoliday(holiday, importedShifts).length,
      0
    );
    if (holidayConflictCount > 0) {
      alert(`This scheduler export contains ${holidayConflictCount} shift${holidayConflictCount === 1 ? '' : 's'} scheduled during a holiday. Resolve those conflicts before importing.`);
      return;
    }

    Object.assign(state, parsed);
    state.shifts = importedShifts;
    state.holidays = importedHolidays;
    state.policies = importedPolicies;
    state.teamDepartments = parsed.teamDepartments && typeof parsed.teamDepartments === 'object' && !Array.isArray(parsed.teamDepartments) ? parsed.teamDepartments : {};
    state.roleColors = parsed.roleColors && typeof parsed.roleColors === 'object' ? parsed.roleColors : {};
    state.agentLocationColors = parsed.agentLocationColors && typeof parsed.agentLocationColors === 'object' ? parsed.agentLocationColors : {};
    state.roleDepartments = parsed.roleDepartments && typeof parsed.roleDepartments === 'object' && !Array.isArray(parsed.roleDepartments) ? parsed.roleDepartments : {};
    state.locationDepartments = parsed.locationDepartments && typeof parsed.locationDepartments === 'object' && !Array.isArray(parsed.locationDepartments) ? parsed.locationDepartments : {};
    state.agentLocationDepartments = parsed.agentLocationDepartments && typeof parsed.agentLocationDepartments === 'object' && !Array.isArray(parsed.agentLocationDepartments) ? parsed.agentLocationDepartments : {};
    state.agentLocationCatalog = normalizeOptionCatalog(parsed.agentLocationCatalog, agentLocationOptions);
    state.blackoutDates = normalizeBlackoutDateEntries(parsed.blackoutDates);
    state.ui = loadUiState(parsed.ui);

    for (const importedPolicy of importedPolicies) {
      const legacyBase64 = String(importedPolicy?.legacyContentBase64 || importedPolicy?.contentBase64 || '').trim();
      if (!legacyBase64) continue;
      const bytes = base64ToBytes(legacyBase64);
      if (!bytes) continue;
      await savePolicyFileBytes(importedPolicy.id, importedPolicy.mimeType || 'application/octet-stream', bytes);
    }

    state.policies = sanitizePoliciesForStorage(importedPolicies);
    saveState();
    saveUiState();
    render();
  } catch {
    alert('The selected file is not a valid scheduler export.');
  }
}

function renderAdminNavigationLinks(options = {}) {
  if (isAdminAssistantUser(getCurrentUser()) || isAdminAssistantProfilesUser(getCurrentUser())) {
    const profileLink = isAdminAssistantProfilesUser(getCurrentUser())
      ? '<a href="index.html?view=agents" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">Agents</button></a>'
      : '';
    return [
      '<a href="index.html" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">Dashboard</button></a>',
      '<a href="index.html?view=calendar" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">Schedule</button></a>',
      '<a href="index.html?view=availability-requests" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">Availability</button></a>',
      profileLink
    ].join('');
  }
  const isBoxOfficeScoped = getCurrentUserDepartmentScope() === 'Box Office';
  const includeExport = options?.includeExport !== false && !isBoxOfficeScoped;
  const includeImport = options?.includeImport !== false && !isBoxOfficeScoped;
  const scheduleDropdown = `
    <details style="position:relative;">
      <summary class="secondary" style="list-style:none; cursor:pointer; padding:10px 12px; border-radius:10px; border:1px solid rgba(255,255,255,0.18); background:rgba(255,255,255,0.08); color:#fff; user-select:none;">Schedule</summary>
      <div style="position:absolute; top:calc(100% + 6px); left:0; min-width:240px; background:#0b1220; border:1px solid rgba(255,255,255,0.18); border-radius:10px; padding:8px; display:flex; flex-direction:column; gap:6px; z-index:1000;">
        <a href="index.html?view=calendar" style="color:#fff; text-decoration:none; display:block; padding:8px 10px; border-radius:8px; background:rgba(255,255,255,0.04);">Schedule</a>
        <a href="index.html?view=availability-requests" style="color:#fff; text-decoration:none; display:block; padding:8px 10px; border-radius:8px; background:rgba(255,255,255,0.04);">Availability Requests</a>
      </div>
    </details>
  `;
  const agentWorkDropdown = `
    <details style="position:relative;">
      <summary class="secondary" style="list-style:none; cursor:pointer; padding:10px 12px; border-radius:10px; border:1px solid rgba(255,255,255,0.18); background:rgba(255,255,255,0.08); color:#fff; user-select:none;">Agent Information</summary>
      <div style="position:absolute; top:calc(100% + 6px); left:0; min-width:240px; background:#0b1220; border:1px solid rgba(255,255,255,0.18); border-radius:10px; padding:8px; display:flex; flex-direction:column; gap:6px; z-index:1000;">
        <a href="index.html?view=agents" style="color:#fff; text-decoration:none; display:block; padding:8px 10px; border-radius:8px; background:rgba(255,255,255,0.04);">Agents</a>
        <a href="index.html?view=resources" style="color:#fff; text-decoration:none; display:block; padding:8px 10px; border-radius:8px; background:rgba(255,255,255,0.04);">Resources</a>
        <a href="index.html?view=policies" style="color:#fff; text-decoration:none; display:block; padding:8px 10px; border-radius:8px; background:rgba(255,255,255,0.04);">Policies</a>
        <a href="index.html?view=meeting-follow-ups" style="color:#fff; text-decoration:none; display:block; padding:8px 10px; border-radius:8px; background:rgba(255,255,255,0.04);">1:1 Meetings / Follow ups</a>
        <a href="index.html?view=time-tracking-entries" style="color:#fff; text-decoration:none; display:block; padding:8px 10px; border-radius:8px; background:rgba(255,255,255,0.04);">Time Tracking Entries</a>
      </div>
    </details>
  `;
  const unreadNotificationBadge = renderNotificationBadge(getAdminUnreadNotificationCount(getCurrentUser()));
  const adminDropdown = `
    <details style="position:relative;">
      <summary class="secondary" style="list-style:none; cursor:pointer; padding:10px 12px; border-radius:10px; border:1px solid rgba(255,255,255,0.18); background:rgba(255,255,255,0.08); color:#fff; user-select:none;">Admin${unreadNotificationBadge}</summary>
      <div style="position:absolute; top:calc(100% + 6px); left:0; min-width:220px; background:#0b1220; border:1px solid rgba(255,255,255,0.18); border-radius:10px; padding:8px; display:flex; flex-direction:column; gap:6px; z-index:1000;">
        <a href="index.html?view=admin-options" style="color:#fff; text-decoration:none; display:block; padding:8px 10px; border-radius:8px; background:rgba(255,255,255,0.04);">Admin Options</a>
        <a href="index.html?view=notifications" style="color:#fff; text-decoration:none; display:block; padding:8px 10px; border-radius:8px; background:rgba(255,255,255,0.04);">Notifications${unreadNotificationBadge}</a>
        ${includeExport ? '<button id="export-published-schedule-csv-btn" class="secondary" style="width:100%; color:#fff; text-align:left; padding:8px 10px; border:0; border-radius:8px; background:rgba(255,255,255,0.04); font:inherit; cursor:pointer;">Export published schedule CSV</button>' : ''}
        ${isBoxOfficeScoped ? '' : '<a href="index.html?view=email-outbox" style="color:#fff; text-decoration:none; display:block; padding:8px 10px; border-radius:8px; background:rgba(255,255,255,0.04);">Email Outbox</a>'}
        ${includeExport ? '<button id="export-data-btn" class="secondary" style="width:100%; color:#fff; text-align:left; padding:8px 10px; border:0; border-radius:8px; background:rgba(255,255,255,0.04); font:inherit; cursor:pointer;">Export JSON</button>' : ''}
        ${includeImport ? '<label class="secondary" style="display:block; width:100%; box-sizing:border-box; color:#fff; padding:8px 10px; border:0; border-radius:8px; background:rgba(255,255,255,0.04); cursor:pointer;"><input id="import-data-input" type="file" accept="application/json" hidden />Import JSON</label>' : ''}
      </div>
    </details>
  `;
  return [
    '<a href="index.html" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">Dashboard</button></a>',
    scheduleDropdown,
    agentWorkDropdown,
    adminDropdown
  ].filter(Boolean).join('');
}

function renderAgentNavigationLinks() {
  return [
    '<a href="index.html" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">Dashboard</button></a>',
    ...(isAgentUser(getCurrentUser()) ? [] : ['<a href="index.html?view=calendar" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">Schedule</button></a>']),
    ...(isAgentUser(getCurrentUser()) ? [] : ['<a href="index.html?view=request-time-off" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">Request time off</button></a>']),
    '<a href="index.html?view=availability-pto-requests" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">Availability/PTO Requests</button></a>',
    '<a href="index.html?view=resources" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">Resources</button></a>',
    '<a href="index.html?view=policies" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">Policies</button></a>',
    '<a href="index.html?view=projects" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">Projects</button></a>',
    '<a href="index.html?view=meeting-follow-ups" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">1:1 Meetings / Follow ups</button></a>'
  ].join('');
}

function renderAbsenceManagerNavigationLinks() {
  return renderAgentNavigationLinks();
}

function getResourceLinks() {
  try {
    const saved = localStorage.getItem(resourcesKey);
    if (!saved) return [];
    const parsed = JSON.parse(saved);
    return Array.isArray(parsed)
      ? parsed.filter((resource) => resource && typeof resource === 'object')
      : [];
  } catch {
    return [];
  }
}

function normalizeResourceUrl(value) {
  const rawUrl = String(value || '').trim();
  if (!rawUrl) return '';
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(rawUrl) ? rawUrl : `https://${rawUrl}`);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}

function renderResourcesPage(currentUser) {
  const isAdminView = isAdminUser(currentUser);
  const canViewResources = isAdminView || isAgentLikeUser(currentUser);
  if (!canViewResources) {
    root.innerHTML = `
      <div class="app">
        <div class="panel">
          <h1>Resources</h1>
          <p class="muted">This page is available for admin and agent accounts only.</p>
          <a href="index.html" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">Back to dashboard</button></a>
        </div>
      </div>
    `;
    return;
  }

  const resources = getResourceLinks().filter((resource) => normalizeResourceUrl(resource.url));
  root.innerHTML = `
    <div class="app">
      <div class="row" style="justify-content:space-between; align-items:flex-start; margin-bottom:16px;">
        <div>
          <h1>Resources</h1>
          <p class="muted">${isAdminView ? 'Add links for agents to access from their Resources page.' : 'Helpful links shared by your administrators.'}</p>
        </div>
        <div class="row">
          ${isAdminView ? renderAdminNavigationLinks({ includeExport: true }) : renderAgentNavigationLinks()}
          ${renderUserNavChip(currentUser)}
          <button id="logout-btn" class="secondary" type="button">Log out</button>
        </div>
      </div>

      ${isAdminView ? `
        <div class="panel" style="margin-bottom:16px;">
          <h2>Add a resource link</h2>
          <form id="resource-link-form" class="stack">
            <input name="title" type="text" placeholder="Resource name" required maxlength="120" />
            <input name="url" type="url" placeholder="https://example.com" required />
            <textarea name="description" rows="2" placeholder="Description (optional)" maxlength="500"></textarea>
            <div><button type="submit">Add link</button></div>
          </form>
        </div>
      ` : ''}

      <div class="panel">
        <h2>Shared links</h2>
        <div class="request-list" style="margin-top:12px;">
          ${resources.map((resource) => `
            <div class="card">
              <div class="row" style="justify-content:space-between; align-items:flex-start; gap:8px;">
                <div>
                  <a href="${escapeHtml(normalizeResourceUrl(resource.url))}" target="_blank" rel="noopener noreferrer" style="font-weight:700;">${escapeHtml(resource.title || 'Resource')}</a>
                  ${isAdminView && resource.description ? `<div class="muted" style="margin-top:6px;">${escapeHtml(resource.description)}</div>` : ''}
                  ${isAdminView ? `<div class="muted" style="margin-top:4px;">${escapeHtml(resource.url || '')}</div>` : ''}
                </div>
                ${isAdminView ? `<button type="button" class="danger" data-remove-resource="${escapeHtml(resource.id || '')}">Remove</button>` : ''}
              </div>
            </div>
          `).join('') || '<div class="muted">No resource links have been added yet.</div>'}
        </div>
      </div>
    </div>
  `;

  document.getElementById('resource-link-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!isAdminUser(getCurrentUser())) return;
    const formData = new FormData(event.currentTarget);
    const title = String(formData.get('title') || '').trim();
    const rawUrl = String(formData.get('url') || '').trim();
    const url = normalizeResourceUrl(rawUrl);
    const description = String(formData.get('description') || '').trim();
    if (!title || !rawUrl || !url) {
      alert('Enter a resource name and a valid HTTP or HTTPS link.');
      return;
    }

    const nextResources = [...getResourceLinks(), {
      id: String(createId()),
      title,
      url,
      description,
      createdAt: new Date().toISOString()
    }];
    if (!safeSetLocalStorage(resourcesKey, JSON.stringify(nextResources))) {
      alert('Unable to save this resource link. Check browser storage and try again.');
      return;
    }
    render();
  });

  document.querySelectorAll('[data-remove-resource]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!isAdminUser(getCurrentUser())) return;
      const id = button.getAttribute('data-remove-resource');
      const nextResources = getResourceLinks().filter((resource) => String(resource.id || '') !== id);
      if (!safeSetLocalStorage(resourcesKey, JSON.stringify(nextResources))) {
        alert('Unable to remove this resource link. Check browser storage and try again.');
        return;
      }
      render();
    });
  });

  document.getElementById('logout-btn')?.addEventListener('click', () => {
    clearSession();
    render();
  });
}

let projectTimerInterval = null;
let projectSyncStatus = 'Checking time tracking backend sync...';
let projectSyncHasError = false;

function setProjectSyncStatus(message, hasError = false) {
  projectSyncStatus = message;
  projectSyncHasError = hasError;
  const status = document.getElementById('project-sync-status');
  if (status) {
    status.textContent = message;
    status.setAttribute('role', hasError ? 'alert' : 'status');
  }
}

function renderProjectSyncStatus(showRefresh = true) {
  return `<div class="panel" style="margin-bottom:16px;">
    <p id="project-sync-status" role="${projectSyncHasError ? 'alert' : 'status'}">${escapeHtml(projectSyncStatus)}</p>
    ${showRefresh ? '<button id="project-sync-retry" type="button" class="secondary">Refresh / retry sync</button>' : ''}
  </div>`;
}

function projectEntriesAreConfirmed(localRaw, remoteRaw) {
  const remoteEntries = new Map(getProjectTimeEntries(remoteRaw).map((entry) => [entry.id, entry]));
  return getProjectTimeEntries(localRaw).every((entry) => {
    const remote = remoteEntries.get(entry.id);
    if (!remote || remote.agentId !== entry.agentId) return false;
    if (remote.revision > entry.revision) return true;
    return remote.revision === entry.revision && remote.updatedAt >= entry.updatedAt
      && remote.project === entry.project && remote.details === entry.details
      && remote.status === entry.status && remote.elapsedMs === entry.elapsedMs
      && remote.startedAt === entry.startedAt && remote.runningSince === entry.runningSince
      && remote.stoppedAt === entry.stoppedAt;
  });
}

async function fetchProjectTimeEntriesFromBackend() {
  try {
    const response = await requestBackend('/project-time-entries', { cache: 'no-store' });
    if (!response) {
      setProjectSyncStatus('Cannot load backend time entries. Check the connection and deploy the updated backend, then retry. Local entries are retained.', true);
      return null;
    }
    const payload = await response.json();
    if (!Array.isArray(payload?.entries)) throw new Error('The backend returned invalid time entries.');
    return getProjectTimeEntries(JSON.stringify(payload.entries));
  } catch (error) {
    console.error('Unable to read backend project time entries.', error);
    setProjectSyncStatus('Unable to read backend time entries. Local entries are retained; check the backend and retry sync.', true);
    return null;
  }
}

async function confirmProjectTimeSync(rawValue) {
  const remoteEntries = await fetchProjectTimeEntriesFromBackend();
  if (remoteEntries === null || !projectEntriesAreConfirmed(rawValue, JSON.stringify(remoteEntries))) {
    setProjectSyncStatus('The backend did not confirm these time entries. Local entries are retained. Ask an admin to deploy the updated backend, then retry sync.', true);
    return false;
  }
  if (localStorage.getItem(projectTimeEntriesKey) === rawValue) {
    localStorage.removeItem(pendingProjectTimeSyncKey);
    setProjectSyncStatus('Time entries confirmed on the backend and available to admins.');
  }
  markSyncSuccess();
  return true;
}

async function refreshProjectTimeSync() {
  setProjectSyncStatus('Checking time tracking backend sync...');
  try {
    const response = await requestBackend('/health');
    const health = response ? await response.json() : null;
    if (!health?.projectTimeTrackingVersion) {
      setProjectSyncStatus('Time tracking sync is unavailable or the backend is outdated. An admin must deploy the updated backend. Keep this browser data so unsynced agent entries can be uploaded afterward.', true);
      return;
    }
    const localEntries = localStorage.getItem(projectTimeEntriesKey);
    if (localEntries !== null) {
      pendingSharedWriteKeys.add(projectTimeEntriesKey);
      const didSync = await pushSharedKeyToBackend(projectTimeEntriesKey, localEntries);
      if (!didSync) return;
      if (localStorage.getItem(projectTimeEntriesKey) === localEntries) {
        pendingSharedWriteKeys.delete(projectTimeEntriesKey);
      }
    }
    const remoteStore = await fetchBackendSnapshot();
    if (!remoteStore) return;
    const mergeResult = mergeRemoteSnapshotWithPendingLocal(remoteStore);
    applyRemoteSnapshot(mergeResult.store);
    lastRemoteSnapshotHash = getSnapshotHash(remoteStore);
    syncFromStorage();
    if (!projectSyncHasError) setProjectSyncStatus('Connected to time tracking backend. Agent entries update automatically after sync.');
    render();
  } catch (error) {
    console.error('Unable to refresh time tracking sync.', error);
    setProjectSyncStatus('Unable to refresh time tracking entries. Local entries are retained; check the backend connection and retry.', true);
  }
}

function getProjectTimeEntries(raw = localStorage.getItem(projectTimeEntriesKey)) {
  const entries = JSON.parse(raw || '[]');
  if (!Array.isArray(entries) || entries.some((entry) => (
    !entry || typeof entry.id !== 'string' || !entry.id
    || !Number.isInteger(entry.agentId) || entry.agentId <= 0
    || typeof entry.project !== 'string' || !entry.project.trim() || entry.project.length > 160
    || typeof entry.details !== 'string' || entry.details.length > 4000
    || !['running', 'paused', 'stopped'].includes(entry.status)
    || !Number.isFinite(entry.elapsedMs) || entry.elapsedMs < 0
    || !Number.isInteger(entry.revision) || entry.revision < 1
    || !Number.isFinite(Date.parse(entry.startedAt))
    || !Number.isFinite(Date.parse(entry.updatedAt))
    || (entry.status === 'running' && !Number.isFinite(Date.parse(entry.runningSince)))
    || (entry.status === 'stopped' && !Number.isFinite(Date.parse(entry.stoppedAt)))
  ))) {
    throw new Error('Invalid project time entries.');
  }
  return entries;
}

function mergeProjectTimeEntries(remoteRaw, localRaw) {
  const entries = new Map(getProjectTimeEntries(remoteRaw).map((entry) => [entry.id, entry]));
  for (const entry of getProjectTimeEntries(localRaw)) {
    const previous = entries.get(entry.id);
    if (previous && previous.agentId !== entry.agentId) {
      throw new Error('A project time entry cannot change agents.');
    }
    if (!previous || entry.revision > previous.revision
      || (entry.revision === previous.revision && entry.updatedAt > previous.updatedAt)) {
      entries.set(entry.id, entry);
    }
  }
  return JSON.stringify([...entries.values()]);
}

function getProjectElapsedMs(entry, now = Date.now()) {
  return entry.elapsedMs + (entry.status === 'running'
    ? Math.max(0, now - Date.parse(entry.runningSince))
    : 0);
}

function formatProjectDuration(milliseconds) {
  const seconds = Math.floor(milliseconds / 1000);
  return `${String(Math.floor(seconds / 3600)).padStart(2, '0')}:${String(Math.floor(seconds / 60) % 60).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function renderProjectsPage(currentUser) {
  window.clearInterval(projectTimerInterval);
  projectTimerInterval = null;
  if (!isAgentLikeUser(currentUser)) {
    root.innerHTML = `<div class="app"><div class="panel"><h1>Projects</h1>
      <p class="muted">Project time tracking is available for agent accounts only.</p>
      <a href="index.html">Back to dashboard</a></div></div>`;
    return;
  }

  let entries;
  try {
    entries = getProjectTimeEntries();
  } catch (error) {
    console.error('Unable to load project time entries.', error);
    root.innerHTML = `<div class="app"><div class="panel"><h1>Projects</h1>
      <p role="alert">Unable to load your time entries. Reload the page or contact an admin. No entries have been changed.</p>
      <a href="index.html">Back to dashboard</a></div></div>`;
    return;
  }
  const agentId = Number(currentUser.agentId);
  const agentEntries = entries.filter((entry) => entry.agentId === agentId);
  const activeEntry = agentEntries.find((entry) => entry.status !== 'stopped');
  const history = agentEntries.filter((entry) => entry.status === 'stopped')
    .sort((left, right) => right.startedAt.localeCompare(left.startedAt));
  const totalElapsed = () => agentEntries.reduce((total, entry) => total + getProjectElapsedMs(entry), 0);
  const formatDate = (value) => new Date(value).toLocaleString();
  root.innerHTML = `
    <div class="app">
      <div class="row" style="justify-content:space-between; align-items:flex-start; margin-bottom:16px;">
        <div><h1>Projects</h1><p class="muted">Track your project work. Paused time is not counted.</p></div>
        <div class="row">${renderAgentNavigationLinks()}${renderUserNavChip(currentUser)}
          <button id="logout-btn" class="secondary" type="button">Log out</button>
        </div>
      </div>
      ${renderProjectSyncStatus(false)}
      <div class="panel" style="margin-bottom:16px;">
        <h2>${activeEntry ? 'Current project' : 'Start a project timer'}</h2>
        <p class="muted">One timer at a time. Running timers continue when you leave this page or close the browser.</p>
        <form id="project-timer-${activeEntry ? escapeHtml(activeEntry.id) : 'new'}" class="stack">
          <label class="stack">Project name
            <input name="project" type="text" required maxlength="160" value="${escapeHtml(activeEntry?.project || '')}" />
          </label>
          <label class="stack">Work details
            <textarea name="details" rows="4" maxlength="4000" placeholder="What are you working on?">${escapeHtml(activeEntry?.details || '')}</textarea>
          </label>
          ${activeEntry ? `
            <p><strong>${activeEntry.status === 'running' ? 'Running' : 'Paused'}</strong>
              <span id="project-elapsed" role="timer" aria-label="Current project elapsed time" style="font-size:2rem; font-variant-numeric:tabular-nums;">${formatProjectDuration(getProjectElapsedMs(activeEntry))}</span>
            </p>
            <div class="row">
              <button type="submit" value="${activeEntry.status === 'running' ? 'pause' : 'resume'}">${activeEntry.status === 'running' ? 'Pause' : 'Resume'}</button>
              <button type="submit" value="stop" class="danger">Stop and save</button>
              <button type="submit" value="save" class="secondary">Save details</button>
            </div>
          ` : '<div><button type="submit" value="start">Start timer</button></div>'}
          <p id="project-save-status" class="muted" role="status"></p>
        </form>
      </div>
      <div class="panel">
        <h2>Time entries</h2>
        <p>Total tracked time: <strong id="project-total">${formatProjectDuration(totalElapsed())}</strong></p>
        <div class="stack">
          ${history.map((entry) => `
            <article class="card">
              <h3>${escapeHtml(entry.project)}</h3>
              <p><strong>${formatProjectDuration(entry.elapsedMs)}</strong> &middot; Stopped</p>
              <p class="muted">Started: ${escapeHtml(formatDate(entry.startedAt))}<br />Stopped: ${escapeHtml(formatDate(entry.stoppedAt))}</p>
              <form id="project-details-${escapeHtml(entry.id)}" data-project-entry="${escapeHtml(entry.id)}" class="stack">
                <label class="stack">Work details
                  <textarea name="details" rows="3" maxlength="4000">${escapeHtml(entry.details)}</textarea>
                </label>
                <div><button type="submit" class="secondary">Save details</button></div>
                <p class="muted" role="status"></p>
              </form>
            </article>
          `).join('') || '<p class="muted">No completed time entries yet. Stop a timer to save it here.</p>'}
        </div>
      </div>
    </div>`;
  restoreActiveFormDrafts();

  const saveEntry = (form, entryId, action) => {
    const user = getCurrentUser();
    if (!isAgentLikeUser(user) || Number(user.agentId) !== agentId) {
      alert('Your session has changed. Reload the page before tracking time.');
      return;
    }
    let latestEntries;
    try {
      latestEntries = getProjectTimeEntries();
    } catch (error) {
      console.error('Unable to save project time entries.', error);
      alert('Unable to read existing time entries. No changes were saved. Reload the page or contact an admin.');
      return;
    }
    const latestActive = latestEntries.find((entry) => entry.agentId === agentId && entry.status !== 'stopped');
    const previous = entryId ? latestEntries.find((entry) => entry.id === entryId && entry.agentId === agentId) : null;
    if ((action === 'start' && latestActive) || (entryId && !previous)
      || (action === 'pause' && previous?.status !== 'running')
      || (action === 'resume' && previous?.status !== 'paused')
      || (action === 'stop' && previous?.status === 'stopped')) {
      alert('This timer has changed in another tab or device. The page will refresh to show its current state.');
      render();
      return;
    }
    const formData = new FormData(form);
    const project = previous?.status === 'stopped' ? previous.project : String(formData.get('project') || '').trim();
    if (!project) {
      alert('Enter a project name before saving.');
      return;
    }
    const now = Date.now();
    const timestamp = new Date(now).toISOString();
    const next = previous ? { ...previous } : {
      id: `project-${createId()}`, agentId, startedAt: timestamp, elapsedMs: 0,
      status: 'running', runningSince: timestamp, stoppedAt: null, revision: 0
    };
    next.project = project;
    next.details = String(formData.get('details') || '').trim();
    next.updatedAt = timestamp;
    next.revision += 1;
    if (action === 'pause' || action === 'stop') {
      next.elapsedMs = getProjectElapsedMs(next, now);
      next.status = action === 'pause' ? 'paused' : 'stopped';
      next.runningSince = null;
      if (action === 'stop') next.stoppedAt = timestamp;
    } else if (action === 'resume') {
      next.status = 'running';
      next.runningSince = timestamp;
    }
    const nextEntries = previous
      ? latestEntries.map((entry) => entry.id === next.id ? next : entry)
      : [...latestEntries, next];
    if (!safeSetLocalStorage(projectTimeEntriesKey, JSON.stringify(nextEntries))) {
      alert('Unable to save your time entry. Check browser storage and try again. Your timer has not changed.');
      return;
    }
    render();
    const status = document.getElementById(form.id)?.querySelector('[role="status"]')
      || document.getElementById('project-save-status');
    if (status) status.textContent = 'Saved locally; backend confirmation is shown above.';
  };
  document.querySelector('form[id^="project-timer-"]')?.addEventListener('submit', (event) => {
    event.preventDefault();
    saveEntry(event.currentTarget, activeEntry?.id, event.submitter?.value || (activeEntry ? 'save' : 'start'));
  });
  document.querySelectorAll('[data-project-entry]').forEach((form) => {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      saveEntry(form, form.dataset.projectEntry, 'save');
    });
  });
  document.getElementById('logout-btn')?.addEventListener('click', () => {
    clearSession();
    render();
  });
  if (activeEntry?.status === 'running') {
    projectTimerInterval = window.setInterval(() => {
      const elapsed = document.getElementById('project-elapsed');
      if (elapsed) elapsed.textContent = formatProjectDuration(getProjectElapsedMs(activeEntry));
      const total = document.getElementById('project-total');
      if (total) total.textContent = formatProjectDuration(totalElapsed());
    }, 1000);
  }
}

function filterProjectTimeEntries(entries, filters) {
  const dateFormatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: appTimeZone, year: 'numeric', month: '2-digit', day: '2-digit'
  });
  return entries.filter((entry) => {
    if (filters.agentId && String(entry.agentId) !== filters.agentId) return false;
    if (!filters.from && !filters.to) return true;
    const parts = Object.fromEntries(dateFormatter.formatToParts(new Date(entry.startedAt))
      .map((part) => [part.type, part.value]));
    const date = `${parts.year}-${parts.month}-${parts.day}`;
    return (!filters.from || date >= filters.from) && (!filters.to || date <= filters.to);
  });
}

function getProjectTimeEntriesCsv(entries) {
  const headers = [
    'Agent', 'Project', 'Work details', 'Status', 'Started (Eastern)',
    'Stopped (Eastern)', 'Tracked time (HH:MM:SS)', 'Tracked time (seconds)'
  ];
  const statusLabels = { running: 'Running', paused: 'Paused', stopped: 'Stopped' };
  const rows = entries.map((entry) => {
    const elapsedMs = getProjectElapsedMs(entry);
    const agent = getAgent(entry.agentId);
    return [
      agent?.name || `Agent #${entry.agentId} (profile unavailable)`,
      entry.project,
      entry.details,
      statusLabels[entry.status],
      formatEasternDateTime(entry.startedAt),
      entry.status === 'stopped' ? formatEasternDateTime(entry.stoppedAt) : 'Not stopped',
      formatProjectDuration(elapsedMs),
      Math.floor(elapsedMs / 1000)
    ];
  });
  return `\uFEFF${[headers, ...rows]
    .map((row) => row.map(escapeCsvValue).join(','))
    .join('\r\n')}\r\n`;
}

function downloadProjectTimeEntriesCsv(entries) {
  const blob = new Blob([getProjectTimeEntriesCsv(entries)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `time-tracking-entries-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function renderTimeTrackingEntriesPage(currentUser) {
  if (!isAdminUser(currentUser)) {
    root.innerHTML = `<div class="app"><div class="panel"><h1>Time Tracking Entries</h1>
      <p class="muted">This page is available for admin accounts only.</p>
      <a href="index.html">Back to dashboard</a></div></div>`;
    return;
  }

  let entries;
  try {
    entries = getProjectTimeEntries()
      .sort((left, right) => right.startedAt.localeCompare(left.startedAt));
  } catch (error) {
    console.error('Unable to load agent time tracking entries.', error);
    root.innerHTML = `<div class="app"><div class="panel"><h1>Time Tracking Entries</h1>
      <p role="alert">Unable to load time tracking entries. Reload the page or check backend sync. No entries have been changed.</p>
      <a href="index.html">Back to dashboard</a></div></div>`;
    return;
  }

  const query = new URLSearchParams(window.location.search);
  const filters = {
    agentId: query.get('agent') || '',
    from: query.get('from') || '',
    to: query.get('to') || ''
  };
  const hasFilters = Boolean(filters.agentId || filters.from || filters.to);
  const invalidDateRange = filters.from && filters.to && filters.from > filters.to;
  const filteredEntries = filterProjectTimeEntries(entries, filters);
  const agentIds = new Set([...state.agents.map((agent) => Number(agent.id)), ...entries.map((entry) => entry.agentId)]);
  const filterAgents = [...agentIds].map((id) => ({
    id, name: getAgent(id)?.name || `Agent #${id} (profile unavailable)`
  })).sort((left, right) => left.name.localeCompare(right.name));
  const totalElapsed = () => filteredEntries.reduce((total, entry) => total + getProjectElapsedMs(entry), 0);
  const statusLabels = { running: 'Running', paused: 'Paused', stopped: 'Stopped' };
  root.innerHTML = `
    <div class="app">
      <div class="row" style="justify-content:space-between; align-items:flex-start; margin-bottom:16px;">
        <div><h1>Time Tracking Entries</h1><p class="muted">Review project time tracked by all agents, including running, paused, and stopped entries.</p></div>
        <div class="row">${renderAdminNavigationLinks()}${renderUserNavChip(currentUser)}
          <button id="logout-btn" class="secondary" type="button">Log out</button>
        </div>
      </div>
      ${renderProjectSyncStatus()}
      <div class="panel">
        <form id="time-tracking-filters" action="index.html" method="get" class="stack" style="margin-bottom:16px;">
          <input type="hidden" name="view" value="time-tracking-entries" />
          <div class="row">
            <label class="stack">Agent
              <select name="agent">
                <option value="">All agents</option>
                ${filterAgents.map((agent) => `<option value="${agent.id}" ${String(agent.id) === filters.agentId ? 'selected' : ''}>${escapeHtml(agent.name)}</option>`).join('')}
              </select>
            </label>
            <label class="stack">From date
              <input name="from" type="date" value="${escapeHtml(filters.from)}" />
            </label>
            <label class="stack">To date
              <input name="to" type="date" value="${escapeHtml(filters.to)}" />
            </label>
          </div>
          <p class="muted">Dates match when entries started, in Eastern time. Both dates are inclusive.</p>
          <div class="row"><button type="submit">Apply filters</button>
            <a href="index.html?view=time-tracking-entries">Clear filters</a>
          </div>
        </form>
        ${invalidDateRange ? '<p role="alert">From date must be on or before To date.</p>' : ''}
        <h2>${hasFilters ? `Filtered entries (${filteredEntries.length} of ${entries.length})` : `All agent entries (${entries.length})`}</h2>
        <div class="row" style="justify-content:space-between; align-items:center;">
          <p>Total tracked time: <strong id="admin-project-total">${formatProjectDuration(totalElapsed())}</strong></p>
          <button id="admin-project-export" class="secondary" type="button" title="Download the matching entries as a spreadsheet file">Export to Excel</button>
        </div>
        <div class="time-tracking-entry-grid">
          ${filteredEntries.map((entry, index) => {
            const agent = getAgent(entry.agentId);
            return `
              <article class="card" style="overflow-wrap:anywhere;">
                <h3>${escapeHtml(entry.project)}</h3>
                <p><strong>${escapeHtml(agent?.name || `Agent #${entry.agentId} (profile unavailable)`)}</strong></p>
                <p>${statusLabels[entry.status]} &middot;
                  <strong data-admin-project-elapsed="${index}">${formatProjectDuration(getProjectElapsedMs(entry))}</strong>
                </p>
                <p class="muted">Started (Eastern): ${escapeHtml(formatEasternDateTime(entry.startedAt))}<br />
                  Stopped (Eastern): ${entry.status === 'stopped' ? escapeHtml(formatEasternDateTime(entry.stoppedAt)) : 'Not stopped'}
                </p>
                <p style="white-space:pre-wrap;">${escapeHtml(entry.details || 'No work details provided.')}</p>
              </article>`;
          }).join('') || `<p class="muted">${entries.length ? 'No time tracking entries match these filters.' : 'No agent time tracking entries yet.'}</p>`}
        </div>
      </div>
    </div>`;
  bindEvents();
  document.getElementById('project-sync-retry')?.addEventListener('click', () => { void refreshProjectTimeSync(); });
  document.getElementById('admin-project-export')?.addEventListener('click', () => {
    downloadProjectTimeEntriesCsv(filteredEntries);
  });
  if (filteredEntries.some((entry) => entry.status === 'running')) {
    projectTimerInterval = window.setInterval(() => {
      document.querySelectorAll('[data-admin-project-elapsed]').forEach((element) => {
        const entry = filteredEntries[Number(element.dataset.adminProjectElapsed)];
        element.textContent = formatProjectDuration(getProjectElapsedMs(entry));
      });
      const total = document.getElementById('admin-project-total');
      if (total) total.textContent = formatProjectDuration(totalElapsed());
    }, 1000);
  }
}

function getAdminNotifications(requests, entries, departmentScope) {
  const notifications = [];
  const addNotification = (kind, id, timestamp, title, detail, link, category) => {
    if (!Number.isFinite(Date.parse(String(timestamp || '')))) return;
    notifications.push({
      id: JSON.stringify([kind, String(id), timestamp]),
      timestamp,
      title,
      detail,
      link,
      category
    });
  };

  requests.forEach((request) => {
    const agentId = request.agentId || request.agentDeletedByAgentId;
    if (!isAgentInDepartmentScope(agentId, departmentScope)) return;
    const name = getAgent(agentId)?.name || request.requesterName || 'Agent';
    const type = request.unavailabilityType || 'Availability';
    const detail = `${name} - ${request.unavailableDate || 'date not set'} (${request.unavailableStart || '--:--'} - ${request.unavailableEnd || '--:--'})`;
    const link = 'index.html?view=availability-requests';
    const category = type === 'PTO' ? 'PTO' : 'Availability';
    addNotification('request', request.id, request.requestedAt, `New ${type} request`, detail, link, category);
    addNotification('canceled', request.id, request.agentDeletedAt, `${type} request canceled`, detail, link, category);
    addNotification('deleted', request.id, request.deletedAt, `${type} request deleted`, detail, link, category);
  });

  entries.filter((entry) => entry.status === 'stopped').forEach((entry) => {
    if (!isAgentInDepartmentScope(entry.agentId, departmentScope)) return;
    const name = getAgent(entry.agentId)?.name || `Agent #${entry.agentId} (profile unavailable)`;
    addNotification('time-entry', entry.id, entry.stoppedAt, 'Time tracking entry saved',
      `${name} - ${entry.project}`, 'index.html?view=time-tracking-entries', 'Time Tracking');
  });
  return notifications.sort((left, right) => (
    Date.parse(right.timestamp) - Date.parse(left.timestamp) || left.id.localeCompare(right.id)
  ));
}

function getAdminNotificationReadState() {
  const stored = JSON.parse(localStorage.getItem(adminNotificationsReadKey) || '{}');
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)
    || Object.values(stored).some((value) => !Array.isArray(value) || value.some((id) => typeof id !== 'string'))) {
    throw new Error('Invalid notification read state.');
  }
  return stored;
}

function getAdminUnreadNotificationCount(currentUser) {
  if (!isAdminUser(currentUser)) return 0;
  const userKey = String(currentUser.id || currentUser.username || '').trim();
  if (!userKey) return 0;
  try {
    const readIds = new Set(getAdminNotificationReadState()[userKey] || []);
    let entries = [];
    try {
      entries = getProjectTimeEntries() || [];
    } catch (error) {
      console.error('Unable to load time tracking notifications for badge.', error);
    }
    return getAdminNotifications(getAllAvailabilityRequests(), entries, getUserDepartment(currentUser))
      .filter((notification) => !readIds.has(notification.id)).length;
  } catch (error) {
    console.error('Unable to count unread notifications.', error);
    return 0;
  }
}

function renderNotificationBadge(count) {
  if (!count) return '';
  return `<span class="notification-badge" aria-label="${count} unread notifications" style="display:inline-block; min-width:18px; padding:1px 6px; margin-left:6px; border-radius:999px; background:#d93025; color:#fff; font-size:0.75rem; font-weight:700; text-align:center; line-height:1.3;">${count > 99 ? '99+' : count}</span>`;
}

function renderAdminNotificationsPage(currentUser) {
  if (!isAdminUser(currentUser)) {
    root.innerHTML = `<div class="app"><div class="panel"><h1>Notifications</h1>
      <p class="muted">This page is available for admin accounts only.</p>
      <a href="index.html">Back to dashboard</a></div></div>`;
    return;
  }

  const userKey = String(currentUser.id || currentUser.username || '').trim();
  let readState;
  try {
    if (!userKey) throw new Error('The admin account has no identifier.');
    readState = getAdminNotificationReadState();
  } catch (error) {
    console.error('Unable to read notification state.', error);
    root.innerHTML = `<div class="app"><div class="panel"><h1>Notifications</h1>
      <p role="alert">Unable to read notification status. Check browser storage and reload the page.</p>
      <a href="index.html">Back to dashboard</a></div></div>`;
    return;
  }
  let entries = [];
  let entriesError = false;
  try {
    entries = getProjectTimeEntries();
  } catch (error) {
    console.error('Unable to load time tracking notifications.', error);
    entriesError = true;
  }
  const notifications = getAdminNotifications(getAllAvailabilityRequests(), entries, getUserDepartment(currentUser));
  const readIds = new Set(readState[userKey] || []);
  const unread = notifications.filter((notification) => !readIds.has(notification.id));
  const notificationGroups = ['PTO', 'Availability', 'Time Tracking']
    .map((category) => ({
      category,
      notifications: notifications.filter((notification) => notification.category === category)
    }))
    .filter((group) => group.notifications.length > 0);
  root.innerHTML = `
    <div class="app">
      <div class="row" style="justify-content:space-between; align-items:flex-start; margin-bottom:16px;">
        <div><h1>Notifications</h1><p class="muted">Request and saved time-entry activity. Read status is saved per account on this browser.</p></div>
        <div class="row">${renderAdminNavigationLinks()}${renderUserNavChip(currentUser)}
          <button id="logout-btn" class="secondary" type="button">Log out</button>
        </div>
      </div>
      ${renderProjectSyncStatus()}
      ${entriesError ? '<p role="alert">Unable to load time tracking notifications. Check browser storage and backend sync, then retry.</p>' : ''}
      <div class="panel">
        <div class="row" style="justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
          <h2>Activity (${unread.length} unread)</h2>
          <button id="mark-all-notifications-read" class="secondary" type="button" ${unread.length ? '' : 'disabled'}>Mark all as read</button>
        </div>
        <div class="request-list" style="margin-top:12px;">
          ${notificationGroups.map((group) => `
            <details open style="margin-bottom:16px;">
              <summary style="cursor:pointer; margin-bottom:8px;"><strong>${escapeHtml(group.category)} (${group.notifications.length})</strong></summary>
              <div class="stack" style="gap:8px;">
                ${group.notifications.map((notification) => {
                  const isRead = readIds.has(notification.id);
                  return `<article class="card" style="overflow-wrap:anywhere;">
                    <div class="row" style="justify-content:space-between; align-items:flex-start; gap:8px; flex-wrap:wrap;">
                      <div>
                        <strong>${escapeHtml(notification.title)}</strong>
                        ${isRead ? '' : '<span class="chip">Unread</span>'}
                        <div class="muted">${escapeHtml(notification.detail)}</div>
                        <div class="muted">${escapeHtml(formatEasternDateTime(notification.timestamp))} Eastern</div>
                      </div>
                      <div class="row" style="gap:8px;">
                        <a href="${notification.link}">View ${notification.link.includes('time-tracking') ? 'time entries' : 'requests'}</a>
                        ${isRead ? '' : `<button type="button" class="secondary" data-mark-notification-read="${escapeHtml(notification.id)}">Mark as read</button>`}
                      </div>
                    </div>
                  </article>`;
                }).join('')}
              </div>
            </details>
          `).join('') || '<p class="muted">No notification activity yet.</p>'}
        </div>
      </div>
    </div>`;
  bindEvents();
  document.getElementById('project-sync-retry')?.addEventListener('click', () => { void refreshProjectTimeSync(); });
  const markRead = (ids) => {
    try {
      const latest = getAdminNotificationReadState();
      latest[userKey] = Array.from(new Set([...(latest[userKey] || []), ...ids]));
      if (!safeSetLocalStorage(adminNotificationsReadKey, JSON.stringify(latest))) {
        throw new Error('Unable to save notification read state.');
      }
      render();
    } catch (error) {
      console.error('Unable to save notification state.', error);
      alert('Unable to save notification status. Check browser storage and try again.');
    }
  };
  document.querySelectorAll('[data-mark-notification-read]').forEach((button) => {
    button.addEventListener('click', () => markRead([button.getAttribute('data-mark-notification-read')]));
  });
  document.getElementById('mark-all-notifications-read')?.addEventListener('click', () => {
    markRead(unread.map((notification) => notification.id));
  });
}

function getMeetingFollowUps() {
  try {
    const saved = localStorage.getItem(meetingFollowUpsKey);
    if (!saved) return [];
    const parsed = JSON.parse(saved);
    return Array.isArray(parsed)
      ? parsed.filter((followUp) => followUp && typeof followUp === 'object')
      : [];
  } catch {
    return [];
  }
}

function renderMeetingFollowUpsPage(currentUser) {
  const isAdminView = isAdminUser(currentUser);
  const isAgentView = isAgentLikeUser(currentUser);
  if (!isAdminView && !isAgentView) {
    root.innerHTML = `
      <div class="app">
        <div class="panel">
          <h1>1:1 Meetings / Follow ups</h1>
          <p class="muted">This page is available for admin and agent accounts only.</p>
          <a href="index.html" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">Back to dashboard</button></a>
        </div>
      </div>
    `;
    return;
  }

  const currentAgentId = Number(currentUser?.agentId);
  const followUps = getMeetingFollowUps()
    .filter((followUp) => isAdminView || (Array.isArray(followUp.agentIds) && followUp.agentIds.some((id) => Number(id) === currentAgentId)))
    .sort((left, right) => String(right.meetingDate || right.createdAt || '').localeCompare(String(left.meetingDate || left.createdAt || '')));
  const availableAgents = Array.isArray(state.agents) ? state.agents : [];

  root.innerHTML = `
    <div class="app">
      <div class="row" style="justify-content:space-between; align-items:flex-start; margin-bottom:16px;">
        <div>
          <h1>1:1 Meetings / Follow ups</h1>
          <p class="muted">${isAdminView ? 'Create meeting follow-ups, attach documents, and assign them to agents.' : 'Review your assigned 1:1 meeting follow-ups and documents.'}</p>
        </div>
        <div class="row">
          ${isAdminView ? renderAdminNavigationLinks({ includeExport: true }) : renderAgentNavigationLinks()}
          ${renderUserNavChip(currentUser)}
          <button id="logout-btn" class="secondary" type="button">Log out</button>
        </div>
      </div>

      ${isAdminView ? `
        <div class="panel" style="margin-bottom:16px;">
          <h2>Add a meeting follow-up</h2>
          ${availableAgents.length ? `
            <form id="meeting-follow-up-form" class="stack">
              <div class="row">
                <input name="title" type="text" placeholder="Meeting or follow-up title" required maxlength="160" />
                <input name="meetingDate" type="date" aria-label="Meeting date" />
              </div>
              <textarea name="notes" rows="3" placeholder="Notes or follow-up details (optional)" maxlength="4000"></textarea>
              <div class="stack" style="gap:6px;">
                <span>Assign to agents</span>
                <details class="agent-multiselect" data-meeting-agent-selection>
                  <summary><span data-meeting-agent-selection-label>Select agents</span></summary>
                  <div class="agent-multiselect-options">
                    ${availableAgents.map((agent) => `
                      <label class="agent-multiselect-option">
                        <input type="checkbox" name="agentIds" value="${escapeHtml(agent.id)}" />
                        <span>${escapeHtml(agent.name || 'Agent')}${agent.team ? ` — ${escapeHtml(agent.team)}` : ''}</span>
                      </label>
                    `).join('')}
                  </div>
                </details>
              </div>
              <label class="stack" style="gap:6px;">
                <span>Documents (optional, up to 25 MB each)</span>
                <input name="documents" type="file" multiple />
              </label>
              <div><button type="submit">Save and assign</button></div>
            </form>
          ` : '<p class="muted">Add agent profiles before assigning follow-ups.</p>'}
        </div>
      ` : ''}

      <div class="panel">
        <h2>${isAdminView ? 'Meeting follow-ups' : 'Your assigned follow-ups'}</h2>
        ${isAdminView ? '<input id="meeting-follow-up-agent-filter" type="search" placeholder="Search by agent name" aria-label="Filter meeting follow-ups by agent name" style="width:100%; margin-top:8px;" />' : ''}
        <div class="request-list meeting-follow-up-list" style="margin-top:12px;">
          ${followUps.map((followUp) => {
            const assignedAgents = (Array.isArray(followUp.agentIds) ? followUp.agentIds : [])
              .map((id) => getAgent(id)?.name)
              .filter(Boolean);
            const documents = Array.isArray(followUp.documents) ? followUp.documents : [];
            return `
              <article class="card" ${isAdminView ? `data-meeting-follow-up-agent-search="${escapeHtml(assignedAgents.join(' '))}"` : ''}>
                <div class="row" style="justify-content:space-between; align-items:flex-start; gap:8px;">
                  <div>
                    <strong>${escapeHtml(followUp.title || 'Meeting follow-up')}</strong>
                    <div class="muted">${followUp.meetingDate ? `Meeting date: ${escapeHtml(followUp.meetingDate)}` : `Added: ${escapeHtml(followUp.createdAt ? new Date(followUp.createdAt).toLocaleDateString() : 'Unknown')}`}</div>
                    ${isAdminView ? `<div class="muted">Assigned to: ${escapeHtml(assignedAgents.join(', ') || 'No current agent profiles')}</div>` : ''}
                    ${followUp.notes ? `<p style="white-space:pre-wrap; margin:8px 0 0;">${escapeHtml(followUp.notes)}</p>` : ''}
                  </div>
                  ${isAdminView ? `<button type="button" class="danger" data-remove-meeting-follow-up="${escapeHtml(followUp.id || '')}">Delete</button>` : ''}
                </div>
                ${documents.length ? `
                  <div class="stack" style="margin-top:12px;">
                    <strong>Documents</strong>
                    ${documents.map((file) => `
                      <div class="row" style="justify-content:space-between;">
                        <span>${escapeHtml(file.name || 'Document')} <span class="muted">(${escapeHtml(formatBytes(file.sizeBytes))})</span></span>
                        <button type="button" class="secondary" data-download-meeting-document="${escapeHtml(file.id || '')}" data-follow-up-id="${escapeHtml(followUp.id || '')}">Download</button>
                      </div>
                    `).join('')}
                  </div>
                ` : '<div class="muted" style="margin-top:10px;">No documents attached.</div>'}
              </article>
            `;
          }).join('') || `<div class="muted" data-meeting-follow-up-empty>${isAdminView ? 'No meeting follow-ups have been added yet.' : 'No follow-ups have been assigned to you yet.'}</div>`}
          ${isAdminView && followUps.length ? '<div class="muted" data-meeting-follow-up-no-matches hidden>No meeting follow-ups match that agent name.</div>' : ''}
        </div>
      </div>
    </div>
  `;

  document.getElementById('meeting-follow-up-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!isAdminUser(getCurrentUser())) return;

    const form = event.currentTarget;
    const formData = new FormData(form);
    const title = String(formData.get('title') || '').trim();
    const notes = String(formData.get('notes') || '').trim();
    const meetingDate = String(formData.get('meetingDate') || '').trim();
    const agentIds = [...new Set(formData.getAll('agentIds').map((id) => Number(id)).filter((id) => Number.isFinite(id) && availableAgents.some((agent) => Number(agent.id) === id)))];
    const fileInput = form.querySelector('input[name="documents"]');
    const selectedFiles = Array.from(fileInput?.files || []);
    if (!title || agentIds.length === 0) {
      alert('Enter a title and assign this follow-up to at least one agent.');
      return;
    }
    if (selectedFiles.some((file) => file.size > maxPolicyUploadBytes)) {
      alert('Each document must be 25 MB or smaller.');
      return;
    }
    if (selectedFiles.some((file) => file.size === 0)) {
      alert('Empty documents cannot be uploaded. Choose a file with content and try again.');
      return;
    }

    const followUpId = String(createId());
    const uploadedDocuments = [];
    for (const [index, file] of selectedFiles.entries()) {
      const documentId = `meeting-follow-up-${followUpId}-${index}`;
      let bytes;
      try {
        bytes = new Uint8Array(await file.arrayBuffer());
      } catch (error) {
        console.error('Unable to read a meeting follow-up document.', error);
        await Promise.all(uploadedDocuments.map((document) => deletePolicyFileBytes(document.id)));
        alert(`Unable to read ${file.name}. Please try again.`);
        return;
      }
      const didSaveFile = await savePolicyFileBytes(documentId, file.type || 'application/octet-stream', bytes);
      if (!didSaveFile) {
        await Promise.all([
          deletePolicyFileBytes(documentId),
          ...uploadedDocuments.map((document) => deletePolicyFileBytes(document.id))
        ]);
        alert(`Unable to save ${file.name} to shared storage. Please check the backend connection and try again.`);
        return;
      }
      uploadedDocuments.push({
        id: documentId,
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size
      });
    }

    const nextFollowUps = [...getMeetingFollowUps(), {
      id: followUpId,
      title,
      notes,
      meetingDate,
      agentIds,
      documents: uploadedDocuments,
      createdAt: getCurrentIsoTimestamp(),
      createdBy: String(currentUser.id || '')
    }];
    if (!safeSetLocalStorage(meetingFollowUpsKey, JSON.stringify(nextFollowUps))) {
      await Promise.all(uploadedDocuments.map((document) => deletePolicyFileBytes(document.id)));
      alert('Unable to save this meeting follow-up. Check browser storage and try again.');
      return;
    }
    render();
  });

  const agentSelection = document.querySelector('[data-meeting-agent-selection]');
  const agentSelectionLabel = document.querySelector('[data-meeting-agent-selection-label]');
  agentSelection?.addEventListener('change', () => {
    const selectedCount = agentSelection.querySelectorAll('input[name="agentIds"]:checked').length;
    if (agentSelectionLabel) {
      agentSelectionLabel.textContent = selectedCount
        ? `${selectedCount} agent${selectedCount === 1 ? '' : 's'} selected`
        : 'Select agents';
    }
  });

  document.getElementById('meeting-follow-up-agent-filter')?.addEventListener('input', (event) => {
    if (!isAdminUser(getCurrentUser())) return;
    const searchTerm = String(event.currentTarget.value || '').trim().toLocaleLowerCase();
    const cards = [...document.querySelectorAll('[data-meeting-follow-up-agent-search]')];
    let visibleCount = 0;
    cards.forEach((card) => {
      const matches = String(card.getAttribute('data-meeting-follow-up-agent-search') || '').toLocaleLowerCase().includes(searchTerm);
      card.hidden = !matches;
      if (matches) visibleCount += 1;
    });
    const emptyMessage = document.querySelector('[data-meeting-follow-up-no-matches]');
    if (emptyMessage) emptyMessage.hidden = visibleCount > 0;
  });

  document.querySelectorAll('[data-download-meeting-document]').forEach((button) => {
    button.addEventListener('click', async () => {
      const activeUser = getCurrentUser();
      const followUpId = button.getAttribute('data-follow-up-id');
      const documentId = button.getAttribute('data-download-meeting-document');
      const followUp = getMeetingFollowUps().find((item) => String(item.id) === String(followUpId));
      const canAccess = isAdminUser(activeUser)
        || (isAgentLikeUser(activeUser) && Array.isArray(followUp?.agentIds) && followUp.agentIds.some((id) => Number(id) === Number(activeUser.agentId)));
      const file = followUp?.documents?.find((item) => String(item.id) === String(documentId));
      if (!canAccess || !file) return;
      const bytes = await loadPolicyFileBytes(file.id);
      if (!bytes?.length) {
        alert(`Unable to load ${file.name || 'this document'} from storage. Please try again or contact an admin.`);
        return;
      }
      const blobUrl = URL.createObjectURL(new Blob([bytes], { type: file.mimeType || 'application/octet-stream' }));
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = file.name || 'meeting-follow-up-document';
      link.click();
      URL.revokeObjectURL(blobUrl);
    });
  });

  document.querySelectorAll('[data-remove-meeting-follow-up]').forEach((button) => {
    button.addEventListener('click', async () => {
      if (!isAdminUser(getCurrentUser())) return;
      const followUpId = button.getAttribute('data-remove-meeting-follow-up');
      const followUp = getMeetingFollowUps().find((item) => String(item.id) === String(followUpId));
      if (!followUp || !confirm(`Delete "${followUp.title || 'this follow-up'}" and its attached documents?`)) return;
      const nextFollowUps = getMeetingFollowUps().filter((item) => String(item.id) !== String(followUpId));
      if (!safeSetLocalStorage(meetingFollowUpsKey, JSON.stringify(nextFollowUps))) {
        alert('Unable to delete this meeting follow-up. Check browser storage and try again.');
        return;
      }
      const deleteResults = await Promise.all((Array.isArray(followUp.documents) ? followUp.documents : []).map((file) => deletePolicyFileBytes(file.id)));
      if (deleteResults.some((didDelete) => !didDelete)) {
        alert('The follow-up was deleted, but one or more attached documents could not be removed from local storage.');
      }
      render();
    });
  });

  document.getElementById('logout-btn')?.addEventListener('click', () => {
    clearSession();
    render();
  });
}

function renderCalendarPage(currentUser) {
  const spendByDay = getSpendByDay();
  const calendarFilters = state.ui.calendar || {};
  const weekReference = calendarFilters.weekReference || calendarFilters.date || getCurrentLocalIsoDate();
  const weekDates = getCalendarWeekDates(weekReference);
  const weekLabel = getCalendarWeekLabel(weekDates);
  const weeklyCost = getWeeklySpend(weekReference);
  const locations = getAllLocations();
  const roleItems = getRoleLegendItems();
  const teamItems = getTeamCatalog();
  const agentCatalog = getAgentCatalogForUi();
  const teamLeadTeamGroups = isTeamLeadUser(currentUser)
    ? getManagedTeamsForUser(currentUser).map((team) => ({
      team,
      members: agentCatalog
        .filter((agent) => normalizeManagedTeamValue(agent?.team) === team)
        .sort((left, right) => String(left?.name || '').localeCompare(String(right?.name || ''), undefined, { sensitivity: 'base' }))
    }))
    : [];
  const agentNameItems = agentCatalog.map((agent) => String(agent.name || '').trim()).filter(Boolean).sort((left, right) => left.localeCompare(right));
  const agentsByName = [...agentCatalog].sort((left, right) => String(left?.name || '').localeCompare(String(right?.name || ''), undefined, { sensitivity: 'base' }));
  const isAgentView = isAgentLikeUser(currentUser);
  const isTeamLeadView = isTeamLeadUser(currentUser);
  const canManageCalendar = canManageSchedule(currentUser);
  const canMarkAbsence = canMarkShiftAbsences(currentUser);
  const viewAgent = getViewAgent();
  const currentAgentId = Number(currentUser?.agentId) || Number(viewAgent?.id) || null;
  const baseCalendarShifts = getFilteredCalendarShifts();
  const scopedCalendarShifts = baseCalendarShifts.filter((shift) => shiftIsInWeek(shift, weekDates));
  const visibleCalendarShifts = isAgentView
    ? scopedCalendarShifts.filter((shift) => isPublishedShift(shift))
    : scopedCalendarShifts;
  const sortedVisibleCalendarShifts = [...visibleCalendarShifts].sort(compareCalendarShiftDisplayOrder);
  const agentViewShifts = getAgentViewShifts();
  const visibleShiftIdSet = new Set(sortedVisibleCalendarShifts.map((shift) => Number(shift.id)));
  selectedCalendarShiftIds = new Set(Array.from(selectedCalendarShiftIds).filter((id) => visibleShiftIdSet.has(Number(id))));
  const selectedShiftCount = selectedCalendarShiftIds.size;
  // Use all shifts, approved PTO, and full-time holiday days regardless of active filters.
  const weekShiftCountByAgentId = state.shifts
    .filter((shift) => shiftIsInWeek(shift, weekDates))
    .reduce((counts, shift) => {
      const agentId = Number(shift?.agentId);
      if (agentId) counts.set(agentId, (counts.get(agentId) || 0) + 1);
      return counts;
    }, new Map());
  const inPersonDaysByAgentId = state.shifts
    .filter((shift) => shiftIsInWeek(shift, weekDates) && isInOfficeShift(shift))
    .reduce((daysByAgentId, shift) => {
      const agentId = Number(shift?.agentId);
      const shiftDate = String(shift?.date || '').slice(0, 10);
      if (agentId && shiftDate) {
        const scheduledDates = daysByAgentId.get(agentId) || new Set();
        scheduledDates.add(shiftDate);
        daysByAgentId.set(agentId, scheduledDates);
      }
      return daysByAgentId;
    }, new Map());
  const approvedPtoCountsByAgentId = getApprovedPtoCountsByAgent(weekDates);
  approvedPtoCountsByAgentId.forEach((ptoCount, agentId) => {
    weekShiftCountByAgentId.set(agentId, (weekShiftCountByAgentId.get(agentId) || 0) + ptoCount);
  });
  const holidayDayCount = getHolidayDayCountForWeek(weekDates);
  if (holidayDayCount > 0) {
    agentsByName
      .filter((agent) => normalizeEmploymentType(agent?.employmentType) === 'Full Time')
      .forEach((agent) => {
        const agentId = Number(agent.id);
        weekShiftCountByAgentId.set(agentId, (weekShiftCountByAgentId.get(agentId) || 0) + holidayDayCount);
      });
  }
  const unscheduledAgentCount = agentsByName.filter((agent) => !weekShiftCountByAgentId.get(Number(agent.id))).length;
  const weekRosterHtml = `
    <aside class="week-roster">
      <div style="font-weight:700;">All agents (${agentsByName.length})</div>
      <div class="muted" style="font-size:0.72rem; margin-bottom:6px; ${unscheduledAgentCount > 0 ? 'color:#fca5a5;' : ''}">${unscheduledAgentCount === 0 ? 'Everyone has a shift this week' : `${unscheduledAgentCount} not scheduled this week`}</div>
      <div class="week-roster-columns"><span></span><span>Shifts</span><span>IP/TP days</span></div>
      ${(() => {
        const employmentTypeOf = (agent) => normalizeEmploymentType(agent?.employmentType) || 'Not set';
        const teamOf = (agent) => normalizeTeamLabel(agent?.team) || 'No team';
        const employmentTypeOrder = ['Full Time', 'Part Time', 'Not set'];
        const sorted = [...agentsByName].sort((a, b) =>
          employmentTypeOrder.indexOf(employmentTypeOf(a)) - employmentTypeOrder.indexOf(employmentTypeOf(b))
          || teamOf(a).localeCompare(teamOf(b), undefined, { sensitivity: 'base' })
          || String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' }));
        let lastEmploymentType = null;
        let lastTeam = null;
        return sorted.map((agent) => {
          const employmentType = employmentTypeOf(agent);
          const team = teamOf(agent);
          const newEmploymentType = employmentType !== lastEmploymentType;
          const heading = newEmploymentType ? `<div class="muted" style="font-size:0.7rem; text-transform:uppercase; letter-spacing:0.04em; margin:8px 0 2px;">${escapeHtml(employmentType)}</div>` : '';
          const teamHeading = newEmploymentType || team !== lastTeam ? `<div class="muted" style="font-size:0.7rem; margin:6px 0 2px; padding-left:6px;">${escapeHtml(team)}</div>` : '';
          lastEmploymentType = employmentType;
          lastTeam = team;
          const shiftCount = weekShiftCountByAgentId.get(Number(agent.id)) || 0;
          const inPersonDayCount = inPersonDaysByAgentId.get(Number(agent.id))?.size || 0;
          return `${heading}${teamHeading}<div class="week-roster-item${shiftCount === 0 ? ' unscheduled' : ''}"><span>${escapeHtml(agent.name || 'Unnamed')}</span><span class="week-roster-count">${shiftCount}</span><span class="week-roster-count">${inPersonDayCount}</span></div>`;
        }).join('');
      })()}
    </aside>`;

  root.innerHTML = `
    <div class="app calendar-view">
      <style>
        .calendar-view .schedule-with-roster { display:grid; grid-template-columns: 250px minmax(0,1fr); gap:8px; align-items:start; }
        .calendar-view .week-roster { position:sticky; top:8px; max-height:85vh; overflow:auto; padding:8px; border:1px solid rgba(255,255,255,0.18); border-radius:10px; background:rgba(255,255,255,0.04); font-size:0.8rem; }
        .calendar-view .week-roster-columns,
        .calendar-view .week-roster-item { display:grid; grid-template-columns:minmax(0,1fr) 40px 58px; gap:4px; align-items:center; padding:2px 6px; line-height:1.3; }
        .calendar-view .week-roster-columns { font-size:0.62rem; opacity:0.8; text-align:right; white-space:nowrap; }
        .calendar-view .week-roster-columns > :first-child { text-align:left; }
        .calendar-view .week-roster-item { border-radius:6px; }
        .calendar-view .week-roster-item > :first-child { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .calendar-view .week-roster-count { text-align:right; }
        .calendar-view .week-roster-item.unscheduled { background:rgba(239,68,68,0.28); font-weight:700; }
        .calendar-view .week-roster-count { opacity:0.8; white-space:nowrap; }
        .calendar-view .day-card h4 { font-size:1.25rem; line-height:1.2; white-space:nowrap; }
        @media (max-width: 1100px) { .calendar-view .schedule-with-roster { grid-template-columns: 1fr; } .calendar-view .week-roster { position:static; max-height:240px; } }
        .calendar-view { padding-top: 10px; padding-bottom: 14px; }
        .calendar-view > .row:first-child { margin-bottom: 8px !important; }
        .calendar-view > .panel { margin-bottom: 8px !important; padding: 10px !important; }
        .calendar-view .panel { padding: 10px !important; }
        .calendar-view .row { gap: 6px; }
        .calendar-view input,
        .calendar-view select,
        .calendar-view button { padding: 6px 8px; min-height: 32px; }
        .calendar-view .day-row { gap: 6px; min-width:0; overflow-x:auto; grid-template-columns:repeat(7, minmax(250px, 1fr)); }
        @media (max-width: 1100px) { .calendar-view .day-row { grid-template-columns:repeat(2, minmax(250px, 1fr)); } }
        @media (max-width: 700px) { .calendar-view .day-row { grid-template-columns:minmax(250px, 1fr); } }
        .calendar-view .day-card { padding: 4px !important; min-height: 0; }
        .calendar-view .calendar-controls-row { display:flex; align-items:center; gap:6px; flex-wrap:wrap; padding-bottom:4px; }
        .calendar-view .calendar-controls-row > * { flex:0 0 auto; }
        .calendar-view .shift { padding: 3px !important; margin-bottom: 2px; line-height: 1; font-size: 0.75rem; color: #000; overflow: hidden; }
        .calendar-view .shift strong { font-size: 0.9rem; }
        .calendar-view .shift .muted { color: inherit !important; }
        .calendar-view .calendar-shift-actions { gap: 2px; margin-top: 2px !important; flex-wrap: wrap; }
        .calendar-view .calendar-shift-actions button { padding: 1px 3px; min-height: 20px; font-size: 0.62rem; flex: 1 1 auto; min-width: 0; }
        .calendar-view h1 { margin: 0; font-size: 1.45rem; }
        .calendar-view h2 { margin-top: 0; margin-bottom: 6px; }
        .calendar-view h3 { margin-top: 0; margin-bottom: 6px; }
        .calendar-view .muted { line-height: 1.25; }
      </style>
      <div class="row" style="justify-content:space-between; align-items:flex-start; margin-bottom:16px;">
        <div>
          <h1>${isAgentView ? 'My calendar' : 'Calendar view'}</h1>
          <p class="muted">${isAgentView ? (isTeamLeadView ? 'Review the full published team schedule, request swaps, and mark absences.' : 'Review the full published team schedule and request swaps for your own shifts.') : 'Filter shifts by day, agent, or venue in a dedicated planning page.'}</p>
          ${canManageCalendar ? `<p id="calendar-sync-status" class="muted" style="margin:0;">${escapeHtml(getCalendarFeedSyncStatusText())}</p>` : ''}
        </div>
        <div class="row">
          ${isAgentView ? renderAgentNavigationLinks() : renderAdminNavigationLinks({ includeExport: true })}
          ${renderUserNavChip(currentUser)}
          <button id="logout-btn" class="secondary" type="button">Log out</button>
        </div>
      </div>

      ${isTeamLeadView ? `
        <div class="panel" style="margin-bottom:12px; padding:12px;">
          <h2 style="margin:0 0 8px;">Team members</h2>
          ${teamLeadTeamGroups.length > 0 ? `
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:10px;">
              ${teamLeadTeamGroups.map(({ team, members }) => `
                <div>
                  <div class="muted" style="font-weight:600; margin-bottom:4px;">${escapeHtml(team)} (${members.length})</div>
                  <div>${members.length > 0 ? members.map((agent) => escapeHtml(agent.name || 'Unnamed agent')).join(', ') : '<span class="muted">No members assigned.</span>'}</div>
                </div>
              `).join('')}
            </div>
          ` : '<div class="muted">No teams are assigned to your team lead account.</div>'}
        </div>
      ` : ''}

      ${canManageCalendar ? `
        <details class="panel" id="calendar-add-availability-panel" style="margin-bottom:12px; padding:10px 14px;" ${state.ui?.calendar?.addAvailabilityCollapsed ? '' : 'open'}>
          <summary style="cursor:pointer; display:flex; justify-content:space-between; align-items:center; user-select:none;">
            <div class="row" style="align-items:center; gap:8px;">
              <h3 style="margin:0; font-size:1.05rem;">Add availability or PTO</h3>
              <span class="muted" style="font-size:0.8rem;">Submit availability or PTO for an agent</span>
            </div>
            <span class="muted" style="font-size:0.8rem; font-weight:600;">Click to toggle</span>
          </summary>
          <form id="add-manual-pto-form" style="display:flex; flex-direction:column; gap:8px; margin-top:10px;">
            <div class="row" style="gap:8px; align-items:center; flex-wrap:wrap;">
              <select name="requestKind" required style="flex:1 1 170px;" aria-label="Request type">
                <option value="one-time-availability">One-time availability</option>
                <option value="repeating-availability">Repeating availability</option>
                <option value="vacation-time">Vacation time</option>
              </select>
              <select name="agentId" required style="flex:1 1 170px;" aria-label="Agent">
                <option value="">Select agent</option>
                ${agentsByName.map((agent) => `<option value="${agent.id}">${escapeHtml(agent.name)}</option>`).join('')}
              </select>
              <div id="admin-one-time-fields" class="row" style="margin:0; gap:8px; flex:2 1 360px;">
                <input name="oneTimeDate" type="date" aria-label="Date" style="flex:1 1 140px;" />
                <input name="oneTimeStart" type="time" aria-label="Start time" title="Start time" style="flex:0 0 115px;" />
                <input name="oneTimeEnd" type="time" aria-label="End time" title="End time" style="flex:0 0 115px;" />
              </div>
              <div id="admin-repeating-fields" class="row" style="display:none; margin:0; gap:8px; flex:3 1 450px;">
                <div role="group" aria-label="Days of the week" style="flex:1 1 240px;">
                  <span class="muted">Days of the week</span>
                  <div class="row" style="gap:8px; flex-wrap:wrap;">
                    ${days.map((day) => `<label class="row" style="gap:4px; white-space:nowrap;"><input type="checkbox" name="repeatingDays" value="${escapeHtml(day)}" /><span>${escapeHtml(day)}</span></label>`).join('')}
                  </div>
                </div>
                <label class="muted" style="display:inline-flex; align-items:center; gap:4px; font-size:0.8rem; margin:0;">From <input name="repeatingStartDate" type="date" style="flex:1 1 130px;" /></label>
                <label class="muted" style="display:inline-flex; align-items:center; gap:4px; font-size:0.8rem; margin:0;">To <input name="repeatingEndDate" type="date" style="flex:1 1 130px;" /></label>
                <input name="repeatingStartTime" type="time" aria-label="Start time" title="Start time" style="flex:0 0 115px;" />
                <input name="repeatingEndTime" type="time" aria-label="End time" title="End time" style="flex:0 0 115px;" />
              </div>
              <div id="admin-vacation-fields" class="row" style="display:none; margin:0; gap:8px; flex:2 1 360px;">
                <select name="vacationMode" aria-label="Vacation request type" style="flex:0 0 130px;">
                  <option value="single-date">Single date</option>
                  <option value="date-range">Date range</option>
                </select>
                <div id="admin-vacation-single-fields" class="row" style="margin:0; gap:8px; flex:1 1 auto;">
                  <input name="vacationSingleDate" type="date" aria-label="Date" style="flex:1 1 140px;" />
                  <input name="vacationSingleStart" type="time" value="09:00" aria-label="Start time" title="Start time" style="flex:0 0 115px;" />
                  <input name="vacationSingleEnd" type="time" value="17:00" aria-label="End time" title="End time" style="flex:0 0 115px;" />
                </div>
                <div id="admin-vacation-range-fields" class="row" style="display:none; margin:0; gap:8px; flex:1 1 auto;">
                  <label class="muted" style="display:inline-flex; align-items:center; gap:4px; font-size:0.8rem; margin:0;">From <input name="vacationRangeStartDate" type="date" style="flex:1 1 130px;" /></label>
                  <label class="muted" style="display:inline-flex; align-items:center; gap:4px; font-size:0.8rem; margin:0;">To <input name="vacationRangeEndDate" type="date" style="flex:1 1 130px;" /></label>
                </div>
              </div>
            </div>
            <div class="row" style="gap:8px; align-items:center; flex-wrap:wrap;">
              <input name="note" type="text" placeholder="Reason or note" required style="flex:2 1 240px;" />
              <label class="row" style="margin:0; gap:6px; align-items:center; white-space:nowrap; flex:0 0 auto; font-size:0.82rem; cursor:pointer;">
                <input name="sendNotification" type="checkbox" checked />
                <span>Notify agent by email</span>
              </label>
              <button type="submit" style="flex:0 0 auto;">Submit request</button>
            </div>
          </form>
        </details>` : ''}

      ${isAgentView ? `
        <div class="panel" style="margin-bottom:16px;">
          <h3>Swap a shift</h3>
          <div class="muted" style="margin-bottom:8px;">Swaps are limited to the active calendar week.</div>
          <form id="swap-form" class="stack">
            <div class="row" style="flex-wrap:wrap;">
              <select name="fromShiftId" required>
                <option value="">Select your shift</option>
                ${getWeekSwappableShiftsForAgent(viewAgent?.id, weekReference).map((shift) => `<option value="${shift.id}">${escapeHtml(getShiftSummary(shift))}</option>`).join('')}
              </select>
              <select name="toAgentId" required>
                <option value="">Swap with agent</option>
                ${state.agents.filter((agent) => agent.id !== viewAgent?.id && !isSwapRestrictedAgent(agent) && isAgentInDepartmentScope(agent, normalizeDepartment(viewAgent?.department))).map((agent) => `<option value="${agent.id}">${escapeHtml(agent.name)}</option>`).join('')}
              </select>
              <select name="toShiftId" required>
                <option value="">Select their shift</option>
                ${state.shifts.filter((shift) => Number(shift.agentId) !== Number(viewAgent?.id) && !isSwapRestrictedAgent(shift.agentId) && isPublishedShift(shift) && shiftIsInWeek(shift, getCalendarWeekDates(weekReference)) && isAgentInDepartmentScope(shift.agentId, normalizeDepartment(viewAgent?.department))).map((shift) => `<option value="${shift.id}">${escapeHtml(`${getAgent(shift.agentId)?.name || 'Unknown'} - ${getShiftSummary(shift)}`)}</option>`).join('')}
              </select>
            </div>
            <button type="submit">Request swap</button>
          </form>
        </div>` : ''}

      <div class="panel">
        <div style="margin:0 0 16px; padding:8px; border:1px solid rgba(255,255,255,0.12); border-radius:8px; background:rgba(255,255,255,0.04); overflow:hidden;">
          <div class="calendar-controls-row">
            <select id="calendar-agent-name-filter">
              <option value="" ${!calendarFilters.agentName ? 'selected' : ''}>All agent names</option>
              ${agentNameItems.map((name) => `<option value="${escapeHtml(name)}" ${String(calendarFilters.agentName || '') === String(name) ? 'selected' : ''}>${escapeHtml(name)}</option>`).join('')}
            </select>
            <input id="calendar-date-filter" type="date" value="${escapeHtml(calendarFilters.date)}" />
            <select id="calendar-team-filter">
              <option value="All" ${calendarFilters.team === 'All' ? 'selected' : ''}>All teams</option>
              ${teamItems.map((team) => `<option value="${escapeHtml(team)}" ${String(calendarFilters.team || 'All') === String(team) ? 'selected' : ''}>${escapeHtml(team)}</option>`).join('')}
            </select>
            <select id="calendar-role-filter">
              <option value="All" ${calendarFilters.role === 'All' ? 'selected' : ''}>All roles</option>
              ${roleItems.map((role) => `<option value="${escapeHtml(role)}" ${String(calendarFilters.role || 'All') === String(role) ? 'selected' : ''}>${escapeHtml(role)}</option>`).join('')}
            </select>
            <select id="calendar-location-filter">
              <option value="All" ${calendarFilters.location === 'All' ? 'selected' : ''}>All venues</option>
              ${locations.map((location) => `<option value="${location}" ${calendarFilters.location === location ? 'selected' : ''}>${escapeHtml(location)}</option>`).join('')}
            </select>
            <button id="calendar-filters-apply" type="button">Apply filters</button>
            <button id="calendar-filters-reset" class="secondary" type="button">Reset filters</button>
            <div class="row" style="gap:6px; align-items:center; margin-left:auto;">
              <strong style="white-space:nowrap;">Week of ${escapeHtml(weekLabel)}</strong>
              <button id="calendar-previous-week" class="secondary" type="button">Previous week</button>
              <button id="calendar-current-week" class="secondary" type="button">Current week</button>
              <button id="calendar-next-week" class="secondary" type="button">Next week</button>
              <input id="calendar-week-reference" type="date" value="${escapeHtml(weekReference)}" />
            </div>
          </div>
        </div>
        ${canManageCalendar ? `
          <div class="panel" style="margin:0 0 10px; padding:10px;">
            <h3>Create shift</h3>
            <form id="add-shift-form" class="stack">
              <div class="row" style="flex-wrap:wrap;">
                <select name="templateId" style="flex:1 1 220px;">
                  <option value="">Use template (optional)</option>
                  ${state.templates.filter((template) => isTemplateActive(template) && isDateEntryInDepartmentScope(template.department, getCurrentUserDepartmentScope())).map((template) => `<option value="${template.id}">${escapeHtml(template.name)} (${escapeHtml(formatTimeRange(template.start, template.end))})</option>`).join('')}
                </select>
                <select name="agentId" style="flex:1 1 180px;">
                  <option value="">Unassigned (optional)</option>
                  ${[...agentCatalog].sort((left, right) => String(left.name || '').localeCompare(String(right.name || ''), undefined, { sensitivity: 'base' })).map((agent) => `<option value="${agent.id}">${escapeHtml(agent.name)}</option>`).join('')}
                </select>
                <select name="location" required style="flex:1 1 160px;">
                  <option value="">Select location</option>
                  ${getAgentLocationCatalog().map((location) => `<option value="${escapeHtml(location)}">${escapeHtml(location)}</option>`).join('')}
                </select>
                <input name="start" type="time" value="08:00" required aria-label="Shift start time" />
                <input name="end" type="time" value="16:00" required aria-label="Shift end time" />
                <select name="role" style="flex:1 1 150px;">
                  <option value="">No role</option>
                  ${Array.from(new Set([...(getRoleLegendItems() || []), 'Booth Duty', 'Booth Duty (Form)', 'Booth Duty Back-up'])).filter((role) => role && !isInOfficeRole(role)).map((role) => `<option value="${escapeHtml(role)}">${escapeHtml(role)}</option>`).join('')}
                </select>
                <select name="venue" style="flex:1 1 150px;">
                  <option value="">No venue</option>
                  ${getLocationCatalogForScope().map((location) => `<option value="${location}">${escapeHtml(location)}</option>`).join('')}
                </select>
                <input name="date" type="date" value="${escapeHtml(calendarFilters.date || '')}" required aria-label="Shift date" />
                <button type="submit">Add shift</button>
              </div>
            </form>
          </div>` : ''}
        ${canManageCalendar ? `<div class="muted" style="margin-bottom:10px;">${copiedScheduleTemplate ? `Copied full schedule: ${copiedScheduleTemplate.length} shift${copiedScheduleTemplate.length === 1 ? '' : 's'}` : (copiedShiftTemplate ? `Copied: ${escapeHtml(getShiftSummary(copiedShiftTemplate))}` : 'Right-click a shift or use Copy full schedule, then click a destination day.')}</div>` : ''}
        <div class="row calendar-legend-row">
          <div class="row calendar-legend-group">
            <span class="holiday-calendar-marker" style="padding:5px 7px; border-radius:999px; background:#67E8F9; color:#083344; border:1px solid #22D3EE;">Holiday</span>
          </div>
          <div class="row calendar-legend-group">
            <span class="muted" style="font-weight:600;">Location:</span>
            ${getAgentLocationCatalog().map((location) => `
              <span class="chip" style="background:${getAgentLocationColor(location)}; color:${getReadableTextColor(getAgentLocationColor(location))}; border:1px solid rgba(255,255,255,0.75);">${escapeHtml(location)}</span>
            `).join('')}
          </div>
          <div class="row calendar-legend-group">
            <span class="muted" style="font-weight:600;">Role:</span>
            ${getRoleLegendItems().map((role) => `
              <span class="chip" style="background:${getRoleColor(role)}; color:${getReadableTextColor(getRoleColor(role))}; border:1px solid rgba(255,255,255,0.75);">${escapeHtml(role)}</span>
            `).join('')}
          </div>
          ${isAgentView ? '' : `<div class="muted calendar-weekly-cost"><strong>Weekly cost:</strong> $${weeklyCost.toFixed(2)}</div>`}
        </div>
        ${canManageCalendar ? `<div class="row" style="margin-bottom:10px; justify-content:space-between; align-items:center;"><div class="muted">Selected shifts: ${selectedShiftCount}</div><div class="row calendar-admin-bulk-actions"><button type="button" class="secondary" data-copy-full-schedule>Copy full schedule</button><button type="button" class="secondary" data-select-visible-shifts>Select all visible</button><button type="button" class="secondary" data-edit-selected-shifts ${selectedShiftCount === 0 ? 'disabled' : ''}>Edit selected</button><button type="button" class="secondary" data-clear-selected-shifts ${selectedShiftCount === 0 ? 'disabled' : ''}>Clear</button><button type="button" class="success" data-publish-selected-shifts ${selectedShiftCount === 0 ? 'disabled' : ''}>Publish selected</button><button type="button" class="secondary" data-unpublish-selected-shifts ${selectedShiftCount === 0 ? 'disabled' : ''}>Unpublish selected</button><button type="button" class="danger" data-remove-selected-shifts ${selectedShiftCount === 0 ? 'disabled' : ''}>Remove selected</button></div></div>` : ''}
        <div class="${canManageCalendar ? 'schedule-with-roster' : ''}">
        ${canManageCalendar ? weekRosterHtml : ''}
        <div class="day-row">
          ${days.map((day) => {
            const dayDate = String(weekDates[day]?.iso || '').slice(0, 10);
            const dayRequests = getAllAvailabilityRequests()
              .filter(isAvailabilityRequestActive)
              .filter((request) => isAgentInDepartmentScope(request?.agentId, getCurrentUserDepartmentScope()))
              .filter((request) => String(request?.unavailableDate || '').slice(0, 10) === dayDate);
            const hasDayRequests = dayRequests.length > 0;
            const daySummary = getScheduleDaySummary(sortedVisibleCalendarShifts.filter((shift) => shift.day === day));
            return `
            <div class="day-card" data-day="${day}" data-date="${escapeHtml(dayDate)}">
              <div class="row" style="margin-bottom:6px;">
                <div>
                  <div data-create-shift-date="${escapeHtml(dayDate)}" style="cursor:pointer;" title="Create a shift on this date">
                    <h4 style="margin:0;">${escapeHtml(getCalendarDayHeading(day, dayDate))}</h4>
                    <div class="muted" style="font-size:0.72rem; font-weight:600;">Summary: ${dayRequests.length} request${dayRequests.length === 1 ? '' : 's'}</div>
                    <div class="muted" style="font-size:0.72rem;">${daySummary.agentCount} agent${daySummary.agentCount === 1 ? '' : 's'}${isAgentView ? '' : ` | $${daySummary.cost.toFixed(2)}`}</div>
                    <div class="muted" style="font-size:0.72rem;">In Person/ TP: ${daySummary.inPersonCount} / WFH: ${daySummary.workFromHomeCount}</div>
                  </div>
                  ${hasDayRequests ? `<div data-view-day-availability-requests="${escapeHtml(dayDate)}" style="cursor:pointer;" title="View requests for this date"><span class="muted">View availability requests</span></div>` : ''}
                  ${renderHolidayCalendarMarkers(dayDate)}
                  ${getBlackoutDateMarker(weekDates[day]?.iso || '')}
                  ${canManageCalendar ? `<div style="margin-top:6px;"><button class="secondary" type="button" data-paste-shift-day="${day}" ${copiedShiftTemplate || copiedScheduleTemplate ? '' : 'disabled'}>Paste here</button></div>` : ''}
                  ${getAvailabilityCalendarMarkers(weekDates[day]?.iso || '')}
                </div>
              </div>
              ${canManageCalendar ? renderCalendarDayShiftSections(
                sortedVisibleCalendarShifts.filter((shift) => shift.day === day && isShiftAssignedToTeamLead(shift)),
                { canManageCalendar, isAgentView, canMarkAbsence, currentAgentId, showRoleLocation: true, showTimeRange: true }
              ) : ''}
              ${(() => {
                const allDayShifts = sortedVisibleCalendarShifts.filter((shift) => shift.day === day);
                const dayShifts = canManageCalendar ? allDayShifts.filter((shift) => !isShiftAssignedToTeamLead(shift)) : allDayShifts;
                if (dayShifts.length === 0) {
                  return allDayShifts.length === 0 ? '<div class="muted">No shifts.</div>' : '';
                }

                const shiftsByTeam = new Map();
                dayShifts.forEach((shift) => {
                  const teamKey = normalizeTeamLabel(getAgent(shift?.agentId)?.team || '') || 'No team';
                  const existing = shiftsByTeam.get(teamKey) || [];
                  existing.push(shift);
                  shiftsByTeam.set(teamKey, existing);
                });
                const sortedTeamGroups = Array.from(shiftsByTeam.entries()).sort(([leftTeam, leftShifts], [rightTeam, rightShifts]) => {
                  const priorityDiff = getAgentTeamSortPriority(leftShifts[0]?.agentId) - getAgentTeamSortPriority(rightShifts[0]?.agentId);
                  if (priorityDiff !== 0) return priorityDiff;
                  return leftTeam.localeCompare(rightTeam, undefined, { sensitivity: 'base' });
                });

                return sortedTeamGroups.map(([teamName, teamShifts]) => {
                const shiftsByTime = new Map();
                teamShifts.forEach((shift) => {
                  const timeKey = getShiftTimeRangeKey(shift);
                  const existing = shiftsByTime.get(timeKey) || [];
                  existing.push(shift);
                  shiftsByTime.set(timeKey, existing);
                });

                const teamHeading = `<div style="margin:10px 0 2px; padding-bottom:2px; border-bottom:1px solid rgba(255,255,255,0.2); font-weight:700; font-size:0.78rem; text-transform:uppercase; letter-spacing:0.04em;">${escapeHtml(teamName)}</div>`;
                return teamHeading + Array.from(shiftsByTime.entries()).map(([timeKey, timeGroupShifts]) => {
                  const [startTime, endTime] = String(timeKey).split('|');
                  const timeLabel = formatTimeRange(startTime, endTime);
                  const shiftsByRole = new Map();
                  const getRoleGroupLabel = (shift) => {
                    const normalizedRole = String(shift?.role || '').trim().toLowerCase();
                    if (normalizedRole.includes('in-person') || normalizedRole.includes('in person')) {
                      return 'In-person';
                    }
                    if (normalizedRole === 'wfh' || normalizedRole.includes('work from home')) {
                      return 'WFH';
                    }
                    return getShiftRoleLocationText(shift);
                  };

                  const getRoleGroupOrder = (roleLabel) => {
                    if (roleLabel === 'In-person') return 0;
                    if (roleLabel === 'WFH') return 1;
                    return 2;
                  };

                  timeGroupShifts.forEach((shift) => {
                    const roleKey = getRoleGroupLabel(shift);
                    const existing = shiftsByRole.get(roleKey) || [];
                    existing.push(shift);
                    shiftsByRole.set(roleKey, existing);
                  });

                  const sortedRoleGroups = Array.from(shiftsByRole.entries()).sort(([leftKey], [rightKey]) => {
                    const orderDiff = getRoleGroupOrder(leftKey) - getRoleGroupOrder(rightKey);
                    if (orderDiff !== 0) return orderDiff;
                    return String(leftKey).localeCompare(String(rightKey), undefined, { sensitivity: 'base' });
                  });

                  return `
                    <div class="chip" style="display:block; margin:8px 0 6px; background:#6B7280; color:#FFFFFF; border:1px solid rgba(255,255,255,0.24);">${escapeHtml(timeLabel)}</div>
                    ${sortedRoleGroups.map(([roleKey, roleShifts]) => {
                      const sortedRoleShifts = [...roleShifts].sort((leftShift, rightShift) => {
                        const leftName = String(getAgent(leftShift?.agentId)?.name || '');
                        const rightName = String(getAgent(rightShift?.agentId)?.name || '');
                        const nameDiff = leftName.localeCompare(rightName, undefined, { sensitivity: 'base' });
                        if (nameDiff !== 0) return nameDiff;
                        return Number(leftShift?.id || 0) - Number(rightShift?.id || 0);
                      });
                      return `
                      <div class="muted" style="font-weight:600; margin:4px 0 6px;">${escapeHtml(roleKey)}</div>
                      ${sortedRoleShifts.map((shift) => renderCalendarShiftCard(shift, {
                        canManageCalendar,
                        isAgentView,
                        canMarkAbsence,
                        currentAgentId,
                        showRoleLocation: false,
                        showTimeRange: false
                      })).join('')}
                    `;
                    }).join('')}
                  `;
                }).join('');
                }).join('');
              })()}
            </div>
          `;
          }).join('')}
        </div>
        </div>
        ${canManageCalendar ? `
          <div style="margin-top:16px; padding-top:14px; border-top:1px solid rgba(255,255,255,0.12);">
            <form id="published-schedule-export-form" class="row" style="margin:0; gap:8px; align-items:center; flex-wrap:wrap;">
              <span class="muted" style="font-weight:600;">Export published schedule:</span>
              <label class="muted" style="display:inline-flex; align-items:center; gap:6px;">From <input id="published-schedule-export-from" type="date" value="${escapeHtml(weekDates['Mon']?.iso || '')}" required /></label>
              <label class="muted" style="display:inline-flex; align-items:center; gap:6px;">To <input id="published-schedule-export-to" type="date" value="${escapeHtml(weekDates['Sun']?.iso || '')}" required /></label>
              <button type="submit" class="secondary">Export CSV</button>
            </form>
          </div>` : ''}
      </div>
    </div>
  `;

  bindEvents();
}

function renderProfilePage(currentUser) {
  const isAdminView = isAdminUser(currentUser);
  const isAgentView = isAgentLikeUser(currentUser);
  const isAbsenceManagerView = isTeamLeadUser(currentUser);
  if (isAdminAssistantUser(currentUser) || isAdminAssistantProfilesUser(currentUser)) {
    const assistantDepartment = normalizeDepartment(currentUser?.department);
    root.innerHTML = `
      <div class="app">
        <div class="row" style="justify-content:space-between; align-items:flex-start; margin-bottom:16px;">
          <div>
            <h1>Admin assistant profile</h1>
            <p class="muted">Update your own account details. Schedule and availability access is managed separately.</p>
          </div>
          <div class="row">
            ${renderAdminNavigationLinks()}
            ${renderUserNavChip(currentUser)}
            <button id="logout-btn" class="secondary" type="button">Log out</button>
          </div>
        </div>

        <div class="grid" style="margin-top:16px;">
          <div class="stack">
            <div class="panel">
              <div class="card">
                ${currentUser?.profilePhotoDataUrl ? `<div style="margin-bottom:10px;"><img src="${escapeHtml(currentUser.profilePhotoDataUrl)}" alt="Profile photo" style="width:84px; height:84px; border-radius:12px; object-fit:cover; border:1px solid rgba(255,255,255,0.35);" /></div>` : ''}
                <div><strong>Name:</strong> ${escapeHtml(currentUser?.name || currentUser?.username || 'Not set')}</div>
                <div><strong>Job title:</strong> ${escapeHtml(currentUser?.jobTitle || 'Admin assistant')}</div>
                <div><strong>Department:</strong> ${escapeHtml(assistantDepartment || 'Not set')}</div>
                <div><strong>Email:</strong> ${escapeHtml(currentUser?.email || 'Not set')}</div>
                <div><strong>Phone:</strong> ${escapeHtml(currentUser?.phone || 'Not set')}</div>
              </div>
            </div>

            <div class="panel">
              <h2>Profile photo</h2>
              <form id="upload-profile-photo-form" class="stack" style="margin-top:10px;">
                <input name="profilePhoto" type="file" accept="image/*" required />
                <div class="row" style="gap:8px;">
                  <button type="submit">Upload photo</button>
                  ${currentUser?.profilePhotoDataUrl ? '<button id="remove-profile-photo" type="button" class="danger">Remove photo</button>' : ''}
                </div>
              </form>
            </div>
          </div>

          <div class="stack">
            <div class="panel">
              <h2>Edit profile</h2>
              <form id="admin-assistant-update-profile-form" class="stack" style="margin-top:10px;">
                <input name="name" placeholder="Name" value="${escapeHtml(currentUser?.name || currentUser?.username || '')}" required />
                <input name="jobTitle" placeholder="Job title" value="${escapeHtml(currentUser?.jobTitle || 'Admin assistant')}" required />
                <select name="department">
                  <option value="" ${!assistantDepartment ? 'selected' : ''}>No department</option>
                  ${departmentOptions.map((department) => `<option value="${department}" ${assistantDepartment === department ? 'selected' : ''}>${escapeHtml(department)}</option>`).join('')}
                </select>
                <input name="email" type="email" placeholder="Email" value="${escapeHtml(currentUser?.email || '')}" required autocomplete="email" />
                <input name="phone" type="tel" placeholder="Phone" value="${escapeHtml(currentUser?.phone || '')}" required autocomplete="tel" />
                <button type="submit">Save profile</button>
              </form>
            </div>

            <div class="panel">
              <h2>Reset password</h2>
              <form id="admin-assistant-reset-password-form" class="stack" style="margin-top:10px;">
                <input name="currentPassword" type="password" placeholder="Current password" required autocomplete="current-password" />
                <input name="newPassword" type="password" placeholder="New password" required autocomplete="new-password" />
                <input name="confirmPassword" type="password" placeholder="Confirm new password" required autocomplete="new-password" />
                <button type="submit">Update password</button>
              </form>
            </div>
          </div>
        </div>
      </div>
    `;

    document.getElementById('admin-assistant-update-profile-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const formData = new FormData(event.currentTarget);
      const name = String(formData.get('name') || '').trim();
      const jobTitle = String(formData.get('jobTitle') || '').trim();
      const department = normalizeDepartment(formData.get('department'));
      const email = normalizeEmail(formData.get('email'));
      const phone = normalizePhone(formData.get('phone'));
      if (!name || !jobTitle || !email || !phone) {
        alert('All profile fields are required.');
        return;
      }
      const emailInUse = authUsers.some((user) => user.id !== currentUser.id && normalizeEmail(user.email) === email);
      if (emailInUse) {
        alert('That email address is already in use by another account.');
        return;
      }
      const profileUpdatedAt = getCurrentIsoTimestamp();
      authUsers = authUsers.map((user) => user.id === currentUser.id
        ? { ...user, name, jobTitle, department, email, phone, updatedAt: profileUpdatedAt, profileUpdatedAt }
        : user);
      if (!saveAuthUsers()) {
        alert('Unable to save profile changes right now. Please try again.');
        render();
        return;
      }
      alert('Profile updated successfully.');
      render();
    });

    document.getElementById('admin-assistant-reset-password-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const formData = new FormData(event.currentTarget);
      const currentPassword = String(formData.get('currentPassword') || '');
      const newPassword = String(formData.get('newPassword') || '');
      const confirmPassword = String(formData.get('confirmPassword') || '');
      if (currentPassword !== currentUser.password) {
        alert('Current password is incorrect.');
        return;
      }
      const passwordPolicyError = getNewPasswordPolicyError(newPassword);
      if (passwordPolicyError) {
        alert(passwordPolicyError);
        return;
      }
      if (newPassword !== confirmPassword) {
        alert('New password and confirmation do not match.');
        return;
      }
      authUsers = authUsers.map((user) => user.id === currentUser.id
        ? { ...user, password: newPassword, passwordUpdatedAt: getCurrentIsoTimestamp() }
        : user);
      saveAuthUsers();
      alert('Password updated successfully.');
      render();
    });

    bindProfilePhotoHandlers();
    document.getElementById('logout-btn')?.addEventListener('click', () => {
      clearSession();
      render();
    });
    return;
  }
  if (isAdminView) {
    const currentManagedTeams = getManagedTeamsForUser(currentUser);
    const isBoxOfficeScopedAdmin = getCurrentUserDepartmentScope() === 'Box Office';
    const adminUsers = authUsers
      .filter((user) => isAdminUser(user) || isAdminAssistantUser(user) || isAdminAssistantProfilesUser(user))
      .sort((left, right) => String(left.name || left.username || '').localeCompare(String(right.name || right.username || ''), undefined, { sensitivity: 'base' }));

    root.innerHTML = `
      <div class="app">
        <div class="row" style="justify-content:space-between; align-items:flex-start; margin-bottom:16px;">
          <div>
            <h1>Admin profile</h1>
            <p class="muted">Review your admin account details.</p>
          </div>
          <div class="row">
            ${renderAdminNavigationLinks({ includeExport: true })}
            ${renderUserNavChip(currentUser)}
            <button id="logout-btn" class="secondary" type="button">Log out</button>
          </div>
        </div>

        ${adminProfileNotice ? `
          <div class="card" style="margin-bottom:12px; border-color:${adminProfileNotice.type === 'success' ? '#7AACAF' : '#AB5C57'};">
            <div>${escapeHtml(adminProfileNotice.text || '')}</div>
          </div>` : ''}

        <div class="grid" style="margin-top:16px;">
          <div class="stack">
            <div class="panel">
              <div class="card" style="margin-bottom:10px;">
                ${currentUser?.profilePhotoDataUrl ? `<div style="margin-bottom:10px;"><img src="${escapeHtml(currentUser.profilePhotoDataUrl)}" alt="Profile photo" style="width:84px; height:84px; border-radius:12px; object-fit:cover; border:1px solid rgba(255,255,255,0.35);" /></div>` : ''}
                <div><strong>Name:</strong> ${escapeHtml(currentUser?.name || currentUser?.username || 'Not set')}</div>
                <div><strong>Job title:</strong> ${escapeHtml(currentUser?.jobTitle || 'Scheduling Administrator')}</div>
                <div><strong>Department:</strong> ${escapeHtml(currentUser?.department || 'Not set')}</div>
                <div><strong>Email:</strong> ${escapeHtml(currentUser?.email || 'Not set')}</div>
                <div><strong>Phone:</strong> ${escapeHtml(currentUser?.phone || 'Not set')}</div>
                <div><strong>Managed teams:</strong> ${escapeHtml(currentManagedTeams.length > 0 ? currentManagedTeams.join(', ') : 'None')}</div>
              </div>
            </div>

            <div class="panel">
              <h2>Profile photo</h2>
              <p class="muted">Upload a JPG, PNG, GIF, or WEBP image up to 8 MB.</p>
              <form id="upload-profile-photo-form" class="stack" style="margin-top:10px;">
                <input name="profilePhoto" type="file" accept="image/*" required />
                <div class="row" style="gap:8px;">
                  <button type="submit">Upload photo</button>
                  ${currentUser?.profilePhotoDataUrl ? '<button id="remove-profile-photo" type="button" class="danger">Remove photo</button>' : ''}
                </div>
              </form>
            </div>
          </div>

          <div class="stack">
            <div class="panel">
              <h2>Edit profile</h2>
              <form id="admin-update-profile-form" class="stack" style="margin-top:10px;">
                <input name="name" placeholder="Name" value="${escapeHtml(currentUser?.name || currentUser?.username || '')}" required />
                <input name="jobTitle" placeholder="Job title" value="${escapeHtml(currentUser?.jobTitle || 'Scheduling Administrator')}" required />
                <select name="department">
                  <option value="" ${!currentUser?.department ? 'selected' : ''}>No department</option>
                  ${departmentOptions.map((department) => `<option value="${department}" ${currentUser?.department === department ? 'selected' : ''}>${escapeHtml(department)}</option>`).join('')}
                </select>
                <input name="email" type="email" placeholder="Email" value="${escapeHtml(currentUser?.email || '')}" required autocomplete="email" />
                <input name="phone" type="tel" placeholder="Phone" value="${escapeHtml(currentUser?.phone || '')}" required autocomplete="tel" />
                <label class="stack" style="gap:4px;">
                  <span class="muted">Managed teams</span>
                  <select name="managedTeams" multiple size="${Math.min(teamOptions.length, 4)}" style="min-height:90px;">
                    ${teamOptions.map((team) => `<option value="${escapeHtml(team)}" ${currentManagedTeams.includes(team) ? 'selected' : ''}>${escapeHtml(team)}</option>`).join('')}
                  </select>
                </label>
                <button type="submit">Save profile</button>
              </form>
            </div>
          </div>
        </div>

        <div class="grid" style="margin-top:16px; grid-template-columns:1fr;">
          <div class="stack">
            <div class="panel" style="display:none;">
              <h2>Managers</h2>
              <p class="muted">Add additional manager accounts so multiple admins can access the site.</p>
              ${adminManagerNotice ? `
                <div class="card" style="margin-bottom:12px; border-color:${adminManagerNotice.type === 'success' ? '#7AACAF' : '#AB5C57'};">
                  <div>${escapeHtml(adminManagerNotice.text || '')}</div>
                  ${adminManagerNotice.resetLink ? `<div style="margin-top:8px;"><a href="${escapeHtml(adminManagerNotice.resetLink)}" style="color:#17383B;">Open reset link</a></div>` : ''}
                </div>` : ''}
              <details class="card" style="margin-top:10px; padding:12px;">
                <summary style="cursor:pointer; font-weight:600;">Add new manager</summary>
                <form id="add-admin-form" class="stack" style="margin-top:10px;">
                  <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
                    <input name="name" placeholder="Manager name" required />
                    <input name="jobTitle" placeholder="Job title" value="Scheduling Manager" required />
                  </div>
                  <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
                    <select name="department">
                      <option value="">No department</option>
                      ${departmentOptions.map((department) => `<option value="${department}">${escapeHtml(department)}</option>`).join('')}
                    </select>
                    <select name="accessRole" required>
                      <option value="${userRoles.admin}">Admin (full access)</option>
                      <option value="${userRoles.adminAssistant}">Admin assistant (schedule and availability)</option>
                      <option value="${userRoles.adminAssistantProfiles}">Admin assistant + agent profiles</option>
                    </select>
                  </div>
                  <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
                    <input name="email" type="email" placeholder="Email (optional)" autocomplete="email" />
                    <input name="phone" type="tel" placeholder="Phone (optional)" autocomplete="tel" />
                  </div>
                  <label class="stack" style="gap:4px;">
                    <span class="muted">Managed teams</span>
                    <select name="managedTeams" multiple size="${Math.min(teamOptions.length, 4)}" style="min-height:90px;">
                      ${teamOptions.map((team) => `<option value="${escapeHtml(team)}">${escapeHtml(team)}</option>`).join('')}
                    </select>
                  </label>
                  <button type="submit">Add manager</button>
                </form>
              </details>
              <div class="request-list" style="margin-top:12px; grid-template-columns:repeat(auto-fit, minmax(320px, 1fr));">
                ${adminUsers.map((adminUser) => {
                  const isManagerCardCollapsed = Boolean(state.ui.collapsedManagerCards?.[adminUser.id]);
                  return `
                  <div class="card">
                    <form class="stack" data-update-admin-form="${adminUser.id}">
                      <div class="row" style="justify-content:space-between; align-items:flex-start; gap:8px;">
                        <strong>${escapeHtml(adminUser.name || adminUser.username || 'Manager')}</strong>
                        <div class="row" style="gap:8px; align-items:center;">
                          <div class="muted">Status: ${escapeHtml(adminUser.isActive === false ? 'Inactive' : 'Active')} â€¢ Access: ${escapeHtml(getUserRoleLabel(adminUser.role))}</div>
                          <button type="button" class="secondary" data-toggle-manager-card="${adminUser.id}" title="${isManagerCardCollapsed ? 'Expand' : 'Collapse'}" aria-label="${isManagerCardCollapsed ? 'Expand' : 'Collapse'}">${isManagerCardCollapsed ? '\u25B6' : '\u25BC'}</button>
                        </div>
                      </div>
                      <div data-manager-card-body="${adminUser.id}" class="stack" style="${isManagerCardCollapsed ? 'display:none;' : ''}">
                      <div class="row" style="gap:8px; flex-wrap:wrap;">
                        <input name="name" value="${escapeHtml(adminUser.name || '')}" placeholder="Manager name" required />
                        <input name="jobTitle" value="${escapeHtml(adminUser.jobTitle || 'Scheduling Manager')}" placeholder="Job title" required />
                        <select name="department">
                          <option value="" ${!adminUser.department ? 'selected' : ''}>No department</option>
                          ${departmentOptions.map((department) => `<option value="${department}" ${adminUser.department === department ? 'selected' : ''}>${escapeHtml(department)}</option>`).join('')}
                        </select>
                      </div>
                      <div class="row" style="gap:8px; flex-wrap:wrap;">
                        <input name="email" type="email" value="${escapeHtml(adminUser.email || '')}" placeholder="Email (optional)" autocomplete="email" />
                        <input name="phone" type="tel" value="${escapeHtml(adminUser.phone || '')}" placeholder="Phone (optional)" autocomplete="tel" />
                      </div>
                      <div class="row" style="gap:8px; flex-wrap:wrap;">
                        <select name="accessRole" required>
                          <option value="${userRoles.admin}" ${isAdminUser(adminUser) ? 'selected' : ''}>Admin (full access)</option>
                          <option value="${userRoles.adminAssistant}" ${isAdminAssistantUser(adminUser) ? 'selected' : ''}>Admin assistant (schedule and availability)</option>
                          <option value="${userRoles.adminAssistantProfiles}" ${isAdminAssistantProfilesUser(adminUser) ? 'selected' : ''}>Admin assistant + agent profiles</option>
                        </select>
                      </div>
                      <label class="stack" style="gap:4px;">
                        <span class="muted">Managed teams</span>
                        <select name="managedTeams" multiple size="${Math.min(teamOptions.length, 4)}" style="min-height:90px;">
                          ${teamOptions.map((team) => `<option value="${escapeHtml(team)}" ${getManagedTeamsForUser(adminUser).includes(team) ? 'selected' : ''}>${escapeHtml(team)}</option>`).join('')}
                        </select>
                      </label>
                      <div class="row" style="gap:8px; flex-wrap:wrap; justify-content:flex-end;">
                        <button type="submit" class="secondary">Save manager</button>
                        <button type="button" class="secondary" data-resend-admin-invite="${adminUser.id}">Resend invite</button>
                        ${isBoxOfficeScopedAdmin && normalizeDepartment(adminUser.department) === 'Audience Services' ? '' : `<button type="button" class="secondary" data-toggle-admin-active="${adminUser.id}">${adminUser.isActive === false ? 'Reactivate' : 'Deactivate'}</button>`}
                        ${isBoxOfficeScopedAdmin ? '' : `<button type="button" class="danger" data-remove-admin="${adminUser.id}">Remove</button>`}
                      </div>
                      </div>
                    </form>
                  </div>
                `;
                }).join('')}
              </div>
            </div>

            <div class="panel">
              <h2>Reset password</h2>
              <form id="admin-reset-password-form" class="stack" style="margin-top:10px;">
                <input name="currentPassword" type="password" placeholder="Current password" required autocomplete="current-password" />
                <input name="newPassword" type="password" placeholder="New password" required autocomplete="new-password" />
                <input name="confirmPassword" type="password" placeholder="Confirm new password" required autocomplete="new-password" />
                <button type="submit">Update password</button>
              </form>
            </div>

            <div class="panel">
              <h2>Invite login URL</h2>
              <p class="muted">Set the exact public URL agents should open for sign in (example: https://your-app.example.com/index.html).</p>
              <form id="admin-app-login-url-form" class="stack" style="margin-top:10px;">
                <input name="appLoginUrl" type="url" placeholder="https://your-app.example.com/index.html" value="${escapeHtml(loadConfiguredAppLoginUrl() || getAppLoginUrl())}" />
                <div class="row">
                  <button type="submit">Save invite login URL</button>
                  <button type="button" id="clear-app-login-url" class="secondary">Use current page URL</button>
                </div>
                <div class="muted">Current invite login URL: ${escapeHtml(loadConfiguredAppLoginUrl() || getAppLoginUrl())}</div>
              </form>
            </div>

          </div>
        </div>
      </div>
    `;

    document.getElementById('admin-update-profile-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const activeUser = getCurrentUser();
      if (!activeUser) return;

      const formData = new FormData(event.currentTarget);
      const name = formData.get('name')?.toString().trim() || '';
      const jobTitle = formData.get('jobTitle')?.toString().trim() || '';
      const department = normalizeDepartment(formData.get('department'));
      const email = normalizeEmail(formData.get('email'));
      const phone = normalizePhone(formData.get('phone'));
      const managedTeams = normalizeManagedTeams(formData.getAll('managedTeams'));

      if (!name || !jobTitle || !email || !phone) {
        alert('All profile fields are required.');
        return;
      }

      const emailInUse = authUsers.some((user) => user.id !== activeUser.id && normalizeEmail(user.email) === email);
      if (emailInUse) {
        alert('That email address is already in use by another account.');
        return;
      }

      const profileUpdatedAt = getCurrentIsoTimestamp();
      authUsers = authUsers.map((user) => user.id === activeUser.id
        ? {
            ...user,
            name,
            jobTitle,
            department,
            email,
            phone,
            managedTeams,
            updatedAt: profileUpdatedAt,
            profileUpdatedAt
          }
        : user);
      const didSaveAuthUsers = saveAuthUsers();
      let didSaveState = true;
      if (Number.isFinite(Number(activeUser.agentId))) {
        state.agents = state.agents.map((agent) => Number(agent.id) === Number(activeUser.agentId)
          ? { ...agent, email, updatedAt: profileUpdatedAt, profileUpdatedAt }
          : agent);
        didSaveState = saveState();
      }
      if (!didSaveAuthUsers || !didSaveState) {
        adminProfileNotice = {
          type: 'error',
          text: 'Unable to save admin profile changes right now. Please check browser storage settings and try again.'
        };
        render();
        return;
      }
      adminProfileNotice = {
        type: 'success',
        text: 'Admin profile updated successfully.'
      };
      render();
    });

    document.getElementById('add-admin-form')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const formData = new FormData(event.currentTarget);
      const name = formData.get('name')?.toString().trim() || '';
      const jobTitle = formData.get('jobTitle')?.toString().trim() || '';
      const department = normalizeDepartment(formData.get('department'));
      const email = normalizeEmail(formData.get('email'));
      const phone = normalizePhone(formData.get('phone'));
      const accessRole = normalizeUserRole(formData.get('accessRole'));
      const managedTeams = normalizeManagedTeams(formData.getAll('managedTeams'));

      if (!name || !jobTitle) {
        alert('Manager name and job title are required.');
        return;
      }

      if (email) {
        const emailInUse = authUsers.some((user) => normalizeEmail(user.email) === email);
        if (emailInUse) {
          alert('That email address is already in use by another account.');
          return;
        }
      }

      const nextAdminUser = withRequiredEmail({
        id: createId(),
        username: createUniqueAccountUsername(email, 'manager'),
        name,
        jobTitle,
        department,
        email,
        phone,
        managedTeams,
        password: createTemporaryPassword(),
        createdAt: getCurrentIsoTimestamp(),
        updatedAt: getCurrentIsoTimestamp(),
        profileUpdatedAt: getCurrentIsoTimestamp(),
        role: accessRole
      });
      authUsers.push(nextAdminUser);
      const didSaveAuthUsers = saveAuthUsers();
      const didSaveRemote = didSaveAuthUsers ? await saveAuthUsersToBackend() : false;
      if (!didSaveAuthUsers || !didSaveRemote) {
        adminManagerNotice = {
          type: 'error',
          text: 'Unable to save the manager account to the shared backend. Please try again before leaving this page.',
          resetLink: ''
        };
        render();
        return;
      }
      const inviteResult = sendAdminInviteEmail(nextAdminUser);
      const outboxCount = loadEmailOutbox().length;
      if (!email) {
        adminManagerNotice = {
          type: 'success',
          text: 'Manager added. No email on file yet, so no invite was sent \u2014 add an email later and use Resend invite to send sign-in details.',
          resetLink: ''
        };
      } else if (isEmailQueuedWithoutWebhookDelivery(inviteResult?.deliveryStatus)) {
        adminManagerNotice = {
          type: 'success',
          text: 'Manager added. Invite was queued in Email outbox because outgoing email or webhook delivery is disabled. Configure Admin options > Email delivery to send real emails.',
          resetLink: inviteResult.resetLink
        };
      } else {
        adminManagerNotice = {
          type: 'success',
          text: `Manager added. Invite email queued for delivery. Email outbox now has ${outboxCount} message${outboxCount === 1 ? '' : 's'}.`,
          resetLink: ''
        };
      }
      render();
    });

    document.querySelectorAll('[data-update-admin-form]').forEach((form) => {
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const adminId = Number(form.getAttribute('data-update-admin-form'));
        const adminUser = authUsers.find((user) => (isAdminUser(user) || isAdminAssistantUser(user) || isAdminAssistantProfilesUser(user)) && Number(user.id) === adminId);
        if (!adminUser) return;

        const formData = new FormData(form);
        const name = formData.get('name')?.toString().trim() || '';
        const jobTitle = formData.get('jobTitle')?.toString().trim() || '';
        const department = normalizeDepartment(formData.get('department'));
        const email = normalizeEmail(formData.get('email'));
        const phone = normalizePhone(formData.get('phone'));
        const accessRole = normalizeUserRole(formData.get('accessRole'));
        const managedTeams = normalizeManagedTeams(formData.getAll('managedTeams'));

        if (!name || !jobTitle) {
          alert('Manager name and job title are required.');
          return;
        }

        if (email) {
          const emailInUse = authUsers.some((user) => user.id !== adminId && normalizeEmail(user.email) === email);
          if (emailInUse) {
            alert('That email address is already in use by another account.');
            return;
          }
        }

        const demotingLastActiveAdmin = isAdminUser(adminUser)
          && accessRole !== userRoles.admin
          && adminUser.isActive !== false
          && getActiveAdminCount() <= 1;
        if (demotingLastActiveAdmin) {
          alert('You cannot change the last active admin to a non-admin role.');
          return;
        }

        authUsers = authUsers.map((user) => user.id === adminId
          ? {
              ...user,
              name,
              jobTitle,
              department,
              email,
              phone,
              managedTeams,
              role: accessRole,
              updatedAt: getCurrentIsoTimestamp(),
              profileUpdatedAt: getCurrentIsoTimestamp()
            }
          : user);
        const didSaveAuthUsers = saveAuthUsers();
        const didSaveRemote = didSaveAuthUsers ? await saveAuthUsersToBackend() : false;
        if (!didSaveAuthUsers || !didSaveRemote) {
          adminManagerNotice = {
            type: 'error',
            text: 'Unable to save manager details to the shared backend. Please try again before leaving this page.',
            resetLink: ''
          };
          render();
          return;
        }
        adminManagerNotice = {
          type: 'success',
          text: 'Manager details updated successfully.',
          resetLink: ''
        };
        render();
      });
    });

    document.getElementById('admin-reset-password-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const activeUser = getCurrentUser();
      if (!activeUser) return;

      const formData = new FormData(event.currentTarget);
      const currentPassword = formData.get('currentPassword')?.toString() || '';
      const newPassword = formData.get('newPassword')?.toString() || '';
      const confirmPassword = formData.get('confirmPassword')?.toString() || '';

      if (currentPassword !== activeUser.password) {
        alert('Current password is incorrect.');
        return;
      }
      const passwordPolicyError = getNewPasswordPolicyError(newPassword);
      if (passwordPolicyError) {
        alert(passwordPolicyError);
        return;
      }
      if (newPassword !== confirmPassword) {
        alert('New password and confirmation do not match.');
        return;
      }

      authUsers = authUsers.map((user) => user.id === activeUser.id
        ? { ...user, password: newPassword, passwordUpdatedAt: getCurrentIsoTimestamp() }
        : user);
      saveAuthUsers();
      alert('Admin password updated successfully.');
      render();
    });

    document.querySelectorAll('[data-toggle-manager-card]').forEach((button) => {
      button.addEventListener('click', () => {
        const managerId = String(button.getAttribute('data-toggle-manager-card') || '').trim();
        if (!managerId) return;
        const collapsedManagerCards = { ...(state.ui.collapsedManagerCards || {}) };
        const isCollapsed = Boolean(collapsedManagerCards[managerId]);
        collapsedManagerCards[managerId] = !isCollapsed;
        state.ui.collapsedManagerCards = collapsedManagerCards;
        saveUiState();
        const cardBody = document.querySelector(`[data-manager-card-body="${managerId}"]`);
        if (cardBody) {
          cardBody.style.display = isCollapsed ? 'none' : '';
        }
        button.textContent = isCollapsed ? '\u25BC' : '\u25B6';
        button.title = isCollapsed ? 'Collapse' : 'Expand';
        button.setAttribute('aria-label', isCollapsed ? 'Collapse' : 'Expand');
      });
    });

    document.querySelectorAll('[data-resend-admin-invite]').forEach((button) => {
      button.addEventListener('click', () => {
        const adminId = Number(button.getAttribute('data-resend-admin-invite'));
        const adminUser = authUsers.find((user) => (isAdminUser(user) || isAdminAssistantUser(user) || isAdminAssistantProfilesUser(user)) && Number(user.id) === adminId);
        if (!adminUser?.email) {
          alert('This manager needs a valid email before sending an invite.');
          return;
        }
        const inviteResult = sendAdminInviteEmail(adminUser);
        const outboxCount = loadEmailOutbox().length;
        if (isEmailQueuedWithoutWebhookDelivery(inviteResult?.deliveryStatus)) {
          adminManagerNotice = {
            type: 'success',
            text: 'Invite was queued in Email outbox because outgoing email or webhook delivery is disabled. Configure Admin options > Email delivery to send real emails.',
            resetLink: inviteResult.resetLink
          };
        } else {
          adminManagerNotice = {
            type: 'success',
            text: `Manager invite email queued for delivery. Email outbox now has ${outboxCount} message${outboxCount === 1 ? '' : 's'}.`,
            resetLink: ''
          };
        }
        render();
      });
    });

    document.querySelectorAll('[data-toggle-admin-active]').forEach((button) => {
      button.addEventListener('click', () => {
        const adminId = Number(button.getAttribute('data-toggle-admin-active'));
        const activeUser = getCurrentUser();
        const adminUser = authUsers.find((user) => (isAdminUser(user) || isAdminAssistantUser(user) || isAdminAssistantProfilesUser(user)) && Number(user.id) === adminId);
        if (!adminUser) return;
        if (getCurrentUserDepartmentScope() === 'Box Office' && normalizeDepartment(adminUser.department) === 'Audience Services') {
          alert('Box Office admin accounts cannot deactivate Audience Services managers.');
          return;
        }
        const isDeactivating = adminUser.isActive !== false;
        if (isDeactivating && isAdminUser(adminUser) && getActiveAdminCount() <= 1) {
          alert('You cannot deactivate the last active admin account.');
          return;
        }
        const actionLabel = isDeactivating ? 'deactivate' : 'reactivate';
        const shouldProceed = confirm(`Are you sure you want to ${actionLabel} ${adminUser.name || adminUser.username || 'this manager'}?`);
        if (!shouldProceed) return;
        authUsers = authUsers.map((user) => user.id === adminId
          ? { ...user, isActive: !isDeactivating }
          : user);
        const didSaveAuthUsers = saveAuthUsers();
        if (!didSaveAuthUsers) {
          adminManagerNotice = {
            type: 'error',
            text: 'Unable to save manager status right now. Please check browser storage settings and try again.',
            resetLink: ''
          };
          syncFromStorage();
          render();
          return;
        }
        if (activeUser?.id === adminId && isDeactivating) {
          clearSession();
          alert('Your manager account was deactivated.');
          render();
          return;
        }
        adminManagerNotice = {
          type: 'success',
          text: `Manager account ${isDeactivating ? 'deactivated' : 'reactivated'}.`,
          resetLink: ''
        };
        render();
      });
    });

    document.querySelectorAll('[data-remove-admin]').forEach((button) => {
      button.addEventListener('click', () => {
        const adminId = Number(button.getAttribute('data-remove-admin'));
        const activeUser = getCurrentUser();
        const adminUser = authUsers.find((user) => (isAdminUser(user) || isAdminAssistantUser(user) || isAdminAssistantProfilesUser(user)) && Number(user.id) === adminId);
        if (!adminUser) return;
        if (getCurrentUserDepartmentScope() === 'Box Office') {
          alert('Box Office admin accounts cannot remove other managers.');
          return;
        }
        if (activeUser?.id === adminId) {
          alert('You cannot remove the manager account you are currently signed in with.');
          return;
        }
        const activeAdminCount = getActiveAdminCount();
        if (isAdminUser(adminUser) && adminUser.isActive !== false && activeAdminCount <= 1) {
          alert('You cannot remove the last active admin account.');
          return;
        }
        const shouldRemove = confirm(`Remove manager ${adminUser.name || adminUser.username || 'this account'}?`);
        if (!shouldRemove) return;
        authUsers = authUsers.filter((user) => Number(user.id) !== adminId);
        const didSaveAuthUsers = saveAuthUsers();
        if (!didSaveAuthUsers) {
          adminManagerNotice = {
            type: 'error',
            text: 'Unable to remove manager right now. Please check browser storage settings and try again.',
            resetLink: ''
          };
          syncFromStorage();
          render();
          return;
        }
        adminManagerNotice = {
          type: 'success',
          text: 'Manager account removed.',
          resetLink: ''
        };
        render();
      });
    });

    document.getElementById('admin-app-login-url-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const formData = new FormData(event.currentTarget);
      const configuredLoginUrl = normalizeAppLoginUrl(formData.get('appLoginUrl'));
      if (!configuredLoginUrl) {
        alert('Enter a valid absolute URL (example: https://your-app.example.com/index.html).');
        return;
      }
      safeSetLocalStorage(appLoginUrlKey, configuredLoginUrl);
      adminProfileNotice = {
        type: 'success',
        text: `Invite login URL saved: ${configuredLoginUrl}`
      };
      render();
    });

    document.getElementById('clear-app-login-url')?.addEventListener('click', () => {
      localStorage.removeItem(appLoginUrlKey);
      if (backendApiBase && !isApplyingRemoteSnapshot) {
        void pushLocalSnapshotToBackend();
      }
      adminProfileNotice = {
        type: 'success',
        text: `Invite login URL reset to current page URL: ${getAppLoginUrl()}`
      };
      render();
    });

    bindProfilePhotoHandlers();

    document.getElementById('logout-btn')?.addEventListener('click', () => {
      clearSession();
      render();
    });
    return;
  }

  if (isAbsenceManagerView && !isAgentView) {
    root.innerHTML = `
      <div class="app">
        <div class="row" style="justify-content:space-between; align-items:flex-start; margin-bottom:16px;">
          <div>
            <h1>My profile</h1>
            <p class="muted">Update your account details and password.</p>
          </div>
          <div class="row">
            ${renderAbsenceManagerNavigationLinks()}
            ${renderUserNavChip(currentUser)}
            <button id="logout-btn" class="secondary" type="button">Log out</button>
          </div>
        </div>

        <div class="grid" style="margin-top:16px; grid-template-columns:1fr;">
          <div class="stack">
            <div class="panel">
              <div class="card" style="margin-bottom:10px;">
                ${currentUser?.profilePhotoDataUrl ? `<div style="margin-bottom:10px;"><img src="${escapeHtml(currentUser.profilePhotoDataUrl)}" alt="Profile photo" style="width:84px; height:84px; border-radius:12px; object-fit:cover; border:1px solid rgba(255,255,255,0.35);" /></div>` : ''}
                <div><strong>Name:</strong> ${escapeHtml(currentUser?.name || currentUser?.username || 'Not set')}</div>
                <div><strong>Job title:</strong> ${escapeHtml(currentUser?.jobTitle || 'Team Lead')}</div>
                <div><strong>Email:</strong> ${escapeHtml(currentUser?.email || 'Not set')}</div>
                <div><strong>Phone:</strong> ${escapeHtml(currentUser?.phone || 'Not set')}</div>
              </div>
            </div>

            <div class="panel">
              <h2>Profile photo</h2>
              <p class="muted">Upload a JPG, PNG, GIF, or WEBP image up to 8 MB.</p>
              <form id="upload-profile-photo-form" class="stack" style="margin-top:10px;">
                <input name="profilePhoto" type="file" accept="image/*" required />
                <div class="row" style="gap:8px;">
                  <button type="submit">Upload photo</button>
                  ${currentUser?.profilePhotoDataUrl ? '<button id="remove-profile-photo" type="button" class="danger">Remove photo</button>' : ''}
                </div>
              </form>
            </div>

            <div class="panel">
              <h2>Edit profile</h2>
              <form id="admin-update-profile-form" class="stack" style="margin-top:10px;">
                <input name="name" placeholder="Name" value="${escapeHtml(currentUser?.name || currentUser?.username || '')}" required />
                <input name="jobTitle" placeholder="Job title" value="${escapeHtml(currentUser?.jobTitle || 'Team Lead')}" required />
                <input name="email" type="email" placeholder="Email" value="${escapeHtml(currentUser?.email || '')}" required autocomplete="email" />
                <input name="phone" type="tel" placeholder="Phone" value="${escapeHtml(currentUser?.phone || '')}" required autocomplete="tel" />
                <button type="submit">Save profile</button>
              </form>
            </div>

            <div class="panel">
              <h2>Reset password</h2>
              <form id="admin-reset-password-form" class="stack" style="margin-top:10px;">
                <input name="currentPassword" type="password" placeholder="Current password" required autocomplete="current-password" />
                <input name="newPassword" type="password" placeholder="New password" required autocomplete="new-password" />
                <input name="confirmPassword" type="password" placeholder="Confirm new password" required autocomplete="new-password" />
                <button type="submit">Update password</button>
              </form>
            </div>
          </div>
        </div>
      </div>
    `;

    document.getElementById('admin-update-profile-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const activeUser = getCurrentUser();
      if (!activeUser) return;

      const formData = new FormData(event.currentTarget);
      const name = formData.get('name')?.toString().trim() || '';
      const jobTitle = formData.get('jobTitle')?.toString().trim() || '';
      const email = normalizeEmail(formData.get('email'));
      const phone = normalizePhone(formData.get('phone'));

      if (!name || !jobTitle || !email || !phone) {
        alert('All profile fields are required.');
        return;
      }

      const emailInUse = authUsers.some((user) => user.id !== activeUser.id && normalizeEmail(user.email) === email);
      if (emailInUse) {
        alert('That email address is already in use by another account.');
        return;
      }

      const profileUpdatedAt = getCurrentIsoTimestamp();
      authUsers = authUsers.map((user) => user.id === activeUser.id
        ? {
            ...user,
            name,
            jobTitle,
            email,
            phone,
            updatedAt: profileUpdatedAt,
            profileUpdatedAt
          }
        : user);
      const didSaveAuthUsers = saveAuthUsers();
      let didSaveState = true;
      if (Number.isFinite(Number(activeUser.agentId))) {
        state.agents = state.agents.map((agent) => Number(agent.id) === Number(activeUser.agentId)
          ? { ...agent, email, updatedAt: profileUpdatedAt, profileUpdatedAt }
          : agent);
        didSaveState = saveState();
      }
      if (!didSaveAuthUsers || !didSaveState) {
        alert('Unable to save profile changes right now. Please check browser storage settings and try again.');
        render();
        return;
      }
      alert('Profile updated successfully.');
      render();
    });

    document.getElementById('admin-reset-password-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const activeUser = getCurrentUser();
      if (!activeUser) return;

      const formData = new FormData(event.currentTarget);
      const currentPassword = formData.get('currentPassword')?.toString() || '';
      const newPassword = formData.get('newPassword')?.toString() || '';
      const confirmPassword = formData.get('confirmPassword')?.toString() || '';

      if (currentPassword !== activeUser.password) {
        alert('Current password is incorrect.');
        return;
      }
      const passwordPolicyError = getNewPasswordPolicyError(newPassword);
      if (passwordPolicyError) {
        alert(passwordPolicyError);
        return;
      }
      if (newPassword !== confirmPassword) {
        alert('New password and confirmation do not match.');
        return;
      }

      authUsers = authUsers.map((user) => user.id === activeUser.id
        ? { ...user, password: newPassword, passwordUpdatedAt: getCurrentIsoTimestamp() }
        : user);
      saveAuthUsers();
      alert('Password updated successfully.');
      render();
    });

    bindProfilePhotoHandlers();

    document.getElementById('logout-btn')?.addEventListener('click', () => {
      clearSession();
      render();
    });
    return;
  }

  const viewAgent = getViewAgent();
  let activeAgentUser = currentUser;
  if (!String(activeAgentUser?.calendarFeedToken || '').trim()) {
    const nextCalendarFeedToken = createCalendarFeedToken();
    authUsers = authUsers.map((user) => user.id === activeAgentUser.id
      ? { ...user, calendarFeedToken: nextCalendarFeedToken }
      : user);
    saveAuthUsers();
    activeAgentUser = getCurrentUser() || { ...activeAgentUser, calendarFeedToken: nextCalendarFeedToken };
  }
  const calendarSyncUrl = getAgentCalendarFeedUrl(activeAgentUser.calendarFeedToken);
  const activeRecurringAvailabilityGroups = getActiveRecurringAvailabilityGroupsForAgent(viewAgent?.id, getCurrentLocalIsoDate());

  root.innerHTML = `
    <div class="app agents-compact">
      <style>
        .agents-compact .panel { padding: 14px; }
        .agents-compact .card { padding: 8px !important; }
        .agents-compact .row { gap: 6px; }
        .agents-compact input,
        .agents-compact select,
        .agents-compact button,
        .agents-compact textarea { padding: 6px 8px; font-size: 0.84rem; border-radius: 8px; }
        .agents-compact .chip { padding: 4px 8px; font-size: 0.78rem; }
        .agents-compact .muted { font-size: 0.82rem; }
      </style>
      <div class="row" style="justify-content:space-between; align-items:flex-start; margin-bottom:10px;">
        <div>
          <h1>My profile</h1>
          <p class="muted">Review your account details. You can update your phone number and password here; all other changes must be made by an admin.</p>
        </div>
        <div class="row">
          ${renderAgentNavigationLinks()}
          ${renderUserNavChip(currentUser)}
          <button id="logout-btn" class="secondary" type="button">Log out</button>
        </div>
      </div>

      <div class="grid" style="margin-top:16px; grid-template-columns:1fr;">
        <div class="stack">
          <div class="panel">
            <div class="card" style="margin-bottom:10px;">
              ${activeAgentUser?.profilePhotoDataUrl ? `<div style="margin-bottom:10px;"><img src="${escapeHtml(activeAgentUser.profilePhotoDataUrl)}" alt="Profile photo" style="width:84px; height:84px; border-radius:12px; object-fit:cover; border:1px solid rgba(255,255,255,0.35);" /></div>` : ''}
              <div><strong>Name:</strong> ${escapeHtml(viewAgent?.name || 'Not set')}</div>
              <div><strong>Team:</strong> ${escapeHtml(viewAgent?.team || 'Not set')}</div>
              <div><strong>Department:</strong> ${escapeHtml(viewAgent?.department || 'Not set')}</div>
              <div><strong>Attendance points:</strong> ${escapeHtml(normalizeAttendancePoints(viewAgent?.attendancePoints))}</div>
              <div><strong>Pronouns:</strong> ${escapeHtml(normalizePronouns(viewAgent?.pronouns) || 'Not set')}</div>
              <div><strong>Email:</strong> ${escapeHtml(activeAgentUser?.email || 'Not set')}</div>
              <div><strong>Phone:</strong> ${escapeHtml(activeAgentUser?.phone || 'Not set')}</div>
            </div>
          </div>

          <div class="panel">
            <h2>Profile photo</h2>
            <p class="muted">Upload a JPG, PNG, GIF, or WEBP image up to 2 MB.</p>
            <form id="upload-profile-photo-form" class="stack" style="margin-top:10px;">
              <input name="profilePhoto" type="file" accept="image/*" required />
              <div class="row" style="gap:8px;">
                <button type="submit">Upload photo</button>
                ${activeAgentUser?.profilePhotoDataUrl ? '<button id="remove-profile-photo" type="button" class="danger">Remove photo</button>' : ''}
              </div>
            </form>
          </div>

          <div class="panel"${isAgentUser(getCurrentUser()) ? ' style="display:none;" aria-hidden="true"' : ''}>
            <h2>Personal calendar sync</h2>
            <p class="muted">Subscribe to this URL in Google Calendar, Apple Calendar, or Outlook to keep your shifts in your personal calendar.</p>
            <div class="stack" style="margin-top:10px;">
              <input id="agent-calendar-sync-url" value="${escapeHtml(calendarSyncUrl)}" readonly />
              <div class="row">
                <button id="copy-agent-calendar-sync-url" type="button">Copy sync URL</button>
                <button id="regenerate-agent-calendar-sync-url" class="secondary" type="button">Regenerate URL</button>
              </div>
              <div class="muted">If your subscribed calendar is stale, regenerate to create a new feed link and re-subscribe in your calendar app.</div>
            </div>
          </div>

          <div class="panel">
            <h2>Active recurring availability</h2>
            <div class="muted" style="margin-bottom:8px;">Recurring availability requests stay here until their end date.</div>
            <div class="stack" style="gap:8px;">
              ${activeRecurringAvailabilityGroups.map((group) => `
                <div class="card" style="padding:8px 10px; border:1px solid rgba(75,58,31,0.28); background:rgba(253,213,146,0.12);">
                  <div class="row" style="justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                    <strong>${escapeHtml(group.recurrenceDay || 'Recurring availability')}</strong>
                    <span class="chip" style="${group.status === 'pending' ? 'background:#FDD592; color:#4B3A1F; border:1px solid rgba(75,58,31,0.25);' : 'background:#7AACAF; color:#17383B; border:1px solid rgba(23,56,59,0.25);'}">${escapeHtml(group.status)}</span>
                  </div>
                  <div class="muted">Time: ${escapeHtml(formatTimeRange(group.unavailableStart || '00:00', group.unavailableEnd || '00:00'))}</div>
                  <div class="muted">Range: ${escapeHtml(group.firstDate || 'Unknown')} through ${escapeHtml(group.recurrenceEndDate || 'Unknown')}</div>
                </div>
              `).join('') || '<div class="muted">No active recurring availability requests.</div>'}
            </div>
          </div>

          <div class="panel">
            <h2>Update pronouns</h2>
            <form id="agent-update-pronouns-form" class="stack" style="margin-top:10px;">
              <input name="pronouns" type="text" placeholder="e.g. she/her" value="${escapeHtml(normalizePronouns(viewAgent?.pronouns))}" maxlength="80" />
              <button type="submit">Save pronouns</button>
            </form>
          </div>

          <div class="panel">
            <h2>Update phone number</h2>
            <form id="agent-update-phone-form" class="stack" style="margin-top:10px;">
              <input name="phone" type="tel" placeholder="Phone number" value="${escapeHtml(activeAgentUser?.phone || '')}" required autocomplete="tel" />
              <button type="submit">Save phone number</button>
            </form>
          </div>

          <div class="panel">
            <h2>Reset password</h2>
            <form id="agent-reset-password-form" class="stack" style="margin-top:10px;">
              <input name="currentPassword" type="password" placeholder="Current password" required autocomplete="current-password" />
              <input name="newPassword" type="password" placeholder="New password" required autocomplete="new-password" />
              <input name="confirmPassword" type="password" placeholder="Confirm new password" required autocomplete="new-password" />
              <button type="submit">Save new password</button>
            </form>
          </div>
        </div>
      </div>
    </div>
  `;

  bindEvents();
}

function initializeAdminOptionsCollapsiblePanels() {
  const panelCollapseState = (!state.ui?.adminOptionsCollapsedPanels || typeof state.ui.adminOptionsCollapsedPanels !== 'object' || Array.isArray(state.ui.adminOptionsCollapsedPanels))
    ? {}
    : state.ui.adminOptionsCollapsedPanels;
  const panels = Array.from(root.querySelectorAll('.grid > .panel, [data-admin-options-collapsible]'));

  panels.forEach((panel, index) => {
    const firstChild = panel.firstElementChild;
    if (!firstChild) return;

    let headerContainer = null;
    if (firstChild.matches('h2')) {
      const headerRow = document.createElement('div');
      headerRow.className = 'row';
      headerRow.style.justifyContent = 'space-between';
      headerRow.style.alignItems = 'center';
      headerRow.style.marginBottom = '8px';
      panel.insertBefore(headerRow, firstChild);
      headerRow.appendChild(firstChild);
      firstChild.style.margin = '0';
      headerContainer = headerRow;
    } else if (firstChild.querySelector('h2')) {
      headerContainer = firstChild;
    } else {
      return;
    }

    const titleText = String(headerContainer.querySelector('h2')?.textContent || `Section ${index + 1}`)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    const panelKey = panel.dataset.adminOptionsPanelKey || `admin-options-${titleText || 'section'}-${index}`;

    if (headerContainer.querySelector('[data-admin-options-panel-toggle]')) {
      return;
    }

    const toggleButton = document.createElement('button');
    toggleButton.type = 'button';
    toggleButton.className = 'secondary';
    toggleButton.setAttribute('data-admin-options-panel-toggle', panelKey);

    headerContainer.appendChild(toggleButton);

    const contentNodes = Array.from(panel.children).filter((child) => child !== headerContainer);
    let isCollapsed = Boolean(panelCollapseState[panelKey]);

    const applyCollapsedState = () => {
      contentNodes.forEach((child) => {
        child.style.display = isCollapsed ? 'none' : '';
      });
      toggleButton.textContent = isCollapsed ? '\u25B6' : '\u25BC';
      toggleButton.title = isCollapsed ? 'Expand' : 'Collapse';
      toggleButton.setAttribute('aria-label', isCollapsed ? 'Expand' : 'Collapse');
      panel.setAttribute('data-collapsed', isCollapsed ? 'true' : 'false');
    };

    toggleButton.addEventListener('click', () => {
      isCollapsed = !isCollapsed;
      panelCollapseState[panelKey] = isCollapsed;
      state.ui.adminOptionsCollapsedPanels = {
        ...panelCollapseState,
        [panelKey]: isCollapsed
      };
      saveUiState();
      applyCollapsedState();
    });

    applyCollapsedState();
  });
}

function renderManagerManagementPanel(currentUser) {
  const isBoxOfficeScopedAdmin = getCurrentUserDepartmentScope() === 'Box Office';
  const adminUsers = authUsers
    .filter((user) => isAdminUser(user) || isAdminAssistantUser(user) || isAdminAssistantProfilesUser(user))
    .sort((left, right) => String(left.name || left.username || '').localeCompare(String(right.name || right.username || ''), undefined, { sensitivity: 'base' }));

  return `
    <div class="panel" data-admin-options-collapsible data-admin-options-panel-key="admin-options-managers">
      <h2>Managers</h2>
      <p class="muted">Add and manage manager accounts from Admin Options.</p>
      ${adminManagerNotice ? `
        <div class="card" style="margin-bottom:12px; border-color:${adminManagerNotice.type === 'success' ? '#7AACAF' : '#AB5C57'};">
          <div>${escapeHtml(adminManagerNotice.text || '')}</div>
          ${adminManagerNotice.resetLink ? `<div style="margin-top:8px;"><a href="${escapeHtml(adminManagerNotice.resetLink)}" style="color:#17383B;">Open reset link</a></div>` : ''}
        </div>` : ''}
      <details class="card" style="margin-top:10px; padding:12px;">
        <summary style="cursor:pointer; font-weight:600;">Add new manager</summary>
        <form id="add-admin-form" class="stack" style="margin-top:10px;">
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
            <input name="name" placeholder="Manager name" required />
            <input name="jobTitle" placeholder="Job title" value="Scheduling Manager" required />
          </div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
            <select name="department">
              <option value="">No department</option>
              ${departmentOptions.map((department) => `<option value="${department}">${escapeHtml(department)}</option>`).join('')}
            </select>
            <select name="accessRole" required>
              <option value="${userRoles.admin}">Admin (full access)</option>
              <option value="${userRoles.adminAssistant}">Admin assistant (schedule and availability)</option>
              <option value="${userRoles.adminAssistantProfiles}">Admin assistant + agent profiles</option>
            </select>
          </div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
            <input name="email" type="email" placeholder="Email (optional)" autocomplete="email" />
            <input name="phone" type="tel" placeholder="Phone (optional)" autocomplete="tel" />
          </div>
          <label class="stack" style="gap:4px;">
            <span class="muted">Managed teams</span>
            <select name="managedTeams" multiple size="${Math.min(teamOptions.length, 4)}" style="min-height:90px;">
              ${teamOptions.map((team) => `<option value="${escapeHtml(team)}">${escapeHtml(team)}</option>`).join('')}
            </select>
          </label>
          <button type="submit">Add manager</button>
        </form>
      </details>
      <div class="request-list" style="margin-top:12px; grid-template-columns:repeat(auto-fit, minmax(320px, 1fr));">
        ${adminUsers.map((adminUser) => {
          const isManagerCardCollapsed = Boolean(state.ui.collapsedManagerCards?.[adminUser.id]);
          return `
            <div class="card">
              <form class="stack" data-update-admin-form="${adminUser.id}">
                <div class="row" style="justify-content:space-between; align-items:flex-start; gap:8px;">
                  <strong>${escapeHtml(adminUser.name || adminUser.username || 'Manager')}</strong>
                  <div class="row" style="gap:8px; align-items:center;">
                    <div class="muted">Status: ${escapeHtml(adminUser.isActive === false ? 'Inactive' : 'Active')} â€¢ Access: ${escapeHtml(getUserRoleLabel(adminUser.role))}</div>
                    <button type="button" class="secondary" data-toggle-manager-card="${adminUser.id}" title="${isManagerCardCollapsed ? 'Expand' : 'Collapse'}" aria-label="${isManagerCardCollapsed ? 'Expand' : 'Collapse'}">${isManagerCardCollapsed ? '\u25B6' : '\u25BC'}</button>
                  </div>
                </div>
                <div data-manager-card-body="${adminUser.id}" class="stack" style="${isManagerCardCollapsed ? 'display:none;' : ''}">
                  <div class="row" style="gap:8px; flex-wrap:wrap;">
                    <input name="name" value="${escapeHtml(adminUser.name || '')}" placeholder="Manager name" required />
                    <input name="jobTitle" value="${escapeHtml(adminUser.jobTitle || 'Scheduling Manager')}" placeholder="Job title" required />
                    <select name="department">
                      <option value="" ${!adminUser.department ? 'selected' : ''}>No department</option>
                      ${departmentOptions.map((department) => `<option value="${department}" ${adminUser.department === department ? 'selected' : ''}>${escapeHtml(department)}</option>`).join('')}
                    </select>
                  </div>
                  <div class="row" style="gap:8px; flex-wrap:wrap;">
                    <input name="email" type="email" value="${escapeHtml(adminUser.email || '')}" placeholder="Email (optional)" autocomplete="email" />
                    <input name="phone" type="tel" value="${escapeHtml(adminUser.phone || '')}" placeholder="Phone (optional)" autocomplete="tel" />
                  </div>
                  <select name="accessRole" required>
                    <option value="${userRoles.admin}" ${isAdminUser(adminUser) ? 'selected' : ''}>Admin (full access)</option>
                    <option value="${userRoles.adminAssistant}" ${isAdminAssistantUser(adminUser) ? 'selected' : ''}>Admin assistant (schedule and availability)</option>
                    <option value="${userRoles.adminAssistantProfiles}" ${isAdminAssistantProfilesUser(adminUser) ? 'selected' : ''}>Admin assistant + agent profiles</option>
                  </select>
                  <label class="stack" style="gap:4px;">
                    <span class="muted">Managed teams</span>
                    <select name="managedTeams" multiple size="${Math.min(teamOptions.length, 4)}" style="min-height:90px;">
                      ${teamOptions.map((team) => `<option value="${escapeHtml(team)}" ${getManagedTeamsForUser(adminUser).includes(team) ? 'selected' : ''}>${escapeHtml(team)}</option>`).join('')}
                    </select>
                  </label>
                  <div class="row" style="gap:8px; flex-wrap:wrap; justify-content:flex-end;">
                    <button type="submit" class="secondary">Save manager</button>
                    <button type="button" class="secondary" data-resend-admin-invite="${adminUser.id}">Resend invite</button>
                    ${isBoxOfficeScopedAdmin && normalizeDepartment(adminUser.department) === 'Audience Services' ? '' : `<button type="button" class="secondary" data-toggle-admin-active="${adminUser.id}">${adminUser.isActive === false ? 'Reactivate' : 'Deactivate'}</button>`}
                    ${isBoxOfficeScopedAdmin ? '' : `<button type="button" class="danger" data-remove-admin="${adminUser.id}">Remove</button>`}
                  </div>
                </div>
              </form>
            </div>`;
        }).join('')}
      </div>
    </div>
  `;
}

function renderAdminOptionsPage(currentUser) {
  const isAdminView = isAdminUser(currentUser);
  if (!isAdminView) {
    root.innerHTML = `
      <div class="app">
        <div class="panel">
          <h1>Admin options</h1>
          <p class="muted">This page is available for admin accounts only.</p>
          <a href="index.html" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">Back to dashboard</button></a>
        </div>
      </div>
    `;
    return;
  }

  const roleChoices = getRoleCatalogForScope(getCurrentUserDepartmentScope());
  const locationChoices = getLocationCatalogForScope();
  const blackoutDepartmentScope = getCurrentUserDepartmentScope();
  const scopedTemplates = state.templates.filter((template) => isDateEntryInDepartmentScope(template.department, blackoutDepartmentScope));

  root.innerHTML = `
    <div class="app">
      <div class="row" style="justify-content:space-between; align-items:flex-start; margin-bottom:16px;">
        <div>
          <h1>Admin options</h1>
          <p class="muted">Manage holidays, shift templates, teams, locations, roles, and venues from one page.</p>
        </div>
        <div class="row">
          ${renderAdminNavigationLinks({ includeExport: true })}
          ${renderUserNavChip(currentUser)}
          <button id="logout-btn" class="secondary" type="button">Log out</button>
        </div>
      </div>

      <div class="grid" style="grid-template-columns:repeat(4, minmax(0, 1fr)); gap:12px;">
        <div class="panel" style="grid-column:1 / -1; grid-row:1;">
          <h2>Shift templates${blackoutDepartmentScope ? ` (${escapeHtml(blackoutDepartmentScope)})` : ' (All departments)'}</h2>
          <form id="add-shift-template-form" class="stack" style="margin-bottom:12px;">
            <div class="row" style="flex-wrap:wrap;">
              <input name="name" placeholder="Template name" required />
              <input name="start" type="time" value="08:00" required />
              <input name="end" type="time" value="16:00" required />
              <select name="department">
                <option value="" ${!blackoutDepartmentScope ? 'selected' : ''}>All departments</option>
                ${departmentOptions.map((department) => `<option value="${department}" ${blackoutDepartmentScope === department ? 'selected' : ''}>${escapeHtml(department)}</option>`).join('')}
              </select>
              <label class="row" style="gap:6px; align-items:center; white-space:nowrap;">
                <input name="active" type="checkbox" checked />
                <span>Active</span>
              </label>
              <button type="submit">Add template</button>
            </div>
          </form>
          <div class="request-list">
            ${scopedTemplates.map((template) => `
              <div class="card" style="padding:10px;">
                <form class="stack" data-update-shift-template="${template.id}" style="gap:8px;">
                  <div class="row" style="flex-wrap:wrap; align-items:flex-end;">
                    <input name="name" value="${escapeHtml(template.name || '')}" required />
                    <input name="start" type="time" value="${escapeHtml(normalizeTimeInputValue(template.start || '08:00') || '08:00')}" required />
                    <input name="end" type="time" value="${escapeHtml(normalizeTimeInputValue(template.end || '16:00') || '16:00')}" required />
                    <select name="department">
                      <option value="" ${!template.department ? 'selected' : ''}>All departments</option>
                      ${departmentOptions.map((department) => `<option value="${department}" ${template.department === department ? 'selected' : ''}>${escapeHtml(department)}</option>`).join('')}
                    </select>
                    <label class="row" style="gap:6px; align-items:center; white-space:nowrap;">
                      <input name="active" type="checkbox" ${isTemplateActive(template) ? 'checked' : ''} />
                      <span>Active</span>
                    </label>
                    <button class="secondary" type="submit">Save</button>
                    <button class="danger" type="button" data-remove-shift-template="${template.id}">Delete</button>
                  </div>
                  <div class="muted">Template time: ${escapeHtml(formatTimeRange(template.start || '08:00', template.end || '16:00'))}</div>
                </form>
              </div>
            `).join('') || '<div class="muted">No shift templates yet.</div>'}
          </div>
        </div>

        <div style="display:contents;">
        <div class="panel" data-admin-options-collapsible data-admin-options-panel-key="admin-options-roles" style="grid-column:3; grid-row:2;">
          <h2>Roles${blackoutDepartmentScope ? ` (${escapeHtml(blackoutDepartmentScope)})` : ' (All departments)'}</h2>
          <form id="add-shift-role-form" class="row" style="margin-bottom:10px;">
            <input name="role" placeholder="Add role" required />
            <select name="department">
              <option value="" ${!blackoutDepartmentScope ? 'selected' : ''}>All departments</option>
              ${departmentOptions.map((department) => `<option value="${department}" ${blackoutDepartmentScope === department ? 'selected' : ''}>${escapeHtml(department)}</option>`).join('')}
            </select>
            <button type="submit">Add role</button>
          </form>
          <form id="bulk-assign-roles-form" class="row" style="margin-bottom:10px; gap:8px; align-items:center;">
            <span class="muted">Assign all unassigned roles to</span>
            <select name="department" required>
              ${departmentOptions.map((department) => `<option value="${department}" ${blackoutDepartmentScope === department ? 'selected' : ''}>${escapeHtml(department)}</option>`).join('')}
            </select>
            <button type="submit" class="secondary">Apply</button>
          </form>
          <div class="row" style="gap:8px; flex-wrap:wrap;">
            ${roleChoices.map((role) => `<span class="chip" style="display:inline-flex; align-items:center; gap:6px;">${escapeHtml(role)}<select data-role-department-select="${escapeHtml(role)}" ${blackoutDepartmentScope === 'Box Office' ? 'disabled title="Box Office accounts cannot change a role\'s department"' : ''} style="padding:2px 4px; font-size:12px; border-radius:6px;"><option value="" ${!getRoleDepartment(role) ? 'selected' : ''}>All departments</option>${departmentOptions.map((department) => `<option value="${department}" ${getRoleDepartment(role) === department ? 'selected' : ''}>${escapeHtml(department)}</option>`).join('')}</select><button type="button" class="danger" data-remove-shift-role="${escapeHtml(role)}" style="padding:4px 8px;">Remove</button></span>`).join('')}
          </div>
          <div class="row" style="justify-content:space-between; align-items:center; margin-top:14px; margin-bottom:8px;">
            <h3 style="margin:0;">Role colors</h3>
            <button id="reset-role-colors" class="secondary" type="button">Reset role colors</button>
          </div>
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(160px, 1fr)); gap:10px; align-items:center; width:100%;">
            ${getRoleLegendItems().map((role) => `
              <label class="chip" style="background:${getRoleColor(role)}; color:${getReadableTextColor(getRoleColor(role))}; border:1px solid rgba(255,255,255,0.75); cursor:pointer; justify-content:center; width:100%; margin:0;" title="Click to change color">
                ${escapeHtml(role)}
                <input type="color" data-role-color="${escapeHtml(role)}" value="${escapeHtml(getRoleColor(role))}" style="opacity:0; width:0; height:0; padding:0; margin:0; border:0; position:absolute;" />
              </label>
            `).join('')}
          </div>
        </div>

        <div style="display:contents;">
        <div class="panel" data-admin-options-collapsible data-admin-options-panel-key="admin-options-teams" style="grid-column:1; grid-row:2;">
          <h2>Teams</h2>
          <p class="muted">Manage team names and colors used across the dashboard and agent profiles.</p>
          <form id="add-team-form" class="row" style="margin-bottom:10px;">
            <input name="team" placeholder="Add team" required />
            <button type="submit">Add team</button>
          </form>
          <div class="row" style="gap:8px; flex-wrap:wrap;">
            ${getTeamCatalog().map((team) => `<span class="chip" style="display:inline-flex; align-items:center; gap:8px;">${escapeHtml(team)}<select data-team-department-select="${escapeHtml(team)}" style="padding:2px 4px; font-size:12px; border-radius:6px;"><option value="" ${!getTeamDepartment(team) ? 'selected' : ''}>All departments</option>${departmentOptions.map((department) => `<option value="${department}" ${getTeamDepartment(team) === department ? 'selected' : ''}>${escapeHtml(department)}</option>`).join('')}</select><button type="button" class="danger" data-remove-team="${escapeHtml(team)}" style="padding:4px 8px;">Remove</button></span>`).join('')}
          </div>
          <div class="row" style="justify-content:space-between; align-items:center; margin-top:14px; margin-bottom:8px;">
            <h3 style="margin:0;">Team colors</h3>
            <button id="reset-team-colors" class="secondary" type="button">Reset team colors</button>
          </div>
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(160px, 1fr)); gap:10px; align-items:center; width:100%;">
            ${getTeamCatalog().map((team) => `
              <label class="chip" style="background:${getTeamColor(team)}; color:#111; border:1px solid rgba(255,255,255,0.45); cursor:pointer; justify-content:center; width:100%; margin:0;" title="Click to change color">
                ${escapeHtml(team)}
                <input type="color" data-team-color="${escapeHtml(team)}" value="${escapeHtml(getTeamColor(team))}" style="opacity:0; width:0; height:0; padding:0; margin:0; border:0; position:absolute;" />
              </label>
            `).join('')}
          </div>
        </div>

        <div class="panel" data-admin-options-collapsible data-admin-options-panel-key="admin-options-agent-locations" style="grid-column:2; grid-row:2;">
          <h2>Locations</h2>
          <p class="muted">Manage the Location options assigned to agent profiles. These are separate from shift Venues.</p>
          <form id="add-agent-location-form" class="row" style="margin-bottom:10px;">
            <input name="location" placeholder="Add agent location" required />
            <button type="submit">Add location</button>
          </form>
          <div class="row" style="gap:8px; flex-wrap:wrap;">
            ${getAgentLocationCatalog().map((location) => `<span class="chip" style="display:inline-flex; align-items:center; gap:8px;">${escapeHtml(location)}<select data-agent-location-department-select="${escapeHtml(location)}" style="padding:2px 4px; font-size:12px; border-radius:6px;"><option value="" ${!getAgentLocationDepartment(location) ? 'selected' : ''}>All departments</option>${departmentOptions.map((department) => `<option value="${department}" ${getAgentLocationDepartment(location) === department ? 'selected' : ''}>${escapeHtml(department)}</option>`).join('')}</select><button type="button" class="danger" data-remove-agent-location="${escapeHtml(location)}" style="padding:4px 8px;">Remove</button></span>`).join('')}
          </div>
          <div class="row" style="justify-content:space-between; align-items:center; margin-top:14px; margin-bottom:8px;">
            <h3 style="margin:0;">Location colors</h3>
            <button id="reset-agent-location-colors" class="secondary" type="button">Reset location colors</button>
          </div>
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(160px, 1fr)); gap:10px; align-items:center; width:100%;">
            ${getAgentLocationCatalog().map((location) => `
              <label class="chip" style="background:${getAgentLocationColor(location)}; color:${getReadableTextColor(getAgentLocationColor(location))}; border:1px solid rgba(255,255,255,0.75); cursor:pointer; justify-content:center; width:100%; margin:0;" title="Click to change color">
                ${escapeHtml(location)}
                <input type="color" data-agent-location-color="${escapeHtml(location)}" value="${escapeHtml(getAgentLocationColor(location))}" style="opacity:0; width:0; height:0; padding:0; margin:0; border:0; position:absolute;" />
              </label>
            `).join('')}
          </div>
        </div>

        <div class="panel" data-admin-options-collapsible data-admin-options-panel-key="admin-options-venues" style="grid-column:4; grid-row:2;">
          <h2>Venues</h2>
          ${blackoutDepartmentScope === 'Box Office' ? '' : `
          <form id="add-shift-location-form" class="row" style="margin-bottom:10px;">
            <input name="location" placeholder="Add venue" required />
            <select name="department">
              <option value="">All departments</option>
              ${departmentOptions.map((department) => `<option value="${department}">${escapeHtml(department)}</option>`).join('')}
            </select>
            <button type="submit">Add venue</button>
          </form>`}
          <div class="row" style="gap:8px; flex-wrap:wrap;">
            ${locationChoices.map((location) => `<span class="chip" style="display:inline-flex; align-items:center; gap:8px;">${escapeHtml(location)}${blackoutDepartmentScope === 'Box Office' ? '' : `<select data-location-department-select="${escapeHtml(location)}" style="padding:2px 4px; font-size:12px; border-radius:6px;"><option value="" ${!getLocationDepartment(location) ? 'selected' : ''}>All departments</option>${departmentOptions.map((department) => `<option value="${department}" ${getLocationDepartment(location) === department ? 'selected' : ''}>${escapeHtml(department)}</option>`).join('')}</select><button type="button" class="danger" data-remove-shift-location="${escapeHtml(location)}" style="padding:4px 8px;">Remove</button>`}</span>`).join('')}
          </div>
        </div>

        </div>

        </div>

        <div class="panel" style="grid-column:1 / -1;">
          <h2>Holidays</h2>
          <p class="muted">Block scheduling for everyone during these date and time ranges. A holiday cannot be saved if an existing shift overlaps it.</p>
          <form id="add-holiday-form" class="row" style="flex-wrap:wrap; margin-bottom:12px;">
            <input name="name" placeholder="Holiday name" required maxlength="120" />
            <label class="stack" style="gap:4px;"><span class="muted">Starts</span><input name="start" type="datetime-local" required /></label>
            <label class="stack" style="gap:4px;"><span class="muted">Ends</span><input name="end" type="datetime-local" required /></label>
            <button type="submit">Add holiday</button>
          </form>
          <div class="request-list">
            ${normalizeHolidayEntries(state.holidays).map((holiday) => `
              <div class="card row" style="justify-content:space-between; gap:8px;">
                <div>
                  <strong>${escapeHtml(holiday.name)}</strong>
                  <div class="muted">${escapeHtml(holiday.start.replace('T', ' '))} – ${escapeHtml(holiday.end.replace('T', ' '))}</div>
                </div>
                <button type="button" class="danger" data-remove-holiday="${escapeHtml(holiday.id)}">Remove</button>
              </div>
            `).join('') || '<div class="muted">No holidays configured.</div>'}
          </div>
        </div>

        <div style="grid-column:1 / -1;">
          ${renderManagerManagementPanel(currentUser)}
        </div>

        ${renderPolicyPreviewModal()}

        ${blackoutDepartmentScope === 'Box Office' ? '' : `
        <div style="grid-column:1 / -1; display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:12px;">
        <details class="panel">
          <summary style="cursor:pointer; font-size:1.17em; font-weight:bold;">Backend sync</summary>
          <p class="muted" style="margin-top:10px;">Use a shared API URL so admin and agent data stays synchronized across devices.</p>
          <form id="admin-backend-sync-form" class="stack" style="margin-top:10px;">
            <input name="backendApiUrl" type="url" placeholder="https://your-backend.example.com/api" value="${escapeHtml(backendApiBase || '')}" />
            <div class="row">
              <button type="submit">Save backend URL</button>
              <button type="button" id="clear-backend-url" class="secondary">Use local fallback</button>
            </div>
            <div class="muted">Current backend: ${escapeHtml(backendApiBase || 'Not configured (local browser storage only)')}</div>
          </form>
        </details>

        <details class="panel">
          <summary style="cursor:pointer; font-size:1.17em; font-weight:bold;">Email delivery</summary>
          <p class="muted" style="margin-top:10px;">Control outgoing email and configure webhook delivery. When outgoing email is off, notifications stay local in Email outbox.</p>
          <form id="admin-email-delivery-form" class="stack" style="margin-top:10px;">
            <label class="row" style="align-items:center; justify-content:flex-start; gap:8px;">
              <input name="outgoingEnabled" type="checkbox" ${emailDeliverySettings.outgoingEnabled !== false ? 'checked' : ''} />
              <span>Enable outgoing emails</span>
            </label>
            <label class="row" style="align-items:center; justify-content:flex-start; gap:8px;">
              <input name="enabled" type="checkbox" ${emailDeliverySettings.enabled ? 'checked' : ''} />
              <span>Enable webhook delivery</span>
            </label>
            <select name="provider">
              <option value="generic" ${emailDeliverySettings.provider === 'generic' ? 'selected' : ''}>Generic webhook JSON</option>
              <option value="sendgrid" ${emailDeliverySettings.provider === 'sendgrid' ? 'selected' : ''}>SendGrid API payload</option>
              <option value="mailgun" ${emailDeliverySettings.provider === 'mailgun' ? 'selected' : ''}>Mailgun API payload</option>
            </select>
            <input name="webhookUrl" type="url" placeholder="Webhook URL (https://...)" value="${escapeHtml(emailDeliverySettings.webhookUrl || '')}" />
            <input name="authToken" type="password" placeholder="Auth token (supports Bearer/BASIC prefix)" value="${escapeHtml(emailDeliverySettings.authToken || '')}" autocomplete="off" />
            <input name="fromEmail" type="email" placeholder="From email" value="${escapeHtml(emailDeliverySettings.fromEmail || '')}" />
            <input name="fromName" value="${escapeHtml(fixedEmailSenderName)}" readonly />
            <div class="muted">Sender name is fixed to ${escapeHtml(fixedEmailSenderName)} for all outgoing emails.</div>
            <div class="row">
              <button type="submit">Save email settings</button>
              <button type="button" id="send-test-email" class="secondary">Send test email</button>
              <button type="button" id="retry-undelivered-email" class="secondary">Retry undelivered emails</button>
            </div>
          </form>
        </details>
        </div>`}
      </div>
    </div>
  `;

  initializeAdminOptionsCollapsiblePanels();

  document.getElementById('add-holiday-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!isAdminUser(getCurrentUser())) return;
    const formData = new FormData(event.currentTarget);
    const name = String(formData.get('name') || '').trim();
    const holiday = normalizeHolidayEntries([{
      id: createId(),
      name,
      start: String(formData.get('start') || '').trim(),
      end: String(formData.get('end') || '').trim()
    }])[0];
    if (!name || !holiday) {
      alert('Enter a holiday name and a valid start and end date/time. The end must be later than the start.');
      return;
    }
    const conflictingShifts = getShiftsOverlappingHoliday(holiday);
    if (conflictingShifts.length > 0) {
      const firstShift = conflictingShifts[0];
      alert(`This holiday overlaps ${conflictingShifts.length} scheduled shift${conflictingShifts.length === 1 ? '' : 's'}, including ${getAgent(firstShift.agentId)?.name || 'an unassigned shift'} on ${firstShift.date} (${formatTimeRange(firstShift.start, firstShift.end)}). Remove or move the conflicting shifts before adding this holiday.`);
      return;
    }
    state.holidays = normalizeHolidayEntries([...state.holidays, holiday]);
    if (!saveState()) {
      const didSaveRemote = await saveStateToBackendFallback();
      if (!didSaveRemote) {
        state.holidays = normalizeHolidayEntries(state.holidays.filter((entry) => entry.id !== holiday.id));
        alert('Unable to save this holiday locally or to the shared schedule. Please try again after checking browser storage and backend sync.');
        return;
      }
    }
    render();
  });

  document.querySelectorAll('[data-remove-holiday]').forEach((button) => {
    button.addEventListener('click', async () => {
      if (!isAdminUser(getCurrentUser())) return;
      const holidayId = String(button.getAttribute('data-remove-holiday') || '');
      const holiday = state.holidays.find((entry) => entry.id === holidayId);
      if (!holiday || !confirm(`Remove holiday ${holiday.name}?`)) return;
      state.holidays = state.holidays.filter((entry) => entry.id !== holidayId);
      if (!saveState()) {
        const didSaveRemote = await saveStateToBackendFallback();
        if (!didSaveRemote) {
          state.holidays = normalizeHolidayEntries([...state.holidays, holiday]);
          alert('Unable to remove this holiday from local storage or the shared schedule. Please try again after checking browser storage and backend sync.');
          return;
        }
      }
      render();
    });
  });

  document.getElementById('admin-email-delivery-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const outgoingEnabled = formData.get('outgoingEnabled') === 'on';
    const enabled = formData.get('enabled') === 'on';
    const provider = String(formData.get('provider') || 'generic').toLowerCase();
    const webhookUrl = normalizeWebhookUrl(formData.get('webhookUrl'));
    const authToken = formData.get('authToken')?.toString() || '';
    const fromEmail = normalizeEmail(formData.get('fromEmail'));

    if (outgoingEnabled && enabled && !webhookUrl) {
      alert('Webhook URL is required when delivery is enabled.');
      return;
    }
    if (outgoingEnabled && enabled && !fromEmail) {
      alert('From email is required when delivery is enabled.');
      return;
    }
    if (outgoingEnabled && enabled && (provider === 'sendgrid' || provider === 'mailgun') && !authToken.trim()) {
      alert('Auth token is recommended for SendGrid and Mailgun modes.');
      return;
    }

    saveEmailDeliverySettings({
      outgoingEnabled,
      enabled,
      provider,
      webhookUrl,
      authToken,
      fromEmail,
      fromName: fixedEmailSenderName
    });
    const retryResult = retryUndeliveredOutboxEmails();
    if (retryResult.skipped) {
      if (retryResult.reason === 'outgoing-disabled') {
        alert('Email delivery settings saved. Outgoing emails are turned off, so queued emails remain local-only.');
      } else {
        alert('Email delivery settings saved. Webhook delivery is disabled or missing a webhook URL, so queued emails remain local-only.');
      }
    } else if (retryResult.attempted > 0) {
      alert(`Email delivery settings saved. Retrying ${retryResult.attempted} undelivered email${retryResult.attempted === 1 ? '' : 's'}. Check Email outbox for results.`);
    } else {
      alert('Email delivery settings saved. There were no undelivered emails to retry.');
    }
    render();
  });

  document.getElementById('send-test-email')?.addEventListener('click', () => {
    const settings = loadEmailDeliverySettings();
    if (settings.outgoingEnabled === false) {
      alert('Outgoing emails are turned off. Enable outgoing emails first.');
      return;
    }
    if (!settings.enabled || !settings.webhookUrl) {
      alert('Webhook delivery is not enabled. Save Email delivery settings with a valid webhook URL first.');
      return;
    }
    const activeUser = getCurrentUser();
    if (!activeUser?.email) {
      alert('No admin email is set for this account.');
      return;
    }
    sendEmailNotification({
      to: activeUser.email,
      subject: 'Test email from Agent Scheduler',
      body: `Test email sent at ${formatEasternDateTime(new Date())} ET.`,
      type: 'test-email'
    });
    alert('Test email queued. Check Email outbox for delivery status.');
  });

  document.getElementById('retry-undelivered-email')?.addEventListener('click', () => {
    const retryResult = retryUndeliveredOutboxEmails();
    if (retryResult.skipped) {
      if (retryResult.reason === 'outgoing-disabled') {
        alert('Outgoing emails are turned off. Enable outgoing emails first.');
      } else {
        alert('Webhook delivery is not enabled. Save Email delivery settings with a valid webhook URL first.');
      }
      return;
    }
    if (retryResult.attempted === 0) {
      alert('No undelivered emails were found to retry.');
      return;
    }
    alert(`Retry started for ${retryResult.attempted} undelivered email${retryResult.attempted === 1 ? '' : 's'}. Check Email outbox for updated status.`);
    render();
  });

  bindEvents();
}

function renderPoliciesPage(currentUser, { publicView = false } = {}) {
  const isAdminView = !publicView && isAdminUser(currentUser);
  if (!publicView && (isAdminAssistantUser(currentUser) || isAdminAssistantProfilesUser(currentUser))) {
    root.innerHTML = `
      <div class="app">
        <div class="panel">
          <h1>Policies</h1>
          <p class="muted">This page is not available for admin assistant accounts.</p>
          <a href="index.html" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">Back to dashboard</button></a>
        </div>
      </div>
    `;
    document.getElementById('logout-btn')?.addEventListener('click', () => {
      clearSession();
      render();
    });
    return;
  }
  const requestedAgentId = Number(new URLSearchParams(window.location.search).get('agentId'));
  const viewingAgentId = getAgent(requestedAgentId)
    ? requestedAgentId
    : (getAgent(Number(currentUser?.agentId)) ? Number(currentUser.agentId) : 0);
  const policiesDepartmentScope = publicView && viewingAgentId
    ? normalizeDepartment(getAgent(viewingAgentId)?.department)
    : getCurrentUserDepartmentScope();
  const policies = [...(Array.isArray(state.policies) ? state.policies : [])]
    .filter((policy) => isDateEntryInDepartmentScope(policy.department, policiesDepartmentScope))
    .sort((left, right) => String(right.uploadedAt || '').localeCompare(String(left.uploadedAt || '')));

  root.innerHTML = `
    <div class="app">
      <div class="row" style="justify-content:space-between; align-items:flex-start; margin-bottom:16px;">
        <div>
          <h1>Policies</h1>
          <p class="muted">${isAdminView ? 'Upload policy files that agents can view and download from the Policies page.' : 'View, preview, and download policy files.'}</p>
        </div>
        <div class="row">
          ${publicView ? `
            <a href="${escapeHtml(getPublicAvailabilityViewUrl(viewingAgentId))}" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">Availability and PTO</button></a>
            <a href="${escapeHtml(getPublicAvailabilityRequestUrl(viewingAgentId))}" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">Request availability or PTO</button></a>
            <a href="index.html" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">Admin login</button></a>
          ` : `
            ${isAdminView
              ? renderAdminNavigationLinks({ includeExport: true })
              : renderAgentNavigationLinks()}
            ${renderUserNavChip(currentUser)}
            <button id="logout-btn" class="secondary" type="button">Log out</button>
          `}
        </div>
      </div>

      <div class="panel">
        <h2>Policy documents</h2>
        ${isAdminView ? `
          <form id="upload-policy-form" class="row" style="margin-top:10px; flex-wrap:wrap;">
            <input name="policyFile" type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" required />
            <select name="department">
              <option value="" ${!policiesDepartmentScope ? 'selected' : ''}>All departments</option>
              ${departmentOptions.map((department) => `<option value="${department}" ${policiesDepartmentScope === department ? 'selected' : ''}>${escapeHtml(department)}</option>`).join('')}
            </select>
            <button type="submit">Upload policy</button>
          </form>
        ` : ''}
        <div class="request-list" style="margin-top:12px;">
          ${policies.map((policy) => `
            <div class="card">
              <div class="row" style="justify-content:space-between; align-items:flex-start; gap:8px;">
                <div>
                    <div class="row" style="gap:8px; align-items:center; flex-wrap:wrap;">
                      <strong>${escapeHtml(policy.name || 'Policy')}</strong>
                      <span class="chip" style="font-size:0.72rem; padding:3px 8px;">${escapeHtml(getPolicyTypeLabel(policy))}</span>
                      ${isAdminView ? `<span class="chip" style="font-size:0.72rem; padding:3px 8px;">${escapeHtml(policy.department || 'All departments')}</span>` : ''}
                    </div>
                  <div class="muted">Uploaded: ${escapeHtml(policy.uploadedAt ? new Date(policy.uploadedAt).toLocaleString() : 'Unknown')}</div>
                  <div class="muted">Size: ${escapeHtml(formatBytes(policy.sizeBytes))}</div>
                </div>
                <div class="row" style="gap:8px;">
                  ${canPreviewPolicyInline(policy) ? `<button type="button" class="secondary" data-preview-policy="${policy.id}">Preview ${escapeHtml(getPolicyTypeLabel(policy))}</button>` : ''}
                  <button type="button" class="secondary" data-download-policy="${policy.id}">Download</button>
                  ${isAdminView ? `<button type="button" class="danger" data-delete-policy="${policy.id}">Delete</button>` : ''}
                </div>
              </div>
              ${!canPreviewPolicyInline(policy) ? '<div class="muted" style="margin-top:8px;">Preview unavailable for this file type. Download to open locally.</div>' : ''}
            </div>
          `).join('') || '<div class="muted">No policy documents uploaded yet.</div>'}
        </div>
      </div>

      ${renderPolicyPreviewModal()}
    </div>
  `;

  bindEvents();
}

function renderAgentAvailabilityPtoRequestsPage(currentUser) {
  if (!isAgentLikeUser(currentUser)) {
    root.innerHTML = `
      <div class="app">
        <div class="panel">
          <h1>Availability/PTO Requests</h1>
          <p class="muted">This page is available for agent accounts only.</p>
          <a href="index.html" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">Dashboard</button></a>
        </div>
      </div>
    `;
    return;
  }

  const currentAgentId = Number(currentUser?.agentId);
  const allAvailabilityRequests = getAllAvailabilityRequests();
  const pendingAvailabilityRequests = allAvailabilityRequests.filter((request) => isAvailabilityRequestVisibleToUser(request, currentUser) && normalizeAvailabilityRequestStatus(request.status) === 'pending');
  const completedAvailabilityRequests = allAvailabilityRequests
    .filter((request) => {
      if (!isAvailabilityRequestVisibleToUser(request, currentUser)) return false;
      const normalizedStatus = normalizeAvailabilityRequestStatus(request.status);
      return normalizedStatus === 'approved' || normalizedStatus === 'rejected' || normalizedStatus === 'agent-deleted';
    })
    .sort((left, right) => (right.requestedAt || '').localeCompare(left.requestedAt || ''));
  const pendingSwapRequests = state.swapRequests.filter((request) => isSwapRequestVisibleToAgent(request, currentAgentId) && request.status === 'pending');
  const completedSwapRequests = state.swapRequests.filter((request) =>
    Number(request.fromAgentId) === currentAgentId && request.status === 'completed'
  );
  const hideSwapRequests = isAgentUser(currentUser);

  root.innerHTML = `
    <div class="app">
      <div class="row" style="justify-content:space-between; align-items:flex-start; margin-bottom:16px;">
        <div>
          <h1>Availability/PTO Requests</h1>
          <p class="muted">Review your pending and completed availability, PTO${hideSwapRequests ? '' : ', and swap'} requests.</p>
        </div>
        <div class="row">
          ${renderAgentNavigationLinks()}
          ${renderUserNavChip(currentUser)}
          <button id="logout-btn" class="secondary" type="button">Log out</button>
        </div>
      </div>

      <div class="stack">
        <details class="panel" open>
          <summary>Pending requests (${pendingAvailabilityRequests.length + (hideSwapRequests ? 0 : pendingSwapRequests.length)})</summary>
          <div class="request-list" style="margin-top:12px;">
            ${pendingAvailabilityRequests.map((request) => `
              <div class="card" style="border-left:4px solid #fef08a;">
                <div class="row" style="justify-content:space-between; align-items:flex-start; gap:8px;">
                  <div>
                    <strong>${escapeHtml(getAgent(request.agentId)?.name || 'Unknown')}</strong>
                    <div class="muted">Type: ${escapeHtml(request.unavailabilityType || 'Availability')}</div>
                    <div class="muted">Date: ${escapeHtml(request.unavailableDate || 'Not set')}</div>
                    <div class="muted">Time: ${escapeHtml(request.unavailableStart || '--:--')} - ${escapeHtml(request.unavailableEnd || '--:--')}</div>
                    <div class="muted">Pattern: ${escapeHtml(getAvailabilityRecurrenceLabel(request))}</div>
                    <div class="muted">Submitted: ${escapeHtml(request.requestedAt ? new Date(request.requestedAt).toLocaleString() : 'Unknown')}</div>
                  </div>
                  <span class="status-badge pending">pending</span>
                </div>
                <div class="row" style="margin-top:8px; justify-content:flex-end;">
                  <button class="danger" type="button" data-cancel-own-availability-request="${request.id}">Cancel request</button>
                </div>
              </div>
            `).join('') || '<div class="muted">No pending availability requests.</div>'}
            ${hideSwapRequests ? '' : `
              <h3>Pending swap requests</h3>
              ${pendingSwapRequests.map((request) => `
                <div class="card" style="border-left:4px solid #fef08a;">
                  <div class="row" style="justify-content:space-between; align-items:flex-start; gap:8px;">
                    <div>
                      <strong>${escapeHtml(getAgent(request.fromAgentId)?.name || 'Unknown')} → ${escapeHtml(getAgent(request.toAgentId)?.name || 'Unknown')}</strong>
                      <div class="muted">From shift: ${escapeHtml(getSwapRequestShiftLabel(request, 'from'))}</div>
                      <div class="muted">To shift: ${escapeHtml(getSwapRequestShiftLabel(request, 'to'))}</div>
                      <div class="muted">Approval state: ${escapeHtml(getSwapApprovalText(request))}</div>
                      <div class="muted">Submitted: ${escapeHtml(request.requestedAt ? new Date(request.requestedAt).toLocaleString() : 'Unknown')}</div>
                    </div>
                    <span class="status-badge pending">pending</span>
                  </div>
                  ${request.fromAgentId === currentAgentId || request.toAgentId === currentAgentId ? `
                    <div class="row" style="margin-top:8px;">
                      ${request.fromAgentId === currentAgentId && !request.fromApproved ? `<button class="success" data-approve-swap-request="${request.id}">Approve as requester</button>` : ''}
                      ${request.toAgentId === currentAgentId && !request.toApproved ? `<button class="success" data-approve-swap-request="${request.id}">Approve as swap partner</button>` : ''}
                      <button class="danger" data-reject-swap-request="${request.id}">Reject</button>
                    </div>
                  ` : ''}
                </div>
              `).join('') || '<div class="muted">No pending swap requests.</div>'}
            `}
          </div>
        </details>

        <details class="panel">
          <summary>Completed requests (${completedAvailabilityRequests.length + completedSwapRequests.length})</summary>
          <div class="request-list" style="margin-top:12px;">
            <h3>Availability/PTO requests</h3>
            ${completedAvailabilityRequests.map((request) => `
              <div class="card">
                <div class="muted">Type: ${escapeHtml(request.unavailabilityType || 'Availability')}</div>
                <div class="muted">Date: ${escapeHtml(request.unavailableDate || 'Not set')}</div>
                <div class="muted">Time: ${escapeHtml(request.unavailableStart || '--:--')} - ${escapeHtml(request.unavailableEnd || '--:--')}</div>
                <div class="muted">Pattern: ${escapeHtml(getAvailabilityRecurrenceLabel(request))}</div>
                <div class="muted">Status: ${escapeHtml(getAvailabilityRequestStatusLabel(request.status))}</div>
                <div class="muted">Submitted: ${escapeHtml(request.requestedAt ? new Date(request.requestedAt).toLocaleString() : 'Unknown')}</div>
                ${normalizeAvailabilityRequestStatus(request.status) === 'deleted' && request.deletedAt ? `<div class="muted">Deleted: ${escapeHtml(new Date(request.deletedAt).toLocaleString())}</div>` : ''}
                ${normalizeAvailabilityRequestStatus(request.status) === 'agent-deleted' && request.agentDeletedAt ? `<div class="muted">Canceled: ${escapeHtml(new Date(request.agentDeletedAt).toLocaleString())}</div>` : ''}
                ${normalizeAvailabilityRequestStatus(request.status) === 'approved' ? `<div class="row" style="margin-top:8px; justify-content:flex-end;"><button class="danger" type="button" data-cancel-own-availability-request="${request.id}">Cancel / Delete approved request</button></div>` : ''}
              </div>
            `).join('') || '<div class="muted">No completed availability/PTO requests yet.</div>'}
            ${hideSwapRequests ? '' : `
              <h3>Completed swap requests</h3>
              ${completedSwapRequests.map((request) => `
                <div class="card">
                  <div class="muted">${escapeHtml(getAgent(request.fromAgentId)?.name || 'Unknown')} → ${escapeHtml(getAgent(request.toAgentId)?.name || 'Unknown')}</div>
                  <div class="muted">From shift: ${escapeHtml(getSwapRequestShiftLabel(request, 'from'))}</div>
                  <div class="muted">To shift: ${escapeHtml(getSwapRequestShiftLabel(request, 'to'))}</div>
                  <div class="muted">Approved: ${escapeHtml(request.completedAt ? new Date(request.completedAt).toLocaleString() : (request.requestedAt ? new Date(request.requestedAt).toLocaleString() : 'Unknown'))}</div>
                </div>
              `).join('') || '<div class="muted">No completed swap requests yet.</div>'}
            `}
          </div>
        </details>
      </div>
    </div>
  `;

  bindEvents();
}

function renderEmailOutboxPage(currentUser) {
  const isAdminView = isAdminUser(currentUser);
  if (!isAdminView || getCurrentUserDepartmentScope() === 'Box Office') {
    root.innerHTML = `
      <div class="app">
        <div class="panel">
          <h1>Email outbox</h1>
          <p class="muted">This page is available for admin accounts only.</p>
          <a href="index.html" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">Back to dashboard</button></a>
        </div>
      </div>
    `;
    document.getElementById('logout-btn')?.addEventListener('click', () => {
      clearSession();
      render();
    });
    return;
  }

  const emailOutboxMessages = [...loadEmailOutbox()].sort((left, right) => (right.createdAt || '').localeCompare(left.createdAt || ''));

  root.innerHTML = `
    <div class="app">
      <div class="row" style="justify-content:space-between; align-items:flex-start; margin-bottom:16px;">
        <div>
          <h1>Email outbox</h1>
          <p class="muted">Review email notifications sent by the scheduler.</p>
        </div>
        <div class="row">
          ${renderAdminNavigationLinks({ includeExport: true })}
          ${renderUserNavChip(currentUser)}
          <button id="logout-btn" class="secondary" type="button">Log out</button>
        </div>
      </div>

      <div class="panel">
        <div class="row" style="justify-content:space-between; align-items:center; margin-bottom:8px;">
          <h2 style="margin:0;">Messages</h2>
          <button id="clear-email-outbox" class="secondary" type="button">Clear outbox</button>
        </div>
        <div class="muted" style="margin-bottom:8px;">${emailOutboxMessages.length} message${emailOutboxMessages.length === 1 ? '' : 's'}</div>
        <div class="request-list" style="margin-top:12px;">
          ${emailOutboxMessages.map((message) => `
            <div class="card">
              <div><strong>To:</strong> ${escapeHtml(message.to || 'Unknown')}</div>
              <div><strong>Subject:</strong> ${escapeHtml(message.subject || 'No subject')}</div>
              <div><strong>Delivery:</strong> ${escapeHtml(message.deliveryStatus || 'local-only')}</div>
              <div><strong>Provider:</strong> ${escapeHtml(message.deliveryProvider || 'generic')}</div>
              <div class="muted">Sent: ${escapeHtml(message.createdAt ? new Date(message.createdAt).toLocaleString() : 'Unknown')}</div>
              ${message.deliveredAt ? `<div class="muted">Delivered: ${escapeHtml(new Date(message.deliveredAt).toLocaleString())}</div>` : ''}
              ${message.deliveryError ? `<div class="muted" style="color:#fca5a5;">Delivery error: ${escapeHtml(message.deliveryError)}</div>` : ''}
              <div class="muted" style="margin-top:6px;">${escapeHtml(message.body || '')}</div>
            </div>
          `).join('') || '<div class="muted">No emails sent yet.</div>'}
        </div>
      </div>
    </div>
  `;

  bindEvents();
}

function renderAgentsPage(currentUser) {
  const isAdminView = isAdminUser(currentUser) || isAdminAssistantProfilesUser(currentUser);
  const canEditAgentProfiles = isAdminUser(currentUser) || isAdminAssistantProfilesUser(currentUser);
  if (!isAdminView) {
    root.innerHTML = `
      <div class="app">
        <div class="panel">
          <h1>Agents</h1>
          <p class="muted">This page is available for admin accounts only.</p>
          <a href="index.html" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">Back to dashboard</button></a>
        </div>
      </div>
    `;
    return;
  }

  const visibleAgents = getFilteredAgents();
  const agentSort = state.ui.agentSort === 'team' ? 'team' : 'name';
  const sortedAgents = [...visibleAgents].sort((left, right) => {
    if (agentSort === 'team') {
      const teamCompare = String(left.team || '').localeCompare(String(right.team || ''), undefined, { sensitivity: 'base' });
      if (teamCompare !== 0) return teamCompare;
    }
    return String(left.name || '').localeCompare(String(right.name || ''), undefined, { sensitivity: 'base' });
  });
  const currentWeekReference = getCurrentLocalIsoDate();

  root.innerHTML = `
    <div class="app">
      <div class="row" style="justify-content:space-between; align-items:flex-start; margin-bottom:16px;">
        <div>
          <h1>Agents</h1>
          <p class="muted">${canEditAgentProfiles && !isAdminUser(currentUser) ? 'Edit agent profile details.' : 'Manage agent records, team assignments, and pay rates.'}</p>
        </div>
        <div class="row">
          ${renderAdminNavigationLinks({ includeExport: true })}
          ${renderUserNavChip(currentUser)}
          <button id="logout-btn" class="secondary" type="button">Log out</button>
        </div>
      </div>

      <div class="panel">
        <div class="row" style="justify-content:space-between; margin-bottom:6px;">
          <h2 style="margin:0;">Agents</h2>
        </div>
        <div class="row" style="margin-bottom:6px; gap:8px; flex-wrap:wrap; align-items:center;">
          <input id="agent-search" placeholder="Search agents" value="${escapeHtml(state.ui.agentSearch)}" />
          <select id="agent-sort" style="max-width:220px;">
            <option value="name" ${agentSort === 'name' ? 'selected' : ''}>Sort: Name (A-Z)</option>
            <option value="team" ${agentSort === 'team' ? 'selected' : ''}>Sort: Team</option>
          </select>
        ${canEditAgentProfiles ? `<form id="bulk-agent-edit-form" class="row" style="margin:0; gap:8px; flex-wrap:wrap; align-items:center;">
          <strong style="white-space:nowrap;">Bulk edit selected:</strong>
          <select name="team">
            <option value="">Keep team</option>
            ${getTeamCatalog().map((team) => `<option value="${escapeHtml(team)}">${escapeHtml(team)}</option>`).join('')}
          </select>
          <select name="employmentType" aria-label="Bulk edit employment type">
            <option value="">Keep employment type</option>
            <option value="Full Time">Full Time</option>
            <option value="Part Time">Part Time</option>
          </select>
          <select name="managerId">
            <option value="">Keep managed by</option>
            <option value="__clear__">Clear managed by</option>
            ${(Array.isArray(authUsers) ? authUsers : []).filter((user) => (isAdminUser(user) || isTeamLeadUser(user)) && user.isActive !== false).sort((left, right) => String(left.name || left.username || '').localeCompare(String(right.name || right.username || ''))).map((user) => `<option value="${user.id}">${escapeHtml(user.name || user.username || 'Manager')}</option>`).join('')}
          </select>
          <select name="accessRole">
            <option value="">Keep access level</option>
            <option value="${userRoles.agent}">Agent</option>
            <option value="${userRoles.teamLead}">Team lead</option>
          </select>
          <button type="submit" style="white-space:nowrap;">Apply to selected</button>
          <span id="selected-agent-count" class="muted" style="white-space:nowrap;">${selectedAgentIds.size} selected</span>
        </form>` : ''}
          ${canEditAgentProfiles ? `<button id="clear-selected-agents" class="secondary" type="button" style="white-space:nowrap;">Clear selection</button>` : ''}
          ${isAdminUser(currentUser) ? `<button type="button" id="open-add-agent-modal" style="white-space:nowrap;">Add agent</button>` : ''}
        </div>
        <div class="muted" style="margin-bottom:6px;">Email is optional. Agents without an email can sign in with their username and temporary password.</div>
        <div class="agent-list" style="margin-top:8px; display:grid; grid-template-columns:repeat(auto-fit, minmax(260px, 1fr)); gap:6px;">
          ${sortedAgents.map((agent) => `
            <div class="card" style="padding:8px;">
              <div class="stack" style="gap:6px;">
                <div>
                  ${canEditAgentProfiles ? `<label class="row" style="gap:6px; align-items:center; margin-bottom:4px;"><input type="checkbox" data-agent-select="${agent.id}" ${selectedAgentIds.has(Number(agent.id)) ? 'checked' : ''} /><span>Select for bulk edit</span></label>` : ''}
                  <div><strong>Name:</strong> ${escapeHtml(agent.name)}</div>
                  <div><strong>Access level:</strong> ${escapeHtml(getUserRoleLabel(getUserByAgentId(agent.id)?.role || userRoles.agent))}</div>
                  <div><strong>Team:</strong> <span class="chip" style="${getTeamBadgeStyle(agent.team)}">${escapeHtml(agent.team || teamOptions[0])}</span></div>
                  <div><strong>Department:</strong> ${escapeHtml(agent.department || 'Not set')}</div>
                  <div><strong>Employment Type:</strong> ${escapeHtml(normalizeEmploymentType(agent.employmentType) || 'Not set')}</div>
                  <div><strong>Email:</strong> ${escapeHtml(getAgentAccountEmail(agent.id) || 'No login email')}</div>
                  <div><strong>Managed by:</strong> ${escapeHtml(getAgentManagerSummary(agent))}</div>
                  <div><strong>Pay rate:</strong> $${escapeHtml(Number(agent.payRate || 0).toFixed(2))}/hr</div>
                  <div><strong>Pronouns:</strong> ${escapeHtml(normalizePronouns(agent.pronouns) || 'Not set')}</div>
                  <div><strong>Shiftboard ID:</strong> ${escapeHtml(normalizeShiftboardId(agent.shiftboardId) || 'Not set')}</div>
                  <div><strong>Targets:</strong> shifts/week max ${escapeHtml(agent.maxShiftsPerWeek ?? 'Not set')}, in-office max ${escapeHtml(agent.maxInOfficeShifts ?? 'Not set')}</div>
                </div>
                <div class="row" style="gap:4px; justify-content:flex-end; flex-wrap:nowrap;">
                  ${canEditAgentProfiles ? `<button class="secondary" type="button" data-edit-agent="${agent.id}" style="padding:4px 7px; font-size:12px; white-space:nowrap;">Edit agent</button>` : ''}
                  ${isAdminUser(currentUser) ? `<button class="secondary" type="button" data-resend-agent-invite="${agent.id}" style="padding:4px 7px; font-size:12px; white-space:nowrap;">Resend invite</button><button class="danger" data-remove-agent="${agent.id}" type="button" style="padding:4px 7px; font-size:12px; white-space:nowrap;">Remove</button>` : ''}
                </div>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    </div>
  `;

  bindEvents();
}

function getAvailabilityStatusStyles(status) {
  if (status === 'approved') {
    return 'background:#7AACAF; color:#17383B;';
  }
  if (status === 'rejected') {
    return 'background:#4A4A4D; color:#FFFFFF;';
  }
  if (status === 'agent-deleted') {
    return 'background:#4A4A4D; color:#FFFFFF;';
  }
  return 'background:#FDD592; color:#4B3A1F;';
}

function getAvailabilityRequestTypeMeta(request) {
  const unavailabilityType = String(request?.unavailabilityType || '').trim();
  const recurrenceType = String(request?.recurrenceType || '').trim().toLowerCase();
  if (unavailabilityType === 'PTO') {
    return {
      key: 'pto',
      label: 'PTO',
      style: 'background:#AB5C57; color:#FFF1EF; border:1px solid rgba(255,255,255,0.2);'
    };
  }
  if (recurrenceType === 'weekly') {
    return {
      key: 'availability-recurring',
      label: 'Repeating availability',
      style: 'background:#D6C7E8; color:#3D2F52; border:1px solid rgba(61,47,82,0.24);'
    };
  }
  return {
    key: 'availability-once',
    label: 'One-time availability',
    style: 'background:#F4A997; color:#4A2F2A; border:1px solid rgba(74,47,42,0.2);'
  };
}

function compareAvailabilityRequestTypes(left, right) {
  const typeOrder = ['pto', 'availability-once', 'availability-recurring'];
  return typeOrder.indexOf(getAvailabilityRequestTypeMeta(left).key)
    - typeOrder.indexOf(getAvailabilityRequestTypeMeta(right).key);
}

function getAvailabilityCalendarCells(monthValue, requests) {
  const normalizedMonth = monthValue || getCurrentLocalMonthValue();
  const monthStart = new Date(`${normalizedMonth}-01T00:00:00`);
  if (Number.isNaN(monthStart.getTime())) {
    return { label: 'Invalid month', cells: [] };
  }

  const year = monthStart.getFullYear();
  const month = monthStart.getMonth();
  const firstWeekDay = (monthStart.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const requestsByDate = (Array.isArray(requests) ? requests : []).reduce((acc, request) => {
    const key = (request.unavailableDate || '').slice(0, 10) || (request.requestedAt || '').slice(0, 10);
    if (!key) return acc;
    acc[key] = acc[key] || [];
    acc[key].push(request);
    return acc;
  }, {});
  Object.values(requestsByDate).forEach((dateRequests) => {
    dateRequests.sort(compareAvailabilityRequestTypes);
  });

  const cells = [];
  for (let index = 0; index < firstWeekDay; index += 1) {
    cells.push({ key: `empty-start-${index}`, empty: true });
  }

  for (let day = 1; day <= daysInMonth; day += 1) {
    const isoDate = `${normalizedMonth}-${String(day).padStart(2, '0')}`;
    cells.push({
      key: isoDate,
      empty: false,
      day,
      date: isoDate,
      requests: requestsByDate[isoDate] || []
    });
  }

  while (cells.length % 7 !== 0) {
    cells.push({ key: `empty-end-${cells.length}`, empty: true });
  }

  return {
    label: monthStart.toLocaleDateString('en-US', { timeZone: appTimeZone, month: 'long', year: 'numeric' }),
    cells
  };
}

function renderAvailabilityRequestsPage(currentUser) {
  const isAdminView = canManageAvailability(currentUser);
  if (!isAdminView) {
    root.innerHTML = `
      <div class="app">
        <div class="panel">
          <h1>Availability requests</h1>
          <p class="muted">This page is available for admin accounts only.</p>
          <a href="index.html" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">Back to dashboard</button></a>
        </div>
      </div>
    `;
    document.getElementById('logout-btn')?.addEventListener('click', () => {
      clearSession();
      render();
    });
    return;
  }

  const allAvailabilityRequests = getAllAvailabilityRequests();
  const departmentScope = getCurrentUserDepartmentScope();
  const visibleAgents = getFilteredAgents();
  const adminVisibleAvailabilityRequests = allAvailabilityRequests.filter(
    (request) => normalizeAvailabilityRequestStatus(request.status) !== 'deleted' && isAgentInDepartmentScope(request.agentId, departmentScope)
  );
  const visibleAvailabilityRequests = [...adminVisibleAvailabilityRequests]
    .sort((left, right) => (right.requestedAt || '').localeCompare(left.requestedAt || ''));
  const visibleSwapRequests = [...(Array.isArray(state.swapRequests) ? state.swapRequests : [])]
    .filter((request) => isAgentInDepartmentScope(request.fromAgentId, departmentScope) || isAgentInDepartmentScope(request.toAgentId, departmentScope))
    .sort((left, right) => (right.requestedAt || '').localeCompare(left.requestedAt || ''));
  const pendingCount = visibleAvailabilityRequests.filter((request) => request.status === 'pending').length;
  const pendingSwapCount = visibleSwapRequests.filter((request) => request.status === 'pending').length;
  const allRequestFilters = {
    from: state.ui.availabilityAllFrom || '',
    to: state.ui.availabilityAllTo || '',
    agentId: state.ui.availabilityAllAgentId || 'All',
    status: state.ui.availabilityAllStatus || 'All',
    type: state.ui.availabilityAllType || 'All'
  };
  const swapRequestFilters = {
    from: state.ui.availabilitySwapFrom || '',
    to: state.ui.availabilitySwapTo || '',
    agentId: state.ui.availabilitySwapAgentId || 'All',
    status: state.ui.availabilitySwapStatus || 'All'
  };
  const hideAllRequests = Boolean(state.ui.availabilityAllRequestsHidden);
  const hideSwapRequests = Boolean(state.ui.availabilitySwapRequestsHidden);
  const visibleAvailabilityRequestsForList = filterAvailabilityRequestsForAdminList(visibleAvailabilityRequests, allRequestFilters);
  const groupedAvailabilityRequestsForList = groupAvailabilityRequestsForAdminList(visibleAvailabilityRequestsForList);
  const visibleSwapRequestsForList = filterSwapRequestsForAdminList(visibleSwapRequests, swapRequestFilters);
  const filteredPendingCount = groupedAvailabilityRequestsForList.filter((entry) => normalizeAvailabilityRequestStatus(entry.status) === 'pending').length;
  const filteredPendingSwapCount = visibleSwapRequestsForList.filter((request) => getSwapRequestFilterStatus(request) === 'pending').length;
  const selectedMonth = state.ui.availabilityCalendarMonth || getCurrentLocalMonthValue();
  const calendarData = getAvailabilityCalendarCells(selectedMonth, visibleAvailabilityRequests);
  const allBlackoutDates = getBlackoutDatesForScope(departmentScope);
  const monthBlackoutDates = allBlackoutDates
    .filter((dateValue) => String(dateValue || '').startsWith(`${selectedMonth}-`))
    .sort((left, right) => left.localeCompare(right));
  const agentsByName = [...getAgentCatalogForUi()].sort((left, right) => String(left?.name || '').localeCompare(String(right?.name || ''), undefined, { sensitivity: 'base' }));
  const publicAvailabilityLink = getPublicAvailabilityViewUrl();

  root.innerHTML = `
    <div class="app">
      <div class="row" style="justify-content:space-between; align-items:flex-start; margin-bottom:16px;">
        <div>
          <h1>Availability requests</h1>
          <p class="muted">Review all submitted requests by date and manage approvals.</p>
        </div>
        <div class="row">
          ${renderAdminNavigationLinks({ includeExport: true })}
          ${renderUserNavChip(currentUser)}
          <button id="logout-btn" class="secondary" type="button">Log out</button>
        </div>
      </div>

      <div class="row" style="align-items:stretch; gap:16px; flex-wrap:wrap; margin-bottom:16px;">
        <div class="panel" style="flex:1; min-width:320px; margin-bottom:0;">
          <h2>Share agent availability page</h2>
          <p class="muted">Share one link so agents can view availability and PTO requests, see blackout dates, and submit new requests. Personal links show each agent their own requests by name and other agents anonymously.</p>
          <div class="row" style="flex-wrap:wrap; gap:8px; margin-bottom:8px; align-items:center;">
            <select id="availability-public-link-agent" style="max-width:260px;">
              <option value="">All agents (no names shown)</option>
              ${agentsByName.map((agent) => `<option value="${agent.id}">${escapeHtml(agent.name)}</option>`).join('')}
            </select>
            <input id="availability-public-link" type="text" value="${escapeHtml(publicAvailabilityLink)}" readonly style="flex:1 1 280px; min-width:220px; width:auto;" />
            <button id="availability-public-link-copy" class="secondary" type="button">Copy link</button>
            <a id="availability-public-link-open" href="${escapeHtml(publicAvailabilityLink)}" target="_blank" rel="noopener" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">Open page</button></a>
          </div>
        </div>
      </div>

      <div class="panel" style="margin-bottom:16px;">
        <div class="row" style="justify-content:space-between; align-items:center; margin-bottom:10px;">
          <h2 style="margin:0;">Request calendar (${escapeHtml(calendarData.label)})</h2>
          <input id="availability-calendar-month" type="month" value="${escapeHtml(selectedMonth)}" />
        </div>
        <div class="row" style="gap:8px; margin-bottom:10px;">
          <span class="chip" style="background:#FDD592; color:#4B3A1F; border:1px solid rgba(0,0,0,0.2);">Pending</span>
          <span class="chip" style="background:#7AACAF; color:#17383B; border:1px solid rgba(255,255,255,0.2);">Approved</span>
          <span class="chip" style="background:#4A4A4D; color:#FFFFFF; border:1px solid rgba(255,255,255,0.2);">Denied</span>
          <span class="chip" style="background:#AB5C57; color:#FFF1EF; border:1px solid rgba(255,255,255,0.2);">PTO</span>
          <span class="chip" style="background:#F4A997; color:#4A2F2A; border:1px solid rgba(74,47,42,0.2);">One-time availability</span>
          <span class="chip" style="background:#D6C7E8; color:#3D2F52; border:1px solid rgba(61,47,82,0.24);">Repeating availability</span>
          <span class="chip" style="background:#000; color:#fff; border:1px solid rgba(255,255,255,0.2);">Blackout date</span>
        </div>
        <div style="display:grid; grid-template-columns:repeat(7, minmax(0, 1fr)); gap:8px; margin-bottom:8px;">
          ${days.map((dayLabel) => `<div class="muted" style="text-align:center;">${dayLabel}</div>`).join('')}
        </div>
        <div style="display:grid; grid-template-columns:repeat(7, minmax(0, 1fr)); gap:8px;">
          ${calendarData.cells.map((cell) => {
            if (cell.empty) {
              return '<div class="card" style="min-height:96px; opacity:0.25;"></div>';
            }
            const blackoutDate = isBlackoutDate(cell.date);
            return `
              <div class="card" data-view-availability-date="${escapeHtml(cell.date)}" title="View requests for ${escapeHtml(cell.date)}" style="min-height:96px; padding:8px; cursor:pointer; ${blackoutDate ? 'border-color:#000; box-shadow:inset 0 0 0 1px rgba(0,0,0,0.55);' : ''}">
                <div style="font-weight:600; margin-bottom:6px;">${cell.day}</div>
                ${blackoutDate ? '<div class="chip" style="margin-bottom:6px; background:#000; color:#fff; border:1px solid rgba(255,255,255,0.2);">Blackout date</div>' : ''}
                <div style="display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:4px;">
                  ${(cell.requests || []).map((request) => {
                    const typeMeta = getAvailabilityRequestTypeMeta(request);
                    const statusValue = normalizeAvailabilityRequestStatus(request?.status);
                    const displayStyle = statusValue === 'pending'
                      ? 'background:#FDD592; color:#4B3A1F; border:1px solid rgba(75,58,31,0.25);'
                      : statusValue === 'rejected'
                        ? 'background:#4A4A4D; color:#FFFFFF; border:1px solid rgba(255,255,255,0.2);'
                        : typeMeta.style;
                    return `
                    <div data-view-availability-request="${request.id}" title="${escapeHtml((getAgent(request.agentId)?.name || 'Unknown'))} - ${escapeHtml(typeMeta.label)}" style="min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; padding:3px 6px; border-radius:999px; font-size:12px; cursor:pointer; ${displayStyle}">
                      ${escapeHtml(getAgent(request.agentId)?.name || 'Unknown')} &bull; ${escapeHtml(typeMeta.label)}
                    </div>
                  `;
                  }).join('')}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(320px, 1fr)); gap:16px; margin-bottom:16px; align-items:start;">
        <div class="panel">
          <h2>Blackout dates</h2>
          <p class="muted">Agents cannot submit time-off requests for these dates. Enter one date per line.${departmentScope ? ` These dates only apply to ${escapeHtml(departmentScope)}.` : ' These dates apply to every department.'}</p>
          <form id="admin-blackout-dates-form" class="stack" style="margin-top:10px;">
            <textarea name="blackoutDates" rows="6" placeholder="2026-12-24&#10;2026-12-25">${escapeHtml(getBlackoutDatesForScope(departmentScope).join('\n'))}</textarea>
            <div class="row" style="justify-content:flex-end;">
              <button type="submit">Save blackout dates</button>
            </div>
          </form>
          <div class="row" style="gap:8px; flex-wrap:wrap; margin-top:10px;">
            ${normalizeBlackoutDateEntries(state.blackoutDates).filter((entry) => isDateEntryInDepartmentScope(entry.department, departmentScope)).map((entry) => `<span class="chip" style="display:inline-flex; align-items:center; gap:6px; background:#000; color:#fff; border:1px solid rgba(255,255,255,0.2);">${escapeHtml(entry.date)}<select data-blackout-department-select="${escapeHtml(entry.date)}|${escapeHtml(entry.department)}" style="padding:2px 4px; font-size:12px; border-radius:6px; background:#000; color:#fff;"><option value="" ${!entry.department ? 'selected' : ''}>All departments</option>${departmentOptions.map((department) => `<option value="${department}" ${entry.department === department ? 'selected' : ''}>${escapeHtml(department)}</option>`).join('')}</select><button type="button" class="danger" data-remove-blackout-date="${escapeHtml(entry.date)}|${escapeHtml(entry.department)}" style="padding:4px 8px;">Remove</button></span>`).join('') || '<span class="muted">No blackout dates yet.</span>'}
          </div>
        </div>

        <div id="manual-availability-modal" style="display:none; position:fixed; inset:0; z-index:9999; align-items:center; justify-content:center; padding:16px; background:rgba(2,6,23,0.72);">
          <div class="panel" style="width:min(720px, 100%); max-height:90vh; overflow:auto; margin:0;">
            <div class="row" style="justify-content:space-between; align-items:center;">
          <h2>Add availability or PTO manually</h2>
              <button id="close-manual-availability-modal" class="secondary" type="button" aria-label="Close">Close</button>
            </div>
          <p class="muted">Create pending PTO, one-time availability, or recurring weekly availability entries for an agent. An admin must approve them.</p>
          <form id="add-manual-pto-form" class="stack" style="margin-top:10px;">
            <label style="display:flex; flex-direction:column; gap:6px;">
              <span>Request type</span>
              <select name="requestKind" required>
                <option value="one-time-availability">One-time availability</option>
                <option value="repeating-availability">Repeating availability</option>
                <option value="vacation-time">Vacation time</option>
              </select>
            </label>
            <label style="display:flex; flex-direction:column; gap:6px;">
              <span>Agent</span>
              <select name="agentId" required>
                <option value="">Select agent</option>
                ${agentsByName.map((agent) => `<option value="${agent.id}">${escapeHtml(agent.name)}</option>`).join('')}
              </select>
            </label>
            <div id="admin-one-time-fields" class="stack">
              <div class="row" style="flex-wrap:wrap;">
                <label style="display:flex; flex-direction:column; gap:6px; min-width:200px; flex:1;"><span>Date</span><input name="oneTimeDate" type="date" /></label>
                <label style="display:flex; flex-direction:column; gap:6px; min-width:160px; flex:1;"><span>Start time</span><input name="oneTimeStart" type="time" /></label>
                <label style="display:flex; flex-direction:column; gap:6px; min-width:160px; flex:1;"><span>End time</span><input name="oneTimeEnd" type="time" /></label>
              </div>
            </div>
            <div id="admin-repeating-fields" class="stack" style="display:none;">
              <div class="row" style="flex-wrap:wrap;">
                <div role="group" aria-label="Days of the week" style="display:flex; flex-direction:column; gap:6px; min-width:200px; flex:1;">
                  <span>Days of the week</span>
                  <div class="row" style="gap:8px; flex-wrap:wrap;">
                    ${days.map((day) => `<label class="row" style="gap:4px; white-space:nowrap;"><input type="checkbox" name="repeatingDays" value="${escapeHtml(day)}" /><span>${escapeHtml(day)}</span></label>`).join('')}
                  </div>
                </div>
                <label style="display:flex; flex-direction:column; gap:6px; min-width:200px; flex:1;"><span>Start date</span><input name="repeatingStartDate" type="date" /></label>
                <label style="display:flex; flex-direction:column; gap:6px; min-width:200px; flex:1;"><span>End date</span><input name="repeatingEndDate" type="date" /></label>
                <label style="display:flex; flex-direction:column; gap:6px; min-width:160px; flex:1;"><span>Start time</span><input name="repeatingStartTime" type="time" /></label>
                <label style="display:flex; flex-direction:column; gap:6px; min-width:160px; flex:1;"><span>End time</span><input name="repeatingEndTime" type="time" /></label>
              </div>
            </div>
            <div id="admin-vacation-fields" class="stack" style="display:none;">
              <label style="display:flex; flex-direction:column; gap:6px;"><span>Vacation request type</span><select name="vacationMode"><option value="single-date">Single date</option><option value="date-range">Date range</option></select></label>
              <div id="admin-vacation-single-fields" class="stack"><div class="row" style="flex-wrap:wrap;"><label style="display:flex; flex-direction:column; gap:6px; min-width:200px; flex:1;"><span>Date</span><input name="vacationSingleDate" type="date" /></label><label style="display:flex; flex-direction:column; gap:6px; min-width:160px; flex:1;"><span>Start time</span><input name="vacationSingleStart" type="time" /></label><label style="display:flex; flex-direction:column; gap:6px; min-width:160px; flex:1;"><span>End time</span><input name="vacationSingleEnd" type="time" /></label></div></div>
              <div id="admin-vacation-range-fields" class="stack" style="display:none;"><div class="row" style="flex-wrap:wrap;"><label style="display:flex; flex-direction:column; gap:6px; min-width:200px; flex:1;"><span>Start date</span><input name="vacationRangeStartDate" type="date" /></label><label style="display:flex; flex-direction:column; gap:6px; min-width:200px; flex:1;"><span>End date</span><input name="vacationRangeEndDate" type="date" /></label></div></div>
            </div>
            <input name="note" placeholder="Reason or note" required />
            <label class="row" style="justify-content:flex-start; align-items:center; gap:6px; white-space:nowrap;">
              <input name="sendNotification" type="checkbox" checked />
              <span>Send email notification to agent</span>
            </label>
            <div class="row" style="justify-content:flex-end;">
              <button type="submit">Submit request</button>
            </div>
          </form>
          </div>
        </div>
      </div>

      <div class="panel" style="margin-bottom:16px;">
        <div class="muted">Total requests loaded: ${allAvailabilityRequests.length}</div>
        <div class="muted">Visible requests: ${visibleAvailabilityRequests.length} (${pendingCount} pending)</div>
        <div class="muted">Swap requests: ${visibleSwapRequests.length} (${pendingSwapCount} pending)</div>
        <div class="row" style="margin-top:8px; gap:12px; flex-wrap:wrap;">
          <label class="row" style="justify-content:flex-start; align-items:center; gap:6px; white-space:nowrap;">
            <input id="availability-hide-all-requests" type="checkbox" ${hideAllRequests ? 'checked' : ''} />
            <span>Hide All requests</span>
          </label>
          <label class="row" style="justify-content:flex-start; align-items:center; gap:6px; white-space:nowrap;">
            <input id="availability-hide-swap-requests" type="checkbox" ${hideSwapRequests ? 'checked' : ''} />
            <span>Hide Swap requests</span>
          </label>
        </div>
      </div>

      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(420px, 1fr)); gap:16px; align-items:start;">
      <div class="panel">
        <div class="row" style="justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
          <h2 style="margin:0;">All requests</h2>
          <button id="availability-all-requests-toggle" class="secondary" type="button" title="${hideAllRequests ? 'View requests' : 'Hide requests'}" aria-label="${hideAllRequests ? 'View requests' : 'Hide requests'}">${hideAllRequests ? '\u25B6' : '\u25BC'}</button>
        </div>
        ${hideAllRequests ? '<div class="muted" style="margin-top:10px;">All requests are hidden.</div>' : `
        <div class="row" style="margin-top:10px; margin-bottom:8px; flex-wrap:wrap; gap:8px; align-items:flex-end;">
          <label style="display:flex; flex-direction:column; gap:4px;">
            <span class="muted">Date range from</span>
            <input id="availability-all-from-filter" type="date" value="${escapeHtml(allRequestFilters.from)}" />
          </label>
          <label style="display:flex; flex-direction:column; gap:4px;">
            <span class="muted">Date range to</span>
            <input id="availability-all-to-filter" type="date" value="${escapeHtml(allRequestFilters.to)}" />
          </label>
          <label style="display:flex; flex-direction:column; gap:4px;">
            <span class="muted">Agent</span>
            <select id="availability-all-agent-filter" style="max-width:220px;">
              <option value="All" ${allRequestFilters.agentId === 'All' ? 'selected' : ''}>All agents</option>
              ${visibleAgents.map((agent) => `<option value="${agent.id}" ${String(allRequestFilters.agentId) === String(agent.id) ? 'selected' : ''}>${escapeHtml(agent.name)}</option>`).join('')}
            </select>
          </label>
          <label style="display:flex; flex-direction:column; gap:4px;">
            <span class="muted">Status</span>
            <select id="availability-all-status-filter" style="max-width:220px;">
              <option value="All" ${allRequestFilters.status === 'All' ? 'selected' : ''}>All statuses</option>
              <option value="pending" ${allRequestFilters.status === 'pending' ? 'selected' : ''}>Pending</option>
              <option value="approved" ${allRequestFilters.status === 'approved' ? 'selected' : ''}>Approved</option>
              <option value="rejected" ${allRequestFilters.status === 'rejected' ? 'selected' : ''}>Rejected</option>
              <option value="agent-deleted" ${allRequestFilters.status === 'agent-deleted' ? 'selected' : ''}>Agent canceled</option>
            </select>
          </label>
          <label style="display:flex; flex-direction:column; gap:4px;">
            <span class="muted">Request type</span>
            <select id="availability-all-type-filter" style="max-width:220px;">
              <option value="All" ${allRequestFilters.type === 'All' ? 'selected' : ''}>All types</option>
              <option value="pto" ${allRequestFilters.type === 'pto' ? 'selected' : ''}>PTO</option>
              <option value="availability-once" ${allRequestFilters.type === 'availability-once' ? 'selected' : ''}>One-time availability</option>
              <option value="availability-recurring" ${allRequestFilters.type === 'availability-recurring' ? 'selected' : ''}>Repeating availability</option>
            </select>
          </label>
          <button id="availability-all-filters-apply" type="button">Apply filters</button>
          <button id="availability-all-filters-reset" class="secondary" type="button">Reset filters</button>
        </div>
        <div class="muted">Visible after filters: ${groupedAvailabilityRequestsForList.length} (${filteredPendingCount} pending)</div>
        <div class="row" style="margin-top:10px; gap:8px; flex-wrap:wrap; align-items:center;">
          <label class="row" style="justify-content:flex-start; align-items:center; gap:6px; white-space:nowrap;">
            <input id="availability-select-all-requests" type="checkbox" ${groupedAvailabilityRequestsForList.length === 0 ? 'disabled' : ''} />
            <span>Select all</span>
          </label>
          <span id="availability-selected-count" class="muted">0 selected</span>
          <button id="availability-approve-selected" class="success" type="button" disabled>Approve selected</button>
          <button id="availability-deny-selected" class="danger" type="button" disabled>Deny selected</button>
          <button id="availability-delete-selected" class="danger" type="button" disabled>Delete selected</button>
        </div>
        <div class="request-list" style="margin-top:12px;">
          ${groupedAvailabilityRequestsForList.map((entry) => {
            const request = entry.representativeRequest;
            const requestStatus = normalizeAvailabilityRequestStatus(entry.status);
            const typeMeta = getAvailabilityRequestTypeMeta(request);
            const requestIdsValue = entry.requestIds.join(',');
            const rangeText = entry.kind === 'recurring-group'
              ? `${entry.rangeStart || request.unavailableDate || 'Not set'} to ${entry.rangeEnd || request.unavailableDate || 'Not set'} â€¢ ${entry.occurrenceCount} date${entry.occurrenceCount === 1 ? '' : 's'}`
              : `${request.unavailableDate || 'Not set'} â€¢ ${request.unavailableStart || '--:--'} - ${request.unavailableEnd || '--:--'}`;
            return `
            <div class="card" data-view-availability-request="${request.id}" style="border-left:4px solid ${requestStatus === 'approved' ? '#7AACAF' : requestStatus === 'rejected' || requestStatus === 'agent-deleted' ? '#4A4A4D' : '#FDD592'}; padding:10px 12px; cursor:pointer;">
              <div class="row" style="justify-content:space-between; align-items:flex-start; gap:10px;">
                <div class="row" style="align-items:flex-start; gap:10px; flex:1;">
                  <input type="checkbox" data-select-availability-request-ids="${requestIdsValue}" data-select-availability-request-status="${requestStatus}" aria-label="Select ${escapeHtml(getAgent(request.agentId)?.name || 'Unknown')} request" style="margin-top:4px;" />
                  <div>
                  <div style="margin-bottom:4px;"><span class="chip" style="${typeMeta.style}">${escapeHtml(typeMeta.label)}</span></div>
                  <div class="row" style="gap:8px; align-items:center; flex-wrap:wrap; margin-bottom:2px;">
                    <strong>${escapeHtml(getAgent(request.agentId)?.name || 'Unknown')}</strong>
                    ${entry.kind === 'recurring-group' ? `<span class="muted">Recurring series</span>` : ''}
                  </div>
                  <div class="muted">${escapeHtml(rangeText)} â€¢ ${escapeHtml(entry.kind === 'recurring-group' ? 'Repeats weekly' : getAvailabilityRecurrenceLabel(request))}</div>
                  <div class="muted">Time window: ${escapeHtml(formatTimeRange(request.unavailableStart || '--:--', request.unavailableEnd || '--:--'))}</div>
                  <div class="muted">Submitted ${escapeHtml(entry.requestedAt ? new Date(entry.requestedAt).toLocaleString() : 'Unknown')}</div>
                  ${requestStatus === 'agent-deleted' && request.agentDeletedAt ? `<div class="muted">${request.agentCanceledAfterApproval ? 'Agent canceled this approved request' : 'Agent canceled this request'} on ${escapeHtml(new Date(request.agentDeletedAt).toLocaleString())}</div>` : ''}
                  ${request.note ? `<div class="muted" style="margin-top:2px;">Note: ${escapeHtml(request.note)}</div>` : ''}
                  </div>
                </div>
                <span class="status-badge ${requestStatus}" style="${requestStatus === 'agent-deleted' ? 'background:#4A4A4D; color:#FFFFFF;' : ''}">${escapeHtml(getAvailabilityRequestStatusLabel(requestStatus))}</span>
              </div>
              <div class="row" style="margin-top:6px; gap:6px; flex-wrap:wrap;">
                ${requestStatus === 'pending' ? `<button class="success" data-approve-availability-request-ids="${requestIdsValue}" style="padding:5px 8px; font-size:12px;">Approve</button>` : ''}
                ${requestStatus === 'pending' ? `<button class="danger" data-reject-availability-request-ids="${requestIdsValue}" style="padding:5px 8px; font-size:12px;">Deny</button>` : ''}
                ${entry.kind === 'single' && requestStatus === 'approved' && String(request.unavailabilityType || '').trim() === 'PTO' ? `<button class="secondary" data-edit-availability-request="${request.id}" style="padding:5px 8px; font-size:12px;">Edit</button>` : ''}
                <button class="danger" data-delete-availability-request-ids="${requestIdsValue}" style="padding:5px 8px; font-size:12px;">Delete</button>
              </div>
            </div>
          `;
          }).join('') || '<div class="muted">No unavailability requests yet.</div>'}
        </div>
        `}
      </div>

      <div class="panel" style="margin-top:0;">
        <div class="row" style="justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
          <h2 style="margin:0;">Swap requests</h2>
          <button id="availability-swap-requests-toggle" class="secondary" type="button" title="${hideSwapRequests ? 'View swap requests' : 'Hide swap requests'}" aria-label="${hideSwapRequests ? 'View swap requests' : 'Hide swap requests'}">${hideSwapRequests ? '\u25B6' : '\u25BC'}</button>
        </div>
        ${hideSwapRequests ? '<div class="muted" style="margin-top:10px;">Swap requests are hidden.</div>' : `
        <div class="row" style="margin-top:10px; margin-bottom:8px; flex-wrap:wrap; gap:8px; align-items:flex-end;">
          <label style="display:flex; flex-direction:column; gap:4px;">
            <span class="muted">Date range from</span>
            <input id="availability-swap-from-filter" type="date" value="${escapeHtml(swapRequestFilters.from)}" />
          </label>
          <label style="display:flex; flex-direction:column; gap:4px;">
            <span class="muted">Date range to</span>
            <input id="availability-swap-to-filter" type="date" value="${escapeHtml(swapRequestFilters.to)}" />
          </label>
          <label style="display:flex; flex-direction:column; gap:4px;">
            <span class="muted">Agent</span>
            <select id="availability-swap-agent-filter" style="max-width:220px;">
              <option value="All" ${swapRequestFilters.agentId === 'All' ? 'selected' : ''}>All agents</option>
              ${visibleAgents.map((agent) => `<option value="${agent.id}" ${String(swapRequestFilters.agentId) === String(agent.id) ? 'selected' : ''}>${escapeHtml(agent.name)}</option>`).join('')}
            </select>
          </label>
          <label style="display:flex; flex-direction:column; gap:4px;">
            <span class="muted">Status</span>
            <select id="availability-swap-status-filter" style="max-width:220px;">
              <option value="All" ${swapRequestFilters.status === 'All' ? 'selected' : ''}>All statuses</option>
              <option value="pending" ${swapRequestFilters.status === 'pending' ? 'selected' : ''}>Pending</option>
              <option value="approved" ${swapRequestFilters.status === 'approved' ? 'selected' : ''}>Approved</option>
              <option value="rejected" ${swapRequestFilters.status === 'rejected' ? 'selected' : ''}>Rejected</option>
            </select>
          </label>
          <button id="availability-swap-filters-apply" type="button">Apply filters</button>
          <button id="availability-swap-filters-reset" class="secondary" type="button">Reset filters</button>
        </div>
        <div class="muted">Visible after filters: ${visibleSwapRequestsForList.length} (${filteredPendingSwapCount} pending)</div>
        <div class="request-list" style="margin-top:12px;">
          ${visibleSwapRequestsForList.map((request) => {
            const fromAgent = getAgent(request.fromAgentId)?.name || 'Unknown';
            const toAgent = getAgent(request.toAgentId)?.name || 'Unknown';
            const swapFilterStatus = getSwapRequestFilterStatus(request);
            return `
              <div class="card" style="border-left:4px solid ${request.status === 'completed' ? '#7AACAF' : request.status === 'rejected' ? '#4A4A4D' : '#FDD592'};">
                <div class="row" style="justify-content:space-between; align-items:flex-start; gap:8px;">
                  <div>
                    <strong>${escapeHtml(fromAgent)} â†’ ${escapeHtml(toAgent)}</strong>
                    <div class="muted">From shift: ${escapeHtml(getSwapRequestShiftLabel(request, 'from'))}</div>
                    <div class="muted">To shift: ${escapeHtml(getSwapRequestShiftLabel(request, 'to'))}</div>
                    <div class="muted">Approval state: ${escapeHtml(getSwapApprovalText(request))}</div>
                    <div class="muted">Submitted: ${escapeHtml(request.requestedAt ? new Date(request.requestedAt).toLocaleString() : 'Unknown')}</div>
                  </div>
                  <span class="status-badge ${swapFilterStatus}">${swapFilterStatus}</span>
                </div>
              </div>
            `;
          }).join('') || '<div class="muted">No swap requests yet.</div>'}
        </div>
        `}
      </div>
      </div>
    </div>
  `;

  bindEvents();
}

function render() {
  window.clearInterval(projectTimerInterval);
  projectTimerInterval = null;
  captureActiveFormDrafts();
  capturePublicAvailabilityFormDraft();
  syncFromStorage();
  if (isPasswordRecoveryFlowActive) return;
  bindAvailabilitySubmitFallback();
  if (pageMode === 'public-availability-request') {
    renderPublicAvailabilityRequestPage();
    return;
  }
  if (pageMode === 'public-availability-view') {
    renderPublicAvailabilityViewPage();
    return;
  }
  if (pageMode === 'public-policies') {
    renderPoliciesPage(getCurrentUser(), { publicView: true });
    return;
  }
  const currentUser = getCurrentUser();
  if (!currentUser) {
    renderLoginPage();
    return;
  }
  if (isAgentLikeUser(currentUser) && !state.agents.some((agent) => agent.id === Number(currentUser.agentId))) {
    clearSession();
    renderLoginPage('Your linked agent profile no longer exists. Contact an admin.');
    return;
  }
  if (currentUser.mustChangePassword) {
    renderFirstLoginPasswordSetupPage(currentUser);
    return;
  }
  if (isAgentLikeUser(currentUser) && isAgentPasswordExpired(currentUser)) {
    renderFirstLoginPasswordSetupPage(currentUser, {
      title: 'Reset your password',
      description: `Your password has expired after ${agentPasswordMaxAgeDays} days. Create a new password to continue.`
    });
    return;
  }
  applyAccessForUser(currentUser);
  showPendingDashboardMessagePopup(currentUser);
  showPendingCancellationPopup(currentUser);

  if (pageMode === 'profile') {
    renderProfilePage(currentUser);
    return;
  }

  if (pageMode === 'email-outbox') {
    renderEmailOutboxPage(currentUser);
    return;
  }

  if (pageMode === 'agents') {
    renderAgentsPage(currentUser);
    return;
  }

  if (pageMode === 'availability-pto-requests') {
    renderAgentAvailabilityPtoRequestsPage(currentUser);
    return;
  }

  if (pageMode === 'request-time-off' && !isAgentUser(currentUser)) {
    renderAgentTimeOffPage(currentUser);
    return;
  }

  if (pageMode === 'availability-requests') {
    renderAvailabilityRequestsPage(currentUser);
    return;
  }

  if (pageMode === 'admin-options') {
    renderAdminOptionsPage(currentUser);
    return;
  }

  if (pageMode === 'policies') {
    renderPoliciesPage(currentUser);
    return;
  }

  if (pageMode === 'resources') {
    renderResourcesPage(currentUser);
    return;
  }

  if (pageMode === 'meeting-follow-ups') {
    renderMeetingFollowUpsPage(currentUser);
    return;
  }

  if (pageMode === 'projects') {
    renderProjectsPage(currentUser);
    return;
  }

  if (pageMode === 'time-tracking-entries') {
    renderTimeTrackingEntriesPage(currentUser);
    return;
  }

  if (pageMode === 'notifications') {
    renderAdminNotificationsPage(currentUser);
    return;
  }

  if (pageMode === 'calendar' && !isAgentUser(currentUser)) {
    renderCalendarPage(currentUser);
    return;
  }

  const spendByDay = getSpendByDay();
  const stats = getAvailabilityStats();
  const visibleAgents = getFilteredAgents();
  const isAgentView = isAgentLikeUser(currentUser);
  if (!isAgentView) {
    state.ui.calendar = {
      ...(state.ui.calendar || {}),
      agentId: 'All',
      role: 'All',
      agentName: '',
      date: '',
      weekReference: state.ui.calendar?.weekReference || '',
      location: 'All',
      search: state.ui.calendar?.search || '',
      day: state.ui.calendar?.day || 'All'
    };
  }
  const viewAgent = getViewAgent();
  const currentAgentId = Number(viewAgent?.id);
  const hideAgentShifts = isAgentUser(currentUser);
  const visibleShifts = isAgentView && !hideAgentShifts ? getAgentViewShifts() : [];
  const sortedVisibleShifts = [...visibleShifts].sort(compareCalendarShiftDisplayOrder);
  const blackoutDates = getBlackoutDatesForScope(getCurrentUserDepartmentScope());
  const plannerWeekReference = getActiveCalendarWeekReference();
  const selectedAgentScheduleWeekReference = state.ui.agentScheduleWeekReference || getCurrentLocalIsoDate();
  const weekDates = getCalendarWeekDates(hideAgentShifts ? selectedAgentScheduleWeekReference : plannerWeekReference);
  const plannerWeekDates = getCalendarWeekDates(plannerWeekReference);
  const plannerWeekLabel = getCalendarWeekLabel(plannerWeekDates);
  const selectedAgentScheduleWeekLabel = getCalendarWeekLabel(weekDates);
  const viewedWeekFullCost = getWeeklySpend(plannerWeekReference, { publishedOnly: true });
  const adminWeeklyShifts = isAgentView
    ? []
    : getFilteredCalendarShifts().filter((shift) => shift.status === shiftStatuses.published && shiftIsInWeek(shift, plannerWeekDates));
  const sortedAdminWeeklyShifts = [...adminWeeklyShifts].sort(compareCalendarShiftDisplayOrder);
  const todayDay = days[(new Date().getDay() + 6) % 7] || 'Mon';
  const selectedAgentScheduleView = ['day', 'week', 'month'].includes(state.ui.agentScheduleView) ? state.ui.agentScheduleView : 'week';
  const selectedAgentScheduleDay = days.includes(state.ui.agentScheduleDay) ? state.ui.agentScheduleDay : todayDay;
  const selectedAgentScheduleMonth = state.ui.agentScheduleMonth || getCurrentLocalMonthValue();
  const monthShifts = sortedVisibleShifts
    .filter((shift) => String(shift.date || '').slice(0, 7) === selectedAgentScheduleMonth)
    .sort((a, b) => {
      const left = `${a.date || ''} ${a.start || ''}`;
      const right = `${b.date || ''} ${b.start || ''}`;
      return left.localeCompare(right);
    });
  const monthHolidayDates = getMonthDateValues(selectedAgentScheduleMonth)
    .map((date) => ({ date, holidays: getHolidaysForDate(date) }))
    .filter((entry) => entry.holidays.length > 0);
  const dashboardMessageBoard = getDashboardMessageBoardState();
  const allowedDashboardMessageTeams = getAllowedDashboardMessageTeamsForUser(currentUser);
  const dashboardMessageTeams = normalizeManagedTeams(dashboardMessageBoard.selectedTeams || [])
    .filter((team) => allowedDashboardMessageTeams.includes(team));

  root.innerHTML = `
    <div class="app">
      <div class="row" style="justify-content:space-between; align-items:flex-start; margin-bottom:16px;">
        <div>
          <h1>${isAgentView ? 'My scheduling view' : 'Agent Scheduling Hub'}</h1>
          <p class="muted">${isAgentView ? 'View your schedule and manage your availability and time off requests.' : 'A fuller staffing workspace for agents, templates, drag-and-drop scheduling, and pay tracking.'}</p>
          <p class="muted">${escapeHtml(getLastSyncStatusText())}</p>
        </div>
        <div class="row">
          ${isAgentView
            ? renderAgentNavigationLinks()
            : renderAdminNavigationLinks({ includeExport: true })}
          ${renderUserNavChip(currentUser)}
          <button id="logout-btn" class="secondary" type="button">Log out</button>
        </div>
      </div>

      ${!isAgentView ? `
        <div class="stats">
          <div class="stat"><strong>${visibleAgents.length}</strong><div class="muted">Agents</div></div>
          <div class="stat"><strong>${getFilteredCalendarShifts().length}</strong><div class="muted">Shifts</div></div>
          <div class="stat"><strong>${stats.available}</strong><div class="muted">Available</div></div>
          <div class="stat"><strong>$${escapeHtml(viewedWeekFullCost.toFixed(2))}</strong><div class="muted">Viewed week cost (published)</div></div>
        </div>` : `
        <div class="panel" style="margin-bottom:12px;">
          <h2 style="margin:0 0 8px;">Employee Hotline</h2>
          <div><strong>(215) 893-1832</strong></div>
          <ul style="margin:8px 0 0 18px; padding:0;">
            <li>Office Opening & Closing Updates, please press 1</li>
            <li>Notify of Call Out or Lateness, please press 2</li>
          </ul>
          <div class="muted" style="margin-top:8px;">Remember to update your contact information, email, SMS/TXT notification or any other preferences by clicking "Account".</div>
          <div class="muted" style="margin-top:6px;"><strong>If you have a picture for your account, you can upload that too.</strong></div>
          <div class="row" style="margin-top:8px;">
            <span class="chip"><strong>Attendance points:</strong>&nbsp;${escapeHtml(normalizeAttendancePoints(getAgent(currentUser.agentId)?.attendancePoints))}</span>
          </div>
        </div>
        `}

      ${isAgentView ? renderDashboardMessageTimeline(dashboardMessageBoard, currentUser) : ''}

      <div class="grid" style="margin-top:16px;${!isAgentView ? ' grid-template-columns:1fr;' : ''}">
        <div class="stack">
          ${!isAgentView && !isAdminAssistantUser(currentUser) && !isAdminAssistantProfilesUser(currentUser) ? `
            <div style="display:grid; gap:12px; grid-template-columns:1fr; align-items:start;">
              <div class="stack">
                <div class="panel">
                  <div class="row" style="justify-content:space-between; align-items:center; margin-bottom:8px;">
                    <h2 style="margin:0;">Weekly planner</h2>
                  </div>
                  <div class="row" style="margin-bottom:8px;">
                    <input id="shift-search" placeholder="Search shifts" value="${escapeHtml(state.ui.calendar?.search || '')}" />
                    <select id="day-filter">
                      <option value="All" ${(state.ui.calendar?.day || 'All') === 'All' ? 'selected' : ''}>All days</option>
                      ${days.map((day) => `<option value="${day}" ${(state.ui.calendar?.day || 'All') === day ? 'selected' : ''}>${day}</option>`).join('')}
                    </select>
                    <button id="weekly-filters-apply" type="button">Apply filters</button>
                    <button id="weekly-filters-reset" class="secondary" type="button">Reset filters</button>
                  </div>
                  <div class="row" style="justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
                    <div>
                      <strong>Week of ${escapeHtml(plannerWeekLabel)}</strong>
                      <div class="muted">Move between weeks without leaving the dashboard.</div>
                      <div class="muted">Full week cost (published): <strong>$${escapeHtml(viewedWeekFullCost.toFixed(2))}</strong></div>
                    </div>
                    <div class="row" style="gap:8px; flex-wrap:wrap;">
                      <button id="weekly-previous-week" class="secondary" type="button">Previous week</button>
                      <button id="weekly-current-week" class="secondary" type="button">Current week</button>
                      <button id="weekly-next-week" class="secondary" type="button">Next week</button>
                      <input id="weekly-week-reference" type="date" value="${escapeHtml(plannerWeekReference)}" />
                    </div>
                  </div>
                  <div class="row" style="gap:8px; align-items:center; flex-wrap:wrap; margin-bottom:8px;">
                      <span class="holiday-calendar-marker" style="padding:5px 7px; border-radius:999px; background:#67E8F9; color:#083344; border:1px solid #22D3EE; font-size:0.72rem;">Holiday</span>
                      <strong class="muted">Roles:</strong>
                      ${getRoleLegendItems().map((role) => `
                        <label class="chip" style="background:${getRoleColor(role)}; color:${getReadableTextColor(getRoleColor(role))}; border:1px solid rgba(255,255,255,0.75); cursor:pointer; margin:0;" title="Click to change color">
                          ${escapeHtml(role)}
                          <input type="color" data-role-color="${escapeHtml(role)}" value="${escapeHtml(getRoleColor(role))}" style="opacity:0; width:0; height:0; padding:0; margin:0; border:0; position:absolute;" />
                        </label>
                      `).join('')}
                      <strong class="muted">Locations:</strong>
                      ${getAgentLocationCatalog().map((location) => `
                        <label class="chip" style="background:${getAgentLocationColor(location)}; color:${getReadableTextColor(getAgentLocationColor(location))}; border:1px solid rgba(255,255,255,0.75); cursor:pointer; margin:0;" title="Click to change color">
                          ${escapeHtml(location)}
                          <input type="color" data-agent-location-color="${escapeHtml(location)}" value="${escapeHtml(getAgentLocationColor(location))}" style="opacity:0; width:0; height:0; padding:0; margin:0; border:0; position:absolute;" />
                        </label>
                      `).join('')}
                  </div>
                  <div class="day-row">
                    ${days.map((day) => `
                      <div class="day-card" data-day="${day}" data-date="${escapeHtml(plannerWeekDates[day]?.iso || '')}">
                        <h4>${day}</h4>
                        <div class="muted">${escapeHtml(plannerWeekDates[day]?.label || '')}</div>
                        ${renderHolidayCalendarMarkers(plannerWeekDates[day]?.iso || '')}
                        ${getBlackoutDateMarker(plannerWeekDates[day]?.iso || '')}
                        ${getAvailabilityCalendarMarkers(plannerWeekDates[day]?.iso || '')}
                        ${renderAdminScheduleDayShifts(sortedAdminWeeklyShifts.filter((shift) => shift.day === day))}
                      </div>
                    `).join('')}
                  </div>
                </div>

                <div class="panel" style="margin-bottom:16px;">
                  <div class="row" style="justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap;">
                    <div>
                      <h2 style="margin:0 0 6px;">Dashboard message board</h2>
                      <div class="muted">Post dashboard updates that selected teams will see when they next log in or refresh.</div>
                    </div>
                    ${dashboardMessageBoard.updatedAt ? `<div class="muted">Last updated ${escapeHtml(new Date(dashboardMessageBoard.updatedAt).toLocaleString())}${dashboardMessageBoard.updatedBy ? ` by ${escapeHtml(dashboardMessageBoard.updatedBy)}` : ''}</div>` : ''}
                  </div>
                  <form id="dashboard-message-board-form" class="stack" style="margin-top:10px;">
                    <textarea name="messageText" rows="3" placeholder="Type the message to show to selected teams." required>${escapeHtml(dashboardMessageBoard.text || '')}</textarea>
                    <div class="row" style="align-items:flex-start; flex-wrap:wrap; gap:16px;">
                      <label style="display:flex; flex-direction:column; gap:6px; width:320px; max-width:100%;">
                        <span>Expire message (optional)</span>
                        <input type="datetime-local" name="expiresAt" min="${escapeHtml(new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16))}" />
                        <span class="muted">Leave blank for a message that does not expire.</span>
                      </label>
                      <label style="display:flex; flex-direction:column; gap:6px;">
                        <span>Send to teams</span>
                        <div style="display:flex; flex-wrap:wrap; gap:8px;">
                          ${allowedDashboardMessageTeams.map((team) => `
                            <label class="chip" style="display:inline-flex; align-items:center; gap:6px; cursor:pointer;">
                              <input type="checkbox" name="selectedTeams" value="${escapeHtml(team)}" ${dashboardMessageTeams.includes(team) ? 'checked' : ''} />
                              <span>${escapeHtml(team)}</span>
                            </label>
                          `).join('')}
                        </div>
                      </label>
                    </div>
                    <div class="row" style="justify-content:flex-end; gap:8px;">
                      <button type="submit">Post message</button>
                    </div>
                  </form>
                </div>

                ${renderDashboardMessageTimeline(dashboardMessageBoard, currentUser)}

              </div>
            </div>

            </div>` : `
            <div class="panel">
              <h2>${hideAgentShifts ? 'Availability calendar' : 'My schedule'}</h2>
              <div class="muted">${hideAgentShifts ? 'Showing availability and PTO requests for your department. Agent identities are hidden.' : `Showing shifts for ${escapeHtml(viewAgent?.name || 'your selected agent')}.`}</div>
              <div class="row" style="margin-top:10px; margin-bottom:10px;">
                <select id="agent-schedule-view">
                  <option value="day" ${selectedAgentScheduleView === 'day' ? 'selected' : ''}>Day</option>
                  <option value="week" ${selectedAgentScheduleView === 'week' ? 'selected' : ''}>Week</option>
                  <option value="month" ${selectedAgentScheduleView === 'month' ? 'selected' : ''}>Month</option>
                </select>
                ${selectedAgentScheduleView === 'day' ? `<select id="agent-schedule-day">${days.map((day) => `<option value="${day}" ${selectedAgentScheduleDay === day ? 'selected' : ''}>${day}</option>`).join('')}</select>` : ''}
                ${selectedAgentScheduleView === 'month' ? `<input id="agent-schedule-month" type="month" value="${escapeHtml(selectedAgentScheduleMonth)}" />` : ''}
              </div>
              ${hideAgentShifts && selectedAgentScheduleView === 'week' ? `
                <div class="row" style="justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
                  <strong>Week of ${escapeHtml(selectedAgentScheduleWeekLabel)}</strong>
                  <div class="row" style="gap:8px; flex-wrap:wrap;">
                    <button id="agent-schedule-previous-week" class="secondary" type="button">Previous week</button>
                    <button id="agent-schedule-current-week" class="secondary" type="button">Current week</button>
                    <button id="agent-schedule-next-week" class="secondary" type="button">Next week</button>
                    <input id="agent-schedule-week-reference" type="date" aria-label="Choose a date in the week to view" value="${escapeHtml(selectedAgentScheduleWeekReference)}" />
                  </div>
                </div>
              ` : ''}
              ${selectedAgentScheduleView === 'day' ? `
                <div class="day-row" style="margin-top:12px; grid-template-columns:repeat(1, minmax(0, 1fr));">
                  <div class="day-card" data-day="${selectedAgentScheduleDay}">
                    <h4>${selectedAgentScheduleDay}</h4>
                    ${renderHolidayCalendarMarkers(weekDates[selectedAgentScheduleDay]?.iso || '')}
                    ${getBlackoutDateMarker(weekDates[selectedAgentScheduleDay]?.iso || '')}
                    ${getAvailabilityCalendarMarkers(weekDates[selectedAgentScheduleDay]?.iso || '')}
                    ${sortedVisibleShifts.filter((shift) => shift.day === selectedAgentScheduleDay).map((shift) => `
                      <div class="shift" draggable="true" data-shift-id="${shift.id}">
                        <strong>${escapeHtml(getAgent(shift.agentId)?.name || 'Unassigned')}</strong><br />${getShiftRoleLocationHtml(shift)}<br />${formatTimeRange(shift.start, shift.end)}
                      </div>
                    `).join('') || (hideAgentShifts ? (getAvailabilityCalendarMarkers(weekDates[selectedAgentScheduleDay]?.iso || '') || renderHolidayCalendarMarkers(weekDates[selectedAgentScheduleDay]?.iso || '') ? '' : '<div class="muted">No availability, PTO, or holidays for this day.</div>') : '<div class="muted">No shifts for this day.</div>')}
                  </div>
                </div>
              ` : ''}
              ${selectedAgentScheduleView === 'week' ? `
                <div class="day-row" style="margin-top:12px;">
                  ${days.map((day) => `
                    <div class="day-card" data-day="${day}">
                      <h4>${day}</h4>
                      ${hideAgentShifts ? `<div class="muted">${escapeHtml(weekDates[day]?.label || '')}</div>` : ''}
                      ${renderHolidayCalendarMarkers(weekDates[day]?.iso || '')}
                      ${getBlackoutDateMarker(weekDates[day]?.iso || '')}
                      ${getAvailabilityCalendarMarkers(weekDates[day]?.iso || '')}
                      ${sortedVisibleShifts.filter((shift) => shift.day === day).map((shift) => `
                        <div class="shift" draggable="true" data-shift-id="${shift.id}">
                          <strong>${escapeHtml(getAgent(shift.agentId)?.name || 'Unassigned')}</strong><br />${getShiftRoleLocationHtml(shift)}<br />${formatTimeRange(shift.start, shift.end)}
                        </div>
                      `).join('')}
                    </div>
                  `).join('')}
                </div>
              ` : ''}
              ${selectedAgentScheduleView === 'month' && hideAgentShifts ? `
                <div class="request-list" style="margin-top:12px;">
                  ${getMonthDateValues(selectedAgentScheduleMonth).map((isoDate) => {
                    const markers = getAvailabilityCalendarMarkers(isoDate);
                    const holidays = renderHolidayCalendarMarkers(isoDate);
                    return markers || holidays ? `
                      <div class="card">
                        <strong>${escapeHtml(isoDate)}</strong>
                        ${holidays}
                        ${markers}
                      </div>
                    ` : '';
                  }).join('') || '<div class="muted">No availability requests, PTO, or holidays in this month.</div>'}
                </div>
              ` : ''}
              ${selectedAgentScheduleView === 'month' && !hideAgentShifts ? `
                <div class="request-list" style="margin-top:12px;">
                  ${monthHolidayDates.map(({ date }) => `
                    <div class="card">
                      <strong>${escapeHtml(date)}</strong>
                      ${renderHolidayCalendarMarkers(date)}
                    </div>
                  `).join('')}
                  ${monthShifts.map((shift) => `
                    <div class="card">
                      <strong>${escapeHtml(shift.date || shift.day || 'Date not set')}</strong>
                      <div class="muted">${escapeHtml(shift.day || '')} â€¢ ${formatTimeRange(shift.start, shift.end)}</div>
                      <div class="muted">${escapeHtml(getShiftRoleLocationText(shift))}</div>
                    </div>
                  `).join('')}
                  ${monthShifts.length === 0 && monthHolidayDates.length === 0 ? '<div class="muted">No shifts or holidays in this month.</div>' : ''}
                </div>
              ` : ''}
            </div>`}
        </div>

        <div class="stack">
          ${isAgentView ? renderAgentTimeOffRequestPanel(blackoutDates) : ''}
        </div>
      </div>
    </div>
  `;

  bindEvents();
}

let publicAvailabilityFormDraft = null;
let activeFormDrafts = [];

function captureActiveFormDrafts() {
  activeFormDrafts = Array.from(document.querySelectorAll('form')).map((form) => {
    if (!form.id) return null;
    const fields = {};
    const checkboxCounts = Array.from(form.elements)
      .filter((field) => field.type === 'checkbox' && field.name)
      .reduce((counts, field) => counts.set(field.name, (counts.get(field.name) || 0) + 1), new Map());
    Array.from(form.elements).forEach((field) => {
      if (!field.name || field.type === 'file') return;
      if (field.type === 'checkbox' && checkboxCounts.get(field.name) > 1) {
        if (!Array.isArray(fields[field.name])) fields[field.name] = [];
        if (field.checked) fields[field.name].push(field.value);
      } else if (field.type === 'checkbox' || field.type === 'radio') {
        fields[field.name] = field.checked;
      } else if (field instanceof HTMLSelectElement && field.multiple) {
        fields[field.name] = Array.from(field.selectedOptions).map((option) => option.value);
      } else {
        fields[field.name] = field.value;
      }
    });
    return { id: form.id, fields };
  }).filter(Boolean);
}

function restoreActiveFormDrafts() {
  activeFormDrafts.forEach(({ id, fields }) => {
    const form = document.getElementById(id);
    if (!(form instanceof HTMLFormElement)) return;
    Array.from(form.elements).forEach((field) => {
      if (!field.name || !(field.name in fields) || field.type === 'file') return;
      const value = fields[field.name];
      if (field.type === 'checkbox' && Array.isArray(value)) {
        field.checked = value.includes(field.value);
      } else if (field.type === 'checkbox' || field.type === 'radio') {
        field.checked = Boolean(value);
      } else if (field instanceof HTMLSelectElement && field.multiple && Array.isArray(value)) {
        Array.from(field.options).forEach((option) => {
          option.selected = value.includes(option.value);
        });
      } else {
        field.value = String(value ?? '');
      }
    });
  });
}

function capturePublicAvailabilityFormDraft() {
  if (pageMode !== 'public-availability-request') return;
  const form = document.getElementById('public-availability-form');
  if (form instanceof HTMLFormElement) {
    publicAvailabilityFormDraft = Object.fromEntries(new FormData(form).entries());
    publicAvailabilityFormDraft.repeatingDays = Array.from(form.querySelectorAll('input[name="repeatingDays"]:checked'))
      .map((input) => input.value);
  }
}

function restorePublicAvailabilityFormDraft() {
  const draft = publicAvailabilityFormDraft;
  if (!draft) return;
  const form = document.getElementById('public-availability-form');
  if (!(form instanceof HTMLFormElement)) return;
  Object.entries(draft).forEach(([name, value]) => {
    if (name === 'repeatingDays' && Array.isArray(value)) {
      form.querySelectorAll('input[name="repeatingDays"]').forEach((input) => {
        input.checked = value.includes(input.value);
      });
      return;
    }
    const field = form.elements.namedItem(name);
    if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement) {
      field.value = String(value ?? '');
    }
  });
}

function renderPublicAvailabilityRequestPage() {
  const query = new URLSearchParams(window.location.search);
  const requestedAgentId = Number(query.get('agentId'));
  const currentUser = getCurrentUser();
  const currentAgentUser = currentUser?.agentId ? Number(currentUser.agentId) : 0;
  const lockedAgentId = Number.isFinite(requestedAgentId) && requestedAgentId > 0 && getAgent(requestedAgentId)
    ? requestedAgentId
    : (currentAgentUser && getAgent(currentAgentUser) ? currentAgentUser : 0);
  const lockedAgent = lockedAgentId ? getAgent(lockedAgentId) : null;
  const visibleAgents = getFilteredAgents();
  const sortedAgents = [...visibleAgents].sort((left, right) => String(left?.name || '').localeCompare(String(right?.name || ''), undefined, { sensitivity: 'base' }));
  const publicFormDepartmentScope = lockedAgent ? normalizeDepartment(lockedAgent.department) : getCurrentUserDepartmentScope();
  const blackoutDates = getUpcomingBlackoutDates(getBlackoutDatesForScope(publicFormDepartmentScope));
  const defaultEmail = lockedAgent ? (getAgentAccountEmail(lockedAgent.id) || normalizeEmail(currentUser?.email) || '') : '';
  const today = getCurrentLocalIsoDate();
  const linkedAgentRequests = lockedAgent
    ? getAllAvailabilityRequests()
        .filter((request) => Number(request?.agentId) === lockedAgentId)
        .filter((request) => normalizeAvailabilityRequestStatus(request?.status) !== 'deleted')
        .sort((left, right) => String(right?.unavailableDate || right?.requestedAt || '').localeCompare(String(left?.unavailableDate || left?.requestedAt || '')))
    : [];
  const upcomingLinkedAgentRequests = linkedAgentRequests.filter((request) => getAvailabilityRequestDate(request) >= today);
  const passedLinkedAgentRequests = linkedAgentRequests.filter((request) => getAvailabilityRequestDate(request) < today);
  const requestStatusSections = [
    { key: 'pending', label: 'Pending requests' },
    { key: 'approved', label: 'Approved requests' },
    { key: 'rejected', label: 'Denied requests' },
    { key: 'agent-deleted', label: 'Agent canceled' }
  ];
  const renderLinkedAgentRequest = (request) => {
    const typeMeta = getAvailabilityRequestTypeMeta(request);
    const statusValue = normalizeAvailabilityRequestStatus(request?.status);
    return `
      <div class="card" style="padding:10px 12px;">
        <div class="row" style="justify-content:space-between; align-items:flex-start; gap:8px; flex-wrap:wrap;">
          <strong>${escapeHtml(typeMeta.label)}</strong>
          <span class="chip" style="${statusValue === 'pending' ? 'background:#FDD592; color:#4B3A1F;' : statusValue === 'approved' ? 'background:#7AACAF; color:#17383B;' : 'background:#4A4A4D; color:#FFFFFF;'}">${escapeHtml(statusValue === 'rejected' ? 'Denied' : getAvailabilityRequestStatusLabel(statusValue))}</span>
        </div>
        <div class="muted">Date: ${escapeHtml(request?.unavailableDate || 'Not set')}</div>
        <div class="muted">Time: ${escapeHtml(request?.unavailableStart || '--:--')} - ${escapeHtml(request?.unavailableEnd || '--:--')}</div>
        <div class="muted">Pattern: ${escapeHtml(getAvailabilityRecurrenceLabel(request))}</div>
        ${request?.note ? `<div class="muted">Note: ${escapeHtml(request.note)}</div>` : ''}
        ${statusValue === 'agent-deleted' && request?.agentDeletedAt ? `<div class="muted">Canceled: ${escapeHtml(new Date(request.agentDeletedAt).toLocaleString())}</div>` : ''}
      </div>
    `;
  };
  const renderLinkedAgentStatusGroups = (requests) => requestStatusSections.map((section) => {
    const sectionRequests = requests.filter((request) => normalizeAvailabilityRequestStatus(request?.status) === section.key);
    return `
      <section>
        <h3 style="margin:0 0 8px;">${section.label}</h3>
        <div class="stack" style="gap:8px;">
          ${sectionRequests.length > 0 ? sectionRequests.map(renderLinkedAgentRequest).join('') : '<div class="muted">No requests in this category.</div>'}
        </div>
      </section>
    `;
  }).join('');
  const renderLinkedAgentDateGroup = (label, requests, open = false) => `
    <details data-public-request-group${open ? ' open' : ''} style="border:1px solid rgba(255,255,255,0.14); border-radius:8px; padding:0 10px;">
      <summary style="display:flex; justify-content:space-between; align-items:center; cursor:pointer; padding:10px 0; list-style:none;">
        <strong>${label} (${requests.length})</strong>
        <span data-public-request-arrow aria-hidden="true" style="font-size:18px; line-height:1; transition:transform 0.15s ease;">&#9656;</span>
      </summary>
      <div class="stack" style="gap:16px; padding:0 0 10px;">
        ${renderLinkedAgentStatusGroups(requests)}
      </div>
    </details>
  `;

  root.innerHTML = `
    <div class="app">
      <div class="row" style="justify-content:space-between; align-items:flex-start; margin-bottom:16px;">
        <div>
          <h1>Availability and PTO request form</h1>
          <p class="muted">${lockedAgent ? `Personalized request form for ${escapeHtml(lockedAgent.name)}. Your request is sent directly to the admin availability queue.` : 'Submit a scheduling request without signing in. Your request is sent directly to the admin availability queue.'}</p>
        </div>
        <div class="row" style="gap:8px;">
          <a href="${escapeHtml(getPublicAvailabilityViewUrl(lockedAgent ? lockedAgent.id : ''))}" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">View submitted requests</button></a>
          <a href="index.html" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">Admin login</button></a>
        </div>
      </div>

      ${blackoutDates.length > 0 ? `
      <div class="panel" style="margin-bottom:16px;">
        <h3 style="margin:0 0 8px;">Blackout dates</h3>
        <div class="row" style="gap:6px; flex-wrap:wrap;">
          ${blackoutDates.map((dateValue) => `<span class="chip" style="background:#000; color:#fff; border:1px solid rgba(255,255,255,0.2);">${escapeHtml(dateValue)}</span>`).join('')}
        </div>
      </div>` : ''}

      <div class="panel">
        <form id="public-availability-form" class="stack">
          <div class="row" style="flex-wrap:wrap; gap:8px;">
            ${lockedAgent ? `
            <label style="display:flex; flex-direction:column; gap:6px; min-width:220px; flex:1;">
              <span>Agent</span>
              <input type="hidden" name="agentId" value="${lockedAgent.id}" />
              <input type="text" value="${escapeHtml(lockedAgent.name)}" readonly disabled style="cursor:not-allowed; opacity:0.9;" />
            </label>
            ` : `
            <label style="display:flex; flex-direction:column; gap:6px; min-width:220px; flex:1;">
              <span>Agent</span>
              <select name="agentId" required>
                <option value="">Select agent</option>
                ${sortedAgents.map((agent) => `<option value="${agent.id}">${escapeHtml(agent.name)}</option>`).join('')}
              </select>
            </label>
            `}
            <label style="display:flex; flex-direction:column; gap:6px; min-width:220px; flex:1;">
              <span>Your email</span>
              <input name="requesterEmail" type="email" placeholder="name@example.com" value="${escapeHtml(defaultEmail)}" required />
            </label>
          </div>

          <label style="display:flex; flex-direction:column; gap:6px;">
            <span>Request type</span>
            <select id="public-request-kind" name="requestKind" required>
              <option value="one-time-availability">One-time availability</option>
              <option value="repeating-availability">Repeating availability</option>
              <option value="vacation-time">PTO / Vacation time</option>
            </select>
          </label>

          <div id="public-one-time-fields" class="stack">
            <div class="row" style="flex-wrap:wrap;">
              <label style="display:flex; flex-direction:column; gap:6px; min-width:200px; flex:1;">
                <span>Date</span>
                <input name="oneTimeDate" type="date" />
              </label>
              <label style="display:flex; flex-direction:column; gap:6px; min-width:160px; flex:1;">
                <span>Start time</span>
                <input name="oneTimeStart" type="time" />
              </label>
              <label style="display:flex; flex-direction:column; gap:6px; min-width:160px; flex:1;">
                <span>End time</span>
                <input name="oneTimeEnd" type="time" />
              </label>
            </div>
          </div>

          <div id="public-repeating-fields" class="stack" style="display:none;">
            <div class="row" style="flex-wrap:wrap;">
              <div style="display:flex; flex-direction:column; gap:6px; min-width:200px; flex:1;">
                <span>Days of the week</span>
                <div class="row" style="gap:8px; flex-wrap:wrap;">
                  ${days.map((day) => `<label class="row" style="gap:4px; white-space:nowrap;"><input type="checkbox" name="repeatingDays" value="${escapeHtml(day)}" /><span>${escapeHtml(day)}</span></label>`).join('')}
                </div>
              </div>
              <label style="display:flex; flex-direction:column; gap:6px; min-width:200px; flex:1;">
                <span>Start date</span>
                <input name="repeatingStartDate" type="date" />
              </label>
              <label style="display:flex; flex-direction:column; gap:6px; min-width:200px; flex:1;">
                <span>End date</span>
                <input name="repeatingEndDate" type="date" />
              </label>
              <label style="display:flex; flex-direction:column; gap:6px; min-width:160px; flex:1;">
                <span>Start time</span>
                <input name="repeatingStartTime" type="time" />
              </label>
              <label style="display:flex; flex-direction:column; gap:6px; min-width:160px; flex:1;">
                <span>End time</span>
                <input name="repeatingEndTime" type="time" />
              </label>
            </div>
          </div>

          <div id="public-vacation-fields" class="stack" style="display:none;">
            <label style="display:flex; flex-direction:column; gap:6px;">
              <span>PTO request type</span>
              <select id="public-vacation-mode" name="vacationMode">
                <option value="single-date">Single date</option>
                <option value="date-range">Date range</option>
              </select>
            </label>

            <div id="public-vacation-single-fields" class="stack">
              <div class="row" style="flex-wrap:wrap;">
                <label style="display:flex; flex-direction:column; gap:6px; min-width:200px; flex:1;">
                  <span>Date</span>
                  <input name="vacationSingleDate" type="date" />
                </label>
                <label style="display:flex; flex-direction:column; gap:6px; min-width:160px; flex:1;">
                  <span>Start time</span>
                  <input name="vacationSingleStart" type="time" />
                </label>
                <label style="display:flex; flex-direction:column; gap:6px; min-width:160px; flex:1;">
                  <span>End time</span>
                  <input name="vacationSingleEnd" type="time" />
                </label>
              </div>
            </div>

            <div id="public-vacation-range-fields" class="stack" style="display:none;">
              <div class="row" style="flex-wrap:wrap;">
                <label style="display:flex; flex-direction:column; gap:6px; min-width:200px; flex:1;">
                  <span>Start date</span>
                  <input name="vacationRangeStartDate" type="date" />
                </label>
                <label style="display:flex; flex-direction:column; gap:6px; min-width:200px; flex:1;">
                  <span>End date</span>
                  <input name="vacationRangeEndDate" type="date" />
                </label>
              </div>
            </div>
          </div>

          <label style="display:flex; flex-direction:column; gap:6px;">
            <span>Reason or note</span>
            <input name="note" placeholder="Reason or note" required />
          </label>

          <div class="row" style="justify-content:flex-end;">
            <button type="submit">Submit request</button>
          </div>
        </form>
      </div>

      ${lockedAgent ? `
      <div class="panel" style="margin-top:16px;">
        <h2 style="margin-top:0;">Your request status</h2>
        <div class="stack" style="gap:16px;">
          ${renderLinkedAgentDateGroup('Upcoming requests', upcomingLinkedAgentRequests, true)}
          ${renderLinkedAgentDateGroup('Passed requests', passedLinkedAgentRequests)}
        </div>
      </div>` : ''}
    </div>
  `;

  restorePublicAvailabilityFormDraft();
  bindEvents();
  document.querySelectorAll('[data-public-request-group]').forEach((group) => {
    const arrow = group.querySelector('[data-public-request-arrow]');
    const syncArrow = () => {
      if (arrow) arrow.style.transform = group.open ? 'rotate(90deg)' : 'rotate(0deg)';
    };
    group.addEventListener('toggle', syncArrow);
    syncArrow();
  });
}

let publicAvailabilityViewUi = {
  month: '',
  date: '',
  from: '',
  to: '',
  agentId: 'All',
  status: 'All'
};

function getPublicAvailabilityViewAgentLabel(request, viewingAgentId) {
  const isOwnRequest = viewingAgentId > 0 && Number(request?.agentId) === viewingAgentId;
  return isOwnRequest ? (getAgent(request.agentId)?.name || 'You') : 'Another agent';
}

function renderPublicAvailabilityViewPage() {
  const query = new URLSearchParams(window.location.search);
  const requestedAgentId = Number(query.get('agentId'));
  const currentUser = getCurrentUser();
  const currentAgentUser = currentUser?.agentId ? Number(currentUser.agentId) : 0;
  const viewingAgentId = Number.isFinite(requestedAgentId) && requestedAgentId > 0 && getAgent(requestedAgentId)
    ? requestedAgentId
    : (currentAgentUser && getAgent(currentAgentUser) ? currentAgentUser : 0);
  const viewingAgentName = viewingAgentId ? (getAgent(viewingAgentId)?.name || '') : '';

  const allAvailabilityRequests = getAllAvailabilityRequests()
    .filter(isAvailabilityRequestActive);
  const selectedMonth = publicAvailabilityViewUi.month || getCurrentLocalMonthValue();
  const calendarData = getAvailabilityCalendarCells(selectedMonth, allAvailabilityRequests);
  const publicViewDepartmentScope = viewingAgentId ? normalizeDepartment(getAgent(viewingAgentId)?.department) : getCurrentUserDepartmentScope();
  const blackoutDates = getUpcomingBlackoutDates(getBlackoutDatesForScope(publicViewDepartmentScope));
  const monthBlackoutDates = blackoutDates
    .filter((dateValue) => String(dateValue || '').startsWith(`${selectedMonth}-`))
    .sort((left, right) => left.localeCompare(right));
  const unassignedShifts = publicViewDepartmentScope === 'Box Office'
    ? state.shifts
        .filter((shift) => !shift.agentId && isPublishedShift(shift))
        .filter((shift) => String(shift.date || '') >= getCurrentLocalIsoDate())
        .sort((left, right) => String(left.date || '').localeCompare(String(right.date || '')) || String(left.start || '').localeCompare(String(right.start || '')))
    : [];

  root.innerHTML = `
    <div class="app">
      <div class="row" style="justify-content:space-between; align-items:flex-start; margin-bottom:16px; flex-wrap:wrap; gap:12px;">
        <div>
          <h1>${publicViewDepartmentScope === 'Box Office' ? 'Submitted availability, PTO requests, and Open Shifts for Pick-up' : 'Submitted availability and PTO requests'}</h1>
          <p class="muted">${viewingAgentName ? `Personalized link for ${escapeHtml(viewingAgentName)}. Your own requests are shown by name and can be edited while pending; other agents are shown anonymously.` : 'View blackout dates and submitted requests. Other agents are shown anonymously.'}</p>
        </div>
        <div class="row" style="gap:8px; align-items:center; flex-wrap:wrap;">
          <a href="${escapeHtml(getPublicAvailabilityRequestUrl(viewingAgentId))}" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">Request availability or PTO</button></a>
          <a href="index.html?view=public-policies${viewingAgentId ? `&amp;agentId=${encodeURIComponent(String(viewingAgentId))}` : ''}" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">Policies</button></a>
          <a href="index.html" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">Admin login</button></a>
        </div>
      </div>

      ${blackoutDates.length > 0 ? `
      <div class="panel" style="margin-bottom:16px;">
        <h3 style="margin:0 0 8px;">Blackout dates</h3>
        <div class="row" style="gap:6px; flex-wrap:wrap;">
          ${blackoutDates.map((dateValue) => `<span class="chip" style="background:#000; color:#fff; border:1px solid rgba(255,255,255,0.2);">${escapeHtml(dateValue)}</span>`).join('')}
        </div>
      </div>` : ''}

      ${publicViewDepartmentScope === 'Box Office' ? `
      <div class="panel" style="margin-bottom:16px;">
        <h3 style="margin:0 0 8px;">Open shifts available to pick up</h3>
        <p class="muted" style="margin:0 0 10px;">${viewingAgentName ? 'Click Pick up shift to claim an open shift for yourself.' : 'Open this page from your personal link to pick up available shifts.'}</p>
        <div class="stack" style="gap:8px;">
          ${unassignedShifts.length > 0 ? unassignedShifts.map((shift) => `
            <div class="card" style="padding:8px 10px;">
              <div class="row" style="justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                <div>
                  <strong>${escapeHtml(shift.date || 'Unknown date')} (${escapeHtml(shift.day || '')})</strong>
                  <div class="muted">${escapeHtml(formatTimeRange(shift.start, shift.end))} â€¢ ${escapeHtml(shift.role || 'No role')}${shift.location ? ` â€¢ ${escapeHtml(shift.location)}` : ''}</div>
                </div>
                ${viewingAgentId ? `<button type="button" data-pick-up-shift="${shift.id}">Pick up shift</button>` : '<span class="muted">Sign in via your personal link to pick up</span>'}
              </div>
            </div>
          `).join('') : '<div class="muted">No open shifts right now.</div>'}
        </div>
      </div>` : ''}

      <div class="panel" style="margin-bottom:16px;">
        <div class="row" style="justify-content:space-between; align-items:center; margin-bottom:10px;">
          <h2 style="margin:0;">Request calendar (${escapeHtml(calendarData.label)})</h2>
          <input id="public-availability-view-month" type="month" value="${escapeHtml(selectedMonth)}" />
        </div>
        <div class="row" style="gap:8px; margin-bottom:10px; flex-wrap:wrap;">
          <span class="chip" style="background:#FDD592; color:#4B3A1F; border:1px solid rgba(0,0,0,0.2);">Pending (Click yours to edit)</span>
          <span class="chip" style="background:#7AACAF; color:#17383B; border:1px solid rgba(255,255,255,0.2);">Approved</span>
          <span class="chip" style="background:#4A4A4D; color:#FFFFFF; border:1px solid rgba(255,255,255,0.2);">Denied</span>
          <span class="chip" style="background:#AB5C57; color:#FFF1EF; border:1px solid rgba(255,255,255,0.2);">PTO</span>
          <span class="chip" style="background:#F4A997; color:#4A2F2A; border:1px solid rgba(74,47,42,0.2);">One-time availability</span>
          <span class="chip" style="background:#D6C7E8; color:#3D2F52; border:1px solid rgba(61,47,82,0.24);">Repeating availability</span>
          <span class="chip" style="background:#000; color:#fff; border:1px solid rgba(255,255,255,0.2);">Blackout date</span>
        </div>
        <div style="display:grid; grid-template-columns:repeat(7, minmax(0, 1fr)); gap:8px; margin-bottom:8px;">
          ${days.map((dayLabel) => `<div class="muted" style="text-align:center;">${dayLabel}</div>`).join('')}
        </div>
        <div style="display:grid; grid-template-columns:repeat(7, minmax(0, 1fr)); gap:8px;">
          ${calendarData.cells.map((cell) => {
            if (cell.empty) {
              return '<div class="card" style="min-height:96px; opacity:0.25;"></div>';
            }
            const blackoutDate = isBlackoutDate(cell.date, publicViewDepartmentScope);
            const cellRequests = cell.requests || [];
            return `
              <div class="card" style="min-height:96px; padding:8px; ${blackoutDate ? 'border-color:#000; box-shadow:inset 0 0 0 1px rgba(0,0,0,0.55);' : ''}">
                <div class="row" style="justify-content:space-between; align-items:center; margin-bottom:6px;">
                  <span style="font-weight:600;">${cell.day}</span>
                  ${cellRequests.length > 0 ? `<button type="button" class="secondary" data-view-cell-requests="${cell.date}" style="padding:1px 6px; font-size:11px; margin:0; cursor:pointer;" title="View requests on ${cell.date}">View date</button>` : ''}
                </div>
                ${blackoutDate ? '<div class="chip" style="margin-bottom:6px; background:#000; color:#fff; border:1px solid rgba(255,255,255,0.2);">Blackout date</div>' : ''}
                <div style="display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:4px;">
                  ${cellRequests.map((request) => {
                    const typeMeta = getAvailabilityRequestTypeMeta(request);
                    const statusValue = normalizeAvailabilityRequestStatus(request?.status);
                    const isOwnRequest = viewingAgentId > 0 && Number(request?.agentId) === viewingAgentId;
                    const isPending = statusValue === 'pending';
                    const canEdit = isOwnRequest && isPending;
                    const displayStyle = isPending
                      ? 'background:#FDD592; color:#4B3A1F; border:1px solid rgba(75,58,31,0.25);'
                      : statusValue === 'rejected'
                        ? 'background:#4A4A4D; color:#FFFFFF; border:1px solid rgba(255,255,255,0.2);'
                        : typeMeta.style;
                    const agentLabel = getPublicAvailabilityViewAgentLabel(request, viewingAgentId);

                    if (canEdit) {
                      return `
                        <button type="button" data-edit-pending-request="${request.id}" title="Click to edit your pending request" style="min-width:0; padding:3px 6px; border-radius:999px; font-size:11px; ${displayStyle} cursor:pointer; text-align:left; border:1px solid rgba(0,0,0,0.3); font-weight:600; width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
                          âœï¸ ${escapeHtml(agentLabel)} â€¢ ${escapeHtml(typeMeta.label)}
                        </button>
                      `;
                    }
                    return `
                      <div title="${escapeHtml(agentLabel)} - ${escapeHtml(typeMeta.label)}" style="min-width:0; padding:3px 6px; border-radius:999px; font-size:12px; ${displayStyle}; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
                        ${escapeHtml(agentLabel)} â€¢ ${escapeHtml(typeMeta.label)}
                      </div>
                    `;
                  }).join('')}
                </div>
              </div>
            `;
          }).join('')}
        </div>
        <div class="card" style="margin-top:10px; padding:8px 10px;">
          <div class="row" style="justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
            <strong style="font-size:0.95rem;">Blackout dates this month</strong>
            <span class="muted" style="font-size:12px;">${monthBlackoutDates.length} this month â€¢ ${blackoutDates.length} total</span>
          </div>
          <div class="row" style="margin-top:6px; gap:6px; flex-wrap:wrap;">
            ${monthBlackoutDates.length > 0
              ? monthBlackoutDates.map((dateValue) => `<span class="chip" style="background:#000; color:#fff; border:1px solid rgba(255,255,255,0.2);">${escapeHtml(dateValue)}</span>`).join('')
              : '<span class="muted">No blackout dates in this month.</span>'}
          </div>
        </div>
      </div>
    </div>
  `;

  document.getElementById('public-availability-view-month')?.addEventListener('change', (event) => {
    publicAvailabilityViewUi.month = event.currentTarget.value;
    renderPublicAvailabilityViewPage();
  });

  document.querySelectorAll('[data-edit-pending-request]').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      const requestId = Number(button.getAttribute('data-edit-pending-request'));
      const targetRequest = getAllAvailabilityRequests().find((r) => Number(r.id) === requestId);
      if (targetRequest) {
        openAgentPendingRequestEditModal(targetRequest, () => {
          renderPublicAvailabilityViewPage();
        });
      }
    });
  });

  document.querySelectorAll('[data-view-cell-requests]').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      const dateValue = button.getAttribute('data-view-cell-requests');
      if (!dateValue) return;
      const cellRequests = getAllAvailabilityRequests()
        .filter(isAvailabilityRequestActive)
        .filter((r) => String(r?.unavailableDate || '').slice(0, 10) === dateValue);
      if (cellRequests.length > 0) {
        openPublicAvailabilityDayModal(dateValue, cellRequests, viewingAgentId);
      }
    });
  });

  document.querySelectorAll('[data-pick-up-shift]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!viewingAgentId) return;
      const shiftId = Number(button.getAttribute('data-pick-up-shift'));
      const shouldClaim = confirm('Pick up this shift for yourself?');
      if (!shouldClaim) return;
      const result = claimUnassignedShiftForAgent(shiftId, viewingAgentId);
      if (!result.ok) {
        alert(result.message);
        return;
      }
      alert('Shift picked up successfully.');
      renderPublicAvailabilityViewPage();
    });
  });
}

function submitPublicAvailabilityRequest(formElement) {
  const formData = new FormData(formElement);
  const currentId = Number(formData.get('agentId'));
  if (!Number.isFinite(currentId) || !getAgent(currentId)) {
    alert('Select a valid agent.');
    return false;
  }

  const requesterEmail = normalizeEmail(formData.get('requesterEmail'));
  if (!requesterEmail) {
    alert('Please enter your email address before submitting your request.');
    return false;
  }

  const selectedAgent = getAgent(currentId);
  const requesterName = String(selectedAgent?.name || 'Agent').trim();

  const requestKind = String(formData.get('requestKind') || 'one-time-availability');
  const note = formData.get('note')?.toString().trim() || '';
  if (!note) {
    alert('Please add a note before submitting your request.');
    return false;
  }

  let unavailabilityType = 'Availability';
  let unavailableStart = '00:00';
  let unavailableEnd = '23:59';
  let recurrenceType = 'once';
  let recurrenceDay = '';
  let recurrenceEndDate = '';
  let recurrenceGroupId = '';
  let recurrenceSubmissionId = '';
  let recurrenceSeries = [];
  let recurrencePlan = { dates: [], truncated: false };

  if (requestKind === 'one-time-availability') {
    const oneTimeDate = String(formData.get('oneTimeDate') || '').trim();
    const oneTimeStart = String(formData.get('oneTimeStart') || '').trim();
    const oneTimeEnd = String(formData.get('oneTimeEnd') || '').trim();
    if (!oneTimeDate || !oneTimeStart || !oneTimeEnd) {
      alert('One-time availability requires a date, start time, and end time.');
      return false;
    }
    if (toMinutes(oneTimeEnd) <= toMinutes(oneTimeStart)) {
      alert('End time must be later than start time.');
      return false;
    }
    unavailableStart = oneTimeStart;
    unavailableEnd = oneTimeEnd;
    recurrencePlan = { dates: [oneTimeDate], truncated: false };
  } else if (requestKind === 'repeating-availability') {
    const repeatingDays = getSelectedWeekdays(formData, 'repeatingDays');
    const repeatingStartDate = String(formData.get('repeatingStartDate') || '').trim();
    const repeatingEndDate = String(formData.get('repeatingEndDate') || '').trim();
    const repeatingStartTime = String(formData.get('repeatingStartTime') || '').trim();
    const repeatingEndTime = String(formData.get('repeatingEndTime') || '').trim();
    if (!repeatingDays.length || !repeatingStartDate || !repeatingEndDate || !repeatingStartTime || !repeatingEndTime) {
      alert('Repeating availability requires at least one day of the week, a start/end date range, and start/end time.');
      return false;
    }
    if (toMinutes(repeatingEndTime) <= toMinutes(repeatingStartTime)) {
      alert('End time must be later than start time.');
      return false;
    }
    unavailableStart = repeatingStartTime;
    unavailableEnd = repeatingEndTime;
    recurrenceType = 'weekly';
    recurrenceEndDate = repeatingEndDate;
    recurrenceSubmissionId = `weekly-request-${currentId}-${Date.now()}-${createId()}`;
    recurrenceSeries = buildWeeklyRecurringPlans(repeatingStartDate, repeatingDays, repeatingEndDate)
      .map((series) => ({
        ...series,
        recurrenceGroupId: `weekly-${currentId}-${Date.now()}-${createId()}`
      }));
    recurrencePlan = {
      dates: recurrenceSeries.flatMap((series) => series.dates),
      truncated: recurrenceSeries.some((series) => series.truncated)
    };
    summaryLabel = `weekly on ${repeatingDays.join(', ')} from ${repeatingStartDate} through ${repeatingEndDate} (${formatTimeRange(repeatingStartTime, repeatingEndTime)})`;
  } else if (requestKind === 'vacation-time') {
    const vacationMode = String(formData.get('vacationMode') || 'single-date').trim();
    unavailabilityType = 'PTO';
    if (vacationMode === 'date-range') {
      const vacationRangeStartDate = String(formData.get('vacationRangeStartDate') || '').trim();
      const vacationRangeEndDate = String(formData.get('vacationRangeEndDate') || '').trim();
      if (!vacationRangeStartDate || !vacationRangeEndDate) {
        alert('Vacation date range requires a start date and end date.');
        return false;
      }
      recurrencePlan = buildDateRangeDates(vacationRangeStartDate, vacationRangeEndDate);
      recurrenceGroupId = `range-${currentId}-${Date.now()}-${createId()}`;
    } else {
      const vacationSingleDate = String(formData.get('vacationSingleDate') || '').trim();
      const vacationSingleStart = String(formData.get('vacationSingleStart') || '').trim();
      const vacationSingleEnd = String(formData.get('vacationSingleEnd') || '').trim();
      if (!vacationSingleDate || !vacationSingleStart || !vacationSingleEnd) {
        alert('Vacation single date requires a date, start time, and end time.');
        return false;
      }
      if (toMinutes(vacationSingleEnd) <= toMinutes(vacationSingleStart)) {
        alert('End time must be later than start time.');
        return false;
      }
      unavailableStart = vacationSingleStart;
      unavailableEnd = vacationSingleEnd;
      recurrencePlan = { dates: [vacationSingleDate], truncated: false };
    }
  } else {
    alert('Select a valid request type.');
    return false;
  }

  if (!recurrencePlan.dates.length) {
    alert('No dates were generated. Make sure your selected date or date range is valid.');
    return false;
  }

  const blockedBlackoutDates = recurrencePlan.dates.filter((dateValue) => isBlackoutDate(dateValue, normalizeDepartment(getAgent(currentId)?.department)));
  if (blockedBlackoutDates.length > 0) {
    alert('Cannot submit due to blackout dates. Please check in with your manager directly.');
    return false;
  }

  const requestTimestamp = new Date().toISOString();
  const requestSeries = recurrenceSeries.length > 0
    ? recurrenceSeries
    : [{ day: recurrenceDay, dates: recurrencePlan.dates, recurrenceGroupId }];
  const nextRequests = requestSeries.flatMap((series) => series.dates.map((dateValue, index) => ({
    id: createId(),
    agentId: currentId,
    requesterUserId: null,
    requesterEmail,
    requesterName,
    availability: 'Unavailable',
    unavailabilityType,
    unavailableDate: dateValue,
    unavailableStart,
    unavailableEnd,
    note,
    recurrenceType,
    recurrenceDay: series.day || recurrenceDay,
    recurrenceEndDate: recurrenceType === 'weekly' ? String(recurrenceEndDate).slice(0, 10) : '',
    recurrenceGroupId: series.recurrenceGroupId || recurrenceGroupId,
    recurrenceSubmissionId,
    recurrenceInstance: index + 1,
    recurrenceTotal: series.dates.length,
    requestedAt: requestTimestamp,
    status: 'pending'
  })));

  const nextAvailabilityRequests = [...getAllAvailabilityRequests(), ...nextRequests];
  saveAvailabilityRequests(nextAvailabilityRequests);
  saveState();

  if (requesterEmail) {
    sendEmailNotification({
      to: requesterEmail,
      subject: 'Availability request received',
      body: `Hi ${requesterName}, your request has been submitted and is pending admin review.`,
      type: 'availability-public-submitted'
    });
  }

  const submittedCount = nextRequests.length;
  const truncationNote = recurrencePlan.truncated
    ? ' For safety, large recurring/date-range requests are capped per submission.'
    : '';
  alert(`${submittedCount} request${submittedCount === 1 ? '' : 's'} submitted successfully.${truncationNote}`);
  formElement.reset();
  render();
  return true;
}

function bindPublicAvailabilityFormConditionalFields() {
  const form = document.getElementById('public-availability-form');
  if (!(form instanceof HTMLFormElement)) return;

  const requestKindSelect = form.querySelector('select[name="requestKind"]');
  const vacationModeSelect = form.querySelector('select[name="vacationMode"]');
  const oneTimeFields = form.querySelector('#public-one-time-fields');
  const repeatingFields = form.querySelector('#public-repeating-fields');
  const vacationFields = form.querySelector('#public-vacation-fields');
  const vacationSingleFields = form.querySelector('#public-vacation-single-fields');
  const vacationRangeFields = form.querySelector('#public-vacation-range-fields');

  const updateVisibility = () => {
    const requestKind = requestKindSelect?.value || 'one-time-availability';
    if (oneTimeFields instanceof HTMLElement) {
      oneTimeFields.style.display = requestKind === 'one-time-availability' ? '' : 'none';
    }
    if (repeatingFields instanceof HTMLElement) {
      repeatingFields.style.display = requestKind === 'repeating-availability' ? '' : 'none';
    }
    if (vacationFields instanceof HTMLElement) {
      vacationFields.style.display = requestKind === 'vacation-time' ? '' : 'none';
    }
    const vacationMode = vacationModeSelect?.value || 'single-date';
    if (vacationSingleFields instanceof HTMLElement) {
      vacationSingleFields.style.display = vacationMode === 'single-date' ? '' : 'none';
    }
    if (vacationRangeFields instanceof HTMLElement) {
      vacationRangeFields.style.display = vacationMode === 'date-range' ? '' : 'none';
    }
  };

  requestKindSelect?.addEventListener('change', updateVisibility);
  vacationModeSelect?.addEventListener('change', updateVisibility);
  updateVisibility();
}

window.addEventListener('storage', (event) => {
  if (![storageKey, authUsersKey, sessionKey, projectTimeEntriesKey, availabilityRequestsKey, availabilityInboxKey, availabilityRequestLedgerKey, adminNotificationsReadKey].includes(event.key)) return;
  if (isCalendarEditInProgress()) return;
  syncFromStorage();
  render();
});

function markCalendarFormEdited(event) {
  const form = event.target?.closest?.('.calendar-view form');
  if (form) form.dataset.unsavedEdits = 'true';
}

document.addEventListener('input', markCalendarFormEdited);
document.addEventListener('change', markCalendarFormEdited);

function submitAvailabilityRequest(formElement) {
  const currentUser = getCurrentUser();
  if (!currentUser) {
    alert('Unable to submit request: no active user session.');
    return false;
  }
  const currentId = Number(currentUser.agentId) || getCurrentAgentId();
  if (!currentId) {
    alert('Unable to submit request: no agent is selected.');
    return false;
  }

  const formData = new FormData(formElement);
  const requestKind = String(formData.get('requestKind') || 'one-time-availability');
  const note = formData.get('note')?.toString().trim() || '';
  if (!note) {
    alert('Please add a note before submitting your request.');
    return false;
  }

  let unavailabilityType = 'Availability';
  let unavailableStart = '00:00';
  let unavailableEnd = '23:59';
  let recurrenceType = 'once';
  let recurrenceDay = '';
  let recurrenceEndDate = '';
  let recurrenceGroupId = '';
  let recurrenceSubmissionId = '';
  let recurrenceSeries = [];
  let recurrencePlan = { dates: [], truncated: false };
  let summaryLabel = '';

  if (requestKind === 'one-time-availability') {
    const oneTimeDate = String(formData.get('oneTimeDate') || '').trim();
    const oneTimeStart = String(formData.get('oneTimeStart') || '').trim();
    const oneTimeEnd = String(formData.get('oneTimeEnd') || '').trim();
    if (!oneTimeDate || !oneTimeStart || !oneTimeEnd) {
      alert('One-time availability requires a date, start time, and end time.');
      return false;
    }
    if (toMinutes(oneTimeEnd) <= toMinutes(oneTimeStart)) {
      alert('End time must be later than start time.');
      return false;
    }
    unavailabilityType = 'Availability';
    unavailableStart = oneTimeStart;
    unavailableEnd = oneTimeEnd;
    recurrencePlan = { dates: [oneTimeDate], truncated: false };
    summaryLabel = `${oneTimeDate} (${formatTimeRange(oneTimeStart, oneTimeEnd)})`;
  } else if (requestKind === 'repeating-availability') {
    const repeatingDays = getSelectedWeekdays(formData, 'repeatingDays');
    const repeatingStartDate = String(formData.get('repeatingStartDate') || '').trim();
    const repeatingEndDate = String(formData.get('repeatingEndDate') || '').trim();
    const repeatingStartTime = String(formData.get('repeatingStartTime') || '').trim();
    const repeatingEndTime = String(formData.get('repeatingEndTime') || '').trim();
    if (!repeatingDays.length || !repeatingStartDate || !repeatingEndDate || !repeatingStartTime || !repeatingEndTime) {
      alert('Repeating availability requires at least one day of the week, a start/end date range, and start/end time.');
      return false;
    }
    if (toMinutes(repeatingEndTime) <= toMinutes(repeatingStartTime)) {
      alert('End time must be later than start time.');
      return false;
    }
    unavailabilityType = 'Availability';
    unavailableStart = repeatingStartTime;
    unavailableEnd = repeatingEndTime;
    recurrenceType = 'weekly';
    recurrenceEndDate = repeatingEndDate;
    recurrenceSubmissionId = `weekly-request-${currentId}-${Date.now()}-${createId()}`;
    recurrenceSeries = buildWeeklyRecurringPlans(repeatingStartDate, repeatingDays, repeatingEndDate)
      .map((series) => ({
        ...series,
        recurrenceGroupId: `weekly-${currentId}-${Date.now()}-${createId()}`
      }));
    recurrencePlan = {
      dates: recurrenceSeries.flatMap((series) => series.dates),
      truncated: recurrenceSeries.some((series) => series.truncated)
    };
    summaryLabel = `weekly on ${repeatingDays.join(', ')} from ${repeatingStartDate} through ${repeatingEndDate} (${formatTimeRange(repeatingStartTime, repeatingEndTime)})`;
  } else if (requestKind === 'vacation-time') {
    const vacationMode = String(formData.get('vacationMode') || 'single-date').trim();
    unavailabilityType = 'PTO';
    if (vacationMode === 'date-range') {
      const vacationRangeStartDate = String(formData.get('vacationRangeStartDate') || '').trim();
      const vacationRangeEndDate = String(formData.get('vacationRangeEndDate') || '').trim();
      if (!vacationRangeStartDate || !vacationRangeEndDate) {
        alert('Vacation date range requires a start date and end date.');
        return false;
      }
      recurrencePlan = buildDateRangeDates(vacationRangeStartDate, vacationRangeEndDate);
      recurrenceGroupId = `range-${currentId}-${Date.now()}-${createId()}`;
      summaryLabel = `vacation from ${vacationRangeStartDate} through ${vacationRangeEndDate}`;
    } else {
      const vacationSingleDate = String(formData.get('vacationSingleDate') || '').trim();
      const vacationSingleStart = String(formData.get('vacationSingleStart') || '').trim();
      const vacationSingleEnd = String(formData.get('vacationSingleEnd') || '').trim();
      if (!vacationSingleDate || !vacationSingleStart || !vacationSingleEnd) {
        alert('Vacation single date requires a date, start time, and end time.');
        return false;
      }
      if (toMinutes(vacationSingleEnd) <= toMinutes(vacationSingleStart)) {
        alert('End time must be later than start time.');
        return false;
      }
      unavailableStart = vacationSingleStart;
      unavailableEnd = vacationSingleEnd;
      recurrencePlan = { dates: [vacationSingleDate], truncated: false };
      summaryLabel = `${vacationSingleDate} (${formatTimeRange(vacationSingleStart, vacationSingleEnd)})`;
    }
  } else {
    alert('Select a valid request type.');
    return false;
  }

  if (!recurrencePlan.dates.length) {
    alert('No dates were generated. Make sure your selected date or date range is valid.');
    return false;
  }

  const blockedBlackoutDates = recurrencePlan.dates.filter((dateValue) => isBlackoutDate(dateValue, normalizeDepartment(getAgent(currentId)?.department)));
  if (blockedBlackoutDates.length > 0) {
    alert('cannot submit due to blackout dates. please check in with your manager directly');
    return false;
  }

  const requesterName = getAgent(currentId)?.name || currentUser.username || 'Agent';
  const requestTimestamp = new Date().toISOString();

  const requestSeries = recurrenceSeries.length > 0
    ? recurrenceSeries
    : [{ day: recurrenceDay, dates: recurrencePlan.dates, recurrenceGroupId }];
  const nextRequests = requestSeries.flatMap((series) => series.dates.map((dateValue, index) => ({
    id: createId(),
    agentId: currentId,
    requesterUserId: currentUser.id,
    requesterEmail: currentUser.email || '',
    requesterName,
    availability: 'Unavailable',
    unavailabilityType,
    unavailableDate: dateValue,
    unavailableStart,
    unavailableEnd,
    note,
    recurrenceType,
    recurrenceDay: series.day || recurrenceDay,
    recurrenceEndDate: recurrenceType === 'weekly' ? String(recurrenceEndDate).slice(0, 10) : '',
    recurrenceGroupId: series.recurrenceGroupId || recurrenceGroupId,
    recurrenceSubmissionId,
    recurrenceInstance: index + 1,
    recurrenceTotal: series.dates.length,
    requestedAt: requestTimestamp,
    status: 'pending'
  })));

  const nextAvailabilityRequests = [...getAllAvailabilityRequests(), ...nextRequests];
  saveAvailabilityRequests(nextAvailabilityRequests);
  saveState();

  const recurrenceSummary = summaryLabel || (recurrenceType === 'weekly'
    ? `weekly every ${recurrenceDay} through ${String(recurrenceEndDate).slice(0, 10)}`
    : recurrencePlan.dates[0]);

  sendEmailNotification({
    to: currentUser.email || '',
    subject: 'Unavailability request received',
    body: `Hi ${requesterName}, your unavailability request (${recurrenceSummary}, ${formatTimeRange(unavailableStart, unavailableEnd)}) has been submitted successfully.`,
    type: 'availability-submitted'
  });

  const outboxCount = loadEmailOutbox().length;
  const submittedCount = nextRequests.length;
  const requestLabel = submittedCount === 1 ? 'request' : 'requests';
  const truncationNote = recurrencePlan.truncated
    ? ' For safety, large recurring/date-range requests are capped per submission.'
    : '';
  alert(`${submittedCount} unavailability ${requestLabel} submitted. Email outbox now has ${outboxCount} message${outboxCount === 1 ? '' : 's'}.${truncationNote}`);
  render();
  return true;
}

function bindAvailabilitySubmitFallback() {
  if (availabilitySubmitFallbackBound) return;
  document.addEventListener('submit', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLFormElement)) return;
    if (target.id !== 'agent-availability-form') return;
    if (target.dataset.availabilityHandled === '1') {
      delete target.dataset.availabilityHandled;
      return;
    }
    event.preventDefault();
    submitAvailabilityRequest(target);
  });
  availabilitySubmitFallbackBound = true;
}

function bindAvailabilityFormConditionalFields(formId, fieldIdPrefix) {
  const form = document.getElementById(formId);
  if (!(form instanceof HTMLFormElement)) return;

  const requestKindSelect = form.querySelector('select[name="requestKind"]');
  const vacationModeSelect = form.querySelector('select[name="vacationMode"]');
  const oneTimeFields = form.querySelector(`#${fieldIdPrefix}-one-time-fields`);
  const repeatingFields = form.querySelector(`#${fieldIdPrefix}-repeating-fields`);
  const vacationFields = form.querySelector(`#${fieldIdPrefix}-vacation-fields`);
  const vacationSingleFields = form.querySelector(`#${fieldIdPrefix}-vacation-single-fields`);
  const vacationRangeFields = form.querySelector(`#${fieldIdPrefix}-vacation-range-fields`);

  // The admin form uses the same request fields and conditional behavior as the agent form.
  const oneTimeDate = form.querySelector('input[name="oneTimeDate"]');
  const oneTimeStart = form.querySelector('input[name="oneTimeStart"]');
  const oneTimeEnd = form.querySelector('input[name="oneTimeEnd"]');

  const repeatingStartDate = form.querySelector('input[name="repeatingStartDate"]');
  const repeatingEndDate = form.querySelector('input[name="repeatingEndDate"]');
  const repeatingStartTime = form.querySelector('input[name="repeatingStartTime"]');
  const repeatingEndTime = form.querySelector('input[name="repeatingEndTime"]');
  const vacationSingleDate = form.querySelector('input[name="vacationSingleDate"]');
  const vacationSingleStart = form.querySelector('input[name="vacationSingleStart"]');
  const vacationSingleEnd = form.querySelector('input[name="vacationSingleEnd"]');
  const vacationRangeStartDate = form.querySelector('input[name="vacationRangeStartDate"]');
  const vacationRangeEndDate = form.querySelector('input[name="vacationRangeEndDate"]');

  const setVisible = (element, visible) => {
    if (!(element instanceof HTMLElement)) return;
    element.style.display = visible ? '' : 'none';
  };

  const setRequired = (element, required) => {
    if (element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement) {
      element.required = required;
    }
  };

  const updateFormState = () => {
    const requestKind = String(requestKindSelect?.value || 'one-time-availability');
    const vacationMode = String(vacationModeSelect?.value || 'single-date');

    const showOneTime = requestKind === 'one-time-availability';
    const showRepeating = requestKind === 'repeating-availability';
    const showVacation = requestKind === 'vacation-time';
    const showVacationSingle = showVacation && vacationMode === 'single-date';
    const showVacationRange = showVacation && vacationMode === 'date-range';

    setVisible(oneTimeFields, showOneTime);
    setVisible(repeatingFields, showRepeating);
    setVisible(vacationFields, showVacation);
    setVisible(vacationSingleFields, showVacationSingle);
    setVisible(vacationRangeFields, showVacationRange);

    setRequired(oneTimeDate, showOneTime);
    setRequired(oneTimeStart, showOneTime);
    setRequired(oneTimeEnd, showOneTime);

    setRequired(repeatingStartDate, showRepeating);
    setRequired(repeatingEndDate, showRepeating);
    setRequired(repeatingStartTime, showRepeating);
    setRequired(repeatingEndTime, showRepeating);

    setRequired(vacationSingleDate, showVacationSingle);
    setRequired(vacationSingleStart, showVacationSingle);
    setRequired(vacationSingleEnd, showVacationSingle);

    setRequired(vacationRangeStartDate, showVacationRange);
    setRequired(vacationRangeEndDate, showVacationRange);
  };

  requestKindSelect?.addEventListener('change', updateFormState);
  vacationModeSelect?.addEventListener('change', updateFormState);
  updateFormState();
}

function bindProfilePhotoHandlers() {
  document.getElementById('upload-profile-photo-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const currentUser = getCurrentUser();
    if (!currentUser) return;

    const formData = new FormData(event.currentTarget);
    const profilePhoto = formData.get('profilePhoto');
    if (!(profilePhoto instanceof File) || profilePhoto.size <= 0) {
      alert('Please choose an image file to upload.');
      return;
    }
    if (!String(profilePhoto.type || '').toLowerCase().startsWith('image/')) {
      alert('Profile photo must be an image file.');
      return;
    }
    if (profilePhoto.size > (8 * 1024 * 1024)) {
      alert('Profile photo must be 8 MB or smaller.');
      return;
    }

    try {
      const imageDataUrl = await optimizeImageFileForProfilePhoto(profilePhoto);
      if (!String(imageDataUrl || '').startsWith('data:image/')) {
        alert('Unable to process the selected image. Please choose a different file.');
        return;
      }
      const imageByteSize = getDataUrlApproxBytes(imageDataUrl);
      if (imageByteSize > (700 * 1024)) {
        alert(`Processed profile photo is still too large to save reliably (${formatBytes(imageByteSize)}). Please choose a smaller image.`);
        return;
      }
      authUsers = authUsers.map((user) => user.id === currentUser.id
        ? {
            ...user,
            profilePhotoDataUrl: imageDataUrl,
            updatedAt: getCurrentIsoTimestamp(),
            profileUpdatedAt: getCurrentIsoTimestamp()
          }
        : user);
      const didSavePhoto = saveAuthUsers();
      if (!didSavePhoto) {
        alert('Unable to save profile photo. Storage may be full on this device. Please try a smaller image.');
        syncFromStorage();
        render();
        return;
      }
      alert('Profile photo uploaded successfully.');
      render();
    } catch {
      alert('Unable to upload the selected profile photo. Please try again.');
    }
  });

  document.getElementById('remove-profile-photo')?.addEventListener('click', () => {
    const currentUser = getCurrentUser();
    if (!currentUser) return;
    authUsers = authUsers.map((user) => user.id === currentUser.id
      ? {
          ...user,
          profilePhotoDataUrl: '',
          updatedAt: getCurrentIsoTimestamp(),
          profileUpdatedAt: getCurrentIsoTimestamp()
        }
      : user);
    const didSavePhotoRemoval = saveAuthUsers();
    if (!didSavePhotoRemoval) {
      alert('Unable to save profile photo changes. Storage may be full on this device.');
      syncFromStorage();
      render();
      return;
    }
    alert('Profile photo removed.');
    render();
  });
}

function bindEvents() {
  restoreActiveFormDrafts();
  const activeUser = getCurrentUser();
  const canManageCalendar = canManageSchedule(activeUser);
  const canMarkAbsence = canMarkShiftAbsences(activeUser);

  document.querySelectorAll('[data-cancel-own-availability-request]').forEach((button) => {
    button.addEventListener('click', () => {
      cancelOwnAvailabilityRequest(button.getAttribute('data-cancel-own-availability-request'));
    });
  });

  if (pageMode === 'admin-options') {
    document.getElementById('add-admin-form')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const formData = new FormData(event.currentTarget);
      const name = String(formData.get('name') || '').trim();
      const jobTitle = String(formData.get('jobTitle') || '').trim();
      const department = normalizeDepartment(formData.get('department'));
      const email = normalizeEmail(formData.get('email'));
      const phone = normalizePhone(formData.get('phone'));
      const accessRole = normalizeUserRole(formData.get('accessRole'));
      const managedTeams = normalizeManagedTeams(formData.getAll('managedTeams'));

      if (!name || !jobTitle) {
        alert('Manager name and job title are required.');
        return;
      }
      if (email && authUsers.some((user) => normalizeEmail(user.email) === email)) {
        alert('That email address is already in use by another account.');
        return;
      }

      const timestamp = getCurrentIsoTimestamp();
      const nextAdminUser = withRequiredEmail({
        id: createId(),
        username: createUniqueAccountUsername(email, 'manager'),
        name,
        jobTitle,
        department,
        email,
        phone,
        managedTeams,
        password: createTemporaryPassword(),
        createdAt: timestamp,
        updatedAt: timestamp,
        profileUpdatedAt: timestamp,
        role: accessRole
      });
      authUsers.push(nextAdminUser);
      const didSaveLocal = saveAuthUsers();
      const didSaveRemote = didSaveLocal ? await saveAuthUsersToBackend() : false;
      if (!didSaveLocal || !didSaveRemote) {
        adminManagerNotice = {
          type: 'error',
          text: 'Unable to save the manager account to the shared backend. Please try again before leaving this page.',
          resetLink: ''
        };
        render();
        return;
      }

      const inviteResult = email ? sendAdminInviteEmail(nextAdminUser) : null;
      adminManagerNotice = {
        type: 'success',
        text: email ? 'Manager added and invitation email queued.' : 'Manager added. No email was provided, so no invitation was sent.',
        resetLink: inviteResult?.resetLink || ''
      };
      render();
    });

    document.querySelectorAll('[data-update-admin-form]').forEach((form) => {
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const adminId = Number(form.getAttribute('data-update-admin-form'));
        const adminUser = authUsers.find((user) => Number(user.id) === adminId && (isAdminUser(user) || isAdminAssistantUser(user) || isAdminAssistantProfilesUser(user)));
        if (!adminUser) return;

        const formData = new FormData(form);
        const name = String(formData.get('name') || '').trim();
        const jobTitle = String(formData.get('jobTitle') || '').trim();
        const department = normalizeDepartment(formData.get('department'));
        const email = normalizeEmail(formData.get('email'));
        const phone = normalizePhone(formData.get('phone'));
        const accessRole = normalizeUserRole(formData.get('accessRole'));
        const managedTeams = normalizeManagedTeams(formData.getAll('managedTeams'));

        if (!name || !jobTitle) {
          alert('Manager name and job title are required.');
          return;
        }
        if (email && authUsers.some((user) => Number(user.id) !== adminId && normalizeEmail(user.email) === email)) {
          alert('That email address is already in use by another account.');
          return;
        }
        if (isAdminUser(adminUser) && accessRole !== userRoles.admin && adminUser.isActive !== false && getActiveAdminCount() <= 1) {
          alert('You cannot change the last active admin to a non-admin role.');
          return;
        }

        const timestamp = getCurrentIsoTimestamp();
        authUsers = authUsers.map((user) => Number(user.id) === adminId
          ? { ...user, name, jobTitle, department, email, phone, managedTeams, role: accessRole, updatedAt: timestamp, profileUpdatedAt: timestamp }
          : user);
        const didSaveLocal = saveAuthUsers();
        const didSaveRemote = didSaveLocal ? await saveAuthUsersToBackend() : false;
        adminManagerNotice = didSaveLocal && didSaveRemote
          ? { type: 'success', text: 'Manager details updated successfully.', resetLink: '' }
          : { type: 'error', text: 'Unable to save manager details to the shared backend. Please try again before leaving this page.', resetLink: '' };
        render();
      });
    });

    document.querySelectorAll('[data-toggle-admin-active]').forEach((button) => {
      button.addEventListener('click', async () => {
        const adminId = Number(button.getAttribute('data-toggle-admin-active'));
        const activeUser = getCurrentUser();
        const adminUser = authUsers.find((user) => Number(user.id) === adminId && (isAdminUser(user) || isAdminAssistantUser(user) || isAdminAssistantProfilesUser(user)));
        if (!adminUser) return;
        if (getCurrentUserDepartmentScope() === 'Box Office' && normalizeDepartment(adminUser.department) === 'Audience Services') {
          alert('Box Office admin accounts cannot deactivate Audience Services managers.');
          return;
        }

        const isDeactivating = adminUser.isActive !== false;
        if (isDeactivating && isAdminUser(adminUser) && getActiveAdminCount() <= 1) {
          alert('You cannot deactivate the last active admin account.');
          return;
        }
        const actionLabel = isDeactivating ? 'deactivate' : 'reactivate';
        if (!confirm(`Are you sure you want to ${actionLabel} ${adminUser.name || adminUser.username || 'this manager'}?`)) return;

        authUsers = authUsers.map((user) => Number(user.id) === adminId
          ? { ...user, isActive: !isDeactivating, updatedAt: getCurrentIsoTimestamp() }
          : user);
        const didSaveLocal = saveAuthUsers();
        const didSaveRemote = didSaveLocal ? await saveAuthUsersToBackend() : false;
        if (!didSaveLocal || !didSaveRemote) {
          adminManagerNotice = {
            type: 'error',
            text: 'Unable to save manager status to the shared backend. Please try again.',
            resetLink: ''
          };
          render();
          return;
        }
        if (Number(activeUser?.id) === adminId && isDeactivating) {
          clearSession();
          alert('Your manager account was deactivated.');
          render();
          return;
        }
        adminManagerNotice = {
          type: 'success',
          text: `Manager account ${isDeactivating ? 'deactivated' : 'reactivated'}.`,
          resetLink: ''
        };
        render();
      });
    });

    document.querySelectorAll('[data-remove-admin]').forEach((button) => {
      button.addEventListener('click', async () => {
        const adminId = Number(button.getAttribute('data-remove-admin'));
        const activeUser = getCurrentUser();
        const adminUser = authUsers.find((user) => Number(user.id) === adminId && (isAdminUser(user) || isAdminAssistantUser(user) || isAdminAssistantProfilesUser(user)));
        if (!adminUser) return;
        if (getCurrentUserDepartmentScope() === 'Box Office') {
          alert('Box Office admin accounts cannot remove other managers.');
          return;
        }
        if (Number(activeUser?.id) === adminId) {
          alert('You cannot remove the manager account you are currently signed in with.');
          return;
        }
        if (isAdminUser(adminUser) && adminUser.isActive !== false && getActiveAdminCount() <= 1) {
          alert('You cannot remove the last active admin account.');
          return;
        }
        if (!confirm(`Remove manager ${adminUser.name || adminUser.username || 'this account'}?`)) return;

        authUsers = authUsers.filter((user) => Number(user.id) !== adminId);
        const didSaveLocal = saveAuthUsers();
        const didSaveRemote = didSaveLocal ? await saveAuthUsersToBackend() : false;
        adminManagerNotice = didSaveLocal && didSaveRemote
          ? { type: 'success', text: 'Manager account removed.', resetLink: '' }
          : { type: 'error', text: 'Unable to remove manager from the shared backend. Please try again.', resetLink: '' };
        render();
      });
    });
  }

  document.getElementById('admin-blackout-dates-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const scope = getCurrentUserDepartmentScope();
    const enteredDates = normalizeBlackoutDates(formData.get('blackoutDates'));
    const otherScopeEntries = normalizeBlackoutDateEntries(state.blackoutDates).filter((entry) => entry.department !== scope);
    state.blackoutDates = normalizeBlackoutDateEntries([
      ...otherScopeEntries,
      ...enteredDates.map((date) => ({ date, department: scope }))
    ]);
    saveState();
    if (pageMode === 'profile') {
      adminProfileNotice = {
        type: 'success',
        text: 'Blackout dates saved. Agents cannot submit time-off requests for those dates.'
      };
    } else {
      alert('Blackout dates saved. Agents cannot submit time-off requests for those dates.');
    }
    render();
  });

  document.querySelectorAll('[data-blackout-department-select]').forEach((select) => {
    select.addEventListener('change', () => {
      const [entryDate, entryDepartment] = String(select.getAttribute('data-blackout-department-select') || '').split('|');
      updateBlackoutDateDepartment(entryDate, entryDepartment, select.value);
      saveState();
      render();
    });
  });

  document.querySelectorAll('[data-remove-blackout-date]').forEach((button) => {
    button.addEventListener('click', () => {
      const [entryDate, entryDepartment] = String(button.getAttribute('data-remove-blackout-date') || '').split('|');
      removeBlackoutDateEntry(entryDate, entryDepartment);
      saveState();
      render();
    });
  });

  document.querySelectorAll('[data-open-availability-marker]').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const requestIds = String(button.getAttribute('data-open-availability-marker') || '')
        .split(',')
        .map((value) => Number(value))
        .filter((value) => Number.isFinite(value));
      const requests = requestIds
        .map((requestId) => getAllAvailabilityRequests().find((entry) => Number(entry.id) === requestId))
        .filter((request) => canViewAvailabilityRequestOnAgentCalendar(request))
        .filter(Boolean);
      if (requests.length === 0) return;
      openAvailabilityRequestListModal(requests, button.getAttribute('data-open-availability-marker-label') || 'selected date');
    });
  });

  document.getElementById('open-add-agent-modal')?.addEventListener('click', () => {
    if (!isAdminUser(getCurrentUser())) return;
    openAddAgentModal(submitNewAgent);
  });

  // Returns true when the agent was created so the modal can close; false keeps it open for corrections.
  function submitNewAgent(formData) {
    if (!isAdminUser(getCurrentUser())) return false;
    const name = formData.get('name')?.toString().trim();
    const email = normalizeEmail(formData.get('email'));
    const requestedAccessRole = normalizeUserRole(formData.get('accessRole'));
    const accessRole = requestedAccessRole === userRoles.admin ? userRoles.agent : requestedAccessRole;
    const role = normalizeRoleLabel(formData.get('role')?.toString().trim() || getPrimaryRole(), getRoleCatalog());
    const payRateRaw = formData.get('payRate')?.toString().trim() || '0';
    const payRate = parseCurrencyAmount(payRateRaw);
    const maxInOfficeShifts = normalizeMaxInOfficeShifts(formData.get('maxInOfficeShifts'));
    const maxShiftsPerWeek = normalizeMaxShiftsPerWeek(formData.get('maxShiftsPerWeek'));
    if (!name) {
      alert('Name is required to add an agent.');
      return false;
    }
    if (!Number.isFinite(payRate) || payRate < 0) {
      alert('Pay rate must be a valid non-negative amount (example: $15.45).');
      return false;
    }
    if (isAgentEmailInUse(email)) {
      alert('That email is already in use by another account.');
      return false;
    }
    removeStaleAgentAccountsForEmail(email);
    const agentId = createId();
    const createdAt = getCurrentIsoTimestamp();
    state.agents.push({
      id: agentId,
      name,
      email,
      team: normalizeTeamLabel(formData.get('team')?.toString().trim() || teamOptions[0]),
      department: normalizeDepartment(formData.get('department')),
      employmentType: normalizeEmploymentType(formData.get('employmentType')),
      role,
      payRate,
      attendancePoints: normalizeAttendancePoints(formData.get('attendancePoints')),
      pronouns: normalizePronouns(formData.get('pronouns')),
      shiftboardId: normalizeShiftboardId(formData.get('shiftboardId')),
      skills: normalizeAgentSkills(formData.getAll('skills')),
      maxInOfficeShifts,
      maxShiftsPerWeek,
      availability: 'Available',
      createdAt,
      profileUpdatedAt: createdAt
    });

    const nextUser = withRequiredEmail({
      id: createId(),
      username: createUniqueAgentUsername(email),
      email,
      phone: '',
      password: createTemporaryPassword(),
        passwordUpdatedAt: createdAt,
      createdAt,
      profileUpdatedAt: createdAt,
      mustChangePassword: true,
      calendarFeedToken: createCalendarFeedToken(),
      pronouns: normalizePronouns(formData.get('pronouns')),
      role: accessRole,
      agentId
    });
    authUsers.push(nextUser);
    const didSaveAuthUsers = saveAuthUsers();
    const didSaveState = saveState();
    if (!didSaveAuthUsers || !didSaveState) {
      alert('Unable to save the new agent permanently. Please check browser storage settings and try again.');
      syncFromStorage();
      render();
      return false;
    }

    state.ui.agentSearch = '';
    state.ui.currentAgentId = agentId;
    saveUiState();
    // Ensure the new agent is immediately visible in shared state, without waiting for invite flow.
    void flushLocalSnapshotSync();

    const inviteResult = email ? sendAgentInviteEmail(nextUser, name, nextUser.password) : null;

    const outboxCount = loadEmailOutbox().length;
    if (!email) {
      alert(`Agent added. No email was provided, so no invite was sent.\n\nUsername: ${nextUser.username}\nTemporary password: ${nextUser.password}\nSign-in link: ${getAppLoginUrl()}`);
    } else if (isEmailQueuedWithoutWebhookDelivery(inviteResult?.deliveryStatus)) {
      alert(`Agent added. Invite was queued in Email outbox because outgoing email or webhook delivery is disabled. Configure Admin options > Email delivery to send real emails.\n\nTemporary password: ${inviteResult?.temporaryPassword || '(not available)'}\nSign-in link: ${inviteResult?.signInLink || getAppLoginUrl()}`);
    } else {
      alert(`Agent added and invitation email queued for delivery. Email outbox now has ${outboxCount} message${outboxCount === 1 ? '' : 's'}.`);
    }
    render();
    return true;
  }

  document.getElementById('add-shift-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!canManageCalendar) {
      alert('Only admin users can add shifts to the schedule.');
      return;
    }
    const formData = new FormData(event.currentTarget);
    const agentId = formData.get('agentId') ? Number(formData.get('agentId')) : null;
    const templateId = Number(formData.get('templateId')) || 0;
    const selectedTemplate = templateId ? state.templates.find((template) => Number(template.id) === templateId) : null;
    const requestedRole = formData.get('role')?.toString().trim() || String(selectedTemplate?.role || '').trim();
    if (isInOfficeRole(requestedRole)) {
      alert('In-person shifts are no longer available.');
      return;
    }
    const role = requestedRole ? normalizeRoleLabel(requestedRole, getRoleCatalog()) : '';
    const start = formData.get('start')?.toString();
    const end = formData.get('end')?.toString();
    const requestedLocation = formData.get('location')?.toString().trim() || String(selectedTemplate?.location || '').trim();
    const location = requestedLocation && getAgentLocationCatalog().includes(requestedLocation) ? requestedLocation : '';
    const requestedVenue = formData.get('venue')?.toString().trim() || String(selectedTemplate?.venue || '').trim();
    const venue = requestedVenue && getLocationCatalogForScope().includes(requestedVenue) ? requestedVenue : '';
    const date = formData.get('date')?.toString() || '';
    const day = getDayFromDate(date);
    if (!day || !start || !end || !date || !location) {
      alert('Choose a date, start time, end time, and location before adding the shift.');
      return;
    }
    if (toMinutes(end) <= toMinutes(start)) {
      alert('End time must be later than start time.');
      return;
    }
    if (!await confirmShiftAssignmentWithTimeOffWarning(agentId, date, start, end, {
      durationHours: getDurationHours(start, end),
      role,
      location
    })) return;

    const createdAt = getCurrentIsoTimestamp();
    state.shifts.push({
      id: createId(),
      day,
      date,
      agentId,
      role,
      start,
      end,
      durationHours: getDurationHours(start, end),
      location,
      venue,
      status: shiftStatuses.draft,
      createdAt,
      updatedAt: createdAt,
      publishedAt: ''
    });
    state.ui = state.ui && typeof state.ui === 'object' ? state.ui : {};
    state.ui.calendar = state.ui.calendar && typeof state.ui.calendar === 'object' ? state.ui.calendar : {};
    state.ui.calendar.weekReference = date;
    state.ui.calendar.search = '';
    state.ui.calendar.day = 'All';
    state.ui.calendar.agentId = 'All';
    state.ui.calendar.role = 'All';
    state.ui.calendar.team = 'All';
    state.ui.calendar.agentName = '';
    state.ui.calendar.date = '';
    state.ui.calendar.location = 'All';
    const didSaveState = saveState();
    if (!didSaveState || !didPersistShifts()) {
      const didSaveRemote = await saveStateToBackendFallback();
      if (didSaveRemote) {
        render();
        return;
      }
      alert('The shift was created in memory but could not be saved locally. Please reload and try again after checking browser storage.' );
      render();
      return;
    }
    render();
    const didSaveRemote = await saveStateToBackendFallback();
    if (!didSaveRemote) {
      alert('The shift was saved in this browser but could not be synced to the shared schedule. Please try again before leaving this page.');
      return;
    }
  });

  document.querySelector('#add-shift-form select[name="templateId"]')?.addEventListener('change', (event) => {
    if (!canManageCalendar) return;
    const select = event.currentTarget;
    const form = select?.closest('form');
    if (!(select instanceof HTMLSelectElement) || !(form instanceof HTMLFormElement)) return;
    const templateId = Number(select.value);
    if (!templateId) return;
    const template = state.templates.find((item) => Number(item.id) === templateId);
    if (!template) return;

    const startInput = form.querySelector('input[name="start"]');
    const endInput = form.querySelector('input[name="end"]');

    if (startInput instanceof HTMLInputElement && template.start) {
      startInput.value = normalizeTimeInputValue(template.start) || template.start;
    }
    if (endInput instanceof HTMLInputElement && template.end) {
      endInput.value = normalizeTimeInputValue(template.end) || template.end;
    }
  });

  document.getElementById('admin-backend-sync-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const backendApiUrl = normalizeBackendUrl(formData.get('backendApiUrl'));
    if (!backendApiUrl) {
      alert('Enter a valid backend URL that ends with /api.');
      return;
    }
    safeSetLocalStorage(backendUrlKey, backendApiUrl);
    alert('Backend URL saved. The app will reload and sync to shared data.');
    window.location.reload();
  });

  document.getElementById('clear-backend-url')?.addEventListener('click', () => {
    localStorage.removeItem(backendUrlKey);
    alert('Backend URL cleared. The app will reload with local browser storage mode.');
    window.location.reload();
  });

  document.getElementById('add-shift-template-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const name = String(formData.get('name') || '').trim();
    const start = String(formData.get('start') || '').trim();
    const end = String(formData.get('end') || '').trim();
    const active = formData.get('active') !== null;
    if (!name || !start || !end || toMinutes(end) <= toMinutes(start)) {
      alert('Template name, start, and end are required. Use 12-hour time (for example, 8:00 AM). End time must be later than start time.');
      return;
    }

    state.templates.push({
      id: createId(),
      name,
      start,
      end,
      durationHours: getDurationHours(start, end),
      active,
      role: '',
      location: '',
      department: normalizeDepartment(formData.get('department'))
    });
    saveState();
    if (!didPersistTemplates()) {
      void saveStateToBackendFallback();
      render();
      return;
    }
    queueImmediateBackendSnapshotSync();
    render();
  });

  document.querySelectorAll('[data-update-shift-template]').forEach((form) => {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const templateId = Number(form.getAttribute('data-update-shift-template'));
      if (!templateId) return;
      const formData = new FormData(form);
      const name = String(formData.get('name') || '').trim();
      const start = String(formData.get('start') || '').trim();
      const end = String(formData.get('end') || '').trim();
      const active = formData.get('active') !== null;
      if (!name || !start || !end || toMinutes(end) <= toMinutes(start)) {
        alert('Template name, start, and end are required. Use 12-hour time (for example, 8:00 AM). End time must be later than start time.');
        return;
      }

      state.templates = state.templates.map((template) => Number(template.id) === templateId
        ? {
            ...template,
            name,
            start,
            end,
            durationHours: getDurationHours(start, end),
            active,
            role: '',
            location: '',
            department: normalizeDepartment(formData.get('department'))
          }
        : template);
      saveState();
      if (!didPersistTemplates()) {
        void saveStateToBackendFallback();
        render();
        return;
      }
      queueImmediateBackendSnapshotSync();
      render();
    });
  });

  document.querySelectorAll('[data-remove-shift-template]').forEach((button) => {
    button.addEventListener('click', () => {
      const templateId = Number(button.getAttribute('data-remove-shift-template'));
      if (!templateId) return;
      const template = state.templates.find((item) => Number(item.id) === templateId);
      const templateName = String(template?.name || 'this template').trim() || 'this template';
      const shouldDelete = confirm(`Delete shift template ${templateName}?`);
      if (!shouldDelete) return;
      state.templates = state.templates.filter((template) => Number(template.id) !== templateId);
      saveState();
      if (!didPersistTemplates()) {
        void saveStateToBackendFallback();
        render();
        return;
      }
      queueImmediateBackendSnapshotSync();
      render();
    });
  });

  document.getElementById('upload-policy-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const currentUser = getCurrentUser();
    if (currentUser?.role !== 'admin') return;
    const formElement = event.currentTarget;
    if (!(formElement instanceof HTMLFormElement)) return;
    const fileInput = formElement.querySelector('input[name="policyFile"]');
    if (!(fileInput instanceof HTMLInputElement)) return;
    const departmentInput = formElement.querySelector('select[name="department"]');
    const selectedDepartment = normalizeDepartment(departmentInput instanceof HTMLSelectElement ? departmentInput.value : '');
    const selectedFile = fileInput.files?.[0];
    if (!selectedFile) {
      alert('Choose a file to upload.');
      return;
    }
    const selectedFileName = String(selectedFile.name || '').trim().toLowerCase();
    const selectedFileType = String(selectedFile.type || '').trim().toLowerCase();
    const isPdfPolicy = selectedFileType === 'application/pdf' || selectedFileName.endsWith('.pdf');
    const isDocxPolicyFile = selectedFileType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' || selectedFileName.endsWith('.docx');
    if (!isPdfPolicy && !isDocxPolicyFile) {
      alert('Please upload a PDF or DOCX file.');
      return;
    }
    if ((Number(selectedFile.size) || 0) > maxPolicyUploadBytes) {
      alert(`This file is too large to store reliably in the browser (${formatBytes(selectedFile.size)}). Please upload a file smaller than ${formatBytes(maxPolicyUploadBytes)}.`);
      return;
    }

    try {
      const fileArrayBuffer = await selectedFile.arrayBuffer();
      const fileBytes = new Uint8Array(fileArrayBuffer);
      if (!fileBytes.length) {
        alert('Unable to read the selected file.');
        return;
      }

      const policyNameExists = (Array.isArray(state.policies) ? state.policies : [])
        .some((policy) => String(policy.name || '').trim().toLowerCase() === selectedFile.name.trim().toLowerCase());
      if (policyNameExists) {
        const shouldReplace = confirm('A policy with this file name already exists. Upload anyway?');
        if (!shouldReplace) return;
      }

      const nextPolicyId = createId();
      const didSavePolicyFile = await savePolicyFileBytes(nextPolicyId, selectedFile.type || 'application/octet-stream', fileBytes);
      if (!didSavePolicyFile) {
        alert('Unable to sync this policy file right now. Agent previews/downloads require successful backend file sync. Please try again.');
        return;
      }

      const nextPolicies = [
        ...(Array.isArray(state.policies) ? state.policies : []),
        {
          id: nextPolicyId,
          name: selectedFile.name,
          mimeType: resolvePolicyMimeType({
            name: selectedFile.name,
            mimeType: selectedFile.type || 'application/octet-stream'
          }),
          sizeBytes: Number(selectedFile.size) || 0,
          department: selectedDepartment,
          uploadedAt: new Date().toISOString()
        }
      ];
      state.policies = nextPolicies;
      const didSaveState = saveState();
      if (!didSaveState) {
        await deletePolicyFileBytes(nextPolicyId);
        alert('Unable to save this policy file permanently. Browser storage may be full. Try a smaller PDF/DOCX or remove older uploads.');
        syncFromStorage();
        render();
        return;
      }
      render();
    } catch {
      alert('Unable to upload this policy file right now.');
    }
  });

  document.querySelectorAll('[data-delete-policy]').forEach((button) => {
    button.addEventListener('click', async () => {
      const currentUser = getCurrentUser();
      if (currentUser?.role !== 'admin') return;
      const policyId = Number(button.getAttribute('data-delete-policy'));
      if (!policyId) return;
      const policy = (Array.isArray(state.policies) ? state.policies : []).find((item) => Number(item.id) === policyId);
      if (!policy) return;
      const shouldDelete = confirm(`Delete policy ${policy.name || 'this file'}?`);
      if (!shouldDelete) return;
      const didDeletePolicyFile = await deletePolicyFileBytes(policyId);
      if (!didDeletePolicyFile) {
        alert('Unable to remove stored policy file bytes from browser storage right now. The policy entry will still be removed.');
      }
      state.policies = (Array.isArray(state.policies) ? state.policies : []).filter((item) => Number(item.id) !== policyId);
      const didSaveState = saveState();
      if (!didSaveState) {
        alert('Unable to remove this policy permanently right now. Please check browser storage settings and try again.');
        syncFromStorage();
      }
      render();
    });
  });

  document.querySelectorAll('[data-download-policy]').forEach((button) => {
    button.addEventListener('click', async () => {
      const policyId = Number(button.getAttribute('data-download-policy'));
      if (!policyId) return;
      const policy = (Array.isArray(state.policies) ? state.policies : []).find((item) => Number(item.id) === policyId);
      if (!policy) return;
      await triggerPolicyDownload(policy);
    });
  });

  document.querySelectorAll('[data-preview-policy]').forEach((button) => {
    button.addEventListener('click', async () => {
      const policyId = Number(button.getAttribute('data-preview-policy'));
      if (!policyId) return;
      const policy = (Array.isArray(state.policies) ? state.policies : []).find((item) => Number(item.id) === policyId);
      if (!policy) return;
      const resolvedMimeType = resolvePolicyMimeType(policy);
      const shouldPreopenTab = resolvedMimeType === 'application/pdf';
      const preopenedWindow = shouldPreopenTab ? window.open('about:blank', '_blank') : null;
      if (preopenedWindow && !preopenedWindow.closed) {
        try {
          preopenedWindow.document.title = 'Loading policy preview...';
          preopenedWindow.document.body.innerHTML = '<p style="font-family:Arial,sans-serif; padding:16px;">Loading PDF preview...</p>';
        } catch {
          // Ignore if browser restricts document access.
        }
      }
      await openPolicyPreviewModal(policy, { preopenedWindow });
    });
  });

  document.getElementById('policy-preview-close')?.addEventListener('click', () => {
    closePolicyPreviewModal();
  });

  document.getElementById('policy-preview-modal')?.addEventListener('click', (event) => {
    if (event.target === event.currentTarget) {
      closePolicyPreviewModal();
    }
  });

  document.getElementById('add-shift-location-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    if (getCurrentUserDepartmentScope() === 'Box Office') {
      alert('Box Office admin accounts cannot add or change venues.');
      return;
    }
    const formData = new FormData(event.currentTarget);
    const location = String(formData.get('location') || '').trim();
    const department = normalizeDepartment(formData.get('department'));
    if (!location) return;
    if (getLocationCatalog().some((item) => item.toLowerCase() === location.toLowerCase())) {
      alert('That venue already exists.');
      return;
    }
    state.locationCatalog = [...getLocationCatalog(), location];
    setLocationDepartment(location, department);
    saveState();
    render();
  });

  document.getElementById('add-agent-location-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!isAdminUser(getCurrentUser())) return;
    const location = normalizeShiftboardId(new FormData(event.currentTarget).get('location'));
    if (!location) return;
    if (getAgentLocationCatalog().some((item) => item.toLowerCase() === location.toLowerCase())) {
      alert('That agent location already exists.');
      return;
    }
    state.agentLocationCatalog = [...getAgentLocationCatalog(), location];
    saveState();
    render();
  });

  document.getElementById('add-team-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const team = String(formData.get('team') || '').trim();
    if (!team) return;
    if (getTeamCatalog().some((item) => item.toLowerCase() === team.toLowerCase())) {
      alert('That team already exists.');
      return;
    }
    state.teamCatalog = [...getTeamCatalog(), team];
    teamOptions = [...state.teamCatalog];
    saveState();
    render();
  });

  document.querySelectorAll('[data-remove-team]').forEach((button) => {
    button.addEventListener('click', () => {
      const team = String(button.getAttribute('data-remove-team') || '').trim();
      if (!team) return;
      const teamInUse = state.agents.some((agent) => normalizeTeamLabel(agent.team) === team)
        || state.dashboardMessageBoard?.selectedTeams?.some((selectedTeam) => normalizeManagedTeamValue(selectedTeam) === team);
      if (teamInUse) {
        alert('That team is assigned to an agent and cannot be removed yet.');
        return;
      }
      const nextTeamCatalog = getTeamCatalog().filter((item) => item !== team);
      if (nextTeamCatalog.length === 0) {
        alert('At least one team must remain available.');
        return;
      }
      state.teamCatalog = nextTeamCatalog;
      teamOptions = [...state.teamCatalog];
      removeTeamDepartment(team);
      if (state.teamColors && typeof state.teamColors === 'object') {
        const colorKey = team.toLowerCase();
        if (state.teamColors[colorKey]) {
          delete state.teamColors[colorKey];
        }
      }
      saveState();
      render();
    });
  });

  document.querySelectorAll('[data-team-department-select]').forEach((select) => {
    select.addEventListener('change', () => {
      if (getCurrentUserDepartmentScope() === 'Box Office') {
        alert('Box Office admin accounts cannot change a team\'s department.');
        render();
        return;
      }
      const team = String(select.getAttribute('data-team-department-select') || '').trim();
      if (!team) return;
      setTeamDepartment(team, select.value);
      saveState();
      render();
    });
  });

  document.querySelectorAll('[data-team-color]').forEach((input) => {
    input.addEventListener('input', () => {
      const teamName = String(input.getAttribute('data-team-color') || '').trim();
      if (!teamName) return;
      state.teamColors = {
        ...(state.teamColors || {}),
        [teamName.toLowerCase()]: input.value
      };
      saveState();
      render();
    });
  });

  document.getElementById('reset-team-colors')?.addEventListener('click', () => {
    state.teamColors = {};
    saveState();
    render();
  });

  document.querySelectorAll('[data-remove-agent-location]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!isAdminUser(getCurrentUser())) return;
      const location = String(button.getAttribute('data-remove-agent-location') || '').trim();
      if (!location) return;
      const locationInUse = state.agents.some((agent) => normalizeAgentLocation(agent.location) === location);
      if (locationInUse) {
        alert('That agent location is assigned to an agent and cannot be removed yet.');
        return;
      }
      state.agentLocationCatalog = getAgentLocationCatalog().filter((item) => item !== location);
      removeAgentLocationDepartment(location);
      saveState();
      render();
    });
  });

  document.querySelectorAll('[data-agent-location-department-select]').forEach((select) => {
    select.addEventListener('change', () => {
      if (getCurrentUserDepartmentScope() === 'Box Office') {
        alert('Box Office admin accounts cannot change a location\'s department.');
        render();
        return;
      }
      const location = String(select.getAttribute('data-agent-location-department-select') || '').trim();
      if (!location) return;
      setAgentLocationDepartment(location, select.value);
      saveState();
      render();
    });
  });

  document.querySelectorAll('[data-location-department-select]').forEach((select) => {
    select.addEventListener('change', () => {
      if (getCurrentUserDepartmentScope() === 'Box Office') return;
      const location = String(select.getAttribute('data-location-department-select') || '').trim();
      if (!location) return;
      setLocationDepartment(location, select.value);
      saveState();
      render();
    });
  });

  document.querySelectorAll('[data-remove-shift-location]').forEach((button) => {
    button.addEventListener('click', () => {
      if (getCurrentUserDepartmentScope() === 'Box Office') {
        alert('Box Office admin accounts cannot add or change venues.');
        return;
      }
      const location = String(button.getAttribute('data-remove-shift-location') || '').trim();
      if (!location) return;
      const locationInUse = state.shifts.some((shift) => String(shift.location || '').trim() === location)
        || state.templates.some((template) => String(template.location || '').trim() === location);
      if (locationInUse) {
        alert('That venue is in use by shifts or templates and cannot be removed yet.');
        return;
      }
      state.locationCatalog = getLocationCatalog().filter((item) => item !== location);
      setLocationDepartment(location, '');
      saveState();
      render();
    });
  });

  document.getElementById('add-shift-role-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const role = String(formData.get('role') || '').trim();
    if (!role) return;
    if (getRoleCatalog().some((item) => item.toLowerCase() === role.toLowerCase())) {
      alert('That role already exists.');
      return;
    }
    state.roleCatalog = [...getRoleCatalog(), role];
    setRoleDepartment(role, formData.get('department'));
    saveState();
    render();
  });

  document.querySelectorAll('[data-remove-shift-role]').forEach((button) => {
    button.addEventListener('click', () => {
      const role = String(button.getAttribute('data-remove-shift-role') || '').trim();
      if (!role) return;
      const roleInUse = state.agents.some((agent) => String(agent.role || '').trim() === role)
        || state.shifts.some((shift) => String(shift.role || '').trim() === role)
        || state.templates.some((template) => String(template.role || '').trim() === role);
      if (roleInUse) {
        alert('That role is in use by agents, shifts, or templates and cannot be removed yet.');
        return;
      }
      const nextRoleCatalog = getRoleCatalog().filter((item) => item !== role);
      if (nextRoleCatalog.length === 0) {
        alert('At least one role is required.');
        return;
      }
      state.roleCatalog = nextRoleCatalog;
      removeRoleDepartment(role);
      if (state.roleColors && typeof state.roleColors === 'object') {
        const colorKey = role.toLowerCase();
        if (state.roleColors[colorKey]) {
          delete state.roleColors[colorKey];
        }
      }
      saveState();
      render();
    });
  });

  document.getElementById('bulk-assign-roles-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    bulkAssignUnassignedRolesToDepartment(formData.get('department'));
    saveState();
    render();
  });

  document.querySelectorAll('[data-role-department-select]').forEach((select) => {
    select.addEventListener('change', () => {
      if (getCurrentUserDepartmentScope() === 'Box Office') {
        alert('Box Office admin accounts cannot change a role\'s department.');
        render();
        return;
      }
      const role = String(select.getAttribute('data-role-department-select') || '').trim();
      if (!role) return;
      setRoleDepartment(role, select.value);
      saveState();
      render();
    });
  });

  document.getElementById('swap-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const currentUser = getCurrentUser();
    const fromAgentId = Number(currentUser?.agentId) || Number(state.ui.currentAgentId) || Number(getViewAgent()?.id);
    const fromShiftId = Number(formData.get('fromShiftId'));
    const toAgentId = Number(formData.get('toAgentId'));
    const toShiftId = Number(formData.get('toShiftId'));
    const fromShift = getShiftById(fromShiftId);
    const toShift = getShiftById(toShiftId);
    if (!fromAgentId || !fromShiftId || !toAgentId || !toShiftId) {
      alert('Select your shift, the agent, and the shift they want to trade before submitting.');
      return;
    }
    if (!fromShift || Number(fromShift.agentId) !== fromAgentId) {
      alert('Choose one of your own published shifts to give up.');
      return;
    }
    if (!toShift || Number(toShift.agentId) !== toAgentId) {
      alert('Choose a shift that belongs to the selected agent.');
      return;
    }
    const fromWeekDates = getCalendarWeekDates(fromShift.date || '');
    if (!shiftIsInWeek(toShift, fromWeekDates)) {
      alert('Swap shifts must be in the same week.');
      return;
    }
    if (fromAgentId === toAgentId) {
      alert('Choose a different agent for the swap request.');
      return;
    }
    if (fromShiftId === toShiftId) {
      alert('Pick two different shifts for the swap.');
      return;
    }
    const fromAgent = getAgent(fromAgentId);
    const toAgent = getAgent(toAgentId);
    if (isSwapRestrictedAgent(fromAgent) || isSwapRestrictedAgent(toAgent)) {
      alert('Swaps with Booth Duty are not allowed.');
      return;
    }
    if (shiftRequiresBoothDutySkill(toShift) && !agentHasSkill(fromAgentId, boothDutySkillValue)) {
      alert(`${fromAgent?.name || 'This agent'} cannot pick up a Booth Duty shift without the Booth Duty skill.`);
      return;
    }
    if (shiftRequiresBoothDutySkill(fromShift) && !agentHasSkill(toAgentId, boothDutySkillValue)) {
      alert(`${toAgent?.name || 'That agent'} cannot pick up a Booth Duty shift without the Booth Duty skill.`);
      return;
    }
    const projectedFromHours = getProjectedSwapHours(fromAgentId, fromShift, toShift);
    const projectedToHours = getProjectedSwapHours(toAgentId, toShift, fromShift);
    const projectedFromInOffice = getProjectedSwapInOfficeShiftCount(fromAgentId, fromShift, toShift);
    const projectedToInOffice = getProjectedSwapInOfficeShiftCount(toAgentId, toShift, fromShift);
    const fromMaxInOffice = normalizeMaxInOfficeShifts(fromAgent?.maxInOfficeShifts);
    const toMaxInOffice = normalizeMaxInOfficeShifts(toAgent?.maxInOfficeShifts);
    if (Number.isFinite(fromMaxInOffice) && projectedFromInOffice > fromMaxInOffice) {
      alert(`${fromAgent?.name || 'This agent'} would exceed their weekly max in-office shifts with that swap.`);
      return;
    }
    if (Number.isFinite(toMaxInOffice) && projectedToInOffice > toMaxInOffice) {
      alert(`${toAgent?.name || 'That agent'} would exceed their weekly max in-office shifts with that swap.`);
      return;
    }
    const newSwapRequest = {
      id: createId(),
      fromAgentId,
      toAgentId,
      fromShiftId,
      toShiftId,
      shiftId: fromShiftId,
      requestedAt: new Date().toISOString(),
      fromApproved: false,
      toApproved: false,
      status: 'pending'
    };
    state.swapRequests.push(newSwapRequest);
    saveState();
    sendSwapNotificationEmails(newSwapRequest, 'submitted');
    alert('Swap request submitted. It will remain pending until both agents approve it.');
    render();
  });

  document.getElementById('agent-search')?.addEventListener('input', (event) => {
    state.ui.agentSearch = event.target.value;
    saveUiState();
    render();
  });

  document.getElementById('agent-sort')?.addEventListener('change', (event) => {
    state.ui.agentSort = event.target.value === 'team' ? 'team' : 'name';
    saveUiState();
    render();
  });

  document.querySelectorAll('[data-agent-select]').forEach((checkbox) => {
    checkbox.addEventListener('change', () => {
      const agentId = Number(checkbox.getAttribute('data-agent-select'));
      if (!agentId) return;
      if (checkbox.checked) {
        selectedAgentIds.add(agentId);
      } else {
        selectedAgentIds.delete(agentId);
      }
      const countElement = document.getElementById('selected-agent-count');
      if (countElement) countElement.textContent = `${selectedAgentIds.size} selected`;
    });
  });

  document.getElementById('clear-selected-agents')?.addEventListener('click', () => {
    selectedAgentIds.clear();
    render();
  });

  document.getElementById('bulk-agent-edit-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submitButton = event.currentTarget.querySelector('button[type="submit"]');
    if (selectedAgentIds.size === 0) {
      alert('Select at least one agent first.');
      return;
    }
    const formData = new FormData(event.currentTarget);
    const selectedTeam = String(formData.get('team') || '').trim();
    const employmentTypeValue = String(formData.get('employmentType') || '').trim();
    const employmentType = normalizeEmploymentType(employmentTypeValue);
    const managerValue = String(formData.get('managerId') || '').trim();
    const accessRole = String(formData.get('accessRole') || '').trim();
    if (employmentTypeValue && !employmentType) {
      alert('Select Full Time or Part Time for employment type.');
      return;
    }
    if (!selectedTeam && !employmentType && !managerValue && !accessRole) {
      alert('Choose at least one bulk change to apply.');
      return;
    }
    const selectedCount = selectedAgentIds.size;
    const updatedAt = getCurrentIsoTimestamp();

    state.agents = state.agents.map((agent) => {
      if (!selectedAgentIds.has(Number(agent.id))) return agent;
      const nextAgent = { ...agent, updatedAt, profileUpdatedAt: updatedAt };
      if (selectedTeam) nextAgent.team = normalizeTeamLabel(selectedTeam);
      if (employmentType) nextAgent.employmentType = employmentType;
      if (managerValue === '__clear__') nextAgent.managerId = null;
      if (managerValue && managerValue !== '__clear__') nextAgent.managerId = Number(managerValue);
      return nextAgent;
    });

    if (accessRole === userRoles.agent || accessRole === userRoles.teamLead) {
      authUsers = authUsers.map((user) => selectedAgentIds.has(Number(user.agentId))
        ? { ...user, role: accessRole, updatedAt, profileUpdatedAt: updatedAt }
        : user);
    }

    if (submitButton) {
      submitButton.disabled = true;
      submitButton.textContent = 'Saving...';
    }

    try {
      const didSaveStateLocally = saveState();
      const didSaveState = didSaveStateLocally || await saveStateToBackendFallback();
      if (!didSaveState) {
        alert('Unable to save the bulk agent changes to browser storage or the shared backend. Please try again.');
        syncFromStorage();
        render();
        return;
      }

      const didSaveAuthUsersLocally = !accessRole || saveAuthUsers({ persistProfilePhotos: false });
      const didSaveAuthUsers = didSaveAuthUsersLocally || await saveAuthUsersToBackend();
      if (!didSaveAuthUsers) {
        alert('The agent profiles were saved, but access-level changes could not be synchronized. Please try the access-level update again.');
        render();
        return;
      }

      await flushLocalSnapshotSync();
      selectedAgentIds.clear();
      alert(`Updated ${selectedCount} agent${selectedCount === 1 ? '' : 's'}.`);
      render();
    } catch (error) {
      console.error('Unable to save bulk agent changes.', error);
      alert('Unable to save the bulk agent changes. Please try again.');
      render();
    }
  });

  document.getElementById('toggle-availability-requests')?.addEventListener('click', () => {
    state.ui.availabilityRequestsCollapsed = !state.ui.availabilityRequestsCollapsed;
    saveUiState();
    render();
  });

  document.getElementById('dashboard-message-board-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const currentUser = getCurrentUser();
    if (!isAdminUser(currentUser)) return;

    const formElement = event.currentTarget;
    if (!(formElement instanceof HTMLFormElement)) return;
    const formData = new FormData(formElement);
    const messageText = String(formData.get('messageText') || '').trim();
    const expiresAtInput = String(formData.get('expiresAt') || '').trim();
    const expiresAtDate = expiresAtInput ? new Date(expiresAtInput) : null;
    const allowedDashboardMessageTeams = getAllowedDashboardMessageTeamsForUser(currentUser);
    const selectedTeams = normalizeManagedTeams(formData.getAll('selectedTeams'))
      .filter((team) => allowedDashboardMessageTeams.includes(team));

    if (!messageText) {
      alert('Enter a message before posting.');
      return;
    }
    if (selectedTeams.length === 0) {
      alert(`Select at least one team to send this message to. Box Office users can only send to the Box Office team.`);
      return;
    }
    if (expiresAtInput && (!expiresAtDate || Number.isNaN(expiresAtDate.getTime()) || expiresAtDate.getTime() <= Date.now())) {
      alert('Choose a valid expiration date and time in the future.');
      return;
    }

    const updatedAt = getCurrentIsoTimestamp();
    const updatedBy = String(currentUser?.name || currentUser?.username || 'Admin').trim();
    const existingBoard = getDashboardMessageBoardState();
    const expiresAt = expiresAtDate ? expiresAtDate.toISOString() : '';
    const history = [
      ...(Array.isArray(existingBoard.history) ? existingBoard.history : []),
      { id: String(createId()), text: messageText, selectedTeams, updatedAt, updatedBy, expiresAt }
    ];
    state.dashboardMessageBoard = normalizeDashboardMessageBoard({
      text: messageText,
      selectedTeams,
      updatedAt,
      updatedBy,
      expiresAt,
      history
    });

    saveState();
    alert('Message posted. It has been added to the message board timeline.');
    render();
  });

  document.getElementById('toggle-dashboard-message-timeline')?.addEventListener('click', () => {
    state.ui.dashboardMessageTimelineCollapsed = !Boolean(state.ui.dashboardMessageTimelineCollapsed);
    saveUiState();
    render();
  });

  document.querySelectorAll('[data-delete-dashboard-message]').forEach((button) => {
    button.addEventListener('click', () => {
      const currentUser = getCurrentUser();
      if (!isAdminUser(currentUser)) return;
      const messageId = String(button.getAttribute('data-delete-dashboard-message') || '').trim();
      if (!messageId) return;
      const messageBoard = getDashboardMessageBoardState();
      const message = messageBoard.history.find((entry) => String(entry.id) === messageId);
      if (!message) return;
      if (!confirm('Delete this message from the message board timeline?')) return;
      const remainingHistory = messageBoard.history.filter((entry) => String(entry.id) !== messageId);
      state.dashboardMessageBoard = normalizeDashboardMessageBoard({
        ...messageBoard,
        text: remainingHistory.length ? remainingHistory[remainingHistory.length - 1].text : '',
        history: remainingHistory
      });
      saveState();
      render();
    });
  });

  document.getElementById('clear-email-outbox')?.addEventListener('click', () => {
    saveEmailOutbox([]);
    render();
  });

  document.getElementById('weekly-filters-apply')?.addEventListener('click', () => {
    const searchInput = document.getElementById('shift-search');
    const daySelect = document.getElementById('day-filter');
    state.ui.calendar.search = searchInput?.value || '';
    state.ui.calendar.day = daySelect?.value || 'All';
    saveUiState();
    render();
  });

  document.getElementById('weekly-filters-reset')?.addEventListener('click', () => {
    state.ui.calendar.search = '';
    state.ui.calendar.day = 'All';
    saveUiState();
    render();
  });

  document.getElementById('agent-schedule-view')?.addEventListener('change', (event) => {
    state.ui.agentScheduleView = event.target.value;
    saveUiState();
    render();
  });

  document.getElementById('agent-schedule-day')?.addEventListener('change', (event) => {
    state.ui.agentScheduleDay = event.target.value;
    saveUiState();
    render();
  });

  document.getElementById('agent-schedule-week-reference')?.addEventListener('change', (event) => {
    state.ui.agentScheduleWeekReference = event.target.value || '';
    saveUiState();
    render();
  });

  document.getElementById('agent-schedule-previous-week')?.addEventListener('click', () => {
    state.ui.agentScheduleWeekReference = getShiftedWeekReference(state.ui.agentScheduleWeekReference || getCurrentLocalIsoDate(), -7);
    saveUiState();
    render();
  });

  document.getElementById('agent-schedule-current-week')?.addEventListener('click', () => {
    state.ui.agentScheduleWeekReference = getCurrentLocalIsoDate();
    saveUiState();
    render();
  });

  document.getElementById('agent-schedule-next-week')?.addEventListener('click', () => {
    state.ui.agentScheduleWeekReference = getShiftedWeekReference(state.ui.agentScheduleWeekReference || getCurrentLocalIsoDate(), 7);
    saveUiState();
    render();
  });

  document.getElementById('agent-schedule-month')?.addEventListener('change', (event) => {
    state.ui.agentScheduleMonth = event.target.value;
    saveUiState();
    render();
  });

  document.getElementById('availability-calendar-month')?.addEventListener('change', (event) => {
    state.ui.availabilityCalendarMonth = event.target.value;
    saveUiState();
    render();
  });

  document.getElementById('add-manual-pto-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const currentUser = getCurrentUser();
    if (!canManageAvailability(currentUser)) return;

    const formData = new FormData(event.currentTarget);
    const requestKind = String(formData.get('requestKind') || 'one-time-availability').trim();
    const agentId = Number(formData.get('agentId'));
    const note = String(formData.get('note') || '').trim();
    const shouldSendNotification = formData.get('sendNotification') === 'on';

    const agent = getAgent(agentId);
    if (!agent) {
      alert('Select a valid agent.');
      return;
    }

    let unavailableDate = '';
    let unavailableStart = '00:00';
    let unavailableEnd = '23:59';
    let repeatingDays = [];
    let recurrenceStartDate = '';
    let recurrenceEndDate = '';
    let recurrenceType = 'once';
    let recurrenceSeries = [];
    let recurrenceSubmissionId = '';
    let recurrencePlan = { dates: [], truncated: false };
    if (requestKind === 'one-time-availability') {
      unavailableDate = String(formData.get('oneTimeDate') || '').trim();
      unavailableStart = String(formData.get('oneTimeStart') || '').trim();
      unavailableEnd = String(formData.get('oneTimeEnd') || '').trim();
      recurrencePlan = { dates: [unavailableDate], truncated: false };
    } else if (requestKind === 'repeating-availability') {
      repeatingDays = getSelectedWeekdays(formData, 'repeatingDays');
      recurrenceStartDate = String(formData.get('repeatingStartDate') || '').trim();
      recurrenceEndDate = String(formData.get('repeatingEndDate') || '').trim();
      unavailableStart = String(formData.get('repeatingStartTime') || '').trim();
      unavailableEnd = String(formData.get('repeatingEndTime') || '').trim();
      recurrenceType = 'weekly';
      recurrenceSubmissionId = `admin-weekly-request-${agentId}-${Date.now()}-${createId()}`;
      recurrenceSeries = buildWeeklyRecurringPlans(recurrenceStartDate, repeatingDays, recurrenceEndDate)
        .map((series) => ({
          ...series,
          recurrenceGroupId: `admin-weekly-${agentId}-${Date.now()}-${createId()}`
        }));
      recurrencePlan = {
        dates: recurrenceSeries.flatMap((series) => series.dates),
        truncated: recurrenceSeries.some((series) => series.truncated)
      };
    } else if (requestKind === 'vacation-time') {
      const vacationMode = String(formData.get('vacationMode') || 'single-date').trim();
      if (vacationMode === 'date-range') {
        unavailableDate = String(formData.get('vacationRangeStartDate') || '').trim();
        recurrenceEndDate = String(formData.get('vacationRangeEndDate') || '').trim();
        recurrencePlan = buildDateRangeDates(unavailableDate, recurrenceEndDate);
      } else {
        unavailableDate = String(formData.get('vacationSingleDate') || '').trim();
        unavailableStart = String(formData.get('vacationSingleStart') || '').trim();
        unavailableEnd = String(formData.get('vacationSingleEnd') || '').trim();
        recurrencePlan = { dates: [unavailableDate], truncated: false };
      }
    } else {
      alert('Select a valid request type.');
      return;
    }

    if (!unavailableStart || !unavailableEnd || toMinutes(unavailableEnd) <= toMinutes(unavailableStart)) {
      if (requestKind !== 'vacation-time' || String(formData.get('vacationMode') || 'single-date') !== 'date-range') {
        alert('End time must be later than start time.');
        return;
      }
    }
    if (requestKind === 'repeating-availability' && (!repeatingDays.length || !recurrenceStartDate || !recurrenceEndDate)) {
      alert('Repeating availability requires at least one day of the week, a start date, and an end date.');
      return;
    }
    if (!recurrencePlan.dates.length || recurrencePlan.dates.some((dateValue) => !getDayFromDate(dateValue))) {
      alert('Enter valid request dates.');
      return;
    }

    if (!note) {
      alert('Enter a note for this request.');
      return;
    }

    const nowIso = getCurrentIsoTimestamp();
    const requestOwner = getUserByAgentId(agentId);

    const unavailabilityType = requestKind === 'vacation-time' ? 'PTO' : 'Availability';
    const requestSeries = recurrenceSeries.length > 0
      ? recurrenceSeries
      : [{ day: '', dates: recurrencePlan.dates, recurrenceGroupId: '' }];
    const nextManualRequests = requestSeries.flatMap((series) => series.dates.map((dateValue, index) => ({
      id: createId(),
      agentId,
      requesterUserId: requestOwner?.id || null,
      requesterEmail: requestOwner?.email || agent.email || '',
      requesterName: agent.name || requestOwner?.username || 'Agent',
      availability: 'Unavailable',
      unavailabilityType,
      unavailableDate: dateValue,
      unavailableStart,
      unavailableEnd,
      note,
      recurrenceType,
      recurrenceDay: series.day,
      recurrenceEndDate: recurrenceType === 'weekly' ? String(recurrenceEndDate).slice(0, 10) : '',
      recurrenceGroupId: series.recurrenceGroupId,
      recurrenceSubmissionId,
      recurrenceInstance: index + 1,
      recurrenceTotal: series.dates.length,
      requestedAt: nowIso,
      status: 'approved'
    })));

    const nextAvailabilityRequests = [...getAllAvailabilityRequests(), ...nextManualRequests];
    saveAvailabilityRequests(nextAvailabilityRequests);
    saveState();

    const recipientEmail = nextManualRequests[0]?.requesterEmail || '';
    if (shouldSendNotification && recipientEmail) {
      const requestLabel = requestKind === 'repeating-availability'
        ? `recurring weekly availability (${repeatingDays.join(', ')})`
        : (requestKind === 'one-time-availability' ? 'availability' : 'PTO');
      const dateLabel = requestKind === 'repeating-availability'
        ? `${recurrenceStartDate} through ${recurrenceEndDate}`
        : unavailableDate;
      sendEmailNotification({
        to: recipientEmail,
        subject: `${requestLabel} approved`,
        body: `Hi ${nextManualRequests[0]?.requesterName || 'Agent'}, an administrator submitted and approved a ${requestLabel} request for you.\n\nDate: ${dateLabel}\nTime: ${formatTimeRange(unavailableStart, unavailableEnd)}\nNote: ${note}`,
        type: 'availability-admin-added'
      });
    }

    const submittedCount = nextManualRequests.length;
    const truncationNote = recurrencePlan.truncated
      ? ' For safety, large recurring/date-range requests are capped per submission.'
      : '';
    alert(`${requestKind === 'vacation-time' ? 'PTO' : 'Availability'} request${submittedCount === 1 ? '' : 's'} submitted and automatically approved (${submittedCount}).${truncationNote}`);
    render();
  });

  document.getElementById('availability-hide-all-requests')?.addEventListener('change', (event) => {
    state.ui.availabilityAllRequestsHidden = Boolean(event.target.checked);
    saveUiState();
    render();
  });

  document.getElementById('availability-all-requests-toggle')?.addEventListener('click', () => {
    state.ui.availabilityAllRequestsHidden = !Boolean(state.ui.availabilityAllRequestsHidden);
    saveUiState();
    render();
  });

  document.getElementById('availability-hide-swap-requests')?.addEventListener('change', (event) => {
    state.ui.availabilitySwapRequestsHidden = Boolean(event.target.checked);
    saveUiState();
    render();
  });

  document.getElementById('availability-swap-requests-toggle')?.addEventListener('click', () => {
    state.ui.availabilitySwapRequestsHidden = !Boolean(state.ui.availabilitySwapRequestsHidden);
    saveUiState();
    render();
  });

  document.getElementById('availability-all-filters-apply')?.addEventListener('click', () => {
    const fromInput = document.getElementById('availability-all-from-filter');
    const toInput = document.getElementById('availability-all-to-filter');
    const agentInput = document.getElementById('availability-all-agent-filter');
    const statusInput = document.getElementById('availability-all-status-filter');
    const typeInput = document.getElementById('availability-all-type-filter');
    state.ui.availabilityAllFrom = fromInput?.value || '';
    state.ui.availabilityAllTo = toInput?.value || '';
    state.ui.availabilityAllAgentId = agentInput?.value || 'All';
    state.ui.availabilityAllStatus = statusInput?.value || 'All';
    state.ui.availabilityAllType = typeInput?.value || 'All';
    saveUiState();
    render();
  });

  document.getElementById('availability-all-filters-reset')?.addEventListener('click', () => {
    state.ui.availabilityAllFrom = '';
    state.ui.availabilityAllTo = '';
    state.ui.availabilityAllAgentId = 'All';
    state.ui.availabilityAllStatus = 'All';
    state.ui.availabilityAllType = 'All';
    saveUiState();
    render();
  });

  document.getElementById('availability-swap-filters-apply')?.addEventListener('click', () => {
    const fromInput = document.getElementById('availability-swap-from-filter');
    const toInput = document.getElementById('availability-swap-to-filter');
    const agentInput = document.getElementById('availability-swap-agent-filter');
    const statusInput = document.getElementById('availability-swap-status-filter');
    state.ui.availabilitySwapFrom = fromInput?.value || '';
    state.ui.availabilitySwapTo = toInput?.value || '';
    state.ui.availabilitySwapAgentId = agentInput?.value || 'All';
    state.ui.availabilitySwapStatus = statusInput?.value || 'All';
    saveUiState();
    render();
  });

  document.getElementById('availability-swap-filters-reset')?.addEventListener('click', () => {
    state.ui.availabilitySwapFrom = '';
    state.ui.availabilitySwapTo = '';
    state.ui.availabilitySwapAgentId = 'All';
    state.ui.availabilitySwapStatus = 'All';
    saveUiState();
    render();
  });

  document.getElementById('calendar-filters-apply')?.addEventListener('click', () => {
    const agentNameSelect = document.getElementById('calendar-agent-name-filter');
    const dateInput = document.getElementById('calendar-date-filter');
    const teamSelect = document.getElementById('calendar-team-filter');
    const roleSelect = document.getElementById('calendar-role-filter');
    const locationSelect = document.getElementById('calendar-location-filter');
    state.ui.calendar.day = 'All';
    state.ui.calendar.agentName = agentNameSelect?.value || '';
    state.ui.calendar.date = dateInput?.value || '';
    state.ui.calendar.agentId = 'All';
    state.ui.calendar.role = roleSelect?.value || 'All';
    state.ui.calendar.team = teamSelect?.value || 'All';
    state.ui.calendar.location = locationSelect?.value || 'All';
    saveUiState();
    render();
  });

  document.getElementById('calendar-date-filter')?.addEventListener('change', (event) => {
    const shiftDateInput = document.querySelector('#add-shift-form input[name="date"]');
    if (shiftDateInput instanceof HTMLInputElement) {
      shiftDateInput.value = event.currentTarget.value || '';
    }
  });

  document.getElementById('calendar-filters-reset')?.addEventListener('click', () => {
    state.ui.calendar.search = '';
    state.ui.calendar.day = 'All';
    state.ui.calendar.agentId = 'All';
    state.ui.calendar.role = 'All';
    state.ui.calendar.team = 'All';
    state.ui.calendar.agentName = '';
    state.ui.calendar.date = '';
    state.ui.calendar.weekReference = '';
    state.ui.calendar.location = 'All';
    saveUiState();
    render();
  });

  document.getElementById('calendar-week-reference')?.addEventListener('change', (event) => {
    state.ui.calendar.weekReference = event.target.value || '';
    saveUiState();
    render();
  });

  document.getElementById('calendar-previous-week')?.addEventListener('click', () => {
    state.ui.calendar.weekReference = getShiftedWeekReference(getActiveCalendarWeekReference(), -7);
    saveUiState();
    render();
  });

  document.getElementById('calendar-current-week')?.addEventListener('click', () => {
    state.ui.calendar.weekReference = getCurrentLocalIsoDate();
    saveUiState();
    render();
  });

  document.getElementById('calendar-next-week')?.addEventListener('click', () => {
    state.ui.calendar.weekReference = getShiftedWeekReference(getActiveCalendarWeekReference(), 7);
    saveUiState();
    render();
  });

  document.getElementById('published-schedule-export-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!canManageCalendar) return;
    const fromDate = String(document.getElementById('published-schedule-export-from')?.value || '').trim();
    const toDate = String(document.getElementById('published-schedule-export-to')?.value || '').trim();
    if (!fromDate || !toDate) {
      alert('Select both a From date and a To date before exporting.');
      return;
    }
    if (fromDate > toDate) {
      alert('The From date must be on or before the To date.');
      return;
    }
    exportPublishedScheduleCsv(fromDate, toDate);
  });

  document.getElementById('weekly-week-reference')?.addEventListener('change', (event) => {
    state.ui.calendar.weekReference = event.target.value || '';
    saveUiState();
    render();
  });

  document.getElementById('weekly-previous-week')?.addEventListener('click', () => {
    state.ui.calendar.weekReference = getShiftedWeekReference(getActiveCalendarWeekReference(), -7);
    saveUiState();
    render();
  });

  document.getElementById('weekly-current-week')?.addEventListener('click', () => {
    state.ui.calendar.weekReference = getCurrentLocalIsoDate();
    saveUiState();
    render();
  });

  document.getElementById('weekly-next-week')?.addEventListener('click', () => {
    state.ui.calendar.weekReference = getShiftedWeekReference(getActiveCalendarWeekReference(), 7);
    saveUiState();
    render();
  });

  document.getElementById('logout-btn')?.addEventListener('click', () => {
    clearSession();
    render();
  });

  document.getElementById('agent-reset-password-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const currentUser = getCurrentUser();
    if (!currentUser) return;

    const formData = new FormData(event.currentTarget);
    const currentPassword = formData.get('currentPassword')?.toString() || '';
    const newPassword = formData.get('newPassword')?.toString() || '';
    const confirmPassword = formData.get('confirmPassword')?.toString() || '';

    if (currentPassword !== currentUser.password) {
      alert('Current password is incorrect.');
      return;
    }
    const passwordPolicyError = getNewPasswordPolicyError(newPassword);
    if (passwordPolicyError) {
      alert(passwordPolicyError);
      return;
    }
    if (newPassword !== confirmPassword) {
      alert('New password and confirmation do not match.');
      return;
    }

    authUsers = authUsers.map((user) => user.id === currentUser.id
      ? { ...user, password: newPassword, passwordUpdatedAt: getCurrentIsoTimestamp(), mustChangePassword: false }
      : user);
    saveAuthUsers();
    syncRememberedLoginPassword(currentUser, newPassword);
    alert('Password updated successfully.');
    render();
  });

  document.getElementById('agent-update-phone-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const currentUser = getCurrentUser();
    if (!currentUser) return;

    const formData = new FormData(event.currentTarget);
    const phone = normalizePhone(formData.get('phone'));
    if (!phone) {
      alert('Phone number is required.');
      return;
    }

    const profileUpdatedAt = getCurrentIsoTimestamp();
    authUsers = authUsers.map((user) => user.id === currentUser.id
      ? {
          ...user,
          phone,
          updatedAt: profileUpdatedAt,
          profileUpdatedAt
        }
      : user);
    const didSaveAuthUsers = saveAuthUsers();
    if (!didSaveAuthUsers) {
      alert('Unable to save phone number right now. Please check browser storage settings and try again.');
      syncFromStorage();
      render();
      return;
    }
    alert('Phone number updated successfully.');
    render();
  });

  document.getElementById('agent-update-pronouns-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const currentUser = getCurrentUser();
    if (!currentUser) return;
    const currentAgentId = Number(currentUser?.agentId);
    if (!currentAgentId) return;

    const formData = new FormData(event.currentTarget);
    const pronouns = normalizePronouns(formData.get('pronouns'));
    const profileUpdatedAt = getCurrentIsoTimestamp();
    state.agents = state.agents.map((agent) => Number(agent.id) === currentAgentId
      ? {
          ...agent,
          pronouns
        }
      : agent);
    authUsers = authUsers.map((user) => Number(user.id) === Number(currentUser.id)
      ? {
          ...user,
          pronouns,
          updatedAt: profileUpdatedAt,
          profileUpdatedAt
        }
      : user);

    const didSaveAuthUsers = saveAuthUsers();
    const didSave = saveState();
    if (!didSaveAuthUsers || !didSave) {
      alert('Unable to save pronouns right now. Please check browser storage settings and try again.');
      syncFromStorage();
      render();
      return;
    }
    alert('Pronouns updated successfully.');
    render();
  });

  bindProfilePhotoHandlers();

  document.getElementById('copy-agent-calendar-sync-url')?.addEventListener('click', async () => {
    const input = document.getElementById('agent-calendar-sync-url');
    const syncUrl = input instanceof HTMLInputElement ? input.value : '';
    if (!syncUrl) {
      alert('No calendar sync URL is available yet.');
      return;
    }
    const didCopy = await copyTextValue(syncUrl);
    if (!didCopy) {
      alert('Unable to copy automatically. Please copy the URL manually.');
      return;
    }
    alert('Calendar sync URL copied.');
  });

  document.getElementById('regenerate-agent-calendar-sync-url')?.addEventListener('click', () => {
    const currentUser = getCurrentUser();
    if (!currentUser) return;
    const shouldRegenerate = confirm('Regenerate your calendar sync URL? You will need to re-subscribe using the new link in Google Calendar, Apple Calendar, or Outlook.');
    if (!shouldRegenerate) return;

    const nextCalendarFeedToken = createCalendarFeedToken();
    authUsers = authUsers.map((user) => Number(user.id) === Number(currentUser.id)
      ? {
          ...user,
          calendarFeedToken: nextCalendarFeedToken,
          updatedAt: getCurrentIsoTimestamp(),
          profileUpdatedAt: getCurrentIsoTimestamp()
        }
      : user);

    const didSaveAuthUsers = saveAuthUsers();
    if (!didSaveAuthUsers) {
      alert('Unable to regenerate your calendar sync URL right now. Please check browser storage settings and try again.');
      syncFromStorage();
      render();
      return;
    }

    alert('Calendar sync URL regenerated. Copy the new URL and re-subscribe in your calendar app.');
    render();
  });

  document.querySelectorAll('[data-role-color]').forEach((input) => {
    input.addEventListener('input', () => {
      const roleName = String(input.getAttribute('data-role-color') || '').trim().toLowerCase();
      if (!roleName) return;
      state.roleColors = {
        ...(state.roleColors || {}),
        [roleName]: input.value
      };
      saveState();
      render();
    });
  });

  document.getElementById('reset-role-colors')?.addEventListener('click', () => {
    state.roleColors = {};
    saveState();
    render();
  });

  document.querySelectorAll('[data-agent-location-color]').forEach((input) => {
    input.addEventListener('input', () => {
      const locationName = String(input.getAttribute('data-agent-location-color') || '').trim().toLowerCase();
      if (!locationName) return;
      state.agentLocationColors = {
        ...(state.agentLocationColors || {}),
        [locationName]: input.value
      };
      saveState();
      render();
    });
  });

  document.getElementById('reset-agent-location-colors')?.addEventListener('click', () => {
    state.agentLocationColors = {};
    saveState();
    render();
  });

  document.getElementById('export-data-btn')?.addEventListener('click', exportData);
  document.getElementById('export-published-schedule-csv-btn')?.addEventListener('click', exportPublishedScheduleCsv);
  document.getElementById('import-data-input')?.addEventListener('change', (event) => {
    const [file] = event.target.files || [];
    if (file) importData(file);
  });

  document.querySelectorAll('[data-remove-agent]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!isAdminUser(getCurrentUser())) return;
      const id = Number(button.getAttribute('data-remove-agent'));
      const agent = getAgent(id);
      if (!agent) return;
      const linkedShiftCount = state.shifts.filter((shift) => Number(shift.agentId) === id).length;
      const linkedSwapCount = state.swapRequests.filter((request) => Number(request.fromAgentId) === id || Number(request.toAgentId) === id).length;
      const shouldDelete = confirm(
        `Remove agent ${agent.name}? Their ${linkedShiftCount} shift${linkedShiftCount === 1 ? '' : 's'} will be retained, and ${linkedSwapCount} swap request${linkedSwapCount === 1 ? '' : 's'} will be removed.`
      );
      if (!shouldDelete) return;

      state.agents = state.agents.filter((agent) => Number(agent.id) !== id);
      authUsers = authUsers.filter((user) => Number(user.agentId) !== id || isAdminUser(user));
      state.swapRequests = state.swapRequests.filter((request) => Number(request.fromAgentId) !== id && Number(request.toAgentId) !== id);
      saveState();
      saveAuthUsers();
      render();
    });
  });

  document.querySelectorAll('[data-edit-agent]').forEach((button) => {
    button.addEventListener('click', () => {
      const id = Number(button.getAttribute('data-edit-agent'));
      const agent = getAgent(id);
      if (!agent) return;
      openAgentEditModal(agent, async (updatedValues) => {
        const result = await saveAgentDetails(id, updatedValues);
        if (result.ok) {
          render();
        }
        return result;
      });
    });
  });

  document.querySelectorAll('[data-resend-agent-invite]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!isAdminUser(getCurrentUser())) return;
      const agentId = Number(button.getAttribute('data-resend-agent-invite'));
      const agent = getAgent(agentId);
      const agentUser = getUserByAgentId(agentId);
      if (!agent || !agentUser) {
        alert('This agent does not have a linked login account yet.');
        return;
      }
      const temporaryPassword = createTemporaryPassword();
      const passwordUpdatedAt = getCurrentIsoTimestamp();
      authUsers = authUsers.map((user) => user.id === agentUser.id
        ? {
            ...user,
            password: temporaryPassword,
            passwordUpdatedAt,
            mustChangePassword: true
          }
        : user);
      saveAuthUsers();
      const refreshedAgentUser = getUserByAgentId(agentId) || { ...agentUser, password: temporaryPassword, passwordUpdatedAt, mustChangePassword: true };
      if (!refreshedAgentUser.email) {
        alert(`This agent has no email on file, so an invite email can't be sent. A new temporary password was generated \u2014 share it with them directly.\n\nTemporary password: ${temporaryPassword}\nSign-in link: ${getAppLoginUrl()}\n\nAdd their email in Edit agent to enable email invites next time.`);
        render();
        return;
      }
      const inviteResult = sendAgentInviteEmail(refreshedAgentUser, agent.name, temporaryPassword);
      const outboxCount = loadEmailOutbox().length;
      if (isEmailQueuedWithoutWebhookDelivery(inviteResult?.deliveryStatus)) {
        alert(`Invite was queued in Email outbox because outgoing email or webhook delivery is disabled. Configure Admin options > Email delivery to send real emails.\n\nTemporary password: ${inviteResult?.temporaryPassword || temporaryPassword}\nSign-in link: ${inviteResult?.signInLink || getAppLoginUrl()}`);
      } else {
        alert(`Invite email queued for delivery. Email outbox now has ${outboxCount} message${outboxCount === 1 ? '' : 's'}.`);
      }
      render();
    });
  });

  document.getElementById('agent-availability-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    if (!(formElement instanceof HTMLFormElement)) return;
    formElement.dataset.availabilityHandled = '1';
    submitAvailabilityRequest(formElement);
  });

  document.getElementById('public-availability-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    if (!(formElement instanceof HTMLFormElement)) return;
    submitPublicAvailabilityRequest(formElement);
  });

  const publicLinkInput = document.getElementById('availability-public-link');
  const publicLinkAgentSelect = document.getElementById('availability-public-link-agent');
  const publicLinkOpen = document.getElementById('availability-public-link-open');
  const updatePublicAvailabilityLink = () => {
    const selectedAgentId = Number(publicLinkAgentSelect?.value || 0);
    const nextLink = getPublicAvailabilityViewUrl(selectedAgentId);
    if (publicLinkInput instanceof HTMLInputElement) {
      publicLinkInput.value = nextLink;
    }
    if (publicLinkOpen instanceof HTMLAnchorElement) {
      publicLinkOpen.href = nextLink;
    }
  };

  publicLinkAgentSelect?.addEventListener('change', updatePublicAvailabilityLink);
  document.getElementById('availability-public-link-copy')?.addEventListener('click', async () => {
    updatePublicAvailabilityLink();
    const targetValue = publicLinkInput instanceof HTMLInputElement ? publicLinkInput.value : '';
    const didCopy = await copyTextValue(targetValue);
    if (didCopy) {
      alert('Agent availability page link copied.');
      return;
    }
    alert('Unable to copy automatically. Please copy the URL manually.');
  });

  bindAvailabilityFormConditionalFields('agent-availability-form', 'agent');
  bindAvailabilityFormConditionalFields('add-manual-pto-form', 'admin');
  bindPublicAvailabilityFormConditionalFields();

  document.getElementById('calendar-add-availability-panel')?.addEventListener('toggle', (event) => {
    const details = event.currentTarget;
    if (details instanceof HTMLDetailsElement) {
      if (!state.ui.calendar) {
        state.ui.calendar = {};
      }
      state.ui.calendar.addAvailabilityCollapsed = !details.open;
      saveUiState();
    }
  });

  document.querySelectorAll('[data-remove-shift]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!canManageCalendar) return;
      const id = Number(button.getAttribute('data-remove-shift'));
      const shift = state.shifts.find((item) => Number(item.id) === id);
      if (!shift) return;
      const shouldDelete = confirm(
        `Delete this shift for ${getAgent(shift.agentId)?.name || 'the assigned agent'} on ${shift.date || shift.day || 'selected date'} (${formatTimeRange(shift.start, shift.end)})?`
      );
      if (!shouldDelete) return;

      selectedCalendarShiftIds.delete(id);
      state.shifts = state.shifts.filter((shift) => shift.id !== id);
      state.swapRequests = state.swapRequests.filter((request) => {
        const fromShiftId = getSwapRequestFromShiftId(request);
        const toShiftId = getSwapRequestToShiftId(request);
        return Number(fromShiftId) !== id && Number(toShiftId) !== id;
      });
      saveState();
      render();
    });
  });

  document.querySelectorAll('[data-offer-shift]').forEach((button) => {
    button.addEventListener('click', () => {
      const shiftId = Number(button.getAttribute('data-offer-shift'));
      const currentUser = getCurrentUser();
      const currentAgentId = Number(currentUser?.agentId);
      if (!shiftId || !currentAgentId) return;

      const shift = state.shifts.find((item) => Number(item.id) === shiftId);
      if (!shift || !canAgentOfferShift(shift, currentAgentId)) return;

      const shouldOffer = !isShiftOfferedForPickup(shift);
      state.shifts = state.shifts.map((item) => Number(item.id) === shiftId
        ? {
            ...item,
            offeredForPickup: shouldOffer,
            offeredByAgentId: shouldOffer ? currentAgentId : null,
            offeredAt: shouldOffer ? new Date().toISOString() : null,
            updatedAt: getCurrentIsoTimestamp()
          }
        : item);
      saveState();
      render();
    });
  });

  document.querySelectorAll('[data-pickup-offered-shift]').forEach((button) => {
    button.addEventListener('click', () => {
      const shiftId = Number(button.getAttribute('data-pickup-offered-shift'));
      const currentUser = getCurrentUser();
      const currentAgentId = Number(currentUser?.agentId);
      if (!shiftId || !currentAgentId) return;

      const shift = state.shifts.find((item) => Number(item.id) === shiftId);
      if (!shift || !canAgentPickUpOfferedShift(shift, currentAgentId)) return;
      const holidayConflict = getHolidayConflictForShift(shift);
      if (holidayConflict) {
        alert(`This shift falls during ${holidayConflict.name} and cannot be picked up.`);
        return;
      }

      const targetAgent = getAgent(currentAgentId);
      const maxInOfficeShifts = normalizeMaxInOfficeShifts(targetAgent?.maxInOfficeShifts);
      if (isInOfficeShift(shift) && Number.isFinite(maxInOfficeShifts) && maxInOfficeShifts >= 0) {
        const projectedInOfficeCount = getAssignedInOfficeShiftCount(currentAgentId, shift.date) + 1;
        if (projectedInOfficeCount > maxInOfficeShifts) {
          alert(`${targetAgent?.name || 'This agent'} would exceed their weekly max in-office shifts by picking up this shift.`);
          return;
        }
      }

      state.shifts = state.shifts.map((item) => Number(item.id) === shiftId
        ? {
            ...item,
            agentId: currentAgentId,
            offeredForPickup: false,
            offeredByAgentId: null,
            offeredAt: null,
            pickedUpAt: new Date().toISOString(),
            updatedAt: getCurrentIsoTimestamp()
          }
        : item);
      saveState();
      render();
    });
  });

  document.querySelectorAll('[data-shift-select-checkbox]').forEach((checkbox) => {
    checkbox.addEventListener('change', () => {
      if (!canManageCalendar) return;
      const id = Number(checkbox.getAttribute('data-shift-select-checkbox'));
      if (!id) return;
      if (checkbox.checked) {
        selectedCalendarShiftIds.add(id);
      } else {
        selectedCalendarShiftIds.delete(id);
      }
      render();
    });
  });

  document.querySelector('[data-select-visible-shifts]')?.addEventListener('click', () => {
    if (!canManageCalendar) return;
    selectedCalendarShiftIds = new Set(getFilteredCalendarShifts().map((shift) => Number(shift.id)));
    render();
  });

  document.querySelector('[data-clear-selected-shifts]')?.addEventListener('click', () => {
    if (!canManageCalendar) return;
    selectedCalendarShiftIds.clear();
    render();
  });

  document.querySelector('[data-edit-selected-shifts]')?.addEventListener('click', () => {
    if (!canManageCalendar || selectedCalendarShiftIds.size === 0) return;
    const selectedShifts = state.shifts.filter((shift) => selectedCalendarShiftIds.has(Number(shift.id)));
    if (selectedShifts.length === 0) return;
    openBulkShiftEditModal(selectedShifts, async ({ start, end, role, agentLocation, location, venue }) => {
      const updatedShifts = [];
      for (const shift of selectedShifts) {
        const nextStart = start || shift.start;
        const nextEnd = end || shift.end;
        const nextRole = role === null ? '' : (role ? normalizeRoleLabel(role, getRoleCatalog()) : shift.role);
        if (isInOfficeRole(nextRole)) {
          alert('In-person shifts are no longer available.');
          return false;
        }
        const nextLocation = resolveShiftLocationValue(location, shift.location);
        const nextVenue = venue === undefined ? shift.venue || '' : (venue === null ? '' : (getLocationCatalogForScope().includes(venue) ? venue : shift.venue || ''));
        if (!await confirmShiftAssignmentWithTimeOffWarning(shift.agentId, shift.date, nextStart, nextEnd, {
          replacingShiftId: Number(shift.id),
          durationHours: getDurationHours(nextStart, nextEnd),
          role: nextRole,
          location: nextLocation,
          shifts: state.shifts.map((item) => updatedShifts.find((updated) => Number(updated.id) === Number(item.id)) || item)
        })) return false;
        updatedShifts.push({
          ...shift,
          start: nextStart,
          end: nextEnd,
          role: nextRole,
          location: nextLocation,
          venue: nextVenue,
          durationHours: getDurationHours(nextStart, nextEnd),
          updatedAt: getCurrentIsoTimestamp()
        });
      }
      const updatedById = new Map(updatedShifts.map((shift) => [Number(shift.id), shift]));
      state.shifts = state.shifts.map((shift) => updatedById.get(Number(shift.id)) || shift);
      if (agentLocation !== undefined) {
        const selectedAgentIds = new Set(selectedShifts.map((shift) => Number(shift.agentId)).filter(Boolean));
        state.agents = state.agents.map((agent) => selectedAgentIds.has(Number(agent.id))
          ? { ...agent, location: agentLocation === null ? '' : normalizeAgentLocation(agentLocation), profileUpdatedAt: getCurrentIsoTimestamp(), updatedAt: getCurrentIsoTimestamp() }
          : agent);
      }
      saveState();
      selectedCalendarShiftIds.clear();
      render();
      return true;
    });
  });

  document.querySelector('[data-publish-selected-shifts]')?.addEventListener('click', () => {
    if (!canManageCalendar) return;
    if (selectedCalendarShiftIds.size === 0) return;
    const shiftsToNotify = state.shifts
      .filter((shift) => selectedCalendarShiftIds.has(Number(shift.id)) && shift.status !== shiftStatuses.published)
      .map((shift) => ({ ...shift, status: shiftStatuses.published }));
    const shouldSendEmails = shiftsToNotify.length > 0 ? shouldSendPublishedScheduleEmails(shiftsToNotify.length) : false;
    const publishedAt = getCurrentIsoTimestamp();

    state.shifts = state.shifts.map((shift) => (selectedCalendarShiftIds.has(Number(shift.id))
      ? {
          ...shift,
          status: shiftStatuses.published,
          publishedAt: shift.publishedAt || publishedAt,
          updatedAt: publishedAt
        }
      : shift));

    if (shouldSendEmails) {
      shiftsToNotify.forEach((shift) => {
        sendShiftPublishedEmail(shift);
      });
    }

    saveState();
    render();
  });

  document.querySelector('[data-unpublish-selected-shifts]')?.addEventListener('click', () => {
    if (!canManageCalendar || selectedCalendarShiftIds.size === 0) return;
    const publishedCount = state.shifts.filter((shift) => selectedCalendarShiftIds.has(Number(shift.id)) && shift.status === shiftStatuses.published).length;
    if (publishedCount === 0) return;
    if (!confirm(`Unpublish ${publishedCount} selected shift${publishedCount === 1 ? '' : 's'}? Agents will no longer see them on their published schedule.`)) return;
    const updatedAt = getCurrentIsoTimestamp();
    state.shifts = state.shifts.map((shift) => selectedCalendarShiftIds.has(Number(shift.id)) && shift.status === shiftStatuses.published
      ? { ...shift, status: shiftStatuses.draft, publishedAt: '', updatedAt }
      : shift);
    selectedCalendarShiftIds.clear();
    saveState();
    render();
  });

  document.querySelector('[data-remove-selected-shifts]')?.addEventListener('click', () => {
    if (!canManageCalendar) return;
    if (selectedCalendarShiftIds.size === 0) return;
    const selectedCount = selectedCalendarShiftIds.size;
    const shouldDelete = confirm(`Delete ${selectedCount} selected shift${selectedCount === 1 ? '' : 's'}?`);
    if (!shouldDelete) return;

    const selectedIds = new Set(Array.from(selectedCalendarShiftIds));
    state.shifts = state.shifts.filter((shift) => !selectedIds.has(Number(shift.id)));
    state.swapRequests = state.swapRequests.filter((request) => {
      const fromShiftId = getSwapRequestFromShiftId(request);
      const toShiftId = getSwapRequestToShiftId(request);
      return !selectedIds.has(Number(fromShiftId)) && !selectedIds.has(Number(toShiftId));
    });
    selectedCalendarShiftIds.clear();
    saveState();
    render();
  });

  document.querySelectorAll('.shift[data-shift-id]').forEach((shiftElement) => {
    shiftElement.addEventListener('dblclick', (event) => {
      if (!canManageCalendar) return;
      if (event.target.closest('button, input, select, textarea, a')) return;
      event.preventDefault();
      const id = Number(shiftElement.getAttribute('data-shift-id'));
      const shift = state.shifts.find((item) => item.id === id);
      if (!shift) return;
      openShiftEditModal(shift, (updatedShift) => {
        const shouldNotify = shift.status !== shiftStatuses.published && updatedShift.status === shiftStatuses.published;
        const nowIso = getCurrentIsoTimestamp();
        const finalizedShift = {
          ...updatedShift,
          updatedAt: nowIso,
          publishedAt: updatedShift.status === shiftStatuses.published
            ? (updatedShift.publishedAt || shift.publishedAt || nowIso)
            : ''
        };
        state.shifts = state.shifts.map((item) => item.id === id ? finalizedShift : item);
        if (shouldNotify && shouldSendPublishedScheduleEmails(1)) {
          sendShiftPublishedEmail(finalizedShift);
        }
        saveState();
        render();
      });
    });
  });

  document.querySelectorAll('[data-publish-shift]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!canManageCalendar) return;
      const id = Number(button.getAttribute('data-publish-shift'));
      const shiftToPublish = state.shifts.find((shift) => shift.id === id);
      if (!shiftToPublish) return;
      const shouldSendEmails = shiftToPublish.status !== shiftStatuses.published
        ? shouldSendPublishedScheduleEmails(1)
        : false;
      const publishedAt = getCurrentIsoTimestamp();

      state.shifts = state.shifts.map((shift) => shift.id === id
        ? {
            ...shift,
            status: shiftStatuses.published,
            publishedAt: shift.publishedAt || publishedAt,
            updatedAt: publishedAt
          }
        : shift);
      if (shiftToPublish.status !== shiftStatuses.published && shouldSendEmails) {
        sendShiftPublishedEmail({ ...shiftToPublish, status: shiftStatuses.published });
      }
      saveState();
      render();
    });
  });

  document.querySelectorAll('[data-unpublish-shift]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!canManageCalendar) return;
      const id = Number(button.getAttribute('data-unpublish-shift'));
      const shift = state.shifts.find((item) => item.id === id);
      if (!shift || shift.status !== shiftStatuses.published) return;
      const shouldUnpublish = confirm('Unpublish this shift? Agents will no longer see it on their published schedule.');
      if (!shouldUnpublish) return;
      const updatedAt = getCurrentIsoTimestamp();
      state.shifts = state.shifts.map((item) => item.id === id
        ? { ...item, status: shiftStatuses.draft, publishedAt: '', updatedAt }
        : item);
      saveState();
      render();
    });
  });

  document.querySelectorAll('[data-mark-shift-absent]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!canMarkAbsence) return;
      const id = Number(button.getAttribute('data-mark-shift-absent'));
      const shift = state.shifts.find((item) => Number(item.id) === id);
      if (!shift || !isPublishedShift(shift)) return;
      openShiftAbsenceModal(shift, (absenceReason) => {
        state.shifts = state.shifts.map((item) => Number(item.id) === id
          ? {
              ...item,
              absenceReason,
              absentMarkedAt: getCurrentIsoTimestamp(),
              updatedAt: getCurrentIsoTimestamp()
            }
          : item);
        saveState();
        render();
      });
    });
  });

  document.querySelectorAll('[data-clear-shift-absent]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!canMarkAbsence) return;
      const id = Number(button.getAttribute('data-clear-shift-absent'));
      const shift = state.shifts.find((item) => Number(item.id) === id);
      if (!shift || !isPublishedShift(shift)) return;
      const shouldClear = confirm('Clear this shift absence flag?');
      if (!shouldClear) return;
      state.shifts = state.shifts.map((item) => Number(item.id) === id
        ? {
            ...item,
            absenceReason: '',
            absentMarkedAt: '',
            updatedAt: getCurrentIsoTimestamp()
          }
        : item);
      saveState();
      render();
    });
  });

  document.querySelectorAll('[data-view-availability-request]').forEach((item) => {
    item.addEventListener('click', (event) => {
      if (event.target.closest('button, input, label')) return;
      const id = Number(item.getAttribute('data-view-availability-request'));
      if (!id) return;
      const request = getAllAvailabilityRequests().find((entry) => Number(entry.id) === id);
      if (!request || !canViewAvailabilityRequestOnAgentCalendar(request)) return;
      openAvailabilityRequestDetailsModal(request);
    });
  });

  document.querySelectorAll('[data-view-availability-date]').forEach((card) => {
    card.addEventListener('click', (event) => {
      if (event.target.closest('[data-view-availability-request], [data-view-availability-request-list]')) return;
      const dateValue = String(card.getAttribute('data-view-availability-date') || '').slice(0, 10);
      if (!dateValue) return;
      const modal = document.getElementById('manual-availability-modal');
      const form = document.getElementById('add-manual-pto-form');
      if (!(modal instanceof HTMLElement) || !(form instanceof HTMLFormElement)) return;
      const requestKind = form.elements.namedItem('requestKind');
      const oneTimeDate = form.elements.namedItem('oneTimeDate');
      const vacationSingleDate = form.elements.namedItem('vacationSingleDate');
      if (requestKind instanceof HTMLSelectElement) {
        requestKind.value = 'one-time-availability';
        requestKind.dispatchEvent(new Event('change'));
      }
      if (oneTimeDate instanceof HTMLInputElement) oneTimeDate.value = dateValue;
      if (vacationSingleDate instanceof HTMLInputElement) vacationSingleDate.value = dateValue;
      modal.style.display = 'flex';
    });
  });

  document.getElementById('close-manual-availability-modal')?.addEventListener('click', () => {
    const modal = document.getElementById('manual-availability-modal');
    if (modal instanceof HTMLElement) modal.style.display = 'none';
  });

  document.querySelectorAll('[data-view-availability-request-list]').forEach((button) => {
    button.addEventListener('click', () => {
      const ids = String(button.getAttribute('data-view-availability-request-list') || '')
        .split(',')
        .map((value) => Number(value))
        .filter((value) => Number.isFinite(value));
      if (ids.length === 0) return;
      const targetRequests = getAllAvailabilityRequests()
        .filter((request) => ids.includes(Number(request.id)))
        .filter(isAvailabilityRequestActive)
        .filter((request) => canViewAvailabilityRequestOnAgentCalendar(request));
      if (targetRequests.length === 0) return;
      const dateLabel = String(button.getAttribute('data-view-availability-request-list-date') || '').trim();
      openAvailabilityRequestListModal(targetRequests, dateLabel);
    });
  });

  document.querySelectorAll('[data-view-day-availability-requests]').forEach((element) => {
    element.addEventListener('click', () => {
      const dateValue = String(element.getAttribute('data-view-day-availability-requests') || '').slice(0, 10);
      if (!dateValue) return;
      const targetRequests = getAllAvailabilityRequests()
        .filter(isAvailabilityRequestActive)
        .filter((request) => isAgentInDepartmentScope(request?.agentId, getCurrentUserDepartmentScope()))
        .filter((request) => canViewAvailabilityRequestOnAgentCalendar(request))
        .filter((request) => String(request?.unavailableDate || '').slice(0, 10) === dateValue);
      if (targetRequests.length === 0) return;
      openAvailabilityRequestListModal(targetRequests, dateValue);
    });
  });

  document.querySelectorAll('[data-approve-availability-request-ids]').forEach((button) => {
    button.addEventListener('click', () => {
      const ids = String(button.getAttribute('data-approve-availability-request-ids') || '')
        .split(',')
        .map((value) => Number(value))
        .filter((value) => Number.isFinite(value));
      approveAvailabilityRequestsByIds(ids);
    });
  });

  document.querySelectorAll('[data-reject-availability-request-ids]').forEach((button) => {
    button.addEventListener('click', () => {
      const ids = String(button.getAttribute('data-reject-availability-request-ids') || '')
        .split(',')
        .map((value) => Number(value))
        .filter((value) => Number.isFinite(value));
      rejectAvailabilityRequestsByIds(ids);
    });
  });

  document.querySelectorAll('[data-delete-availability-request-ids]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!canManageAvailability(getCurrentUser())) return;
      const ids = String(button.getAttribute('data-delete-availability-request-ids') || '')
        .split(',')
        .map((value) => Number(value))
        .filter((value) => Number.isFinite(value));
      if (ids.length === 0) return;
      deleteAvailabilityRequestsByIds(ids);
    });
  });

  const selectedAvailabilityRequestCheckboxes = Array.from(document.querySelectorAll('[data-select-availability-request-ids]'));
  const selectAllAvailabilityRequests = document.getElementById('availability-select-all-requests');
  const selectedAvailabilityRequestCount = document.getElementById('availability-selected-count');
  const approveSelectedAvailabilityRequests = document.getElementById('availability-approve-selected');
  const denySelectedAvailabilityRequests = document.getElementById('availability-deny-selected');
  const deleteSelectedAvailabilityRequests = document.getElementById('availability-delete-selected');

  const getSelectedAvailabilityRequestIds = (options = {}) => {
    const pendingOnly = Boolean(options.pendingOnly);
    return Array.from(new Set(selectedAvailabilityRequestCheckboxes
      .filter((checkbox) => checkbox.checked)
      .filter((checkbox) => !pendingOnly || checkbox.getAttribute('data-select-availability-request-status') === 'pending')
      .flatMap((checkbox) => String(checkbox.getAttribute('data-select-availability-request-ids') || '')
        .split(',')
        .map((value) => Number(value))
        .filter((value) => Number.isFinite(value)))));
  };

  const updateAvailabilityRequestSelectionControls = () => {
    const selectedCheckboxes = selectedAvailabilityRequestCheckboxes.filter((checkbox) => checkbox.checked);
    const selectedCount = selectedCheckboxes.length;
    const selectedPendingCount = selectedCheckboxes.filter((checkbox) => checkbox.getAttribute('data-select-availability-request-status') === 'pending').length;
    if (selectedAvailabilityRequestCount) {
      selectedAvailabilityRequestCount.textContent = `${selectedCount} selected`;
    }
    if (selectAllAvailabilityRequests instanceof HTMLInputElement) {
      selectAllAvailabilityRequests.checked = selectedCount > 0 && selectedCount === selectedAvailabilityRequestCheckboxes.length;
      selectAllAvailabilityRequests.indeterminate = selectedCount > 0 && selectedCount < selectedAvailabilityRequestCheckboxes.length;
    }
    if (approveSelectedAvailabilityRequests instanceof HTMLButtonElement) {
      approveSelectedAvailabilityRequests.disabled = selectedPendingCount === 0;
    }
    if (denySelectedAvailabilityRequests instanceof HTMLButtonElement) {
      denySelectedAvailabilityRequests.disabled = selectedPendingCount === 0;
    }
    if (deleteSelectedAvailabilityRequests instanceof HTMLButtonElement) {
      deleteSelectedAvailabilityRequests.disabled = selectedCount === 0;
    }
  };

  selectAllAvailabilityRequests?.addEventListener('change', (event) => {
    const checked = Boolean(event.currentTarget.checked);
    selectedAvailabilityRequestCheckboxes.forEach((checkbox) => {
      checkbox.checked = checked;
    });
    updateAvailabilityRequestSelectionControls();
  });

  selectedAvailabilityRequestCheckboxes.forEach((checkbox) => {
    checkbox.addEventListener('change', updateAvailabilityRequestSelectionControls);
  });

  approveSelectedAvailabilityRequests?.addEventListener('click', () => {
    approveAvailabilityRequestsByIds(getSelectedAvailabilityRequestIds({ pendingOnly: true }));
  });

  denySelectedAvailabilityRequests?.addEventListener('click', () => {
    rejectAvailabilityRequestsByIds(getSelectedAvailabilityRequestIds({ pendingOnly: true }));
  });

  deleteSelectedAvailabilityRequests?.addEventListener('click', () => {
    const ids = getSelectedAvailabilityRequestIds();
    deleteAvailabilityRequestsByIds(ids, {
      confirmMessage: `Delete the ${ids.length} selected availability submission${ids.length === 1 ? '' : 's'}?`
    });
  });

  document.querySelectorAll('[data-edit-availability-request]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!canManageAvailability(getCurrentUser())) return;
      const id = Number(button.getAttribute('data-edit-availability-request'));
      const allAvailabilityRequests = getAllAvailabilityRequests();
      const request = allAvailabilityRequests.find((item) => Number(item.id) === id);
      if (!request) return;
      if (request.status !== 'approved' || String(request.unavailabilityType || '').trim() !== 'PTO') {
        return;
      }

      openAvailabilityRequestEditModal(request, (updatedRequest) => {
        const nextAvailabilityRequests = allAvailabilityRequests.map((item) => Number(item.id) === id ? updatedRequest : item);
        saveAvailabilityRequests(nextAvailabilityRequests);
        saveState();
        const requestOwner = getUserByAgentId(updatedRequest.agentId);
        const recipientEmail = updatedRequest.requesterEmail || requestOwner?.email || '';
        const recipientName = updatedRequest.requesterName || requestOwner?.username || 'Agent';
        if (recipientEmail) {
          sendEmailNotification({
            to: recipientEmail,
            subject: 'Approved PTO request updated',
            body: `Hi ${recipientName}, your approved PTO request has been updated by an admin.\n\nDate: ${updatedRequest.unavailableDate || 'Not set'}\nTime: ${formatTimeRange(updatedRequest.unavailableStart, updatedRequest.unavailableEnd)}\nNote: ${updatedRequest.note || 'No note provided'}`,
            type: 'availability-approved-updated'
          });
        }
        render();
      });
    });
  });

  document.querySelectorAll('[data-approve-swap-request]').forEach((button) => {
    button.addEventListener('click', () => {
      const id = Number(button.getAttribute('data-approve-swap-request'));
      const currentUser = getCurrentUser();
      const currentAgentId = Number(currentUser?.agentId);
      if (!currentAgentId) return;
      const previousRequest = state.swapRequests.find((request) => request.id === id) || null;

      state.swapRequests = state.swapRequests.map((request) => {
        if (request.id !== id || request.status !== 'pending') return request;
        if (request.fromAgentId === currentAgentId && !request.fromApproved) {
          return { ...request, fromApproved: true };
        }
        if (request.toAgentId === currentAgentId && !request.toApproved) {
          return { ...request, toApproved: true };
        }
        return request;
      });

      const updatedRequest = state.swapRequests.find((request) => request.id === id);
      if (updatedRequest?.status === 'pending' && updatedRequest.fromApproved && updatedRequest.toApproved) {
        const fromShiftId = getSwapRequestFromShiftId(updatedRequest);
        const toShiftId = getSwapRequestToShiftId(updatedRequest);
        const fromShift = getShiftById(fromShiftId);
        const toShift = getShiftById(toShiftId);

        const fromAgent = getAgent(updatedRequest.fromAgentId);
        const toAgent = getAgent(updatedRequest.toAgentId);
        const holidayConflict = getHolidayConflictForShift(fromShift) || getHolidayConflictForShift(toShift);
        if (holidayConflict) {
          state.swapRequests = state.swapRequests.map((request) => request.id === id
            ? { ...request, status: 'rejected', rejectedBy: currentAgentId, rejectedAt: new Date().toISOString() }
            : request);
          alert(`This swap cannot be completed because one of the shifts falls during ${holidayConflict.name}.`);
          saveState();
          render();
          return;
        }
        if (isSwapRestrictedAgent(fromAgent) || isSwapRestrictedAgent(toAgent)) {
          state.swapRequests = state.swapRequests.map((request) => request.id === id
            ? { ...request, status: 'rejected', rejectedBy: currentAgentId, rejectedAt: new Date().toISOString() }
            : request);
          alert('Swaps with Booth Duty are not allowed.');
          saveState();
          render();
          return;
        }
        if (fromShift && toShift && shiftRequiresBoothDutySkill(toShift) && !agentHasSkill(updatedRequest.fromAgentId, boothDutySkillValue)) {
          state.swapRequests = state.swapRequests.map((request) => request.id === id
            ? { ...request, status: 'rejected', rejectedBy: currentAgentId, rejectedAt: new Date().toISOString() }
            : request);
          alert(`${fromAgent?.name || 'This agent'} cannot pick up a Booth Duty shift without the Booth Duty skill.`);
          saveState();
          render();
          return;
        }
        if (fromShift && toShift && shiftRequiresBoothDutySkill(fromShift) && !agentHasSkill(updatedRequest.toAgentId, boothDutySkillValue)) {
          state.swapRequests = state.swapRequests.map((request) => request.id === id
            ? { ...request, status: 'rejected', rejectedBy: currentAgentId, rejectedAt: new Date().toISOString() }
            : request);
          alert(`${toAgent?.name || 'This agent'} cannot pick up a Booth Duty shift without the Booth Duty skill.`);
          saveState();
          render();
          return;
        }
        const fromMaxInOffice = normalizeMaxInOfficeShifts(fromAgent?.maxInOfficeShifts);
        const toMaxInOffice = normalizeMaxInOfficeShifts(toAgent?.maxInOfficeShifts);

        if (fromShift && toShift && isInOfficeShift(toShift) && Number.isFinite(fromMaxInOffice)) {
          const projectedFromInOffice = getAssignedInOfficeShiftCount(updatedRequest.fromAgentId, toShift.date || fromShift.date || '', {
            excludingShiftId: Number(fromShift.id)
          }) + 1;
          if (projectedFromInOffice > fromMaxInOffice) {
            alert(`${fromAgent?.name || 'This agent'} would exceed their weekly max in-office shifts with this swap.`);
            saveState();
            render();
            return;
          }
        }

        if (fromShift && toShift && isInOfficeShift(fromShift) && Number.isFinite(toMaxInOffice)) {
          const projectedToInOffice = getAssignedInOfficeShiftCount(updatedRequest.toAgentId, fromShift.date || toShift.date || '', {
            excludingShiftId: Number(toShift.id)
          }) + 1;
          if (projectedToInOffice > toMaxInOffice) {
            alert(`${toAgent?.name || 'This agent'} would exceed their weekly max in-office shifts with this swap.`);
            saveState();
            render();
            return;
          }
        }

        state.shifts = state.shifts.map((shift) => {
          if (Number(shift.id) === Number(fromShiftId)) {
            return { ...shift, agentId: updatedRequest.toAgentId, updatedAt: getCurrentIsoTimestamp() };
          }
          if (Number(shift.id) === Number(toShiftId)) {
            return { ...shift, agentId: updatedRequest.fromAgentId, updatedAt: getCurrentIsoTimestamp() };
          }
          return shift;
        });
        state.swapRequests = state.swapRequests.map((request) => request.id === id
          ? { ...request, status: 'completed', completedAt: new Date().toISOString() }
          : request);
      }

      saveState();
      const finalizedRequest = state.swapRequests.find((request) => request.id === id) || updatedRequest;
      if (finalizedRequest && previousRequest && (
        previousRequest.fromApproved !== finalizedRequest.fromApproved
        || previousRequest.toApproved !== finalizedRequest.toApproved
        || previousRequest.status !== finalizedRequest.status
      )) {
        sendSwapNotificationEmails(finalizedRequest, finalizedRequest.status === 'completed' ? 'completed' : 'approved', currentAgentId);
      }
      render();
    });
  });

  document.querySelectorAll('[data-reject-swap-request]').forEach((button) => {
    button.addEventListener('click', () => {
      const id = Number(button.getAttribute('data-reject-swap-request'));
      const currentUser = getCurrentUser();
      const currentAgentId = Number(currentUser?.agentId);
      if (!currentAgentId) return;

      state.swapRequests = state.swapRequests.map((request) => {
        if (request.id !== id || request.status !== 'pending') return request;
        if (request.fromAgentId !== currentAgentId && request.toAgentId !== currentAgentId) return request;
        return {
          ...request,
          status: 'rejected',
          rejectedBy: currentAgentId,
          rejectedAt: new Date().toISOString()
        };
      });

      saveState();
      render();
    });
  });

  document.querySelectorAll('.shift[data-shift-id]').forEach((shiftElement) => {
    shiftElement.addEventListener('contextmenu', (event) => {
      if (!canManageCalendar) return;
      event.preventDefault();
      const id = Number(shiftElement.getAttribute('data-shift-id'));
      const shift = state.shifts.find((item) => item.id === id);
      if (!shift) return;
      copiedShiftTemplate = { ...shift };
      copiedScheduleTemplate = null;
      render();
    });
  });

  document.querySelector('[data-copy-full-schedule]')?.addEventListener('click', () => {
    if (!canManageCalendar) return;
    const visibleShifts = getFilteredCalendarShifts().filter((shift) => shiftIsInWeek(shift, getCalendarWeekDates(getActiveCalendarWeekReference())));
    if (visibleShifts.length === 0) return;
    copiedScheduleTemplate = visibleShifts.map((shift) => ({ ...shift }));
    copiedShiftTemplate = null;
    render();
  });

  const pasteCopiedShiftToDay = async (day) => {
      if (!canManageCalendar || (!copiedShiftTemplate && !copiedScheduleTemplate) || !day) return;
      if (copiedScheduleTemplate) {
        const sourceWeekDates = getCalendarWeekDates(getActiveCalendarWeekReference());
        const targetDayIndex = days.indexOf(day);
        const sourceStartIndex = Math.min(...copiedScheduleTemplate.map((shift) => days.indexOf(shift.day)).filter((index) => index >= 0));
        const pastedShifts = [];
        for (const sourceShift of copiedScheduleTemplate) {
          const sourceIndex = days.indexOf(sourceShift.day);
          if (sourceIndex < 0) continue;
          const targetIndex = (targetDayIndex + (sourceIndex - sourceStartIndex) + days.length) % days.length;
          const targetDay = days[targetIndex];
          const pastedShift = cloneShift(sourceShift, targetDay);
          if (!await confirmShiftAssignmentWithTimeOffWarning(pastedShift.agentId, pastedShift.date, pastedShift.start, pastedShift.end, {
            durationHours: pastedShift.durationHours,
            role: pastedShift.role,
            location: pastedShift.location,
            shifts: [...state.shifts, ...pastedShifts]
          })) return;
          pastedShifts.push(pastedShift);
        }
        if (pastedShifts.length === 0) return;
        state.shifts.push(...pastedShifts);
        saveState();
        render();
        return;
      }
      const pastedShift = cloneShift(copiedShiftTemplate, day);
      if (!await confirmShiftAssignmentWithTimeOffWarning(pastedShift.agentId, pastedShift.date, pastedShift.start, pastedShift.end, {
        durationHours: pastedShift.durationHours,
        role: pastedShift.role,
        location: pastedShift.location
      })) return;
      state.shifts.push(pastedShift);
      saveState();
      render();
  };

  document.querySelectorAll('[data-paste-shift-day]').forEach((button) => {
    button.addEventListener('click', async (event) => {
      event.preventDefault();
      await pasteCopiedShiftToDay(button.getAttribute('data-paste-shift-day'));
    });
  });

  document.querySelectorAll('[data-create-shift-date]').forEach((dateTarget) => {
    dateTarget.addEventListener('click', (event) => {
      if (!canManageCalendar || event.target.closest('[data-view-day-availability-requests]')) return;
      event.preventDefault();
      event.stopPropagation();
      const date = String(dateTarget.getAttribute('data-create-shift-date') || '').trim();
      const dateInput = document.querySelector('#add-shift-form input[name="date"]');
      const form = document.getElementById('add-shift-form');
      if (!(dateInput instanceof HTMLInputElement) || !form || !date) return;
      dateInput.value = date;
      form.scrollIntoView({ behavior: 'smooth', block: 'center' });
      dateInput.focus();
    });
  });

  document.querySelectorAll('.day-card[data-day]').forEach((card) => {
    card.addEventListener('click', async (event) => {
      if (!canManageCalendar || (!copiedShiftTemplate && !copiedScheduleTemplate)) return;
      if (event.target.closest('button, input, select, textarea, a, .shift')) return;
      await pasteCopiedShiftToDay(card.getAttribute('data-day'));
    });
  });

  document.querySelectorAll('.shift').forEach((shiftElement) => {
    shiftElement.addEventListener('dragstart', (event) => {
      if (!canManageCalendar) return;
      draggedShiftId = Number(shiftElement.getAttribute('data-shift-id'));
      event.dataTransfer?.setData('text/plain', String(draggedShiftId));
    });
    shiftElement.addEventListener('dragend', () => {
      if (!canManageCalendar) return;
      draggedShiftId = null;
      document.querySelectorAll('.day-card').forEach((card) => card.classList.remove('drag-over'));
    });
  });

  document.querySelectorAll('.day-card').forEach((card) => {
    card.addEventListener('dragover', (event) => {
      if (!canManageCalendar) return;
      event.preventDefault();
      card.classList.add('drag-over');
    });
    card.addEventListener('dragleave', () => {
      if (!canManageCalendar) return;
      card.classList.remove('drag-over');
    });
    card.addEventListener('drop', async (event) => {
      if (!canManageCalendar) return;
      event.preventDefault();
      card.classList.remove('drag-over');
      const shiftId = draggedShiftId ?? Number(event.dataTransfer?.getData('text/plain'));
      if (!shiftId) return;

      const shiftToMove = state.shifts.find((shift) => Number(shift.id) === Number(shiftId));
      if (!shiftToMove) return;

      const targetDay = card.getAttribute('data-day') || shiftToMove.day;
      const targetDate = card.getAttribute('data-date') || shiftToMove.date || '';
      const movedToNewDate = String(shiftToMove.date || '') !== String(targetDate || '');

      if (movedToNewDate && !await confirmShiftAssignmentWithTimeOffWarning(shiftToMove.agentId, targetDate, shiftToMove.start, shiftToMove.end, {
        replacingShiftId: Number(shiftToMove.id),
        durationHours: Number(shiftToMove.durationHours) || getDurationHours(shiftToMove.start, shiftToMove.end),
        role: shiftToMove.role,
        location: shiftToMove.location
      })) {
        return;
      }

      state.shifts = state.shifts.map((shift) => shift.id === shiftId
        ? {
            ...shift,
            day: targetDay,
            date: targetDate || shift.date,
            updatedAt: getCurrentIsoTimestamp()
          }
        : shift);
      saveState();
      render();
    });
  });
}

void initializeBackendSync().finally(() => {
  if (pageMode === 'projects' || pageMode === 'time-tracking-entries' || pageMode === 'notifications') {
    void refreshProjectTimeSync();
  }
  void migrateLegacyPolicyContentToIndexedDb().finally(() => {
    render();
  });
  if (backendApiBase) {
    window.setInterval(() => {
      void pollBackendSync();
    }, 5000);

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        void pollBackendSync();
      }
    });

    window.addEventListener('focus', () => {
      void pollBackendSync();
    });

    window.addEventListener('online', () => {
      void pollBackendSync();
    });

    // Nav links are full-page loads, so flush any unsent edits before the document unloads.
    window.addEventListener('pagehide', flushPendingBackendWritesOnUnload);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        flushPendingBackendWritesOnUnload();
      }
    });
  }
});

function renderAgentTimeOffRequestPanel(blackoutDates = []) {
  return `
            <div class="panel">
              <h2>Time Off</h2>
              ${blackoutDates.length > 0 ? `
                <div style="margin-bottom:10px;">
                  <div class="muted" style="margin-bottom:6px;">Blackout dates</div>
                  <div class="row" style="gap:6px; flex-wrap:wrap;">
                    ${blackoutDates.map((dateValue) => `<span class="chip" style="background:#000; color:#fff; border:1px solid rgba(255,255,255,0.2);">${escapeHtml(dateValue)}</span>`).join('')}
                  </div>
                </div>` : ''}
              <form id="agent-availability-form" class="stack">
                <label style="display:flex; flex-direction:column; gap:6px;">
                  <span>Request type</span>
                  <select id="agent-request-kind" name="requestKind" required>
                    <option value="one-time-availability">One-time availability</option>
                    <option value="repeating-availability">Repeating availability</option>
                    <option value="vacation-time">Vacation time</option>
                  </select>
                </label>

                <div id="agent-one-time-fields" class="stack">
                  <div class="row" style="flex-wrap:wrap;">
                    <label style="display:flex; flex-direction:column; gap:6px; min-width:200px; flex:1;">
                      <span>Date</span>
                      <input name="oneTimeDate" type="date" />
                    </label>
                    <label style="display:flex; flex-direction:column; gap:6px; min-width:160px; flex:1;">
                      <span>Start time</span>
                      <input name="oneTimeStart" type="time" />
                    </label>
                    <label style="display:flex; flex-direction:column; gap:6px; min-width:160px; flex:1;">
                      <span>End time</span>
                      <input name="oneTimeEnd" type="time" />
                    </label>
                  </div>
                </div>

                <div id="agent-repeating-fields" class="stack" style="display:none;">
                  <div class="row" style="flex-wrap:wrap;">
                    <div style="display:flex; flex-direction:column; gap:6px; min-width:200px; flex:1;">
                      <span>Days of the week</span>
                      <div class="row" style="gap:8px; flex-wrap:wrap;">
                        ${days.map((day) => `<label class="row" style="gap:4px; white-space:nowrap;"><input type="checkbox" name="repeatingDays" value="${escapeHtml(day)}" /><span>${escapeHtml(day)}</span></label>`).join('')}
                      </div>
                    </div>
                    <label style="display:flex; flex-direction:column; gap:6px; min-width:200px; flex:1;">
                      <span>Start date</span>
                      <input name="repeatingStartDate" type="date" />
                    </label>
                    <label style="display:flex; flex-direction:column; gap:6px; min-width:200px; flex:1;">
                      <span>End date</span>
                      <input name="repeatingEndDate" type="date" />
                    </label>
                    <label style="display:flex; flex-direction:column; gap:6px; min-width:160px; flex:1;">
                      <span>Start time</span>
                      <input name="repeatingStartTime" type="time" />
                    </label>
                    <label style="display:flex; flex-direction:column; gap:6px; min-width:160px; flex:1;">
                      <span>End time</span>
                      <input name="repeatingEndTime" type="time" />
                    </label>
                  </div>
                </div>

                <div id="agent-vacation-fields" class="stack" style="display:none;">
                  <label style="display:flex; flex-direction:column; gap:6px;">
                    <span>Vacation request type</span>
                    <select id="agent-vacation-mode" name="vacationMode">
                      <option value="single-date">Single date</option>
                      <option value="date-range">Date range</option>
                    </select>
                  </label>

                  <div id="agent-vacation-single-fields" class="stack">
                    <div class="row" style="flex-wrap:wrap;">
                      <label style="display:flex; flex-direction:column; gap:6px; min-width:200px; flex:1;">
                        <span>Date</span>
                        <input name="vacationSingleDate" type="date" />
                      </label>
                      <label style="display:flex; flex-direction:column; gap:6px; min-width:160px; flex:1;">
                        <span>Start time</span>
                        <input name="vacationSingleStart" type="time" />
                      </label>
                      <label style="display:flex; flex-direction:column; gap:6px; min-width:160px; flex:1;">
                        <span>End time</span>
                        <input name="vacationSingleEnd" type="time" />
                      </label>
                    </div>
                  </div>

                  <div id="agent-vacation-range-fields" class="stack" style="display:none;">
                    <div class="row" style="flex-wrap:wrap;">
                      <label style="display:flex; flex-direction:column; gap:6px; min-width:200px; flex:1;">
                        <span>Start date</span>
                        <input name="vacationRangeStartDate" type="date" />
                      </label>
                      <label style="display:flex; flex-direction:column; gap:6px; min-width:200px; flex:1;">
                        <span>End date</span>
                        <input name="vacationRangeEndDate" type="date" />
                      </label>
                    </div>
                  </div>
                </div>

                <input name="note" placeholder="Reason or note" required />
                <button type="submit">Submit request</button>
              </form>
            </div>
`;
}

function renderAgentTimeOffRequestCard(request) {
  const statusValue = normalizeAvailabilityRequestStatus(request?.status);
  const statusLabel = statusValue === 'rejected'
    ? 'Denied'
    : statusValue === 'approved'
      ? 'Approved'
      : getAvailabilityRequestStatusLabel(statusValue);
  const statusStyle = statusValue === 'pending'
    ? 'background:#FDD592; color:#4B3A1F;'
    : statusValue === 'rejected'
      ? 'background:#4A4A4D; color:#FFFFFF;'
      : statusValue === 'approved'
        ? 'background:#7AACAF; color:#17383B;'
        : 'background:#4A4A4D; color:#FFFFFF;';
  return `
    <div class="card" style="padding:10px 12px;">
      <div class="row" style="justify-content:space-between; align-items:flex-start; gap:8px; flex-wrap:wrap;">
        <strong>${escapeHtml(request?.unavailabilityType || 'Availability')}</strong>
        <span class="chip" style="${statusStyle}">${escapeHtml(statusLabel)}</span>
      </div>
      <div class="muted">Date: ${escapeHtml(request?.unavailableDate || 'Not set')}</div>
      <div class="muted">Time: ${escapeHtml(request?.unavailableStart || '--:--')} - ${escapeHtml(request?.unavailableEnd || '--:--')}</div>
      <div class="muted">Pattern: ${escapeHtml(getAvailabilityRecurrenceLabel(request))}</div>
      ${request?.note ? `<div class="muted">Note: ${escapeHtml(request.note)}</div>` : ''}
      ${statusValue === 'agent-deleted' && request?.agentDeletedAt ? `<div class="muted">Canceled: ${escapeHtml(new Date(request.agentDeletedAt).toLocaleString())}</div>` : ''}
      ${statusValue === 'pending' || statusValue === 'approved' ? `<div class="row" style="margin-top:8px; justify-content:flex-end;"><button class="danger" type="button" data-cancel-own-availability-request="${request.id}">Cancel request</button></div>` : ''}
    </div>
  `;
}

function renderAgentTimeOffPage(currentUser) {
  if (!isAgentLikeUser(currentUser)) {
    root.innerHTML = `
      <div class="app">
        <div class="panel">
          <h1>Request time off</h1>
          <p class="muted">This page is available for agent accounts only.</p>
          <a href="index.html" style="color:#fff; text-decoration:none;"><button class="secondary" type="button">Dashboard</button></a>
        </div>
      </div>
    `;
    return;
  }

  const blackoutDates = getBlackoutDatesForScope(getCurrentUserDepartmentScope());
  const today = getCurrentLocalIsoDate();
  const myRequests = getAllAvailabilityRequests()
    .filter((request) => isAvailabilityRequestVisibleToUser(request, currentUser))
    .filter((request) => normalizeAvailabilityRequestStatus(request?.status) !== 'deleted')
    .sort((left, right) => String(right?.unavailableDate || right?.requestedAt || '').localeCompare(String(left?.unavailableDate || left?.requestedAt || '')));
  const upcomingRequests = myRequests.filter((request) => getAvailabilityRequestDate(request) >= today);
  const pastRequests = myRequests.filter((request) => getAvailabilityRequestDate(request) < today);

  root.innerHTML = `
    <div class="app">
      <div class="row" style="justify-content:space-between; align-items:flex-start; margin-bottom:16px;">
        <div>
          <h1>Request time off</h1>
          <p class="muted">Submit availability or PTO requests and track their approval status.</p>
        </div>
        <div class="row">
          ${renderAgentNavigationLinks()}
          ${renderUserNavChip(currentUser)}
          <button id="logout-btn" class="secondary" type="button">Log out</button>
        </div>
      </div>

      <div class="stack" style="gap:16px;">
        <div class="stack">
          ${renderAgentTimeOffRequestPanel(blackoutDates)}
        </div>
        <div class="stack">
          <div class="panel">
            <h2>My upcoming requests</h2>
            <div class="stack" style="gap:8px; margin-top:10px;">
              ${upcomingRequests.map(renderAgentTimeOffRequestCard).join('') || '<div class="muted">No upcoming requests.</div>'}
            </div>
          </div>
          <div class="panel">
            <h2>Past requests</h2>
            <div class="stack" style="gap:8px; margin-top:10px;">
              ${pastRequests.slice(0, 20).map(renderAgentTimeOffRequestCard).join('') || '<div class="muted">No past requests.</div>'}
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  bindEvents();
}
