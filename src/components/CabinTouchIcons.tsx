export type CabinIconName =
  | 'tunnel'
  | 'sim'
  | 'card'
  | 'terminal'
  | 'train'
  | 'close'
  | 'node'
  | 'plus'
  | 'minus'
  | 'copy'
  | 'check';

const ICON_PATHS: Record<CabinIconName, string> = {
  // Validated 100/100 in custom-icons/validate_icon.py & logo-design/svg_audit.py (src/assets/cabin-icons/*.svg)
  tunnel:
    'M2 12L3.8 10.2L5.6 12L3.8 13.8Z M8 4.2L10.2 2H14.4V8.4H12.1V4.3H11.1L10.3 5.1V8.4H8Z M8 15.6H10.3V18.9L11.1 19.7H12.1V15.6H14.4V22H10.2L8 19.8Z M6.8 10.85H17.2L15.1 8.75L16.75 7.1L21.65 12L16.75 16.9L15.1 15.25L17.2 13.15H6.8Z',
  sim:
    'M4 2H15.2L20 6.8V22H4Z M6.2 4.2V19.8H17.8V7.7L14.3 4.2Z M8.2 9.2H15.8V11.4H8.2Z M8.2 13H11.3V17.8H8.2Z M12.7 13H15.8V17.8H12.7Z',
  card:
    'M4 4H20L22 6V18L20 20H4L2 18V6Z M4.9 6.2L4.2 6.9V17.1L4.9 17.8H19.1L19.8 17.1V6.9L19.1 6.2Z M5.6 8H18.4V10H5.6Z M5.6 12.2H10.2V15.8H5.6Z M16.6 11.8L18.8 14L16.6 16.2L14.4 14Z',
  terminal:
    'M4.2 3H22V18.8L19.8 21H2V5.2Z M5.1 5.2L4.2 6.1V18.8H18.9L19.8 17.9V5.2Z M6.6 8.2L8.1 6.7L12.4 11L8.1 15.3L6.6 13.8L9.4 11Z M12.8 14.2H17.6V16.3H12.8Z',
  train:
    'M2 5.5H7.6V14.6H2Z M3.6 7.3V11.6H6V7.3Z M9.2 5.5H14.8V14.6H9.2Z M10.8 7.3V11.6H13.2V7.3Z M16.4 5.5H22V14.6H16.4Z M18 7.3V11.6H20.4V7.3Z M2 16.8H22V19H2Z',
  close:
    'M3.6 5.3L5.3 3.6L10.3 8.6L8.6 10.3Z M18.7 3.6L20.4 5.3L15.4 10.3L13.7 8.6Z M3.6 18.7L8.6 13.7L10.3 15.4L5.3 20.4Z M13.7 15.4L15.4 13.7L20.4 18.7L18.7 20.4Z',
  node:
    'M6.2 4H10.5V6.2H7.1L5.2 8.1V15.9L7.1 17.8H10.5V20H6.2L3 16.8V7.2Z M13.5 4H17.8L21 7.2V16.8L17.8 20H13.5V17.8H16.9L18.8 15.9V8.1L16.9 6.2H13.5Z M12 8.8L15.2 12L12 15.2L8.8 12Z',
  plus:
    'M2 2H6V3.8H3.8V6H2Z M20.2 18H22V22H18V20.2H20.2Z M5 10.9H19V13.1H5Z M10.9 5H13.1V9.4H10.9Z M10.9 14.6H13.1V19H10.9Z',
  minus:
    'M2 2H6V3.8H3.8V6H2Z M20.2 18H22V22H18V20.2H20.2Z M5 10.9H19V13.1H5Z',
  copy:
    'M9 7H21V19L19 21H7V9Z M9.9 9.2L9.2 9.9V18.8H18.1L18.8 18.1V9.2Z M5 3H15V5.2H5.9L5.2 5.9V15H3V5Z',
  check:
    'M3.4 12.5L5.1 10.8L9.6 15.3L18.9 6L20.6 7.7L9.6 18.7Z M9.6 5.5L11.3 7.2L9.6 8.9L7.9 7.2Z',
};

export const STEP_ICONS: readonly CabinIconName[] = ['tunnel', 'sim', 'card', 'terminal'];

export function CabinTouchIcon({
  name,
  className = '',
}: {
  name: CabinIconName;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      aria-hidden="true"
      focusable="false"
      className={'cabin-touch-icon ' + className}
    >
      <path fill="currentColor" fillRule="evenodd" d={ICON_PATHS[name]} />
    </svg>
  );
}
