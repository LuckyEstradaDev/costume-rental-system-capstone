type FilterOption<T extends string> = {value: T; label: string};

export function FilterCheckboxGroup<T extends string>({label, options, isChecked, onToggle}: {
  label: string;
  options: readonly FilterOption<T>[];
  isChecked: (value: T) => boolean;
  onToggle: (value: T) => void;
}) {
  return <fieldset className="min-w-0">
    <legend className="mb-2 text-sm font-semibold">{label}</legend>
    <div className="space-y-1">
      {options.map(({value, label}) => (
        <label key={value} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted">
          <input type="checkbox" checked={isChecked(value)} className="size-4 shrink-0 accent-primary"
            onChange={() => onToggle(value)} />
          {label}
        </label>
      ))}
    </div>
  </fieldset>;
}

export function SingleFilterGroup<T extends string>({label, options, value, emptyValue, onValueChange}: {
  label: string;
  options: readonly FilterOption<T>[];
  value: T;
  emptyValue: T;
  onValueChange: (value: T) => void;
}) {
  return <FilterCheckboxGroup
    label={label}
    options={options.filter((option) => option.value !== emptyValue)}
    isChecked={(option) => option === value}
    onToggle={(option) => onValueChange(option === value ? emptyValue : option)}
  />;
}
