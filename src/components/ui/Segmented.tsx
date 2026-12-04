"use client";

interface SegmentedProps<T extends string> {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  size?: "md" | "sm";
  label?: string;
}

// Сегментированный переключатель в стиле iOS.
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  size = "md",
  label,
}: SegmentedProps<T>) {
  const sizing = size === "sm" ? "px-2.5 py-1 text-[13px]" : "px-4 py-1.5 text-[15px]";
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex shrink-0 gap-0.5 p-0.5 bg-border-light rounded-[9px]"
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(option.value)}
            className={`${sizing} rounded-[7px] whitespace-nowrap transition-all ${
              selected
                ? "bg-surface-card text-text-primary font-semibold shadow-sm"
                : "text-text-primary/80 hover:text-text-primary"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
