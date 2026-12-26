import { FOOD_PHOTOS, foodPhotoData } from '../lib/foodPhotos';
import { t } from '../i18n/i18n';

// A row of ready-made food photos. Tapping one gives its picture as a small
// JPEG (data URL), the same as a photo taken with the camera.
export function FoodPhotoGrid({ onPick }: { onPick: (dataUrl: string, name: string) => void }) {
  return (
    <div className="food-photo-grid">
      {FOOD_PHOTOS.map((p) => (
        <button type="button" key={p.id} onClick={async () => onPick(await foodPhotoData(p.url), t(p.label))} aria-label={t(p.label)}>
          <img src={p.url} alt="" loading="lazy" />
          <small>{t(p.label)}</small>
        </button>
      ))}
    </div>
  );
}

// More → Photo credits: who took each ready-made photo, and its licence.
export function PhotoCredits({ onClose }: { onClose: () => void }) {
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>{t('Photo credits')}</h2>
          <button type="button" className="link-button" onClick={onClose}>
            {t('Close')}
          </button>
        </div>
        <p className="sheet-note">{t('The food photos come from Wikimedia Commons. Thank you to the photographers.')}</p>
        <ul className="credit-list">
          {FOOD_PHOTOS.filter((p) => p.author).map((p) => (
            <li key={p.id}>
              <img src={p.url} alt="" />
              <span>
                <b>{t(p.label)}</b>
                <small>
                  {p.author} · <a href={p.page} target="_blank" rel="noreferrer">{p.license}</a>
                </small>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
