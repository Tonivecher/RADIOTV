import { FloatPanel } from './SpatialMotion';
import { usePlayerFold } from './PlayerFold';
import React, { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/I18nContext';
import { localizeSetCode } from '../i18n/translations';
import {
  ChatMessageItem,
  REACTION_CATALOG,
  ReactionKind,
  UserSession,
} from '../types/radio';
import { formatTimecode } from '../utils/pow';
import { AtollSplitHeading } from './living/AtollSplitHeading';
import { RollingNumber } from './living/RollingNumber';

interface LiveEtherChatProps {
  messages: ChatMessageItem[];
  listenersCount: number;
  session: UserSession | null;
  activeSetCode: string;
  currentPositionSec: number;
  onSendMessage: (text: string) => Promise<void>;
  onReactToMessage: (messageId: number, kind: ReactionKind) => Promise<void>;
  onOpenAuthModal: () => void;
  renderReactionIcon: (kind: ReactionKind, size?: number) => React.ReactNode;
}

export const LiveEtherChat: React.FC<LiveEtherChatProps> = ({
  messages,
  listenersCount,
  session,
  activeSetCode,
  currentPositionSec,
  onSendMessage,
  onReactToMessage,
  onOpenAuthModal,
  renderReactionIcon,
}) => {
  const { locale, t, reactionLabels } = useI18n();
  const chatFold = usePlayerFold('chat');
  const [errorText, setErrorText] = useState('');
  const [draft, setDraft] = useState<string>('');
  const [sending, setSending] = useState<boolean>(false);
  const [openPickerForId, setOpenPickerForId] = useState<number | null>(null);
  const feedRef = useRef<HTMLDivElement | null>(null);
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const focusPickerOnOpen = useRef<'first' | 'last' | null>(null);

  const visibleMessages = messages.slice(-5);

  useEffect(() => {
    if (openPickerForId === null) return;
    const anchor = pickerRef.current;
    if (!anchor) return;
    const focus = focusPickerOnOpen.current;
    focusPickerOnOpen.current = null;
    if (focus) {
      const items = anchor.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
      (focus === 'first' ? items[0] : items[items.length - 1])?.focus();
    }
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !anchor.contains(event.target)) setOpenPickerForId(null);
    };
    document.addEventListener('pointerdown', dismissOutside);
    return () => document.removeEventListener('pointerdown', dismissOutside);
  }, [openPickerForId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setErrorText('');
    try {
      await onSendMessage(text);
      setDraft((current) => current.trim() === text ? '' : current);
      if (feedRef.current) {
        feedRef.current.scrollTop = feedRef.current.scrollHeight;
      }
    } catch (error) {
      setErrorText(error instanceof Error ? error.message : t.chat.sendFailed);
    } finally {
      setSending(false);
    }
  };

  const react = async (id: number, kind: ReactionKind) => {
    setErrorText('');
    try {
      await onReactToMessage(id, kind);
    } catch (error) {
      setErrorText(
        error instanceof Error ? error.message : t.chat.reactFailed
      );
    }
  };

  return (
    <FloatPanel className="glass-double-shell chat-shell" aria-label={t.chat.panelAria}>
      <div className="glass-double-core chat-core">
        {/* Top Header */}
        <div className="chat-header">
          <div className="chat-header__left">
            <span className="section-eyebrow">
              <span className="editorial-index num-tabular">04</span> · {t.chat.eyebrow}
            </span>
            <AtollSplitHeading as="h2" text={t.chat.heading} className="section-heading" />
            {chatFold.button(t.chat.heading)}
          </div>

          <div className="chat-header__right">
            <span className="chat-online-pill num-tabular">
              <span className="pulse-beacon is-live">
                <span className="pulse-beacon__core" />
                <span className="pulse-beacon__ring" />
              </span>
              <span>{t.chat.connections(listenersCount)}</span>
            </span>

            {session ? (
              <button
                type="button"
                className="glass-pill-btn"
                onClick={onOpenAuthModal}
                title={t.chat.editProfileTitle}
              >
                <span>@{session.callsign}</span>
              </button>
            ) : (
              <button
                type="button"
                className="glass-pill-btn"
                onClick={onOpenAuthModal}
              >
                <span>{t.chat.signIn}</span>
              </button>
            )}
          </div>
        </div>

        <div {...chatFold.panel}>
        <div className="atoll-arch-line" data-line-width-anim="" aria-hidden="true" />

        {/* Open Airy Messages Stream (hairline separators, no nested boxes) */}
        <div ref={feedRef} className="chat-stream" role="log" aria-label={t.chat.heading} data-lenis-prevent="">
          {visibleMessages.length === 0 && (
            <p className="chat-empty">{t.chat.empty}</p>
          )}
          {visibleMessages.map((msg) => {
            const reactionEntries = Object.entries(msg.reactions || {}).filter(
              ([, count]) => (count || 0) > 0
            ) as Array<[ReactionKind, number]>;

            const pickerOpen = openPickerForId === msg.id;
            const pickerId = `chat-reactions-${msg.id}`;
            return (
              <article key={msg.id} className="chat-entry">
                <div className="chat-entry__meta">
                  <strong className="chat-entry__author">@{msg.callsign}</strong>
                  <span className="chat-entry__stamp num-tabular">
                    {localizeSetCode(msg.setCode, locale)} ·{' '}
                    {formatTimecode(msg.setTimestampSec)}
                  </span>
                </div>

                <p className="chat-entry__body">{msg.text}</p>

                <div className="chat-entry__reactions">
                  {reactionEntries.map(([kind, count]) => (
                    <button
                      key={kind}
                      type="button"
                      className="chat-react-chip"
                      aria-label={`${reactionLabels[kind]?.label || kind}: ${count}`}
                      onClick={() => void react(msg.id, kind)}
                    >
                      {renderReactionIcon(kind, 13)}
                      <span>{count}</span>
                    </button>
                  ))}

                  <div
                    className="chat-picker-anchor"
                    ref={pickerOpen ? pickerRef : undefined}
                    onBlur={(event) => {
                      if (pickerOpen && !event.currentTarget.contains(event.relatedTarget)) setOpenPickerForId(null);
                    }}
                    onKeyDown={(event) => {
                      if (!pickerOpen || event.key !== 'Escape') return;
                      event.preventDefault();
                      event.currentTarget.querySelector<HTMLButtonElement>('.chat-react-trigger')?.focus();
                      setOpenPickerForId(null);
                    }}
                  >
                    <button
                      type="button"
                      className="chat-react-trigger"
                      aria-haspopup="menu"
                      aria-expanded={pickerOpen}
                      aria-controls={pickerOpen ? pickerId : undefined}
                      onClick={(event) => {
                        focusPickerOnOpen.current = event.detail === 0 ? 'first' : null;
                        setOpenPickerForId(pickerOpen ? null : msg.id);
                      }}
                      onKeyDown={(event) => {
                        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
                        event.preventDefault();
                        const focus = event.key === 'ArrowDown' ? 'first' : 'last';
                        if (pickerOpen) {
                          const items = pickerRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
                          if (items) (focus === 'first' ? items[0] : items[items.length - 1])?.focus();
                        } else {
                          focusPickerOnOpen.current = focus;
                          setOpenPickerForId(msg.id);
                        }
                      }}
                    >
                      {t.chat.addReaction}
                    </button>

                    {pickerOpen && (
                      <div
                        id={pickerId}
                        className="chat-react-popover"
                        role="menu"
                        aria-label={t.chat.addReaction}
                        onKeyDown={(event) => {
                          if (!['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
                          const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
                          const index = items.findIndex((item) => item === event.target);
                          const next = index + (event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 1);
                          event.preventDefault();
                          const target = event.key === 'Home' ? items[0] : event.key === 'End' ? items.at(-1)
                            : items[(next + items.length) % items.length];
                          target?.focus();
                        }}
                      >
                        {REACTION_CATALOG.map((r) => (
                          <button
                            key={r.kind}
                            type="button"
                            role="menuitem"
                            tabIndex={-1}
                            className="chat-react-popover__item"
                            title={reactionLabels[r.kind]?.label || r.label}
                            aria-label={reactionLabels[r.kind]?.label || r.label}
                            onClick={(event) => {
                              void react(msg.id, r.kind);
                              if (event.detail === 0) {
                                pickerRef.current?.querySelector<HTMLButtonElement>('.chat-react-trigger')?.focus();
                              }
                              setOpenPickerForId(null);
                            }}
                          >
                            {renderReactionIcon(r.kind, 15)}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        {errorText && (
          <p role="alert" className="auth-error-box">
            {errorText}
          </p>
        )}
        {/* Message Composer */}
        <form className="chat-composer" onSubmit={handleSubmit}>
          <div className="chat-composer__status num-tabular">
            <span>
              {t.chat.setPrefix}{' '}
              {localizeSetCode(activeSetCode, locale).replace(/^(Set|Эфир)\s+/i, '')}
            </span>
            <span>
              {t.chat.nowPrefix} <RollingNumber value={formatTimecode(currentPositionSec)} />
            </span>
          </div>
          <div className="chat-composer__row">
            <input
              type="text"
              className="chat-composer__input"
              aria-label={t.chat.inputAria}
              placeholder={t.chat.inputPlaceholder}
              maxLength={280}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            <button
              type="submit"
              className="magnetic-cta magnetic-cta--compact button-circle button-circle--hero"
              disabled={sending}
            >
              <span>{sending ? t.chat.sending : t.chat.send}</span>
              <span className="magnetic-cta__pod button-circle__icon-wrap" aria-hidden="true">
                <span className="button-circle__base-icon">↗</span>
                <span className="button-circle__mask-icon">↗</span>
              </span>
            </button>
          </div>
        </form>
        </div>
      </div>
    </FloatPanel>
  );
};
