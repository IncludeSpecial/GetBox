import type { ReactNode } from 'react';

interface IconProps {
  size?: number;
  className?: string;
}

const defaults = { size: 16, className: '' };

function Svg({ size, className, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size ?? defaults.size}
      height={size ?? defaults.size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      {children}
    </svg>
  );
}

export function IconHome(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M3 10.5 12 3l9 7.5V21a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1v-10.5z" />
    </Svg>
  );
}

export function IconCatalog(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <rect x="14" y="14" width="7" height="7" rx="1" />
    </Svg>
  );
}

export function IconStar(props: IconProps) {
  return (
    <Svg {...props}>
      <polygon points="12 2 15 9 22 9 16.5 13.5 18.5 21 12 17 5.5 21 7.5 13.5 2 9 9 9" />
    </Svg>
  );
}

export function IconStarFilled(props: IconProps) {
  return (
    <svg
      width={props.size ?? 16}
      height={props.size ?? 16}
      viewBox="0 0 24 24"
      fill="currentColor"
      className={props.className}
      aria-hidden
    >
      <polygon points="12 2 15 9 22 9 16.5 13.5 18.5 21 12 17 5.5 21 7.5 13.5 2 9 9 9" />
    </svg>
  );
}

export function IconCheck(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M20 6 9 17l-5-5" />
    </Svg>
  );
}

export function IconSearch(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3-3" />
    </Svg>
  );
}

export function IconSettings(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
    </Svg>
  );
}

export function IconRefresh(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M21 12a9 9 0 1 1-2.64-6.36" />
      <path d="M21 3v6h-6" />
    </Svg>
  );
}

export function IconQueue(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
    </Svg>
  );
}

export function IconClose(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M18 6 6 18M6 6l12 12" />
    </Svg>
  );
}

export function IconMinimize(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M5 12h14" />
    </Svg>
  );
}

export function IconMaximize(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="5" y="5" width="14" height="14" rx="1" />
    </Svg>
  );
}

export function IconRestore(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8 8h10v10H8z" />
      <path d="M6 14V6h8" />
    </Svg>
  );
}

export function IconAlert(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 9v4M12 17h.01" />
      <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
    </Svg>
  );
}

export function IconChevronLeft(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m15 18-6-6 6-6" />
    </Svg>
  );
}

export function IconChevronRight(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m9 18 6-6-6-6" />
    </Svg>
  );
}

export function monogramColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  const hue = Math.abs(hash) % 360;
  return `hsl(${hue}, 45%, 32%)`;
}

export function monogramLetter(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  return trimmed[0].toUpperCase();
}

const navPaths: Record<string, string> = {
  home: 'M3 10 12 3 21 10V21H15V14H9V21H3Z',
  catalog: 'M3 3H10V10H3Z M14 3H21V10H14Z M3 14H10V21H3Z M14 14H21V21H14Z',
  packages: 'M3 7 12 2 21 7 21 17 12 22 3 17Z M3 7 12 12 21 7 M12 12V22 M7.5 4.5 16.5 9.5',
  recommended: 'M10 4Q11 12 18 13Q11 14 10 22Q9 14 2 13Q9 12 10 4Z M19 2V8M16 5H22',
  favorites: 'M12 2 15 8.5 22 9.5 17 14.5 18 21.5 12 18 6 21.5 7 14.5 2 9.5 9 8.5Z',
  installed: 'M21 12A9 9 0 1 1 3 12A9 9 0 1 1 21 12 M8 12 11 15 16 9',
  updates: 'M3 11A9 9 0 0 1 20 8M20 3V8H15 M21 13A9 9 0 0 1 4 16 M4 21V16H9',
  profiles: 'M12 3 2 8l10 5 10-5z M3 12l9 5 9-5M3 16l9 5 9-5',
  notes: 'M4 3h16v12l-6 6H4z M14 21v-6h6M8 8h8M8 12h4',
  education: 'M2 9l10-5 10 5-10 5z M6 11v6q6 5 12 0v-6M22 9v7',
  audio: 'M9 18V6l12-3v12M9 9l12-3M9 18a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0M21 15a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0',
  design: 'M12 2 3 7v10l9 5 9-5V7z M3 7l9 5 9-5M12 12v10',
  ai: 'M10 3Q10 10 3 11q7 1 7 9 1-7 8-9-7-1-8-8z M18 2v5M15.5 4.5h5M19 16v5m-2.5-2.5h5',
  sdk: 'M5 5h14v14H5z M9 9h6v6H9z M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3',
  terminal: 'M3 4h18v16H3z M7 9l3 3-3 3M13 15h4',
  data: 'M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0M4 6v12a8 3 0 1 0 16 0V6M4 12a8 3 0 1 0 16 0',
  network: 'M9 3h6v5H9z M2 16h6v5H2z M16 16h6v5h-6z M12 8v4M5 16v-4h14v4',
  files: 'M2 6q0-2 2-2h6l3 3h7q2 0 2 2v9q0 2-2 2H4q-2 0-2-2z M2 10h20',
  games: 'M8 16 5 19Q1 21 2 15L3 9Q4 5 8 6H16Q20 5 21 9L22 15Q23 21 19 19L16 16Z M6 11H10M8 9V13M16 12H16.2M18 10H18.2',
  browsers: 'M21 12A9 9 0 1 1 3 12A9 9 0 1 1 21 12M3 12H21M12 3Q4 12 12 21Q20 12 12 3',
  comms: 'M4 17Q2 15 2 11Q2 3 12 3Q22 3 22 11Q22 19 12 19H9L3 22Z M7 11H7.2M12 11H12.2M17 11H17.2',
  media: 'M21 12A9 9 0 1 1 3 12A9 9 0 1 1 21 12M10 8V16L16 12Z',
  graphics: 'M3 4H21V20H3Z M3 17 9 11 13 15 16 12 21 17 M16 8H16.4',
  dev: 'M7 6 2 12 7 18M17 6 22 12 17 18M14 3 10 21',
  office: 'M5 2H14L19 7V22H5Z M13 2V8H19M9 12H15M9 16H13',
  security: 'M12 2 21 6Q21 18 12 22Q3 18 3 6Z M8 12 11 15 16 9',
  system: 'M2 4H22V17H2Z M12 17V21M7 21H17',
  utils: 'M21 7A6 6 0 0 1 14 14L7 21A3 3 0 0 1 3 17L10 10A6 6 0 0 1 17 3L13 7 17 11Z',
};

export function NavIcon({ name }: { name: string }) {
  return <Svg size={18} className="nav-icon"><path strokeWidth={1.7} d={navPaths[name] ?? navPaths.catalog} /></Svg>;
}

export function IconDownload(props: IconProps) {
  return <Svg {...props}><path d="M12 3V15M7 10L12 15L17 10M4 15V20H20V15" /></Svg>;
}
