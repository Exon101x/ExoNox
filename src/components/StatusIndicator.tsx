import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, XCircle, Clock, PauseCircle, AlertTriangle } from 'lucide-react';
import type { IncidentStatus, MonitorStatus, OverallStatus } from '../types/pulsewatch.ts';

type TransitionTone = 'up' | 'down' | 'degraded' | 'neutral';

function useStatusTransition(stateKey: string): number {
  const prevKeyRef = useRef(stateKey);
  const [pulseCount, setPulseCount] = useState(0);

  useEffect(() => {
    if (prevKeyRef.current !== stateKey) {
      prevKeyRef.current = stateKey;
      setPulseCount((c) => c + 1);
    }
  }, [stateKey]);

  return pulseCount;
}

function transitionClassName(pulseCount: number, tone: TransitionTone, light: boolean): string {
  if (pulseCount === 0) return '';
  if (light) return 'status-state-change-light';
  return `status-state-change-${tone}`;
}

export function MonitorStatusText({
  status,
  consecutiveFailures = 0,
  light = false,
}: {
  status: MonitorStatus;
  consecutiveFailures?: number;
  light?: boolean;
}) {
  const isDegraded = status === 'UP' && consecutiveFailures === 1;
  const stateKey = isDegraded ? 'DEGRADED' : status;
  const pulseCount = useStatusTransition(stateKey);

  let tone: TransitionTone = 'neutral';
  let innerClass = light ? 'text-slate-500 font-medium' : 'text-[#94A3B8] font-medium';
  let icon = <Clock className="w-3.5 h-3.5 shrink-0 opacity-85" />;
  let label = 'Pending';

  if (status === 'PAUSED') {
    tone = 'neutral';
    icon = <PauseCircle className="w-3.5 h-3.5 shrink-0 opacity-85" />;
    label = 'Paused';
  } else if (status === 'DOWN') {
    tone = 'down';
    innerClass = light ? 'text-[#B91C1C] font-semibold' : 'text-[#F87171] font-semibold status-glow-down';
    icon = <XCircle className="w-3.5 h-3.5 shrink-0" />;
    label = 'Down';
  } else if (isDegraded) {
    tone = 'degraded';
    innerClass = light ? 'text-[#B45309] font-semibold' : 'text-[#FBBF24] font-semibold status-glow-degraded';
    icon = <AlertTriangle className="w-3.5 h-3.5 shrink-0" />;
    label = 'Degraded (1/2)';
  } else if (status === 'UP') {
    tone = 'up';
    innerClass = light ? 'text-[#15803D] font-medium' : 'text-[#4ADE80] font-medium';
    icon = <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />;
    label = 'Operational';
  }

  return (
    <span
      key={pulseCount}
      className={`status-badge-base ${transitionClassName(pulseCount, tone, light)}`}
    >
      <span className={`inline-flex items-center gap-1.5 text-xs whitespace-nowrap transition-colors duration-300 ${innerClass}`}>
        {icon}
        {label}
      </span>
    </span>
  );
}

export function IncidentStatusText({ status, light = false }: { status: IncidentStatus; light?: boolean }) {
  const pulseCount = useStatusTransition(status);

  let tone: TransitionTone = 'up';
  let innerClass = light ? 'text-[#15803D] font-medium' : 'text-[#4ADE80] font-medium';
  let icon = <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />;
  let label = 'Resolved';

  if (status === 'OPEN') {
    tone = 'down';
    innerClass = light ? 'text-[#B91C1C] font-semibold' : 'text-[#F87171] font-semibold status-glow-down';
    icon = <XCircle className="w-3.5 h-3.5 shrink-0" />;
    label = 'Open';
  } else if (status === 'ACKNOWLEDGED') {
    tone = 'degraded';
    innerClass = light ? 'text-[#B45309] font-semibold' : 'text-[#FBBF24] font-semibold status-glow-degraded';
    icon = <AlertTriangle className="w-3.5 h-3.5 shrink-0" />;
    label = 'Acknowledged';
  }

  return (
    <span
      key={pulseCount}
      className={`status-badge-base ${transitionClassName(pulseCount, tone, light)}`}
    >
      <span className={`inline-flex items-center gap-1.5 text-xs whitespace-nowrap transition-colors duration-300 ${innerClass}`}>
        {icon}
        {label}
      </span>
    </span>
  );
}

export function OverallStatusBannerLabel(status: OverallStatus): { label: string; description: string } {
  if (status === 'OUTAGE') {
    return {
      label: 'Service Outage Detected',
      description: 'One or more monitored APIs are currently experiencing downtime.',
    };
  }
  if (status === 'DEGRADED') {
    return {
      label: 'Partial System Degradation',
      description: 'Some services are experiencing elevated errors or pending verification strikes.',
    };
  }
  if (status === 'MAINTENANCE') {
    return {
      label: 'Scheduled Maintenance in Progress',
      description: 'One or more services are under planned maintenance. Alerting is temporarily suppressed.',
    };
  }
  return {
    label: 'All Systems Operational',
    description: 'Every monitored endpoint is responding normally.',
  };
}
