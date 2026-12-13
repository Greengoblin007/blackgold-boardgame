// Nivel de una IA en la sala de espera: un botón que va cambiando fácil → normal → difícil (como en Hotel).

import { AI_LEVELS, type AiLevel } from '../engine/ai';
import { useLang, type Key } from './i18n';

export const AI_ICON: Record<AiLevel, string> = { easy: '🙂', normal: '⚖️', hard: '🔥' };

export function AiLevelButton({ level, onChange }: { level: AiLevel; onChange?: (l: AiLevel) => void }) {
  const { t } = useLang();
  const next = AI_LEVELS[(AI_LEVELS.indexOf(level) + 1) % AI_LEVELS.length];
  return (
    <button
      type="button"
      className={`ai-level ${level}`}
      disabled={!onChange}
      title={`${t(`aiHint.${level}` as Key)}${onChange ? ` ${t('aiChange')}` : ''}`}
      onClick={() => onChange?.(next)}
    >
      {AI_ICON[level]} {t(`ai.${level}` as Key)}
    </button>
  );
}
