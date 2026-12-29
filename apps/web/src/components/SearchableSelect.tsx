import { useEffect, useMemo, useRef, useState } from "react";

export interface SearchableOption {
  value: string;
  label: string;
  sublabel?: string;
}

interface Props {
  value: string;
  options: SearchableOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  className?: string;
  disabled?: boolean;
  allowClear?: boolean;
  minWidth?: number | string;
}

/**
 * Reusable searchable dropdown matching the app's dark & light theme tokens.
 * Supports mouse, touch, and keyboard navigation (ArrowUp/Down, Enter, Escape).
 */
export function SearchableSelect({
  value,
  options,
  onChange,
  placeholder = "Select...",
  searchPlaceholder = "Type to search...",
  emptyText = "No matching options",
  className = "",
  disabled = false,
  allowClear = false,
  minWidth,
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlightIdx, setHighlightIdx] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selected = useMemo(
    () => options.find((o) => o.value === value) || null,
    [options, value]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.sublabel && o.sublabel.toLowerCase().includes(q)) ||
        o.value.toLowerCase().includes(q)
    );
  }, [options, query]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setHighlightIdx(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const choose = (val: string) => {
    onChange(val);
    setOpen(false);
    setQuery("");
  };

  return (
    <div
      ref={wrapRef}
      className={`ss-wrap ${open ? "open" : ""}`}
      style={minWidth ? { minWidth } : undefined}
    >
      <button
        type="button"
        disabled={disabled}
        className={`ss-trigger ${className}`}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className={`ss-trigger-text ${selected ? "" : "placeholder"}`}>
          {selected ? selected.label : placeholder}
        </span>
        <span className="ss-trigger-icons">
          {allowClear && value && !disabled && (
            <span
              role="button"
              tabIndex={-1}
              className="ss-clear"
              title="Clear"
              onClick={(e) => {
                e.stopPropagation();
                onChange("");
              }}
            >
              ×
            </span>
          )}
          <span className="ss-caret">▾</span>
        </span>
      </button>

      {open && (
        <div className="ss-menu" role="listbox">
          <div className="ss-search-box">
            <input
              ref={inputRef}
              type="text"
              className="ss-search-input"
              placeholder={searchPlaceholder}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setHighlightIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setHighlightIdx((i) => Math.min(i + 1, Math.max(filtered.length - 1, 0)));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setHighlightIdx((i) => Math.max(i - 1, 0));
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  if (filtered[highlightIdx]) choose(filtered[highlightIdx].value);
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  setOpen(false);
                }
              }}
            />
          </div>
          <div className="ss-options">
            {filtered.length === 0 ? (
              <div className="ss-empty">{emptyText}</div>
            ) : (
              filtered.map((opt, idx) => (
                <button
                  key={`${opt.value}-${idx}`}
                  type="button"
                  role="option"
                  aria-selected={opt.value === value}
                  className={`ss-option ${opt.value === value ? "selected" : ""} ${
                    idx === highlightIdx ? "highlighted" : ""
                  }`}
                  onMouseEnter={() => setHighlightIdx(idx)}
                  onClick={() => choose(opt.value)}
                >
                  <span className="ss-opt-label">{opt.label}</span>
                  {opt.sublabel && <span className="ss-opt-sub">{opt.sublabel}</span>}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
