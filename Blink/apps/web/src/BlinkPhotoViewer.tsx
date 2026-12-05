import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './BlinkPhotoViewer.css';

type Photo = { src: string; alt: string; action?: HTMLElement; trigger: HTMLImageElement };
const excluded = '.inbox-private-overlay,.blink-photo-dialog,[data-no-photo-preview]';
const interactive = 'button,a[href],[role="button"]';

function photoSource(img: HTMLImageElement): string | null {
  if (img.closest(excluded) || img.alt === 'Private Moment') return null;
  const source = img.currentSrc || img.src;
  if (!source || /\/branding\/|(?:\/|^)final\.png(?:\?|$)|blink[-_]?logo/i.test(source)) return null;
  return source;
}

// Event delegation covers photos mounted later, including authenticated blob URLs.
function clickedImage(event: Event): HTMLImageElement | null {
  const path = event.composedPath();
  for (const node of path) {
    if (node instanceof HTMLImageElement) return node;
    if (node instanceof Element && node.matches(excluded)) return null;
  }
  // Photo-only card decorations can sit on top of the image.
  const target = event.target;
  if (target instanceof Element && target.matches('.grid-card-shade,.grid-card-indicator,.full-moment-shade')) {
    return target.closest('.moment-grid-card,.full-moment-view')?.querySelector('img') ?? null;
  }
  return null;
}

export default function BlinkPhotoViewer() {
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [zoom, setZoom] = useState(1);
  const [failed, setFailed] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const restore = useRef<HTMLElement | null>(null);
  const bypass = useRef(false);

  useEffect(() => {
    const open = (event: Event) => {
      if (bypass.current || event.defaultPrevented) return;
      const img = clickedImage(event);
      const src = img && photoSource(img);
      if (!img || !src) return;
      // A native private-view modal always takes priority.
      if (document.querySelector('.inbox-private-overlay')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      restore.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setZoom(1);
      setFailed(false);
      setPhoto({ src, alt: img.alt || 'Photo', trigger: img,
        action: img.closest<HTMLElement>(interactive) ?? undefined });
    };
    const click = (event: MouseEvent) => {
      if (event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) open(event);
    };
    const key = (event: KeyboardEvent) => {
      if (event.repeat || !['Enter',' '].includes(event.key)) return;
      if (event.target instanceof HTMLImageElement && event.target.dataset.blinkPhotoKeyboard === 'true') open(event);
    };
    const register = (root: ParentNode) => {
      const images = root instanceof HTMLImageElement ? [root] : Array.from(root.querySelectorAll<HTMLImageElement>('img'));
      for (const img of images) {
        if (!photoSource(img)) continue;
        img.dataset.blinkPhoto = 'true';
        if (!img.closest(interactive) && !img.hasAttribute('tabindex')) {
          img.tabIndex = 0;
          img.dataset.blinkPhotoKeyboard = 'true';
          if (!img.getAttribute('aria-label')) img.setAttribute('aria-label', 'View ' + (img.alt || 'photo'));
        }
      }
    };
    register(document);
    const observer = new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node instanceof Element) register(node);
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('click', click, true);
    window.addEventListener('keydown', key, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('click', click, true);
      window.removeEventListener('keydown', key, true);
    };
  }, []);

  useEffect(() => {
    const d = dialog.current;
    if (photo && d && !d.open) d.showModal();
    if (!photo && d?.open) d.close();
  }, [photo]);

  // If a private Moment opens or the source page changes, close the ordinary
  // viewer rather than keeping detached or revoked media on screen.
  useEffect(() => {
    if (!photo) return;
    const observer = new MutationObserver(() => {
      if (!photo.trigger.isConnected || document.querySelector('.inbox-private-overlay')) setPhoto(null);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [photo]);

  function close() {
    dialog.current?.close();
    setPhoto(null);
    if (restore.current?.isConnected) restore.current.focus({ preventScroll: true });
  }
  function original() {
    const action = photo?.action;
    close();
    if (!action?.isConnected) return;
    bypass.current = true;
    try { action.click(); } finally { bypass.current = false; }
  }

  return createPortal(<dialog ref={dialog} className="blink-photo-dialog" aria-label="Photo preview"
    onCancel={event => { event.preventDefault(); close(); }}
    onClick={event => { if (event.target === dialog.current || event.target === stage.current) close(); }}>
    {photo && <>
      <div className="blink-photo-toolbar">
        <button type="button" onClick={() => setZoom(v => Math.max(1,v-.5))} aria-label="Zoom out" disabled={zoom===1}>−</button>
        <button type="button" onClick={() => setZoom(v => Math.min(4,v+.5))} aria-label="Zoom in" disabled={zoom===4}>+</button>
        {photo.action && <button type="button" onClick={original} aria-label="Open original item" title="Open original item">↗</button>}
        <button type="button" autoFocus onClick={close} aria-label="Close photo" title="Close photo">✕</button>
      </div>
      <div ref={stage} className="blink-photo-stage" data-zoomed={zoom>1}
        onDoubleClick={event => { if(event.target instanceof HTMLImageElement) setZoom(v=>v===1?2:1); }}>
        {failed ? <p role="status">Photo unavailable.</p> :
          <img src={photo.src} alt={photo.alt} draggable={false} onError={()=>setFailed(true)}
            style={zoom===1?undefined:{width:zoom*100+'%',maxWidth:'none',maxHeight:'none'}} />}
      </div>
    </>}
  </dialog>, document.body);
}
