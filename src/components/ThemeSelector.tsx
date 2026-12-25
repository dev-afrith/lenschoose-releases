import { Palette } from 'lucide-react';
import { useConfirm } from '../context/ConfirmationContext';
import { LENS_THEMES, type LensThemeId, useTheme } from '../context/ThemeContext';

interface ThemeSelectorProps {
  compact?: boolean;
}

export function ThemeSelector({ compact = false }: ThemeSelectorProps) {
  const { theme, setTheme } = useTheme();
  const { confirm } = useConfirm();

  const handleThemeChange = async (nextId: LensThemeId) => {
    if (nextId === theme) return;
    const label = LENS_THEMES.find((t) => t.id === nextId)?.label ?? nextId;
    const ok = await confirm({
      title: 'Change Application Theme?',
      message: `Apply the "${label}" theme across LensChoose?`,
      details: [{ label: 'Selected Theme', value: label }],
      confirmLabel: 'Apply Theme',
      icon: 'save',
    });
    if (ok) {
      setTheme(nextId);
    }
  };

  return (
    <div className="inline-flex items-center gap-1.5 sm:gap-2 shrink-0">
      <Palette className="w-3.5 h-3.5 text-[var(--lc-text-muted)] shrink-0" />
      <label
        htmlFor="lens-theme-select"
        className={`${compact ? 'hidden lg:inline' : ''} text-xs font-medium text-[var(--lc-text-muted)] whitespace-nowrap`}
      >
        Theme
      </label>
      <select
        id="lens-theme-select"
        aria-label="Choose application theme"
        value={theme}
        onChange={(e) => void handleThemeChange(e.target.value as LensThemeId)}
        className={`h-8 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] font-medium text-[var(--lc-text)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)] ${
          compact ? 'px-1.5 sm:px-2.5 text-[11px] sm:text-xs max-w-[92px] sm:max-w-none' : 'px-2.5 text-xs'
        }`}
      >
        {LENS_THEMES.map((opt) => (
          <option key={opt.id} value={opt.id}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  );
}
