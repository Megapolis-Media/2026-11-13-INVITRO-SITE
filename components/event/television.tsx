'use client';
import {useRef,useEffect,useState} from 'react';
import {Maximize,Play,Mail} from 'lucide-react';
import type { EventConfig, Phase } from '@/lib/event/config';
import { facecastPlayerUrl } from '@/lib/event/facecast';
import type Hls from 'hls.js';

type TelevisionProps = {
  config: EventConfig;
  mode: Exclude<Phase, 'before'>;
  onAudio: () => void;
  onGreeting: () => void;
};

export default function Television({config, mode, onAudio, onGreeting}: TelevisionProps) {
  const video = useRef<HTMLVideoElement>(null);
  const [mediaError, setMediaError] = useState('');
  const live = mode === 'live';
  const url = live ? config.liveUrl : config.replayUrl;
  const player = facecastPlayerUrl(url);
  const label = live ? 'Прямая трансляция' : 'Повтор телешоу';

  useEffect(() => {
    setMediaError('');
    const element = video.current;
    if (!element || !url || player) return;

    let hls: Hls | undefined;
    let disposed = false;
    if (/\.m3u8(?:[?#]|$)/i.test(url) && !element.canPlayType('application/vnd.apple.mpegurl')) {
      void import('hls.js').then(({default: HlsPlayer}) => {
        if (disposed) return;
        if (!HlsPlayer.isSupported()) {
          setMediaError('Этот браузер не поддерживает трансляцию.');
          return;
        }
        hls = new HlsPlayer();
        hls.on(HlsPlayer.Events.ERROR, (_, details) => {
          if (!disposed && details.fatal) setMediaError('Поток временно недоступен. Попробуйте позже.');
        });
        hls.loadSource(url);
        hls.attachMedia(element);
      }).catch(() => {
        if (!disposed) setMediaError('Поток временно недоступен. Попробуйте позже.');
      });
    } else {
      element.src = url;
    }

    return () => {
      disposed = true;
      hls?.destroy();
      element.pause();
    };
  }, [url, player]);

  function fullscreen() {
    const element = video.current as (HTMLVideoElement & {webkitEnterFullscreen?: () => void}) | null;
    if (element?.requestFullscreen) void element.requestFullscreen().catch(() => {});
    else element?.webkitEnterFullscreen?.();
  }

  return <div className="event-theatre">
    <div className="event-tv">
      <video className="event-tv-shell" src="/event-studio/replay-tv-loop.mp4"
        poster="/event-studio/replay-tv-poster.webp" autoPlay muted loop playsInline aria-hidden="true"/>
      <div className="event-tv-screen">
        {player ? <iframe key={mode + player} src={player} title={label + ' — FaceCast'}
          allow="fullscreen; picture-in-picture" allowFullScreen onFocus={onAudio}/>
          : url ? <video key={url} ref={video} controls playsInline preload="metadata"
            onError={() => setMediaError('Видео временно недоступно. Попробуйте позже.')}
            onPlay={onAudio} aria-label={label}/>
          : <div className="event-screen-empty">
            <img src="/favicon.svg" alt=""/>
            <b>{live ? 'Начинаем совсем скоро' : 'До встречи в повторе'}</b>
            <span>{live ? 'Трансляция появится здесь' : 'Запись появится после эфира'}</span>
          </div>}
      </div>
      <span className={'event-status ' + mode}>{live ? '● ПРЯМОЙ ЭФИР' : 'ЗАПИСЬ ШОУ'}</span>
    </div>
    {!player && mediaError && <p role="status">{mediaError}</p>}
    {(!player || live) && <div className="event-tv-actions">
      {!player && <>
        <button data-ui-action="solid" className="ny-button" disabled={!url} onClick={() => {
          onAudio();
          void video.current?.play().catch(() => {});
        }}><Play size={18}/>{live ? 'Смотреть эфир' : 'Смотреть повтор'}</button>
        <button data-ui-action="secondary" className="ny-text-button" disabled={!url} onClick={fullscreen}>
          <Maximize size={18}/>На весь экран
        </button>
      </>}
      {live && <button data-ui-action="secondary" className="ny-text-button" onClick={onGreeting}>
        <Mail size={18}/>Привет в телешоу
      </button>}
    </div>}
  </div>;
}

export function Winners({config}:{config:EventConfig}){return <section className="ny-section event-winners" id="winners"><span className="ny-kicker">Аплодисменты вашим коллегам</span><h2>ГЕРОИ<br/>ПРАЗДНИКА</h2>{config.winners.length?<><div className="winner-stage"><img className="winner-stage-bg" src="/event-studio/winners-podium.webp" alt="Трёхмерный пьедестал победителей"/><div className="winner-podium-people">{[2,1,3].map(place=>{const w=config.winners.find(w=>w.place===place);return <div key={place} className={'winner-person place-'+place}>{w?<><div className="winner-avatar">{w.avatar?<img src={w.avatar} alt={w.name}/>:<span>{w.name.split(' ').map(s=>s[0]).slice(0,2).join('')}</span>}</div><b>{w.name}</b><span>{w.prize}</span><small>{w.agglomeration}</small></>:<div className="winner-avatar empty">{place}</div>}</div>})}</div></div><div className="winner-list">{config.winners.filter(w=>w.place>3).sort((a,b)=>a.place-b.place).map(w=><article key={w.ticket}>{w.avatar&&<img src={w.avatar} alt=""/>}<b>{w.name}</b><span>{w.prize}</span><small>{w.agglomeration}</small></article>)}</div></>:<div className="winner-empty"><img src="/event-studio/winners-podium.webp" alt="Пьедестал победителей"/><p>Здесь появятся победители главных призов.</p></div>}</section>}
