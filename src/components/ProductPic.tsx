import { shownEmoji } from '../lib/emoji';
import { shopPhotoFor } from '../lib/shopPhotos';
import { isPlateMode } from '../lib/units';

type Pictured = { name?: string | null; emoji?: string | null; photo?: string | null };

// The picture to show for a product: the photo saved with it, or in a shop
// the ready-made picture that matches its emoji. Null = show the emoji.
// (A restaurant's dishes have their own food photos.)
function pictureOf(p: Pictured): string | null {
  if (p.photo?.startsWith('data:image/')) return p.photo;
  return isPlateMode() ? null : shopPhotoFor(p.emoji, p.name);
}

// A product's picture, or its emoji when it has no picture.
export function ProductPic({ product, className = 'product-emoji' }: { product: Pictured; className?: string }) {
  const picture = pictureOf(product);
  return <span className={className}>{picture ? <img src={picture} alt="" className="product-photo" /> : shownEmoji(product.emoji ?? '📦')}</span>;
}

// The same, small enough to sit in a line of text before the name.
export function InlinePic({ product }: { product: Pictured }) {
  const picture = pictureOf(product);
  return picture ? <img className="inline-photo" src={picture} alt="" /> : <>{shownEmoji(product.emoji)}</>;
}
