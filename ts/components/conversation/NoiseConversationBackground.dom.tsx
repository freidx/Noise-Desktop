// Copyright 2026 freidx
// SPDX-License-Identifier: AGPL-3.0-only
/* oxlint-disable signal-desktop/enforce-license-comments */

import { useId, type JSX } from 'react';
import classNames from 'classnames';

import { NOISE_THEMES } from '../../types/NoiseTheme.std.ts';
import type { NoiseThemeType } from '../../types/NoiseTheme.std.ts';

// Line doodles drawn on a 24×24 grid, six per theme, each used twice per tile
const MOTIFS: Record<NoiseThemeType, ReadonlyArray<JSX.Element>> = {
  signal: [
    <path
      key="bubble"
      d="M4 5h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H10l-5 4v-4H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"
    />,
    <path
      key="heart"
      d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"
    />,
    <g key="smile">
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 14.5a4.5 4.5 0 0 0 7 0M9 9.5v1M15 9.5v1" />
    </g>,
    <path key="plane" d="M3 11l18-8-7 18-3-7-8-3zM11 14l10-11" />,
    <path
      key="star"
      d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6l-5.4 2.9 1.2-6-4.5-4.2 6.1-.7z"
    />,
    <path key="lock" d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3M12 15v2" />,
  ],
  hearth: [
    <path
      key="flame"
      d="M12 21c-4 0-6.5-2.8-6.5-6.2 0-3.6 3-5.4 3.5-9.3 2.5 1.6 3.4 3.6 3.6 5.4 1-.8 1.6-2 1.7-3.4 2.4 2 4.2 4.6 4.2 7.4 0 3.4-2.5 6.1-6.5 6.1z"
    />,
    <path
      key="mug"
      d="M5 9h11v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM16 11h1.5a2.5 2.5 0 0 1 0 5H16M9 6c-.8-.8.8-1.7 0-2.5M12.5 6c-.8-.8.8-1.7 0-2.5"
    />,
    <path
      key="spark"
      d="M12 3v5M12 16v5M3 12h5M16 12h5M7 7l1.5 1.5M17 17l-1.5-1.5"
    />,
    <path
      key="candle"
      d="M9.5 11h5v10h-5zM12 11V9M12 3c1.6 1.6 1.6 3.4 0 4.6-1.6-1.2-1.6-3 0-4.6z"
    />,
    <path key="house" d="M4 11l8-7 8 7v9H4zM10 20v-5h4v5" />,
    <path
      key="heart"
      d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"
    />,
  ],
  tide: [
    <path
      key="wave"
      d="M2 10c2.5-3 5-3 7.5 0s5 3 7.5 0 5-3 5 0M2 16c2.5-3 5-3 7.5 0s5 3 7.5 0 5-3 5 0"
    />,
    <path
      key="shell"
      d="M12 20L3.5 10.5a9.5 9.5 0 0 1 17 0zM12 20L8 8.5M12 20V7M12 20l4-11.5"
    />,
    <g key="fish">
      <path d="M3 12c3-4.5 9-5.5 13 0-4 5.5-10 4.5-13 0zM16 12l5-4v8z" />
      <circle cx="7.5" cy="11" r=".6" />
    </g>,
    <path
      key="anchor"
      d="M12 7v14M8.5 10h7M5 14a7 7 0 0 0 14 0M12 3a2 2 0 1 0 .01 0"
    />,
    <g key="bubbles">
      <circle cx="8" cy="16" r="4" />
      <circle cx="16" cy="8" r="2.5" />
      <circle cx="18" cy="17" r="1.5" />
    </g>,
    <path
      key="starfish"
      d="M12 3l2 6.2h6.5l-5.2 3.9 2 6.4L12 15.6l-5.3 3.9 2-6.4-5.2-3.9H10z"
    />,
  ],
  moss: [
    <path key="leaf" d="M5 19C5 10 10 5 19 5c0 9-5 14-14 14zM5 19l9-9" />,
    <path
      key="fern"
      d="M12 21V4M12 8l-3.5-2.5M12 8l3.5-2.5M12 12.5l-5-3M12 12.5l5-3M12 17l-5.5-3M12 17l5.5-3"
    />,
    <path key="mushroom" d="M4 12a8 7 0 0 1 16 0zM10 12v6a2 2 0 0 0 4 0v-6" />,
    <path
      key="sprout"
      d="M12 21v-9M12 12C12 8 9 6 5 6c0 4 3 6 7 6zM12 10c0-3 2.5-5 6-5 0 3-2.5 5-6 5z"
    />,
    <g key="clover">
      <circle cx="12" cy="7.5" r="3.5" />
      <circle cx="8" cy="13" r="3.5" />
      <circle cx="16" cy="13" r="3.5" />
      <path d="M12 14v7" />
    </g>,
    <path key="pine" d="M12 3l5 7h-3l4 6H6l4-6H7zM12 16v5" />,
  ],
  dusk: [
    <path key="moon" d="M15 3.5a8.5 8.5 0 1 0 5.5 13.5A7 7 0 0 1 15 3.5z" />,
    <path
      key="sparkle"
      d="M12 3c.8 5 4 8.2 9 9-5 .8-8.2 4-9 9-.8-5-4-8.2-9-9 5-.8 8.2-4 9-9z"
    />,
    <g key="planet">
      <circle cx="12" cy="12" r="5" />
      <ellipse cx="12" cy="12" rx="10" ry="3" transform="rotate(-20 12 12)" />
    </g>,
    <path
      key="cloud"
      d="M7 18h10a4 4 0 0 0 0-8 5 5 0 0 0-9.6-1.5A4.8 4.8 0 0 0 7 18z"
    />,
    <path
      key="star"
      d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6l-5.4 2.9 1.2-6-4.5-4.2 6.1-.7z"
    />,
    <path key="twinkle" d="M6 4v4M4 6h4M17 14v6M14 17h6M18 4h.01M5 18h.01" />,
  ],
  rose: [
    <g key="flower">
      <circle cx="12" cy="12" r="2" />
      <circle cx="12" cy="6.5" r="3.2" />
      <circle cx="17.2" cy="10.3" r="3.2" />
      <circle cx="15.2" cy="16.5" r="3.2" />
      <circle cx="8.8" cy="16.5" r="3.2" />
      <circle cx="6.8" cy="10.3" r="3.2" />
    </g>,
    <path
      key="tulip"
      d="M12 21v-8M7 4.5l2.5 2.5L12 3.5 14.5 7 17 4.5V9a5 5 0 0 1-10 0zM12 18c-1.8-1.8-3.8-2-5-1M12 18c1.8-1.8 3.8-2 5-1"
    />,
    <path key="petal" d="M12 3c4 4 4 10 0 18-4-8-4-14 0-18zM12 7v10" />,
    <path
      key="heart"
      d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"
    />,
    <path key="bow" d="M12 12L4 7v10zM12 12l8-5v10zM12 12l-3 8M12 12l3 8" />,
    <path
      key="bud"
      d="M12 21v-7M12 14c-3 0-5-2.5-5-6 2 0 3.5.8 5 2.5 1.5-1.7 3-2.5 5-2.5 0 3.5-2 6-5 6z"
    />,
  ],
  ink: [
    <g key="nib">
      <path d="M12 21l-5.5-9L12 3l5.5 9zM12 3v7.5" />
      <circle cx="12" cy="12" r="1.3" />
    </g>,
    <path
      key="drop"
      d="M12 3c3.5 4.5 6 7.7 6 11a6 6 0 0 1-12 0c0-3.3 2.5-6.5 6-11z"
    />,
    <path key="squiggle" d="M2 15c3-7 5 4 8-2s5 4 8-2 3-1 4-2" />,
    <path
      key="book"
      d="M3 5h6.5A2.5 2.5 0 0 1 12 7.5V20a2 2 0 0 0-2-2H3zM21 5h-6.5A2.5 2.5 0 0 0 12 7.5V20a2 2 0 0 1 2-2h7z"
    />,
    <path key="clip" d="M8 12l6-6a3 3 0 0 1 4.2 4.2l-8 8a5 5 0 0 1-7-7l7-7" />,
    <path key="asterisk" d="M12 5v14M6 8.5l12 7M18 8.5l-12 7" />,
  ],
  amoled: [
    <path
      key="sparkle"
      d="M12 6c.4 3 2.4 5 5.5 6-3.1 1-5.1 3-5.5 6-.4-3-2.4-5-5.5-6 3.1-1 5.1-3 5.5-6z"
    />,
    <path key="plus" d="M12 7v10M7 12h10" />,
    <path key="arc" d="M3 18c4-9 14-9 18 0" />,
    <circle key="ring" cx="12" cy="12" r="5" />,
    <path key="dash" d="M4 12h4M16 12h4M12 4v4M12 16v4" />,
    <path key="tri" d="M12 5l7 13H5z" />,
  ],
};

// Where each doodle sits on the 240×240 tile, and its tilt
const SLOTS: ReadonlyArray<readonly [x: number, y: number, angle: number]> = [
  [10, 12, -12],
  [70, 30, 8],
  [130, 6, -4],
  [190, 22, 14],
  [36, 86, 10],
  [100, 96, -14],
  [160, 78, 6],
  [204, 108, -8],
  [8, 160, 14],
  [70, 172, -6],
  [132, 150, 12],
  [186, 190, -10],
];

const DOTS: ReadonlyArray<readonly [x: number, y: number]> = [
  [56, 68],
  [170, 138],
  [118, 216],
  [228, 62],
  [30, 228],
];

const TILE_CLASS_NAMES = {
  signal: 'NoiseConversationBackground__tile--signal',
  hearth: 'NoiseConversationBackground__tile--hearth',
  tide: 'NoiseConversationBackground__tile--tide',
  moss: 'NoiseConversationBackground__tile--moss',
  dusk: 'NoiseConversationBackground__tile--dusk',
  rose: 'NoiseConversationBackground__tile--rose',
  ink: 'NoiseConversationBackground__tile--ink',
  amoled: 'NoiseConversationBackground__tile--amoled',
} as const satisfies Record<NoiseThemeType, string>;

const TILE_SIZE = 240;
const DOODLE_SCALE = 1.35;

// A soft gradient with line doodles, like a chat wallpaper. Every theme's
// tile is drawn and CSS shows the one for the theme on <body>, so the
// background follows the theme without knowing it.
export function NoiseConversationBackground({
  className,
}: {
  className?: string;
}): JSX.Element {
  // useId's punctuation isn't safe inside url(#…)
  const id = useId().replace(/[^\w-]/g, '');
  return (
    <div
      className={classNames('NoiseConversationBackground', className)}
      aria-hidden
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width="100%"
        height="100%"
        className="NoiseConversationBackground__doodles"
      >
        <defs>
          {NOISE_THEMES.map(theme => {
            const motif = MOTIFS[theme];
            return (
              <pattern
                key={theme}
                id={`${id}-${theme}`}
                width={TILE_SIZE}
                height={TILE_SIZE}
                patternUnits="userSpaceOnUse"
              >
                {SLOTS.map(([x, y, angle], index) => (
                  <g
                    key={`${x},${y}`}
                    transform={`translate(${x} ${y}) scale(${DOODLE_SCALE}) rotate(${angle} 12 12)`}
                  >
                    {motif[index % motif.length]}
                  </g>
                ))}
                {DOTS.map(([x, y]) => (
                  <circle key={`${x},${y}`} cx={x} cy={y} r="1.6" />
                ))}
              </pattern>
            );
          })}
        </defs>
        {NOISE_THEMES.map(theme => (
          <rect
            key={theme}
            className={classNames(
              'NoiseConversationBackground__tile',
              TILE_CLASS_NAMES[theme]
            )}
            width="100%"
            height="100%"
            fill={`url(#${id}-${theme})`}
          />
        ))}
      </svg>
    </div>
  );
}
