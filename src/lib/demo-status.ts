import { buildSampleDailyHistory } from './metrics.ts';
import type {
  PublicIncidentSummary,
  PublicMaintenanceSummary,
  PublicMonitorSummary,
  PublicStatusPage,
} from '../types/pulsewatch.ts';

export function buildDemoStatusPageData(now = Date.now()): {
  page: PublicStatusPage;
  monitors: PublicMonitorSummary[];
  incidents: PublicIncidentSummary[];
  maintenances: PublicMaintenanceSummary[];
} {
  const page: PublicStatusPage = {
    ownerId: 'demo',
    slug: 'demo',
    title: 'Northwind API Status (Live Demo)',
    overallStatus: 'OPERATIONAL',
    listedInShowcase: true,
    updatedAt: now,
  };

  const monitors: PublicMonitorSummary[] = [
    {
      id: 'demo_api_gateway',
      ownerId: 'demo',
      name: 'Public REST Gateway',
      componentGroup: 'Core API',
      status: 'UP',
      uptime24h: 100.0,
      uptime7d: 99.96,
      uptime30d: 99.94,
      p50Ms: 84,
      p95Ms: 142,
      p99Ms: 218,
      lastCheckedAt: now - 32_000,
      dailyHistory: buildSampleDailyHistory(0.99, 86, 11, now),
    },
    {
      id: 'demo_auth_service',
      ownerId: 'demo',
      name: 'OAuth Token Endpoint',
      componentGroup: 'Core API',
      status: 'UP',
      uptime24h: 100.0,
      uptime7d: 100.0,
      uptime30d: 99.98,
      p50Ms: 62,
      p95Ms: 109,
      p99Ms: 164,
      lastCheckedAt: now - 28_000,
      dailyHistory: buildSampleDailyHistory(0.995, 64, 23, now),
    },
    {
      id: 'demo_webhooks',
      ownerId: 'demo',
      name: 'Webhook Dispatcher',
      componentGroup: 'Webhooks & Delivery',
      status: 'UP',
      uptime24h: 100.0,
      uptime7d: 99.89,
      uptime30d: 99.82,
      p50Ms: 128,
      p95Ms: 265,
      p99Ms: 410,
      lastCheckedAt: now - 41_000,
      dailyHistory: buildSampleDailyHistory(0.96, 132, 37, now),
    },
    {
      id: 'demo_docs_cdn',
      ownerId: 'demo',
      name: 'Developer Docs Edge',
      componentGroup: 'Developer Portal',
      status: 'UP',
      uptime24h: 100.0,
      uptime7d: 100.0,
      uptime30d: 100.0,
      p50Ms: 39,
      p95Ms: 71,
      p99Ms: 108,
      lastCheckedAt: now - 19_000,
      dailyHistory: buildSampleDailyHistory(1.0, 41, 49, now),
    },
  ];

  const incStart = now - 3 * 86_400_000 - 14 * 60_000;
  const incEnd = incStart + 11 * 60_000 + 24_000;
  const incidents: PublicIncidentSummary[] = [
    {
      id: 'demo_inc_1',
      ownerId: 'demo',
      monitorName: 'Webhook Dispatcher',
      status: 'RESOLVED',
      summary: 'Service recovered after 684s.',
      startedAt: incStart,
      resolvedAt: incEnd,
      durationSeconds: 684,
      updates: [
        {
          id: 'u1',
          status: 'INVESTIGATING',
          message:
            'Two consecutive health checks timed out on the webhook delivery queue. Investigating worker saturation.',
          author: 'Status Team',
          createdAt: incStart + 60_000,
        },
        {
          id: 'u2',
          status: 'IDENTIFIED',
          message:
            'A burst of retrying endpoints exhausted the outbound connection pool. Scaling worker concurrency.',
          author: 'Status Team',
          createdAt: incStart + 4 * 60_000,
        },
        {
          id: 'u3',
          status: 'MONITORING',
          message:
            'Queue depth returned to baseline and response times normalized. Watching next 5 check cycles.',
          author: 'Status Team',
          createdAt: incStart + 9 * 60_000,
        },
        {
          id: 'u4',
          status: 'RESOLVED',
          message:
            'Passing health checks confirmed full recovery. All delayed notifications were delivered with exponential backoff.',
          author: 'Status Team',
          createdAt: incEnd,
        },
      ],
      postmortem:
        'Root cause: Unbounded retry fan-out briefly saturated the outbound webhook worker pool during a downstream partner outage. Fix: Added per-destination concurrency caps and circuit-breaker backoff so slow targets cannot starve healthy queues.',
    },
  ];

  const maintenances: PublicMaintenanceSummary[] = [
    {
      id: 'demo_mnt_1',
      ownerId: 'demo',
      title: 'Scheduled TLS Certificate Rotation',
      description:
        'Routine edge certificate rollover with zero expected downtime. Alerting is temporarily suppressed during the window.',
      startsAt: now + 2 * 86_400_000,
      endsAt: now + 2 * 86_400_000 + 30 * 60_000,
    },
  ];

  return { page, monitors, incidents, maintenances };
}
