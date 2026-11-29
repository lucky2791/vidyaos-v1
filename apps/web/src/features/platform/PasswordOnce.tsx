import { Alert, Button, Modal, useToast } from '@/ui';

/** A one-time password is shown once, to be handed to the person. It is not stored or shown again. */
export function PasswordOnce({ value, onClose }: { value: { who: string; password: string } | null; onClose: () => void }) {
  const toast = useToast();
  return (
    <Modal open={!!value} onClose={onClose} title="One-time password"
      footer={<><Button onClick={() => navigator.clipboard?.writeText(value!.password).then(() => toast.ok('Copied'), () => toast.info('Select the password and copy it'))}>Copy</Button><Button variant="primary" onClick={onClose}>Done</Button></>}>
      <div className="col gap-12">
        <div className="small muted">Give this to {value?.who}. It will not be shown again; they should change it after signing in.</div>
        <code className="mono bold" style={{ fontSize: 20, userSelect: 'all', overflowWrap: 'anywhere' }}>{value?.password}</code>
        <Alert tone="warn">Send it privately, not in a group.</Alert>
      </div>
    </Modal>
  );
}
