import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { checkPhoneCode, requestPhoneCode, WayhallApiError } from '../../services/wayhallApi';

export interface ActiveSession {
  conversationId: number;
  sessionToken: string | null;
}

interface PhoneRecognitionPanelProps {
  apiBase: string;
  /** Runs a request against the current conversation (starting/refreshing the session if needed). */
  runWithSession: <T>(fn: (session: ActiveSession) => Promise<T>) => Promise<T>;
  /** Called once the number is confirmed so the widget can pick up any follow-up message. */
  onVerified: () => void;
  onClose: () => void;
}

type Step = 'phone' | 'code' | 'done';

const GENERIC_ERROR = 'Something went wrong. Please try again.';
const WRONG_CODE = "That code isn't right or has expired.";

/** Keeps digits and a single leading "+", e.g. "(416) 555-7843" -> "4165557843". */
function normalizePhone(raw: string): string {
  const trimmed = raw.trim();
  return (trimmed.startsWith('+') ? '+' : '') + trimmed.replace(/\D/g, '');
}

/**
 * "Reported before? Use your phone number": recognises a resident by a 6-digit code sent by SMS.
 * The phone number and code live only in this component's state; nothing is logged or stored,
 * and everything is discarded when the panel closes.
 */
export default function PhoneRecognitionPanel({ apiBase, runWithSession, onVerified, onClose }: PhoneRecognitionPanelProps) {
  const [step, setStep] = useState<Step>('phone');
  const [phoneInput, setPhoneInput] = useState('');
  const [sentPhone, setSentPhone] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const phoneRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const ids = useId();

  useEffect(() => {
    phoneRef.current?.focus();
    return () => abortRef.current?.abort();
  }, []);

  useEffect(() => {
    if (step === 'code') codeRef.current?.focus();
  }, [step]);

  const beginRequest = () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setError(null);
    return controller;
  };

  const sendCode = async (phone: string) => {
    if (phone.replace(/\D/g, '').length < 7) {
      setError('Please enter a valid phone number.');
      return;
    }
    const controller = beginRequest();
    try {
      await runWithSession((s) =>
        requestPhoneCode({ apiBase, conversationId: s.conversationId, sessionToken: s.sessionToken, phone, signal: controller.signal })
      );
      setSentPhone(phone);
      setCode('');
      setStatus('We sent a 6-digit code to your phone.');
      setStep('code');
    } catch (err) {
      if (controller.signal.aborted) return;
      const apiErr = err instanceof WayhallApiError ? err : null;
      setError(
        apiErr && (apiErr.status === 400 || apiErr.status === 429) && apiErr.serverMessage
          ? apiErr.serverMessage
          : apiErr?.status === 429
          ? 'Too many requests. Please wait a moment and try again.'
          : GENERIC_ERROR
      );
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  };

  const confirmCode = async () => {
    if (!/^\d{6}$/.test(code)) {
      setError('Please enter the 6-digit code.');
      return;
    }
    const controller = beginRequest();
    try {
      const result = await runWithSession((s) =>
        checkPhoneCode({
          apiBase,
          conversationId: s.conversationId,
          sessionToken: s.sessionToken,
          phone: sentPhone, // always the number the code was sent to
          code,
          signal: controller.signal,
        })
      );
      if (!result?.verified) {
        setError(WRONG_CODE);
        return;
      }
      setStatus(
        result.recognized
          ? `Thanks, your number is confirmed. When you report something, we'll ask you to confirm your details${
              result.details ? ` (${result.details})` : ''
            }.`
          : "Thanks, your number is confirmed. We don't have saved details for it yet."
      );
      // Drop the number and code as soon as they are no longer needed.
      setCode('');
      setPhoneInput('');
      setSentPhone('');
      setStep('done');
      onVerified();
    } catch (err) {
      if (controller.signal.aborted) return;
      const apiErr = err instanceof WayhallApiError ? err : null;
      setError(
        apiErr?.status === 400
          ? WRONG_CODE
          : apiErr?.status === 429
          ? apiErr.serverMessage || 'Too many attempts. Please request a new code.'
          : GENERIC_ERROR
      );
      setCode('');
      codeRef.current?.focus();
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  };

  const onPhoneSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!busy) void sendCode(normalizePhone(phoneInput));
  };

  const onCodeSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!busy) void confirmCode();
  };

  const useDifferentNumber = () => {
    abortRef.current?.abort();
    setBusy(false);
    setStep('phone');
    setCode('');
    setSentPhone('');
    setStatus(null);
    setError(null);
    setTimeout(() => phoneRef.current?.focus(), 0);
  };

  const buttonClass =
    'shrink-0 bg-blue-900 hover:bg-blue-800 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-bold text-[11px] px-3 py-1.5 rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-1';
  const inputClass =
    'min-w-0 flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:bg-slate-100';
  const linkClass =
    'text-[11px] text-blue-800 hover:text-blue-950 underline rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600';

  return (
    <div
      id={`${ids}-panel`}
      role="region"
      aria-label="Recognise me by phone number"
      className="px-2.5 pb-2.5 pt-2 bg-slate-50 border-t border-slate-200 text-xs space-y-2"
    >
      {step === 'phone' && (
        <form onSubmit={onPhoneSubmit} className="space-y-1" noValidate>
          <label htmlFor={`${ids}-phone`} className="block text-[11px] font-semibold text-slate-700">
            Your phone number
          </label>
          <div className="flex items-center gap-1.5">
            <input
              ref={phoneRef}
              id={`${ids}-phone`}
              type="tel"
              autoComplete="tel"
              inputMode="tel"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              disabled={busy}
              placeholder="416 555 7843"
              aria-describedby={`${ids}-status`}
              className={inputClass}
            />
            <button type="submit" disabled={busy || !phoneInput.trim()} className={buttonClass}>
              {busy ? 'Sending…' : 'Send code'}
            </button>
          </div>
        </form>
      )}

      {step === 'code' && (
        <form onSubmit={onCodeSubmit} className="space-y-1" noValidate>
          <label htmlFor={`${ids}-code`} className="block text-[11px] font-semibold text-slate-700">
            6-digit code
          </label>
          <div className="flex items-center gap-1.5">
            <input
              ref={codeRef}
              id={`${ids}-code`}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              // No maxLength: it would truncate a pasted "123 456" before the digit filter runs.
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              disabled={busy}
              placeholder="123456"
              aria-describedby={`${ids}-status`}
              className={`${inputClass} font-mono tracking-widest`}
            />
            <button type="submit" disabled={busy || code.length !== 6} className={buttonClass}>
              {busy ? 'Checking…' : 'Confirm'}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5">
            <button type="button" disabled={busy} onClick={() => void sendCode(sentPhone)} className={linkClass}>
              Send a new code
            </button>
            <button type="button" onClick={useDifferentNumber} className={linkClass}>
              Use a different number
            </button>
          </div>
        </form>
      )}

      {/* Status text is announced to screen readers. */}
      <div id={`${ids}-status`} role="status" aria-live="polite" className="text-[11px] leading-snug">
        {error ? (
          <p className="text-rose-700">{error}</p>
        ) : status ? (
          <p className={step === 'done' ? 'text-emerald-800 font-medium' : 'text-slate-700'}>{status}</p>
        ) : null}
      </div>

      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600">
        <span>You can always stay anonymous.</span>
        <button type="button" onClick={onClose} className={linkClass}>
          Close
        </button>
      </div>
    </div>
  );
}
