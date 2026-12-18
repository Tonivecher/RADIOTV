export const CREATOR_HANDLE = '@ai_Nickolai';
export const CREATOR_TELEGRAM_URL = 'https://t.me/ai_Nickolai';

interface CreatorCreditProps {
  className?: string;
  showArrow?: boolean;
}

export function CreatorCredit({ className = '', showArrow = false }: CreatorCreditProps) {
  return (
    <a
      className={className ? `creator-credit ${className}` : 'creator-credit'}
      href={CREATOR_TELEGRAM_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Created by ${CREATOR_HANDLE} on Telegram`}
    >
      <span className="creator-credit__prefix">created by</span>{' '}
      <span className="creator-credit__handle">{CREATOR_HANDLE}</span>
      {showArrow && (
        <span className="creator-credit__arrow" aria-hidden="true">
          ↗
        </span>
      )}
    </a>
  );
}
