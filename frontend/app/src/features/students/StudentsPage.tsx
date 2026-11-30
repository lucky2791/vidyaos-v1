import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, Download, FileUp, Plus, Search, SlidersHorizontal, UserPlus } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { useDebounced, useIsMobile, useSearchState } from '@/lib/hooks';
import { api, download } from '@/lib/api';
import { fullName, inr } from '@/lib/format';
import { Avatar, Badge, Button, Card, Empty, ErrorState, Input, Modal, Pager, Select, SkeletonList, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { DataTable, allPages, type Column } from '@/ui/DataTable';
import { ClassSelect, SectionSelect } from '../shared';
import Promotion from './Promotion';
import { StudentForm } from './StudentForm';
import { ImportStudents } from './ImportStudents';

const STATUS_TONE: Record<string, string> = { active: 'ok', inactive: '', alumni: 'info' };

export default function StudentsPage() {
  const { can } = useAuth();
  const mobile = useIsMobile();
  const navigate = useNavigate();
  const toast = useToast();
  const [f, setF] = useSearchState({ q: '', classId: '', sectionId: '', status: 'active', gender: '', hasDues: '', sort: 'class', page: '1', new: '' });
  const [q, setQ] = useState(f.q);
  const dq = useDebounced(q, 300);
  useEffect(() => { if (dq !== f.q) setF({ q: dq, page: '1' }); }, [dq]); // eslint-disable-line react-hooks/exhaustive-deps
  const [adding, setAdding] = useState(f.new === '1');
  const [importing, setImporting] = useState(false);
  const [promoting, setPromoting] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const pageSize = mobile ? 30 : 25;
  const page = Number(f.page) || 1;
  const params = { q: f.q, classId: f.classId, sectionId: f.sectionId, status: f.status, gender: f.gender, hasDues: f.hasDues, sort: f.sort, page, pageSize };
  const res = useApi<any>(['students', params], '/students', params, { keep: true });
  const items: any[] = res.data?.items ?? [];
  const filterCount = [f.classId, f.sectionId, f.gender, f.hasDues, f.status !== 'active' ? f.status : ''].filter(Boolean).length;

  const exportCsv = async () => {
    try { await download('/students/export.csv', { q: f.q, classId: f.classId, sectionId: f.sectionId, status: f.status, gender: f.gender, hasDues: f.hasDues }); toast.ok('Export downloaded'); }
    catch (e) { toast.error(e); }
  };

  const filters = (
    <>
      <ClassSelect value={f.classId} onChange={(v) => setF({ classId: v, sectionId: '', page: '1' })} />
      <SectionSelect value={f.sectionId} classId={f.classId || undefined} onChange={(v) => setF({ sectionId: v, page: '1' })} />
      <Select value={f.status} onChange={(e) => setF({ status: e.target.value, page: '1' })} aria-label="Status">
        <option value="active">Active</option><option value="inactive">Inactive</option><option value="alumni">Alumni</option><option value="">All statuses</option>
      </Select>
      <Select value={f.gender} onChange={(e) => setF({ gender: e.target.value, page: '1' })} aria-label="Gender"><option value="">Any gender</option><option value="M">Boys</option><option value="F">Girls</option></Select>
      {can('fees.read') && <Select value={f.hasDues} onChange={(e) => setF({ hasDues: e.target.value, page: '1' })} aria-label="Fee dues"><option value="">Any fee status</option><option value="true">With pending fees</option></Select>}
    </>
  );

  const modals = (
    <>
      {adding && <StudentForm open onClose={() => { setAdding(false); setF({ new: '' }); }} onSaved={(s) => navigate(`/students/${s.id}`)} />}
      {importing && <ImportStudents open onClose={() => setImporting(false)} />}
      {promoting && <Promotion onClose={() => setPromoting(false)} />}
    </>
  );

  if (mobile) {
    return (
      <Page title="Students" mobileActions={can('students.write') && <Button variant="ghost" iconOnly aria-label="Import" icon={<FileUp />} onClick={() => setImporting(true)} />}>
        <div className="row" style={{ marginBottom: 12 }}>
          <div className="input-icon grow"><Search /><Input placeholder="Name, admission no., phone" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search students" /></div>
          <Button iconOnly aria-label="Filters" onClick={() => setFiltersOpen(true)} icon={<SlidersHorizontal />} variant={filterCount ? 'soft' : 'default'} />
        </div>
        <div className="small muted" style={{ margin: '0 4px 8px' }}>{res.data ? `${res.data.total.toLocaleString('en-IN')} students` : ' '}</div>
        {res.error && !res.data ? <ErrorState error={res.error} onRetry={() => res.refetch()} /> : !res.data ? <SkeletonList /> : items.length === 0 ? <Empty title="No students found">Try a different search or filter.</Empty> : (
          <div className="m-list">
            {items.map((s) => (
              <button key={s.id} className="m-item" onClick={() => navigate(`/students/${s.id}`)}>
                <Avatar name={fullName(s)} />
                <span className="grow" style={{ minWidth: 0 }}>
                  <span className="t ellipsis" style={{ display: 'block' }}>{fullName(s)}</span>
                  <span className="s">{s.className}-{s.sectionName} · Roll {s.rollNo ?? '—'}{s.duePaise > 0 ? ' · ' : ''}{s.duePaise > 0 && <span style={{ color: s.overduePaise > 0 ? 'var(--bad)' : undefined }}>{inr(s.duePaise)} {s.overduePaise > 0 ? 'overdue' : 'due'}</span>}</span>
                </span>
                <ChevronRight className="chev" />
              </button>
            ))}
          </div>
        )}
        <Pager page={page} pageSize={pageSize} total={res.data?.total ?? 0} onPage={(p) => { setF({ page: String(p) }); window.scrollTo(0, 0); }} />
        {can('students.write') && <button className="m-fab" aria-label="Admit student" onClick={() => setAdding(true)}><UserPlus /></button>}
        <Modal open={filtersOpen} onClose={() => setFiltersOpen(false)} title="Filters" footer={<><Button onClick={() => { setF({ classId: '', sectionId: '', gender: '', hasDues: '', status: 'active', page: '1' }); }}>Reset</Button><Button variant="primary" onClick={() => setFiltersOpen(false)}>Show results</Button></>}>
          <div className="col gap-12">{filters}</div>
        </Modal>
        {modals}
      </Page>
    );
  }

  return (
    <Page title="Students" sub={res.data ? `${res.data.total.toLocaleString('en-IN')} matching students` : ' '}
      actions={<>
        {can('students.export') && <Button icon={<Download />} onClick={exportCsv}>Export CSV</Button>}
        {can('students.write') && <Button icon={<FileUp />} onClick={() => setImporting(true)}>Import</Button>}
        {can('students.write') && <Button onClick={() => setPromoting(true)}>Promote & ID cards</Button>}
        {can('students.write') && <Button variant="primary" icon={<Plus />} onClick={() => setAdding(true)}>Admit student</Button>}
      </>}>
      <Card pad={false}>
        <div className="toolbar">
          <div className="input-icon"><Search /><Input placeholder="Search name, admission no., parent phone" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search students" /></div>
          {filters}
          <Select value={f.sort} onChange={(e) => setF({ sort: e.target.value })} aria-label="Sort"><option value="class">Sort: class & roll</option><option value="name">Sort: name</option><option value="admission">Sort: admission no.</option><option value="recent">Sort: recently added</option></Select>
        </div>
        {res.error && !res.data ? <ErrorState error={res.error} onRetry={() => res.refetch()} /> : !res.data ? <SkeletonList /> : items.length === 0 ? <Empty title="No students found">Try a different search or filter.</Empty> : (
          <DataTable
            id="students" title="Students" rows={items} rowKey={(s) => s.id} onRowClick={(s) => navigate(`/students/${s.id}`)}
            serverSort={{ value: f.sort, onChange: (sort) => setF({ sort, page: '1' }) }}
            exportable={can('students.export') ? { fileName: 'students', all: () => allPages((p, size) => api('/students', { query: { ...params, page: p, pageSize: size } })) } : undefined}
            columns={([
              { key: 'name', header: 'Student', required: true, serverSort: 'name', value: (s) => fullName(s), cell: (s) => <div className="row"><Avatar size="sm" name={fullName(s)} /><span className="bold">{fullName(s)}</span></div> },
              { key: 'admission', header: 'Admission no.', serverSort: 'admission', value: (s) => s.admissionNo, cell: (s) => <span className="mono">{s.admissionNo}</span> },
              { key: 'class', header: 'Class', serverSort: 'class', value: (s) => `${s.className}-${s.sectionName}`, cell: (s) => `${s.className}-${s.sectionName}` },
              { key: 'roll', header: 'Roll', value: (s) => s.rollNo, cell: (s) => <span className="num">{s.rollNo ?? '—'}</span> },
              { key: 'parent', header: 'Parent', value: (s) => [s.guardianName, s.guardianPhone].filter(Boolean).join(' · '), cell: (s) => s.guardianName ? <><div className="small">{s.guardianName}</div><div className="tiny muted">{s.guardianPhone}</div></> : <span className="muted">—</span> },
              { key: 'status', header: 'Status', value: (s) => s.status, cell: (s) => <Badge tone={STATUS_TONE[s.status]}>{s.status}</Badge> },
              { key: 'due', header: 'Fee due', align: 'right', value: (s) => s.duePaise / 100, cell: (s) => s.duePaise > 0 ? <span className="bold" style={{ color: s.overduePaise > 0 ? 'var(--bad)' : undefined }} title={s.overduePaise > 0 ? `${inr(s.overduePaise)} overdue` : 'Not yet overdue'}>{inr(s.duePaise)}{s.overduePaise > 0 && <span className="tiny" style={{ display: 'block', fontWeight: 600 }}>{inr(s.overduePaise)} overdue</span>}</span> : <span className="muted">—</span> },
            ] as Column<any>[]).filter((c) => c.key !== 'due' || can('fees.read'))}
          />
        )}
        <Pager page={page} pageSize={pageSize} total={res.data?.total ?? 0} onPage={(p) => setF({ page: String(p) })} />
      </Card>
      {modals}
    </Page>
  );
}
