import type { CSSProperties } from "react";

/** A segmented choice: radios kept for the keyboard and screen readers, drawn as the mockup's pills. */
export function Choice<T extends string>({
  label,
  name,
  options,
  value,
  text,
  look,
  onChange,
}: {
  label: string;
  name: string;
  options: readonly T[];
  value: T;
  text: (option: T) => string;
  /** How an option's own label looks, when it can show what it does. */
  look?: (option: T) => CSSProperties;
  onChange: (option: T) => void;
}) {
  return (
    <div className="choice" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <label key={option}>
          <input type="radio" className="sr" name={name} checked={value === option} onChange={() => onChange(option)} />
          <span className={value === option ? "on" : undefined} style={look?.(option)}>
            {text(option)}
          </span>
        </label>
      ))}
    </div>
  );
}
