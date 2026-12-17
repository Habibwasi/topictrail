/**
 * Site icons are monograms, not favicons: a favicon needs the `favicon` permission or a network
 * fetch, and the redesign adds neither (BAC-94 R-5). The colour comes from a hash of the host, so
 * the same site always looks the same.
 */

/** Deep colours; white text on each passes 4.5:1 (checked in `Monogram.test.tsx`). */
export const MONOGRAM_COLOURS = ['#B42318', '#17694F', '#1D4ED8', '#6D28D9', '#9A3412', '#0E7490', '#A21CAF', '#3F4A44'];

function hash(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) >>> 0;
  return h;
}

export function monogramFor(host: string): { letter: string; colour: string } {
  const name = host.replace(/^www\./i, '');
  const letter = name.charAt(0).toUpperCase() || '?';
  return { letter, colour: MONOGRAM_COLOURS[hash(name.toLowerCase()) % MONOGRAM_COLOURS.length] ?? '#3F4A44' };
}

export default function Monogram({ host }: { host: string }) {
  const { letter, colour } = monogramFor(host);
  return (
    <span className="monogram" aria-hidden="true" style={{ background: colour }}>
      {letter}
    </span>
  );
}
