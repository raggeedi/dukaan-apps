import { LANGUAGES, setLang, useLang } from './i18n';

// English / Soomaali buttons. The choice is saved on this phone only.
// Shown on the More tab and on the Welcome screen.
export function LanguagePicker() {
  const lang = useLang();
  return (
    <div className="segmented language-picker">
      {LANGUAGES.map((l) => (
        <button key={l.id} className={l.id === lang ? 'active' : ''} onClick={() => setLang(l.id)}>
          {l.label}
        </button>
      ))}
    </div>
  );
}
