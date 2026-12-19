import { shownEmoji } from '../lib/emoji';

// A product's picture: its photo if one was taken, otherwise its emoji.
export function ProductPic({ product, className = 'product-emoji' }: { product: { emoji?: string | null; photo?: string | null }; className?: string }) {
  return (
    <span className={className}>
      {product.photo?.startsWith('data:image/') ? <img src={product.photo} alt="" className="product-photo" /> : shownEmoji(product.emoji ?? '📦')}
    </span>
  );
}
