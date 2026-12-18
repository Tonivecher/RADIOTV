import { useEffect, useRef } from 'react';
import { useI18n } from '../i18n/I18nContext';
import { PauseSignalIcon, PlaySignalIcon, VolumeDspIcon } from './icons/RadioIcons';
import { CreatorCredit } from './CreatorCredit';

interface Props {
  playing: boolean;
  channel: string;
  volume: number;
  onVolume: (value: number) => void;
  onToggle: () => void;
  onClose: () => void;
}

export function RecordView({ playing, channel, volume, onVolume, onToggle, onClose }: Props) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog ref={dialog} className="record-view" aria-label={t.player.focus}
      onCancel={e => { e.preventDefault(); onClose(); }}>
      <div className="record-view__top">
        <span>ToniVecherRadio <small>{channel}</small></span>
        <button type="button" className="glass-pill-btn" onClick={onClose}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M20 12H4m7-7-7 7 7 7" />
          </svg>
          {t.waves.back}
        </button>
      </div>
      <div className="record-view__transport">
        <button type="button" className="record-view__play" onClick={onToggle}
          aria-label={playing ? t.hero.pauseAria : t.hero.playAria}>
          {playing ? <PauseSignalIcon size={18} /> : <PlaySignalIcon size={18} />}
        </button>
        <VolumeDspIcon size={16} />
        <input type="range" min="0" max="100" value={volume} aria-label={t.hero.volumeAria}
          onChange={event => onVolume(event.currentTarget.valueAsNumber)} />
        <span>{volume}%</span>
      </div>
      <CreatorCredit className="record-view__credit" />
    </dialog>
  );
}
