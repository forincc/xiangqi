import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { TIME_CONTROLS } from '@xq/core';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  content?: ReactNode;
  title?: string;
}

export function SelectPicker<T extends string>({
  value,
  options: items,
  onChange,
  disabled = false,
  ariaLabel,
  menuLabel,
}: {
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  ariaLabel: string;
  menuLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const selectedIndex = items.findIndex((item) => item.value === value);

  useEffect(() => {
    if (!open) return;
    optionRefs.current[selectedIndex]?.focus();
    const closeOutside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open, selectedIndex]);

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  const focusOption = (index: number) => {
    optionRefs.current[(index + items.length) % items.length]?.focus();
  };

  const onOptionKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      focusOption(index + (event.key === 'ArrowDown' ? 1 : -1));
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      focusOption(event.key === 'Home' ? 0 : items.length - 1);
    } else if (event.key === 'Escape') {
      setOpen(false);
      trigger.current?.focus();
    }
  };

  return (
    <div
      className={open ? 'time-control-picker open' : 'time-control-picker'}
      ref={root}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) setOpen(false);
      }}
    >
      <button
        type="button"
        className="time-control-trigger"
        ref={trigger}
        data-value={value}
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setOpen(true);
          } else if (event.key === 'Escape') setOpen(false);
        }}
      >
        <span>{items[selectedIndex]?.content ?? items[selectedIndex]?.label}</span>
        <ChevronDown size={18} aria-hidden="true" />
      </button>
      {open && (
        <div className="time-control-options" id={menuId} role="menu" aria-label={menuLabel}>
          {items.map((item, index) => (
            <button
              type="button"
              role="menuitemradio"
              aria-checked={item.value === value}
              data-value={item.value}
              title={item.title}
              key={item.value}
              ref={(element) => { optionRefs.current[index] = element; }}
              onKeyDown={(event) => onOptionKeyDown(event, index)}
              onClick={() => {
                onChange(item.value);
                setOpen(false);
                trigger.current?.focus();
              }}
            >
              <span className="time-control-check">{item.value === value && <Check size={16} aria-hidden="true" />}</span>
              <span>{item.content ?? item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function TimeControlPicker({ value, onChange, disabled }: {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  return (
    <SelectPicker
      value={value}
      options={TIME_CONTROLS.map((control) => {
        const sep = control.label.indexOf('：');
        const content =
          sep > 0 ? (
            <>
              <strong>{control.label.slice(0, sep)}</strong>
              <span className="ai-level-desc">{control.label.slice(sep)}</span>
            </>
          ) : (
            <strong>{control.label}</strong>
          );
        return { value: control.key, label: control.label, content };
      })}
      onChange={onChange}
      disabled={disabled}
      ariaLabel="选择时限"
      menuLabel="时限"
    />
  );
}
