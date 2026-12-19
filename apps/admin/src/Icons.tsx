export type IconName =
  | 'home'
  | 'calendar'
  | 'bill'
  | 'chart'
  | 'settings'
  | 'plus'
  | 'search'
  | 'close';

export function IconDefinitions() {
  return (
    <svg
      aria-hidden="true"
      className="icon-definitions"
      xmlns="http://www.w3.org/2000/svg"
    >
      <symbol id="i-home" viewBox="0 0 24 24">
        <path d="m3 10 9-7 9 7v10H3z" />
        <path d="M9 20v-7h6v7" />
      </symbol>
      <symbol id="i-calendar" viewBox="0 0 24 24">
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M7 3v4m10-4v4M3 10h18" />
      </symbol>
      <symbol id="i-bill" viewBox="0 0 24 24">
        <path d="M5 3h14v18l-3-2-4 2-4-2-3 2zM9 9h6m-6 4h6" />
      </symbol>
      <symbol id="i-chart" viewBox="0 0 24 24">
        <path d="M4 20V11m5 9V5m5 15v-7m5 7V8M2 20h20" />
      </symbol>
      <symbol id="i-settings" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="3" />
        <path d="M19 12a7 7 0 0 0-.1-1l2-1.5-2-3.5-2.4 1a8 8 0 0 0-1.7-1L14.5 3h-4L10 6a8 8 0 0 0-1.7 1L6 6l-2 3.5L6 11a7 7 0 0 0 0 2l-2 1.5L6 18l2.3-1a8 8 0 0 0 1.7 1l.5 3h4l.5-3a8 8 0 0 0 1.7-1l2.3 1 2-3.5L19 13a7 7 0 0 0 0-1z" />
      </symbol>
      <symbol id="i-plus" viewBox="0 0 24 24">
        <path d="M12 4v16M4 12h16" />
      </symbol>
      <symbol id="i-search" viewBox="0 0 24 24">
        <circle cx="10.5" cy="10.5" r="6.5" />
        <path d="m16 16 5 5" />
      </symbol>
      <symbol id="i-camera" viewBox="0 0 24 24">
        <path d="M3 7h4l2-3h6l2 3h4v13H3z" />
        <circle cx="12" cy="13" r="3" />
      </symbol>
      <symbol id="i-left" viewBox="0 0 24 24">
        <path d="m15 5-7 7 7 7" />
      </symbol>
      <symbol id="i-right" viewBox="0 0 24 24">
        <path d="m9 5 7 7-7 7" />
      </symbol>
      <symbol id="i-close" viewBox="0 0 24 24">
        <path d="M5 5l14 14M19 5 5 19" />
      </symbol>
    </svg>
  );
}

export function Icon({ name }: { name: IconName }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <use href={`#i-${name}`} />
    </svg>
  );
}
