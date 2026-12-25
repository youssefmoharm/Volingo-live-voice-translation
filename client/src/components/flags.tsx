import type { Language } from '@volingo/shared';
import type { ReactElement } from 'react';

/*
 * Small inline SVG flags for the six languages. Inline SVG instead of emoji
 * flags because Windows does not draw flag emoji (it shows the letters "EG").
 * All flags share a 30×20 viewBox so they line up in a list.
 */

function EgyptFlag() {
  return (
    <>
      <rect width="30" height="20" fill="#fff" />
      <rect width="30" height="6.667" fill="#CE1126" />
      <rect y="13.333" width="30" height="6.667" fill="#000" />
      {/* Eagle of Saladin, simplified to read at small sizes. */}
      <g fill="#C09300">
        <path d="M15 6.9c-.55 0-.9.4-.9.85 0 .3.15.55.35.7l-.45 3.1h2l-.45-3.1c.2-.15.35-.4.35-.7 0-.45-.35-.85-.9-.85z" />
        <path d="M14.1 8.6l-2.6.9.4 2.7 2.2-.5zM15.9 8.6l2.6.9-.4 2.7-2.2-.5z" />
        <path d="M13.9 12.1h2.2l.5.9h-3.2z" />
      </g>
    </>
  );
}

function UsaFlag() {
  const stripe = 20 / 13;
  const cantonH = stripe * 7;
  const stars: { x: number; y: number }[] = [];
  for (let row = 0; row < 5; row++) {
    const count = row % 2 === 0 ? 6 : 5;
    for (let i = 0; i < count; i++) {
      stars.push({
        x: (row % 2 === 0 ? 1.1 : 2.1) + i * 2,
        y: 1.2 + row * ((cantonH - 2.4) / 4),
      });
    }
  }
  return (
    <>
      <rect width="30" height="20" fill="#fff" />
      {Array.from({ length: 7 }, (_, i) => (
        <rect key={i} y={i * 2 * stripe} width="30" height={stripe} fill="#B31942" />
      ))}
      <rect width="12" height={cantonH} fill="#0A3161" />
      <g fill="#fff">
        {stars.map((s, i) => (
          <circle key={i} cx={s.x} cy={s.y} r="0.42" />
        ))}
      </g>
    </>
  );
}

function FranceFlag() {
  return (
    <>
      <rect width="10" height="20" fill="#0055A4" />
      <rect x="10" width="10" height="20" fill="#fff" />
      <rect x="20" width="10" height="20" fill="#EF4135" />
    </>
  );
}

function SaudiFlag() {
  // Green field; the shahada and sword simplified to white strokes.
  return (
    <>
      <rect width="30" height="20" fill="#006C35" />
      <g fill="#fff">
        <rect x="8" y="6" width="14" height="1.4" rx="0.7" />
        <rect x="9.5" y="8.4" width="11" height="1.2" rx="0.6" />
        <rect x="8.5" y="13" width="13" height="0.9" rx="0.45" />
        <rect x="20.8" y="12.6" width="1.6" height="1.7" rx="0.4" />
      </g>
    </>
  );
}

function JordanFlag() {
  return (
    <>
      <rect width="30" height="6.667" fill="#000" />
      <rect y="6.667" width="30" height="6.667" fill="#fff" />
      <rect y="13.333" width="30" height="6.667" fill="#007A3D" />
      <path d="M0 0L15 10L0 20z" fill="#CE1126" />
      <path
        d="M5 8.4l.5 1.1 1.2-.3-.6 1.1 1 .7-1.2.2.1 1.2-1-.7-1 .7.1-1.2-1.2-.2 1-.7-.6-1.1 1.2.3z"
        fill="#fff"
      />
    </>
  );
}

function MoroccoFlag() {
  return (
    <>
      <rect width="30" height="20" fill="#C1272D" />
      <path
        d="M15 5.2l2.82 8.68-7.39-5.36h9.14l-7.39 5.36z"
        fill="none"
        stroke="#006233"
        strokeWidth="0.75"
        strokeLinejoin="round"
      />
    </>
  );
}

const FLAGS: Record<Language, () => ReactElement> = {
  'ar-EG': EgyptFlag,
  'ar-SA': SaudiFlag,
  'ar-JO': JordanFlag,
  'ar-MA': MoroccoFlag,
  'en-US': UsaFlag,
  'fr-FR': FranceFlag,
};

/** The flag shown for a language: Egypt, Saudi Arabia, Jordan, Morocco, United States, France. */
export function Flag({ code, className }: { code: Language; className?: string }) {
  const Shape = FLAGS[code];
  return (
    <svg
      viewBox="0 0 30 20"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <Shape />
    </svg>
  );
}
