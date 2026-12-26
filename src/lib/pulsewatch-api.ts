import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  serverTimestamp,
  type DocumentData,
  type DocumentReference,
  type Unsubscribe,
  onSnapshot,
  enableNetwork,
} from 'firebase/firestore';
import { auth, authFetch, db, handleFirestoreError, OperationType } from './firebase.ts';
import {
  BatchWriter,
  toTimestampMs,
  type FirestoreCursor,
  type PaginatedResult,
} from './firestore-helpers.ts';
import {
  appendDailyBucket,
  appendLatencyPoint,
  calculateLatencyPercentiles,
  calculateUptimePercentage,
  computeOverallStatus,
  evaluateAntiFlapping,
  isMonitorInMaintenance,
  normalizeTags,
  selectAlertChannelsForMonitor,
  slugify,
  buildSampleDailyHistory,
  buildSampleLatencies,
} from './metrics.ts';
import { isValidExpoPushToken, isValidHeaderName, maskExpoPushToken } from './url-safety.ts';
import type {
  AlertChannel,
  AlertDelivery,
  AlertEventType,
  AlertPolicy,
  ApiKeyRecord,
  ChannelType,
  CheckInterval,
  HealthCheckLog,
  HttpMethod,
  Incident,
  IncidentUpdate,
  IncidentUpdateStatus,
  MaintenanceWindow,
  Monitor,
  ProbeResponse,
  PublicIncidentSummary,
  PublicMaintenanceSummary,
  PublicMonitorSummary,
  PublicStatusPage,
  UserProfile,
  WorkerEvent,
} from '../types/pulsewatch.ts';

function generateId(prefix: string): string {
  const random = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  return `${prefix}_${random}`;
}

let lastOverallStatusCache: {
  slug: string;
  title: string;
  overallStatus: string;
  listedInShowcase: boolean;
} | null = null;

export function clearPublicOverallStatusCache(): void {
  lastOverallStatusCache = null;
}

function recordOverallStatusCache(
  slug: string,
  title: string,
  overallStatus: string,
  listedInShowcase: boolean,
): void {
  lastOverallStatusCache = { slug, title, overallStatus, listedInShowcase };
}

function buildPublicMonitorPayload(ownerId: string, monitor: Monitor): Omit<PublicMonitorSummary, 'id'> {
  const percentiles = calculateLatencyPercentiles(monitor.recentLatencies);
  return {
    ownerId,
    name: monitor.name.slice(0, 80),
    componentGroup: (monitor.componentGroup ?? '').trim().slice(0, 60),
    status: monitor.currentStatus,
    uptime24h: calculateUptimePercentage(monitor.dailyHistory, '24h', monitor.recentLatencies),
    uptime7d: calculateUptimePercentage(monitor.dailyHistory, '7d', monitor.recentLatencies),
    uptime30d: calculateUptimePercentage(monitor.dailyHistory, '30d', monitor.recentLatencies),
    p50Ms: percentiles.p50,
    p95Ms: percentiles.p95,
    p99Ms: percentiles.p99,
    lastCheckedAt: monitor.lastCheckedAt,
    dailyHistory: monitor.dailyHistory.slice(-30),
    updatedAt: serverTimestamp(),
  };
}

function buildPublicMaintenancePayload(ownerId: string, window: MaintenanceWindow): Omit<PublicMaintenanceSummary, 'id'> {
  return {
    ownerId,
    title: window.title.slice(0, 100),
    description: window.description.slice(0, 500),
    startsAt: window.startsAt,
    endsAt: window.endsAt,
    updatedAt: serverTimestamp(),
  };
}

function buildPublicIncidentFields(incident: Incident): {
  summary: string;
  updates: IncidentUpdate[];
  postmortem: string;
} {
  const summary =
    incident.status === 'RESOLVED'
      ? `Service recovered after ${incident.durationSeconds}s.`
      : `${incident.rootCauseCode || 'Outage'}: ${incident.rootCauseMessage}`.slice(0, 240);
  return {
    summary,
    updates: sanitizePublicUpdates(incident.updates),
    postmortem: (incident.postmortem ?? '').slice(0, 2000),
  };
}

function queuePublicIncidentWrite(
  writer: BatchWriter,
  ref: DocumentReference<DocumentData>,
  ownerId: string,
  incident: Incident,
  existingStatus: string | null,
): void {
  const { summary, updates, postmortem } = buildPublicIncidentFields(incident);
  if (existingStatus === 'RESOLVED') {
    // Respect terminal RESOLVED lock: only updates/postmortem may change after resolution
    writer.update(ref, { updates, postmortem, updatedAt: serverTimestamp() });
  } else if (existingStatus !== null) {
    writer.update(ref, {
      monitorName: incident.monitorName.slice(0, 80),
      status: incident.status,
      summary,
      resolvedAt: incident.resolvedAt,
      durationSeconds: incident.durationSeconds,
      updates,
      postmortem,
      updatedAt: serverTimestamp(),
    });
  } else {
    writer.set(ref, {
      ownerId,
      monitorName: incident.monitorName.slice(0, 80),
      status: incident.status,
      summary,
      startedAt: incident.startedAt,
      resolvedAt: incident.resolvedAt,
      durationSeconds: incident.durationSeconds,
      updates,
      postmortem,
      updatedAt: serverTimestamp(),
    });
  }
}

function isNotFoundError(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && 'code' in err && (err as { code?: unknown }).code === 'not-found');
}

export async function ensureUserProfile(uid: string, email: string, displayName: string): Promise<UserProfile> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  let snap;
  try {
    let lastReadErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        snap = await getDoc(ref);
        lastReadErr = undefined;
        break;
      } catch (err) {
        lastReadErr = err;
        const msg = err instanceof Error ? err.message : String(err);
        if (attempt < 2 && (msg.includes('the client is offline') || msg.includes('unavailable'))) {
          await enableNetwork(db).catch(() => {});
          await new Promise((resolve) => setTimeout(resolve, 1200 * (attempt + 1)));
          continue;
        }
        throw err;
      }
    }
    if (lastReadErr !== undefined || !snap) {
      throw lastReadErr ?? new Error('Unable to load user profile.');
    }
  } catch (readError) {
    handleFirestoreError(readError, OperationType.GET, path);
  }
  try {
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const baseSlug = slugify(email.split('@')[0] || 'status') || 'status';
    const uidSuffix = uid.slice(0, 6).toLowerCase().replace(/[^a-z0-9]/g, '') || 'app';
    let statusSlug = `${baseSlug.slice(0, 34)}-${uidSuffix}`.slice(0, 48);

    // Avoid colliding with an already claimed public status page slug
    let pageExists = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      const existingPage = await getDoc(doc(db, 'publicStatusPages', statusSlug));
      if (!existingPage.exists()) {
        pageExists = false;
        break;
      }
      if (existingPage.data().ownerId === uid) {
        pageExists = true;
        break;
      }
      const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 4);
      statusSlug = `${baseSlug.slice(0, 30)}-${rand}`.slice(0, 48);
    }

    const profile: UserProfile = {
      uid,
      email: email.slice(0, 254),
      displayName: (displayName || email.split('@')[0] || 'Developer').slice(0, 100),
      statusSlug,
      statusTitle: `${(displayName || 'ExoNox').slice(0, 60)} Service Status`,
      expoPushToken: '',
      onboardingCompleted: false,
      showInShowcase: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const writer = new BatchWriter();
    writer.set(ref, profile);
    if (!pageExists) {
      writer.set(doc(db, 'publicStatusPages', statusSlug), {
        ownerId: uid,
        slug: statusSlug,
        title: profile.statusTitle,
        overallStatus: 'OPERATIONAL',
        listedInShowcase: false,
        updatedAt: serverTimestamp(),
      });
    }
    await writer.flush();
    recordOverallStatusCache(statusSlug, profile.statusTitle, 'OPERATIONAL', false);
    return { ...profile, createdAt: Date.now(), updatedAt: Date.now() };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserSettings(
  profile: UserProfile,
  updates: {
    displayName: string;
    statusSlug: string;
    statusTitle: string;
    expoPushToken: string;
    showInShowcase?: boolean;
    onboardingCompleted?: boolean;
    brandColor?: string;
    announcementText?: string;
    footerText?: string;
    logoUrl?: string;
    customDomain?: string;
  },
  monitors: Monitor[],
  incidents: Incident[],
  maintenanceWindows: MaintenanceWindow[] = [],
): Promise<UserProfile> {
  const newSlug = slugify(updates.statusSlug);
  if (newSlug.length < 3) {
    throw new Error('Status page slug must be at least 3 characters (lowercase letters, numbers, hyphens).');
  }
  const cleanTitle = updates.statusTitle.trim().slice(0, 100);
  if (!cleanTitle) {
    throw new Error('Status page title cannot be empty.');
  }
  const cleanToken = updates.expoPushToken.trim().slice(0, 200);
  if (!isValidExpoPushToken(cleanToken)) {
    throw new Error('Expo push token must match ExponentPushToken[...] or be left blank.');
  }
  const cleanDisplayName = updates.displayName.trim().slice(0, 100) || profile.displayName;
  const listedInShowcase =
    updates.showInShowcase !== undefined ? updates.showInShowcase : Boolean(profile.showInShowcase);
  const onboardingDone =
    updates.onboardingCompleted !== undefined
      ? updates.onboardingCompleted
      : profile.onboardingCompleted;
  const oldSlug = profile.statusSlug;
  const uid = profile.uid;

  try {
    // 1. Validate slug availability BEFORE mutating the user profile document
    const overall = computeOverallStatus(
      monitors.filter((m) => m.isPublic),
      maintenanceWindows,
    );
    const newPageRef = doc(db, 'publicStatusPages', newSlug);
    const existingNew = await getDoc(newPageRef);
    if (existingNew.exists() && existingNew.data().ownerId !== uid) {
      throw new Error('That status page slug is already claimed by another workspace.');
    }

    const brandColor = updates.brandColor !== undefined ? updates.brandColor.trim() : (profile.brandColor ?? '');
    const cleanBrandColor = /^#[0-9a-fA-F]{6}$/.test(brandColor) ? brandColor : '';
    const announcementText = (updates.announcementText !== undefined ? updates.announcementText : (profile.announcementText ?? '')).trim().slice(0, 300);
    const footerText = (updates.footerText !== undefined ? updates.footerText : (profile.footerText ?? '')).trim().slice(0, 180);
    const rawLogo = (updates.logoUrl !== undefined ? updates.logoUrl : (profile.logoUrl ?? '')).trim().slice(0, 500);
    if (rawLogo && !/^https?:\/\/.+/.test(rawLogo)) {
      throw new Error('Logo URL must start with http:// or https://.');
    }
    const logoUrl = rawLogo;
    const customDomain = (updates.customDomain !== undefined ? updates.customDomain : (profile.customDomain ?? '')).trim().slice(0, 120);

    // 2. Create or update target public status page header first so rules get() resolves cleanly on new slugs
    if (existingNew.exists()) {
      await updateDoc(newPageRef, {
        title: cleanTitle,
        overallStatus: overall,
        listedInShowcase,
        brandColor: cleanBrandColor,
        announcementText,
        footerText,
        logoUrl,
        customDomain,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(newPageRef, {
        ownerId: uid,
        slug: newSlug,
        title: cleanTitle,
        overallStatus: overall,
        listedInShowcase,
        brandColor: cleanBrandColor,
        announcementText,
        footerText,
        logoUrl,
        customDomain,
        updatedAt: serverTimestamp(),
      });
    }

    // 3. Batch-migrate public monitors, incidents, maintenance notices + profile update atomically
    const migrateWriter = new BatchWriter();
    if (newSlug !== oldSlug) {
      for (const m of monitors) {
        if (m.isPublic) {
          migrateWriter.set(
            doc(db, 'publicStatusPages', newSlug, 'monitors', m.id),
            buildPublicMonitorPayload(uid, m),
          );
        }
      }
      for (const inc of incidents) {
        const matchingMonitor = monitors.find((m) => m.id === inc.monitorId);
        if (matchingMonitor?.isPublic) {
          queuePublicIncidentWrite(
            migrateWriter,
            doc(db, 'publicStatusPages', newSlug, 'incidents', inc.id),
            uid,
            inc,
            null,
          );
        }
      }
      for (const mw of maintenanceWindows) {
        if (mw.showOnStatusPage) {
          migrateWriter.set(
            doc(db, 'publicStatusPages', newSlug, 'maintenances', mw.id),
            buildPublicMaintenancePayload(uid, mw),
          );
        }
      }
    }

    const profilePatch: Record<string, unknown> = {
      displayName: cleanDisplayName,
      statusSlug: newSlug,
      statusTitle: cleanTitle,
      expoPushToken: cleanToken,
      showInShowcase: listedInShowcase,
      brandColor: cleanBrandColor,
      announcementText,
      footerText,
      logoUrl,
      customDomain,
      updatedAt: serverTimestamp(),
    };
    if (onboardingDone !== undefined) {
      profilePatch.onboardingCompleted = onboardingDone;
    }
    migrateWriter.update(doc(db, 'users', uid), profilePatch);
    await migrateWriter.flush();
    recordOverallStatusCache(newSlug, cleanTitle, overall, listedInShowcase);

    // 4. Migrate email subscribers from old slug and clean up old slug docs
    if (newSlug !== oldSlug) {
      let allSubscribersMigrated = true;
      const oldSubRefs: DocumentReference<DocumentData>[] = [];
      try {
        const subSnap = await getDocs(
          query(
            collection(db, 'publicStatusPages', oldSlug, 'subscribers'),
            where('ownerId', '==', uid),
            limit(200),
          ),
        );
        if (subSnap.docs.length === 200) {
          allSubscribersMigrated = false;
        }
        if (!subSnap.empty) {
          const subWriter = new BatchWriter();
          for (const subDoc of subSnap.docs) {
            const email = String(subDoc.data().email ?? '').trim();
            if (!email) continue;
            subWriter.set(doc(db, 'publicStatusPages', newSlug, 'subscribers', subDoc.id), {
              ownerId: uid,
              email,
              createdAt: serverTimestamp(),
            });
            oldSubRefs.push(subDoc.ref);
          }
          await subWriter.flush();
        }
      } catch {
        allSubscribersMigrated = false;
      }

      const cleanupWriter = new BatchWriter();
      for (const m of monitors) {
        cleanupWriter.delete(doc(db, 'publicStatusPages', oldSlug, 'monitors', m.id));
      }
      for (const inc of incidents) {
        cleanupWriter.delete(doc(db, 'publicStatusPages', oldSlug, 'incidents', inc.id));
      }
      for (const mw of maintenanceWindows) {
        cleanupWriter.delete(doc(db, 'publicStatusPages', oldSlug, 'maintenances', mw.id));
      }
      for (const subRef of oldSubRefs) {
        cleanupWriter.delete(subRef);
      }
      if (allSubscribersMigrated) {
        cleanupWriter.delete(doc(db, 'publicStatusPages', oldSlug));
      }
      await cleanupWriter.flush().catch(() => {});
    }

    return {
      ...profile,
      displayName: cleanDisplayName,
      statusSlug: newSlug,
      statusTitle: cleanTitle,
      expoPushToken: cleanToken,
      showInShowcase: listedInShowcase,
      brandColor: cleanBrandColor,
      announcementText,
      footerText,
      logoUrl,
      customDomain,
      ...(onboardingDone !== undefined ? { onboardingCompleted: onboardingDone } : {}),
    };
  } catch (error) {
    if (error instanceof Error && error.message.includes('already claimed')) throw error;
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function completeUserOnboarding(profile: UserProfile): Promise<UserProfile> {
  try {
    await updateDoc(doc(db, 'users', profile.uid), {
      onboardingCompleted: true,
      updatedAt: serverTimestamp(),
    });
    return { ...profile, onboardingCompleted: true };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${profile.uid}`);
  }
}

export async function updateAlertPolicy(
  profile: UserProfile,
  policy: AlertPolicy,
): Promise<UserProfile> {
  const cleanPolicy: AlertPolicy = {
    quietHoursEnabled: Boolean(policy.quietHoursEnabled),
    quietHoursStart: /^([01]\d|2[0-3]):[0-5]\d$/.test(policy.quietHoursStart)
      ? policy.quietHoursStart
      : '22:00',
    quietHoursEnd: /^([01]\d|2[0-3]):[0-5]\d$/.test(policy.quietHoursEnd)
      ? policy.quietHoursEnd
      : '07:00',
    quietHoursTimezone: (policy.quietHoursTimezone || 'UTC').trim().slice(0, 64),
    quietHoursAllowCritical: Boolean(policy.quietHoursAllowCritical),
    escalationEnabled: Boolean(policy.escalationEnabled),
    escalationDelayMinutes: Math.max(1, Math.min(1440, Math.round(policy.escalationDelayMinutes || 15))),
    escalationChannelIds: (policy.escalationChannelIds ?? []).slice(0, 10),
  };
  try {
    await updateDoc(doc(db, 'users', profile.uid), {
      alertPolicy: cleanPolicy,
      updatedAt: serverTimestamp(),
    });
    return { ...profile, alertPolicy: cleanPolicy };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${profile.uid}`);
  }
}

export function subscribeMonitors(
  uid: string,
  onData: (monitors: Monitor[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const path = 'monitors';
  const q = query(collection(db, path), where('ownerId', '==', uid), orderBy('name', 'asc'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const items: Monitor[] = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Monitor, 'id'>) }));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    },
  );
}

const INCIDENTS_PAGE_SIZE = 50;

export function subscribeIncidents(
  uid: string,
  onData: (incidents: Incident[], cursor: FirestoreCursor, hasMore: boolean) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const path = 'incidents';
  const q = query(
    collection(db, path),
    where('ownerId', '==', uid),
    orderBy('startedAt', 'desc'),
    limit(INCIDENTS_PAGE_SIZE),
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: Incident[] = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Incident, 'id'>) }));
      const cursor = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
      onData(items, cursor, snap.docs.length === INCIDENTS_PAGE_SIZE);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    },
  );
}

export async function fetchMoreIncidents(
  uid: string,
  cursor: FirestoreCursor,
  pageSize = INCIDENTS_PAGE_SIZE,
): Promise<PaginatedResult<Incident>> {
  if (!cursor) return { items: [], cursor: null, hasMore: false };
  const path = 'incidents';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('startedAt', 'desc'),
      startAfter(cursor),
      limit(pageSize),
    );
    const snap = await getDocs(q);
    const items: Incident[] = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Incident, 'id'>) }));
    const nextCursor = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
    return { items, cursor: nextCursor, hasMore: snap.docs.length === pageSize };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeMaintenanceWindows(
  uid: string,
  onData: (windows: MaintenanceWindow[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const path = 'maintenanceWindows';
  const q = query(collection(db, path), where('ownerId', '==', uid), orderBy('startsAt', 'desc'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const items: MaintenanceWindow[] = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MaintenanceWindow, 'id'>) }));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    },
  );
}

export function subscribeAlertChannels(
  uid: string,
  onData: (channels: AlertChannel[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const path = 'alertChannels';
  const q = query(collection(db, path), where('ownerId', '==', uid), orderBy('name', 'asc'), limit(30));
  return onSnapshot(
    q,
    (snap) => {
      const items: AlertChannel[] = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AlertChannel, 'id'>) }));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    },
  );
}

const DELIVERIES_PAGE_SIZE = 40;

export function subscribeAlertDeliveries(
  uid: string,
  onData: (deliveries: AlertDelivery[], cursor: FirestoreCursor, hasMore: boolean) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const path = 'alertDeliveries';
  const q = query(
    collection(db, path),
    where('ownerId', '==', uid),
    orderBy('createdAt', 'desc'),
    limit(DELIVERIES_PAGE_SIZE),
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: AlertDelivery[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<AlertDelivery, 'id'>),
      }));
      const cursor = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
      onData(items, cursor, snap.docs.length === DELIVERIES_PAGE_SIZE);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    },
  );
}

export async function fetchMoreAlertDeliveries(
  uid: string,
  cursor: FirestoreCursor,
  pageSize = DELIVERIES_PAGE_SIZE,
): Promise<PaginatedResult<AlertDelivery>> {
  if (!cursor) return { items: [], cursor: null, hasMore: false };
  const path = 'alertDeliveries';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      startAfter(cursor),
      limit(pageSize),
    );
    const snap = await getDocs(q);
    const items: AlertDelivery[] = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<AlertDelivery, 'id'>),
    }));
    const nextCursor = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
    return { items, cursor: nextCursor, hasMore: snap.docs.length === pageSize };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchMonitorChecks(
  monitorId: string,
  uid: string,
  cursor: FirestoreCursor = null,
  pageSize = 30,
): Promise<PaginatedResult<HealthCheckLog>> {
  const path = `monitors/${monitorId}/checks`;
  try {
    const q = cursor
      ? query(
          collection(db, 'monitors', monitorId, 'checks'),
          where('ownerId', '==', uid),
          orderBy('checkedAt', 'desc'),
          startAfter(cursor),
          limit(pageSize),
        )
      : query(
          collection(db, 'monitors', monitorId, 'checks'),
          where('ownerId', '==', uid),
          orderBy('checkedAt', 'desc'),
          limit(pageSize),
        );
    const snap = await getDocs(q);
    const items: HealthCheckLog[] = snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<HealthCheckLog, 'id'>) }))
      .sort((a, b) => toTimestampMs(b.checkedAt) - toTimestampMs(a.checkedAt));
    const nextCursor = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
    return { items, cursor: nextCursor, hasMore: snap.docs.length === pageSize };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface MonitorInput {
  name: string;
  url: string;
  checkType?: 'HTTP' | 'TCP' | 'DNS' | 'HEARTBEAT';
  method: HttpMethod;
  intervalSeconds: CheckInterval;
  expectedStatus: number;
  expectedStatusMax?: number;
  timeoutMs: number;
  customHeaders: Record<string, string>;
  requestBody?: string;
  expectedKeyword?: string;
  expectedJsonPath?: string;
  expectedJsonValue?: string;
  failOnSlowLatency?: boolean;
  heartbeatGraceSeconds?: number;
  failureThreshold?: number;
  latencyThresholdMs?: number;
  sslAlertDays?: number;
  tags?: string[];
  componentGroup?: string;
  alertChannelIds?: string[];
  isPublic: boolean;
}

export async function createMonitor(
  profile: UserProfile,
  input: MonitorInput,
  allMonitors: Monitor[] = [],
  maintenanceWindows: MaintenanceWindow[] = [],
): Promise<Monitor> {
  const id = generateId('mon');
  const path = `monitors/${id}`;
  const cleanTags = normalizeTags(input.tags ?? []);
  const cleanKeyword = (input.expectedKeyword ?? '').trim().slice(0, 200);
  const cleanJsonPath = (input.expectedJsonPath ?? '').trim().slice(0, 200);
  const cleanJsonValue = (input.expectedJsonValue ?? '').trim().slice(0, 200);
  const failOnSlowLatency = Boolean(input.failOnSlowLatency);
  const checkType = input.checkType ?? 'HTTP';
  const heartbeatToken =
    checkType === 'HEARTBEAT' ? `hb_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}` : '';
  const heartbeatGraceSeconds = Math.max(0, Math.min(86400, Math.round(input.heartbeatGraceSeconds ?? 60)));
  const cleanGroup = (input.componentGroup ?? '').trim().slice(0, 60);
  const cleanChannels = (input.alertChannelIds ?? []).slice(0, 20);
  const cleanBody = input.method === 'POST' ? (input.requestBody ?? '').slice(0, 4096) : '';
  const statusMax = Math.max(input.expectedStatus, Math.min(599, input.expectedStatusMax ?? input.expectedStatus));
  const failureThreshold = Math.max(1, Math.min(10, Math.round(input.failureThreshold ?? 2)));
  const latencyThresholdMs = Math.max(0, Math.min(60000, Math.round(input.latencyThresholdMs ?? 0)));
  const sslAlertDays = Math.max(0, Math.min(180, Math.round(input.sslAlertDays ?? 14)));
  const docData: Omit<Monitor, 'id'> = {
    ownerId: profile.uid,
    name: input.name.trim().slice(0, 80),
    url: input.url.trim().slice(0, 500),
    checkType,
    method: input.method,
    intervalSeconds: input.intervalSeconds,
    expectedStatus: input.expectedStatus,
    expectedStatusMax: statusMax,
    timeoutMs: input.timeoutMs,
    customHeaders: sanitizeHeaders(input.customHeaders),
    requestBody: cleanBody,
    expectedKeyword: cleanKeyword,
    expectedJsonPath: cleanJsonPath,
    expectedJsonValue: cleanJsonValue,
    failOnSlowLatency,
    ...(checkType === 'HEARTBEAT' ? { heartbeatToken, heartbeatGraceSeconds, lastHeartbeatAt: 0 } : {}),
    failureThreshold,
    latencyThresholdMs,
    sslAlertDays,
    tags: cleanTags,
    componentGroup: cleanGroup,
    alertChannelIds: cleanChannels,
    isPublic: input.isPublic,
    isPaused: false,
    currentStatus: 'PENDING',
    consecutiveFailures: 0,
    lastCheckedAt: 0,
    lastResponseMs: 0,
    lastStatusCode: 0,
    lastError: '',
    dailyHistory: [],
    recentLatencies: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const created: Monitor = { id, ...docData };
    const writer = new BatchWriter();
    writer.set(doc(db, 'monitors', id), docData);
    if (created.isPublic) {
      writer.set(
        doc(db, 'publicStatusPages', profile.statusSlug, 'monitors', id),
        buildPublicMonitorPayload(profile.uid, created),
      );
      await writer.flush();
      await syncPublicOverallStatus(profile, [...allMonitors, created], maintenanceWindows);
    } else {
      await writer.flush();
    }
    return created;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateMonitorConfig(
  profile: UserProfile,
  monitor: Monitor,
  input: MonitorInput,
  allMonitors: Monitor[] = [],
  maintenanceWindows: MaintenanceWindow[] = [],
): Promise<void> {
  const path = `monitors/${monitor.id}`;
  const cleanHeaders = sanitizeHeaders(input.customHeaders);
  const cleanTags = normalizeTags(input.tags ?? []);
  const cleanKeyword = (input.expectedKeyword ?? '').trim().slice(0, 200);
  const cleanJsonPath = (input.expectedJsonPath ?? '').trim().slice(0, 200);
  const cleanJsonValue = (input.expectedJsonValue ?? '').trim().slice(0, 200);
  const failOnSlowLatency = Boolean(input.failOnSlowLatency);
  const checkType = input.checkType ?? 'HTTP';
  const heartbeatToken =
    checkType === 'HEARTBEAT'
      ? monitor.heartbeatToken || `hb_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`
      : monitor.heartbeatToken ?? '';
  const heartbeatGraceSeconds = Math.max(
    0,
    Math.min(86400, Math.round(input.heartbeatGraceSeconds ?? monitor.heartbeatGraceSeconds ?? 60)),
  );
  const cleanGroup = (input.componentGroup ?? '').trim().slice(0, 60);
  const cleanChannels = (input.alertChannelIds ?? []).slice(0, 20);
  const nextUrl = input.url.trim().slice(0, 500);
  const urlChanged = nextUrl !== monitor.url;
  const resetSslFields = urlChanged
    ? {
        sslDaysRemaining: -1,
        sslIssuer: '',
        sslValidTo: '',
        sslError: '',
      }
    : {};
  const cleanBody = input.method === 'POST' ? (input.requestBody ?? '').slice(0, 4096) : '';
  const statusMax = Math.max(input.expectedStatus, Math.min(599, input.expectedStatusMax ?? input.expectedStatus));
  const failureThreshold = Math.max(1, Math.min(10, Math.round(input.failureThreshold ?? 2)));
  const latencyThresholdMs = Math.max(0, Math.min(60000, Math.round(input.latencyThresholdMs ?? 0)));
  const sslAlertDays = Math.max(0, Math.min(180, Math.round(input.sslAlertDays ?? 14)));
  try {
    const updated: Monitor = {
      ...monitor,
      ...input,
      url: nextUrl,
      checkType,
      expectedStatusMax: statusMax,
      requestBody: cleanBody,
      failureThreshold,
      latencyThresholdMs,
      sslAlertDays,
      customHeaders: cleanHeaders,
      expectedKeyword: cleanKeyword,
      expectedJsonPath: cleanJsonPath,
      expectedJsonValue: cleanJsonValue,
      failOnSlowLatency,
      ...(checkType === 'HEARTBEAT' ? { heartbeatToken, heartbeatGraceSeconds } : {}),
      tags: cleanTags,
      componentGroup: cleanGroup,
      alertChannelIds: cleanChannels,
      ...resetSslFields,
    };
    const writer = new BatchWriter();
    writer.update(doc(db, 'monitors', monitor.id), {
      name: input.name.trim().slice(0, 80),
      url: nextUrl,
      checkType,
      method: input.method,
      intervalSeconds: input.intervalSeconds,
      expectedStatus: input.expectedStatus,
      expectedStatusMax: statusMax,
      timeoutMs: input.timeoutMs,
      customHeaders: cleanHeaders,
      requestBody: cleanBody,
      expectedKeyword: cleanKeyword,
      expectedJsonPath: cleanJsonPath,
      expectedJsonValue: cleanJsonValue,
      failOnSlowLatency,
      ...(checkType === 'HEARTBEAT' ? { heartbeatToken, heartbeatGraceSeconds } : {}),
      failureThreshold,
      latencyThresholdMs,
      sslAlertDays,
      tags: cleanTags,
      componentGroup: cleanGroup,
      alertChannelIds: cleanChannels,
      isPublic: input.isPublic,
      ...resetSslFields,
      updatedAt: serverTimestamp(),
    });
    const pubRef = doc(db, 'publicStatusPages', profile.statusSlug, 'monitors', monitor.id);
    if (input.isPublic) {
      writer.set(pubRef, buildPublicMonitorPayload(profile.uid, updated));
    } else {
      writer.delete(pubRef);
    }
    await writer.flush();

    const nextList = allMonitors.length
      ? allMonitors.map((m) => (m.id === monitor.id ? updated : m))
      : [updated];
    await syncPublicOverallStatus(profile, nextList, maintenanceWindows);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleMonitorPause(
  profile: UserProfile,
  monitor: Monitor,
  allMonitors: Monitor[] = [],
  maintenanceWindows: MaintenanceWindow[] = [],
): Promise<void> {
  const nextPaused = !monitor.isPaused;
  const nextStatus = nextPaused
    ? 'PAUSED'
    : monitor.consecutiveFailures >= (monitor.failureThreshold ?? 2)
      ? 'DOWN'
      : monitor.lastCheckedAt === 0
        ? 'PENDING'
        : 'UP';
  try {
    const updated: Monitor = {
      ...monitor,
      isPaused: nextPaused,
      currentStatus: nextStatus,
    };
    const writer = new BatchWriter();
    writer.update(doc(db, 'monitors', monitor.id), {
      isPaused: nextPaused,
      currentStatus: nextStatus,
      updatedAt: serverTimestamp(),
    });
    if (monitor.isPublic) {
      writer.set(
        doc(db, 'publicStatusPages', profile.statusSlug, 'monitors', monitor.id),
        buildPublicMonitorPayload(profile.uid, updated),
      );
    }
    await writer.flush();

    const nextList = allMonitors.length
      ? allMonitors.map((m) => (m.id === monitor.id ? updated : m))
      : [updated];
    await syncPublicOverallStatus(profile, nextList, maintenanceWindows);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `monitors/${monitor.id}`);
  }
}

export async function setMonitorPausedState(
  profile: UserProfile,
  monitor: Monitor,
  paused: boolean,
  allMonitors: Monitor[] = [],
  maintenanceWindows: MaintenanceWindow[] = [],
): Promise<void> {
  if (monitor.isPaused === paused) return;
  await toggleMonitorPause(profile, monitor, allMonitors, maintenanceWindows);
}

export async function deleteMonitorById(
  profile: UserProfile,
  monitorId: string,
  allMonitors: Monitor[] = [],
  maintenanceWindows: MaintenanceWindow[] = [],
): Promise<void> {
  try {
    // Delete checks subcollection before deleting parent monitor so ownership rules stay satisfied
    for (;;) {
      const checksSnap = await getDocs(
        query(
          collection(db, 'monitors', monitorId, 'checks'),
          where('ownerId', '==', profile.uid),
          limit(200),
        ),
      );
      if (checksSnap.empty) break;
      const checkWriter = new BatchWriter();
      for (const checkDoc of checksSnap.docs) {
        checkWriter.delete(checkDoc.ref);
      }
      await checkWriter.flush();
      if (checksSnap.docs.length < 200) break;
    }
    const writer = new BatchWriter();
    writer.delete(doc(db, 'monitors', monitorId));
    writer.delete(doc(db, 'publicStatusPages', profile.statusSlug, 'monitors', monitorId));
    await writer.flush();
    await removeMonitorsFromWorker([monitorId]).catch(() => {});
    const remaining = allMonitors.filter((m) => m.id !== monitorId);
    await syncPublicOverallStatus(profile, remaining, maintenanceWindows);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `monitors/${monitorId}`);
  }
}

function sanitizeHeaders(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  let count = 0;
  for (const [rawKey, rawVal] of Object.entries(headers)) {
    if (count >= 10) break;
    if (!isValidHeaderName(rawKey)) continue;
    const k = rawKey.trim();
    const v = rawVal.replace(/[\r\n]/g, '').trim();
    out[k.slice(0, 80)] = v.slice(0, 300);
    count++;
  }
  return out;
}

export async function syncPublicMonitor(slug: string, monitor: Monitor): Promise<void> {
  const ownerId = auth.currentUser?.uid;
  if (!ownerId || !slug) return;
  const ref = doc(db, 'publicStatusPages', slug, 'monitors', monitor.id);
  await setDoc(ref, buildPublicMonitorPayload(ownerId, monitor));
}

export async function syncPublicOverallStatus(
  profile: UserProfile,
  allMonitors: Monitor[],
  maintenanceWindows: MaintenanceWindow[] = [],
): Promise<void> {
  const pubMonitors = allMonitors.filter((m) => m.isPublic);
  const overall = computeOverallStatus(pubMonitors, maintenanceWindows);
  const listedInShowcase = Boolean(profile.showInShowcase);
  if (
    lastOverallStatusCache &&
    lastOverallStatusCache.slug === profile.statusSlug &&
    lastOverallStatusCache.title === profile.statusTitle &&
    lastOverallStatusCache.overallStatus === overall &&
    lastOverallStatusCache.listedInShowcase === listedInShowcase
  ) {
    return;
  }
  const pageRef = doc(db, 'publicStatusPages', profile.statusSlug);
  try {
    await updateDoc(pageRef, {
      title: profile.statusTitle,
      overallStatus: overall,
      listedInShowcase,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    if (isNotFoundError(err)) {
      await setDoc(pageRef, {
        ownerId: profile.uid,
        slug: profile.statusSlug,
        title: profile.statusTitle,
        overallStatus: overall,
        listedInShowcase,
        updatedAt: serverTimestamp(),
      });
    } else {
      throw err;
    }
  }
  recordOverallStatusCache(profile.statusSlug, profile.statusTitle, overall, listedInShowcase);
}

function sanitizePublicUpdates(updates?: IncidentUpdate[]): IncidentUpdate[] {
  return (updates ?? []).slice(-30).map((u) => ({
    id: u.id,
    status: u.status,
    message: u.message.slice(0, 500),
    author: 'Status Team',
    createdAt: u.createdAt,
  }));
}

export async function createMaintenanceWindow(
  profile: UserProfile,
  input: {
    title: string;
    description: string;
    monitorIds: string[];
    startsAt: number;
    endsAt: number;
    recurrence?: 'NONE' | 'WEEKLY' | 'MONTHLY';
    showOnStatusPage: boolean;
  },
  allMonitors: Monitor[] = [],
  existingWindows: MaintenanceWindow[] = [],
): Promise<MaintenanceWindow> {
  const id = generateId('mnt');
  const title = input.title.trim().slice(0, 100);
  const description = input.description.trim().slice(0, 500);
  if (!title) {
    throw new Error('Maintenance title is required.');
  }
  if (!Number.isFinite(input.startsAt) || !Number.isFinite(input.endsAt) || input.endsAt <= input.startsAt) {
    throw new Error('End time must be after start time.');
  }
  const data: Omit<MaintenanceWindow, 'id'> = {
    ownerId: profile.uid,
    title,
    description,
    monitorIds: input.monitorIds.slice(0, 50),
    startsAt: Math.round(input.startsAt),
    endsAt: Math.round(input.endsAt),
    recurrence: input.recurrence ?? 'NONE',
    showOnStatusPage: input.showOnStatusPage,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    const created: MaintenanceWindow = { id, ...data };
    const writer = new BatchWriter();
    writer.set(doc(db, 'maintenanceWindows', id), data);
    if (created.showOnStatusPage) {
      writer.set(
        doc(db, 'publicStatusPages', profile.statusSlug, 'maintenances', id),
        buildPublicMaintenancePayload(profile.uid, created),
      );
    }
    await writer.flush();
    await syncPublicOverallStatus(profile, allMonitors, [...existingWindows, created]);
    return created;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `maintenanceWindows/${id}`);
  }
}

export async function deleteMaintenanceWindow(
  profile: UserProfile,
  windowId: string,
  allMonitors: Monitor[] = [],
  existingWindows: MaintenanceWindow[] = [],
): Promise<void> {
  try {
    const writer = new BatchWriter();
    writer.delete(doc(db, 'maintenanceWindows', windowId));
    writer.delete(doc(db, 'publicStatusPages', profile.statusSlug, 'maintenances', windowId));
    await writer.flush();
    const remaining = existingWindows.filter((w) => w.id !== windowId);
    await syncPublicOverallStatus(profile, allMonitors, remaining);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `maintenanceWindows/${windowId}`);
  }
}

async function dispatchAlerts(
  profile: UserProfile,
  channels: AlertChannel[],
  incident: Incident,
  eventType: AlertEventType,
): Promise<void> {
  const title =
    eventType === 'OPENED'
      ? `DOWN: ${incident.monitorName}`
      : eventType === 'RESOLVED'
        ? `RESOLVED: ${incident.monitorName}`
        : `ACKNOWLEDGED: ${incident.monitorName}`;
  const body =
    eventType === 'OPENED'
      ? `${incident.rootCauseCode || 'Check failed'} — ${incident.rootCauseMessage}`.slice(0, 280)
      : eventType === 'RESOLVED'
        ? `Service recovered after ${incident.durationSeconds}s.`
        : `Acknowledged by ${incident.acknowledgedBy}.`;

  // 1. Mobile push notification (always records in-app preview + forwards to Expo API if valid token)
  let pushStatus: 'SENT' | 'FAILED' | 'PREVIEW' = 'PREVIEW';
  let pushHttp = 0;
  let pushAttempts = 1;
  let pushError = '';

  if (profile.expoPushToken) {
    try {
      const resp = await authFetch('/api/push', {
        method: 'POST',
        body: JSON.stringify({
          expoPushToken: profile.expoPushToken,
          title,
          body,
          incidentId: incident.id,
          monitorId: incident.monitorId,
        }),
      });
      if (resp.ok) {
        const result = (await resp.json()) as {
          deliveryStatus: 'SENT' | 'FAILED' | 'PREVIEW';
          httpStatus: number;
          attempts: number;
          errorMessage: string;
        };
        pushStatus = result.deliveryStatus;
        pushHttp = result.httpStatus;
        pushAttempts = result.attempts;
        pushError = result.errorMessage;
      } else {
        pushStatus = 'FAILED';
        pushHttp = resp.status;
        pushError = `Push server returned HTTP ${resp.status}.`;
      }
    } catch (err) {
      pushStatus = 'FAILED';
      pushError = err instanceof Error ? err.message : 'Push dispatch error';
    }
  }

  const pushDeliveryId = generateId('dlv');
  await setDoc(doc(db, 'alertDeliveries', pushDeliveryId), {
    ownerId: profile.uid,
    incidentId: incident.id,
    monitorId: incident.monitorId,
    monitorName: incident.monitorName.slice(0, 80),
    channelType: 'PUSH',
    eventType,
    destination: maskExpoPushToken(profile.expoPushToken || ''),
    title: title.slice(0, 120),
    body: body.slice(0, 300),
    deliveryStatus: pushStatus,
    httpStatus: pushHttp,
    attempts: Math.max(1, Math.min(5, pushAttempts)),
    errorMessage: pushError.slice(0, 300),
    isRead: false,
    createdAt: serverTimestamp(),
  });

  // 2. Enabled Slack / Discord / Generic webhook channels
  const activeChannels = channels.filter((c) => c.isEnabled);
  for (const ch of activeChannels) {
    let deliveryStatus: 'SENT' | 'FAILED' = 'FAILED';
    let httpStatus = 0;
    let attempts = 1;
    let errorMessage = '';
    try {
      const resp = await authFetch('/api/webhook', {
        method: 'POST',
        body: JSON.stringify({
          channelType: ch.channelType,
          webhookUrl: ch.webhookUrl,
          eventType,
          monitorName: incident.monitorName,
          monitorUrl: incident.monitorUrl,
          rootCauseCode: incident.rootCauseCode,
          rootCauseMessage: incident.rootCauseMessage,
          durationSeconds: incident.durationSeconds,
        }),
      });
      if (resp.ok) {
        const result = (await resp.json()) as {
          deliveryStatus: 'SENT' | 'FAILED';
          httpStatus: number;
          attempts: number;
          errorMessage: string;
        };
        deliveryStatus = result.deliveryStatus;
        httpStatus = result.httpStatus;
        attempts = result.attempts;
        errorMessage = result.errorMessage;
      } else {
        let serverErr = `Server returned HTTP ${resp.status}.`;
        try {
          const errBody = (await resp.json()) as { error?: string };
          if (errBody.error) serverErr = errBody.error;
        } catch {
          // non-JSON response
        }
        errorMessage = serverErr;
      }
    } catch (err) {
      errorMessage = err instanceof Error ? err.message : 'Webhook request failed';
    }

    const dlvWriter = new BatchWriter();
    dlvWriter.set(doc(db, 'alertDeliveries', generateId('dlv')), {
      ownerId: profile.uid,
      incidentId: incident.id,
      monitorId: incident.monitorId,
      monitorName: incident.monitorName.slice(0, 80),
      channelType: 'WEBHOOK',
      eventType,
      destination: ch.name.slice(0, 200),
      title: title.slice(0, 120),
      body: body.slice(0, 300),
      deliveryStatus,
      httpStatus,
      attempts: Math.max(1, Math.min(5, attempts)),
      errorMessage: errorMessage.slice(0, 300),
      isRead: true,
      channelId: ch.id,
      createdAt: serverTimestamp(),
    });
    const chSnap = await getDoc(doc(db, 'alertChannels', ch.id)).catch(() => null);
    if (chSnap?.exists()) {
      dlvWriter.update(doc(db, 'alertChannels', ch.id), {
        lastTriggeredAt: Date.now(),
        lastStatus: deliveryStatus === 'SENT' ? `HTTP ${httpStatus}` : 'FAILED',
        updatedAt: serverTimestamp(),
      });
    }
    await dlvWriter.flush().catch((err) => {
      console.error('Failed to persist webhook delivery log:', err);
    });
  }
}

function extractSslUpdateFields(probe: ProbeResponse): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  if (probe.sslDaysRemaining !== undefined) {
    out.sslDaysRemaining = Math.max(-1, Math.min(36500, Math.round(probe.sslDaysRemaining)));
  }
  if (probe.sslIssuer !== undefined) {
    out.sslIssuer = probe.sslIssuer.slice(0, 120);
  }
  if (probe.sslValidTo !== undefined) {
    out.sslValidTo = probe.sslValidTo.slice(0, 40);
  }
  if (probe.sslError !== undefined) {
    out.sslError = probe.sslError.slice(0, 200);
  }
  return out;
}

export async function runMonitorCheck(
  profile: UserProfile,
  monitor: Monitor,
  allMonitors: Monitor[],
  activeIncidents: Incident[],
  channels: AlertChannel[],
  simulatedFailure?: { code: string; message: string; statusCode?: number },
  maintenanceWindows: MaintenanceWindow[] = [],
): Promise<{
  probe: ProbeResponse;
  transition: 'NONE' | 'STRIKE_1' | 'INCIDENT_OPENED' | 'INCIDENT_RESOLVED' | 'MAINTENANCE';
  openedIncidentId?: string;
}> {
  let probe: ProbeResponse;

  if (simulatedFailure) {
    probe = {
      statusCode: simulatedFailure.statusCode ?? 502,
      responseTimeMs: 0,
      isUp: false,
      errorCode: simulatedFailure.code,
      errorMessage: simulatedFailure.message,
      checkedAt: Date.now(),
    };
  } else {
    const resp = await authFetch('/api/probe', {
      method: 'POST',
      body: JSON.stringify({
        url: monitor.url,
        checkType: monitor.checkType ?? 'HTTP',
        method: monitor.method,
        expectedStatus: monitor.expectedStatus,
        expectedStatusMax: monitor.expectedStatusMax,
        timeoutMs: monitor.timeoutMs,
        customHeaders: monitor.customHeaders,
        requestBody: monitor.requestBody ?? '',
        expectedKeyword: monitor.expectedKeyword ?? '',
        expectedJsonPath: monitor.expectedJsonPath ?? '',
        expectedJsonValue: monitor.expectedJsonValue ?? '',
        failOnSlowLatency: Boolean(monitor.failOnSlowLatency),
        latencyThresholdMs: monitor.latencyThresholdMs ?? 0,
      }),
    });
    if (!resp.ok) {
      let errMsg = `Probe service returned HTTP ${resp.status}.`;
      try {
        const errBody = (await resp.json()) as { error?: string };
        if (errBody.error) errMsg = errBody.error;
      } catch {
        // non-JSON response
      }
      throw new Error(errMsg);
    }
    probe = (await resp.json()) as ProbeResponse;
  }

  const inMaint = isMonitorInMaintenance(monitor.id, maintenanceWindows, probe.checkedAt);
  probe.inMaintenance = inMaint;

  const transition = inMaint
    ? {
        nextStatus: monitor.currentStatus,
        nextConsecutiveFailures: monitor.consecutiveFailures,
        shouldOpenIncident: false,
        shouldResolveIncident: false,
      }
    : evaluateAntiFlapping({
        previousStatus: monitor.currentStatus,
        previousConsecutiveFailures: monitor.consecutiveFailures,
        isUp: probe.isUp,
        isPaused: false,
        failureThreshold: monitor.failureThreshold ?? 2,
      });

  const nextDaily = appendDailyBucket(monitor.dailyHistory, probe.isUp, probe.responseTimeMs, probe.checkedAt);
  const nextLatencies = appendLatencyPoint(monitor.recentLatencies, {
    ts: probe.checkedAt,
    ms: probe.responseTimeMs,
    isUp: probe.isUp,
    code: probe.statusCode,
    err: (probe.errorCode || probe.errorMessage || '').slice(0, 80),
  });

  const sslFields = extractSslUpdateFields(probe);

  try {
    const formattedLastError = (
      probe.errorCode ? `${probe.errorCode}: ${probe.errorMessage}` : probe.errorMessage
    ).slice(0, 300);
    const updatedMonitor: Monitor = {
      ...monitor,
      currentStatus: transition.nextStatus,
      consecutiveFailures: transition.nextConsecutiveFailures,
      lastCheckedAt: probe.checkedAt,
      lastResponseMs: probe.responseTimeMs,
      lastStatusCode: probe.statusCode,
      lastError: formattedLastError,
      inMaintenance: inMaint,
      ...(probe.sslDaysRemaining !== undefined ? { sslDaysRemaining: probe.sslDaysRemaining } : {}),
      ...(probe.sslIssuer !== undefined ? { sslIssuer: probe.sslIssuer } : {}),
      ...(probe.sslValidTo !== undefined ? { sslValidTo: probe.sslValidTo } : {}),
      ...(probe.sslError !== undefined ? { sslError: probe.sslError } : {}),
      dailyHistory: nextDaily,
      recentLatencies: nextLatencies,
    };

    const writer = new BatchWriter();
    writer.update(doc(db, 'monitors', monitor.id), {
      currentStatus: transition.nextStatus,
      consecutiveFailures: transition.nextConsecutiveFailures,
      lastCheckedAt: probe.checkedAt,
      lastResponseMs: probe.responseTimeMs,
      lastStatusCode: probe.statusCode,
      lastError: formattedLastError,
      inMaintenance: inMaint,
      ...sslFields,
      dailyHistory: nextDaily,
      recentLatencies: nextLatencies,
      updatedAt: serverTimestamp(),
    });
    writer.set(doc(db, 'monitors', monitor.id, 'checks', generateId('chk')), {
      ownerId: profile.uid,
      monitorId: monitor.id,
      statusCode: probe.statusCode,
      responseTimeMs: probe.responseTimeMs,
      isUp: probe.isUp,
      errorMessage: (inMaint ? `[Maintenance] ${probe.errorCode || probe.errorMessage}` : probe.errorCode || probe.errorMessage).slice(0, 300),
      checkedAt: serverTimestamp(),
    });
    if (monitor.isPublic) {
      writer.set(
        doc(db, 'publicStatusPages', profile.statusSlug, 'monitors', monitor.id),
        buildPublicMonitorPayload(profile.uid, updatedMonitor),
      );
    }

    const updatedAll = allMonitors.map((m) => (m.id === monitor.id ? updatedMonitor : m));
    const routedChannels = selectAlertChannelsForMonitor(monitor, channels);

    if (!inMaint && transition.shouldOpenIncident) {
      const existingOpen = activeIncidents.find(
        (i) => i.monitorId === monitor.id && i.status !== 'RESOLVED',
      );
      if (existingOpen) {
        await writer.flush();
        await syncPublicOverallStatus(profile, updatedAll, maintenanceWindows);
        return { probe, transition: 'NONE', openedIncidentId: existingOpen.id };
      }
      const incidentId = generateId('inc');
      const newIncident: Omit<Incident, 'id'> = {
        ownerId: profile.uid,
        monitorId: monitor.id,
        monitorName: monitor.name.slice(0, 80),
        monitorUrl: monitor.url.slice(0, 500),
        status: 'OPEN',
        rootCauseCode: (probe.errorCode || `HTTP ${probe.statusCode}`).slice(0, 64),
        rootCauseMessage: (probe.errorMessage || `Endpoint failed ${monitor.failureThreshold ?? 2} consecutive health checks.`).slice(0, 300),
        startedAt: probe.checkedAt,
        acknowledgedAt: 0,
        acknowledgedBy: '',
        resolvedAt: 0,
        durationSeconds: 0,
        updates: [],
        postmortem: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      const fullIncident: Incident = { id: incidentId, ...newIncident };
      writer.set(doc(db, 'incidents', incidentId), newIncident);
      if (monitor.isPublic) {
        queuePublicIncidentWrite(
          writer,
          doc(db, 'publicStatusPages', profile.statusSlug, 'incidents', incidentId),
          profile.uid,
          fullIncident,
          null,
        );
      }
      await writer.flush();
      await syncPublicOverallStatus(profile, updatedAll, maintenanceWindows);
      try {
        await dispatchAlerts(profile, routedChannels, fullIncident, 'OPENED');
      } catch (alertErr) {
        console.error('Alert dispatch error after incident open:', alertErr);
      }
      return { probe, transition: 'INCIDENT_OPENED', openedIncidentId: incidentId };
    }

    if (!inMaint && transition.shouldResolveIncident) {
      const openForMonitor = activeIncidents.filter(
        (i) => i.monitorId === monitor.id && i.status !== 'RESOLVED',
      );
      const resolvedIncidents: Incident[] = [];
      for (const inc of openForMonitor) {
        const duration = Math.max(1, Math.round((probe.checkedAt - inc.startedAt) / 1000));
        writer.update(doc(db, 'incidents', inc.id), {
          status: 'RESOLVED',
          resolvedAt: probe.checkedAt,
          durationSeconds: duration,
          updatedAt: serverTimestamp(),
        });
        const resolvedIncident: Incident = {
          ...inc,
          status: 'RESOLVED',
          resolvedAt: probe.checkedAt,
          durationSeconds: duration,
        };
        resolvedIncidents.push(resolvedIncident);
        if (monitor.isPublic) {
          const pubRef = doc(db, 'publicStatusPages', profile.statusSlug, 'incidents', inc.id);
          const pubSnap = await getDoc(pubRef);
          queuePublicIncidentWrite(
            writer,
            pubRef,
            profile.uid,
            resolvedIncident,
            pubSnap.exists() ? String(pubSnap.data().status ?? '') : null,
          );
        }
      }
      await writer.flush();
      await syncPublicOverallStatus(profile, updatedAll, maintenanceWindows);
      for (const resolvedIncident of resolvedIncidents) {
        try {
          await dispatchAlerts(profile, routedChannels, resolvedIncident, 'RESOLVED');
        } catch (alertErr) {
          console.error('Alert dispatch error after incident resolve:', alertErr);
        }
      }
      return { probe, transition: 'INCIDENT_RESOLVED' };
    }

    await writer.flush();
    await syncPublicOverallStatus(profile, updatedAll, maintenanceWindows);

    if (inMaint) {
      return { probe, transition: 'MAINTENANCE' };
    }
    if (!probe.isUp && transition.nextConsecutiveFailures === 1) {
      return { probe, transition: 'STRIKE_1' };
    }
    return { probe, transition: 'NONE' };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `monitors/${monitor.id}`);
  }
}

export async function acknowledgeIncident(
  profile: UserProfile,
  incident: Incident,
  isPublicMonitor: boolean,
): Promise<void> {
  if (incident.status === 'RESOLVED') return;
  const nowMs = Date.now();
  const ackBy = (profile.email || profile.displayName || 'On-call Engineer').slice(0, 120);
  try {
    const writer = new BatchWriter();
    writer.update(doc(db, 'incidents', incident.id), {
      status: 'ACKNOWLEDGED',
      acknowledgedAt: nowMs,
      acknowledgedBy: ackBy,
      updatedAt: serverTimestamp(),
    });
    if (isPublicMonitor) {
      const pubRef = doc(db, 'publicStatusPages', profile.statusSlug, 'incidents', incident.id);
      const pubSnap = await getDoc(pubRef);
      queuePublicIncidentWrite(
        writer,
        pubRef,
        profile.uid,
        {
          ...incident,
          status: 'ACKNOWLEDGED',
          acknowledgedAt: nowMs,
          acknowledgedBy: ackBy,
        },
        pubSnap.exists() ? String(pubSnap.data().status ?? '') : null,
      );
    }
    await writer.flush();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `incidents/${incident.id}`);
  }
}

export async function addIncidentUpdate(
  profile: UserProfile,
  incident: Incident,
  status: IncidentUpdateStatus,
  message: string,
  isPublicMonitor: boolean,
): Promise<void> {
  const cleanMessage = message.trim().slice(0, 500);
  if (!cleanMessage) throw new Error('Update message cannot be empty.');
  const newEntry: IncidentUpdate = {
    id: generateId('upd'),
    status,
    message: cleanMessage,
    author: (profile.displayName || 'Status Team').slice(0, 80),
    createdAt: Date.now(),
  };
  const nextUpdates = [...(incident.updates ?? []), newEntry].slice(-30);
  try {
    const writer = new BatchWriter();
    writer.update(doc(db, 'incidents', incident.id), {
      updates: nextUpdates,
      updatedAt: serverTimestamp(),
    });
    if (isPublicMonitor) {
      const pubRef = doc(db, 'publicStatusPages', profile.statusSlug, 'incidents', incident.id);
      const pubSnap = await getDoc(pubRef);
      queuePublicIncidentWrite(
        writer,
        pubRef,
        profile.uid,
        { ...incident, updates: nextUpdates },
        pubSnap.exists() ? String(pubSnap.data().status ?? '') : null,
      );
    }
    await writer.flush();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `incidents/${incident.id}`);
  }
}

export async function saveIncidentPostmortem(
  profile: UserProfile,
  incident: Incident,
  postmortem: string,
  isPublicMonitor: boolean,
): Promise<void> {
  const cleanPostmortem = postmortem.trim().slice(0, 2000);
  try {
    const writer = new BatchWriter();
    writer.update(doc(db, 'incidents', incident.id), {
      postmortem: cleanPostmortem,
      updatedAt: serverTimestamp(),
    });
    if (isPublicMonitor) {
      const pubRef = doc(db, 'publicStatusPages', profile.statusSlug, 'incidents', incident.id);
      const pubSnap = await getDoc(pubRef);
      queuePublicIncidentWrite(
        writer,
        pubRef,
        profile.uid,
        { ...incident, postmortem: cleanPostmortem },
        pubSnap.exists() ? String(pubSnap.data().status ?? '') : null,
      );
    }
    await writer.flush();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `incidents/${incident.id}`);
  }
}

// ── Server-Side Background Worker Sync & Reconciliation ──────────────────────
export async function syncServerWorker(
  profile: UserProfile,
  monitors: Monitor[],
  channels: AlertChannel[],
  maintenanceWindows: MaintenanceWindow[],
  apiKeys: ApiKeyRecord[] = [],
  incidents: Incident[] = [],
): Promise<{ activeMonitors: number; pendingEvents: number; lastTickAt: number } | null> {
  try {
    const resp = await authFetch('/api/scheduler/sync', {
      method: 'POST',
      body: JSON.stringify({
        expoPushToken: profile.expoPushToken || '',
        statusTitle: profile.statusTitle || '',
        statusSlug: profile.statusSlug || '',
        alertPolicy: profile.alertPolicy,
        monitors: monitors.map((m) => ({
          id: m.id,
          name: m.name,
          url: m.url,
          checkType: m.checkType ?? 'HTTP',
          method: m.method,
          intervalSeconds: m.intervalSeconds,
          expectedStatus: m.expectedStatus,
          expectedStatusMax: m.expectedStatusMax,
          timeoutMs: m.timeoutMs,
          customHeaders: m.customHeaders ?? {},
          requestBody: m.requestBody ?? '',
          expectedKeyword: m.expectedKeyword ?? '',
          expectedJsonPath: m.expectedJsonPath ?? '',
          expectedJsonValue: m.expectedJsonValue ?? '',
          failOnSlowLatency: Boolean(m.failOnSlowLatency),
          latencyThresholdMs: m.latencyThresholdMs ?? 0,
          heartbeatToken: m.heartbeatToken ?? '',
          heartbeatGraceSeconds: m.heartbeatGraceSeconds ?? 60,
          lastHeartbeatAt: m.lastHeartbeatAt ?? 0,
          failureThreshold: m.failureThreshold ?? 2,
          alertChannelIds: m.alertChannelIds ?? [],
          isPaused: m.isPaused,
          currentStatus: m.currentStatus,
          consecutiveFailures: m.consecutiveFailures,
          lastCheckedAt: m.lastCheckedAt,
          lastResponseMs: m.lastResponseMs ?? 0,
          lastStatusCode: m.lastStatusCode ?? 0,
          lastError: (m.lastError ?? '').slice(0, 300),
          isPublic: m.isPublic,
        })),
        channels: channels.map((c) => ({
          id: c.id,
          name: c.name,
          channelType: c.channelType,
          webhookUrl: c.webhookUrl,
          isEnabled: c.isEnabled,
        })),
        maintenanceWindows: maintenanceWindows.map((w) => ({
          id: w.id,
          monitorIds: w.monitorIds,
          startsAt: w.startsAt,
          endsAt: w.endsAt,
          recurrence: w.recurrence ?? 'NONE',
        })),
        apiKeys: apiKeys.slice(0, 30).map((k) => ({
          id: k.id,
          label: k.label,
          prefix: k.prefix,
          keyHash: k.keyHash,
          lastUsedAt: k.lastUsedAt ?? 0,
        })),
        incidents: incidents.slice(0, 100).map((i) => ({
          id: i.id,
          monitorId: i.monitorId,
          monitorName: i.monitorName,
          monitorUrl: i.monitorUrl,
          status: i.status,
          rootCauseCode: i.rootCauseCode ?? '',
          rootCauseMessage: (i.rootCauseMessage ?? '').slice(0, 300),
          startedAt: i.startedAt,
          acknowledgedAt: i.acknowledgedAt ?? 0,
          resolvedAt: i.resolvedAt ?? 0,
          durationSeconds: i.durationSeconds ?? 0,
        })),
      }),
    });
    if (!resp.ok) return null;
    return (await resp.json()) as {
      activeMonitors: number;
      pendingEvents: number;
      lastTickAt: number;
    };
  } catch {
    return null;
  }
}

export async function drainServerWorkerResults(): Promise<{
  events: WorkerEvent[];
  apiKeyUsage?: Record<string, number>;
  activeMonitors: number;
  lastTickAt: number;
} | null> {
  try {
    const resp = await authFetch('/api/scheduler/results');
    if (!resp.ok) return null;
    return (await resp.json()) as {
      events: WorkerEvent[];
      apiKeyUsage?: Record<string, number>;
      activeMonitors: number;
      lastTickAt: number;
    };
  } catch {
    return null;
  }
}

export async function persistApiKeyUsage(
  apiKeyUsage: Record<string, number> | undefined,
  existingKeys: ApiKeyRecord[],
): Promise<void> {
  if (!apiKeyUsage) return;
  const entries = Object.entries(apiKeyUsage);
  if (entries.length === 0) return;
  const keyMap = new Map(existingKeys.map((k) => [k.id, k]));
  const writer = new BatchWriter();
  let count = 0;
  for (const [keyId, ts] of entries) {
    const key = keyMap.get(keyId);
    if (!key || !Number.isFinite(ts) || ts <= (key.lastUsedAt ?? 0)) continue;
    writer.update(doc(db, 'apiKeys', keyId), { lastUsedAt: Math.round(ts) });
    count++;
  }
  if (count > 0) {
    await writer.flush().catch(() => {});
  }
}

async function removeMonitorsFromWorker(monitorIds: string[]): Promise<void> {
  if (monitorIds.length === 0) return;
  await authFetch('/api/scheduler/remove', {
    method: 'POST',
    body: JSON.stringify({ monitorIds }),
  });
}

export async function reconcileWorkerEvents(
  profile: UserProfile,
  events: WorkerEvent[],
  currentMonitors: Monitor[],
  currentIncidents: Incident[],
  maintenanceWindows: MaintenanceWindow[],
): Promise<number> {
  if (events.length === 0) return 0;
  let processed = 0;
  const monMap = new Map(currentMonitors.map((m) => [m.id, { ...m }]));
  const incList = [...currentIncidents];

  const writer = new BatchWriter();
  const channelExistsCache = new Map<string, boolean>();
  for (const ev of events) {
    const mon = monMap.get(ev.monitorId);
    if (!mon) continue;
    const probe = ev.probe;

    if (ev.transition === 'ESCALATION') {
      // Escalation events only record outbound escalation deliveries without rewriting check telemetry
      for (const dlv of ev.deliveries) {
        writer.set(doc(db, 'alertDeliveries', generateId('dlv')), {
          ownerId: profile.uid,
          incidentId: ev.incidentId ?? '',
          monitorId: mon.id,
          monitorName: mon.name.slice(0, 80),
          channelType: dlv.channelType,
          eventType: dlv.eventType,
          destination: dlv.destination.slice(0, 200),
          title: dlv.title.slice(0, 120),
          body: dlv.body.slice(0, 300),
          deliveryStatus: dlv.deliveryStatus,
          httpStatus: dlv.httpStatus,
          attempts: Math.max(1, Math.min(5, dlv.attempts)),
          errorMessage: (dlv.errorMessage || '').slice(0, 300),
          isRead: dlv.channelType !== 'PUSH',
          ...(dlv.channelId ? { channelId: dlv.channelId } : {}),
          createdAt: serverTimestamp(),
        });
      }
      processed++;
      continue;
    }

    // Skip stale worker events that predate a fresher foreground check
    if (mon.lastCheckedAt > 0 && probe.checkedAt < mon.lastCheckedAt) continue;
    const inMaint = Boolean(probe.inMaintenance);
    const nextDaily = appendDailyBucket(mon.dailyHistory, probe.isUp, probe.responseTimeMs, probe.checkedAt);
    const nextLatencies = appendLatencyPoint(mon.recentLatencies, {
      ts: probe.checkedAt,
      ms: probe.responseTimeMs,
      isUp: probe.isUp,
      code: probe.statusCode,
      err: (probe.errorCode || probe.errorMessage || '').slice(0, 80),
    });
    const sslFields = extractSslUpdateFields(probe);

    const formattedLastError = (
      probe.errorCode ? `${probe.errorCode}: ${probe.errorMessage}` : probe.errorMessage
    ).slice(0, 300);
    const heartbeatUpdate =
      ev.lastHeartbeatAt && ev.lastHeartbeatAt > 0 ? { lastHeartbeatAt: ev.lastHeartbeatAt } : {};
    writer.update(doc(db, 'monitors', mon.id), {
      currentStatus: ev.nextStatus,
      consecutiveFailures: ev.nextConsecutiveFailures,
      lastCheckedAt: probe.checkedAt,
      lastResponseMs: probe.responseTimeMs,
      lastStatusCode: probe.statusCode,
      lastError: formattedLastError,
      inMaintenance: inMaint,
      ...heartbeatUpdate,
      ...sslFields,
      dailyHistory: nextDaily,
      recentLatencies: nextLatencies,
      updatedAt: serverTimestamp(),
    });

    writer.set(doc(db, 'monitors', mon.id, 'checks', generateId('chk')), {
      ownerId: profile.uid,
      monitorId: mon.id,
      statusCode: probe.statusCode,
      responseTimeMs: probe.responseTimeMs,
      isUp: probe.isUp,
      errorMessage: (inMaint ? `[Maintenance] ${probe.errorCode || probe.errorMessage}` : probe.errorCode || probe.errorMessage).slice(0, 300),
      checkedAt: serverTimestamp(),
    });

    const updatedMon: Monitor = {
      ...mon,
      currentStatus: ev.nextStatus,
      consecutiveFailures: ev.nextConsecutiveFailures,
      lastCheckedAt: probe.checkedAt,
      lastResponseMs: probe.responseTimeMs,
      lastStatusCode: probe.statusCode,
      lastError: formattedLastError,
      inMaintenance: inMaint,
      ...(probe.sslDaysRemaining !== undefined ? { sslDaysRemaining: probe.sslDaysRemaining } : {}),
      ...(probe.sslIssuer !== undefined ? { sslIssuer: probe.sslIssuer } : {}),
      ...(probe.sslValidTo !== undefined ? { sslValidTo: probe.sslValidTo } : {}),
      ...(probe.sslError !== undefined ? { sslError: probe.sslError } : {}),
      dailyHistory: nextDaily,
      recentLatencies: nextLatencies,
    };
    monMap.set(mon.id, updatedMon);

    if (mon.isPublic) {
      writer.set(
        doc(db, 'publicStatusPages', profile.statusSlug, 'monitors', mon.id),
        buildPublicMonitorPayload(profile.uid, updatedMon),
      );
    }

    let linkedIncidentId = '';
    if (ev.transition === 'INCIDENT_OPENED') {
      const existingOpen = incList.find((i) => i.monitorId === mon.id && i.status !== 'RESOLVED');
      if (existingOpen) {
        linkedIncidentId = existingOpen.id;
      } else {
        const incidentId = generateId('inc');
        linkedIncidentId = incidentId;
        const newInc: Omit<Incident, 'id'> = {
          ownerId: profile.uid,
          monitorId: mon.id,
          monitorName: mon.name.slice(0, 80),
          monitorUrl: mon.url.slice(0, 500),
          status: 'OPEN',
          rootCauseCode: (probe.errorCode || `HTTP ${probe.statusCode}`).slice(0, 64),
          rootCauseMessage: (probe.errorMessage || `Endpoint failed ${mon.failureThreshold ?? 2} consecutive health checks.`).slice(0, 300),
          startedAt: probe.checkedAt,
          acknowledgedAt: 0,
          acknowledgedBy: '',
          resolvedAt: 0,
          durationSeconds: 0,
          updates: [],
          postmortem: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        writer.set(doc(db, 'incidents', incidentId), newInc);
        const fullInc: Incident = { id: incidentId, ...newInc };
        incList.push(fullInc);
        if (mon.isPublic) {
          queuePublicIncidentWrite(
            writer,
            doc(db, 'publicStatusPages', profile.statusSlug, 'incidents', incidentId),
            profile.uid,
            fullInc,
            null,
          );
        }
      }
    } else if (ev.transition === 'INCIDENT_RESOLVED') {
      const openForMon = incList.filter((i) => i.monitorId === mon.id && i.status !== 'RESOLVED');
      for (const inc of openForMon) {
        linkedIncidentId = inc.id;
        const duration = Math.max(1, Math.round((probe.checkedAt - inc.startedAt) / 1000));
        writer.update(doc(db, 'incidents', inc.id), {
          status: 'RESOLVED',
          resolvedAt: probe.checkedAt,
          durationSeconds: duration,
          updatedAt: serverTimestamp(),
        });
        inc.status = 'RESOLVED';
        inc.resolvedAt = probe.checkedAt;
        inc.durationSeconds = duration;
        if (mon.isPublic) {
          const pubRef = doc(db, 'publicStatusPages', profile.statusSlug, 'incidents', inc.id);
          const pubSnap = await getDoc(pubRef).catch(() => null);
          queuePublicIncidentWrite(
            writer,
            pubRef,
            profile.uid,
            inc,
            pubSnap?.exists() ? String(pubSnap.data().status ?? '') : null,
          );
        }
      }
    }

    for (const dlv of ev.deliveries) {
      writer.set(doc(db, 'alertDeliveries', generateId('dlv')), {
        ownerId: profile.uid,
        incidentId: linkedIncidentId,
        monitorId: mon.id,
        monitorName: mon.name.slice(0, 80),
        channelType: dlv.channelType,
        eventType: dlv.eventType,
        destination: dlv.destination.slice(0, 200),
        title: dlv.title.slice(0, 120),
        body: dlv.body.slice(0, 300),
        deliveryStatus: dlv.deliveryStatus,
        httpStatus: dlv.httpStatus,
        attempts: Math.max(1, Math.min(5, dlv.attempts)),
        errorMessage: (dlv.errorMessage || '').slice(0, 300),
        isRead: dlv.channelType !== 'PUSH',
        ...(dlv.channelId ? { channelId: dlv.channelId } : {}),
        createdAt: serverTimestamp(),
      });
      if (dlv.channelId) {
        let chExists = channelExistsCache.get(dlv.channelId);
        if (chExists === undefined) {
          const chSnap = await getDoc(doc(db, 'alertChannels', dlv.channelId)).catch(() => null);
          chExists = Boolean(chSnap?.exists());
          channelExistsCache.set(dlv.channelId, chExists);
        }
        if (chExists) {
          writer.update(doc(db, 'alertChannels', dlv.channelId), {
            lastTriggeredAt: probe.checkedAt,
            lastStatus: dlv.deliveryStatus === 'SENT' ? `HTTP ${dlv.httpStatus}` : 'FAILED',
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    processed++;
  }

  if (processed > 0) {
    await writer.flush().catch((err) => {
      console.error('Failed to commit reconciled worker batch:', err);
    });
    await syncPublicOverallStatus(profile, Array.from(monMap.values()), maintenanceWindows).catch((err) => {
      console.error('Failed to sync overall status after reconciliation:', err);
    });
  }
  return processed;
}

export async function markDeliveryRead(deliveryId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'alertDeliveries', deliveryId), { isRead: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `alertDeliveries/${deliveryId}`);
  }
}

export async function createAlertChannel(
  profile: UserProfile,
  input: { name: string; channelType: ChannelType; webhookUrl: string; isEnabled: boolean },
): Promise<void> {
  const id = generateId('chn');
  try {
    await setDoc(doc(db, 'alertChannels', id), {
      ownerId: profile.uid,
      name: input.name.trim().slice(0, 80),
      channelType: input.channelType,
      webhookUrl: input.webhookUrl.trim().slice(0, 500),
      isEnabled: input.isEnabled,
      lastTriggeredAt: 0,
      lastStatus: 'READY',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `alertChannels/${id}`);
  }
}

export async function toggleAlertChannel(channel: AlertChannel): Promise<void> {
  try {
    await updateDoc(doc(db, 'alertChannels', channel.id), {
      isEnabled: !channel.isEnabled,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `alertChannels/${channel.id}`);
  }
}

export async function deleteAlertChannel(
  channelId: string,
  monitors: Monitor[] = [],
): Promise<void> {
  try {
    const writer = new BatchWriter();
    writer.delete(doc(db, 'alertChannels', channelId));
    // Remove deleted channel ID from any monitor's routing list atomically
    for (const mon of monitors) {
      if ((mon.alertChannelIds ?? []).includes(channelId)) {
        const nextIds = (mon.alertChannelIds ?? []).filter((id) => id !== channelId);
        writer.update(doc(db, 'monitors', mon.id), {
          alertChannelIds: nextIds,
          updatedAt: serverTimestamp(),
        });
      }
    }
    await writer.flush();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `alertChannels/${channelId}`);
  }
}

export async function sendTestWebhook(profile: UserProfile, channel: AlertChannel): Promise<{ ok: boolean; status: string; error: string }> {
  const resp = await authFetch('/api/webhook', {
    method: 'POST',
    body: JSON.stringify({
      channelType: channel.channelType,
      webhookUrl: channel.webhookUrl,
      eventType: 'TEST',
      monitorName: 'ExoNox Test Probe',
      monitorUrl: 'https://api.github.com',
      rootCauseCode: 'TEST',
      rootCauseMessage: 'Verification message from ExoNox.',
      durationSeconds: 0,
    }),
  });
  if (!resp.ok) {
    let errText = `Server returned HTTP ${resp.status}.`;
    try {
      const body = (await resp.json()) as { error?: string };
      if (body.error) errText = body.error;
    } catch {
      // non-JSON response
    }
    return { ok: false, status: 'FAILED', error: errText };
  }
  const result = (await resp.json()) as {
    deliveryStatus: 'SENT' | 'FAILED';
    httpStatus: number;
    attempts: number;
    errorMessage: string;
  };
  const writer = new BatchWriter();
  writer.set(doc(db, 'alertDeliveries', generateId('dlv')), {
    ownerId: profile.uid,
    incidentId: '',
    monitorId: '',
    monitorName: 'ExoNox Test',
    channelType: 'WEBHOOK',
    eventType: 'TEST',
    destination: channel.name.slice(0, 200),
    title: 'Webhook Verification',
    body: result.deliveryStatus === 'SENT' ? `Delivered HTTP ${result.httpStatus}` : result.errorMessage || 'Failed',
    deliveryStatus: result.deliveryStatus,
    httpStatus: result.httpStatus,
    attempts: Math.max(1, Math.min(5, result.attempts)),
    errorMessage: (result.errorMessage || '').slice(0, 300),
    isRead: true,
    channelId: channel.id,
    createdAt: serverTimestamp(),
  });
  const chSnap = await getDoc(doc(db, 'alertChannels', channel.id)).catch(() => null);
  if (chSnap?.exists()) {
    writer.update(doc(db, 'alertChannels', channel.id), {
      lastTriggeredAt: Date.now(),
      lastStatus: result.deliveryStatus === 'SENT' ? `HTTP ${result.httpStatus}` : 'FAILED',
      updatedAt: serverTimestamp(),
    });
  }
  await writer.flush();
  return {
    ok: result.deliveryStatus === 'SENT',
    status: result.deliveryStatus === 'SENT' ? `HTTP ${result.httpStatus}` : 'FAILED',
    error: result.errorMessage,
  };
}

export async function fetchShowcasePages(): Promise<PublicStatusPage[]> {
  try {
    const q = query(
      collection(db, 'publicStatusPages'),
      where('listedInShowcase', '==', true),
      orderBy('title', 'asc'),
      limit(24),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PublicStatusPage);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'publicStatusPages');
  }
}

export async function fetchPublicStatusPage(slug: string): Promise<{
  page: PublicStatusPage | null;
  monitors: PublicMonitorSummary[];
  incidents: PublicIncidentSummary[];
  maintenances: PublicMaintenanceSummary[];
}> {
  const clean = slugify(slug);
  if (!clean || clean.length < 3) {
    return { page: null, monitors: [], incidents: [], maintenances: [] };
  }
  try {
    const pageSnap = await getDoc(doc(db, 'publicStatusPages', clean));
    if (!pageSnap.exists()) {
      return { page: null, monitors: [], incidents: [], maintenances: [] };
    }
    const page = pageSnap.data() as PublicStatusPage;
    const [monSnap, incSnap, mntSnap] = await Promise.all([
      getDocs(query(collection(db, 'publicStatusPages', clean, 'monitors'), orderBy('name', 'asc'), limit(50))),
      getDocs(query(collection(db, 'publicStatusPages', clean, 'incidents'), orderBy('startedAt', 'desc'), limit(25))),
      getDocs(query(collection(db, 'publicStatusPages', clean, 'maintenances'), orderBy('startsAt', 'desc'), limit(20))),
    ]);
    const monitors = monSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PublicMonitorSummary, 'id'>) }));
    const incidents = incSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PublicIncidentSummary, 'id'>) }));
    const maintenances = mntSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PublicMaintenanceSummary, 'id'>) }));
    return { page, monitors, incidents, maintenances };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `publicStatusPages/${clean}`);
  }
}

export async function loadSampleMonitors(
  profile: UserProfile,
  existingMonitors: Monitor[] = [],
  maintenanceWindows: MaintenanceWindow[] = [],
): Promise<void> {
  const now = Date.now();
  const samples = [
    {
      name: 'GitHub REST API',
      url: 'https://api.github.com',
      method: 'GET' as HttpMethod,
      intervalSeconds: 60 as CheckInterval,
      expectedStatus: 200,
      timeoutMs: 5000,
      isPublic: true,
      baseMs: 112,
      uptimeBias: 0.92,
      seed: 1,
    },
    {
      name: 'JSONPlaceholder Core',
      url: 'https://jsonplaceholder.typicode.com/todos/1',
      method: 'GET' as HttpMethod,
      intervalSeconds: 60 as CheckInterval,
      expectedStatus: 200,
      timeoutMs: 5000,
      isPublic: true,
      baseMs: 148,
      uptimeBias: 0.95,
      seed: 4,
    },
    {
      name: 'HTTPBin Health Endpoint',
      url: 'https://httpbin.org/status/200',
      method: 'GET' as HttpMethod,
      intervalSeconds: 300 as CheckInterval,
      expectedStatus: 200,
      timeoutMs: 8000,
      isPublic: true,
      baseMs: 286,
      uptimeBias: 0.84,
      seed: 8,
    },
  ];

  const createdMonitors: Monitor[] = [];
  const writer = new BatchWriter();
  for (const s of samples) {
    const id = generateId('mon');
    const dailyHistory = buildSampleDailyHistory(s.uptimeBias, s.baseMs, s.seed, now);
    const recentLatencies = buildSampleLatencies(s.baseMs, false, s.seed, now);
    const data: Omit<Monitor, 'id'> = {
      ownerId: profile.uid,
      name: s.name,
      url: s.url,
      method: s.method,
      intervalSeconds: s.intervalSeconds,
      expectedStatus: s.expectedStatus,
      timeoutMs: s.timeoutMs,
      customHeaders: {},
      expectedKeyword: '',
      tags: [],
      componentGroup: '',
      alertChannelIds: [],
      isPublic: s.isPublic,
      isPaused: false,
      currentStatus: 'UP',
      consecutiveFailures: 0,
      lastCheckedAt: now - 45_000,
      lastResponseMs: recentLatencies[recentLatencies.length - 1].ms,
      lastStatusCode: 200,
      lastError: '',
      inMaintenance: false,
      dailyHistory,
      recentLatencies,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const mon = { id, ...data };
    createdMonitors.push(mon);
    writer.set(doc(db, 'monitors', id), data);
    writer.set(
      doc(db, 'publicStatusPages', profile.statusSlug, 'monitors', id),
      buildPublicMonitorPayload(profile.uid, mon),
    );
  }
  await writer.flush();
  await syncPublicOverallStatus(profile, [...existingMonitors, ...createdMonitors], maintenanceWindows);
}
