'use client';

import { createElement, useEffect, useRef, useState, type CSSProperties } from 'react';

const accent = '#005563';
const widgetTag = 'megapolis-support';
type SupportWidgetElement = HTMLElement & { refreshSession?: () => void };

const footerLayout = `
  :host { --green: var(--invitro-support-accent); }
  .text-action { color: var(--green); }
  :focus-visible { outline-color: var(--green); }
  .chat-head :focus-visible { outline-color: currentColor; }

  .widget {
    --panel-gutter: 24px;
    --panel-start: max(var(--panel-gutter), env(safe-area-inset-left));
    --panel-end: max(var(--panel-gutter), env(safe-area-inset-right));
    --panel-bottom: max(var(--panel-gutter), env(safe-area-inset-bottom), var(--kv-dock-reserve, 0px));
    display: block;
    position: static;
    width: auto;
  }

  .chat-panel {
    position: fixed;
    z-index: 1000;
    inset-inline-end: var(--panel-end);
    bottom: var(--panel-bottom);
    width: min(404px, calc(100% - var(--panel-start) - var(--panel-end)));
    max-height: calc(100dvh - var(--panel-bottom) - 12px);
  }

  .widget:has(.chat-panel--thread) .launcher { display: inline-flex; }

  @media (max-width: 600px) {
    .widget { --panel-gutter: 10px; }
  }
`;

export default function FooterSupport({ participantId }: { participantId?: string }) {
  const widget = useRef<SupportWidgetElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const element = widget.current;
    let active = true;
    void customElements.whenDefined(widgetTag).then(() => {
      const root = element?.shadowRoot;
      if (!active || !root) return;
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(footerLayout);
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
      setReady(true);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (ready) widget.current?.refreshSession?.();
  }, [ready, participantId]);

  return <>
    <script type="module" async src="https://help.megapolis.media/websites/widget/v1.js" />
    {createElement(widgetTag, {
      ref: widget,
      hidden: !ready,
      'header-color': accent,
      style: { '--invitro-support-accent': accent } as CSSProperties,
    })}
  </>;
}
