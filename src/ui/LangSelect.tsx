import { LANG_NAMES, LANGS, setLang, useLang, type Lang } from './i18n';

/** El idioma, a la vista en la portada (también está en Ajustes, pero quien no entiende el
 *  idioma actual no lo busca ahí), como en Hotel. Un desplegable del sistema: en el móvil sale su rueda. */
export function LangSelect() {
  const { lang } = useLang();
  return (
    <label className="lang-select" title="Idioma · Language">
      <span aria-hidden>🌐</span>
      <span className="lang-code" aria-hidden>{lang.toUpperCase()}</span>
      <select value={lang} onChange={(e) => setLang(e.target.value as Lang)} aria-label="Idioma · Language">
        {LANGS.map((l) => <option key={l} value={l} lang={l}>{LANG_NAMES[l]}</option>)}
      </select>
    </label>
  );
}
