import React, { useEffect, useRef, useState } from 'react';
import { Calendar } from 'lucide-react';
import { formatDateDMY, maskDateDMYInput, parseDateDMY } from '../lib/dateFormat';
import { cn } from '../lib/utils';

interface DateInputDMYProps {
  /** ISO value (yyyy-mm-dd) or '' — internal storage stays ISO. */
  value: string;
  /** Called with the ISO value, or '' when cleared. */
  onChange: (iso: string) => void;
  ariaLabel: string;
  className?: string;
  /** ISO bounds: picker range + typed dates outside are flagged, never emitted. */
  min?: string;
  max?: string;
}

/**
 * dd/mm/yyyy date entry (Mahadi, 2026-12-09). Type 8 digits on the numeric
 * keypad — slashes are inserted automatically — or tap the calendar button
 * for the native picker. A complete but impossible date (e.g. 31/02/1990)
 * is flagged and never emitted.
 */
export default function DateInputDMY({ value, onChange, ariaLabel, className, min, max }: DateInputDMYProps) {
  const [text, setText] = useState(() => formatDateDMY(value));
  const [invalid, setInvalid] = useState(false);
  const pickerRef = useRef<HTMLInputElement>(null);
  const focusedRef = useRef(false);

  // Keep the visible text in sync when the ISO value changes from outside
  // (e.g. DOB derived from a typed age, reset), without fighting typing.
  useEffect(() => {
    if (!focusedRef.current) {
      setText(formatDateDMY(value));
      setInvalid(false);
    }
  }, [value]);

  const handleText = (raw: string) => {
    const masked = maskDateDMYInput(raw);
    setText(masked);
    if (masked === '') {
      setInvalid(false);
      onChange('');
      return;
    }
    const iso = parseDateDMY(masked);
    if (iso && ((min && iso < min) || (max && iso > max))) {
      setInvalid(true);
    } else if (iso) {
      setInvalid(false);
      onChange(iso);
    } else {
      setInvalid(masked.length === 10);
    }
  };

  const openPicker = () => {
    const el = pickerRef.current;
    if (!el) return;
    try {
      if (typeof el.showPicker === 'function') el.showPicker();
      else el.click();
    } catch {
      el.click();
    }
  };

  return (
    <div className="relative">
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        placeholder="dd/mm/yyyy"
        value={text}
        onFocus={() => { focusedRef.current = true; }}
        onBlur={() => {
          focusedRef.current = false;
          setText(formatDateDMY(value));
          setInvalid(false);
        }}
        onChange={(e) => handleText(e.target.value)}
        className={cn(className, 'pr-9', invalid && 'border-red-400 focus:border-red-400')}
      />
      <button
        type="button"
        aria-label={`${ariaLabel} calendar`}
        onClick={openPicker}
        className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 rounded-full text-slate-400 hover:text-brand-primary cursor-pointer"
      >
        <Calendar className="w-3.5 h-3.5" />
      </button>
      <input
        ref={pickerRef}
        type="date"
        aria-hidden="true"
        tabIndex={-1}
        value={value || ''}
        min={min}
        max={max}
        onChange={(e) => {
          setInvalid(false);
          onChange(e.target.value);
          setText(formatDateDMY(e.target.value));
        }}
        className="absolute inset-0 w-full h-full opacity-0 pointer-events-none"
      />
    </div>
  );
}
