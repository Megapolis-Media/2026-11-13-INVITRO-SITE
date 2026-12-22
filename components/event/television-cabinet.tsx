import type { ReactNode, Ref } from 'react';
import CabinetVolume from '../cabinet-volume';
import '../promo-television.css';

export default function TelevisionCabinet({ phase, body, rig, children }: {
  phase: string;
  body?: Ref<HTMLDivElement>;
  rig?: Ref<HTMLDivElement>;
  children: ReactNode;
}) {
  return <div ref={body} className={'promo-tv-object ' + phase} data-state={phase}>
    <div className="cabinet-floor-shadow" aria-hidden="true"/>
    <div ref={rig} className="promo-tv-rig">
      <CabinetVolume instrument="tv"/>
      <img className="promo-tv-shell" src="/media/tv-kv-poster.webp" width="1920" height="1080" alt="" decoding="async"/>
      {children}
      <i className="cabinet-entry-light" aria-hidden="true"/>
      <i className="promo-tv-lamp" aria-hidden="true"/>
      <i className="promo-tv-contact" aria-hidden="true"/>
    </div>
  </div>;
}
