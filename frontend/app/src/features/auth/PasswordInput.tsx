import { useState, type InputHTMLAttributes } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Input } from '@/ui';

/** Password field with show/hide and a Caps Lock warning. */
export function PasswordInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  return (
    <>
      <div className="pw">
        <Input {...props} type={show ? 'text' : 'password'} onKeyUp={(e) => setCaps(e.getModifierState?.('CapsLock') ?? false)} onBlur={() => setCaps(false)} />
        <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide characters' : 'Show characters'} aria-pressed={show}>
          {show ? <EyeOff /> : <Eye />}
        </button>
      </div>
      {caps && <span className="tiny" style={{ color: 'var(--warn)' }}>Caps Lock is on</span>}
    </>
  );
}
