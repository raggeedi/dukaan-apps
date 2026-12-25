import { useQuery } from '@powersync/react';
import { categoryEmoji, categoryLabel } from '../lib/categories';
import { foodName } from '../lib/foodNames';
import { MEAT_CATEGORIES, MEAT_KINDS, type MeatKind } from '../lib/meat';
import { kindById } from '../lib/productNames';
import { photoForName } from '../lib/shopPhotos';
import { t } from '../i18n/i18n';

// The meat and milk on the ready list that the shop doesn't sell yet. A
// product typed by hand counts too: "camel milk" is Camel milk.
export function useReadyKinds(): { kinds: MeatKind[]; loading: boolean } {
  const { data, isLoading } = useQuery<{ name: string }>('SELECT name FROM products WHERE archived_at IS NULL');
  const have = new Set(data.map((p) => photoForName(p.name)?.id));
  return { kinds: MEAT_KINDS.filter((k) => !have.has(k.id)), loading: isLoading };
}

// Those things with picture and name, by group. A tap opens the product form.
export function ReadyRows({ kinds, onPick }: { kinds: MeatKind[]; onPick: (id: string) => void }) {
  return (
    <>
      {MEAT_CATEGORIES.filter((c) => kinds.some((k) => k.category === c)).map((category) => (
        <section key={category} className="ready-group">
          <h3>
            {categoryEmoji(category)} {categoryLabel(category)}
          </h3>
          {kinds
            .filter((k) => k.category === category)
            .map((k) => (
              <button type="button" key={k.id} className="ready-row" onClick={() => onPick(k.id)}>
                <img src={kindById(k.id)!.url} alt="" loading="lazy" />
                <strong>{foodName(k.label)}</strong>
                <span className="ready-write">+ {t('Write price')}</span>
              </button>
            ))}
        </section>
      ))}
    </>
  );
}
