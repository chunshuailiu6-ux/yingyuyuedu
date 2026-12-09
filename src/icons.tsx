import type { ReactNode, SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Svg({ size = 18, children, ...rest }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const IconBook = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 6.6C10.5 5.1 8.4 4.2 5.8 4.2H4v13.6h1.8c2.6 0 4.7.9 6.2 2.4 1.5-1.5 3.6-2.4 6.2-2.4H20V4.2h-1.8c-2.6 0-4.7.9-6.2 2.4Z" />
    <path d="M12 6.6v13.6" />
  </Svg>
);

export const IconStar = (p: IconProps) => (
  <Svg {...p}>
    <path d="m12 3.6 2.6 5.4 5.9.85-4.3 4.15 1.05 5.9L12 17.1 6.75 19.9 7.8 14 3.5 9.85l5.9-.85Z" />
  </Svg>
);

export const IconHighlighter = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 20h16" />
    <path d="M14.4 4.6 19.4 9.6 9 20H4v-5Z" />
    <path d="m12.4 6.6 5 5" />
  </Svg>
);

export const IconNote = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 4.2h14v8.9L13 20H5Z" />
    <path d="M19 13.1h-6v6.9" />
    <path d="M8 8.5h7M8 12h4" />
  </Svg>
);

export const IconSettings = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="3.2" />
    <path d="M19.3 14.6a1.7 1.7 0 0 0 .35 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.9-.33 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.11a1.7 1.7 0 0 0-1.1-1.55 1.7 1.7 0 0 0-1.9.33l-.06.06A2 2 0 1 1 3.7 16.9l.06-.06a1.7 1.7 0 0 0 .33-1.9 1.7 1.7 0 0 0-1.55-1.03H3a2 2 0 1 1 0-4h.11a1.7 1.7 0 0 0 1.55-1.1 1.7 1.7 0 0 0-.33-1.9L4.27 6.8A2 2 0 1 1 7.1 3.97l.06.06a1.7 1.7 0 0 0 1.9.33H9.1a1.7 1.7 0 0 0 1.03-1.55V3a2 2 0 1 1 4 0v.11a1.7 1.7 0 0 0 1.03 1.55 1.7 1.7 0 0 0 1.9-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.33 1.9V9.1a1.7 1.7 0 0 0 1.55 1.03H21a2 2 0 1 1 0 4h-.11a1.7 1.7 0 0 0-1.55 1.03Z" />
  </Svg>
);

export const IconPlus = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 5v14M5 12h14" />
  </Svg>
);

export const IconFolder = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3 7.4A1.4 1.4 0 0 1 4.4 6h4.2l2 2.1h9A1.4 1.4 0 0 1 21 9.5v8.1a1.4 1.4 0 0 1-1.4 1.4H4.4A1.4 1.4 0 0 1 3 17.6Z" />
  </Svg>
);

export const IconArrowLeft = (p: IconProps) => (
  <Svg {...p}>
    <path d="M19 12H5M11 6l-6 6 6 6" />
  </Svg>
);

export const IconSearch = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="11" cy="11" r="6.6" />
    <path d="m20 20-3.4-3.4" />
  </Svg>
);

export const IconTrash = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 7h16M9.5 7V5h5v2M6.5 7l.9 12.4h9.2L17.5 7M10 11v5M14 11v5" />
  </Svg>
);

export const IconCopy = (p: IconProps) => (
  <Svg {...p}>
    <rect x="8.5" y="8.5" width="11.5" height="11.5" rx="1.6" />
    <path d="M16 8.5V6.4A1.4 1.4 0 0 0 14.6 5H5.4A1.4 1.4 0 0 0 4 6.4v9.2A1.4 1.4 0 0 0 5.4 17h2.1" />
  </Svg>
);

export const IconVolume = (p: IconProps) => (
  <Svg {...p}>
    <path d="M11 5 6.6 9H3v6h3.6L11 19Z" />
    <path d="M15.2 9.2a4 4 0 0 1 0 5.6M18 6.6a8 8 0 0 1 0 10.8" />
  </Svg>
);

export const IconX = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6 6l12 12M18 6 6 18" />
  </Svg>
);

export const IconMinus = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 12h14" />
  </Svg>
);

export const IconMaximize = (p: IconProps) => (
  <Svg {...p}>
    <rect x="5" y="5" width="14" height="14" rx="1.2" />
  </Svg>
);

export const IconRestore = (p: IconProps) => (
  <Svg {...p}>
    <rect x="8.5" y="4.5" width="11" height="11" rx="1.2" />
    <path d="M15.5 15.5v3a1.2 1.2 0 0 1-1.2 1.2H5.7a1.2 1.2 0 0 1-1.2-1.2v-8.6a1.2 1.2 0 0 1 1.2-1.2h3" />
  </Svg>
);

export const IconChevronRight = (p: IconProps) => (
  <Svg {...p}>
    <path d="m9 5 7 7-7 7" />
  </Svg>
);

export const IconSparkles = (p: IconProps) => (
  <Svg {...p}>
    <path d="m11.5 3.5 1.7 4.3 4.3 1.7-4.3 1.7-1.7 4.3-1.7-4.3L5.5 9.5l4.3-1.7Z" />
    <path d="m18 14.5.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9Z" />
  </Svg>
);

export const IconDownload = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 4v11M7.5 11 12 15.5 16.5 11M4 20h16" />
  </Svg>
);

export const IconSun = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="3.8" />
    <path d="M12 2.8v2.1M12 19.1v2.1M2.8 12h2.1M19.1 12h2.1M5.5 5.5l1.5 1.5M17 17l1.5 1.5M18.5 5.5 17 7M7 17l-1.5 1.5" />
  </Svg>
);

export const IconMoon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M20.5 14.4A8.6 8.6 0 0 1 9.6 3.5a8.7 8.7 0 1 0 10.9 10.9Z" />
  </Svg>
);

export const IconType = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3.5 6.5h7M7 6.5V18" />
    <path d="m14 18 3.3-9 3.2 9M15.2 15.2h4.2" />
  </Svg>
);

export const IconCheck = (p: IconProps) => (
  <Svg {...p}>
    <path d="m5 13 4 4L19 6" />
  </Svg>
);

export const IconPencil = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17Z" />
    <path d="m14.5 5.5 3 3" />
  </Svg>
);

export const IconArrowUpRight = (p: IconProps) => (
  <Svg {...p}>
    <path d="M7 17 17 7M8.5 7H17v8.5" />
  </Svg>
);

export const IconMenu = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 7h16M4 12h16M4 17h16" />
  </Svg>
);

export const IconLayers = (p: IconProps) => (
  <Svg {...p}>
    <path d="m12 3.5 8.5 4.7L12 12.9 3.5 8.2Z" />
    <path d="m3.5 12.2 8.5 4.7 8.5-4.7M3.5 16.2l8.5 4.7 8.5-4.7" />
  </Svg>
);
