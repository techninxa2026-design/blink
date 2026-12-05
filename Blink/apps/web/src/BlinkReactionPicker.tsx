import { useEffect, useRef, useState, type ReactNode, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import './BlinkReactionPicker.css';
export const BLINK_REACTIONS=['👍','❤️','🥰','😂','😮','😢','😡'] as const;
const names=['Like','Love','Care','Haha','Wow','Sad','Angry'];
type Props={selected?:string|null;disabled?:boolean;label:string;className?:string;children:ReactNode;onSelect:(emoji:string)=>void;onOpen?:()=>void};
export default function BlinkReactionPicker({selected,disabled,label,className,children,onSelect,onOpen}:Props){
  const button=useRef<HTMLButtonElement>(null);
  const bar=useRef<HTMLDivElement>(null);
  const timer=useRef<number|undefined>(undefined);
  const held=useRef(false), moved=useRef(false), pointer=useRef<number|null>(null), openRef=useRef(false);
  const start=useRef({x:0,y:0});
  const [position,setPosition]=useState<{left:number;top:number;width:number}|null>(null);
  const [hover,setHover]=useState(-1);
  const [flight,setFlight]=useState<{emoji:string;x:number;y:number;dx:number;dy:number}|null>(null);
  const flightTimer=useRef<number|undefined>(undefined);
  const clear=()=>{window.clearTimeout(timer.current);timer.current=undefined;};
  const close=()=>{openRef.current=false;setPosition(null);setHover(-1);};
  const open=()=>{const el=button.current;if(!el||disabled)return;const r=el.getBoundingClientRect();const width=Math.min(366,window.innerWidth-16);const left=Math.max(8,Math.min(window.innerWidth-width-8,r.left+r.width/2-width/2));const top=Math.max(38,Math.min(window.innerHeight-68,r.top>100?r.top-75:r.bottom+10));openRef.current=true;setPosition({left,top,width});onOpen?.();};
  const indexAt=(x:number,y:number)=>{const r=bar.current?.getBoundingClientRect();if(!r||x<r.left-4||x>r.right+4||y<r.top-22||y>r.bottom+8)return -1;return Math.min(6,Math.max(0,Math.floor((x-r.left-7)/((r.width-14)/7))));};
  const choose=(i:number)=>{if(i<0||disabled)return;const emoji=BLINK_REACTIONS[i];const b=button.current?.getBoundingClientRect(),r=bar.current?.getBoundingClientRect();if(b&&r&&emoji!==selected){const x=r.left+7+(r.width-14)*(i+.5)/7,y=r.top+r.height/2;setFlight({emoji,x,y,dx:b.left+b.width/2-x,dy:b.top+b.height/2-y});window.clearTimeout(flightTimer.current);flightTimer.current=window.setTimeout(()=>setFlight(null),350);}close();onSelect(emoji);};
  const down=(e:ReactPointerEvent<HTMLButtonElement>)=>{if(disabled||e.button!==0)return;clear();pointer.current=e.pointerId;held.current=false;moved.current=false;start.current={x:e.clientX,y:e.clientY};e.currentTarget.setPointerCapture(e.pointerId);timer.current=window.setTimeout(()=>{held.current=true;open();},220);};
  const move=(e:ReactPointerEvent<HTMLButtonElement>)=>{if(pointer.current!==e.pointerId)return;const distance=Math.hypot(e.clientX-start.current.x,e.clientY-start.current.y);if(distance>9){moved.current=true;if(!held.current)clear();}if(held.current)setHover(indexAt(e.clientX,e.clientY));};
  const up=(e:ReactPointerEvent<HTMLButtonElement>)=>{if(pointer.current!==e.pointerId)return;clear();pointer.current=null;if(held.current){const index=indexAt(e.clientX,e.clientY);if(index>=0&&moved.current)choose(index);else if(moved.current)close();}else if(!moved.current){if(openRef.current)close();else open();}};
  useEffect(()=>{const dismiss=(e:PointerEvent)=>{if(openRef.current&&!button.current?.contains(e.target as Node)&&!bar.current?.contains(e.target as Node))close();};const key=(e:KeyboardEvent)=>{if(e.key==='Escape')close();};const resize=()=>close();document.addEventListener('pointerdown',dismiss);document.addEventListener('keydown',key);window.addEventListener('resize',resize);return()=>{clear();window.clearTimeout(flightTimer.current);document.removeEventListener('pointerdown',dismiss);document.removeEventListener('keydown',key);window.removeEventListener('resize',resize);};},[]);
  return <><button ref={button} type="button" className={className} aria-label={label} title={label} aria-expanded={!!position} disabled={disabled} style={{touchAction:'none'}} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={()=>{clear();pointer.current=null;close();}} onContextMenu={e=>e.preventDefault()} onClick={e=>{e.stopPropagation();if(e.detail===0){if(openRef.current)close();else open();}}}>{children}</button>
    {position&&createPortal(<div ref={bar} className="blink-reaction-palette" role="group" aria-label="Choose a reaction" style={position}>
      {BLINK_REACTIONS.map((emoji,i)=><button type="button" key={emoji} className={hover===i?'hovered':''} aria-label={names[i]} aria-pressed={selected===emoji} onPointerEnter={()=>setHover(i)} onPointerLeave={()=>{if(pointer.current===null)setHover(-1);}} onClick={()=>choose(i)}><span>{emoji}</span>{hover===i&&<small>{names[i]}</small>}</button>)}
    </div>,document.body)}
    {flight&&createPortal(<span aria-hidden="true" className="blink-reaction-flight" style={{left:flight.x,top:flight.y,'--dx':flight.dx+'px','--dy':flight.dy+'px'} as React.CSSProperties}>{flight.emoji}</span>,document.body)}
  </>;
}
