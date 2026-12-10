import { useAuth } from '@/lib/auth';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { fmtDateTime, timeAgo } from '@/lib/format';
import { Alert, Button, Card, Empty, ErrorState, SkeletonList, Stat, useToast } from '@/ui';
import { Page } from '@/layout/Shell';

interface Health {
  jobs: { pending: number; failed: number; oldestPendingMinutes: number };
  failedJobs: { id: number; kind: string; schoolName: string | null; attempts: number; lastError: string | null; createdAt: string }[];
  databaseMb: number; uptimeMinutes: number; memoryMb: number;
  errors: { at: string; method: string; route: string; message: string }[];
  backup: { name: string; at: string; sizeKb: number; count: number } | null;
}

const uptime = (m: number) => (m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h` : `${Math.floor(m / 1440)} days`);

/** Platform admin only: is the server, its background work and its backup all right? */
export default function HealthPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const { can } = useAuth();
  const q = useApi<Health>(['health'], '/platform/health', undefined, { staleTime: 0, gcTime: 0, refetchInterval: 30_000 });
  const h = q.data;

  const retry = async () => {
    setBusy(true);
    try {
      const r = await api<{ retried: number }>('/platform/health/retry-jobs', { method: 'POST' });
      toast.ok(`${r.retried} job(s) queued again`);
    } catch (e) { toast.error(e); }
    await qc.invalidateQueries({ queryKey: ['health'] });
    setBusy(false);
  };

  const backupOld = h?.backup ? Date.now() - Date.parse(h.backup.at) > 36 * 3600_000 : false;

  return (
    <Page title="System health" sub="Server, background jobs and backups">
      {q.error && !h ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !h ? <SkeletonList /> : (
        <div className="col gap-12" style={{ maxWidth: 820 }}>
          {!h.backup && <Alert tone="warn">No backup found. Set BACKUP_DIR to the backup folder, or check that backups are being taken.</Alert>}
          {backupOld && <Alert tone="bad">The last backup is more than a day old.</Alert>}
          {h.jobs.oldestPendingMinutes > 10 && <Alert tone="bad">Jobs have been waiting for {h.jobs.oldestPendingMinutes} minutes. Check that the background worker is running.</Alert>}
          <div className="grid grid-4">
            <Stat label="Running for" value={uptime(h.uptimeMinutes)} sub={`${h.memoryMb} MB memory`} />
            <Stat label="Database" value={`${h.databaseMb} MB`} />
            <Stat label="Waiting jobs" value={h.jobs.pending} sub={`${h.jobs.failed} failed`} />
            <Stat label="Last backup" value={h.backup ? timeAgo(h.backup.at) : 'None'} sub={h.backup ? `${h.backup.sizeKb} KB · ${h.backup.count} kept` : undefined} />
          </div>
          <Card title="Failed jobs" pad={false} actions={h.jobs.failed > 0 && can('platform.health.manage') ? <Button size="sm" loading={busy} onClick={retry}>Try again</Button> : undefined}>
            {h.failedJobs.length === 0 ? <Empty title="Nothing has failed" /> : h.failedJobs.map((j) => (
              <div key={j.id} className="m-item" style={{ cursor: 'default' }}>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="t">{j.kind}{j.schoolName ? ` · ${j.schoolName}` : ''}</div>
                  <div className="s" style={{ overflowWrap: 'anywhere' }}>{j.lastError ?? 'No message'} · {fmtDateTime(j.createdAt)}</div>
                </div>
              </div>
            ))}
          </Card>
          <Card title="Errors since the last restart" pad={false}>
            {h.errors.length === 0 ? <Empty title="No errors" /> : h.errors.map((e, i) => (
              <div key={`${e.at}-${i}`} className="m-item" style={{ cursor: 'default' }}>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="t" style={{ overflowWrap: 'anywhere' }}>{e.method} {e.route}</div>
                  <div className="s" style={{ overflowWrap: 'anywhere' }}>{e.message} · {fmtDateTime(e.at)}</div>
                </div>
              </div>
            ))}
          </Card>
        </div>
      )}
    </Page>
  );
}
