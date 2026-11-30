import { useEffect } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Share2, Trash2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { Badge, Button, Card, ErrorState, Meter, Spinner, useConfirm, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { AUDIENCE_LABEL, PRIORITY_TONE } from './CircularsPage';

export default function CircularDetail() {
  const { id = '' } = useParams();
  const { can } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const q = useApi<any>(['circular', id], `/circulars/${id}`);
  const c = q.data;

  // Opening it marks it read on the server — refresh the unread counters.
  useEffect(() => { if (c) { void qc.invalidateQueries({ queryKey: ['circulars'] }); void qc.invalidateQueries({ queryKey: ['parent-home'] }); } }, [c?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (q.error && !c) return <Page title="Circular" back="/circulars"><ErrorState error={q.error} onRetry={() => q.refetch()} /></Page>;
  if (!c) return <Page title="Circular" back="/circulars"><Spinner /></Page>;

  const withdraw = async () => {
    if (!(await confirm.ask({ title: 'Withdraw circular?', body: 'It will disappear from everyone\'s app. Notifications already delivered cannot be recalled.', confirm: 'Withdraw', danger: true }))) return;
    try { await api(`/circulars/${c.id}`, { method: 'DELETE' }); toast.ok('Circular withdrawn'); void qc.invalidateQueries({ queryKey: ['circulars'] }); navigate('/circulars'); }
    catch (e) { toast.error(e); }
  };
  const share = async () => {
    const text = `${c.title}\n\n${c.body}`;
    if (navigator.share) await navigator.share({ title: c.title, text }).catch(() => {});
    else { await navigator.clipboard.writeText(text); toast.ok('Copied to clipboard'); }
  };

  return (
    <Page title="Circular" back="/circulars" crumbs={<><Link to="/circulars">Circulars</Link> / {c.title}</>}
      actions={<><Button icon={<Share2 />} onClick={share}>Share</Button>{can('circulars.write') && <Button variant="danger" icon={<Trash2 />} onClick={withdraw}>Withdraw</Button>}</>}
      mobileActions={<Button variant="ghost" iconOnly aria-label="Share" icon={<Share2 />} onClick={share} />}>
      <div className="grid grid-3">
        <Card className="span-2">
          <div className="row-wrap" style={{ gap: 6 }}>
            {c.priority !== 'normal' && <Badge tone={PRIORITY_TONE[c.priority]}>{c.priority}</Badge>}
            <Badge>{c.audience === 'classes' || c.audience === 'sections' ? c.classNames.join(', ') : AUDIENCE_LABEL[c.audience]}</Badge>
          </div>
          <h2 className="mt-12" style={{ fontSize: 21 }}>{c.title}</h2>
          <div className="small muted mt-4">{fmtDateTime(c.publishedAt)}{c.author ? ` · ${c.author}` : ''}</div>
          <div className="mt-16" style={{ whiteSpace: 'pre-wrap', lineHeight: 1.7, fontSize: 15 }}>{c.body}</div>
        </Card>
        {c.stats && (
          <Card title="Reach">
            <div className="bold num" style={{ fontSize: 28 }}>{c.stats.reads} <span className="muted small">of {c.stats.audience} read</span></div>
            <div className="mt-8"><Meter value={c.stats.audience ? (100 * c.stats.reads) / c.stats.audience : 0} /></div>
            <div className="small muted mt-8">Everyone in the audience got an in-app notification and a push alert on devices where notifications are on.</div>
            {can('circulars.write') && <Button className="mt-16" variant="danger" block icon={<Trash2 />} onClick={withdraw}>Withdraw</Button>}
          </Card>
        )}
      </div>
      {confirm.dialog}
    </Page>
  );
}
