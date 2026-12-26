import { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Activity,
  LayoutDashboard,
  Server,
  AlertTriangle,
  CalendarClock,
  Globe,
  Webhook,
  Smartphone,
  Settings,
  Plus,
  Search,
  RefreshCw,
  Pause,
  Play,
  Trash2,
  Menu,
  X,
  ExternalLink,
  Bell,
  BarChart3,
  ScrollText,
  KeyRound,
  Users,
  Download,
  Upload,
} from 'lucide-react';
import { auth, formatUserError, logOut } from './lib/firebase.ts';
import {
  acknowledgeIncident,
  addIncidentUpdate,
  clearPublicOverallStatusCache,
  completeUserOnboarding,
  createAlertChannel,
  createMaintenanceWindow,
  createMonitor,
  deleteAlertChannel,
  deleteMaintenanceWindow,
  deleteMonitorById,
  drainServerWorkerResults,
  ensureUserProfile,
  fetchMoreAlertDeliveries,
  fetchMoreIncidents,
  loadSampleMonitors,
  markDeliveryRead,
  persistApiKeyUsage,
  reconcileWorkerEvents,
  runMonitorCheck,
  saveIncidentPostmortem,
  sendTestWebhook,
  setMonitorPausedState,
  subscribeAlertChannels,
  subscribeAlertDeliveries,
  subscribeIncidents,
  subscribeMaintenanceWindows,
  subscribeMonitors,
  syncServerWorker,
  toggleAlertChannel,
  toggleMonitorPause,
  updateAlertPolicy,
  updateMonitorConfig,
  updateUserSettings,
  type MonitorInput,
} from './lib/pulsewatch-api.ts';
import {
  acceptWorkspaceInvite,
  bulkApplyMonitorMetadata,
  createApiKey,
  createWorkspaceInvite,
  deleteAllWorkspaceData,
  deleteApiKey,
  deleteIncidentById,
  deleteStatusSubscriber,
  deleteWorkspaceInvite,
  endMaintenanceWindowEarly,
  fetchMoreAuditLogs,
  fetchMoreStatusSubscribers,
  logAuditEvent,
  markAllPushDeliveriesRead,
  removeWorkspaceMember,
  resolveIncidentManually,
  retryWebhookDelivery,
  subscribeApiKeys,
  subscribeAuditLogs,
  subscribeIncomingInvites,
  subscribeMyMemberships,
  subscribeStatusSubscribers,
  subscribeWorkspaceInvites,
  subscribeWorkspaceMembers,
  updateAlertChannel,
  updateMaintenanceWindow,
  updateWorkspaceInviteRoleOrStatus,
  updateWorkspaceMemberRole,
} from './lib/workspace-api.ts';
import { mergeById, type FirestoreCursor } from './lib/firestore-helpers.ts';
import {
  calculateLatencyPercentiles,
  calculateUptimePercentage,
  computeOverallStatus,
  formatIntervalLabel,
  formatRelativeTime,
  isMonitorInMaintenance,
  isWindowActiveAt,
  parseImportedMonitors,
  serializeCsv,
  triggerTextDownload,
} from './lib/metrics.ts';
import {
  getConsoleTheme,
  getDesktopNotifyEnabled,
  getPreferredTimezone,
  getSoundAlertsEnabled,
  playCriticalOutageChime,
  sendDesktopNotification,
  setConsoleTheme,
  setPreferredTimezone,
  setSoundAlertsEnabled,
} from './lib/sound-alerts.ts';
import type {
  AlertChannel,
  AlertDelivery,
  ApiKeyRecord,
  AuditLogEntry,
  ConsoleTheme,
  Incident,
  IncidentUpdateStatus,
  MaintenanceWindow,
  Monitor,
  NavSection,
  PublicRoute,
  StatusSubscriber,
  TeamRole,
  TimeRange,
  UserProfile,
  WorkspaceInvite,
  WorkspaceMember,
} from './types/pulsewatch.ts';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { PublicShell } from './components/PublicShell.tsx';
import { AuthLanding } from './components/AuthLanding.tsx';
import { AuthScreen } from './components/AuthScreen.tsx';
import { VerifyEmailScreen } from './components/VerifyEmailScreen.tsx';
import { ShowcaseView } from './components/ShowcaseView.tsx';
import { DocsView } from './components/DocsView.tsx';
import { BrandKitView } from './components/BrandKitView.tsx';
import { SecurityLegalView } from './components/SecurityLegalView.tsx';
import { OnboardingWizard } from './components/OnboardingWizard.tsx';
import { MonitorStatusText, OverallStatusBannerLabel } from './components/StatusIndicator.tsx';
import { LatencyChart } from './components/LatencyChart.tsx';
import { LatencySparkline } from './components/LatencySparkline.tsx';
import { MonitorModal } from './components/MonitorModal.tsx';
import { MonitorDetailView } from './components/MonitorDetailView.tsx';
import { IncidentsView } from './components/IncidentsView.tsx';
import { MaintenanceView } from './components/MaintenanceView.tsx';
import { AlertChannelsView } from './components/AlertChannelsView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { PublicStatusPageView } from './components/PublicStatusPageView.tsx';
import { MobileCompanionView } from './components/MobileCompanionView.tsx';
import { PulseBot, overallStatusToMood } from './components/PulseBot.tsx';
import { EmptyStateScene } from './components/EmptyStateScene.tsx';
import { AllClearCelebration } from './components/AllClearCelebration.tsx';
import { ReportsView } from './components/ReportsView.tsx';
import { AuditLogsView } from './components/AuditLogsView.tsx';
import { ApiKeysView } from './components/ApiKeysView.tsx';
import { TeamView } from './components/TeamView.tsx';
import { StatusPageStudioView } from './components/StatusPageStudioView.tsx';
import { CommandPalette, KeyboardShortcutsModal } from './components/CommandPalette.tsx';
import {
  ChangelogView,
  ContactView,
  NotFoundView,
  PricingView,
} from './components/PublicExtraPages.tsx';

function parseInitialStatusRoute(): { slug: string | null; incidentId: string | null } {
  const incMatch = window.location.pathname.match(/^\/status\/([a-z0-9-]+)\/incidents\/([a-z0-9_-]+)\/?$/i);
  if (incMatch) {
    return { slug: incMatch[1].toLowerCase(), incidentId: incMatch[2] };
  }
  const match = window.location.pathname.match(/^\/status\/([a-z0-9-]+)\/?$/i);
  return { slug: match ? match[1].toLowerCase() : null, incidentId: null };
}

function getInitialPublicRoute(): PublicRoute {
  const p = window.location.pathname.replace(/\/+$/, '').toLowerCase();
  if (p === '' || p === '/') return 'home';
  if (p === '/showcase') return 'showcase';
  if (p === '/pricing') return 'pricing';
  if (p === '/changelog') return 'changelog';
  if (p === '/contact') return 'contact';
  if (p === '/docs') return 'docs';
  if (p === '/brand') return 'brand';
  if (p === '/privacy') return 'privacy';
  if (p === '/terms') return 'terms';
  if (p === '/security') return 'security';
  if (p === '/login') return 'login';
  if (p === '/signup') return 'signup';
  if (p === '/reset-password') return 'reset-password';
  if (/^\/status\/[a-z0-9-]+/i.test(p)) return 'home';
  return 'not-found';
}

function routeToPath(route: PublicRoute): string {
  if (route === 'home' || route === 'not-found') return '/';
  return `/${route}`;
}

type SignedInPublicPage = 'docs' | 'brand' | 'showcase' | 'security' | 'privacy' | 'terms' | 'pricing' | 'changelog' | 'contact';

function toSignedInPublicPage(route: PublicRoute): SignedInPublicPage | null {
  if (
    route === 'docs' ||
    route === 'brand' ||
    route === 'showcase' ||
    route === 'security' ||
    route === 'privacy' ||
    route === 'terms' ||
    route === 'pricing' ||
    route === 'changelog' ||
    route === 'contact'
  ) {
    return route;
  }
  return null;
}

type MonitorFilter = 'ALL' | 'UP' | 'DOWN' | 'PAUSED';

function PulseWatchApp() {
  const initialStatus = parseInitialStatusRoute();
  const [publicRouteSlug, setPublicRouteSlug] = useState<string | null>(initialStatus.slug);
  const [publicRouteIncidentId, setPublicRouteIncidentId] = useState<string | null>(initialStatus.incidentId);
  const [publicRoute, setPublicRoute] = useState<PublicRoute>(getInitialPublicRoute);
  const [signedInPublicPage, setSignedInPublicPage] = useState<SignedInPublicPage | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [emailVerified, setEmailVerified] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);

  const [monitors, setMonitors] = useState<Monitor[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [maintenanceWindows, setMaintenanceWindows] = useState<MaintenanceWindow[]>([]);
  const [channels, setChannels] = useState<AlertChannel[]>([]);
  const [deliveries, setDeliveries] = useState<AlertDelivery[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKeyRecord[]>([]);
  const [workspaceInvites, setWorkspaceInvites] = useState<WorkspaceInvite[]>([]);
  const [incomingInvites, setIncomingInvites] = useState<WorkspaceInvite[]>([]);
  const [dismissedInviteIds, setDismissedInviteIds] = useState<string[]>([]);
  const [myMemberships, setMyMemberships] = useState<WorkspaceMember[]>([]);
  const [workspaceMembers, setWorkspaceMembers] = useState<WorkspaceMember[]>([]);
  const [activeWorkspaceOwnerId, setActiveWorkspaceOwnerId] = useState<string | null>(null);
  const [acceptingInviteId, setAcceptingInviteId] = useState<string | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [subscribers, setSubscribers] = useState<StatusSubscriber[]>([]);
  const [hasMoreIncidents, setHasMoreIncidents] = useState(false);
  const [loadingMoreIncidents, setLoadingMoreIncidents] = useState(false);
  const [hasMoreDeliveries, setHasMoreDeliveries] = useState(false);
  const [loadingMoreDeliveries, setLoadingMoreDeliveries] = useState(false);
  const [hasMoreAuditLogs, setHasMoreAuditLogs] = useState(false);
  const [loadingMoreAuditLogs, setLoadingMoreAuditLogs] = useState(false);
  const [hasMoreSubscribers, setHasMoreSubscribers] = useState(false);
  const [loadingMoreSubscribers, setLoadingMoreSubscribers] = useState(false);
  const incidentsCursorRef = useRef<FirestoreCursor>(null);
  const olderIncidentsRef = useRef<Incident[]>([]);
  const deliveriesCursorRef = useRef<FirestoreCursor>(null);
  const olderDeliveriesRef = useRef<AlertDelivery[]>([]);
  const auditCursorRef = useRef<FirestoreCursor>(null);
  const olderAuditRef = useRef<AuditLogEntry[]>([]);
  const subscribersCursorRef = useRef<FirestoreCursor>(null);
  const olderSubscribersRef = useRef<StatusSubscriber[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [profileError, setProfileError] = useState('');
  const [bannerError, setBannerError] = useState('');
  const [toast, setToast] = useState<{ title: string; body: string; incidentId?: string } | null>(null);
  const [allClearCelebration, setAllClearCelebration] = useState<{
    nonce: number;
    resolvedCount: number;
  } | null>(null);
  const [workerActiveCount, setWorkerActiveCount] = useState(0);

  const [section, setSection] = useState<NavSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedMonitorId, setSelectedMonitorId] = useState<string | null>(null);
  const [selectedIncidentId, setSelectedIncidentId] = useState<string | null>(null);
  const [mobileDeepLinkNonce, setMobileDeepLinkNonce] = useState(0);
  const [previewRefreshNonce, setPreviewRefreshNonce] = useState(0);
  const [modalMonitor, setModalMonitor] = useState<Monitor | null | undefined>(undefined);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [shortcutsModalOpen, setShortcutsModalOpen] = useState(false);
  const [checkingMonitorId, setCheckingMonitorId] = useState<string | null>(null);
  const [loadingSamples, setLoadingSamples] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [searchQuery, setSearchQuery] = useState('');
  const [monitorFilter, setMonitorFilter] = useState<MonitorFilter>('ALL');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [monitorVisibleCount, setMonitorVisibleCount] = useState(20);
  const [bulkSelectedIds, setBulkSelectedIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkTagInput, setBulkTagInput] = useState('');
  const [bulkGroupInput, setBulkGroupInput] = useState('');
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [importText, setImportText] = useState('');
  const [importErr, setImportErr] = useState('');
  const [importBusy, setImportBusy] = useState(false);
  const [range, setRange] = useState<TimeRange>('24h');
  const [soundAlertsEnabled, setSoundAlertsEnabledState] = useState<boolean>(() =>
    getSoundAlertsEnabled(),
  );
  const [consoleTheme, setConsoleThemeState] = useState<ConsoleTheme>(() => getConsoleTheme());
  const [timeZone, setTimeZoneState] = useState<string>(() => getPreferredTimezone());

  const seenPushIdsRef = useRef<Set<string>>(new Set());
  const seenOpenIncidentIdsRef = useRef<Set<string>>(new Set());
  const prevActiveIncidentIdsRef = useRef<Set<string>>(new Set());
  const incidentsLoadedRef = useRef(false);
  const soundAlertsEnabledRef = useRef(soundAlertsEnabled);
  const schedulerBusyRef = useRef<Set<string>>(new Set());
  const reconcilingRef = useRef(false);

  useEffect(() => {
    soundAlertsEnabledRef.current = soundAlertsEnabled;
  }, [soundAlertsEnabled]);

  const handleToggleSoundAlerts = (enabled: boolean) => {
    setSoundAlertsEnabledState(enabled);
    setSoundAlertsEnabled(enabled);
  };

  const handleChangeTheme = (theme: ConsoleTheme) => {
    setConsoleThemeState(theme);
    setConsoleTheme(theme);
  };

  const handleChangeTimeZone = (tz: string) => {
    setTimeZoneState(tz);
    setPreferredTimezone(tz);
  };
  const authGenRef = useRef(0);
  const gChordTimerRef = useRef<number | null>(null);
  const gChordActiveRef = useRef(false);
  const latestStateRef = useRef({ profile, monitors, incidents, channels, maintenanceWindows, apiKeys });

  useEffect(() => {
    latestStateRef.current = { profile, monitors, incidents, channels, maintenanceWindows, apiKeys };
  }, [profile, monitors, incidents, channels, maintenanceWindows, apiKeys]);

  const effectiveOwnerId = activeWorkspaceOwnerId ?? user?.uid ?? '';
  const isOwnWorkspace = !user || !activeWorkspaceOwnerId || activeWorkspaceOwnerId === user.uid;
  const activeMembership = useMemo(
    () => (isOwnWorkspace ? null : myMemberships.find((m) => m.ownerId === effectiveOwnerId) ?? null),
    [effectiveOwnerId, isOwnWorkspace, myMemberships],
  );
  const activeRole: TeamRole = isOwnWorkspace ? 'OWNER' : activeMembership?.role ?? 'VIEWER';
  const canManageResources = activeRole === 'OWNER';
  const canAckOrResolve = activeRole === 'OWNER' || activeRole === 'MEMBER';

  // Fall back cleanly if a shared workspace membership is revoked
  useEffect(() => {
    if (activeWorkspaceOwnerId && user && activeWorkspaceOwnerId !== user.uid) {
      if (!myMemberships.some((m) => m.ownerId === activeWorkspaceOwnerId)) {
        setActiveWorkspaceOwnerId(null);
      }
    }
  }, [activeWorkspaceOwnerId, myMemberships, user]);

  // Global keyboard shortcuts (Cmd/Ctrl+K, N, ?, G then O/M/I/S/C/A/T)
  useEffect(() => {
    if (!authReady || !user || !emailVerified || !profile || publicRouteSlug || signedInPublicPage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
        return;
      }
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isTyping || e.metaKey || e.ctrlKey || e.altKey) return;
      if (modalMonitor !== undefined || showImportModal || commandPaletteOpen) return;

      const key = e.key.toLowerCase();
      if (gChordActiveRef.current) {
        gChordActiveRef.current = false;
        if (gChordTimerRef.current) {
          window.clearTimeout(gChordTimerRef.current);
          gChordTimerRef.current = null;
        }
        const goMap: Record<string, NavSection> = {
          o: 'overview',
          m: 'monitors',
          i: 'incidents',
          s: 'status-page',
          c: 'channels',
          a: 'api-keys',
          t: 'team',
        };
        const dest = goMap[key];
        if (dest) {
          if (!isOwnWorkspace && ['status-page', 'channels', 'api-keys', 'team', 'audit', 'settings'].includes(dest)) {
            return;
          }
          e.preventDefault();
          setSection(dest);
          if (dest !== 'monitors') setSelectedMonitorId(null);
        }
        return;
      }

      if (key === 'g') {
        gChordActiveRef.current = true;
        if (gChordTimerRef.current) window.clearTimeout(gChordTimerRef.current);
        gChordTimerRef.current = window.setTimeout(() => {
          gChordActiveRef.current = false;
          gChordTimerRef.current = null;
        }, 1200);
      } else if (key === 'n' && canManageResources) {
        e.preventDefault();
        setModalMonitor(null);
      } else if (e.key === '?') {
        e.preventDefault();
        setShortcutsModalOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (gChordTimerRef.current) window.clearTimeout(gChordTimerRef.current);
    };
  }, [authReady, user, emailVerified, profile, publicRouteSlug, signedInPublicPage, modalMonitor, showImportModal, commandPaletteOpen, canManageResources, isOwnWorkspace]);

  // Browser back/forward support for /status/:slug and public routes
  useEffect(() => {
    const onPop = () => {
      const nextStatus = parseInitialStatusRoute();
      const nextRoute = getInitialPublicRoute();
      setPublicRouteSlug(nextStatus.slug);
      setPublicRouteIncidentId(nextStatus.incidentId);
      setPublicRoute(nextRoute);
      setSignedInPublicPage(nextStatus.slug ? null : toSignedInPublicPage(nextRoute));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Keep page titles synced with active route
  useEffect(() => {
    const isViewing = (route: PublicRoute) =>
      signedInPublicPage === route || (!user && publicRoute === route);

    if (publicRouteSlug === 'demo') {
      document.title = 'Live Demo Status Page — PulseWatch';
    } else if (publicRouteSlug) {
      document.title = `${publicRouteSlug} Status — PulseWatch`;
    } else if (isViewing('docs')) {
      document.title = 'Docs & Webhook Guides — PulseWatch';
    } else if (isViewing('brand')) {
      document.title = 'Brand Kit & Logos — PulseWatch';
    } else if (isViewing('showcase')) {
      document.title = 'Public Status Showcase — PulseWatch';
    } else if (isViewing('pricing')) {
      document.title = 'Pricing — PulseWatch';
    } else if (isViewing('changelog')) {
      document.title = 'Changelog — PulseWatch';
    } else if (isViewing('contact')) {
      document.title = 'Contact Support — PulseWatch';
    } else if (isViewing('privacy')) {
      document.title = 'Privacy Policy — PulseWatch';
    } else if (isViewing('terms')) {
      document.title = 'Terms of Service — PulseWatch';
    } else if (isViewing('security')) {
      document.title = 'Security & Architecture — PulseWatch';
    } else if (!user && publicRoute === 'login') {
      document.title = 'Sign in — PulseWatch';
    } else if (!user && publicRoute === 'signup') {
      document.title = 'Create account — PulseWatch';
    } else if (!user && publicRoute === 'reset-password') {
      document.title = 'Reset password — PulseWatch';
    } else if (!user && publicRoute === 'not-found') {
      document.title = 'Page Not Found — PulseWatch';
    } else {
      document.title = 'PulseWatch — Calm API Uptime & Status Pages';
    }
  }, [publicRouteSlug, publicRoute, signedInPublicPage, user]);

  function openSignedInPublicPage(page: SignedInPublicPage) {
    window.history.pushState({}, '', routeToPath(page));
    setPublicRouteSlug(null);
    setSignedInPublicPage(page);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }

  function closeSignedInPublicPage(targetSection?: NavSection) {
    window.history.pushState({}, '', '/');
    setPublicRouteSlug(null);
    setSignedInPublicPage(null);
    if (targetSection) {
      setSection(targetSection);
      if (targetSection !== 'monitors') setSelectedMonitorId(null);
    }
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }

  function navigateToStatusSlug(slug: string, incidentId: string | null = null) {
    const clean = slug.toLowerCase();
    const path = incidentId
      ? `/status/${clean}/incidents/${encodeURIComponent(incidentId)}`
      : `/status/${clean}`;
    window.history.pushState({}, '', path);
    setPublicRouteSlug(clean);
    setPublicRouteIncidentId(incidentId);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }

  function navigatePublicRoute(route: PublicRoute) {
    window.history.pushState({}, '', routeToPath(route));
    setPublicRouteSlug(null);
    setPublicRouteIncidentId(null);
    setPublicRoute(route);
    setSignedInPublicPage(null);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }

  function exitPublicRoute() {
    if (user && signedInPublicPage) {
      window.history.pushState({}, '', routeToPath(signedInPublicPage));
    } else if (user) {
      window.history.pushState({}, '', '/');
    } else {
      window.history.pushState({}, '', routeToPath(publicRoute));
    }
    setPublicRouteSlug(null);
    setPublicRouteIncidentId(null);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }

  // Keep relative timestamps ticking smoothly on overview
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);

  async function loadVerifiedUserProfile(nextUser: User, gen: number) {
    setProfileError('');
    setBannerError('');
    try {
      const p = await ensureUserProfile(
        nextUser.uid,
        nextUser.email ?? '',
        nextUser.displayName ?? '',
      );
      if (gen === authGenRef.current) {
        setProfile(p);
      }
    } catch (err) {
      if (gen === authGenRef.current) {
        const message = formatUserError(err, 'Unable to load user profile.');
        setProfileError(message);
        setBannerError(message);
      }
    }
  }

  // Firebase Auth listener with race guard, email verification gate, and full state reset on sign-out
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      const gen = ++authGenRef.current;
      setUser(nextUser);
      setEmailVerified(Boolean(nextUser?.emailVerified));
      if (nextUser) {
        if (nextUser.emailVerified) {
          await loadVerifiedUserProfile(nextUser, gen);
        } else {
          setProfile(null);
          setProfileError('');
          setLoadingData(false);
        }
      } else {
        setProfile(null);
        setProfileError('');
        setSignedInPublicPage(null);
        setMonitors([]);
        setIncidents([]);
        setMaintenanceWindows([]);
        setChannels([]);
        setDeliveries([]);
        setApiKeys([]);
        setWorkspaceInvites([]);
        setIncomingInvites([]);
        setDismissedInviteIds([]);
        setMyMemberships([]);
        setWorkspaceMembers([]);
        setActiveWorkspaceOwnerId(null);
        setAuditLogs([]);
        setSubscribers([]);
        setHasMoreIncidents(false);
        setHasMoreDeliveries(false);
        setHasMoreAuditLogs(false);
        setHasMoreSubscribers(false);
        incidentsCursorRef.current = null;
        olderIncidentsRef.current = [];
        deliveriesCursorRef.current = null;
        olderDeliveriesRef.current = [];
        auditCursorRef.current = null;
        olderAuditRef.current = [];
        subscribersCursorRef.current = null;
        olderSubscribersRef.current = [];
        clearPublicOverallStatusCache();
        setSelectedMonitorId(null);
        setSelectedIncidentId(null);
        setModalMonitor(undefined);
        setSearchQuery('');
        setMonitorFilter('ALL');
        setSelectedTag(null);
        setBulkSelectedIds([]);
        setConfirmBulkDelete(false);
        setWorkerActiveCount(0);
        setToast(null);
        setAllClearCelebration(null);
        setBannerError('');
        setSection('overview');
        seenPushIdsRef.current.clear();
        seenOpenIncidentIdsRef.current.clear();
        prevActiveIncidentIdsRef.current.clear();
        incidentsLoadedRef.current = false;
        schedulerBusyRef.current.clear();
        setLoadingData(false);
      }
      if (gen === authGenRef.current) {
        setAuthReady(true);
      }
    });
    return unsub;
  }, []);

  // Firestore real-time subscriptions gated on authenticated & verified user (supports shared workspace switching)
  useEffect(() => {
    if (!authReady || !user || !emailVerified || !effectiveOwnerId) return;
    setLoadingData(true);
    setSelectedMonitorId(null);
    setSelectedIncidentId(null);
    setBulkSelectedIds([]);
    incidentsCursorRef.current = null;
    olderIncidentsRef.current = [];
    deliveriesCursorRef.current = null;
    olderDeliveriesRef.current = [];
    seenPushIdsRef.current.clear();
    seenOpenIncidentIdsRef.current.clear();
    prevActiveIncidentIdsRef.current.clear();
    incidentsLoadedRef.current = false;
    let firstLoaded = false;

    const unsubMonitors = subscribeMonitors(
      effectiveOwnerId,
      (rows) => {
        setMonitors(rows);
        if (!firstLoaded) {
          firstLoaded = true;
          setLoadingData(false);
        }
      },
      (err) => setBannerError(formatUserError(err, 'Unable to sync monitors.')),
    );
    const unsubIncidents = subscribeIncidents(
      effectiveOwnerId,
      (rows, cursor, hasMore) => {
        const freshOpens = rows.filter(
          (i) => i.status === 'OPEN' && !seenOpenIncidentIdsRef.current.has(i.id),
        );
        if (incidentsLoadedRef.current && freshOpens.length > 0) {
          if (soundAlertsEnabledRef.current) {
            void playCriticalOutageChime();
          }
          if (getDesktopNotifyEnabled()) {
            const first = freshOpens[0];
            sendDesktopNotification(
              `PulseWatch DOWN: ${first.monitorName}`,
              first.rootCauseMessage || 'Critical outage incident opened.',
            );
          }
        }
        const prevActiveIds = prevActiveIncidentIdsRef.current;
        const currentActiveIds = new Set(
          rows.filter((i) => i.status !== 'RESOLVED').map((i) => i.id),
        );
        if (
          incidentsLoadedRef.current &&
          prevActiveIds.size > 0 &&
          currentActiveIds.size === 0 &&
          rows.some((i) => prevActiveIds.has(i.id) && i.status === 'RESOLVED')
        ) {
          setAllClearCelebration({ nonce: Date.now(), resolvedCount: prevActiveIds.size });
        }
        prevActiveIncidentIdsRef.current = currentActiveIds;
        seenOpenIncidentIdsRef.current = new Set(rows.filter((i) => i.status === 'OPEN').map((i) => i.id));
        incidentsLoadedRef.current = true;
        if (olderIncidentsRef.current.length === 0) {
          incidentsCursorRef.current = cursor;
          setHasMoreIncidents(hasMore);
        }
        setIncidents(mergeById(rows, olderIncidentsRef.current));
      },
      (err) => setBannerError(formatUserError(err, 'Unable to sync incidents.')),
    );
    const unsubMaintenance = subscribeMaintenanceWindows(effectiveOwnerId, setMaintenanceWindows, (err) =>
      setBannerError(formatUserError(err, 'Unable to sync maintenance windows.')),
    );
    const unsubChannels = isOwnWorkspace
      ? subscribeAlertChannels(user.uid, setChannels, (err) =>
          setBannerError(formatUserError(err, 'Unable to sync alert channels.')),
        )
      : () => setChannels([]);
    if (!isOwnWorkspace) setChannels([]);

    const unsubDeliveries = subscribeAlertDeliveries(
      effectiveOwnerId,
      (rows, cursor, hasMore) => {
        if (seenPushIdsRef.current.size > 0) {
          const fresh = rows.find(
            (r) => r.channelType === 'PUSH' && !r.isRead && !seenPushIdsRef.current.has(r.id),
          );
          if (fresh) {
            setToast({
              title: fresh.title,
              body: fresh.body,
              incidentId: fresh.incidentId || undefined,
            });
          }
        }
        rows.forEach((r) => seenPushIdsRef.current.add(r.id));
        if (olderDeliveriesRef.current.length === 0) {
          deliveriesCursorRef.current = cursor;
          setHasMoreDeliveries(hasMore);
        }
        setDeliveries(mergeById(rows, olderDeliveriesRef.current));
      },
      (err) => setBannerError(formatUserError(err, 'Unable to sync alert deliveries.')),
    );

    return () => {
      unsubMonitors();
      unsubIncidents();
      unsubMaintenance();
      unsubChannels();
      unsubDeliveries();
    };
  }, [authReady, user, emailVerified, effectiveOwnerId, isOwnWorkspace]);

  // Keep own API key hashes loaded so the server worker authenticates /api/v1/* requests immediately
  useEffect(() => {
    if (!authReady || !user || !emailVerified) return;
    return subscribeApiKeys(user.uid, setApiKeys, (err) =>
      setBannerError(formatUserError(err, 'Unable to sync API keys.')),
    );
  }, [authReady, user, emailVerified]);

  // Subscribe to pending invites sent to this user's verified email & workspaces they belong to
  useEffect(() => {
    if (!authReady || !user || !emailVerified) return;
    const unsubInv = user.email
      ? subscribeIncomingInvites(user.email, setIncomingInvites, () => {})
      : () => {};
    const unsubMem = subscribeMyMemberships(user.uid, setMyMemberships, () => {});
    return () => {
      unsubInv();
      unsubMem();
    };
  }, [authReady, user, emailVerified]);

  useEffect(() => {
    if (!authReady || !user || !emailVerified || section !== 'team') return;
    const unsubInv = subscribeWorkspaceInvites(user.uid, setWorkspaceInvites, (err) =>
      setBannerError(formatUserError(err, 'Unable to sync team invites.')),
    );
    const unsubMem = subscribeWorkspaceMembers(user.uid, setWorkspaceMembers, (err) =>
      setBannerError(formatUserError(err, 'Unable to sync team members.')),
    );
    return () => {
      unsubInv();
      unsubMem();
    };
  }, [authReady, user, emailVerified, section]);

  useEffect(() => {
    if (!authReady || !user || !emailVerified || section !== 'audit') return;
    auditCursorRef.current = null;
    olderAuditRef.current = [];
    setHasMoreAuditLogs(false);
    return subscribeAuditLogs(
      user.uid,
      (rows, cursor, hasMore) => {
        if (olderAuditRef.current.length === 0) {
          auditCursorRef.current = cursor;
          setHasMoreAuditLogs(hasMore);
        }
        setAuditLogs(mergeById(rows, olderAuditRef.current));
      },
      (err) => setBannerError(formatUserError(err, 'Unable to sync audit logs.')),
    );
  }, [authReady, user, emailVerified, section]);

  // Subscribe to public status page email subscribers only when viewing Status Page Studio
  useEffect(() => {
    if (!authReady || !user || !emailVerified || !profile?.statusSlug || section !== 'status-page') return;
    subscribersCursorRef.current = null;
    olderSubscribersRef.current = [];
    setHasMoreSubscribers(false);
    return subscribeStatusSubscribers(
      profile.statusSlug,
      user.uid,
      (rows, cursor, hasMore) => {
        if (olderSubscribersRef.current.length === 0) {
          subscribersCursorRef.current = cursor;
          setHasMoreSubscribers(hasMore);
        }
        setSubscribers(mergeById(rows, olderSubscribersRef.current));
      },
      (err) => setBannerError(formatUserError(err, 'Unable to sync subscribers.')),
    );
  }, [authReady, user, emailVerified, profile?.statusSlug, section]);

  // Register own workspace monitors, channels, policy, API keys, and incidents with server background worker
  useEffect(() => {
    if (!authReady || !user || !profile || loadingData || !isOwnWorkspace) return;
    const timeout = setTimeout(() => {
      void syncServerWorker(profile, monitors, channels, maintenanceWindows, apiKeys, incidents).then((status) => {
        if (status) {
          setWorkerActiveCount(status.activeMonitors);
        }
      });
    }, 800);
    return () => clearTimeout(timeout);
  }, [authReady, user, profile, monitors, channels, maintenanceWindows, apiKeys, incidents, loadingData, isOwnWorkspace]);

  // Reconcile server-side background worker events (only for owner workspace)
  useEffect(() => {
    if (!authReady || !user || !profile || loadingData || !isOwnWorkspace) return;
    let cancelled = false;
    const drain = async () => {
      const live = latestStateRef.current;
      if (!live.profile || cancelled || reconcilingRef.current) return;
      reconcilingRef.current = true;
      try {
        const res = await drainServerWorkerResults();
        if (!res || cancelled) return;
        setWorkerActiveCount(res.activeMonitors);
        if (res.apiKeyUsage && Object.keys(res.apiKeyUsage).length > 0) {
          void persistApiKeyUsage(res.apiKeyUsage, live.apiKeys);
        }
        if (res.events.length > 0 && live.monitors.length > 0) {
          await reconcileWorkerEvents(
            live.profile,
            res.events,
            live.monitors,
            live.incidents,
            live.maintenanceWindows,
          );
        }
      } finally {
        reconcilingRef.current = false;
      }
    };
    void drain();
    const timer = setInterval(() => {
      void drain();
    }, 15_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [authReady, user, profile?.uid, loadingData, isOwnWorkspace]);

  // Auto-dismiss transient toast after 8s
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(t);
  }, [toast]);

  // Auto-dismiss all-clear celebration overlay after lifecycle completes
  useEffect(() => {
    if (!allClearCelebration) return;
    const t = setTimeout(() => setAllClearCelebration(null), 4800);
    return () => clearTimeout(t);
  }, [allClearCelebration]);

  // Aggregated dashboard metrics
  const overallStatus = useMemo(
    () => computeOverallStatus(monitors, maintenanceWindows, nowMs),
    [monitors, maintenanceWindows, nowMs],
  );
  const overallMeta = OverallStatusBannerLabel(overallStatus);
  const activeIncidents = useMemo(
    () => incidents.filter((i) => i.status !== 'RESOLVED'),
    [incidents],
  );
  const activeMaintenanceCount = useMemo(
    () => maintenanceWindows.filter((w) => isWindowActiveAt(w, nowMs)).length,
    [maintenanceWindows, nowMs],
  );
  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const m of monitors) {
      for (const t of m.tags ?? []) set.add(t);
    }
    return Array.from(set).sort();
  }, [monitors]);
  const existingGroups = useMemo(() => {
    const set = new Set<string>();
    for (const m of monitors) {
      if (m.componentGroup?.trim()) set.add(m.componentGroup.trim());
    }
    return Array.from(set).sort();
  }, [monitors]);
  const combinedLatencies = useMemo(
    () => monitors.flatMap((m) => m.recentLatencies),
    [monitors],
  );
  const percentiles = useMemo(
    () => calculateLatencyPercentiles(combinedLatencies),
    [combinedLatencies],
  );
  const avgUptime = useMemo(() => {
    if (monitors.length === 0) return 100;
    const sum = monitors.reduce(
      (acc, m) => acc + calculateUptimePercentage(m.dailyHistory, range, m.recentLatencies),
      0,
    );
    return sum / monitors.length;
  }, [monitors, range]);

  const filteredMonitors = useMemo(() => {
    return monitors.filter((m) => {
      if (monitorFilter === 'PAUSED' && !m.isPaused) return false;
      if (monitorFilter === 'UP' && (m.isPaused || m.currentStatus !== 'UP')) return false;
      if (monitorFilter === 'DOWN' && m.currentStatus !== 'DOWN') return false;
      if (selectedTag && !(m.tags ?? []).includes(selectedTag)) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const tagMatch = (m.tags ?? []).some((t) => t.toLowerCase().includes(q));
        const groupMatch = (m.componentGroup ?? '').toLowerCase().includes(q);
        return (
          m.name.toLowerCase().includes(q) ||
          m.url.toLowerCase().includes(q) ||
          tagMatch ||
          groupMatch
        );
      }
      return true;
    });
  }, [monitors, monitorFilter, selectedTag, searchQuery]);

  const selectedMonitor = useMemo(
    () => (selectedMonitorId ? monitors.find((m) => m.id === selectedMonitorId) ?? null : null),
    [monitors, selectedMonitorId],
  );

  const unreadPushCount = useMemo(
    () => deliveries.filter((d) => d.channelType === 'PUSH' && !d.isRead).length,
    [deliveries],
  );

  // Public status page view bypasses authentication entirely (including /status/demo)
  if (publicRouteSlug) {
    return (
      <PublicStatusPageView
        slug={publicRouteSlug}
        initialIncidentId={publicRouteIncidentId}
        isSignedIn={Boolean(user)}
        onExit={exitPublicRoute}
        onGetStarted={() => {
          if (user) {
            closeSignedInPublicPage();
          } else {
            navigatePublicRoute('signup');
          }
        }}
        onNavigatePublic={(route) => {
          const overlay = toSignedInPublicPage(route);
          if (user && overlay) {
            openSignedInPublicPage(overlay);
          } else if (user) {
            closeSignedInPublicPage();
          } else {
            navigatePublicRoute(route);
          }
        }}
      />
    );
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#07090D] flex items-center justify-center text-[#94A3B8] text-sm">
        Loading PulseWatch...
      </div>
    );
  }

  // Unauthenticated public website routes
  if (!user) {
    const isLegal =
      publicRoute === 'security' || publicRoute === 'privacy' || publicRoute === 'terms';
    return (
      <PublicShell
        activeRoute={publicRoute}
        onNavigate={navigatePublicRoute}
        onOpenDemo={() => navigateToStatusSlug('demo')}
      >
        {publicRoute === 'showcase' ? (
          <ShowcaseView
            onOpenStatusSlug={navigateToStatusSlug}
            onNavigate={navigatePublicRoute}
          />
        ) : publicRoute === 'pricing' ? (
          <PricingView
            onNavigate={navigatePublicRoute}
            onStartAuth={(mode) => navigatePublicRoute(mode)}
          />
        ) : publicRoute === 'changelog' ? (
          <ChangelogView />
        ) : publicRoute === 'contact' ? (
          <ContactView />
        ) : publicRoute === 'docs' ? (
          <DocsView
            onNavigate={navigatePublicRoute}
            onOpenDemo={() => navigateToStatusSlug('demo')}
          />
        ) : publicRoute === 'brand' ? (
          <BrandKitView />
        ) : isLegal ? (
          <SecurityLegalView
            initialTab={publicRoute}
            onTabChange={(tab) => navigatePublicRoute(tab)}
          />
        ) : publicRoute === 'login' || publicRoute === 'signup' || publicRoute === 'reset-password' ? (
          <AuthScreen
            key={publicRoute}
            initialMode={publicRoute === 'reset-password' ? 'reset' : publicRoute}
            onSwitchRoute={navigatePublicRoute}
          />
        ) : publicRoute === 'not-found' ? (
          <NotFoundView onNavigate={navigatePublicRoute} />
        ) : (
          <AuthLanding
            onOpenStatusSlug={navigateToStatusSlug}
            onNavigate={navigatePublicRoute}
          />
        )}
      </PublicShell>
    );
  }

  // Email verification checkpoint for newly signed-up email/password accounts
  if (!emailVerified) {
    return (
      <VerifyEmailScreen
        user={user}
        onVerified={async () => {
          const gen = ++authGenRef.current;
          setEmailVerified(true);
          await loadVerifiedUserProfile(user, gen);
        }}
        onSignOut={async () => {
          await logOut();
          navigatePublicRoute('home');
        }}
      />
    );
  }

  if (!profile) {
    if (profileError) {
      return (
        <div className="min-h-screen bg-[#07090D] flex items-center justify-center p-6">
          <div className="ops-panel-elevated rounded-2xl max-w-md w-full p-6 space-y-4 text-center">
            <div className="w-10 h-10 rounded-full bg-[#DC2626]/15 border border-[#DC2626]/30 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-5 h-5 text-[#F87171]" />
            </div>
            <div className="space-y-1.5">
              <h1 className="font-display text-lg font-semibold text-white">Unable to load workspace</h1>
              <p className="text-xs text-[#94A3B8] leading-relaxed">{profileError}</p>
            </div>
            <div className="flex items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => {
                  const gen = ++authGenRef.current;
                  void loadVerifiedUserProfile(user, gen);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry
              </button>
              <button
                type="button"
                onClick={async () => {
                  await logOut();
                  navigatePublicRoute('home');
                }}
                className="px-4 py-2 text-xs font-medium border border-white/[0.12] hover:bg-[#141923] text-[#CBD5E1] rounded-lg"
              >
                Sign out
              </button>
            </div>
          </div>
        </div>
      );
    }
    return (
      <div className="min-h-screen bg-[#07090D] flex items-center justify-center text-[#94A3B8] text-sm">
        Preparing your workspace...
      </div>
    );
  }

  // Signed-in overlay reusing the upgraded PublicShell for Docs, Showcase, and Legal
  if (signedInPublicPage) {
    const isLegalOverlay =
      signedInPublicPage === 'security' ||
      signedInPublicPage === 'privacy' ||
      signedInPublicPage === 'terms';
    return (
      <PublicShell
        activeRoute={signedInPublicPage}
        isSignedInOverlay
        onBackToConsole={() => closeSignedInPublicPage()}
        onOpenDemo={() => navigateToStatusSlug('demo')}
        onNavigate={(route) => {
          const overlay = toSignedInPublicPage(route);
          if (overlay) {
            openSignedInPublicPage(overlay);
          } else {
            closeSignedInPublicPage();
          }
        }}
      >
        {signedInPublicPage === 'docs' ? (
          <DocsView
            isSignedIn
            onNavigate={() => closeSignedInPublicPage()}
            onOpenDemo={() => navigateToStatusSlug('demo')}
          />
        ) : signedInPublicPage === 'brand' ? (
          <BrandKitView />
        ) : signedInPublicPage === 'pricing' ? (
          <PricingView
            onNavigate={(r) => {
              const overlay = toSignedInPublicPage(r);
              if (overlay) openSignedInPublicPage(overlay);
              else closeSignedInPublicPage();
            }}
            onStartAuth={() => closeSignedInPublicPage()}
          />
        ) : signedInPublicPage === 'changelog' ? (
          <ChangelogView />
        ) : signedInPublicPage === 'contact' ? (
          <ContactView />
        ) : isLegalOverlay ? (
          <SecurityLegalView
            initialTab={signedInPublicPage}
            onTabChange={(tab) => openSignedInPublicPage(tab)}
          />
        ) : (
          <ShowcaseView
            isSignedIn
            onOpenStatusSlug={navigateToStatusSlug}
            onNavigate={() => closeSignedInPublicPage('status-page')}
          />
        )}
      </PublicShell>
    );
  }

  // Guided first-monitor wizard strictly for brand-new accounts until completed or skipped
  if (!loadingData && profile.onboardingCompleted === false) {
    return (
      <OnboardingWizard
        profile={profile}
        onCreateMonitor={async (input) => {
          const created = await createMonitor(profile, input, monitors, maintenanceWindows);
          void handleRunCheck(created, undefined, [...monitors, created]);
          return created;
        }}
        onCreateChannel={(input) => createAlertChannel(profile, input)}
        onSaveStatusPage={async (updates) => {
          const updated = await updateUserSettings(
            profile,
            updates,
            monitors,
            incidents,
            maintenanceWindows,
          );
          setProfile(updated);
          setToast({
            title: 'Workspace ready',
            body: `Status page published at /status/${updated.statusSlug}.`,
          });
        }}
        onSkip={async () => {
          const updated = await completeUserOnboarding(profile);
          setProfile(updated);
        }}
        onOpenStatusPage={async (slug) => {
          const updated = await completeUserOnboarding(profile);
          setProfile(updated);
          navigateToStatusSlug(slug);
        }}
      />
    );
  }

  async function handleSaveMonitor(input: MonitorInput) {
    if (!profile) return;
    if (modalMonitor) {
      await updateMonitorConfig(profile, modalMonitor, input, monitors, maintenanceWindows);
      void logAuditEvent(profile, 'monitor.updated', input.name, input.url);
      setToast({ title: 'Monitor updated', body: `${input.name} configuration saved.` });
    } else {
      const created = await createMonitor(profile, input, monitors, maintenanceWindows);
      void logAuditEvent(profile, 'monitor.created', created.name, created.url);
      setToast({ title: 'Monitor created', body: `${created.name} added to monitoring.` });
      // Include newly created monitor immediately to prevent stale snapshot race
      void handleRunCheck(created, undefined, [...monitors, created]);
    }
  }

  async function handleRunCheck(
    mon: Monitor,
    simulated?: { code: string; message: string; statusCode?: number },
    overrideMonitors?: Monitor[],
  ) {
    const live = latestStateRef.current;
    const activeProfile = live.profile ?? profile;
    if (!activeProfile) return;
    if (schedulerBusyRef.current.has(mon.id)) return;
    schedulerBusyRef.current.add(mon.id);
    setCheckingMonitorId(mon.id);
    setBannerError('');
    try {
      const allMons = overrideMonitors ?? live.monitors;
      const result = await runMonitorCheck(
        activeProfile,
        mon,
        allMons,
        live.incidents,
        live.channels,
        simulated,
        live.maintenanceWindows,
      );
      if (result.transition === 'MAINTENANCE') {
        setToast({
          title: `Maintenance · ${mon.name}`,
          body: 'Check recorded during active maintenance window. Alerting suppressed.',
        });
      } else if (result.transition === 'STRIKE_1') {
        const thresh = mon.failureThreshold ?? 2;
        const strikeCount = Math.min(thresh, mon.consecutiveFailures + 1);
        setToast({
          title: `Strike ${strikeCount}/${thresh} · ${mon.name}`,
          body: 'Failure detected. Anti-flapping rule suppressed alerting pending threshold confirmation.',
        });
      } else if (result.transition === 'INCIDENT_OPENED') {
        const thresh = mon.failureThreshold ?? 2;
        setToast({
          title: `DOWN: ${mon.name}`,
          body: `${thresh} consecutive failures confirmed. Incident opened and alerts dispatched.`,
          incidentId: result.openedIncidentId,
        });
      } else if (result.transition === 'INCIDENT_RESOLVED') {
        setToast({
          title: `RESOLVED: ${mon.name}`,
          body: 'Passing health check restored service and auto-resolved the incident.',
        });
      }
    } catch (err) {
      setBannerError(formatUserError(err, 'Health check execution failed.'));
    } finally {
      schedulerBusyRef.current.delete(mon.id);
      setCheckingMonitorId(null);
    }
  }

  async function handleBulkAction(action: 'pause' | 'resume' | 'check' | 'delete') {
    if (!profile || bulkSelectedIds.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    setBannerError('');
    const targets = monitors.filter((m) => bulkSelectedIds.includes(m.id));
    try {
      if (action === 'pause' || action === 'resume') {
        const paused = action === 'pause';
        let working = [...monitors];
        for (const mon of targets) {
          await setMonitorPausedState(profile, mon, paused, working, maintenanceWindows);
          const nextStatus = paused
            ? 'PAUSED'
            : mon.consecutiveFailures >= (mon.failureThreshold ?? 2)
              ? 'DOWN'
              : mon.lastCheckedAt === 0
                ? 'PENDING'
                : 'UP';
          working = working.map((m) =>
            m.id === mon.id ? { ...m, isPaused: paused, currentStatus: nextStatus } : m,
          );
        }
        setToast({
          title: paused ? 'Monitors paused' : 'Monitors resumed',
          body: `Updated ${targets.length} selected ${targets.length === 1 ? 'monitor' : 'monitors'}.`,
        });
      } else if (action === 'check') {
        const runnable = targets.filter((m) => !m.isPaused);
        for (const mon of runnable) {
          await handleRunCheck(mon);
        }
        if (runnable.length > 0) {
          setToast({
            title: 'Bulk checks complete',
            body: `Checked ${runnable.length} active ${runnable.length === 1 ? 'monitor' : 'monitors'}.`,
          });
        }
      } else if (action === 'delete') {
        let remaining = [...monitors];
        for (const mon of targets) {
          await deleteMonitorById(profile, mon.id, remaining, maintenanceWindows);
          remaining = remaining.filter((m) => m.id !== mon.id);
          if (selectedMonitorId === mon.id) {
            setSelectedMonitorId(null);
          }
        }
        setToast({
          title: 'Monitors deleted',
          body: `Removed ${targets.length} ${targets.length === 1 ? 'monitor' : 'monitors'}.`,
        });
      }
      setBulkSelectedIds([]);
      setConfirmBulkDelete(false);
    } catch (err) {
      setBannerError(formatUserError(err, 'Bulk action failed.'));
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleAcknowledge(inc: Incident) {
    if (!profile || !canAckOrResolve) return;
    const isPublicMon = isOwnWorkspace && (monitors.find((m) => m.id === inc.monitorId)?.isPublic ?? false);
    await acknowledgeIncident(profile, inc, isPublicMon);
    if (isOwnWorkspace) {
      void logAuditEvent(profile, 'incident.acknowledged', inc.monitorName, `Incident ${inc.id}`);
    }
    setToast({ title: 'Incident acknowledged', body: `${inc.monitorName} marked acknowledged.` });
  }

  async function handlePostIncidentUpdate(
    inc: Incident,
    status: IncidentUpdateStatus,
    message: string,
  ) {
    if (!profile || !canAckOrResolve) return;
    const isPublicMon = isOwnWorkspace && (monitors.find((m) => m.id === inc.monitorId)?.isPublic ?? false);
    await addIncidentUpdate(profile, inc, status, message, isPublicMon);
    setToast({ title: 'Status update posted', body: `${inc.monitorName} updated (${status}).` });
  }

  async function handleSavePostmortem(inc: Incident, postmortem: string) {
    if (!profile || !canAckOrResolve) return;
    const isPublicMon = isOwnWorkspace && (monitors.find((m) => m.id === inc.monitorId)?.isPublic ?? false);
    await saveIncidentPostmortem(profile, inc, postmortem, isPublicMon);
  }

  async function handleLoadSamples() {
    if (!profile || loadingSamples) return;
    setLoadingSamples(true);
    setBannerError('');
    try {
      await loadSampleMonitors(profile, monitors, maintenanceWindows);
      setToast({
        title: 'Sample monitors added',
        body: 'Three real public API monitors loaded with 30-day history.',
      });
    } catch (err) {
      setBannerError(formatUserError(err, 'Unable to load sample monitors.'));
    } finally {
      setLoadingSamples(false);
    }
  }

  async function handleExportMonitorsCsv() {
    const csv = serializeCsv(
      ['Name', 'Type', 'URL', 'Method', 'Interval (s)', 'Status', 'Uptime 30d %', 'Group', 'Tags', 'Public'],
      monitors.map((m) => [
        m.name,
        m.checkType ?? 'HTTP',
        m.url,
        m.method,
        m.intervalSeconds,
        m.currentStatus,
        calculateUptimePercentage(m.dailyHistory, '30d', m.recentLatencies).toFixed(2),
        m.componentGroup ?? '',
        (m.tags ?? []).join(';'),
        m.isPublic ? 'true' : 'false',
      ]),
    );
    triggerTextDownload('pulsewatch-monitors.csv', csv, 'text/csv;charset=utf-8');
  }

  function handleExportWorkspaceJson() {
    if (!profile) return;
    const payload = {
      exportedAt: new Date().toISOString(),
      profile: {
        displayName: profile.displayName,
        email: profile.email,
        statusSlug: profile.statusSlug,
        statusTitle: profile.statusTitle,
        brandColor: profile.brandColor,
        announcementText: profile.announcementText,
        footerText: profile.footerText,
        customDomain: profile.customDomain,
      },
      monitors: monitors.map(({ customHeaders: _ch, ...rest }) => rest),
      incidents,
      maintenanceWindows,
    };
    triggerTextDownload('pulsewatch-workspace.json', JSON.stringify(payload, null, 2), 'application/json');
  }

  async function handleImportMonitorsSubmit() {
    if (!profile) return;
    setImportErr('');
    const parsed = parseImportedMonitors(importText);
    if (parsed.errors.length > 0 && parsed.monitors.length === 0) {
      setImportErr(parsed.errors.join(' '));
      return;
    }
    setImportBusy(true);
    try {
      let createdCount = 0;
      let workingMonitors = [...monitors];
      for (const draft of parsed.monitors) {
        const created = await createMonitor(
          profile,
          {
            name: draft.name,
            url: draft.url,
            checkType: draft.checkType,
            method: draft.method,
            intervalSeconds: draft.intervalSeconds,
            expectedStatus: draft.expectedStatus,
            expectedStatusMax: draft.expectedStatus,
            timeoutMs: draft.timeoutMs,
            customHeaders: {},
            tags: draft.tags,
            componentGroup: draft.componentGroup,
            isPublic: draft.isPublic,
          },
          workingMonitors,
          maintenanceWindows,
        );
        workingMonitors = [...workingMonitors, created];
        createdCount++;
      }
      void logAuditEvent(
        profile,
        'monitors.imported',
        `${createdCount} monitors`,
        parsed.errors.length > 0 ? `${parsed.errors.length} skipped` : 'Imported via JSON/CSV',
      );
      setImportText('');
      setShowImportModal(false);
      setToast({
        title: 'Monitors imported',
        body:
          parsed.errors.length > 0
            ? `Imported ${createdCount} monitor${createdCount === 1 ? '' : 's'}. Skipped ${parsed.errors.length}: ${parsed.errors[0]}`
            : `Imported ${createdCount} monitor${createdCount === 1 ? '' : 's'}.`,
      });
    } catch (err) {
      setImportErr(formatUserError(err, 'Failed to import monitors.'));
    } finally {
      setImportBusy(false);
    }
  }

  const navItems: { id: NavSection; label: string; icon: typeof LayoutDashboard; count?: number; ownerOnly?: boolean }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'monitors', label: 'Monitors', icon: Server, count: monitors.length },
    { id: 'incidents', label: 'Incidents', icon: AlertTriangle, count: activeIncidents.length || undefined },
    { id: 'maintenance', label: 'Maintenance', icon: CalendarClock, count: activeMaintenanceCount || undefined },
    { id: 'reports', label: 'Reports', icon: BarChart3 },
    { id: 'audit', label: 'Audit Logs', icon: ScrollText, ownerOnly: true },
    { id: 'status-page', label: 'Status Studio', icon: Globe, ownerOnly: true },
    { id: 'channels', label: 'Alert Channels', icon: Webhook, ownerOnly: true },
    { id: 'api-keys', label: 'API Keys', icon: KeyRound, ownerOnly: true },
    { id: 'team', label: 'Team', icon: Users, ownerOnly: true },
    { id: 'mobile', label: 'Mobile Companion', icon: Smartphone, count: unreadPushCount || undefined, ownerOnly: true },
    { id: 'settings', label: 'Settings', icon: Settings, ownerOnly: true },
  ];
  const visibleNavItems = isOwnWorkspace ? navItems : navItems.filter((n) => !n.ownerOnly);
  const visibleIncomingInvites = incomingInvites.filter((inv) => !dismissedInviteIds.includes(inv.id));

  const sectionLabel =
    selectedMonitor && section === 'monitors'
      ? `Monitors / ${selectedMonitor.name}`
      : navItems.find((n) => n.id === section)?.label ?? 'Overview';

  return (
    <div className={`min-h-screen bg-[#07090D] text-[#F8FAFC] flex ${consoleTheme === 'light' ? 'console-theme-light' : ''}`}>
      {allClearCelebration && (
        <AllClearCelebration
          key={allClearCelebration.nonce}
          resolvedCount={allClearCelebration.resolvedCount}
          onDismiss={() => setAllClearCelebration(null)}
        />
      )}
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex w-60 shrink-0 flex-col bg-[#090C12] border-r border-white/[0.08] sticky top-0 h-[100dvh]">
        <div className="h-16 px-5 flex items-center gap-2.5 border-b border-white/[0.08]">
          <span className="w-7 h-7 rounded-lg bg-[#141923] border border-white/[0.1] flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] shrink-0">
            <Activity className="w-4 h-4 text-[#3B82F6]" />
          </span>
          <span className="font-display font-bold text-base tracking-tight text-white whitespace-nowrap">
            PulseWatch
          </span>
        </div>

        {myMemberships.length > 0 && (
          <div className="px-3 pt-3 pb-1">
            <label htmlFor="ws-switcher" className="block text-[11px] font-mono uppercase tracking-wider text-[#64748B] px-1 mb-1">
              Workspace
            </label>
            <select
              id="ws-switcher"
              value={isOwnWorkspace ? 'own' : effectiveOwnerId}
              onChange={(e) => {
                const next = e.target.value;
                if (next === 'own') {
                  setActiveWorkspaceOwnerId(null);
                } else {
                  setActiveWorkspaceOwnerId(next);
                  if (['audit', 'status-page', 'channels', 'api-keys', 'team', 'mobile', 'settings'].includes(section)) {
                    setSection('overview');
                  }
                }
              }}
              className="w-full ops-input rounded-lg px-2.5 py-1.5 text-xs font-medium"
            >
              <option value="own">My Workspace (OWNER)</option>
              {myMemberships.map((m) => (
                <option key={m.id} value={m.ownerId}>
                  {m.ownerTitle || 'Shared Workspace'} ({m.role})
                </option>
              ))}
            </select>
          </div>
        )}

        <nav className="flex-1 p-3 space-y-0.5 overflow-y-auto">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSection(item.id);
                  if (item.id !== 'monitors') setSelectedMonitorId(null);
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  active
                    ? 'bg-[#141923] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] border border-white/[0.08]'
                    : 'text-[#94A3B8] hover:text-white hover:bg-white/[0.04] border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0 truncate">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#60A5FA]' : 'text-[#64748B]'}`} />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.count !== undefined && (
                  <span
                    className={`text-[11px] font-mono tabular-nums ${
                      item.id === 'incidents' && activeIncidents.length > 0
                        ? 'text-[#F87171]'
                        : 'text-[#64748B]'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/[0.08] flex items-center gap-3">
          <PulseBot
            mood={
              allClearCelebration
                ? 'happy'
                : checkingMonitorId
                  ? 'checking'
                  : monitors.length > 0 && monitors.every((m) => m.isPaused)
                    ? 'sleeping'
                    : overallStatusToMood(overallStatus)
            }
            size="sm"
            trackCursor
            label={
              allClearCelebration
                ? 'PulseBot — All clear'
                : checkingMonitorId
                  ? 'PulseBot — Running check'
                  : monitors.length > 0 && monitors.every((m) => m.isPaused)
                    ? 'PulseBot — All monitors paused'
                    : `PulseBot — ${overallMeta.label}`
            }
          />
          <div className="min-w-0 space-y-0.5">
            <p className="text-xs font-medium text-white truncate">{profile.displayName}</p>
            <p className="text-[11px] font-mono text-[#64748B] truncate">{profile.email}</p>
          </div>
        </div>
      </aside>

      {/* Mobile Slide-Over Navigation */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/75 backdrop-blur-sm" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-72 max-w-[85vw] bg-[#090C12] border-r border-white/[0.08] flex flex-col h-[100dvh]">
            <div className="h-16 px-4 flex items-center justify-between border-b border-white/[0.08] shrink-0">
              <span className="font-display font-bold text-base text-white flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-lg bg-[#141923] border border-white/[0.1] flex items-center justify-center shrink-0">
                  <Activity className="w-4 h-4 text-[#3B82F6]" />
                </span>
                PulseWatch
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center text-[#94A3B8] hover:text-white rounded-lg"
                aria-label="Close menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSection(item.id);
                      if (item.id !== 'monitors') setSelectedMonitorId(null);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                      active ? 'bg-[#141923] text-white border border-white/[0.08]' : 'text-[#94A3B8] border border-transparent'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className={`w-4 h-4 ${active ? 'text-[#60A5FA]' : 'text-[#64748B]'}`} />
                      {item.label}
                    </span>
                    {item.count !== undefined && (
                      <span className="text-[11px] font-mono tabular-nums text-[#64748B]">{item.count}</span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-white/[0.08] flex items-center gap-3">
              <PulseBot
                mood={
                  allClearCelebration
                    ? 'happy'
                    : checkingMonitorId
                      ? 'checking'
                      : monitors.length > 0 && monitors.every((m) => m.isPaused)
                        ? 'sleeping'
                        : overallStatusToMood(overallStatus)
                }
                size="sm"
                label={
                  allClearCelebration
                    ? 'PulseBot — All clear'
                    : checkingMonitorId
                      ? 'PulseBot — Running check'
                      : monitors.length > 0 && monitors.every((m) => m.isPaused)
                        ? 'PulseBot — All monitors paused'
                        : `PulseBot — ${overallMeta.label}`
                }
              />
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs font-medium text-white truncate">{profile.displayName}</p>
                <p className="text-[11px] font-mono text-[#64748B] truncate">{profile.email}</p>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col ops-ambient-glow">
        <header className="h-16 px-4 sm:px-8 border-b border-white/[0.08] bg-[#07090D]/88 backdrop-blur-md sticky top-0 z-20 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden min-w-[40px] min-h-[40px] inline-flex items-center justify-center -ml-2 text-[#94A3B8] hover:text-white rounded-lg shrink-0"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-sm font-medium text-[#E2E8F0] truncate">{sectionLabel}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              className="sm:hidden min-w-[40px] min-h-[40px] inline-flex items-center justify-center text-[#94A3B8] hover:text-white bg-[#0E1219] border border-white/[0.1] rounded-lg transition-colors"
              aria-label="Search monitors and commands"
            >
              <Search className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 text-xs text-[#94A3B8] hover:text-white bg-[#0E1219] border border-white/[0.1] rounded-lg transition-colors"
              aria-label="Open command palette"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Search</span>
              <kbd className="text-[11px] font-mono text-[#64748B] ml-1">⌘K</kbd>
            </button>
            {canManageResources && (
              <button
                type="button"
                onClick={() => setModalMonitor(null)}
                aria-label="Add monitor"
                className="inline-flex items-center gap-1.5 px-3 sm:px-4 min-h-[40px] text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg transition-colors whitespace-nowrap shrink-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Add monitor</span>
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full min-w-0 mx-auto space-y-6">
          {!isOwnWorkspace && (
            <div className="ops-panel rounded-xl px-4 py-2.5 border border-[#3B82F6]/30 bg-[#3B82F6]/[0.05] flex flex-wrap items-center justify-between gap-3 text-xs text-[#93C5FD]">
              <span>
                Viewing shared workspace <strong>{activeMembership?.ownerTitle || 'Shared Workspace'}</strong> as{' '}
                <span className="font-mono font-semibold">{activeRole}</span>
                {activeRole === 'VIEWER' ? ' (read-only).' : ' (can acknowledge & resolve incidents).'}
              </span>
              <button
                type="button"
                onClick={() => setActiveWorkspaceOwnerId(null)}
                className="font-medium underline hover:text-white"
              >
                Return to my workspace
              </button>
            </div>
          )}

          {visibleIncomingInvites.length > 0 && (
            <div className="space-y-2">
              {visibleIncomingInvites.map((inv) => (
                <div
                  key={inv.id}
                  className="ops-panel-elevated rounded-xl px-4 py-3 border border-[#3B82F6]/35 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-0.5 min-w-0">
                    <p className="font-semibold text-white">
                      Workspace invite: {inv.ownerTitle || 'Shared Workspace'}
                    </p>
                    <p className="text-[#94A3B8]">
                      Invited as <span className="font-mono text-[#60A5FA]">{inv.role}</span> for {inv.email}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={acceptingInviteId === inv.id}
                      onClick={async () => {
                        if (!user) return;
                        setAcceptingInviteId(inv.id);
                        setBannerError('');
                        try {
                          const membership = await acceptWorkspaceInvite(inv, user.uid, user.email ?? inv.email);
                          setIncomingInvites((prev) => prev.filter((item) => item.id !== inv.id));
                          setActiveWorkspaceOwnerId(membership.ownerId);
                          setSection('overview');
                          setToast({
                            title: 'Joined workspace',
                            body: `You now have ${membership.role} access to ${membership.ownerTitle || 'Shared Workspace'}.`,
                          });
                        } catch (err) {
                          setBannerError(formatUserError(err, 'Unable to accept workspace invite.'));
                        } finally {
                          setAcceptingInviteId(null);
                        }
                      }}
                      className="px-3 py-1.5 font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white rounded-lg"
                    >
                      {acceptingInviteId === inv.id ? 'Joining...' : 'Accept invite'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDismissedInviteIds((prev) => [...prev, inv.id])}
                      className="px-2.5 py-1.5 text-[#94A3B8] hover:text-white"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {bannerError && (
            <div className="bg-[#DC2626]/10 border border-[#DC2626]/30 rounded-lg px-4 py-3 flex items-center justify-between gap-4 text-xs text-[#FCA5A5]" role="alert">
              <span className="break-words">{bannerError}</span>
              <button
                type="button"
                onClick={() => setBannerError('')}
                className="text-[#FCA5A5] hover:text-white shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Live Push Alert Toast */}
          {toast && (
            <div className="ops-panel-elevated border-[#3B82F6]/35 rounded-xl px-4 py-3 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <Bell className="w-4 h-4 text-[#60A5FA] shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white truncate">{toast.title}</p>
                  <p className="text-xs text-[#94A3B8] truncate">{toast.body}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {toast.incidentId && (
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = toast.incidentId!;
                      const unreadMatch = deliveries.find(
                        (d) => d.channelType === 'PUSH' && !d.isRead && d.incidentId === targetId,
                      );
                      if (unreadMatch) {
                        void markDeliveryRead(unreadMatch.id).catch(() => {});
                      }
                      setSelectedIncidentId(targetId);
                      setMobileDeepLinkNonce((n) => n + 1);
                      setSection('mobile');
                      setToast(null);
                    }}
                    className="px-3 py-1.5 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg whitespace-nowrap"
                  >
                    Open in mobile
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setToast(null)}
                  className="text-[#64748B] hover:text-white p-1"
                  aria-label="Dismiss notification"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* OVERVIEW */}
          {section === 'overview' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="min-w-0">
                  <h1 className="font-display fluid-page-title font-bold text-white">
                    {overallMeta.label}
                  </h1>
                  <p className="text-sm text-[#94A3B8] mt-1">{overallMeta.description}</p>
                </div>
                <div className="flex items-center gap-1 p-1 bg-[#0E1219] border border-white/[0.1] rounded-lg">
                  {(['24h', '7d', '30d'] as TimeRange[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setRange(t)}
                      className={`px-3 py-1 text-xs font-mono font-medium rounded-md transition-colors ${
                        range === t
                          ? 'bg-[#141923] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                          : 'text-[#64748B] hover:text-[#CBD5E1]'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              {/* KPI Grid */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-white/[0.08] border border-white/[0.1] rounded-xl overflow-hidden shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
                <div className="bg-[#0E1219] p-5 space-y-1.5">
                  <span className="text-xs text-[#64748B]">Avg Uptime ({range})</span>
                  <p className="text-2xl font-mono font-bold tabular-nums text-white">
                    {avgUptime.toFixed(2)}%
                  </p>
                </div>
                <div
                  className={`relative overflow-hidden bg-[#0E1219] p-5 space-y-1.5 ${
                    activeIncidents.length > 0
                      ? 'status-card-glow-down'
                      : allClearCelebration
                        ? 'all-clear-card-pulse'
                        : overallStatus === 'DEGRADED'
                          ? 'status-card-glow-degraded'
                          : ''
                  }`}
                >
                  <span className="relative z-10 text-xs text-[#64748B]">Active Incidents</span>
                  <p
                    className={`relative z-10 text-2xl font-mono font-bold tabular-nums ${
                      activeIncidents.length > 0
                        ? 'text-[#F87171] status-glow-down'
                        : overallStatus === 'DEGRADED'
                          ? 'text-[#FBBF24] status-glow-degraded'
                          : 'text-[#4ADE80]'
                    }`}
                  >
                    {activeIncidents.length}
                  </p>
                </div>
                <div className="bg-[#0E1219] p-5 space-y-1.5">
                  <span className="text-xs text-[#64748B]">Median p50 / p95</span>
                  <p className="text-2xl font-mono font-bold tabular-nums text-[#60A5FA]">
                    {percentiles.p50 ? `${percentiles.p50} / ${percentiles.p95}` : '—'}
                    <span className="text-xs font-normal text-[#64748B] ml-1">ms</span>
                  </p>
                </div>
                <div className="bg-[#0E1219] p-5 space-y-1.5">
                  <span className="text-xs text-[#64748B]">p99 Tail Latency</span>
                  <p className="text-2xl font-mono font-bold tabular-nums text-[#FBBF24]">
                    {percentiles.p99 ? percentiles.p99 : '—'}
                    <span className="text-xs font-normal text-[#64748B] ml-1">ms</span>
                  </p>
                </div>
              </div>

              {loadingData ? (
                <div className="space-y-4">
                  <div className="h-64 ops-panel rounded-xl animate-pulse" />
                  <div className="h-44 ops-panel rounded-xl animate-pulse" />
                </div>
              ) : monitors.length === 0 ? (
                <div className="ops-panel rounded-xl p-12 text-center space-y-4">
                  <h2 className="font-display text-lg font-semibold text-white">Add your first API monitor</h2>
                  <p className="text-sm text-[#94A3B8] max-w-md mx-auto">
                    Start tracking real HTTP health checks, latency percentiles, and 2-strike incident alerts—or load three real public API monitors to explore immediately.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => setModalMonitor(null)}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg"
                    >
                      <Plus className="w-4 h-4" />
                      Add monitor
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleLoadSamples()}
                      disabled={loadingSamples}
                      className="px-4 py-2.5 text-xs font-medium bg-[#141923] hover:bg-[#1E2634] border border-white/[0.1] text-white rounded-lg disabled:opacity-60"
                    >
                      {loadingSamples ? 'Loading samples...' : 'Load sample monitors'}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="ops-panel rounded-xl p-5 sm:p-6 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-semibold text-white">Response Latency Percentiles</h2>
                        <p className="text-xs text-[#64748B] mt-0.5">Aggregated across all active monitors</p>
                      </div>
                      <div className="flex items-center gap-3 text-[11px] font-mono text-[#94A3B8]">
                        <span className="text-[#60A5FA]">— p50</span>
                        <span className="text-[#FBBF24]">— p95</span>
                        <span className="text-[#F87171]">-- p99</span>
                      </div>
                    </div>
                    <LatencyChart points={combinedLatencies} height={240} />
                  </div>

                  {/* Quick Monitor Health Table with Inline Sparklines */}
                  <div className="ops-panel rounded-xl overflow-hidden">
                    <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-white">Monitors</h2>
                      <button
                        type="button"
                        onClick={() => setSection('monitors')}
                        className="text-xs font-medium text-[#60A5FA] hover:text-[#93C5FD]"
                      >
                        View all
                      </button>
                    </div>
                    {/* Mobile stacked overview monitor cards */}
                    <div className="md:hidden divide-y divide-white/[0.06]">
                      {monitors.map((mon) => {
                        const inMaint = isMonitorInMaintenance(mon.id, maintenanceWindows, nowMs);
                        const sslWarnDays = mon.sslAlertDays ?? 14;
                        const sslWarn =
                          Boolean(mon.sslError) ||
                          (sslWarnDays > 0 &&
                            mon.sslDaysRemaining !== undefined &&
                            mon.sslDaysRemaining >= 0 &&
                            mon.sslDaysRemaining <= sslWarnDays);
                        return (
                          <button
                            key={mon.id}
                            type="button"
                            onClick={() => {
                              setSelectedMonitorId(mon.id);
                              setSection('monitors');
                            }}
                            className="w-full text-left p-4 space-y-2.5 hover:bg-[#141923]/60 transition-colors focus:outline-none focus-visible:bg-[#141923]"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-white break-words">{mon.name}</p>
                                <p className="text-[11px] font-mono text-[#64748B] truncate mt-0.5">{mon.url}</p>
                              </div>
                              <div className="shrink-0">
                                <MonitorStatusText
                                  status={mon.currentStatus}
                                  consecutiveFailures={mon.consecutiveFailures}
                                />
                              </div>
                            </div>
                            {(mon.componentGroup || inMaint || sslWarn) && (
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono">
                                {mon.componentGroup && <span className="text-[#64748B]">{mon.componentGroup}</span>}
                                {inMaint && <span className="text-[#60A5FA]">Maint</span>}
                                {sslWarn && (
                                  <span className="text-[#FBBF24]">
                                    {mon.sslError ? 'TLS err' : `TLS ${mon.sslDaysRemaining}d`}
                                  </span>
                                )}
                              </div>
                            )}
                            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/[0.06] text-[11px] font-mono tabular-nums">
                              <div>
                                <p className="text-[#64748B] font-sans">Uptime ({range})</p>
                                <p className="text-[#E2E8F0] font-medium mt-0.5">
                                  {calculateUptimePercentage(mon.dailyHistory, range, mon.recentLatencies).toFixed(2)}%
                                </p>
                              </div>
                              <div>
                                <p className="text-[#64748B] font-sans">Latency</p>
                                <p className="text-[#CBD5E1] mt-0.5">
                                  {mon.lastResponseMs ? `${mon.lastResponseMs} ms` : '—'}
                                </p>
                              </div>
                              <div className="text-right">
                                <p className="text-[#64748B] font-sans">Checked</p>
                                <p className="text-[#94A3B8] mt-0.5">
                                  {formatRelativeTime(mon.lastCheckedAt, nowMs)}
                                </p>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {/* Desktop monitor table */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-white/[0.08] text-[11px] font-medium text-[#64748B]">
                            <th className="px-5 py-3">Service</th>
                            <th className="px-4 py-3">Status</th>
                            <th className="hidden lg:table-cell px-4 py-3 text-right">Trend</th>
                            <th className="px-4 py-3 text-right">Uptime ({range})</th>
                            <th className="px-4 py-3 text-right">Latency</th>
                            <th className="px-5 py-3 text-right">Checked</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.06] text-xs">
                          {monitors.map((mon) => {
                            const inMaint = isMonitorInMaintenance(mon.id, maintenanceWindows, nowMs);
                            const sslWarnDays = mon.sslAlertDays ?? 14;
                            const sslWarn =
                              Boolean(mon.sslError) ||
                              (sslWarnDays > 0 &&
                                mon.sslDaysRemaining !== undefined &&
                                mon.sslDaysRemaining >= 0 &&
                                mon.sslDaysRemaining <= sslWarnDays);
                            return (
                              <tr
                                key={mon.id}
                                tabIndex={0}
                                onClick={() => {
                                  setSelectedMonitorId(mon.id);
                                  setSection('monitors');
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    setSelectedMonitorId(mon.id);
                                    setSection('monitors');
                                  }
                                }}
                                className="hover:bg-[#141923]/75 cursor-pointer transition-colors focus:outline-none focus:bg-[#141923]"
                              >
                                <td className="px-5 py-3.5">
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                    <p className="font-semibold text-white">{mon.name}</p>
                                    {mon.componentGroup && (
                                      <span className="text-[11px] font-mono text-[#64748B]">
                                        · {mon.componentGroup}
                                      </span>
                                    )}
                                    {inMaint && (
                                      <span className="text-[11px] font-mono text-[#60A5FA]">
                                        · Maint
                                      </span>
                                    )}
                                    {sslWarn && (
                                      <span className="text-[11px] font-mono text-[#FBBF24]">
                                        · {mon.sslError ? 'TLS err' : `TLS ${mon.sslDaysRemaining}d`}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[11px] font-mono text-[#64748B] truncate max-w-xs mt-0.5">{mon.url}</p>
                                </td>
                                <td className="px-4 py-3.5">
                                  <MonitorStatusText
                                    status={mon.currentStatus}
                                    consecutiveFailures={mon.consecutiveFailures}
                                  />
                                </td>
                                <td className="hidden lg:table-cell px-4 py-3.5 text-right">
                                  <div className="inline-flex justify-end">
                                    <LatencySparkline points={mon.recentLatencies} width={88} height={22} />
                                  </div>
                                </td>
                                <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#E2E8F0]">
                                  {calculateUptimePercentage(mon.dailyHistory, range, mon.recentLatencies).toFixed(2)}%
                                </td>
                                <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#CBD5E1] whitespace-nowrap">
                                  {mon.lastResponseMs ? `${mon.lastResponseMs} ms` : '—'}
                                </td>
                                <td className="px-5 py-3.5 text-right font-mono tabular-nums text-[#64748B] whitespace-nowrap">
                                  {formatRelativeTime(mon.lastCheckedAt, nowMs)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* MONITORS LIST / DETAIL */}
          {section === 'monitors' && selectedMonitor && (
            <MonitorDetailView
              monitor={selectedMonitor}
              ownerUid={effectiveOwnerId}
              checking={checkingMonitorId === selectedMonitor.id}
              channels={channels}
              inMaintenance={isMonitorInMaintenance(selectedMonitor.id, maintenanceWindows, nowMs)}
              readOnly={!canManageResources}
              onBack={() => setSelectedMonitorId(null)}
              onRunCheck={() => handleRunCheck(selectedMonitor)}
              onSimulateFailure={() =>
                handleRunCheck(selectedMonitor, {
                  code: '502 Bad Gateway',
                  message: 'Simulated upstream gateway failure for anti-flapping verification.',
                  statusCode: 502,
                })
              }
              onTogglePause={() =>
                toggleMonitorPause(profile, selectedMonitor, monitors, maintenanceWindows)
              }
              onEdit={() => setModalMonitor(selectedMonitor)}
              onDelete={async () => {
                await deleteMonitorById(profile, selectedMonitor.id, monitors, maintenanceWindows);
                void logAuditEvent(profile, 'monitor.deleted', selectedMonitor.name, selectedMonitor.url);
                setSelectedMonitorId(null);
              }}
            />
          )}

          {section === 'monitors' && !selectedMonitor && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="font-display fluid-page-title font-bold text-white">Monitors</h1>
                  <p className="text-sm text-[#94A3B8] mt-1">
                    Server-side checks run continuously even when closed
                    {workerActiveCount > 0 ? ` · ${workerActiveCount} active` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter name, URL, group, tag..."
                      className="ops-input rounded-lg pl-8 pr-3 py-1.5 text-xs"
                    />
                  </div>
                  <div className="flex items-center gap-1 p-1 bg-[#0E1219] border border-white/[0.1] rounded-lg">
                    {(['ALL', 'UP', 'DOWN', 'PAUSED'] as MonitorFilter[]).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => {
                          setMonitorFilter(f);
                          setMonitorVisibleCount(20);
                        }}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                          monitorFilter === f
                            ? 'bg-[#141923] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                            : 'text-[#64748B] hover:text-[#CBD5E1]'
                        }`}
                      >
                        {f === 'ALL' ? 'All' : f.charAt(0) + f.slice(1).toLowerCase()}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setImportErr('');
                      setShowImportModal(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-white/[0.12] hover:bg-[#141923] text-[#CBD5E1] rounded-lg"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Import
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExportMonitorsCsv()}
                    disabled={monitors.length === 0}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-white/[0.12] hover:bg-[#141923] disabled:opacity-45 text-[#CBD5E1] rounded-lg"
                  >
                    <Download className="w-3.5 h-3.5" />
                    CSV
                  </button>
                </div>
              </div>

              {/* Tag Filter Strip */}
              {allTags.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-medium text-[#64748B] mr-0.5">Tags</span>
                  <button
                    type="button"
                    onClick={() => setSelectedTag(null)}
                    className={`px-2.5 py-1 text-[11px] font-mono rounded-md transition-colors ${
                      selectedTag === null
                        ? 'bg-[#141923] text-white border border-white/[0.14]'
                        : 'text-[#94A3B8] hover:text-white border border-transparent hover:bg-white/[0.04]'
                    }`}
                  >
                    All
                  </button>
                  {allTags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setSelectedTag(selectedTag === tag ? null : tag)}
                      className={`px-2.5 py-1 text-[11px] font-mono rounded-md transition-colors ${
                        selectedTag === tag
                          ? 'bg-[#2563EB]/20 border border-[#3B82F6]/45 text-[#93C5FD]'
                          : 'text-[#94A3B8] hover:text-white border border-transparent hover:bg-white/[0.04]'
                      }`}
                    >
                      #{tag}
                    </button>
                  ))}
                </div>
              )}

              {/* Bulk Action Bar */}
              {bulkSelectedIds.length > 0 && (
                <div className="ops-panel-elevated border-[#3B82F6]/35 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-medium text-white tabular-nums">
                    {bulkSelectedIds.length} selected
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() => void handleBulkAction('check')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1E2634] hover:bg-[#273142] text-white rounded-lg disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${bulkBusy ? 'animate-spin' : ''}`} />
                      Run checks
                    </button>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() => void handleBulkAction('pause')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1E2634] hover:bg-[#273142] text-white rounded-lg disabled:opacity-50"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      Pause
                    </button>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() => void handleBulkAction('resume')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1E2634] hover:bg-[#273142] text-white rounded-lg disabled:opacity-50"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Resume
                    </button>
                    {confirmBulkDelete ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={bulkBusy}
                          onClick={() => void handleBulkAction('delete')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#DC2626] hover:bg-[#B91C1C] text-white rounded-lg disabled:opacity-50"
                        >
                          Confirm delete
                        </button>
                        <button
                          type="button"
                          disabled={bulkBusy}
                          onClick={() => setConfirmBulkDelete(false)}
                          className="px-2 py-1.5 text-xs text-[#94A3B8] hover:text-white disabled:opacity-50"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={bulkBusy}
                        onClick={() => setConfirmBulkDelete(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#DC2626]/40 text-[#FCA5A5] hover:bg-[#DC2626]/10 rounded-lg disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setBulkSelectedIds([]);
                        setConfirmBulkDelete(false);
                      }}
                      className="px-2 py-1.5 text-xs text-[#94A3B8] hover:text-white"
                    >
                      Clear
                    </button>
                  </div>
                  <div className="w-full pt-2 mt-1 border-t border-white/[0.08] flex flex-wrap items-center gap-2 text-xs">
                    <input
                      type="text"
                      value={bulkTagInput}
                      onChange={(e) => setBulkTagInput(e.target.value)}
                      placeholder="Add tag..."
                      className="ops-input rounded-lg px-2.5 py-1 text-xs w-28"
                    />
                    <button
                      type="button"
                      disabled={bulkBusy || !bulkTagInput.trim()}
                      onClick={async () => {
                        setBulkBusy(true);
                        try {
                          const targets = monitors.filter((m) => bulkSelectedIds.includes(m.id));
                          await bulkApplyMonitorMetadata(
                            profile,
                            targets,
                            monitors,
                            { addTag: bulkTagInput },
                            maintenanceWindows,
                          );
                          setBulkTagInput('');
                          setBulkSelectedIds([]);
                          setToast({ title: 'Tag applied', body: `Tagged ${targets.length} monitors.` });
                        } catch (err) {
                          setBannerError(formatUserError(err, 'Bulk tag update failed.'));
                        } finally {
                          setBulkBusy(false);
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#1E2634] hover:bg-[#273142] text-white disabled:opacity-45"
                    >
                      Apply tag
                    </button>
                    <input
                      type="text"
                      value={bulkGroupInput}
                      onChange={(e) => setBulkGroupInput(e.target.value)}
                      placeholder="Set group..."
                      className="ops-input rounded-lg px-2.5 py-1 text-xs w-32"
                    />
                    <button
                      type="button"
                      disabled={bulkBusy || !bulkGroupInput.trim()}
                      onClick={async () => {
                        setBulkBusy(true);
                        try {
                          const targets = monitors.filter((m) => bulkSelectedIds.includes(m.id));
                          await bulkApplyMonitorMetadata(
                            profile,
                            targets,
                            monitors,
                            { componentGroup: bulkGroupInput },
                            maintenanceWindows,
                          );
                          setBulkGroupInput('');
                          setBulkSelectedIds([]);
                          setToast({ title: 'Group updated', body: `Moved ${targets.length} monitors.` });
                        } catch (err) {
                          setBannerError(formatUserError(err, 'Bulk group update failed.'));
                        } finally {
                          setBulkBusy(false);
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#1E2634] hover:bg-[#273142] text-white disabled:opacity-45"
                    >
                      Set group
                    </button>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={async () => {
                        setBulkBusy(true);
                        try {
                          const targets = monitors.filter((m) => bulkSelectedIds.includes(m.id));
                          await bulkApplyMonitorMetadata(
                            profile,
                            targets,
                            monitors,
                            { isPublic: true },
                            maintenanceWindows,
                          );
                          setBulkSelectedIds([]);
                          setToast({ title: 'Visibility updated', body: `${targets.length} monitors made public.` });
                        } catch (err) {
                          setBannerError(formatUserError(err, 'Bulk visibility update failed.'));
                        } finally {
                          setBulkBusy(false);
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg border border-white/[0.12] hover:bg-[#1E2634] text-[#CBD5E1]"
                    >
                      Make public
                    </button>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={async () => {
                        setBulkBusy(true);
                        try {
                          const targets = monitors.filter((m) => bulkSelectedIds.includes(m.id));
                          await bulkApplyMonitorMetadata(
                            profile,
                            targets,
                            monitors,
                            { isPublic: false },
                            maintenanceWindows,
                          );
                          setBulkSelectedIds([]);
                          setToast({ title: 'Visibility updated', body: `${targets.length} monitors made private.` });
                        } catch (err) {
                          setBannerError(formatUserError(err, 'Bulk visibility update failed.'));
                        } finally {
                          setBulkBusy(false);
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg border border-white/[0.12] hover:bg-[#1E2634] text-[#CBD5E1]"
                    >
                      Make private
                    </button>
                  </div>
                </div>
              )}

              {filteredMonitors.length === 0 ? (
                <EmptyStateScene
                  key={`empty-${monitorFilter}-${selectedTag ?? ''}-${searchQuery.trim().toLowerCase()}`}
                  preset="setup"
                  title={
                    monitors.length === 0
                      ? 'Add your first monitor'
                      : 'No monitors match this filter'
                  }
                  description={
                    monitors.length === 0
                      ? 'Start watching HTTP endpoints, TCP ports, DNS records, or cron heartbeats in seconds.'
                      : 'Try clearing your search or tag filter, or add a new endpoint monitor.'
                  }
                  action={
                    <button
                      type="button"
                      onClick={() => setModalMonitor(null)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add monitor
                    </button>
                  }
                />
              ) : (
                <div className="ops-panel rounded-xl overflow-hidden">
                  {/* Mobile stacked monitors cards */}
                  <div className="md:hidden divide-y divide-white/[0.06]">
                    {filteredMonitors.slice(0, monitorVisibleCount).map((mon) => {
                      const inMaint = isMonitorInMaintenance(mon.id, maintenanceWindows, nowMs);
                      const sslWarnDays = mon.sslAlertDays ?? 14;
                      const sslWarn =
                        Boolean(mon.sslError) ||
                        (sslWarnDays > 0 &&
                          mon.sslDaysRemaining !== undefined &&
                          mon.sslDaysRemaining >= 0 &&
                          mon.sslDaysRemaining <= sslWarnDays);
                      const isSelected = bulkSelectedIds.includes(mon.id);
                      return (
                        <div
                          key={mon.id}
                          className={`p-4 space-y-3 transition-colors ${
                            isSelected ? 'bg-[#141923]' : ''
                          }`}
                        >
                          <div className="flex items-start gap-3">
                            <input
                              type="checkbox"
                              aria-label={`Select ${mon.name}`}
                              checked={isSelected}
                              onChange={() => {
                                setConfirmBulkDelete(false);
                                setBulkSelectedIds((prev) =>
                                  prev.includes(mon.id)
                                    ? prev.filter((id) => id !== mon.id)
                                    : [...prev, mon.id],
                                );
                              }}
                              className="mt-1 rounded border-[#334155] bg-[#07090D] text-[#2563EB] focus:ring-[#3B82F6] shrink-0"
                            />
                            <button
                              type="button"
                              onClick={() => setSelectedMonitorId(mon.id)}
                              className="flex-1 min-w-0 text-left space-y-1 focus:outline-none"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <p className="font-semibold text-sm text-white break-words min-w-0">
                                  {mon.name}
                                </p>
                                <div className="shrink-0">
                                  <MonitorStatusText
                                    status={mon.currentStatus}
                                    consecutiveFailures={mon.consecutiveFailures}
                                  />
                                </div>
                              </div>
                              <p className="text-[11px] font-mono text-[#64748B] break-anywhere">
                                {mon.checkType && mon.checkType !== 'HTTP' ? mon.checkType : mon.method} · {mon.url}
                                {mon.isPublic ? ' · Public' : ''}
                              </p>
                              {(mon.componentGroup || inMaint || sslWarn) && (
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono">
                                  {mon.componentGroup && <span className="text-[#64748B]">{mon.componentGroup}</span>}
                                  {inMaint && <span className="text-[#60A5FA]">Maint</span>}
                                  {sslWarn && (
                                    <span className="text-[#FBBF24]">
                                      {mon.sslError ? 'TLS err' : `TLS ${mon.sslDaysRemaining}d`}
                                    </span>
                                  )}
                                </div>
                              )}
                              {(mon.tags?.length ?? 0) > 0 && (
                                <p className="text-[11px] font-mono text-[#94A3B8] pt-0.5 break-words">
                                  {mon.tags!.map((tag) => `#${tag}`).join(' · ')}
                                </p>
                              )}
                            </button>
                          </div>
                          <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/[0.06] text-[11px] font-mono tabular-nums">
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[#CBD5E1]">
                              <span>30d: <strong className="text-white">{calculateUptimePercentage(mon.dailyHistory, '30d', mon.recentLatencies).toFixed(2)}%</strong></span>
                              <span className="text-[#94A3B8]">{formatIntervalLabel(mon.intervalSeconds)}</span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => void handleRunCheck(mon)}
                                disabled={checkingMonitorId === mon.id || mon.isPaused}
                                aria-label={`Run check for ${mon.name}`}
                                className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg bg-[#141923] hover:bg-[#1E2634] border border-white/[0.1] text-[#CBD5E1] disabled:opacity-40 transition-colors"
                              >
                                <RefreshCw className={`w-3.5 h-3.5 ${checkingMonitorId === mon.id ? 'animate-spin' : ''}`} />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setBannerError('');
                                  void toggleMonitorPause(profile, mon, monitors, maintenanceWindows).catch(
                                    (err) => {
                                      setBannerError(formatUserError(err, 'Unable to update monitor status.'));
                                    },
                                  );
                                }}
                                aria-label={mon.isPaused ? `Resume ${mon.name}` : `Pause ${mon.name}`}
                                className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg border border-white/[0.1] hover:bg-[#141923] text-[#CBD5E1] transition-colors"
                              >
                                {mon.isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop monitors table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-white/[0.08] text-[11px] font-medium text-[#64748B]">
                          <th className="pl-5 pr-2 py-3 w-8">
                            <input
                              type="checkbox"
                              aria-label="Select all filtered monitors"
                              checked={
                                filteredMonitors.length > 0 &&
                                filteredMonitors.every((m) => bulkSelectedIds.includes(m.id))
                              }
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setBulkSelectedIds(filteredMonitors.map((m) => m.id));
                                } else {
                                  setBulkSelectedIds([]);
                                  setConfirmBulkDelete(false);
                                }
                              }}
                              className="rounded border-[#334155] bg-[#07090D] text-[#2563EB] focus:ring-[#3B82F6]"
                            />
                          </th>
                          <th className="px-4 py-3">Monitor</th>
                          <th className="px-4 py-3">Status</th>
                          <th className="hidden lg:table-cell px-4 py-3 text-right">Trend</th>
                          <th className="px-4 py-3">Interval</th>
                          <th className="px-4 py-3 text-right">Uptime (30d)</th>
                          <th className="px-5 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody
                        key={`${monitorFilter}|${selectedTag ?? ''}|${searchQuery.trim().toLowerCase()}`}
                        className="divide-y divide-white/[0.06] text-xs"
                      >
                        {filteredMonitors.slice(0, monitorVisibleCount).map((mon, idx) => {
                          const inMaint = isMonitorInMaintenance(mon.id, maintenanceWindows, nowMs);
                          const sslWarnDays = mon.sslAlertDays ?? 14;
                          const sslWarn =
                            Boolean(mon.sslError) ||
                            (sslWarnDays > 0 &&
                              mon.sslDaysRemaining !== undefined &&
                              mon.sslDaysRemaining >= 0 &&
                              mon.sslDaysRemaining <= sslWarnDays);
                          const isSelected = bulkSelectedIds.includes(mon.id);
                          const staggerClass = `row-stagger-${Math.min(idx, 8)}`;
                          return (
                            <tr
                              key={mon.id}
                              className={`table-row-enter ${staggerClass} transition-colors ${
                                isSelected ? 'bg-[#141923]' : 'hover:bg-[#141923]/75'
                              }`}
                            >
                              <td className="pl-5 pr-2 py-3.5">
                                <input
                                  type="checkbox"
                                  aria-label={`Select ${mon.name}`}
                                  checked={isSelected}
                                  onChange={() => {
                                    setConfirmBulkDelete(false);
                                    setBulkSelectedIds((prev) =>
                                      prev.includes(mon.id)
                                        ? prev.filter((id) => id !== mon.id)
                                        : [...prev, mon.id],
                                    );
                                  }}
                                  className="rounded border-[#334155] bg-[#07090D] text-[#2563EB] focus:ring-[#3B82F6]"
                                />
                              </td>
                              <td className="px-4 py-3.5">
                                <button
                                  type="button"
                                  onClick={() => setSelectedMonitorId(mon.id)}
                                  className="text-left group focus:outline-none space-y-1"
                                >
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                    <p className="font-semibold text-white group-hover:text-[#60A5FA] transition-colors">
                                      {mon.name}
                                    </p>
                                    {mon.componentGroup && (
                                      <span className="text-[11px] font-mono text-[#64748B]">
                                        · {mon.componentGroup}
                                      </span>
                                    )}
                                    {inMaint && (
                                      <span className="text-[11px] font-mono text-[#60A5FA]">
                                        · Maint
                                      </span>
                                    )}
                                    {sslWarn && (
                                      <span className="text-[11px] font-mono text-[#FBBF24]">
                                        · {mon.sslError ? 'TLS err' : `TLS ${mon.sslDaysRemaining}d`}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[11px] font-mono text-[#64748B] truncate max-w-sm">
                                    {mon.checkType && mon.checkType !== 'HTTP' ? mon.checkType : mon.method} · {mon.url}
                                    {mon.isPublic ? ' · Public' : ''}
                                  </p>
                                  {(mon.tags?.length ?? 0) > 0 && (
                                    <p className="text-[11px] font-mono text-[#94A3B8] pt-0.5">
                                      {mon.tags!.map((tag) => `#${tag}`).join(' · ')}
                                    </p>
                                  )}
                                </button>
                              </td>
                              <td className="px-4 py-3.5">
                                <MonitorStatusText
                                  status={mon.currentStatus}
                                  consecutiveFailures={mon.consecutiveFailures}
                                />
                              </td>
                              <td className="hidden lg:table-cell px-4 py-3.5 text-right">
                                <div className="inline-flex justify-end">
                                  <LatencySparkline points={mon.recentLatencies} width={88} height={22} />
                                </div>
                              </td>
                              <td className="px-4 py-3.5 font-mono tabular-nums text-[#94A3B8] whitespace-nowrap">
                                {formatIntervalLabel(mon.intervalSeconds)}
                              </td>
                              <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#E2E8F0]">
                                {calculateUptimePercentage(mon.dailyHistory, '30d', mon.recentLatencies).toFixed(2)}%
                              </td>
                              <td className="px-5 py-3.5">
                                <div className="flex items-center justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => void handleRunCheck(mon)}
                                    disabled={checkingMonitorId === mon.id || mon.isPaused}
                                    aria-label={`Run check for ${mon.name}`}
                                    className="p-1.5 rounded-lg bg-[#141923] hover:bg-[#1E2634] border border-white/[0.1] text-[#CBD5E1] disabled:opacity-40 transition-colors"
                                  >
                                    <RefreshCw className={`w-3.5 h-3.5 ${checkingMonitorId === mon.id ? 'animate-spin' : ''}`} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setBannerError('');
                                      void toggleMonitorPause(profile, mon, monitors, maintenanceWindows).catch(
                                        (err) => {
                                          setBannerError(formatUserError(err, 'Unable to update monitor status.'));
                                        },
                                      );
                                    }}
                                    aria-label={mon.isPaused ? `Resume ${mon.name}` : `Pause ${mon.name}`}
                                    className="p-1.5 rounded-lg border border-white/[0.1] hover:bg-[#141923] text-[#CBD5E1] transition-colors"
                                  >
                                    {mon.isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {filteredMonitors.length > monitorVisibleCount && (
                    <div className="p-3 border-t border-white/[0.06] text-center">
                      <button
                        type="button"
                        onClick={() => setMonitorVisibleCount((prev) => prev + 20)}
                        className="text-xs font-medium text-[#60A5FA] hover:text-[#93C5FD]"
                      >
                        Show more ({filteredMonitors.length - monitorVisibleCount} remaining)
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* INCIDENTS */}
          {section === 'incidents' && (
            <IncidentsView
              incidents={incidents}
              deliveries={deliveries}
              selectedIncidentId={selectedIncidentId}
              onSelectIncident={setSelectedIncidentId}
              onAcknowledge={handleAcknowledge}
              onResolve={async (inc, note) => {
                const isPub = isOwnWorkspace && (monitors.find((m) => m.id === inc.monitorId)?.isPublic ?? false);
                await resolveIncidentManually(profile, inc, isPub, note, monitors, maintenanceWindows);
                setToast({ title: 'Incident resolved', body: `${inc.monitorName} marked resolved.` });
              }}
              onDelete={async (inc) => {
                if (!canManageResources) return;
                await deleteIncidentById(profile, inc);
                olderIncidentsRef.current = olderIncidentsRef.current.filter((i) => i.id !== inc.id);
                setToast({ title: 'Incident deleted', body: `${inc.monitorName} incident removed.` });
              }}
              onPostUpdate={handlePostIncidentUpdate}
              onSavePostmortem={handleSavePostmortem}
              hasMore={hasMoreIncidents}
              loadingMore={loadingMoreIncidents}
              onLoadMore={async () => {
                if (!effectiveOwnerId || loadingMoreIncidents || !incidentsCursorRef.current) return;
                setLoadingMoreIncidents(true);
                try {
                  const res = await fetchMoreIncidents(effectiveOwnerId, incidentsCursorRef.current);
                  incidentsCursorRef.current = res.cursor;
                  setHasMoreIncidents(res.hasMore);
                  olderIncidentsRef.current = mergeById(olderIncidentsRef.current, res.items);
                  setIncidents((prev) => mergeById(prev, res.items));
                } catch (err) {
                  setBannerError(formatUserError(err, 'Unable to load older incidents.'));
                } finally {
                  setLoadingMoreIncidents(false);
                }
              }}
            />
          )}

          {/* MAINTENANCE */}
          {section === 'maintenance' && (
            <MaintenanceView
              windows={maintenanceWindows}
              monitors={monitors}
              onCreate={async (input) => {
                await createMaintenanceWindow(profile, input, monitors, maintenanceWindows);
                void logAuditEvent(profile, 'maintenance.created', input.title, input.recurrence || 'NONE');
                setToast({
                  title: 'Maintenance scheduled',
                  body: `${input.title} window saved.`,
                });
              }}
              onUpdate={async (win, input) => {
                await updateMaintenanceWindow(profile, win, input, monitors, maintenanceWindows);
                setToast({ title: 'Maintenance updated', body: `${input.title} updated.` });
              }}
              onEndEarly={async (win) => {
                await endMaintenanceWindowEarly(profile, win, monitors, maintenanceWindows);
                setToast({ title: 'Maintenance ended', body: `${win.title} ended early.` });
              }}
              onDelete={async (id) => {
                const target = maintenanceWindows.find((w) => w.id === id);
                await deleteMaintenanceWindow(profile, id, monitors, maintenanceWindows);
                void logAuditEvent(profile, 'maintenance.deleted', target?.title || id, 'Removed maintenance window');
                setToast({
                  title: 'Maintenance removed',
                  body: 'Scheduled window deleted.',
                });
              }}
            />
          )}

          {/* REPORTS */}
          {section === 'reports' && <ReportsView monitors={monitors} />}

          {/* AUDIT LOGS */}
          {section === 'audit' && (
            <AuditLogsView
              auditLogs={auditLogs}
              monitors={monitors}
              timeZone={timeZone}
              hasMore={hasMoreAuditLogs}
              loadingMore={loadingMoreAuditLogs}
              onLoadMore={async () => {
                if (!user || loadingMoreAuditLogs || !auditCursorRef.current) return;
                setLoadingMoreAuditLogs(true);
                try {
                  const res = await fetchMoreAuditLogs(user.uid, auditCursorRef.current);
                  auditCursorRef.current = res.cursor;
                  setHasMoreAuditLogs(res.hasMore);
                  olderAuditRef.current = mergeById(olderAuditRef.current, res.items);
                  setAuditLogs((prev) => mergeById(prev, res.items));
                } catch (err) {
                  setBannerError(formatUserError(err, 'Unable to load older audit logs.'));
                } finally {
                  setLoadingMoreAuditLogs(false);
                }
              }}
            />
          )}

          {/* STATUS STUDIO & PREVIEW */}
          {section === 'status-page' && (
            <div className="space-y-8">
              <StatusPageStudioView
                profile={profile}
                monitors={monitors}
                incidents={incidents}
                maintenanceWindows={maintenanceWindows}
                subscribers={subscribers}
                timeZone={timeZone}
                onSaveBranding={async (updates) => {
                  const updated = await updateUserSettings(
                    profile,
                    updates,
                    monitors,
                    incidents,
                    maintenanceWindows,
                  );
                  setProfile(updated);
                  setPreviewRefreshNonce((n) => n + 1);
                }}
                onDeleteSubscriber={async (subId) => {
                  await deleteStatusSubscriber(profile.statusSlug, subId);
                  olderSubscribersRef.current = olderSubscribersRef.current.filter((s) => s.id !== subId);
                }}
                onOpenPublicPage={(slug) => navigateToStatusSlug(slug)}
                hasMoreSubscribers={hasMoreSubscribers}
                loadingMoreSubscribers={loadingMoreSubscribers}
                onLoadMoreSubscribers={async () => {
                  if (!user || loadingMoreSubscribers || !subscribersCursorRef.current) return;
                  setLoadingMoreSubscribers(true);
                  try {
                    const res = await fetchMoreStatusSubscribers(
                      profile.statusSlug,
                      user.uid,
                      subscribersCursorRef.current,
                    );
                    subscribersCursorRef.current = res.cursor;
                    setHasMoreSubscribers(res.hasMore);
                    olderSubscribersRef.current = mergeById(olderSubscribersRef.current, res.items);
                    setSubscribers((prev) => mergeById(prev, res.items));
                  } catch (err) {
                    setBannerError(formatUserError(err, 'Unable to load more subscribers.'));
                  } finally {
                    setLoadingMoreSubscribers(false);
                  }
                }}
              />
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <h2 className="text-sm font-semibold text-white">Live Preview</h2>
                  <button
                    type="button"
                    onClick={() => navigateToStatusSlug(profile.statusSlug)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#60A5FA] hover:text-[#93C5FD]"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Open standalone page
                  </button>
                </div>
                <PublicStatusPageView
                  slug={profile.statusSlug}
                  onExit={() => setSection('overview')}
                  embedded
                  refreshNonce={previewRefreshNonce}
                />
              </div>
            </div>
          )}

          {/* ALERT CHANNELS */}
          {section === 'channels' && (
            <AlertChannelsView
              channels={channels}
              deliveries={deliveries}
              alertPolicy={profile.alertPolicy}
              onSaveAlertPolicy={async (policy) => {
                const updated = await updateAlertPolicy(profile, policy);
                setProfile(updated);
                void logAuditEvent(profile, 'alert_policy.updated', 'Quiet hours & escalation', `Escalation: ${policy.escalationEnabled ? 'on' : 'off'}`);
              }}
              onCreate={async (input) => {
                await createAlertChannel(profile, input);
                void logAuditEvent(profile, 'channel.created', input.name, `Type: ${input.channelType}`);
              }}
              onUpdate={(ch, input) => updateAlertChannel(profile, ch, input)}
              onToggle={toggleAlertChannel}
              onDelete={async (channelId) => {
                const target = channels.find((c) => c.id === channelId);
                await deleteAlertChannel(channelId, monitors);
                void logAuditEvent(profile, 'channel.deleted', target?.name || channelId, target ? `Type: ${target.channelType}` : '');
              }}
              onTest={(ch) => sendTestWebhook(profile, ch)}
              onRetryDelivery={(dlv) => retryWebhookDelivery(profile, dlv, channels, incidents, monitors)}
              onMarkAllRead={async () => {
                await markAllPushDeliveriesRead(deliveries);
              }}
              hasMoreDeliveries={hasMoreDeliveries}
              loadingMoreDeliveries={loadingMoreDeliveries}
              onLoadMoreDeliveries={async () => {
                if (!user || loadingMoreDeliveries || !deliveriesCursorRef.current) return;
                setLoadingMoreDeliveries(true);
                try {
                  const res = await fetchMoreAlertDeliveries(user.uid, deliveriesCursorRef.current);
                  deliveriesCursorRef.current = res.cursor;
                  setHasMoreDeliveries(res.hasMore);
                  olderDeliveriesRef.current = mergeById(olderDeliveriesRef.current, res.items);
                  setDeliveries((prev) => mergeById(prev, res.items));
                } catch (err) {
                  setBannerError(formatUserError(err, 'Unable to load older deliveries.'));
                } finally {
                  setLoadingMoreDeliveries(false);
                }
              }}
            />
          )}

          {/* API KEYS */}
          {section === 'api-keys' && (
            <ApiKeysView
              apiKeys={apiKeys}
              timeZone={timeZone}
              onCreateKey={(label) => createApiKey(profile, label)}
              onRevokeKey={(key) => deleteApiKey(profile, key)}
            />
          )}

          {/* TEAM */}
          {section === 'team' && (
            <TeamView
              profile={profile}
              invites={workspaceInvites}
              members={workspaceMembers}
              timeZone={timeZone}
              onCreateInvite={(email, role) => createWorkspaceInvite(profile, email, role)}
              onUpdateInvite={(inv, patch) => updateWorkspaceInviteRoleOrStatus(profile, inv, patch)}
              onDeleteInvite={(inv) => deleteWorkspaceInvite(profile, inv)}
              onUpdateMemberRole={(member, role) => updateWorkspaceMemberRole(profile, member, role)}
              onRemoveMember={(member) => removeWorkspaceMember(profile, member)}
            />
          )}

          {/* MOBILE COMPANION */}
          {section === 'mobile' && (
            <MobileCompanionView
              profile={profile}
              monitors={monitors}
              incidents={incidents}
              deliveries={deliveries}
              maintenanceWindows={maintenanceWindows}
              initialIncidentId={selectedIncidentId}
              deepLinkNonce={mobileDeepLinkNonce}
              onAcknowledge={handleAcknowledge}
              onMarkDeliveryRead={markDeliveryRead}
              onRunMonitorCheck={(mon) => handleRunCheck(mon)}
              onUpdatePushToken={async (token) => {
                const updated = await updateUserSettings(
                  profile,
                  {
                    displayName: profile.displayName,
                    statusSlug: profile.statusSlug,
                    statusTitle: profile.statusTitle,
                    expoPushToken: token,
                  },
                  monitors,
                  incidents,
                  maintenanceWindows,
                );
                setProfile(updated);
              }}
            />
          )}

          {/* SETTINGS */}
          {section === 'settings' && (
            <SettingsView
              profile={profile}
              soundAlertsEnabled={soundAlertsEnabled}
              onToggleSoundAlerts={handleToggleSoundAlerts}
              consoleTheme={consoleTheme}
              onChangeTheme={handleChangeTheme}
              timeZone={timeZone}
              onChangeTimeZone={handleChangeTimeZone}
              onSave={async (updates) => {
                const updated = await updateUserSettings(
                  profile,
                  updates,
                  monitors,
                  incidents,
                  maintenanceWindows,
                );
                setProfile(updated);
              }}
              onExportWorkspace={handleExportWorkspaceJson}
              onDeleteAllData={async () => {
                await deleteAllWorkspaceData(profile);
                await logOut();
                navigatePublicRoute('home');
              }}
              onOpenStatusPage={navigateToStatusSlug}
              onOpenDocs={() => openSignedInPublicPage('docs')}
              onOpenShowcase={() => openSignedInPublicPage('showcase')}
              onSignOut={async () => {
                await logOut();
                setSection('overview');
                navigatePublicRoute('home');
              }}
            />
          )}
        </main>
      </div>

      {modalMonitor !== undefined && (
        <MonitorModal
          initial={modalMonitor}
          availableChannels={channels}
          existingGroups={existingGroups}
          onClose={() => setModalMonitor(undefined)}
          onSave={handleSaveMonitor}
        />
      )}

      {showImportModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !importBusy) setShowImportModal(false);
          }}
        >
          <div className="ops-panel-elevated rounded-2xl w-full max-w-lg p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-white">Import Monitors (JSON / CSV)</h2>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                aria-label="Close import modal"
                className="p-1.5 text-[#94A3B8] hover:text-white rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#94A3B8]">
              Paste a JSON array or CSV with header <code className="font-mono text-[#CBD5E1]">name,url,checkType,method,intervalSeconds,expectedStatus,isPublic</code>.
            </p>
            <textarea
              rows={8}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={'name,url,checkType,method,intervalSeconds\nMain API,https://api.example.com/health,HTTP,GET,60'}
              className="w-full ops-input rounded-lg px-3 py-2 text-xs font-mono resize-y"
            />
            {importErr && <p className="text-xs text-[#F87171]" role="alert">{importErr}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="px-4 py-2 text-xs text-[#CBD5E1] hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={importBusy || !importText.trim()}
                onClick={() => void handleImportMonitorsSubmit()}
                className="px-4 py-2 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white rounded-lg"
              >
                {importBusy ? 'Importing...' : 'Import monitors'}
              </button>
            </div>
          </div>
        </div>
      )}

      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        monitors={monitors}
        incidents={incidents}
        theme={consoleTheme}
        statusSlug={profile.statusSlug}
        canCreateMonitor={canManageResources}
        onNavigate={(nextSection) => {
          if (!isOwnWorkspace && ['audit', 'status-page', 'channels', 'api-keys', 'team', 'mobile', 'settings'].includes(nextSection)) {
            return;
          }
          setSection(nextSection);
          if (nextSection !== 'monitors') setSelectedMonitorId(null);
        }}
        onSelectMonitor={(monitorId) => {
          setSelectedMonitorId(monitorId);
          setSection('monitors');
        }}
        onAddMonitor={() => setModalMonitor(null)}
        onToggleTheme={() => handleChangeTheme(consoleTheme === 'dark' ? 'light' : 'dark')}
        onOpenStatusPage={() => navigateToStatusSlug(profile.statusSlug)}
        onOpenShortcuts={() => setShortcutsModalOpen(true)}
      />

      <KeyboardShortcutsModal
        open={shortcutsModalOpen}
        onClose={() => setShortcutsModalOpen(false)}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <PulseWatchApp />
    </ErrorBoundary>
  );
}
