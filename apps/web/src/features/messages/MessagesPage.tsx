import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronRight, MessageSquare, Search, Send } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { useDebounced } from '@/lib/hooks';
import { fmtDateTime, timeAgo } from '@/lib/format';
import { Avatar, Badge, Button, Card, Empty, ErrorState, Input, SkeletonList, Textarea, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { ChildSwitcher, useChild } from '../parent/common';

interface Message { id: string; body: string; fromParent: boolean; senderId: string | null; senderName?: string | null; createdAt: string }
interface Thread { studentId: string; name: string; sectionLabel: string; lastBody: string | null; lastAt: string | null; unread: number }

/** Message list plus the box to write in. `path` is the API path for both reading and sending. */
function Chat({ items, path }: { items: Message[]; path: string }) {
  const { me } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [items.length]);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    try {
      await api(path, { body: { body: text } });
      setText('');
      await qc.invalidateQueries({ queryKey: ['messages'] });
    } catch (e2) { toast.error(e2); } finally { setBusy(false); }
  };
  return (
    <div className="col gap-12">
      <Card>
        {items.length === 0 ? <Empty icon={<MessageSquare />} title="No messages yet">Write the first message below.</Empty> : (
          <div className="col gap-12">
            {items.map((m) => {
              const own = m.senderId === me?.user.id;
              return (
                <div key={m.id} style={{ alignSelf: own ? 'flex-end' : 'flex-start', maxWidth: '85%' }}>
                  <div style={{ background: own ? 'var(--brand)' : 'var(--surface-2)', color: own ? '#fff' : 'var(--text)', borderRadius: 14, padding: '9px 13px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{m.body}</div>
                  <div className="tiny muted" style={{ textAlign: own ? 'right' : 'left', marginTop: 3 }}>{own ? '' : `${m.senderName ?? 'Removed user'} · `}{fmtDateTime(m.createdAt)}</div>
                </div>
              );
            })}
            <div ref={end} />
          </div>
        )}
      </Card>
      <form className="row" style={{ gap: 8, alignItems: 'flex-end' }} onSubmit={send}>
        <Textarea aria-label="Message" placeholder="Write a message" value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={2000} />
        <Button type="submit" variant="primary" icon={<Send />} loading={busy} disabled={!text.trim()}>Send</Button>
      </form>
    </div>
  );
}

const live = { staleTime: 0, refetchInterval: 15_000 };

export default function MessagesPage() {
  const { isParent } = useAuth();
  const { studentId } = useParams();
  if (isParent) return <ParentChat />;
  return studentId ? <StaffChat studentId={studentId} /> : <ThreadList />;
}

function ParentChat() {
  const { kids, child, select } = useChild();
  const path = child ? `/parent/children/${child.id}/messages` : null;
  const q = useApi<Message[]>(['messages', 'child', child?.id], path, undefined, live);
  return (
    <Page title="Messages" sub={child ? `Class teacher of ${child.firstName}` : ' '} back>
      <div className="col gap-12">
        <ChildSwitcher kids={kids} value={child?.id} onChange={select} />
        {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList /> : <Chat key={child!.id} items={q.data} path={path!} />}
      </div>
    </Page>
  );
}

function StaffChat({ studentId }: { studentId: string }) {
  const path = `/messages/students/${studentId}`;
  const q = useApi<{ student: { name: string; sectionLabel: string }; items: Message[] }>(['messages', studentId], path, undefined, live);
  return (
    <Page title={q.data?.student.name ?? 'Messages'} sub={q.data ? `Parents · ${q.data.student.sectionLabel}` : ' '} back="/messages" crumbs={<Link to="/messages">Messages</Link>}>
      {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList /> : <Chat key={studentId} items={q.data.items} path={path} />}
    </Page>
  );
}

function ThreadList() {
  const [text, setText] = useState('');
  const search = useDebounced(text.trim());
  const q = useApi<Thread[]>(['messages', 'threads', search], '/messages/threads', { q: search }, { ...live, keep: true });
  return (
    <Page title="Messages" sub="Conversations with parents">
      <div className="col gap-12">
        <div className="input-icon" style={{ maxWidth: 380 }}><Search /><Input placeholder="Find a student to write to their parents" value={text} onChange={(e) => setText(e.target.value)} aria-label="Find a student" /></div>
        <Card pad={false}>
          {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
            : !q.data ? <SkeletonList />
            : q.data.length === 0 ? <Empty icon={<MessageSquare />} title={search ? 'No student found' : 'No conversations yet'}>{search ? 'Only students of your own class appear here.' : 'Search for a student above to start one.'}</Empty>
            : q.data.map((t) => (
              <Link key={t.studentId} to={`/messages/${t.studentId}`} className="m-item">
                <Avatar name={t.name} />
                <span className="grow" style={{ minWidth: 0 }}>
                  <span className="t ellipsis" style={{ display: 'block' }}>{t.name} · {t.sectionLabel}</span>
                  <span className="s ellipsis" style={{ display: 'block' }}>{t.lastBody ? `${timeAgo(t.lastAt!)} · ${t.lastBody}` : 'No messages yet'}</span>
                </span>
                {t.unread > 0 && <Badge tone="bad">{t.unread}</Badge>}
                <ChevronRight className="chev" />
              </Link>
            ))}
        </Card>
      </div>
    </Page>
  );
}
