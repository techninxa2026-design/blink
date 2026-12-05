import { useEffect, useRef, useState } from 'react';
import './BlinkPhotoViewer.css';

type Photo = { src:string; alt:string; action?:HTMLElement };
export default function BlinkPhotoViewer(){
  const [photo,setPhoto]=useState<Photo|null>(null);
  const [zoom,setZoom]=useState(1);
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const inspect=(event:MouseEvent)=>{
      if(event.button!==0||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
      const img=event.target;
      if(!(img instanceof HTMLImageElement)||!img.currentSrc||!img.naturalWidth)return;
      // Never bypass the view-once media rules or capture/branding controls.
      if(img.closest('.inbox-private-overlay,.blink-photo-dialog,[data-no-photo-preview],.bma-root')||/\/branding\/|final\.png(?:\?|$)|blink[-_]?logo/i.test(img.currentSrc))return;
      const action=img.closest<HTMLElement>('button,a,[role="button"]')??undefined;
      event.preventDefault();event.stopPropagation();
      setZoom(1);setPhoto({src:img.currentSrc,alt:img.alt||'Photo',action});
    };
    document.addEventListener('click',inspect,true);
    return ()=>document.removeEventListener('click',inspect,true);
  },[]);
  useEffect(()=>{const d=dialog.current;if(photo&&d&&!d.open)d.showModal();else if(!photo&&d?.open)d.close();},[photo]);
  const close=()=>setPhoto(null);
  return <dialog ref={dialog} className="blink-photo-dialog" aria-label="Photo preview" onCancel={close} onClick={e=>{if(e.target===dialog.current)close();}}>
    {photo&&<><div className="blink-photo-toolbar">
      <button type="button" onClick={()=>setZoom(v=>Math.max(1,v-.5))} aria-label="Zoom out" disabled={zoom===1}>−</button>
      <button type="button" onClick={()=>setZoom(v=>Math.min(4,v+.5))} aria-label="Zoom in" disabled={zoom===4}>+</button>
      {photo.action&&<button type="button" aria-label="Open original item" title="Open original item" onClick={()=>{const target=photo.action;close();requestAnimationFrame(()=>target?.click());}}>↗</button>}
      <button type="button" aria-label="Close photo" title="Close photo" onClick={close}>✕</button>
    </div><div className="blink-photo-stage"><img src={photo.src} alt={photo.alt} style={{width:zoom===1?'auto':zoom*100+'%',maxWidth:zoom===1?'100%':'none',maxHeight:zoom===1?'100%':'none'}} /></div></>}
  </dialog>;
}
