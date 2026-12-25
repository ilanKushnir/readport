import { Sheet } from '../components/ui';
import { IconCheck, IconSun } from '../components/icons';
import { useT } from '../i18n';
import { useFormat } from '../i18n/useFormat';
import {
  FONTS,
  SIZE_MAX,
  SIZE_MIN,
  WASH_MAX,
  WASH_MIN,
  type ReaderPrefs,
  type ReaderTheme,
} from './prefs';
import { ReadingPreview, type PreviewSample } from './ReadingPreview';
import { VoiceMarkGlyph } from './VoiceMarkGlyph';

export function ReaderSettingsSheet({
  prefs,
  theme,
  sample,
  rtl,
  lang,
  onChange,
  onClose,
}: {
  prefs: ReaderPrefs;
  /** The page's theme as it is drawn, 'auto' resolved. */
  theme: ReaderTheme;
  /** The page's own words, for the preview; none on a page with no text. */
  sample: PreviewSample | null;
  rtl: boolean;
  lang: string | null;
  onChange: (p: ReaderPrefs) => void;
  onClose: () => void;
}) {
  const t = useT();
  const f = useFormat();
  const set = <K extends keyof ReaderPrefs>(k: K, v: ReaderPrefs[K]) =>
    onChange({ ...prefs, [k]: v });
  const themes: { value: ReaderPrefs['theme']; label: string }[] = [
    { value: 'auto', label: t('reader.theme.auto') },
    { value: 'paper', label: t('reader.theme.paper') },
    { value: 'sepia', label: t('reader.theme.sepia') },
    { value: 'night', label: t('reader.theme.night') },
    { value: 'contrast', label: t('reader.theme.contrast') },
  ];
  return (
    <Sheet placement="corner" title={t('reader.settings.title')} onClose={onClose}>
      {sample && (
        <ReadingPreview prefs={prefs} theme={theme} sample={sample} rtl={rtl} lang={lang} />
      )}
      <div className="rs-group" role="group" aria-label={t('reader.settings.theme')}>
        <div className="rs-themes">
          {themes.map((th) => (
            <button
              key={th.value}
              className={`rs-swatch rs-swatch--${th.value}`}
              aria-pressed={prefs.theme === th.value}
              aria-label={t('reader.settings.themeLabel', { name: th.label })}
              onClick={() => set('theme', th.value)}
            >
              <span className="rs-swatch__disc" aria-hidden="true">
                Aa
              </span>
              <span className="rs-swatch__label">{th.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="rs-group">
        <div className="rs-size" role="group" aria-label={t('reader.settings.textSize')}>
          <button
            className="rs-size__btn"
            style={{ fontSize: 17 }}
            aria-label={t('reader.settings.smaller')}
            disabled={prefs.size <= SIZE_MIN}
            onClick={() => set('size', Math.max(SIZE_MIN, prefs.size - 1))}
          >
            A
          </button>
          <span className="rs-size__value" aria-live="polite">
            {prefs.size}
            <small>px</small>
          </span>
          <button
            className="rs-size__btn"
            style={{ fontSize: 26 }}
            aria-label={t('reader.settings.larger')}
            disabled={prefs.size >= SIZE_MAX}
            onClick={() => set('size', Math.min(SIZE_MAX, prefs.size + 1))}
          >
            A
          </button>
        </div>
        <label className="rs-slider" htmlFor="rs-dim">
          <IconSun size={16} style={{ opacity: 0.55 }} />
          <input
            id="rs-dim"
            className="slider"
            type="range"
            min={0.35}
            max={1}
            step={0.05}
            value={prefs.brightness}
            aria-label={t('reader.settings.brightness')}
            onChange={(e) => set('brightness', Number(e.target.value))}
          />
          <IconSun size={22} />
        </label>
      </div>

      <div className="rs-group" role="group" aria-label={t('reader.settings.font')}>
        <div className="rs-label">{t('reader.settings.font')}</div>
        <div className="rs-fonts">
          {(Object.keys(FONTS) as (keyof typeof FONTS)[]).map((k) => (
            <button
              key={k}
              className="rs-font"
              aria-pressed={prefs.font === k}
              style={{ fontFamily: FONTS[k].stack }}
              onClick={() => set('font', k)}
            >
              <span className="rs-font__sample" aria-hidden="true">
                Aa
              </span>
              <span className="rs-font__name">
                {t(FONTS[k].label)}
                <small>{t(FONTS[k].note)}</small>
              </span>
              {prefs.font === k && <IconCheck size={18} />}
            </button>
          ))}
        </div>
      </div>

      {/* How the book moves. Choosing Pages or Scroll changes what the rest
          of this group can even mean, so what belongs to each mode is nested
          under it rather than listed beside it - Columns used to sit under
          the heading "Progress bar", which is neither. */}
      <div className="rs-group">
        <div className="rs-label">{t('reader.settings.mode')}</div>
        <div className="segmented" role="group" aria-label={t('reader.settings.mode')}>
          <button
            aria-pressed={prefs.mode === 'paginated'}
            onClick={() => set('mode', 'paginated')}
          >
            {t('reader.mode.paginated')}
          </button>
          <button aria-pressed={prefs.mode === 'scroll'} onClick={() => set('mode', 'scroll')}>
            {t('reader.mode.scroll')}
          </button>
        </div>

        {prefs.mode === 'paginated' ? (
          <>
            <div className="rs-label rs-label--sub">{t('reader.settings.columns')}</div>
            <div className="segmented" role="group" aria-label={t('reader.settings.columns')}>
              {(['auto', 'one', 'two'] as const).map((c) => (
                <button
                  key={c}
                  aria-pressed={prefs.columns === c}
                  onClick={() => set('columns', c)}
                >
                  {t(`reader.columns.${c}` as const)}
                </button>
              ))}
            </div>

            <div className="rs-label rs-label--sub">{t('reader.settings.pageTurn')}</div>
            <div className="segmented" role="group" aria-label={t('reader.settings.pageTurn')}>
              {(['slide', 'fade', 'instant'] as const).map((v) => (
                <button
                  key={v}
                  aria-pressed={prefs.pageTurn === v}
                  onClick={() => set('pageTurn', v)}
                >
                  {t(`reader.pageTurn.${v}` as const)}
                </button>
              ))}
            </div>
            <p className="rs-note">{t('reader.settings.pagesNote')}</p>
          </>
        ) : (
          <p className="rs-note">{t('reader.settings.scrollNote')}</p>
        )}
      </div>

      <div className="rs-group">
        <div className="rs-label">{t('reader.settings.progressBar')}</div>
        <div className="segmented" role="group" aria-label={t('reader.settings.progressBar')}>
          {(['full', 'compact', 'hidden'] as const).map((v) => (
            <button
              key={v}
              aria-pressed={prefs.progressBar === v}
              onClick={() => set('progressBar', v)}
            >
              {t(`reader.progressBar.${v}` as const)}
            </button>
          ))}
        </div>
      </div>

      <div className="rs-group">
        <div className="rs-label">{t('reader.settings.voiceMark')}</div>
        {/* Drawn rather than described: a page with a mark beside the line
            being read, or with the sentence itself washed. The words are
            on each for anyone who cannot see the drawing. */}
        <div className="vm-tiles" role="group" aria-label={t('reader.settings.voiceMark')}>
          {(['margin', 'wash'] as const).map((v) => (
            <button
              key={v}
              type="button"
              className="vm-tile"
              aria-pressed={prefs.voiceMark === v}
              aria-label={t(`reader.voiceMark.${v}` as const)}
              title={t(`reader.voiceMark.${v}` as const)}
              onClick={() => set('voiceMark', v)}
            >
              <VoiceMarkGlyph kind={v} />
            </button>
          ))}
        </div>
        {/* How strongly the sentence is lit - only where it is lit. */}
        {prefs.voiceMark === 'wash' && (
          <label className="rs-slider rs-slider--wash" htmlFor="rs-wash">
            <span className="rs-slider__name">{t('reader.settings.washStrength')}</span>
            <input
              id="rs-wash"
              className="slider"
              type="range"
              min={WASH_MIN}
              max={WASH_MAX}
              step={0.01}
              value={prefs.washOpacity}
              aria-label={t('reader.settings.washStrengthLabel')}
              aria-valuetext={f.percent(prefs.washOpacity)}
              onChange={(e) => set('washOpacity', Number(e.target.value))}
            />
            <span className="rs-slider__val">{f.percent(prefs.washOpacity)}</span>
          </label>
        )}
      </div>

      <div className="rs-group">
        <div className="rs-label">{t('reader.settings.spacing')}</div>
        <label className="rs-slider" htmlFor="rs-leading">
          <span className="rs-slider__name">{t('reader.settings.lines')}</span>
          <input
            id="rs-leading"
            className="slider"
            type="range"
            min={1.3}
            max={2.1}
            step={0.04}
            value={prefs.lineHeight}
            aria-label={t('reader.settings.lineHeight')}
            onChange={(e) => set('lineHeight', Number(e.target.value))}
          />
          <span className="rs-slider__val">{prefs.lineHeight.toFixed(2)}</span>
        </label>
        <label className="rs-slider" htmlFor="rs-weight">
          <span className="rs-slider__name">{t('reader.settings.weight')}</span>
          <input
            id="rs-weight"
            className="slider"
            type="range"
            min={300}
            max={700}
            step={20}
            value={prefs.weight}
            aria-label={t('reader.settings.fontWeight')}
            onChange={(e) => set('weight', Number(e.target.value))}
          />
          <span className="rs-slider__val">{prefs.weight}</span>
        </label>
        <div className="segmented" role="group" aria-label={t('reader.settings.margins')}>
          {(['compact', 'normal', 'wide'] as const).map((m) => (
            <button key={m} aria-pressed={prefs.margin === m} onClick={() => set('margin', m)}>
              {t(`reader.margin.${m}` as const)}
            </button>
          ))}
        </div>
      </div>

      <div className="rs-group">
        <div className="rs-label">{t('reader.settings.text')}</div>
        <div className="segmented" role="group" aria-label={t('reader.settings.alignment')}>
          <button aria-pressed={prefs.align === 'start'} onClick={() => set('align', 'start')}>
            {t('reader.align.start')}
          </button>
          <button aria-pressed={prefs.align === 'justify'} onClick={() => set('align', 'justify')}>
            {t('reader.align.justify')}
          </button>
        </div>
        <label className="rs-toggle">
          <span>{t('reader.settings.hyphenation')}</span>
          <input
            type="checkbox"
            role="switch"
            checked={prefs.hyphens}
            onChange={(e) => set('hyphens', e.target.checked)}
          />
        </label>
      </div>
    </Sheet>
  );
}
