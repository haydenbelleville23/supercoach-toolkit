"use client";

import { useId, useState } from "react";

import type { ParsedValue } from "@/lib/planner/startingValues";

/**
 * A required starting number on My Team (cash, trades or boosts). It
 * starts empty with a placeholder: empty is "not set" (null), and a typed
 * 0 is a real, set value. The text is kept as typed; whenever it parses
 * the value is saved, otherwise the value is null and a short red message
 * says why (text, a negative, too many boosts). While not set or invalid
 * the box has a red outline. Money shows as "$450,000" once set and you
 * leave the box. Numeric keyboard on phones (inputMode).
 */
export default function StartingValueField({
  label,
  value,
  onChange,
  parse,
  placeholder,
  money = false,
}: {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  /** Text to value, or an error (parseCash, parseWhole, parseBoosts). */
  parse: (text: string) => ParsedValue;
  placeholder: string;
  /** Show as $450,000 once set. */
  money?: boolean;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const format = (n: number | null) =>
    n === null
      ? ""
      : money
        ? `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-AU", { maximumFractionDigits: 2 })}`
        : String(n);

  const [text, setText] = useState(format(value));
  const [lastValue, setLastValue] = useState(value);

  // The saved value changed elsewhere (import, another tab): show it.
  if (value !== lastValue) {
    setLastValue(value);
    if (parse(text).value !== value) setText(format(value));
  }

  const { error } = parse(text);
  const notSet = value === null;

  return (
    <div>
      <label htmlFor={id} className="block text-xs font-semibold uppercase tracking-wide text-slate-400">
        {label}
        <span aria-hidden="true" className="ml-0.5 text-red-400">
          *
        </span>
      </label>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        required
        aria-required="true"
        aria-invalid={notSet || undefined}
        aria-describedby={error ? errorId : undefined}
        placeholder={placeholder}
        value={text}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          const parsed = parse(next).value;
          if (parsed !== value) {
            setLastValue(parsed);
            onChange(parsed);
          }
        }}
        onBlur={() => {
          const parsed = parse(text);
          if (parsed.value !== null) setText(format(parsed.value));
        }}
        className={`mt-1 w-full rounded-lg border bg-slate-950 px-3 py-2 text-sm tabular-nums outline-none placeholder:text-slate-400 ${
          notSet ? "border-red-500 focus:border-red-400" : "border-slate-700 focus:border-violet-500"
        }`}
      />
      {error && (
        <p id={errorId} className="mt-1 text-xs font-semibold text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
