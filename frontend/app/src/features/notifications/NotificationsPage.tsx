import { useNavigate } from 'react-router-dom';
import { Bell, CalendarX, CheckCheck, IndianRupee, Megaphone } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { timeAgo } from '@/lib/format';
import { Button, Card, Empty, ErrorState, Pager, SkeletonList, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { useSearchState } from '@/lib/hooks';

const ICON: Record<string, typeof Bell> = { 'attendance.absent': CalendarX, circular: Megaphone, payment: IndianRupee, 'fee.reminder': IndianRupee };

export default function NotificationsPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useSearchState({ page: '1' });
  const page = Number(f.page) || 1;
  const q = useApi<any>(['notifications', page], '/notifications', { page, pageSize: 30 });
  const items: any[] = q.data?.items ?? [];

  const open = async (n: any) => {
    if (!n.readAt) { await api(`/notifications/${n.id}/read`, { method: 'POST' }).catch(() => {}); void qc.invalidateQueries({ queryKey: ['notifications'] }); }
    if (n.link) navigate(n.link);
  };
  const readAll = async () => {
    try { await api('/notifications/read-all', { method: 'POST' }); void qc.invalidateQueries({ queryKey: ['notifications'] }); toast.ok('All marked as read'); } catch (e) { toast.error(e); }
  };

  return (
    <Page title="Notifications" sub={q.data ? `${q.data.unread} unread` : ' '}
      actions={<Button icon={<CheckCheck />} disabled={!q.data?.unread} onClick={readAll}>Mark all read</Button>}
      mobileActions={<Button variant="ghost" iconOnly aria-label="Mark all read" icon={<CheckCheck />} disabled={!q.data?.unread} onClick={readAll} />}>
      <Card pad={false}>
        {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList /> : items.length === 0 ? <Empty icon={<Bell />} title="No notifications">Absence alerts, payments and circulars will appear here.</Empty> : (
          <div>{items.map((n) => {
            const Icon = ICON[n.kind] ?? Bell;
            return (
              <button key={n.id} className="m-item" onClick={() => open(n)} style={{ alignItems: 'flex-start', background: n.readAt ? undefined : 'var(--brand-50)' }}>
                <span className="m-icon"><Icon /></span>
                <span className="grow" style={{ minWidth: 0 }}>
                  <span className="t" style={{ display: 'block', fontWeight: n.readAt ? 550 : 700 }}>{n.title}</span>
                  <span className="s" style={{ display: 'block' }}>{n.body}</span>
                  <span className="tiny muted">{timeAgo(n.createdAt)}</span>
                </span>
              </button>
            );
          })}</div>
        )}
        <Pager page={page} pageSize={30} total={q.data?.total ?? 0} onPage={(p) => setF({ page: String(p) })} />
      </Card>
    </Page>
  );
}
