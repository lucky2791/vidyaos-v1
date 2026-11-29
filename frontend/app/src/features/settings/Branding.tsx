import { useEffect, useState, type ChangeEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ImagePlus, Trash2 } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { useSchoolLogo } from '@/lib/logo';
import { Alert, Button, Card, errorMessage, useToast } from '@/ui';

const MAX_BYTES = 300 * 1024;

/** Any picture the person chooses is redrawn as a PNG small enough to store and print. */
async function toLogo(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('This file is not a picture the browser can read.'));
      el.src = url;
    });
    for (const side of [512, 384, 256, 192, 128]) {
      const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL('image/png');
      if (data.length * 0.75 <= MAX_BYTES) return data;
    }
    throw new Error('This picture is too detailed to use. Choose a simpler logo.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Logo and colour: how the school looks in the app and on its documents. */
export function Branding() {
  const { me, reload } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const logo = useSchoolLogo();
  const saved = me?.settings?.['branding.primary_color'] ?? '#2D5BFF';
  const [color, setColor] = useState<string>(saved);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => setColor(saved), [saved]);

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true); setErr(null);
    try { await fn(); toast.ok(done); } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  };
  const refreshLogo = () => qc.invalidateQueries({ queryKey: ['school-logo'] });
  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void run(async () => { await api('/school/logo', { method: 'PUT', body: { dataUrl: await toLogo(file) } }); await refreshLogo(); }, 'Logo saved');
  };

  return (
    <Card title="Logo and colour">
      <div className="col gap-16">
        {err && <Alert tone="bad">{err}</Alert>}
        <div className="row-wrap gap-16">
          <div className="logo-preview">{logo ? <img src={logo} alt="School logo" /> : <span className="small muted">No logo</span>}</div>
          <div className="col gap-8">
            <div className="row-wrap">
              <label className="btn btn-primary">
                <ImagePlus /> {logo ? 'Change logo' : 'Upload logo'}
                <input type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label="Logo file" onChange={pick} disabled={busy} />
              </label>
              {logo && <Button variant="danger" icon={<Trash2 />} disabled={busy} onClick={() => run(async () => { await api('/school/logo', { method: 'DELETE' }); await refreshLogo(); }, 'Logo removed')}>Remove</Button>}
            </div>
            <div className="tiny muted">A square logo on a plain or transparent background looks best.</div>
          </div>
        </div>
        <div className="row-wrap gap-12">
          <label className="small bold" htmlFor="brand-color">School colour</label>
          <input id="brand-color" type="color" value={color} onChange={(e) => setColor(e.target.value)} style={{ width: 52, height: 36, border: 0, background: 'none', padding: 0 }} />
          <span className="mono small">{color.toUpperCase()}</span>
          <Button size="sm" variant="primary" disabled={busy || color.toLowerCase() === saved.toLowerCase()} onClick={() => run(async () => { await api('/settings', { method: 'PUT', body: { values: { 'branding.primary_color': color } } }); await reload(); await qc.invalidateQueries({ queryKey: ['settings'] }); }, 'Colour saved')}>Save colour</Button>
        </div>
        <div className="small muted">The logo, colour, name, address, phone and email appear after sign-in and on fee invoices, receipts, report cards and printed lists.</div>
      </div>
    </Card>
  );
}
