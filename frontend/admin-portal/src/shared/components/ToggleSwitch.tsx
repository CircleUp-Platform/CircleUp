interface ToggleSwitchProps {
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  label: string;
}

export function ToggleSwitch({ checked, onChange, disabled, label }: ToggleSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={checked ? 'cu-switch cu-switch--checked' : 'cu-switch'}
    >
      <span className="cu-switch-thumb" aria-hidden="true" />
    </button>
  );
}
