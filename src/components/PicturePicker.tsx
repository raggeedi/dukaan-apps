import { shownEmoji } from '../lib/emoji';
import { foodPhotoData } from '../lib/foodPhotos';
import { isMeatShop } from '../lib/meat';
import { photoGroups } from '../lib/productNames';
import { isAlwaysPhoto, searchPhotos, type ShopPhoto } from '../lib/shopPhotos';
import { FoodPhotoGrid } from './FoodPhotos';
import { useRef, useState } from 'react';
import { t, type Text } from '../i18n/i18n';

// Pictures to choose from, in groups. Any emoji works; these are the common ones.
const GROUPS: { title: Text; emojis: string }[] = [
  { title: 'Food', emojis: '🌾🍚🍞🥚🌽🍝🫘🍅🧅🥔🍌🍬🧂🫙🥫🍪🥜🍯' },
  { title: 'Drinks', emojis: '🥤🧃🥛☕🍵💧🧋🍺' },
  { title: 'Home & clothes', emojis: '🧶🟫🟥🟦🟩🧺🧼🧴🪣🕯️🧹🧻👕👗👟🧣🛏️🪑' },
  { title: 'Phone & other', emojis: '📱🔋💡🔌✏️📦💊🔨🪛🔩🛢️🎁' },
];
const split = (s: string) => [...new Intl.Segmenter().segment(s)].map((x) => x.segment);

// A photo is made small (160 × 160, cut square from the middle) before saving,
// so it is only a few KB and goes online quickly even on a slow connection.
const PHOTO_SIZE = 160;
async function smallPhoto(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PHOTO_SIZE;
  canvas.getContext('2d')!.drawImage(
    bitmap,
    (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side,
    0, 0, PHOTO_SIZE, PHOTO_SIZE,
  );
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.72);
}

type Props = {
  emoji: string;
  hasPhoto: boolean;
  onPickEmoji: (emoji: string) => void;
  onPhoto: (dataUrl: string) => void;
  onClose: () => void;
};

// "Choose a picture": take a photo of the item, or tap a ready-made picture
// or an emoji.
export function PicturePicker({ emoji, hasPhoto, onPickEmoji, onPhoto, onClose }: Props) {
  const fileBox = useRef<HTMLInputElement>(null);
  const [photoError, setPhotoError] = useState(false);
  const [search, setSearch] = useState('');
  const searching = search.trim() !== '';
  const shown = photoGroups().flatMap((g) => g.photos);
  const hits = searching ? searchPhotos(search).filter((p) => shown.includes(p)) : [];

  async function gotFile(file: File | undefined) {
    if (!file) return;
    try {
      onPhoto(await smallPhoto(file));
      onClose();
    } catch {
      // Some photo kinds (e.g. HEIC on older phones) can't be opened here.
      setPhotoError(true);
    } finally {
      if (fileBox.current) fileBox.current.value = ''; // the same photo can be picked again
    }
  }

  const photoGrid = (photos: ShopPhoto[]) => (
    <div className="food-photo-grid">
      {photos.map((p) => (
        <button
          type="button"
          key={p.id}
          onClick={async () => {
            onPhoto(await foodPhotoData(p.url));
            onClose();
          }}
        >
          <img src={p.url} alt="" loading="lazy" />
          <small>{t(p.label)}</small>
        </button>
      ))}
    </div>
  );

  return (
    <div className="sheet-backdrop top" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>{t('Choose a picture')}</h2>
          <button type="button" className="link-button" onClick={onClose}>
            {t('Close')}
          </button>
        </div>
        <p className="sheet-note">{t('The picture shows on the Sell screen so you find the product fast.')}</p>
        {/* capture: on a phone this opens the camera straight away. */}
        <input ref={fileBox} type="file" accept="image/*" capture="environment" hidden onChange={(e) => gotFile(e.target.files?.[0])} />
        <button type="button" className="photo-button" onClick={() => fileBox.current?.click()}>
          📷 {hasPhoto ? t('Take a new photo') : t('Take a photo')}
        </button>
        {photoError && <p className="form-warning">{t('Could not open this photo. Try another one, or pick a picture below.')}</p>}
        <input
          className="pic-search"
          type="search"
          placeholder={t(isMeatShop() ? 'Search, e.g. liver' : 'Search the pictures, e.g. sugar')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          // The list is inside the product form: Enter must not save it.
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.preventDefault();
          }}
        />
        {searching ? (
          <>
            {photoGrid(hits)}
            {hits.length === 0 && <p className="sheet-note">{t('No picture found. Take a photo, or empty the search to see them all.')}</p>}
          </>
        ) : (
          <>
            {photoGroups().map((g) => (
              <div key={g.title}>
                <h3>{t(g.title)}</h3>
                {photoGrid(g.photos)}
              </div>
            ))}
            {/* Cooked dishes and emojis: not for raw meat. */}
            {!isMeatShop() && (
              <>
                <h3>{t('Food photos')}</h3>
                <FoodPhotoGrid
                  onPick={(d) => {
                    onPhoto(d);
                    onClose();
                  }}
                />
                <p className="or">{t('or pick one')}</p>
                {GROUPS.map((g) => (
                  <div key={g.title}>
                    <h3>{t(g.title)}</h3>
                    <div className="emoji-grid">
                      {split(g.emojis).filter((e) => shownEmoji(e) === e && !isAlwaysPhoto(e)).map((e) => (
                        <button
                          type="button"
                          key={e}
                          className={!hasPhoto && e === emoji ? 'active' : ''}
                          onClick={() => {
                            onPickEmoji(e);
                            onClose();
                          }}
                        >
                          {e}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
