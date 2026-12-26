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
  onSnapshot,
  serverTimestamp,
  type DocumentData,
  type QuerySnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { authFetch, db, handleFirestoreError, OperationType } from './firebase.ts';
import { BatchWriter, toTimestampMs, type FirestoreCursor, type PaginatedResult } from './firestore-helpers.ts';
import { clearPublicOverallStatusCache } from './pulsewatch-api.ts';
import {
  calculateLatencyPercentiles,
  calculateUptimePercentage,
  computeOverallStatus,
  normalizeTags,
} from './metrics.ts';
import type {
  AlertChannel,
  AlertDelivery,
  ApiKeyRecord,
  AuditLogEntry,
  ChannelType,
  Incident,
  IncidentUpdate,
  MaintenanceRecurrence,
  MaintenanceWindow,
  Monitor,
  StatusSubscriber,
  TeamRole,
  UserProfile,
  WorkspaceInvite,
  WorkspaceMember,
} from '../types/pulsewatch.ts';

function genId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// toTimestampMs lives in ./firestore-helpers.ts

// ── Audit Logs ──────────────────────────────────────────────────────────────
export async function logAuditEvent(
  profile: UserProfile,
  action: string,
  target: string,
  details = '',
): Promise<void> {
  const id = genId('aud');
  try {
    await setDoc(doc(db, 'auditLogs', id), {
      ownerId: profile.uid,
      actor: (profile.email || profile.displayName || 'Owner').slice(0, 120),
      action: action.slice(0, 64),
      target: target.slice(0, 120),
      details: details.slice(0, 300),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking audit logging
  }
}

const AUDIT_PAGE_SIZE = 50;

export function subscribeAuditLogs(
  ownerId: string,
  onData: (rows: AuditLogEntry[], cursor: FirestoreCursor, hasMore: boolean) => void,
  onError: (err: unknown) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'auditLogs'),
    where('ownerId', '==', ownerId),
    orderBy('createdAt', 'desc'),
    limit(AUDIT_PAGE_SIZE),
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLogEntry, 'id'>) }));
      const cursor = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
      onData(rows, cursor, snap.docs.length === AUDIT_PAGE_SIZE);
    },
    (err) => onError(err),
  );
}

export async function fetchMoreAuditLogs(
  ownerId: string,
  cursor: FirestoreCursor,
  pageSize = AUDIT_PAGE_SIZE,
): Promise<PaginatedResult<AuditLogEntry>> {
  if (!cursor) return { items: [], cursor: null, hasMore: false };
  try {
    const q = query(
      collection(db, 'auditLogs'),
      where('ownerId', '==', ownerId),
      orderBy('createdAt', 'desc'),
      startAfter(cursor),
      limit(pageSize),
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLogEntry, 'id'>) }));
    const nextCursor = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
    return { items, cursor: nextCursor, hasMore: snap.docs.length === pageSize };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'auditLogs');
  }
}

// ── Edit Alert Channels ─────────────────────────────────────────────────────
export async function updateAlertChannel(
  profile: UserProfile,
  channel: AlertChannel,
  input: { name: string; channelType: ChannelType; webhookUrl: string; isEnabled: boolean },
): Promise<void> {
  try {
    const endpointChanged =
      input.channelType !== channel.channelType ||
      input.webhookUrl.trim() !== channel.webhookUrl.trim();
    await updateDoc(doc(db, 'alertChannels', channel.id), {
      name: input.name.trim().slice(0, 80),
      channelType: input.channelType,
      webhookUrl: input.webhookUrl.trim().slice(0, 500),
      isEnabled: input.isEnabled,
      ...(endpointChanged ? { lastStatus: 'READY' } : {}),
      updatedAt: serverTimestamp(),
    });
    void logAuditEvent(profile, 'channel.updated', input.name.trim(), `Type: ${input.channelType}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `alertChannels/${channel.id}`);
  }
}

// ── Edit / End Maintenance Windows ──────────────────────────────────────────
export async function updateMaintenanceWindow(
  profile: UserProfile,
  windowItem: MaintenanceWindow,
  input: {
    title: string;
    description: string;
    monitorIds: string[];
    startsAt: number;
    endsAt: number;
    recurrence: MaintenanceRecurrence;
    showOnStatusPage: boolean;
  },
  allMonitors: Monitor[],
  allWindows: MaintenanceWindow[],
): Promise<void> {
  const title = input.title.trim().slice(0, 100);
  const description = input.description.trim().slice(0, 500);
  if (!title) throw new Error('Maintenance title is required.');
  if (!Number.isFinite(input.startsAt) || !Number.isFinite(input.endsAt) || input.endsAt <= input.startsAt) {
    throw new Error('End time must be after start time.');
  }
  try {
    const nextWindows = allWindows.map((w) =>
      w.id === windowItem.id
        ? { ...w, ...input, title, description, startsAt: Math.round(input.startsAt), endsAt: Math.round(input.endsAt) }
        : w,
    );
    const overall = computeOverallStatus(
      allMonitors.filter((m) => m.isPublic),
      nextWindows,
    );
    const writer = new BatchWriter();
    writer.update(doc(db, 'maintenanceWindows', windowItem.id), {
      title,
      description,
      monitorIds: input.monitorIds.slice(0, 50),
      startsAt: Math.round(input.startsAt),
      endsAt: Math.round(input.endsAt),
      recurrence: input.recurrence,
      showOnStatusPage: input.showOnStatusPage,
      updatedAt: serverTimestamp(),
    });
    const pubRef = doc(db, 'publicStatusPages', profile.statusSlug, 'maintenances', windowItem.id);
    if (input.showOnStatusPage) {
      writer.set(pubRef, {
        ownerId: profile.uid,
        title,
        description,
        startsAt: Math.round(input.startsAt),
        endsAt: Math.round(input.endsAt),
        updatedAt: serverTimestamp(),
      });
    } else {
      writer.delete(pubRef);
    }
    const pageRef = doc(db, 'publicStatusPages', profile.statusSlug);
    const pageSnap = await getDoc(pageRef).catch(() => null);
    if (pageSnap?.exists()) {
      writer.update(pageRef, {
        overallStatus: overall,
        updatedAt: serverTimestamp(),
      });
    }
    await writer.flush();
    clearPublicOverallStatusCache();
    void logAuditEvent(profile, 'maintenance.updated', title, `Recurrence: ${input.recurrence}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `maintenanceWindows/${windowItem.id}`);
  }
}

export async function endMaintenanceWindowEarly(
  profile: UserProfile,
  windowItem: MaintenanceWindow,
  allMonitors: Monitor[],
  allWindows: MaintenanceWindow[],
): Promise<void> {
  const nowMs = Date.now();
  const nextEndsAt = Math.max(windowItem.startsAt + 1000, nowMs - 1000);
  await updateMaintenanceWindow(
    profile,
    windowItem,
    {
      title: windowItem.title,
      description: windowItem.description,
      monitorIds: windowItem.monitorIds,
      startsAt: windowItem.startsAt,
      endsAt: nextEndsAt,
      recurrence: 'NONE',
      showOnStatusPage: false,
    },
    allMonitors,
    allWindows,
  );
}

// ── Manual Resolve & Delete Incidents ───────────────────────────────────────
export async function resolveIncidentManually(
  profile: UserProfile,
  incident: Incident,
  isPublicMonitor: boolean,
  resolutionNote = '',
  allMonitors: Monitor[] = [],
  maintenanceWindows: MaintenanceWindow[] = [],
): Promise<void> {
  if (incident.status === 'RESOLVED') return;
  const nowMs = Date.now();
  const duration = Math.max(1, Math.round((nowMs - incident.startedAt) / 1000));
  const cleanNote = resolutionNote.trim().slice(0, 500);
  const nextUpdates: IncidentUpdate[] = cleanNote
    ? [
        ...(incident.updates ?? []),
        {
          id: genId('upd'),
          status: 'RESOLVED' as const,
          message: cleanNote,
          author: (profile.displayName || 'Status Team').slice(0, 80),
          createdAt: nowMs,
        },
      ].slice(-30)
    : (incident.updates ?? []);
  try {
    const writer = new BatchWriter();
    writer.update(doc(db, 'incidents', incident.id), {
      status: 'RESOLVED',
      resolvedAt: nowMs,
      durationSeconds: duration,
      updates: nextUpdates,
      updatedAt: serverTimestamp(),
    });
    if (isPublicMonitor && incident.ownerId === profile.uid) {
      const pubRef = doc(db, 'publicStatusPages', profile.statusSlug, 'incidents', incident.id);
      const pubSnap = await getDoc(pubRef);
      if (pubSnap.exists()) {
        if (pubSnap.data().status === 'RESOLVED') {
          writer.update(pubRef, {
            updates: nextUpdates.map((u) => ({ ...u, author: 'Status Team' })),
            updatedAt: serverTimestamp(),
          });
        } else {
          writer.update(pubRef, {
            status: 'RESOLVED',
            summary: `Service recovered after ${duration}s.`,
            resolvedAt: nowMs,
            durationSeconds: duration,
            updates: nextUpdates.map((u) => ({ ...u, author: 'Status Team' })),
            updatedAt: serverTimestamp(),
          });
        }
      }
    }
    if (allMonitors.length > 0 && incident.ownerId === profile.uid) {
      const pageRef = doc(db, 'publicStatusPages', profile.statusSlug);
      const pageSnap = await getDoc(pageRef).catch(() => null);
      if (pageSnap?.exists()) {
        const overall = computeOverallStatus(
          allMonitors.filter((m) => m.isPublic),
          maintenanceWindows,
        );
        writer.update(pageRef, {
          overallStatus: overall,
          updatedAt: serverTimestamp(),
        });
      }
    }
    await writer.flush();
    clearPublicOverallStatusCache();
    void logAuditEvent(profile, 'incident.resolved', incident.monitorName, `Manual resolve after ${duration}s`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `incidents/${incident.id}`);
  }
}

export async function deleteIncidentById(
  profile: UserProfile,
  incident: Incident,
): Promise<void> {
  try {
    const writer = new BatchWriter();
    writer.delete(doc(db, 'incidents', incident.id));
    writer.delete(doc(db, 'publicStatusPages', profile.statusSlug, 'incidents', incident.id));
    await writer.flush();
    void logAuditEvent(profile, 'incident.deleted', incident.monitorName, `Incident ${incident.id}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `incidents/${incident.id}`);
  }
}

// ── Alert Delivery Management ───────────────────────────────────────────────
export async function markAllPushDeliveriesRead(deliveries: AlertDelivery[]): Promise<number> {
  const unread = deliveries.filter((d) => d.channelType === 'PUSH' && !d.isRead);
  if (unread.length === 0) return 0;
  const writer = new BatchWriter();
  for (const d of unread) {
    writer.update(doc(db, 'alertDeliveries', d.id), { isRead: true });
  }
  await writer.flush();
  return unread.length;
}

export async function retryWebhookDelivery(
  profile: UserProfile,
  delivery: AlertDelivery,
  channels: AlertChannel[],
  incidents: Incident[] = [],
  monitors: Monitor[] = [],
): Promise<{ ok: boolean; error: string }> {
  const channel =
    (delivery.channelId ? channels.find((c) => c.id === delivery.channelId) : undefined) ??
    channels.find((c) => c.name === delivery.destination);
  if (!channel) {
    return { ok: false, error: 'Original webhook channel no longer exists.' };
  }
  const linkedIncident = delivery.incidentId
    ? incidents.find((i) => i.id === delivery.incidentId)
    : undefined;
  const linkedMonitor = delivery.monitorId
    ? monitors.find((m) => m.id === delivery.monitorId)
    : undefined;
  const monitorUrl = linkedIncident?.monitorUrl || linkedMonitor?.url || '';

  const resp = await authFetch('/api/webhook', {
    method: 'POST',
    body: JSON.stringify({
      channelType: channel.channelType,
      webhookUrl: channel.webhookUrl,
      eventType: delivery.eventType,
      monitorName: delivery.monitorName || 'PulseWatch Monitor',
      monitorUrl,
      rootCauseCode: linkedIncident?.rootCauseCode || 'RETRY',
      rootCauseMessage: delivery.body.slice(0, 280),
      durationSeconds: linkedIncident?.durationSeconds || 0,
    }),
  });
  if (!resp.ok) {
    let errText = `Retry failed with HTTP ${resp.status}.`;
    try {
      const errBody = (await resp.json()) as { error?: string };
      if (errBody.error) errText = errBody.error;
    } catch {
      // non-JSON response
    }
    return { ok: false, error: errText };
  }
  const result = (await resp.json()) as {
    deliveryStatus: 'SENT' | 'FAILED';
    httpStatus: number;
    attempts: number;
    errorMessage: string;
  };
  const writer = new BatchWriter();
  writer.set(doc(db, 'alertDeliveries', genId('dlv')), {
    ownerId: profile.uid,
    incidentId: delivery.incidentId,
    monitorId: delivery.monitorId,
    monitorName: delivery.monitorName,
    channelType: 'WEBHOOK',
    eventType: delivery.eventType,
    destination: channel.name.slice(0, 200),
    title: `Retry: ${delivery.title}`.slice(0, 120),
    body: delivery.body.slice(0, 300),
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
  return { ok: result.deliveryStatus === 'SENT', error: result.errorMessage };
}

// ── Bulk Monitor Metadata Updates ───────────────────────────────────────────
export async function bulkApplyMonitorMetadata(
  profile: UserProfile,
  targets: Monitor[],
  allMonitors: Monitor[],
  patch: { addTag?: string; componentGroup?: string; isPublic?: boolean },
  maintenanceWindows: MaintenanceWindow[] = [],
): Promise<void> {
  if (targets.length === 0) return;
  const cleanTag = patch.addTag ? normalizeTags([patch.addTag])[0] : undefined;
  const writer = new BatchWriter();
  for (const mon of targets) {
    const updatePayload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (cleanTag) {
      updatePayload.tags = normalizeTags([...(mon.tags ?? []), cleanTag]);
    }
    if (patch.componentGroup !== undefined) {
      updatePayload.componentGroup = patch.componentGroup.trim().slice(0, 60);
    }
    if (patch.isPublic !== undefined) {
      updatePayload.isPublic = patch.isPublic;
    }
    writer.update(doc(db, 'monitors', mon.id), updatePayload);
    const pubRef = doc(db, 'publicStatusPages', profile.statusSlug, 'monitors', mon.id);
    if (patch.isPublic === false) {
      writer.delete(pubRef);
    } else if (patch.isPublic === true || (mon.isPublic && patch.componentGroup !== undefined)) {
      const percentiles = calculateLatencyPercentiles(mon.recentLatencies);
      writer.set(pubRef, {
        ownerId: profile.uid,
        name: mon.name.slice(0, 80),
        componentGroup: (patch.componentGroup !== undefined ? patch.componentGroup : mon.componentGroup ?? '').trim().slice(0, 60),
        status: mon.currentStatus,
        uptime24h: calculateUptimePercentage(mon.dailyHistory, '24h', mon.recentLatencies),
        uptime7d: calculateUptimePercentage(mon.dailyHistory, '7d', mon.recentLatencies),
        uptime30d: calculateUptimePercentage(mon.dailyHistory, '30d', mon.recentLatencies),
        p50Ms: percentiles.p50,
        p95Ms: percentiles.p95,
        p99Ms: percentiles.p99,
        lastCheckedAt: mon.lastCheckedAt,
        dailyHistory: mon.dailyHistory.slice(-30),
        updatedAt: serverTimestamp(),
      });
    }
  }
  const nextList = allMonitors.map((m) =>
    targets.some((t) => t.id === m.id) && patch.isPublic !== undefined ? { ...m, isPublic: patch.isPublic } : m,
  );
  const overall = computeOverallStatus(
    nextList.filter((m) => m.isPublic),
    maintenanceWindows,
  );
  const pageRef = doc(db, 'publicStatusPages', profile.statusSlug);
  const pageSnap = await getDoc(pageRef).catch(() => null);
  if (pageSnap?.exists()) {
    writer.update(pageRef, {
      overallStatus: overall,
      updatedAt: serverTimestamp(),
    });
  }
  await writer.flush();
  clearPublicOverallStatusCache();
  void logAuditEvent(
    profile,
    'monitors.bulk_update',
    `${targets.length} monitors`,
    JSON.stringify({ addTag: cleanTag, componentGroup: patch.componentGroup, isPublic: patch.isPublic }).slice(0, 200),
  );
}

// ── API Keys (SHA-256 hashed only) ──────────────────────────────────────────
export function subscribeApiKeys(
  ownerId: string,
  onData: (rows: ApiKeyRecord[]) => void,
  onError: (err: unknown) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'apiKeys'),
    where('ownerId', '==', ownerId),
    orderBy('createdAt', 'desc'),
    limit(50),
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ApiKeyRecord, 'id'>) }));
      onData(rows);
    },
    (err) => onError(err),
  );
}

export async function createApiKey(
  profile: UserProfile,
  label: string,
): Promise<{ recordId: string; plaintextKey: string }> {
  const cleanLabel = label.trim().slice(0, 80);
  if (!cleanLabel) throw new Error('Enter a label for the API key.');
  const rawRandom = `${crypto.randomUUID().replace(/-/g, '')}${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const plaintextKey = `pw_live_${rawRandom}`;
  const prefix = plaintextKey.slice(0, 14);
  const keyHash = await sha256Hex(plaintextKey);
  const id = genId('key');
  try {
    await setDoc(doc(db, 'apiKeys', id), {
      ownerId: profile.uid,
      label: cleanLabel,
      prefix,
      keyHash,
      lastUsedAt: 0,
      createdAt: serverTimestamp(),
    });
    void logAuditEvent(profile, 'apikey.created', cleanLabel, `Prefix ${prefix}…`);
    return { recordId: id, plaintextKey };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `apiKeys/${id}`);
  }
}

export async function deleteApiKey(profile: UserProfile, key: ApiKeyRecord): Promise<void> {
  try {
    await deleteDoc(doc(db, 'apiKeys', key.id));
    void logAuditEvent(profile, 'apikey.revoked', key.label, `Prefix ${key.prefix}…`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `apiKeys/${key.id}`);
  }
}

// ── Workspace Invites ───────────────────────────────────────────────────────
export function subscribeWorkspaceInvites(
  ownerId: string,
  onData: (rows: WorkspaceInvite[]) => void,
  onError: (err: unknown) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'workspaceInvites'),
    where('ownerId', '==', ownerId),
    orderBy('createdAt', 'desc'),
    limit(50),
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WorkspaceInvite, 'id'>) }));
      onData(rows);
    },
    (err) => onError(err),
  );
}

export async function createWorkspaceInvite(
  profile: UserProfile,
  email: string,
  role: Exclude<TeamRole, 'OWNER'>,
): Promise<void> {
  const cleanEmail = email.trim().toLowerCase().slice(0, 254);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) {
    throw new Error('Enter a valid email address.');
  }
  const id = genId('inv');
  try {
    await setDoc(doc(db, 'workspaceInvites', id), {
      ownerId: profile.uid,
      ownerTitle: (profile.statusTitle || profile.displayName || 'Shared Workspace').slice(0, 100),
      email: cleanEmail,
      role,
      status: 'PENDING',
      createdAt: serverTimestamp(),
    });
    void logAuditEvent(profile, 'team.invited', cleanEmail, `Role: ${role}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `workspaceInvites/${id}`);
  }
}

export function subscribeIncomingInvites(
  email: string,
  onData: (rows: WorkspaceInvite[]) => void,
  onError: (err: unknown) => void,
): Unsubscribe {
  const cleanEmail = email.trim().toLowerCase();
  const q = query(
    collection(db, 'workspaceInvites'),
    where('email', '==', cleanEmail),
    limit(20),
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<WorkspaceInvite, 'id'>) }))
        .filter((inv) => inv.status === 'PENDING');
      onData(rows);
    },
    (err) => onError(err),
  );
}

export function subscribeMyMemberships(
  memberUid: string,
  onData: (rows: WorkspaceMember[]) => void,
  onError: (err: unknown) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'workspaceMembers'),
    where('memberUid', '==', memberUid),
    limit(20),
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<WorkspaceMember, 'id'>) }))
        .sort((a, b) => toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt));
      onData(rows);
    },
    (err) => onError(err),
  );
}

export function subscribeWorkspaceMembers(
  ownerId: string,
  onData: (rows: WorkspaceMember[]) => void,
  onError: (err: unknown) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'workspaceMembers'),
    where('ownerId', '==', ownerId),
    limit(50),
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<WorkspaceMember, 'id'>) }))
        .sort((a, b) => toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt));
      onData(rows);
    },
    (err) => onError(err),
  );
}

export async function acceptWorkspaceInvite(
  invite: WorkspaceInvite,
  memberUid: string,
  memberEmail: string,
): Promise<WorkspaceMember> {
  const memberId = `${invite.ownerId}_${memberUid}`;
  const cleanEmail = memberEmail.trim().toLowerCase();
  const writer = new BatchWriter();
  writer.update(doc(db, 'workspaceInvites', invite.id), {
    status: 'ACCEPTED',
    memberUid,
  });
  const memberData: Omit<WorkspaceMember, 'id'> = {
    ownerId: invite.ownerId,
    ownerTitle: (invite.ownerTitle || 'Shared Workspace').slice(0, 100),
    memberUid,
    email: cleanEmail,
    role: invite.role,
    inviteId: invite.id,
    createdAt: serverTimestamp(),
  };
  writer.set(doc(db, 'workspaceMembers', memberId), memberData);
  try {
    await writer.flush();
    return { id: memberId, ...memberData, createdAt: Date.now() };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `workspaceMembers/${memberId}`);
  }
}

export async function updateWorkspaceMemberRole(
  profile: UserProfile,
  member: WorkspaceMember,
  role: Exclude<TeamRole, 'OWNER'>,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'workspaceMembers', member.id), { role });
    void logAuditEvent(profile, 'team.role_changed', member.email, `Role: ${role}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `workspaceMembers/${member.id}`);
  }
}

export async function removeWorkspaceMember(
  profile: UserProfile,
  member: WorkspaceMember,
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'workspaceMembers', member.id));
    if (member.ownerId === profile.uid) {
      void logAuditEvent(profile, 'team.member_removed', member.email, '');
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `workspaceMembers/${member.id}`);
  }
}

export async function updateWorkspaceInviteRoleOrStatus(
  profile: UserProfile,
  invite: WorkspaceInvite,
  patch: { role?: Exclude<TeamRole, 'OWNER'>; status?: 'PENDING' | 'REVOKED' },
): Promise<void> {
  try {
    await updateDoc(doc(db, 'workspaceInvites', invite.id), {
      role: patch.role ?? invite.role,
      status: patch.status ?? invite.status,
    });
    void logAuditEvent(profile, 'team.updated', invite.email, `Status: ${patch.status ?? invite.status}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `workspaceInvites/${invite.id}`);
  }
}

export async function deleteWorkspaceInvite(profile: UserProfile, invite: WorkspaceInvite): Promise<void> {
  try {
    await deleteDoc(doc(db, 'workspaceInvites', invite.id));
    void logAuditEvent(profile, 'team.removed', invite.email, '');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `workspaceInvites/${invite.id}`);
  }
}

// ── Public Status Page Subscribers ──────────────────────────────────────────
export async function createPublicStatusSubscriber(
  slug: string,
  ownerId: string,
  email: string,
): Promise<void> {
  const cleanEmail = email.trim().toLowerCase().slice(0, 254);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) {
    throw new Error('Enter a valid email address.');
  }
  const id = genId('sub');
  try {
    await setDoc(doc(db, 'publicStatusPages', slug, 'subscribers', id), {
      ownerId,
      email: cleanEmail,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `publicStatusPages/${slug}/subscribers/${id}`);
  }
}

const SUBSCRIBERS_PAGE_SIZE = 50;

export function subscribeStatusSubscribers(
  slug: string,
  ownerId: string,
  onData: (rows: StatusSubscriber[], cursor: FirestoreCursor, hasMore: boolean) => void,
  onError: (err: unknown) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'publicStatusPages', slug, 'subscribers'),
    where('ownerId', '==', ownerId),
    orderBy('createdAt', 'desc'),
    limit(SUBSCRIBERS_PAGE_SIZE),
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StatusSubscriber, 'id'>) }));
      const cursor = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
      onData(rows, cursor, snap.docs.length === SUBSCRIBERS_PAGE_SIZE);
    },
    (err) => onError(err),
  );
}

export async function fetchMoreStatusSubscribers(
  slug: string,
  ownerId: string,
  cursor: FirestoreCursor,
  pageSize = SUBSCRIBERS_PAGE_SIZE,
): Promise<PaginatedResult<StatusSubscriber>> {
  if (!cursor) return { items: [], cursor: null, hasMore: false };
  const path = `publicStatusPages/${slug}/subscribers`;
  try {
    const q = query(
      collection(db, 'publicStatusPages', slug, 'subscribers'),
      where('ownerId', '==', ownerId),
      orderBy('createdAt', 'desc'),
      startAfter(cursor),
      limit(pageSize),
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StatusSubscriber, 'id'>) }));
    const nextCursor = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
    return { items, cursor: nextCursor, hasMore: snap.docs.length === pageSize };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteStatusSubscriber(slug: string, subscriberId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'publicStatusPages', slug, 'subscribers', subscriberId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `publicStatusPages/${slug}/subscribers/${subscriberId}`);
  }
}

async function deleteQueryInBatches(
  buildQuery: () => ReturnType<typeof query>,
  label: string,
  failures: string[],
): Promise<string[]> {
  const deletedIds: string[] = [];
  for (;;) {
    let snap;
    try {
      snap = await getDocs(buildQuery());
    } catch {
      failures.push(label);
      break;
    }
    if (snap.empty) break;
    const writer = new BatchWriter();
    for (const d of snap.docs) {
      writer.delete(d.ref);
      deletedIds.push(d.id);
    }
    try {
      await writer.flush();
    } catch {
      failures.push(label);
      break;
    }
    if (snap.docs.length < 200) break;
  }
  return deletedIds;
}

// ── Full Workspace Data Delete (Account Danger Zone) ────────────────────────
export async function deleteAllWorkspaceData(profile: UserProfile): Promise<void> {
  const uid = profile.uid;
  const failures: string[] = [];

  // Paginate ALL monitor IDs first to clean check subcollections before parent delete, and clear worker state
  const monitorIds: string[] = [];
  try {
    let lastDoc: FirestoreCursor = null;
    for (;;) {
      const monQuery = lastDoc
        ? query(collection(db, 'monitors'), where('ownerId', '==', uid), startAfter(lastDoc), limit(200))
        : query(collection(db, 'monitors'), where('ownerId', '==', uid), limit(200));
      const monSnap: QuerySnapshot<DocumentData> = await getDocs(monQuery);
      if (monSnap.empty) break;
      for (const d of monSnap.docs) monitorIds.push(d.id);
      if (monSnap.docs.length < 200) break;
      lastDoc = monSnap.docs[monSnap.docs.length - 1];
    }
    await authFetch('/api/scheduler/clear', { method: 'POST' }).catch(() => {});
  } catch {
    // Proceed with best-effort collection deletion below
  }

  // Drain checks subcollections before deleting parent monitor docs so rules parent get() succeeds
  for (const monId of monitorIds) {
    await deleteQueryInBatches(
      () => query(collection(db, 'monitors', monId, 'checks'), where('ownerId', '==', uid), limit(200)),
      `monitors/${monId}/checks`,
      failures,
    );
  }

  const collections = [
    'monitors',
    'incidents',
    'maintenanceWindows',
    'alertChannels',
    'alertDeliveries',
    'apiKeys',
    'workspaceInvites',
    'auditLogs',
  ];
  for (const colName of collections) {
    await deleteQueryInBatches(
      () => query(collection(db, colName), where('ownerId', '==', uid), limit(200)),
      colName,
      failures,
    );
  }

  const subCollections = ['monitors', 'incidents', 'maintenances', 'subscribers'];
  for (const sub of subCollections) {
    await deleteQueryInBatches(
      () => query(collection(db, 'publicStatusPages', profile.statusSlug, sub), where('ownerId', '==', uid), limit(200)),
      `publicStatusPages/${sub}`,
      failures,
    );
  }

  await deleteDoc(doc(db, 'publicStatusPages', profile.statusSlug)).catch(() => {});
  clearPublicOverallStatusCache();
  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch {
    failures.push(`users/${uid}`);
  }
  if (failures.length > 0) {
    const criticalFailure = failures.some((f) => f.startsWith('users/') || f === 'monitors' || f.startsWith('monitors/'));
    if (criticalFailure) {
      throw new Error(`Could not delete all workspace records (${failures.slice(0, 3).join(', ')}). Please retry.`);
    }
  }
}
