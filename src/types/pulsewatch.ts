export type HttpMethod = 'GET' | 'POST' | 'HEAD';
export type CheckType = 'HTTP' | 'TCP' | 'DNS' | 'HEARTBEAT';
export type CheckInterval = 30 | 60 | 300 | 900;
export type MonitorStatus = 'UP' | 'DOWN' | 'PENDING' | 'PAUSED';
export type IncidentStatus = 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';
export type ChannelType = 'SLACK' | 'DISCORD' | 'TELEGRAM' | 'GENERIC';
export type DeliveryChannelType = 'WEBHOOK' | 'PUSH';
export type AlertEventType = 'OPENED' | 'RESOLVED' | 'ACKNOWLEDGED' | 'ESCALATION' | 'TEST';
export type DeliveryStatus = 'SENT' | 'FAILED' | 'PREVIEW';
export type OverallStatus = 'OPERATIONAL' | 'DEGRADED' | 'OUTAGE' | 'MAINTENANCE';
export type TimeRange = '24h' | '7d' | '30d';
export type IncidentUpdateStatus = 'INVESTIGATING' | 'IDENTIFIED' | 'MONITORING' | 'RESOLVED';
export type MaintenanceRecurrence = 'NONE' | 'WEEKLY' | 'MONTHLY';
export type SoundTone = 'chime' | 'ping' | 'pulse';
export type ConsoleTheme = 'dark' | 'light';
export type TeamRole = 'OWNER' | 'MEMBER' | 'VIEWER';

export interface DailyUptimeBucket {
  date: string; // YYYY-MM-DD
  upCount: number;
  totalCount: number;
  avgMs: number;
}

export interface LatencyPoint {
  ts: number; // epoch ms
  ms: number;
  isUp: boolean;
  code: number;
  err: string;
}

export interface IncidentUpdate {
  id: string;
  status: IncidentUpdateStatus;
  message: string;
  author: string;
  createdAt: number; // epoch ms
}

export interface AlertPolicy {
  quietHoursEnabled: boolean;
  quietHoursStart: string; // HH:MM (24h)
  quietHoursEnd: string; // HH:MM (24h)
  quietHoursTimezone: string; // IANA tz e.g. 'UTC', 'America/New_York'
  quietHoursAllowCritical: boolean;
  escalationEnabled: boolean;
  escalationDelayMinutes: number;
  escalationChannelIds: string[];
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  statusSlug: string;
  statusTitle: string;
  expoPushToken: string;
  onboardingCompleted?: boolean;
  showInShowcase?: boolean;
  brandColor?: string;
  announcementText?: string;
  footerText?: string;
  logoUrl?: string;
  customDomain?: string;
  alertPolicy?: AlertPolicy;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Monitor {
  id: string;
  ownerId: string;
  name: string;
  url: string;
  checkType?: CheckType;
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
  heartbeatToken?: string;
  heartbeatGraceSeconds?: number;
  lastHeartbeatAt?: number;
  failureThreshold?: number;
  latencyThresholdMs?: number;
  sslAlertDays?: number;
  tags?: string[];
  componentGroup?: string;
  alertChannelIds?: string[];
  isPublic: boolean;
  isPaused: boolean;
  currentStatus: MonitorStatus;
  consecutiveFailures: number;
  lastCheckedAt: number;
  lastResponseMs: number;
  lastStatusCode: number;
  lastError: string;
  sslDaysRemaining?: number;
  sslIssuer?: string;
  sslValidTo?: string;
  sslError?: string;
  inMaintenance?: boolean;
  dailyHistory: DailyUptimeBucket[];
  recentLatencies: LatencyPoint[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface HealthCheckLog {
  id: string;
  ownerId: string;
  monitorId: string;
  statusCode: number;
  responseTimeMs: number;
  isUp: boolean;
  errorMessage: string;
  checkedAt?: unknown;
}

export interface Incident {
  id: string;
  ownerId: string;
  monitorId: string;
  monitorName: string;
  monitorUrl: string;
  status: IncidentStatus;
  rootCauseCode: string;
  rootCauseMessage: string;
  startedAt: number;
  acknowledgedAt: number;
  acknowledgedBy: string;
  resolvedAt: number;
  durationSeconds: number;
  updates?: IncidentUpdate[];
  postmortem?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MaintenanceWindow {
  id: string;
  ownerId: string;
  title: string;
  description: string;
  monitorIds: string[]; // empty = applies to all monitors
  startsAt: number; // epoch ms
  endsAt: number; // epoch ms
  recurrence?: MaintenanceRecurrence;
  showOnStatusPage: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AlertChannel {
  id: string;
  ownerId: string;
  name: string;
  channelType: ChannelType;
  webhookUrl: string;
  isEnabled: boolean;
  lastTriggeredAt: number;
  lastStatus: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AlertDelivery {
  id: string;
  ownerId: string;
  incidentId: string;
  monitorId: string;
  monitorName: string;
  channelType: DeliveryChannelType;
  eventType: AlertEventType;
  destination: string;
  title: string;
  body: string;
  deliveryStatus: DeliveryStatus;
  httpStatus: number;
  attempts: number;
  errorMessage: string;
  isRead: boolean;
  channelId?: string;
  createdAt?: unknown;
}

export interface ApiKeyRecord {
  id: string;
  ownerId: string;
  label: string;
  prefix: string;
  keyHash: string;
  lastUsedAt: number;
  createdAt?: unknown;
}

export interface WorkspaceInvite {
  id: string;
  ownerId: string;
  ownerTitle?: string;
  email: string;
  role: Exclude<TeamRole, 'OWNER'>;
  status: 'PENDING' | 'ACCEPTED' | 'REVOKED';
  memberUid?: string;
  createdAt?: unknown;
}

export interface WorkspaceMember {
  id: string; // deterministic: `${ownerId}_${memberUid}`
  ownerId: string;
  ownerTitle?: string;
  memberUid: string;
  email: string;
  role: Exclude<TeamRole, 'OWNER'>;
  inviteId: string;
  createdAt?: unknown;
}

export interface AuditLogEntry {
  id: string;
  ownerId: string;
  actor: string;
  action: string;
  target: string;
  details: string;
  createdAt?: unknown;
}

export interface StatusSubscriber {
  id: string;
  ownerId: string;
  email: string;
  createdAt?: unknown;
}

export interface PublicStatusPage {
  ownerId: string;
  slug: string;
  title: string;
  overallStatus: OverallStatus;
  listedInShowcase?: boolean;
  brandColor?: string;
  announcementText?: string;
  footerText?: string;
  logoUrl?: string;
  customDomain?: string;
  updatedAt?: unknown;
}

export interface PublicMonitorSummary {
  id: string;
  ownerId: string;
  name: string;
  componentGroup?: string;
  status: MonitorStatus;
  uptime24h: number;
  uptime7d: number;
  uptime30d: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  lastCheckedAt: number;
  dailyHistory: DailyUptimeBucket[];
  updatedAt?: unknown;
}

export interface PublicIncidentSummary {
  id: string;
  ownerId: string;
  monitorName: string;
  status: IncidentStatus;
  summary: string;
  startedAt: number;
  resolvedAt: number;
  durationSeconds: number;
  updates?: IncidentUpdate[];
  postmortem?: string;
  updatedAt?: unknown;
}

export interface PublicMaintenanceSummary {
  id: string;
  ownerId: string;
  title: string;
  description: string;
  startsAt: number;
  endsAt: number;
  updatedAt?: unknown;
}

export interface ProbeResponse {
  statusCode: number;
  responseTimeMs: number;
  isUp: boolean;
  errorCode: string;
  errorMessage: string;
  checkedAt: number;
  sslDaysRemaining?: number;
  sslIssuer?: string;
  sslValidTo?: string;
  sslError?: string;
  keywordMatched?: boolean | null;
  jsonMatched?: boolean | null;
  jsonActualValue?: string;
  slowLatency?: boolean;
  inMaintenance?: boolean;
}

export interface WorkerEvent {
  id: string;
  monitorId: string;
  monitorName: string;
  monitorUrl: string;
  probe: ProbeResponse;
  nextStatus: MonitorStatus;
  nextConsecutiveFailures: number;
  transition: 'NONE' | 'STRIKE_1' | 'INCIDENT_OPENED' | 'INCIDENT_RESOLVED' | 'HEARTBEAT_PING' | 'ESCALATION';
  incidentId?: string;
  lastHeartbeatAt?: number;
  deliveries: {
    channelType: DeliveryChannelType;
    eventType: AlertEventType;
    destination: string;
    title: string;
    body: string;
    deliveryStatus: DeliveryStatus;
    httpStatus: number;
    attempts: number;
    errorMessage: string;
    channelId?: string;
  }[];
}

export type NavSection =
  | 'overview'
  | 'monitors'
  | 'incidents'
  | 'maintenance'
  | 'reports'
  | 'audit'
  | 'status-page'
  | 'channels'
  | 'api-keys'
  | 'team'
  | 'mobile'
  | 'settings';

export type PublicRoute =
  | 'home'
  | 'showcase'
  | 'pricing'
  | 'changelog'
  | 'contact'
  | 'docs'
  | 'brand'
  | 'security'
  | 'privacy'
  | 'terms'
  | 'login'
  | 'signup'
  | 'reset-password'
  | 'not-found';
