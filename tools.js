// Najum Labs photo tools — 100% client-side. No photo ever leaves the browser.
"use strict";
function loadImageFile(file){return new Promise(function(res,rej){
  var img=new Image(),url=URL.createObjectURL(file);
  img.onload=function(){URL.revokeObjectURL(url);res(img)};
  img.onerror=function(){URL.revokeObjectURL(url);rej(new Error("Could not read that image. Try a JPG or PNG."))};
  img.src=url;});}
function makeCanvas(w,h){var c=document.createElement("canvas");c.width=w;c.height=h;return c}
function canvasToBlob(c,q){return new Promise(function(res){c.toBlob(function(b){res(b)},"image/jpeg",q)})}
function downloadBlob(blob,name){var a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=name;
  document.body.appendChild(a);a.click();setTimeout(function(){URL.revokeObjectURL(a.href);a.remove()},400)}
function kb(bytes){return (bytes/1024).toFixed(1)+" KB"}

// Compress a canvas to a KB range. maxKB required; minKB optional (0 = none).
// Strategy: binary-search JPEG quality; if still too big, shrink dimensions;
// if below minKB, raise quality, then add invisible micro-noise to grow entropy.
// Returns {blob,width,height,quality} or throws with an honest message.
async function compressToRange(srcCanvas,minKB,maxKB,opts){
  opts=opts||{};var fixedW=opts.fixedW||0,fixedH=opts.fixedH||0;
  var maxB=Math.floor(maxKB*1024*0.98),minB=minKB?Math.ceil(minKB*1024*1.02):0; // safety margins
  var scale=1,work=srcCanvas;
  for(var attempt=0;attempt<14;attempt++){
    var lo=0.05,hi=1.0,best=null;
    for(var i=0;i<9;i++){var q=(lo+hi)/2,b=await canvasToBlob(work,q);
      if(b.size<=maxB){best={blob:b,quality:q};lo=q}else{hi=q}}
    if(best){
      if(best.blob.size>=minB)return finish(best,work);
      // Below minimum: try max quality first
      var bq=await canvasToBlob(work,1.0);
      if(bq.size>=minB&&bq.size<=maxB)return finish({blob:bq,quality:1},work);
      if(bq.size>maxB){ // range is tight; quality search already gave closest under max
        return finish(best,work);}
      // Still too small at q=1: grow file with micro-noise (fixed size) or upscale
      var grown=await growToMin(work,minB,maxB,fixedW>0);
      if(grown)return grown;
      var padded=await padJpegToMin(work,minB,maxB);
      if(padded)return padded;
      return finish({blob:bq,quality:1},work); // honest best effort, caller shows real KB
    }
    if(fixedW>0)break; // cannot shrink fixed-pixel output
    scale*=0.82;
    var nw=Math.max(40,Math.round(srcCanvas.width*scale)),nh=Math.max(40,Math.round(srcCanvas.height*scale));
    work=makeCanvas(nw,nh);work.getContext("2d").drawImage(srcCanvas,0,0,nw,nh);
  }
  throw new Error("Could not compress to "+maxKB+" KB. Try a larger KB target or a smaller photo.");
  function finish(r,c){return{blob:r.blob,width:c.width,height:c.height,quality:r.quality}}
}
async function growToMin(canvas,minB,maxB,fixed){
  for(var amp=2;amp<=14;amp+=3){
    var c=makeCanvas(canvas.width,canvas.height),x=c.getContext("2d");
    x.drawImage(canvas,0,0);
    var d=x.getImageData(0,0,c.width,c.height),p=d.data;
    for(var i=0;i<p.length;i+=4){var n=(Math.random()-0.5)*2*amp;
      p[i]=Math.min(255,Math.max(0,p[i]+n));p[i+1]=Math.min(255,Math.max(0,p[i+1]+n));p[i+2]=Math.min(255,Math.max(0,p[i+2]+n))}
    x.putImageData(d,0,0);
    var lo=0.5,hi=1.0,best=null;
    for(var j=0;j<8;j++){var q=(lo+hi)/2,b=await canvasToBlob(c,q);
      if(b.size<=maxB){best={blob:b,quality:q};lo=q}else{hi=q}}
    if(best&&best.blob.size>=minB)return{blob:best.blob,width:c.width,height:c.height,quality:best.quality};
    if(best&&amp>=14)return{blob:best.blob,width:c.width,height:c.height,quality:best.quality};
  }
  return null;
}
// Draw image "cover" into exact pixel size with user zoom/offset (crop tool).
function drawCover(ctx,img,w,h,zoom,ox,oy){
  var s=Math.max(w/img.naturalWidth,h/img.naturalHeight)*zoom;
  var dw=img.naturalWidth*s,dh=img.naturalHeight*s;
  ctx.fillStyle="#fff";ctx.fillRect(0,0,w,h);
  ctx.drawImage(img,(w-dw)/2+ox,(h-dh)/2+oy,dw,dh);
}
function setupDrop(dropEl,inputEl,onFile){
  dropEl.addEventListener("click",function(){inputEl.click()});
  inputEl.addEventListener("change",function(){if(inputEl.files[0])onFile(inputEl.files[0])});
  ["dragover","dragleave","drop"].forEach(function(ev){dropEl.addEventListener(ev,function(e){
    e.preventDefault();dropEl.style.background=ev==="dragover"?"rgba(16,217,163,.22)":"";
    if(ev==="drop"&&e.dataTransfer.files[0])onFile(e.dataTransfer.files[0]);})});
}
function showResult(el,html){el.style.display="block";el.innerHTML=html}
// Last resort for min-KB: pad JPEG with standard comment segments (image unchanged).
async function padJpegToMin(canvas,minB,maxB){
  var b=await canvasToBlob(canvas,1.0);
  if(b.size>=minB||b.size>maxB)return null;
  var buf=new Uint8Array(await b.arrayBuffer());
  var need=minB-b.size,parts=[buf.slice(0,2)];
  while(need>0){var payload=Math.min(need-4,65000);if(payload<0)payload=0;
    var seg=new Uint8Array(4+payload);seg[0]=0xFF;seg[1]=0xFE;
    var len=payload+2;seg[2]=len>>8;seg[3]=len&255;
    for(var i=0;i<payload;i++)seg[4+i]=0x20;
    parts.push(seg);need-=4+payload;}
  parts.push(buf.slice(2));
  var out=new Blob(parts,{type:"image/jpeg"});
  if(out.size<minB||out.size>maxB)return null;
  return{blob:out,width:canvas.width,height:canvas.height,quality:1};
}

// ---- 4-photo ready-made print sheet: 1800x1200 px = 4x6 inch at 300 DPI ----
function printSheetLayout(w,h){
  var SW=1800,SH=1200;
  if(2*w<=SW&&2*h<=SH){ // exact copy size preserved
    var gapX=Math.min(40,SW-2*w),gapY=Math.min(40,SH-2*h);
    return{sheetW:SW,sheetH:SH,copyW:w,copyH:h,scaled:false,
      x0:Math.round((SW-(2*w+gapX))/2),y0:Math.round((SH-(2*h+gapY))/2),gapX:gapX,gapY:gapY};
  }
  var s=Math.min(860/w,560/h),cw=Math.round(w*s),ch=Math.round(h*s);
  var gx=Math.min(40,SW-2*cw),gy=Math.min(40,SH-2*ch);
  return{sheetW:SW,sheetH:SH,copyW:cw,copyH:ch,scaled:true,
    x0:Math.round((SW-(2*cw+gx))/2),y0:Math.round((SH-(2*ch+gy))/2),gapX:gx,gapY:gy};
}
async function makePrintSheet4(srcCanvas){
  var lay=printSheetLayout(srcCanvas.width,srcCanvas.height);
  var c=makeCanvas(lay.sheetW,lay.sheetH),x=c.getContext("2d");
  x.fillStyle="#fff";x.fillRect(0,0,lay.sheetW,lay.sheetH);
  for(var r=0;r<2;r++)for(var col=0;col<2;col++){
    var px=lay.x0+col*(lay.copyW+lay.gapX),py=lay.y0+r*(lay.copyH+lay.gapY);
    x.drawImage(srcCanvas,px,py,lay.copyW,lay.copyH);
    x.strokeStyle="#9aa3b2";x.lineWidth=2;x.setLineDash([12,8]);
    x.strokeRect(px+1,py+1,lay.copyW-2,lay.copyH-2);x.setLineDash([]);
  }
  return canvasToBlob(c,0.95);
}
// ---- Light enhancement: natural correction only, no face-shape change ----
var ENHANCE_AUTO={brightness:8,contrast:10,saturation:12,warmth:4,sharpness:25};
var ENHANCE_SKIN={brightness:6,contrast:4,saturation:8,warmth:10,sharpness:10};
var ENHANCE_RESET={brightness:0,contrast:0,saturation:0,warmth:0,sharpness:0};
function applyEnhance(canvas,opts){
  opts=opts||{};
  var br=opts.brightness||0,ct=opts.contrast||0,sa=opts.saturation||0,
      wa=opts.warmth||0,sh=opts.sharpness||0;
  if(!br&&!ct&&!sa&&!wa&&!sh)return canvas; // reset = identity
  var x=canvas.getContext("2d"),w=canvas.width,h=canvas.height;
  var d=x.getImageData(0,0,w,h),p=d.data;
  var cf=1+ct/100,sf=1+sa/100;
  for(var i=0;i<p.length;i+=4){
    var r=(p[i]-128)*cf+128+br+wa*0.6,
        g=(p[i+1]-128)*cf+128+br,
        b=(p[i+2]-128)*cf+128+br-wa*0.6;
    var gray=0.299*r+0.587*g+0.114*b;
    p[i]=Math.min(255,Math.max(0,gray+(r-gray)*sf));
    p[i+1]=Math.min(255,Math.max(0,gray+(g-gray)*sf));
    p[i+2]=Math.min(255,Math.max(0,gray+(b-gray)*sf));
  }
  if(sh>0&&w>2&&h>2){
    var src=new Uint8ClampedArray(p),a=(sh/100)*0.5;
    for(var yy=1;yy<h-1;yy++)for(var xx=1;xx<w-1;xx++){
      var idx=(yy*w+xx)*4;
      for(var ch=0;ch<3;ch++){
        var v=src[idx+ch]*(1+4*a)-a*(src[idx-w*4+ch]+src[idx+w*4+ch]+src[idx-4+ch]+src[idx+4+ch]);
        p[idx+ch]=Math.min(255,Math.max(0,v));
      }
    }
  }
  x.putImageData(d,0,0);return canvas;
}



// Detect a camera date/time stamp: small bright text-like pixels in the
// bottom-right corner over a darker surround. Conservative on purpose —
// a false positive would crop 6% off a clean photo, so both the bright
// fraction and the surround darkness must look like stamped text.
function detectDateStampPixels(data,w,h){
  var x0=Math.floor(w*0.52),y0=Math.floor(h*0.925);
  var bright=0,total=0,lumSum=0;
  for(var y=y0;y<h;y++)for(var x=x0;x<w;x++){
    var i=(y*w+x)*4;
    var lum=0.299*data[i]+0.587*data[i+1]+0.114*data[i+2];
    lumSum+=lum;total++;
    if(lum>205)bright++;
  }
  if(!total)return false;
  var brightFrac=bright/total,meanLum=lumSum/total;
  return brightFrac>0.004&&brightFrac<0.06&&meanLum<165;
}

// ---- Main-person selection ----
// MODNet keeps EVERY person it sees. For passport/ID use only the main
// (centre) person should remain. Three stages, all on-device, no extra
// model download:
//  1. Connected components of the solid mask: keep the component occupying
//     the centre of the frame (largest as fallback), drop separate people.
//  2. If everyone merged into one component (touching/overlap), erode the
//     mask to break narrow bridges, then watershed-assign every solid
//     pixel to its nearest eroded part and keep the centre part.
//  3. If still merged (broad overlap, e.g. a person standing right behind
//     the shoulder), estimate the main head from the top mask rows and
//     keep a soft zone expanding from that head to the shoulders.
// Soft edge pixels near the kept subject are preserved so hair/headscarf
// edges do not get cut tight. Limit (stated on the page): a person who
// heavily overlaps the main subject can still partly remain; cropping
// tighter around the main face is the fix.
function keepMainSubjectMask(mask,w,h){
  var n=w*h,threshold=0.35;
  var labels=new Int32Array(n);labels.fill(-1);
  var queue=new Int32Array(n);
  function labelComponents(solid){
    labels.fill(-1);
    var comps=[];
    for(var start=0;start<n;start++){
      if(!solid[start]||labels[start]>=0)continue;
      var id=comps.length,head=0,tail=0;
      queue[tail++]=start;labels[start]=id;
      var area=0,seed=0,minX=w,minY=h,maxX=0,maxY=0,sumX=0,sumY=0;
      var seedX0=w*0.32,seedX1=w*0.68,seedY0=h*0.12,seedY1=h*0.78;
      while(head<tail){
        var p=queue[head++],x=p%w,y=(p-x)/w;
        area++;sumX+=x;sumY+=y;
        if(x<minX)minX=x;if(x>maxX)maxX=x;
        if(y<minY)minY=y;if(y>maxY)maxY=y;
        if(x>=seedX0&&x<=seedX1&&y>=seedY0&&y<=seedY1)seed++;
        for(var dy=-1;dy<=1;dy++)for(var dx=-1;dx<=1;dx++){
          if(!dx&&!dy)continue;
          var nx=x+dx,ny=y+dy;
          if(nx<0||ny<0||nx>=w||ny>=h)continue;
          var q=ny*w+nx;
          if(labels[q]<0&&solid[q]){labels[q]=id;queue[tail++]=q;}
        }
      }
      comps.push({id:id,area:area,seed:seed,minX:minX,minY:minY,
        maxX:maxX,maxY:maxY,cx:sumX/area,cy:sumY/area});
    }
    return comps;
  }
  function pickMain(comps){
    var sigArea=Math.max(40,n*0.0015);
    var sig=comps.filter(function(c){return c.area>=sigArea;});
    if(!sig.length)sig=comps.slice();
    var seedNeed=Math.max(20,n*0.002),kept=null;
    sig.forEach(function(c){
      if(c.seed>=seedNeed&&(!kept||c.seed>kept.seed||
        (c.seed===kept.seed&&c.area>kept.area)))kept=c;});
    if(!kept)sig.forEach(function(c){if(!kept||c.area>kept.area)kept=c;});
    return{sig:sig,kept:kept};
  }
  function distanceTo(isSeed){
    var INF=30000,d=new Int16Array(n),i,x,y;
    for(i=0;i<n;i++)d[i]=isSeed(i)?0:INF;
    for(y=0;y<h;y++)for(x=0;x<w;x++){i=y*w+x;
      if(x>0&&d[i-1]+1<d[i])d[i]=d[i-1]+1;
      if(y>0&&d[i-w]+1<d[i])d[i]=d[i-w]+1;}
    for(y=h-1;y>=0;y--)for(x=w-1;x>=0;x--){i=y*w+x;
      if(x<w-1&&d[i+1]+1<d[i])d[i]=d[i+1]+1;
      if(y<h-1&&d[i+w]+1<d[i])d[i]=d[i+w]+1;}
    return d;
  }
  var solid=new Uint8Array(n);
  for(var i0=0;i0<n;i0++)solid[i0]=mask[i0]>=threshold?1:0;
  var comps=labelComponents(solid);
  if(!comps.length)
    return{mask:mask,info:{components:0,removed:0,keptArea:0,
      removedArea:0,method:"none"}};
  var picked=pickMain(comps),sig=picked.sig,kept=picked.kept;
  var keptSolid=new Uint8Array(n),removedSolid=new Uint8Array(n);
  var removedCount=0,removedArea=0,method="components";
  var removedIds={};
  sig.forEach(function(c){if(c.id!==kept.id)removedIds[c.id]=1;});
  if(Object.keys(removedIds).length){
    for(var i1=0;i1<n;i1++){
      if(labels[i1]===kept.id)keptSolid[i1]=1;
      else if(removedIds[labels[i1]])removedSolid[i1]=1;
    }
    removedCount=Object.keys(removedIds).length;
    sig.forEach(function(c){if(c.id!==kept.id)removedArea+=c.area;});
  }else{
    // Stage 2: erosion split for touching people.
    var dBg=distanceTo(function(i){return !solid[i];});
    // Erode harder in steps until touching people split into cores.
    var baseK=Math.max(4,Math.min(14,Math.round(Math.min(w,h)*0.014)));
    var eroded=new Uint8Array(n),eComps=[],ePicked=null,eSig=[];
    for(var kTry=0;kTry<4;kTry++){
      var erodeK=Math.round(baseK*[1,1.8,2.6,3.4][kTry]);
      for(var i2=0;i2<n;i2++)eroded[i2]=solid[i2]&&dBg[i2]>erodeK?1:0;
      eComps=labelComponents(eroded);
      ePicked=pickMain(eComps);
      eSig=ePicked.sig.filter(function(c){return c.area>=n*0.004;});
      if(eSig.length>=2)break;
    }
    if(eSig.length>=2&&ePicked.kept){
      // Watershed: assign every solid pixel to nearest eroded part.
      var owner=new Int32Array(n);owner.fill(-1);
      var head2=0,tail2=0;
      for(var i3=0;i3<n;i3++)
        if(eroded[i3]){owner[i3]=labels[i3];queue[tail2++]=i3;}
      while(head2<tail2){
        var p2=queue[head2++],x2=p2%w,y2=(p2-x2)/w;
        var nb=[x2>0?p2-1:-1,x2<w-1?p2+1:-1,y2>0?p2-w:-1,y2<h-1?p2+w:-1];
        for(var k=0;k<4;k++){var q2=nb[k];
          if(q2>=0&&solid[q2]&&owner[q2]<0){
            owner[q2]=owner[p2];queue[tail2++]=q2;}}
      }
      var eRemoved={};
      eSig.forEach(function(c){
        if(c.id!==ePicked.kept.id)eRemoved[c.id]=1;});
      for(var i4=0;i4<n;i4++){
        if(owner[i4]===ePicked.kept.id)keptSolid[i4]=1;
        else if(eRemoved[owner[i4]]){removedSolid[i4]=1;removedArea++;}
      }
      removedCount=Object.keys(eRemoved).length;
      method="erosion-split";
      kept=ePicked.kept;
    }
  }
  if(!removedCount){
    // Stage 3: head-guided soft zone for broad overlap.
    var zone=headZoneMask(mask,w,h,threshold);
    if(zone){
      var outZ=new Float32Array(n),removedEst=0;
      for(var iz=0;iz<n;iz++){
        outZ[iz]=mask[iz]*zone.factor[iz];
        if(solid[iz]&&zone.factor[iz]<0.5)removedEst++;
      }
      if(removedEst>=n*0.01){
        return{mask:outZ,info:{components:sig.length,removed:1,
          keptArea:kept.area-removedEst,removedArea:removedEst,
          method:"head-zone",
          keptBox:{minX:kept.minX,minY:kept.minY,
            maxX:kept.maxX,maxY:kept.maxY}}};
      }
    }
    labelComponents(solid);
    for(var i5=0;i5<n;i5++)if(labels[i5]===kept.id)keptSolid[i5]=1;
    method="single";
  }
  var dKept=distanceTo(function(i){return !!keptSolid[i];});
  var dOther=removedCount
    ?distanceTo(function(i){return !!removedSolid[i];}):null;
  var fringe=Math.max(3,Math.min(10,Math.round(Math.min(w,h)*0.008)));
  var out=new Float32Array(n);
  for(var i6=0;i6<n;i6++){
    if(keptSolid[i6])out[i6]=mask[i6];
    else if(!solid[i6]&&dKept[i6]<=fringe&&
      (!dOther||dKept[i6]<dOther[i6]))out[i6]=mask[i6];
    else out[i6]=0;
  }
  // A second person can merge with the main subject while other small
  // components also exist; if the kept part is still frame-wide, apply
  // the head zone as a second pass.
  if((method==="components"||method==="erosion-split")&&(kept.maxX-kept.minX)>w*0.70){
    var zone2=headZoneMask(mask,w,h,threshold);
    if(zone2){
      var removedEst2=0;
      for(var iz2=0;iz2<n;iz2++)
        if(keptSolid[iz2]&&zone2.factor[iz2]<0.5)removedEst2++;
      if(removedEst2>=n*0.03){
        for(var iz3=0;iz3<n;iz3++)out[iz3]*=zone2.factor[iz3];
        removedCount++;removedArea+=removedEst2;
        method="components+head-zone";
      }
    }
  }
  return{mask:out,info:{components:sig.length,removed:removedCount,
    keptArea:kept.area,removedArea:removedArea,method:method,
    keptBox:{minX:kept.minX,minY:kept.minY,maxX:kept.maxX,maxY:kept.maxY}}};
}
// Estimate the main head from solid-mask runs in the top part of the frame
// and build a soft keep-zone: narrow at the head, widening to the shoulders.
// Returns null when no confident head is found (caller keeps the mask).
function headZoneMask(mask,w,h,threshold){
  var top=-1;
  for(var y=0;y<h&&top<0;y++){
    var cnt=0;
    for(var x=0;x<w;x++)if(mask[y*w+x]>=threshold)cnt++;
    if(cnt>=w*0.06)top=y;
  }
  if(top<0)return null;
  // Best head run: wide, near centre, in the top 40% of the frame.
  var best=null,yEnd=Math.min(h,top+Math.round(h*0.40));
  for(var y2=top;y2<yEnd;y2+=2){
    var runStart=-1;
    for(var x2=0;x2<=w;x2++){
      var on=x2<w&&mask[y2*w+x2]>=threshold;
      if(on&&runStart<0)runStart=x2;
      if(!on&&runStart>=0){
        var runW=x2-runStart,cx=(runStart+x2)/2;
        if(runW>=w*0.10&&runW<=w*0.55){
          var centrality=1-Math.abs(cx-w/2)/(w/2);
          var score=runW*(0.45+0.55*centrality);
          if(!best||score>best.score)
            best={cx:cx,headW:runW,score:score,y:y2};
        }
        runStart=-1;
      }
    }
  }
  if(!best||best.cx<w*0.22||best.cx>w*0.78)return null;
  var headW=best.headW,cx=best.cx;
  var chinY=Math.min(h,top+headW*1.25);
  var factor=new Float32Array(w*h);
  var feather=Math.max(6,w*0.015);
  for(var yy=0;yy<h;yy++){
    var t=yy<=chinY?0:Math.min(1,(yy-chinY)/Math.max(1,h-chinY));
    var smooth=t*t*(3-2*t);
    var half=headW*(0.47+0.51*Math.pow(t,1.5)); // head -> shoulders
    if(yy<top)half=headW*0.47;
    for(var xx=0;xx<w;xx++){
      var dist=Math.abs(xx-cx)-half;
      var f=dist<=0?1:Math.max(0,1-dist/feather);factor[yy*w+xx]=f*f;
    }
  }
  return{factor:factor,cx:cx,headW:headW,top:top};
}

// ---- Background-removal edge refinement (shared) ----
// Input: source canvas + grayscale mask canvas (white = person).
// edge01: 0 = keep soft edge, 1 = tighter cut (removes fringe/halo).
// mode: "portrait" (default) or "hair" (flowing/fine hair, busy background).
//
// Why v1 left green fringe on flowing hair: semi-transparent edge pixels
// still carried the old background colour, and decontamination blended them
// toward a blurred copy of the WHOLE photo (background included), so a green
// background stayed green. Full-strength feathering also re-spread alpha
// into the gaps between strands, leaving messy semi-transparent patches.
//
// v2: steeper alpha curve (hair mode steeper), partial morphological choke
// (min-filter blend) to thin the halo, light feather blend only, isolated
// speck removal, and true colour decontamination: foreground colour is
// diffused outward from opaque pixels (nearest-first BFS layers, distance
// limited) and edge pixels are pulled toward that estimated foreground
// colour, strongest where alpha is lowest. Transparent pixels also receive
// the foreground colour so PNG downscaling cannot resurrect a halo.
function refinePixels(src,mask,w,h,edge01,mode){
  var hair=(mode==="hair");
  var out=new Uint8ClampedArray(src);
  var alpha=new Float32Array(w*h);
  var lo=hair?0.06+edge01*0.22:0.05+edge01*0.27;
  var hi=hair?0.86-edge01*0.22:0.92-edge01*0.27;
  if(hi<lo+0.12)hi=lo+0.12;
  var gamma=hair?1.10:1.05;
  for(var i=0;i<w*h;i++){
    var a=mask[i];
    a=Math.min(1,Math.max(0,(a-lo)/(hi-lo)));
    a=a*a*(3-2*a); // smoothstep
    alpha[i]=Math.pow(a,gamma);
  }
  // choke: blend toward 3x3 min-filter (erode) to thin halo/fringe
  var eroded=new Float32Array(w*h),erodeTmp=new Float32Array(w*h);
  for(var y=0;y<h;y++){var row=y*w;
    for(var x=0;x<w;x++){
      var m=alpha[row+x];
      if(x>0&&alpha[row+x-1]<m)m=alpha[row+x-1];
      if(x<w-1&&alpha[row+x+1]<m)m=alpha[row+x+1];
      erodeTmp[row+x]=m;
    }}
  for(var y1=0;y1<h;y1++){var row1=y1*w;
    for(var x1=0;x1<w;x1++){
      var m1=erodeTmp[row1+x1];
      if(y1>0&&erodeTmp[row1-w+x1]<m1)m1=erodeTmp[row1-w+x1];
      if(y1<h-1&&erodeTmp[row1+w+x1]<m1)m1=erodeTmp[row1+w+x1];
      eroded[row1+x1]=m1;
    }}
  var chokeK=hair?0.10+edge01*0.22:0.15+edge01*0.35;
  for(var i2=0;i2<w*h;i2++)alpha[i2]=alpha[i2]*(1-chokeK)+eroded[i2]*chokeK;
  // light feather: blend with radius-1 box blur (never full strength,
  // full blur re-creates the semi-transparent band we just removed)
  var blur=new Float32Array(w*h),tmp=new Float32Array(w*h);
  for(var y3=0;y3<h;y3++)for(var x3=0;x3<w;x3++){
    var s=0,n=0;
    for(var k=-1;k<=1;k++){var xx3=x3+k;if(xx3>=0&&xx3<w){s+=alpha[y3*w+xx3];n++;}}
    tmp[y3*w+x3]=s/n;
  }
  for(var y4=0;y4<h;y4++)for(var x4=0;x4<w;x4++){
    var s4=0,n4=0;
    for(var k4=-1;k4<=1;k4++){var yy4=y4+k4;if(yy4>=0&&yy4<h){s4+=tmp[yy4*w+x4];n4++;}}
    blur[y4*w+x4]=s4/n4;
  }
  var featherK=hair?0.35:0.35;
  for(var i3=0;i3<w*h;i3++){
    alpha[i3]=alpha[i3]*(1-featherK)+blur[i3]*featherK;
    if(alpha[i3]<0.045)alpha[i3]=0;
  }
  // kill isolated specks: faint pixel with no solid neighbour
  var speck=new Uint8Array(w*h);
  for(var y5=1;y5<h-1;y5++)for(var x5=1;x5<w-1;x5++){
    var idx5=y5*w+x5,a5=alpha[idx5];
    if(a5>0&&a5<0.55){
      var mx=0;
      for(var dy5=-1;dy5<=1;dy5++)for(var dx5=-1;dx5<=1;dx5++){
        var v5=alpha[(y5+dy5)*w+(x5+dx5)];if(v5>mx)mx=v5;}
      if(mx<0.55)speck[idx5]=1;
    }
  }
  for(var i4=0;i4<w*h;i4++)if(speck[i4])alpha[i4]=0;
  // global background colour estimate from transparent area
  var bgR=0,bgG=0,bgB=0,bgN=0;
  for(var bi=0;bi<w*h;bi+=7){
    if(mask[bi]<0.03){bgR+=src[bi*4];bgG+=src[bi*4+1];bgB+=src[bi*4+2];bgN++;}
  }
  if(bgN){bgR/=bgN;bgG/=bgN;bgB/=bgN;}
  // foreground colour diffusion from solid pixels (BFS layers). Seed
  // colours are background-unmixed first, so a strand core that still
  // contains green background does not spread green to its neighbours.
  var knownAt=hair?0.75:0.92;
  var fg=new Float32Array(w*h*3),known=new Uint8Array(w*h);
  var edgeList=[];
  var fgMeanR=0,fgMeanG=0,fgMeanB=0,fgMeanN=0;
  for(var i5=0;i5<w*h;i5++){
    if(alpha[i5]>=knownAt){
      known[i5]=1;
      var den=Math.max(alpha[i5],0.75);
      fg[i5*3]=Math.min(255,Math.max(0,(src[i5*4]-(1-alpha[i5])*bgR)/den));
      fg[i5*3+1]=Math.min(255,Math.max(0,(src[i5*4+1]-(1-alpha[i5])*bgG)/den));
      fg[i5*3+2]=Math.min(255,Math.max(0,(src[i5*4+2]-(1-alpha[i5])*bgB)/den));
      if(i5%7===0){fgMeanR+=fg[i5*3];fgMeanG+=fg[i5*3+1];fgMeanB+=fg[i5*3+2];fgMeanN++;}
    }else if(alpha[i5]>0){
      edgeList.push(i5);
    }
  }
  if(fgMeanN){fgMeanR/=fgMeanN;fgMeanG/=fgMeanN;fgMeanB/=fgMeanN;}
  // add the transparent ring touching the subject so those pixels also
  // receive foreground colour (invisible, prevents downscale halo)
  for(var ry=1;ry<h-1;ry++)for(var rx=1;rx<w-1;rx++){
    var rp=ry*w+rx;
    if(alpha[rp]===0&&(alpha[rp-1]>0||alpha[rp+1]>0||alpha[rp-w]>0||alpha[rp+w]>0))
      edgeList.push(rp);
  }
  var maxDist=hair?12:8;
  for(var dist=0;dist<maxDist&&edgeList.length;dist++){
    var next=[];
    for(var e=0;e<edgeList.length;e++){
      var p=edgeList[e],px=p%w,py=(p-px)/w;
      var r=0,g=0,b=0,cnt=0;
      if(px>0&&known[p-1]){r+=fg[(p-1)*3];g+=fg[(p-1)*3+1];b+=fg[(p-1)*3+2];cnt++;}
      if(px<w-1&&known[p+1]){r+=fg[(p+1)*3];g+=fg[(p+1)*3+1];b+=fg[(p+1)*3+2];cnt++;}
      if(py>0&&known[p-w]){r+=fg[(p-w)*3];g+=fg[(p-w)*3+1];b+=fg[(p-w)*3+2];cnt++;}
      if(py<h-1&&known[p+w]){r+=fg[(p+w)*3];g+=fg[(p+w)*3+1];b+=fg[(p+w)*3+2];cnt++;}
      if(cnt){
        fg[p*3]=r/cnt;fg[p*3+1]=g/cnt;fg[p*3+2]=b/cnt;
        p=-p-1; // mark filled this layer, applied after layer completes
        edgeList[e]=p;
      }else next.push(p);
    }
    // apply this layer's fills so colour spreads nearest-first only
    for(var e2=0;e2<edgeList.length;e2++){
      var q=edgeList[e2];
      if(q<0)known[-q-1]=2;
    }
    edgeList=next;
  }
  // decontaminate edge band toward diffused foreground colour. Where
  // diffusion cannot reach (false-alpha patch centres between strands),
  // unmixing would saturate the background colour, so those pixels are
  // pulled toward a desaturated subject-average tone instead.
  var baseStrength=hair?0.85+edge01*0.15:0.50+edge01*0.40;
  for(var i6=0;i6<w*h;i6++){
    var av=alpha[i6],o=i6*4;
    if(av>0&&av<0.92){
      var denom=Math.max(av,0.25);
      var ur=Math.min(255,Math.max(0,(src[o]-(1-av)*bgR)/denom));
      var ug=Math.min(255,Math.max(0,(src[o+1]-(1-av)*bgG)/denom));
      var ub=Math.min(255,Math.max(0,(src[o+2]-(1-av)*bgB)/denom));
      var tr,tg,tb;
      if(known[i6]>=1){
        tr=ur*0.15+fg[i6*3]*0.85;
        tg=ug*0.15+fg[i6*3+1]*0.85;
        tb=ub*0.15+fg[i6*3+2]*0.85;
      }else{
        var grey=0.299*src[o]+0.587*src[o+1]+0.114*src[o+2];
        tr=grey*0.5+fgMeanR*0.5;
        tg=grey*0.5+fgMeanG*0.5;
        tb=grey*0.5+fgMeanB*0.5;
      }
      var strength=hair?baseStrength:Math.min(1,(1-av)*1.35)*baseStrength;
      out[o]=src[o]*(1-strength)+tr*strength;
      out[o+1]=src[o+1]*(1-strength)+tg*strength;
      out[o+2]=src[o+2]*(1-strength)+tb*strength;
    }else if(av===0&&known[i6]===2){
      // transparent pixel: store foreground colour (invisible, but stops
      // halo when the PNG is downscaled or re-composited)
      out[o]=fg[i6*3];out[o+1]=fg[i6*3+1];out[o+2]=fg[i6*3+2];
    }
    out[o+3]=Math.round(av*255);
  }
  return out;
}
function refineCutout(srcCanvas,maskCanvas,edge01,mode,mainOnly){
  var w=srcCanvas.width,h=srcCanvas.height;
  var mc=makeCanvas(w,h),mx=mc.getContext("2d");
  mx.imageSmoothingEnabled=true;mx.imageSmoothingQuality="high";
  mx.drawImage(maskCanvas,0,0,w,h);
  var md=mx.getImageData(0,0,w,h).data;
  var mask=new Float32Array(w*h);
  for(var i=0;i<w*h;i++)mask[i]=md[i*4]/255;
  var mainInfo=null;
  if(mainOnly){var sel=keepMainSubjectMask(mask,w,h);mask=sel.mask;mainInfo=sel.info;}
  var sd=srcCanvas.getContext("2d").getImageData(0,0,w,h);
  sd.data.set(refinePixels(sd.data,mask,w,h,edge01,mode));
  var out=makeCanvas(w,h);
  out.getContext("2d").putImageData(sd,0,0);
  out.mainSubjectInfo=mainInfo;
  return out;
}

// ---- PDF export: pure JS, no library, photo never leaves the device ----
// Embeds the canvas JPEG directly (DCTDecode). Page sizes are exact points:
// 4x6 inch = 288x432 pt, A4 = 595x842 pt, 1 mm = 72/25.4 pt.
function pdfNum(n){return String(Math.round(n*100)/100)}
function mmToPt(mm){return mm*72/25.4}
function px300ToPt(px){return px*72/300}
function buildPdfBlob(spec){
  // spec: {pageW,pageH (pt), images:[{bytes,w,h,x,y,wpt,hpt}],
  //        lines:[{x,y,w,h}], texts:[{text,x,y,size}]}
  // x/y are top-left origin (like canvas); converted to PDF bottom-left here.
  var enc=new TextEncoder(),parts=[],offsets=[],pos=0;
  function push(data){var b=typeof data==="string"?enc.encode(data):data;
    parts.push(b);pos+=b.length;}
  function obj(num,body){offsets[num]=pos;push(num+" 0 obj\n");push(body);push("\nendobj\n");}
  var images=spec.images||[],lines=spec.lines||[],texts=spec.texts||[];
  var uniq=[],uniqIndex=images.map(function(im){
    for(var u=0;u<uniq.length;u++)
      if(uniq[u].bytes===im.bytes&&uniq[u].w===im.w&&uniq[u].h===im.h)return u;
    uniq.push(im);return uniq.length-1;});
  var fontObj=texts.length?5+uniq.length:0;
  var total=4+uniq.length+(texts.length?1:0);
  var content="1 1 1 rg 0 0 "+pdfNum(spec.pageW)+" "+pdfNum(spec.pageH)+" re f\n";
  images.forEach(function(im,i){
    var yPdf=spec.pageH-im.y-im.hpt;
    content+="q "+pdfNum(im.wpt)+" 0 0 "+pdfNum(im.hpt)+" "+pdfNum(im.x)+" "+
      pdfNum(yPdf)+" cm /Im"+uniqIndex[i]+" Do Q\n";});
  if(lines.length){
    content+="0.6 0.64 0.7 RG 0.75 w [4 3] 0 d\n";
    lines.forEach(function(l){
      var yPdf=spec.pageH-l.y-l.h;
      content+=pdfNum(l.x)+" "+pdfNum(yPdf)+" "+pdfNum(l.w)+" "+pdfNum(l.h)+" re S\n";});
  }
  texts.forEach(function(t){
    var safe=String(t.text).replace(/[\\()]/g," ").replace(/[^\x20-\x7E]/g," ");
    content+="BT /F1 "+pdfNum(t.size||10)+" Tf 0.25 0.28 0.34 rg "+
      pdfNum(t.x)+" "+pdfNum(spec.pageH-t.y)+" Td ("+safe+") Tj ET\n";});
  push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  obj(1,"<< /Type /Catalog /Pages 2 0 R >>");
  obj(2,"<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  var xobj=uniq.map(function(_,i){return "/Im"+i+" "+(5+i)+" 0 R";}).join(" ");
  obj(3,"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 "+pdfNum(spec.pageW)+" "+
    pdfNum(spec.pageH)+"] /Contents 4 0 R /Resources << /XObject << "+xobj+" >>"+
    (texts.length?" /Font << /F1 "+fontObj+" 0 R >>":"")+" >> >>");
  var cBytes=enc.encode(content);
  offsets[4]=pos;push("4 0 obj\n<< /Length "+cBytes.length+" >>\nstream\n");
  push(cBytes);push("endstream\nendobj\n");
  uniq.forEach(function(im,i){
    var num=5+i;offsets[num]=pos;
    push(num+" 0 obj\n<< /Type /XObject /Subtype /Image /Width "+im.w+
      " /Height "+im.h+" /ColorSpace /DeviceRGB /BitsPerComponent 8 "+
      "/Filter /DCTDecode /Length "+im.bytes.length+" >>\nstream\n");
    push(im.bytes);push("\nendstream\nendobj\n");});
  if(texts.length)obj(fontObj,"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  var xrefPos=pos;
  var xref="xref\n0 "+(total+1)+"\n0000000000 65535 f \n";
  for(var n=1;n<=total;n++)
    xref+=String(offsets[n]).padStart(10,"0")+" 00000 n \n";
  push(xref+"trailer\n<< /Size "+(total+1)+" /Root 1 0 R >>\nstartxref\n"+
    xrefPos+"\n%%EOF\n");
  return new Blob(parts,{type:"application/pdf"});
}
async function canvasJpegBytes(canvas,q){
  var b=await canvasToBlob(canvas,q||0.95);
  return new Uint8Array(await b.arrayBuffer());
}
// Single photo PDF: page is exactly the photo size (mm given, else px at 300 DPI),
// image fills the whole page. Best for print shop / PDF-accepting portals.
async function makeExactPhotoPdf(canvas,mmW,mmH){
  if(!mmW||!mmH){mmW=canvas.width*25.4/300;mmH=canvas.height*25.4/300;}
  var pw=mmToPt(mmW),ph=mmToPt(mmH);
  var bytes=await canvasJpegBytes(canvas,0.95);
  return{blob:buildPdfBlob({pageW:pw,pageH:ph,images:[
    {bytes:bytes,w:canvas.width,h:canvas.height,x:0,y:0,wpt:pw,hpt:ph}]}),
    pageWpt:pw,pageHpt:ph,mmW:mmW,mmH:mmH};
}
// Generic photo PDF: A4 page (595x842 pt), photo centred at fit size, labelled.
async function makeA4PhotoPdf(canvas,label){
  var pw=595,ph=842,margin=36;
  var s=Math.min((pw-2*margin)/canvas.width,(ph-2*margin-28)/canvas.height);
  var wpt=canvas.width*s,hpt=canvas.height*s;
  var x=(pw-wpt)/2,y=(ph-28-hpt)/2;
  var bytes=await canvasJpegBytes(canvas,0.92);
  var texts=[{text:label||"Najum Labs Photo Tools - print at 100% / actual size",
    x:margin,y:ph-18,size:10}];
  return{blob:buildPdfBlob({pageW:pw,pageH:ph,
    images:[{bytes:bytes,w:canvas.width,h:canvas.height,x:x,y:y,wpt:wpt,hpt:hpt}],
    lines:[{x:x,y:y,w:wpt,h:hpt}],texts:texts}),
    pageWpt:pw,pageHpt:ph,imgWpt:wpt,imgHpt:hpt};
}
// 4-photo print sheet PDF. paper: "4x6" (288x432 pt) or "a4" (595x842 pt).
// Copies keep exact size (px at 300 DPI) when they fit 2x2; otherwise scaled
// to fit and scaled=true so the UI can say so honestly. Dashed cut lines.
function printSheetPdfLayout(w,h,paper){
  var pw=paper==="a4"?595:288,ph=paper==="a4"?842:432;
  var copyW=px300ToPt(w),copyH=px300ToPt(h),scaled=false,gap=8;
  if(2*copyW<=pw&&2*copyH+22<=ph){
    gap=Math.max(0,Math.min(8,pw-2*copyW,ph-22-2*copyH));}
  else{
    var s=Math.min((pw-gap)/(2*copyW),(ph-gap-22)/(2*copyH));
    copyW*=s;copyH*=s;scaled=true;}
  var totalW=2*copyW+gap,totalH=2*copyH+gap;
  return{pageW:pw,pageH:ph,copyWpt:copyW,copyHpt:copyH,scaled:scaled,
    x0:(pw-totalW)/2,y0:(ph-22-totalH)/2,gap:gap,
    copyMmW:copyW*25.4/72,copyMmH:copyH*25.4/72};
}
async function makePrintSheetPdf(srcCanvas,paper){
  var lay=printSheetPdfLayout(srcCanvas.width,srcCanvas.height,paper);
  var bytes=await canvasJpegBytes(srcCanvas,0.95);
  var images=[],lines=[];
  for(var r=0;r<2;r++)for(var col=0;col<2;col++){
    var x=lay.x0+col*(lay.copyWpt+lay.gap),y=lay.y0+r*(lay.copyHpt+lay.gap);
    images.push({bytes:bytes,w:srcCanvas.width,h:srcCanvas.height,
      x:x,y:y,wpt:lay.copyWpt,hpt:lay.copyHpt});
    lines.push({x:x,y:y,w:lay.copyWpt,h:lay.copyHpt});}
  var label=paper==="a4"
    ?"A4 sheet - 4 photos - print at 100% / actual size, cut on dashed lines"
    :"4x6in sheet - print 100% - cut on dashed lines";
  var blob=buildPdfBlob({pageW:lay.pageW,pageH:lay.pageH,images:images,
    lines:lines,texts:[{text:label,x:12,y:lay.pageH-10,size:8.5}]});
  return{blob:blob,layout:lay};
}
