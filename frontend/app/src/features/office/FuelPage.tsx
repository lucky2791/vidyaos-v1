import { useState } from 'react';
import { Fuel, Plus } from 'lucide-react';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { fmtDate, inr, rupeesToPaise } from '@/lib/format';
import { Badge, Button, Card, Empty, ErrorState, Field, Input, SkeletonList, Stat } from '@/ui';
import { Page } from '@/layout/Shell';
import { FormModal, useRefresh } from '../kit';

export default function FuelPage() {
  const [vehicle, setVehicle] = useState('');
  const [adding, setAdding] = useState(false);
  const refresh = useRefresh('fuel');
  const q = useApi<{ odometerKm: number; kmPerLitre: number | null; costPerKmPaise: number | null; nextServiceInKm: number | null; trend: { onDate: string; kmPerLitre: number }[]; entries: { id: string; kind: string; onDate: string; odometerKm: number; litres: number | null; amountPaise: number; note: string }[] }>(
    ['fuel', vehicle], vehicle.trim().length >= 3 ? '/transport/fuel' : null, { vehicleNo: vehicle.trim() }, { staleTime: 0 });
  const max = Math.max(1, ...(q.data?.trend ?? []).map((t) => t.kmPerLitre));
  return (
    <Page title="Fuel & service" actions={vehicle.trim().length >= 3 && <Button variant="primary" icon={<Plus />} onClick={() => setAdding(true)}>Add entry</Button>}>
      <div className="col gap-12">
        <Field label="Vehicle number" htmlFor="fuel-v"><Input id="fuel-v" placeholder="UP32 KT 4471" value={vehicle} onChange={(e) => setVehicle(e.target.value)} /></Field>
        {vehicle.trim().length < 3 ? <Empty icon={<Fuel />} title="Enter a vehicle number">See mileage, cost per km and when it is next due for service.</Empty>
          : q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList rows={3} /> : (
            <>
              <div className="grid-3">
                <Stat label="Mileage" value={q.data.kmPerLitre ? `${q.data.kmPerLitre} km/L` : '—'} />
                <Stat label="Cost / km" value={q.data.costPerKmPaise ? inr(q.data.costPerKmPaise, { decimals: true }) : '—'} />
                <Stat label="Next service in" value={q.data.nextServiceInKm === null ? '—' : `${q.data.nextServiceInKm.toLocaleString('en-IN')} km`} />
              </div>
              {q.data.trend.length > 0 && (
                <Card title="Mileage trend">
                  <div style={{ display: 'flex', gap: 6, alignItems: 'flex-end', height: 80 }}>
                    {q.data.trend.map((t) => <div key={t.onDate} title={`${fmtDate(t.onDate, 'short')}: ${t.kmPerLitre} km/L`} style={{ flex: 1, height: `${(100 * t.kmPerLitre) / max}%`, background: 'var(--brand, #2d5bff)', borderRadius: 4 }} />)}
                  </div>
                </Card>
              )}
              <Card pad={false}>
                {q.data.entries.length === 0 ? <Empty title="No entries yet" /> : q.data.entries.map((e) => (
                  <div key={e.id} className="m-item" style={{ cursor: 'default' }}>
                    <div className="grow"><div className="t">{e.kind === 'fuel' ? `Diesel ${e.litres} L` : 'Service'} · {inr(e.amountPaise)}</div><div className="s">{fmtDate(e.onDate, 'short')} · odometer {e.odometerKm.toLocaleString('en-IN')}{e.note ? ` · ${e.note}` : ''}</div></div>
                    {e.kind === 'service' && <Badge tone="ok">Service</Badge>}
                  </div>
                ))}
              </Card>
            </>
          )}
      </div>
      {adding && <FormModal title="Add entry" onClose={() => setAdding(false)}
        fields={[{ key: 'kind', label: 'Type', type: 'select', options: [{ value: 'fuel', label: 'Fuel' }, { value: 'service', label: 'Service / repair' }] }, { key: 'odometerKm', label: 'Odometer (km)', type: 'number', required: true },
          { key: 'litres', label: 'Litres (fuel only)', type: 'number' }, { key: 'amount', label: 'Amount ₹', type: 'money', required: true }, { key: 'note', label: 'Note' }]}
        onSubmit={async (v) => { await api('/transport/fuel', { body: { vehicleNo: vehicle.trim(), kind: v.kind, odometerKm: Number(v.odometerKm), litres: v.litres ? Number(v.litres) : undefined, amountPaise: rupeesToPaise(v.amount), note: v.note } }); refresh(); }} />}
    </Page>
  );
}
