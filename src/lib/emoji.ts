// Some pictures are newer emojis that older computers (like Windows 10) draw
// as an empty box. On those computers we show a close older picture instead.
const OLDER: Record<string, string> = {
  '🫓': '🥙', // flatbread (muufo, sabaayad)
  '🧋': '🥤', // bubble tea
  '🪛': '🔧', // screwdriver
  '🪣': '🧺', // bucket
  '🫘': '🥜', // beans
  '🫙': '🥫', // jar
  '🫒': '🥕', // olive (a cost type picked before it was taken out of the list)
};

const known = new Map<string, boolean>();

// Does this computer draw the emoji in colour? An empty box is drawn in one
// grey colour, a real emoji has coloured pixels.
function drawsInColour(e: string): boolean {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 32;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return true;
    ctx.font = '28px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#000';
    ctx.fillText(e, 0, 0);
    const px = ctx.getImageData(0, 0, 32, 32).data;
    for (let i = 0; i < px.length; i += 4) {
      const [r, g, b, a] = [px[i], px[i + 1], px[i + 2], px[i + 3]];
      if (a > 0 && (Math.abs(r - g) > 20 || Math.abs(g - b) > 20 || Math.abs(r - b) > 20)) return true;
    }
    return false;
  } catch {
    return true;
  }
}

// The emoji to show: the same one, or an older look-alike if this computer
// can't draw it.
export function shownEmoji(e: string | null | undefined): string {
  if (!e) return '';
  const older = OLDER[e];
  if (!older) return e;
  if (!known.has(e)) known.set(e, drawsInColour(e));
  return known.get(e) ? e : older;
}
