import { FileText, GraduationCap } from 'lucide-react';
import { openPdf } from '@/lib/api';
import { useApi } from '@/lib/query';
import { fmtDate, pct } from '@/lib/format';
import { Badge, Button, Card, Empty, ErrorState, SkeletonList, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { ChildSwitcher, useChild } from '../parent/common';

interface Result {
  examId: string; examName: string; publishedAt: string;
  subjects: { subject: string; maxMarks: number; marks: number | null; absent: boolean; grade: string | null; passed: boolean; parts?: { name: string; max: number; marks: number | null }[] | null }[];
  total: { marks: number; maxMarks: number; percent: number; grade: string | null; passed: boolean };
}

export default function ParentResults() {
  const { kids, child, select } = useChild();
  const toast = useToast();
  const q = useApi<Result[]>(['results', child?.id], child ? `/parent/children/${child.id}/results` : null, undefined, { staleTime: 0 });
  return (
    <Page title="Results" sub={child ? `${child.firstName} · ${child.className}-${child.sectionName}` : ' '} back>
      <div className="col gap-12">
        <ChildSwitcher kids={kids} value={child?.id} onChange={select} />
        {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
          : !q.data ? <SkeletonList />
          : q.data.length === 0 ? <Card pad={false}><Empty icon={<GraduationCap />} title="No results yet">Results appear here when the school publishes them.</Empty></Card>
          : q.data.map((r) => (
            <Card key={r.examId} title={r.examName} pad={false} actions={<span className="tiny muted">{fmtDate(r.publishedAt, 'short')}</span>}>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Subject</th><th className="t-right">Marks</th><th className="t-right">Grade</th></tr></thead>
                  <tbody>
                    {r.subjects.map((s) => (
                      <tr key={s.subject}>
                        <td>{s.subject}{s.parts && !s.absent && <div className="tiny muted">{s.parts.map((p) => `${p.name} ${p.marks}/${p.max}`).join(' · ')}</div>}</td>
                        <td className="t-right num nowrap">{s.absent ? 'Absent' : `${s.marks} / ${s.maxMarks}`}</td>
                        <td className="t-right">{s.passed ? s.grade ?? '—' : <Badge tone="bad">{s.grade ?? 'Not passed'}</Badge>}</td>
                      </tr>
                    ))}
                    <tr>
                      <td className="bold">Total · {pct(r.total.percent)}</td>
                      <td className="t-right num bold nowrap">{r.total.marks} / {r.total.maxMarks}</td>
                      <td className="t-right"><Badge tone={r.total.passed ? 'ok' : 'bad'}>{r.total.grade ?? (r.total.passed ? 'Pass' : 'Not passed')}</Badge></td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div className="card-pad">
                <Button block icon={<FileText />} onClick={() => openPdf(`/parent/children/${child!.id}/results/${r.examId}/report-card.pdf`).catch(toast.error)}>Report card (PDF)</Button>
              </div>
            </Card>
          ))}
      </div>
    </Page>
  );
}
