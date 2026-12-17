import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
import {JSDOM} from 'jsdom';
const source=await readFile(new URL('../src/scripts/glass-material.ts',import.meta.url),'utf8');
const javascript=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;
const {createGlassMaps,installLiquidGlass}=await import('data:text/javascript;base64,'+Buffer.from(javascript).toString('base64'));

test('rounded optics leave the centre and outside corners untouched and bend each axis symmetrically',()=>{
  const shape={width:160,height:52,radius:999};
  const maps=createGlassMaps(shape,2);
  const pixel=(x,y)=>((Math.floor(y*2)*maps.columns+Math.floor(x*2))*4);
  const centre=pixel(80,26),corner=pixel(0,0),left=pixel(1,26),right=pixel(159,26),top=pixel(80,1),bottom=pixel(80,51);
  for(const map of [maps.across,maps.down]){
    assert.equal(map[centre],128);assert.equal(map[corner],128);
    for(let i=0;i<map.length;i+=4){assert.equal(map[i],map[i+1]);assert.equal(map[i],map[i+2]);assert.equal(map[i+3],128);}
  }
  assert.equal(maps.rim[centre+3],0);assert.equal(maps.rim[corner+3],0);
  assert.ok(maps.across[left]>128&&maps.across[right]<128);
  assert.ok(maps.down[top]>128&&maps.down[bottom]<128);
  // Pixel centres sit a quarter CSS pixel off the shape's symmetry axes at 2×.
  assert.ok(Math.abs(maps.down[left]-128)<=1);assert.ok(Math.abs(maps.across[top]-128)<=1);
  assert.ok(maps.reach>0&&maps.reach<=18);
  assert.ok(maps.rim.some((value,index)=>index%4===3&&value>0));
});

function environment(chromium=true){
  const dom=new JSDOM('<body><button class="glass-control" style="border-top-left-radius:99px">Theme</button></body>',{pretendToBeVisual:true,url:'https://glass.test/'});
  const win=dom.window,doc=win.document,frames=[],observed=new Set(),media=new Map();let encodes=0;
  Object.defineProperty(win.navigator,'userAgent',{value:chromium?'Mozilla/5.0 Chrome/158.0.0.0':'Mozilla/5.0 Firefox/144.0'});
  Object.defineProperty(win,'CSS',{value:{supports:()=>true}});
  Object.defineProperty(win.HTMLElement.prototype,'offsetWidth',{get(){return Number(this.dataset.width)||160;}});
  Object.defineProperty(win.HTMLElement.prototype,'offsetHeight',{get(){return Number(this.dataset.height)||52;}});
  win.requestAnimationFrame=callback=>{frames.push(callback);return frames.length;};
  win.matchMedia=query=>{
    if(!media.has(query)){const listeners=[];media.set(query,{matches:false,addEventListener:(_event,fn)=>listeners.push(fn),change(value){this.matches=value;listeners.forEach(fn=>fn());}});}
    return media.get(query);
  };
  let resized;
  win.ResizeObserver=class{constructor(callback){resized=callback;}observe(element){observed.add(element);}unobserve(element){observed.delete(element);}disconnect(){observed.clear();}};
  win.HTMLCanvasElement.prototype.getContext=()=>({createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData(){}});
  win.HTMLCanvasElement.prototype.toDataURL=()=>{encodes++;return 'data:image/png;base64,AA==';};
  const flush=async()=>{await Promise.resolve();for(let i=0;frames.length&&i<5;i++)frames.shift()(0);await Promise.resolve();};
  return {dom,doc,win,observed,media,flush,resize:()=>resized(),encodes:()=>encodes};
}

test('glass updates on resize and route changes, shares cached maps, and releases detached controls',async()=>{
  const env=environment();try{
    const {doc,win,flush}=env,button=doc.querySelector('button');installLiquidGlass(doc);installLiquidGlass(doc);await flush();
    assert.equal(doc.querySelectorAll('.liquid-glass-filters').length,1);assert.equal(doc.querySelectorAll('filter').length,1);assert.equal(env.encodes(),3);
    assert.equal(button.textContent,'Theme');assert.ok(button.style.getPropertyValue('--glass-optical-filter').startsWith('url('));
    assert.equal(doc.querySelector('feGaussianBlur').getAttribute('stdDeviation'),'3');
    assert.equal(doc.querySelector('feDisplacementMap').getAttribute('width'),'160');
    const second=button.cloneNode(true);second.removeAttribute('data-glass-rim');doc.body.appendChild(second);await flush();
    assert.equal(env.encodes(),3,'same geometry shares encoded maps');assert.equal(doc.querySelectorAll('filter').length,2);
    second.dataset.width='200';env.resize();await flush();assert.equal(env.encodes(),6);
    second.remove();await flush();assert.equal(doc.querySelectorAll('filter').length,1);assert.equal(env.observed.has(second),false);
    doc.querySelector('.liquid-glass-filters').remove();doc.dispatchEvent(new win.Event('astro:page-load'));await flush();
    assert.equal(doc.querySelectorAll('.liquid-glass-filters').length,1);assert.equal(doc.querySelectorAll('filter').length,1);assert.equal(env.encodes(),6);
    button.dataset.width='1000';button.dataset.height='500';env.resize();await flush();assert.equal(doc.querySelectorAll('filter').length,0);assert.equal(button.hasAttribute('data-glass-rim'),false);
    const card=doc.createElement('a');card.className='post-card glass';doc.body.appendChild(card);await flush();
    assert.equal(card.hasAttribute('data-glass-rim'),true);assert.equal(card.style.getPropertyValue('--glass-optical-filter'),'');
    assert.equal(doc.querySelectorAll('filter').length,0,'reading cards keep native frosting');
  }finally{env.dom.window.close();}
});

test('accessibility preferences remove optics and non-Chromium browsers keep the lit rim without live-backdrop filters',async()=>{
  const env=environment(),fallback=environment(false);try{
    installLiquidGlass(env.doc);await env.flush();
    const reduced=env.media.get('(prefers-reduced-transparency: reduce)');reduced.change(true);await env.flush();
    assert.equal(env.doc.querySelectorAll('filter').length,0);assert.equal(env.doc.querySelector('button').hasAttribute('data-glass-rim'),false);
    reduced.change(false);await env.flush();assert.equal(env.doc.querySelectorAll('filter').length,1);
    env.media.get('(prefers-contrast: more)').change(true);await env.flush();assert.equal(env.doc.querySelectorAll('filter').length,0);
    installLiquidGlass(fallback.doc);await fallback.flush();assert.equal(fallback.doc.querySelectorAll('filter').length,0);assert.equal(fallback.doc.querySelector('button').hasAttribute('data-glass-rim'),true);assert.equal(fallback.encodes(),1);
  }finally{env.dom.window.close();fallback.dom.window.close();}
});

test('a drawn scene uses SVG optics even outside Chromium and follows scrolling without re-encoding maps',async()=>{
  const env=environment(false);try{
    const {doc,win,flush}=env,button=doc.querySelector('button');
    button.setAttribute('data-scene-lens','');button.dataset.glassDepth='deep';
    let y=90;button.getBoundingClientRect=()=>({left:20,top:y,width:160,height:52});
    installLiquidGlass(doc);await flush();
    assert.ok(button.hasAttribute('data-glass-scene'));
    assert.equal(button.style.getPropertyValue('--glass-optical-filter'),'');
    assert.ok(button.style.getPropertyValue('--glass-scene-filter').startsWith('url('));
    assert.equal(button.style.getPropertyValue('--scene-x'),'-20px');
    assert.equal(button.style.getPropertyValue('--scene-y'),'-90px');
    assert.equal(env.encodes(),3);
    y=65;win.dispatchEvent(new win.Event('scroll'));await flush();
    assert.equal(button.style.getPropertyValue('--scene-y'),'-65px');
    assert.equal(env.encodes(),3);
    env.media.get('(prefers-reduced-transparency: reduce)').change(true);await flush();
    assert.equal(button.hasAttribute('data-glass-scene'),false);
    assert.equal(button.style.getPropertyValue('--glass-scene-filter'),'');
  }finally{env.dom.window.close();}
});
