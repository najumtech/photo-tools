// Najum Labs photo tools — 100% client-side. No photo ever leaves the browser.
"use strict";
function loadImageFile(file){return new Promise(function(res,rej){
  var img=new Image(),url=URL.createObjectURL(file);img.decoding="async";
  img.onload=function(){URL.revokeObjectURL(url);res(img)};
  img.onerror=function(){URL.revokeObjectURL(url);rej(new Error("Could not read that image. Try a JPG or PNG."))};
  img.src=url;});}
function makeCanvas(w,h){var c=document.createElement("canvas");c.width=w;c.height=h;return c}
function canvasToBlob(c,q){return new Promise(function(res){c.toBlob(function(b){res(b)},"image/jpeg",q)})}
function downloadBlob(blob,name){try{if(window.NajumCounter)window.NajumCounter.convert(name)}catch(e){}
  var a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=name;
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
// Speed: component/distance work runs on a <=640px copy of the mask and
// the resulting keep-factor is upsampled, so soft full-res edges survive.
// At 2048px this stage alone cost ~0.5s on desktop CPU (several x on a
// phone); at 640px it is roughly 10x less work with the same decision.
function keepMainSubjectMask(mask,w,h){
  var maxDim=Math.max(w,h);
  if(maxDim<=700)return keepMainSubjectMaskFull(mask,w,h);
  var step=maxDim/640,dw=Math.max(2,Math.round(w/step)),
      dh=Math.max(2,Math.round(h/step));
  var down=new Float32Array(dw*dh);
  for(var y=0;y<dh;y++){
    var sy=Math.min(h-1,Math.round((y+0.5)*step));
    for(var x=0;x<dw;x++){
      var sx=Math.min(w-1,Math.round((x+0.5)*step));
      down[y*dw+x]=mask[sy*w+sx];}}
  var sel=keepMainSubjectMaskFull(down,dw,dh);
  if(!sel.info.removed)return{mask:mask,info:sel.info};
  var factor=new Float32Array(dw*dh);
  for(var i=0;i<dw*dh;i++){
    var m=down[i];
    factor[i]=m>0.02?Math.min(1,sel.mask[i]/m):(sel.mask[i]>0?1:0);}
  var out=new Float32Array(w*h);
  var x0s=new Int32Array(w),wxs=new Float32Array(w);
  for(var x2=0;x2<w;x2++){var fx=Math.min(dw-1,x2/step-0.5);
    if(fx<0)fx=0;x0s[x2]=Math.floor(fx);wxs[x2]=fx-x0s[x2];}
  for(var y2=0;y2<h;y2++){
    var fy=Math.min(dh-1,y2/step-0.5);if(fy<0)fy=0;
    var yy0=Math.floor(fy),yy1=Math.min(dh-1,yy0+1),wy=fy-yy0;
    var r0=yy0*dw,r1=yy1*dw,row=y2*w;
    for(var x3=0;x3<w;x3++){
      var xx0=x0s[x3],xx1=Math.min(dw-1,xx0+1),wx=wxs[x3];
      var f=(factor[r0+xx0]*(1-wx)+factor[r0+xx1]*wx)*(1-wy)+
            (factor[r1+xx0]*(1-wx)+factor[r1+xx1]*wx)*wy;
      out[row+x3]=mask[row+x3]*f;}}
  return{mask:out,info:sel.info};
}
function keepMainSubjectMaskFull(mask,w,h){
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
    // Shoulder protection: erosion can split ONE person (headscarf/clothing
    // narrow bridge) into cores and the watershed then cuts a shoulder.
    // Accept a split only with strong separate-person evidence: removed
    // cores are big and their centre is far from the kept centre.
    var splitOK=false;
    if(eSig.length>=2&&ePicked.kept){
      var remArea=0,remCx=0,remCy=0;
      eSig.forEach(function(c){if(c.id!==ePicked.kept.id){
        remArea+=c.area;remCx+=c.cx*c.area;remCy+=c.cy*c.area;}});
      if(remArea>=n*0.035){
        remCx/=remArea;remCy/=remArea;
        var dxS=Math.abs(remCx-ePicked.kept.cx),
            dyS=Math.abs(remCy-ePicked.kept.cy);
        // A second person stands BESIDE the main subject. A core above
        // the body (head/headscarf over a narrow neck) is the same
        // person — never split vertically.
        splitOK=dxS>=w*0.14&&dxS>dyS;
      }
    }
    if(splitOK){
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
      var outZ=new Float32Array(n),removedEst=0,remL=0,remR=0;
      for(var iz=0;iz<n;iz++){
        outZ[iz]=mask[iz]*zone.factor[iz];
        if(solid[iz]&&zone.factor[iz]<0.5){removedEst++;
          if(iz%w<zone.cx)remL++;else remR++;}
      }
      var oneSided=Math.max(remL,remR)>=removedEst*0.82;
      if(removedEst>=n*0.03&&oneSided){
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
  if((method==="components"||method==="erosion-split")&&(kept.maxX-kept.minX)>w*0.78){
    var zone2=headZoneMask(mask,w,h,threshold);
    if(zone2){
      var removedEst2=0,remL2=0,remR2=0;
      for(var iz2=0;iz2<n;iz2++)
        if(keptSolid[iz2]&&zone2.factor[iz2]<0.5){removedEst2++;
          if(iz2%w<zone2.cx)remL2++;else remR2++;}
      if(removedEst2>=n*0.05&&Math.max(remL2,remR2)>=removedEst2*0.82){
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
  var feather=Math.max(10,w*0.03);
  // Body/shoulders are ~2-3 head-widths wide. The old zone maxed at
  // 0.98*headW half-width and cut the subject's own shoulders diagonally.
  var halfBottom=Math.min(w*0.49,Math.max(headW*1.55,headW+w*0.16));
  for(var yy=0;yy<h;yy++){
    var t=yy<=chinY?0:Math.min(1,(yy-chinY)/Math.max(1,h-chinY));
    var half=headW*0.55+(halfBottom-headW*0.55)*Math.pow(t,1.35);
    if(yy<top)half=headW*0.55;
    for(var xx=0;xx<w;xx++){
      var dist=Math.abs(xx-cx)-half;
      var f=dist<=0?1:Math.max(0,1-dist/feather);factor[yy*w+xx]=f*f;
    }
  }
  return{factor:factor,cx:cx,headW:headW,top:top};
}


// ---- Photo Studio desktop refinement, ported from BgCore/Matting.cs ----
// Desktop pipeline (Engine.cs): ISNet 1024 mask -> RefineAlphaV2 (guided
// filter band refinement + halo threshold + CleanMask) -> EstimateForeground
// (blur-fusion, Germer et al.) -> compose. Same maths here in JS.
function boxBlurFloat(src,w,h,r,mid,dst){
  mid=mid||new Float32Array(src.length);
  dst=dst||new Float32Array(src.length);
  for(var y=0;y<h;y++){var row=y*w,sum=0,cnt=0,x;
    for(x=0;x<=Math.min(r,w-1);x++){sum+=src[row+x];cnt++;}
    for(x=0;x<w;x++){mid[row+x]=sum/cnt;
      var add=x+r+1,rem=x-r;
      if(add<w){sum+=src[row+add];cnt++;}
      if(rem>=0){sum-=src[row+rem];cnt--;}}}
  for(var x2=0;x2<w;x2++){var sum2=0,cnt2=0,y2;
    for(y2=0;y2<=Math.min(r,h-1);y2++){sum2+=mid[y2*w+x2];cnt2++;}
    for(y2=0;y2<h;y2++){dst[y2*w+x2]=sum2/cnt2;
      var add2=y2+r+1,rem2=y2-r;
      if(add2<h){sum2+=mid[add2*w+x2];cnt2++;}
      if(rem2>=0){sum2-=mid[rem2*w+x2];cnt2--;}}}
  return dst;
}
// Guided filter (He et al.), desktop GuidedRefine: only the uncertain band
// (0.02..0.98) changes, mixed with the plain mask.
function guidedRefineDesktop(gray,p,w,h,r,eps,mix){
  var n=w*h,Ip=new Float32Array(n),II=new Float32Array(n),i;
  for(i=0;i<n;i++){Ip[i]=gray[i]*p[i];II[i]=gray[i]*gray[i];}
  var mI=boxBlurFloat(gray,w,h,r),mp=boxBlurFloat(p,w,h,r),
      mIp=boxBlurFloat(Ip,w,h,r),mII=boxBlurFloat(II,w,h,r);
  var A=new Float32Array(n),B=new Float32Array(n);
  for(i=0;i<n;i++){var cov=mIp[i]-mI[i]*mp[i],v=mII[i]-mI[i]*mI[i];
    A[i]=cov/(v+eps);B[i]=mp[i]-A[i]*mI[i];}
  var mA=boxBlurFloat(A,w,h,r),mB=boxBlurFloat(B,w,h,r);
  var o=new Float32Array(n);
  for(i=0;i<n;i++){var pi=p[i];
    if(pi>0.95||pi<0.05){o[i]=pi;continue;}
    var g=mA[i]*gray[i]+mB[i];g=g<0?0:g>1?1:g;
    o[i]=pi*(1-mix)+g*mix;}
  return o;
}
// Desktop CleanMask: drop foreground blobs <15% of the biggest, fill small
// interior holes (<0.4% of frame, not touching the border).
function cleanMaskDesktop(a,w,h){
  var k=Math.max(1,Math.ceil(Math.max(w,h)/400)),
      lw=Math.ceil(w/k),lh=Math.ceil(h/k),ln=lw*lh;
  var fg=new Uint8Array(ln),x,y;
  for(y=0;y<lh;y++)for(x=0;x<lw;x++)
    fg[y*lw+x]=a[Math.min(h-1,y*k+(k>>1))*w+Math.min(w-1,x*k+(k>>1))]>0.5?1:0;
  var lab=new Int32Array(ln);lab.fill(-1);
  var vals=[],areas=[],touch=[],stack=[];
  for(var s0=0;s0<ln;s0++){
    if(lab[s0]>=0)continue;
    var id=areas.length,v=fg[s0],area=0,t=false;
    lab[s0]=id;stack.length=0;stack.push(s0);
    while(stack.length){var i=stack.pop();area++;
      var ix=i%lw,iy=(i-ix)/lw;
      if(ix===0||iy===0||ix===lw-1||iy===lh-1)t=true;
      if(ix>0&&lab[i-1]<0&&fg[i-1]===v){lab[i-1]=id;stack.push(i-1);}
      if(ix<lw-1&&lab[i+1]<0&&fg[i+1]===v){lab[i+1]=id;stack.push(i+1);}
      if(iy>0&&lab[i-lw]<0&&fg[i-lw]===v){lab[i-lw]=id;stack.push(i-lw);}
      if(iy<lh-1&&lab[i+lw]<0&&fg[i+lw]===v){lab[i+lw]=id;stack.push(i+lw);}}
    vals.push(v);areas.push(area);touch.push(t);}
  var big=0,c;
  for(c=0;c<areas.length;c++)if(vals[c]===1&&areas[c]>big)big=areas[c];
  if(!big)return;
  var drop=[],fill=[],any=false;
  for(c=0;c<areas.length;c++){
    drop[c]=vals[c]===1&&areas[c]<big*0.06;
    fill[c]=vals[c]===0&&!touch[c]&&areas[c]<ln*0.004;
    any=any||drop[c]||fill[c];}
  if(!any)return;
  for(y=0;y<h;y++){var ly=Math.min(lh-1,Math.floor(y/k));
    for(x=0;x<w;x++){var cid=lab[ly*lw+Math.min(lw-1,Math.floor(x/k))];
      if(drop[cid])a[y*w+x]=0;else if(fill[cid])a[y*w+x]=1;}}
}
// Desktop BlurFusion foreground estimation. Planes are Float32 0..1.
function blurFusionPass(I,a,F,B,w,h,r){
  var n=w*h,mid=new Float32Array(n),ab=boxBlurFloat(a,w,h,r,mid),
      tmp=new Float32Array(n),fa=new Float32Array(n),ba=new Float32Array(n);
  var Fo=[],Bo=[];
  for(var c=0;c<3;c++){
    var i;
    for(i=0;i<n;i++)tmp[i]=F[c][i]*a[i];
    boxBlurFloat(tmp,w,h,r,mid,fa);
    for(i=0;i<n;i++)tmp[i]=B[c][i]*(1-a[i]);
    boxBlurFloat(tmp,w,h,r,mid,ba);
    var fo=new Float32Array(n),bo=new Float32Array(n);
    for(i=0;i<n;i++){
      var fb=fa[i]/(ab[i]+1e-5),bb=ba[i]/(1-ab[i]+1e-5),ai=a[i];
      var resid=I[c][i]-ai*fb-(1-ai)*bb;
      var f=fb+ai*resid,b=bb+(1-ai)*resid;
      fo[i]=f<0?0:f>1?1:f;bo[i]=b<0?0:b>1?1:b;}
    Fo.push(fo);Bo.push(bo);}
  return{F:Fo,B:Bo};
}
// Returns foreground RGB (0..255, interleaved). Large photos estimate at
// half resolution above 800px and upsample: edge colour is low-frequency,
// this keeps phones fast; desktop runs full resolution.
function estimateForegroundDesktop(src,alpha,w,h){
  var scale=Math.max(w,h)>1400?3:(Math.max(w,h)>800?2:1);
  var sw=Math.ceil(w/scale),sh=Math.ceil(h/scale),sn=sw*sh;
  var I=[new Float32Array(sn),new Float32Array(sn),new Float32Array(sn)];
  var a=new Float32Array(sn);
  for(var y=0;y<sh;y++)for(var x=0;x<sw;x++){
    var si=Math.min(h-1,y*scale)*w+Math.min(w-1,x*scale),di=y*sw+x;
    I[0][di]=src[si*4]/255;I[1][di]=src[si*4+1]/255;I[2][di]=src[si*4+2]/255;
    a[di]=alpha[si];}
  var r1=Math.max(12,Math.min(90,Math.round(Math.max(sw,sh)/22)));
  var r=blurFusionPass(I,a,I,I,sw,sh,r1);
  r=blurFusionPass(I,a,r.F,r.B,sw,sh,Math.max(2,Math.round(6/scale)));
  var F=r.F,out=new Float32Array(w*h*3);
  if(scale===1){
    for(var i=0;i<w*h;i++){out[i*3]=255*F[0][i];out[i*3+1]=255*F[1][i];out[i*3+2]=255*F[2][i];}
    return out;
  }
  var x0s=new Int32Array(w),wxs=new Float32Array(w);
  for(var x3=0;x3<w;x3++){var fx=Math.min(sw-1,x3/scale);
    x0s[x3]=Math.floor(fx);wxs[x3]=fx-x0s[x3];}
  for(var y2=0;y2<h;y2++){
    var fy=Math.min(sh-1,y2/scale),y0=Math.floor(fy),
        y1=Math.min(sh-1,y0+1),wy=fy-y0,row0=y0*sw,row1=y1*sw;
    for(var x2=0;x2<w;x2++){
      var x0=x0s[x2],x1=Math.min(sw-1,x0+1),wx=wxs[x2],di2=(y2*w+x2)*3;
      for(var c=0;c<3;c++){var P=F[c];
        out[di2+c]=255*((P[row0+x0]*(1-wx)+P[row0+x1]*wx)*(1-wy)+
                        (P[row1+x0]*(1-wx)+P[row1+x1]*wx)*wy);}}}
  return out;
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
  var n=w*h,alpha=new Float32Array(n),gray=new Float32Array(n),i;
  for(i=0;i<n;i++){alpha[i]=mask[i];
    gray[i]=(0.299*src[i*4]+0.587*src[i*4+1]+0.114*src[i*4+2])/255;}
  // Desktop RefineAlphaV2: guided-filter band refinement (photo as guide),
  // halo threshold, CleanMask. Edge slider maps onto the halo threshold;
  // default 60 gives lo=0.044, desktop uses 0.04.
  var r=Math.max(2,Math.round(Math.max(w,h)/450));
  // Speed: the model mask itself is <=1024px, so above 1000px the guided
  // band refinement runs at half resolution and is upsampled into the
  // uncertain band only. Solid/empty pixels are untouched, as desktop.
  if(Math.max(w,h)>1000){
    var hw=Math.ceil(w/2),hh=Math.ceil(h/2),hn=hw*hh;
    var hg=new Float32Array(hn),ha=new Float32Array(hn);
    for(var hy=0;hy<hh;hy++)for(var hx=0;hx<hw;hx++){
      var si=Math.min(h-1,hy*2)*w+Math.min(w-1,hx*2),di=hy*hw+hx;
      hg[di]=gray[si];ha[di]=alpha[si];}
    var hr=guidedRefineDesktop(hg,ha,hw,hh,Math.max(1,Math.round(r/2)),
      1e-3,hair?0.5:0.65);
    for(var fy2=0;fy2<h;fy2++){
      var gy=Math.min(hh-1,fy2/2),gy0=Math.floor(gy),
          gy1=Math.min(hh-1,gy0+1),gwy=gy-gy0;
      for(var fx2=0;fx2<w;fx2++){
        var idx2=fy2*w+fx2,av0=alpha[idx2];
        if(av0<=0.05||av0>=0.95)continue;
        var gx=Math.min(hw-1,fx2/2),gx0=Math.floor(gx),
            gx1=Math.min(hw-1,gx0+1),gwx=gx-gx0;
        alpha[idx2]=(hr[gy0*hw+gx0]*(1-gwx)+hr[gy0*hw+gx1]*gwx)*(1-gwy)+
                    (hr[gy1*hw+gx0]*(1-gwx)+hr[gy1*hw+gx1]*gwx)*gwy;}}
  }else{
    alpha=guidedRefineDesktop(gray,alpha,w,h,r,1e-3,hair?0.5:0.65);
  }
  var lo=hair?0.008+edge01*0.022:0.01+edge01*0.025;
  var scale=1-2*lo;
  for(i=0;i<n;i++){var v=(alpha[i]-lo)/scale;
    v=v<0?0:v>1?1:v;
    // Interior solid: body/clothing must not stay semi-transparent.
    // Soft alpha lives only in the boundary band.
    if(v>=0.8)v=1;
    else if(v>0.55)v=0.55+(v-0.55)*1.8;
    alpha[i]=v>1?1:v;}
  cleanMaskDesktop(alpha,w,h);
  // kill isolated specks: faint pixel with no solid neighbour
  var speck=new Uint8Array(n);
  for(var y=1;y<h-1;y++)for(var x=1;x<w-1;x++){
    var idx=y*w+x,av=alpha[idx];
    if(av>0&&av<0.25){
      var mx=Math.max(alpha[idx-w],alpha[idx+w],alpha[idx-1],alpha[idx+1]);
      if(mx<0.3)mx=Math.max(mx,alpha[idx-w-1],alpha[idx-w+1],
        alpha[idx+w-1],alpha[idx+w+1]);
      if(mx<0.3)speck[idx]=1;}}
  for(i=0;i<n;i++){if(speck[i])alpha[i]=0;
    if(alpha[i]<0.02)alpha[i]=0;}
  // Desktop EstimateForeground (blur-fusion): clean edge colours so hair /
  // headscarf edges do not carry the old background colour.
  var F=estimateForegroundDesktop(src,alpha,w,h);
  for(i=0;i<n;i++){
    var a2=alpha[i],o=i*4;
    if(a2<0.92){
      out[o]=F[i*3];out[o+1]=F[i*3+1];out[o+2]=F[i*3+2];
    }
    out[o+3]=Math.round(a2*255);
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


// ---- Shared automatic background removal (1 click) ----
// Same Fast engine as the remover page (MODNet on-device, MediaPipe
// fallback), so passport/exam pages remove the background automatically
// when a photo is chosen — no extra click, no mode choice.
// stage(text,pct) optional progress callback. Returns cut canvas with
// transparent background; composite it on any colour with drawCoverBg.
var _modnetShared=null;
function _loadModnetShared(stage){
  if(!_modnetShared){
    _modnetShared=(async function(){
      var T=await import("https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/+esm");
      if(T.env){T.env.useBrowserCache=true;T.env.allowLocalModels=false;}
      var model=await T.AutoModel.from_pretrained("Xenova/modnet",
        {dtype:"fp16",device:"wasm",progress_callback:function(pr){
          if(stage&&pr&&pr.status==="progress"&&pr.total)
            stage("First time only: downloading remover — "+
              Math.round(pr.loaded/pr.total*100)+"% (about 13 MB)",40);}});
      var processor=await T.AutoProcessor.from_pretrained("Xenova/modnet");
      return{T:T,model:model,processor:processor};
    })();
  }
  return _modnetShared;
}
async function removeBackgroundAuto(srcCanvas,stage){
  stage=stage||function(){};
  var maskCanvas=null;
  try{
    stage("Removing background automatically",45);
    var parts=await _loadModnetShared(stage);
    stage("Removing background automatically",72);
    var inScale=Math.min(1,1024/Math.max(srcCanvas.width,srcCanvas.height));
    var inCanvas=srcCanvas;
    if(inScale<1){inCanvas=makeCanvas(Math.round(srcCanvas.width*inScale),
      Math.round(srcCanvas.height*inScale));
      inCanvas.getContext("2d").drawImage(srcCanvas,0,0,inCanvas.width,inCanvas.height);}
    var blob=await new Promise(function(res){inCanvas.toBlob(res,"image/jpeg",0.92);});
    var url=URL.createObjectURL(blob);
    try{
      var image=await parts.T.RawImage.fromURL(url);
      var inputs=await parts.processor(image);
      var out=await parts.model({input:inputs.pixel_values});
      var mask=await parts.T.RawImage.fromTensor(out.output[0].mul(255).to("uint8"))
        .resize(srcCanvas.width,srcCanvas.height);
      maskCanvas=mask.toCanvas();
    }finally{URL.revokeObjectURL(url);}
  }catch(e1){
    _modnetShared=null;
    stage("Removing background — fast mode",72);
    await new Promise(function(res,rej){
      if(window.SelfieSegmentation)return res();
      var sc=document.createElement("script");
      sc.src="https://cdn.jsdelivr.net/npm/@mediapipe/selfie_segmentation/selfie_segmentation.js";
      sc.crossOrigin="anonymous";sc.onload=res;sc.onerror=rej;
      document.head.appendChild(sc);});
    await new Promise(function(res,rej){
      var seg=new SelfieSegmentation({locateFile:function(f){
        return "https://cdn.jsdelivr.net/npm/@mediapipe/selfie_segmentation/"+f;}});
      seg.setOptions({modelSelection:0});
      seg.onResults(function(r){
        maskCanvas=makeCanvas(srcCanvas.width,srcCanvas.height);
        maskCanvas.getContext("2d").drawImage(r.segmentationMask,0,0,
          srcCanvas.width,srcCanvas.height);res();});
      seg.send({image:srcCanvas}).catch(rej);});
  }
  stage("Cleaning edges",88);
  return refineCutout(srcCanvas,maskCanvas,0.6,"portrait",true);
}
// Draw a cut (transparent-bg) canvas cover-fit onto a chosen background
// colour at exact output size. This is what makes White/Blue/Cream/Grey
// buttons actually change the downloaded passport photo.
function drawCoverBg(ctx,cut,w,h,zoom,ox,oy,bg){
  var s=Math.max(w/cut.width,h/cut.height)*zoom;
  var dw=cut.width*s,dh=cut.height*s;
  ctx.fillStyle=bg||"#ffffff";ctx.fillRect(0,0,w,h);
  ctx.drawImage(cut,(w-dw)/2+ox,(h-dh)/2+oy,dw,dh);
}
// Composite cut pixels on a solid colour (pure, testable).
function compositeOnBgPixels(cut,bgRgb){
  var out=new Uint8ClampedArray(cut.length);
  for(var i=0;i<cut.length;i+=4){
    var a=cut[i+3]/255;
    out[i]=cut[i]*a+bgRgb[0]*(1-a);
    out[i+1]=cut[i+1]*a+bgRgb[1]*(1-a);
    out[i+2]=cut[i+2]*a+bgRgb[2]*(1-a);
    out[i+3]=255;
  }
  return out;
}

// ---- Erase / Restore brush (original code) ----
// Paint on the cut result: Erase lowers alpha (removes leftover person /
// background), Restore blends the original photo pixel back with full
// alpha (paints a cut shoulder back). Soft round falloff. Pure pixel
// function so it is testable outside the browser.
function brushStampPixels(cut,src,w,h,cx,cy,radius,mode){
  var changed=0,r=Math.max(1,radius);
  var x0=Math.max(0,Math.floor(cx-r)),x1=Math.min(w-1,Math.ceil(cx+r));
  var y0=Math.max(0,Math.floor(cy-r)),y1=Math.min(h-1,Math.ceil(cy+r));
  for(var y=y0;y<=y1;y++)for(var x=x0;x<=x1;x++){
    var d=Math.hypot(x-cx,y-cy)/r;
    if(d>=1)continue;
    var f=1-d*f0(d); // smooth falloff, full strength at centre
    var o=(y*w+x)*4;
    if(mode==="erase"){
      var na=Math.round(cut[o+3]*(1-f));
      if(na!==cut[o+3]){cut[o+3]=na;changed++;}
    }else{ // restore
      var nr=Math.round(cut[o]+(src[o]-cut[o])*f);
      var ng=Math.round(cut[o+1]+(src[o+1]-cut[o+1])*f);
      var nb=Math.round(cut[o+2]+(src[o+2]-cut[o+2])*f);
      var na2=Math.round(cut[o+3]+(255-cut[o+3])*f);
      if(nr!==cut[o]||ng!==cut[o+1]||nb!==cut[o+2]||na2!==cut[o+3]){
        cut[o]=nr;cut[o+1]=ng;cut[o+2]=nb;cut[o+3]=na2;changed++;}
    }
  }
  function f0(t){return t*t*(3-2*t);} // smoothstep
  return changed;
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

// ---- Live converting visual ----
// User order 2026-12-20: "Live photo convert hti huy dikhy" — the photo
// should be seen converting live. Wraps a preview canvas: the original
// photo appears immediately, an emerald scan line sweeps top to bottom
// with a tinted "converted" region above it, a progress bar shows plain
// stage words, and when the result is ready the scan reveals it
// (original clipped away following the line). After that a before/after
// comparison slider is available: always on where the preview has no
// drag-crop (background remover, compress), behind a small
// "Before / After" chip where drag-to-position must keep working.
// No extra controls in the main flow; animation is automatic.
// prefers-reduced-motion: no scan movement, progress bar + words only,
// result appears instantly, comparison slider still user-driven.
function liveConvert(preview,opts){
  opts=opts||{};
  var compareMode=opts.compare||"toggle"; // "auto" | "toggle" | "off"
  var reduced=!!(window.matchMedia&&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  var wrap=document.createElement("div");wrap.className="lc-wrap";
  preview.parentNode.insertBefore(wrap,preview);
  wrap.appendChild(preview);
  function el(tag,cls){var e=document.createElement(tag);
    e.className=cls;wrap.appendChild(e);return e;}
  var orig=el("canvas","lc-orig");
  var tint=el("div","lc-tint");
  var scan=el("div","lc-scan");
  var labelB=el("span","lc-label lc-label-before");labelB.textContent="Before";
  var labelA=el("span","lc-label lc-label-after");labelA.textContent="After";
  var handle=el("div","lc-handle");
  var knob=document.createElement("span");knob.textContent="⇔";
  handle.appendChild(knob);
  var range=el("input","lc-range");range.type="range";
  range.min="2";range.max="98";range.value="50";
  range.setAttribute("aria-label","Drag to compare before and after");
  var bar=el("div","lc-bar");
  var stageEl=document.createElement("span");stageEl.className="lc-stage";
  var track=document.createElement("div");track.className="lc-track";
  var fill=document.createElement("div");fill.className="lc-fill";
  track.appendChild(fill);bar.appendChild(stageEl);bar.appendChild(track);
  var chip=el("button","lc-chip");chip.type="button";
  chip.textContent="⇔ Before / After";
  var state="idle",progress=0,target=0,raf=null,lastTs=0,
      origSource=null,compareOn=false,pos=50,origShown=false,revealP=0;
  function show(e,on){e.style.display=on?"":"none";}
  function hideAll(){[orig,tint,scan,labelB,labelA,handle,range,bar,chip]
    .forEach(function(e){show(e,false);});}
  hideAll();
  function drawOrig(){
    if(!origSource)return;
    var sw=origSource.naturalWidth||origSource.width,
        sh=origSource.naturalHeight||origSource.height;
    if(!sw||!sh)return;
    var cap=Math.min(1,1200/Math.max(1,preview.width));
    orig.width=Math.max(2,Math.round(preview.width*cap));
    orig.height=Math.max(2,Math.round(preview.height*cap));
    var s=Math.max(orig.width/sw,orig.height/sh);
    var x=orig.getContext("2d");
    x.fillStyle="#fff";x.fillRect(0,0,orig.width,orig.height);
    x.drawImage(origSource,(orig.width-sw*s)/2,(orig.height-sh*s)/2,sw*s,sh*s);
  }
  function applyCompareClip(){
    orig.style.clipPath="inset(0 "+(100-pos)+"% 0 0)";
    handle.style.left=pos+"%";
  }
  var cachedH=0;
  function paint(ts){
    var h=cachedH||(cachedH=wrap.clientHeight||preview.clientHeight||0);
    var p=state==="reveal"?revealP:progress;
    if(state==="processing"&&!reduced&&Math.abs(target-progress)<1.5)
      p=progress+Math.sin(ts/320)*1.4; // gentle bob while waiting: alive, not fake-complete
    p=Math.max(0,Math.min(100,p));
    scan.style.transform="translate3d(0,"+(h*p/100)+"px,0)";
    tint.style.transform="scaleY("+(p/100)+")";
    fill.style.transform="scaleX("+((state==="reveal"?100:progress)/100)+")";
    if(state==="reveal"&&origShown)
      orig.style.clipPath="inset("+revealP+"% 0 0 0)";
  }
  function frame(ts){
    raf=null;
    var dt=lastTs?Math.min(64,ts-lastTs):16;lastTs=ts;
    if(state==="reveal"){
      // Full top-to-bottom reveal sweep (~750 ms) following the scan line.
      revealP=Math.min(100,revealP+dt*0.135);
      progress=100;
    }else{
      var k=1-Math.exp(-dt/260);
      progress+=(target-progress)*k;
    }
    paint(ts);
    if(state==="reveal"&&revealP>=100){enterDone();return;}
    if(state==="processing"||state==="reveal")
      raf=requestAnimationFrame(frame);
  }
  function kick(){if(!raf&&!reduced&&!document.hidden){
    lastTs=0;raf=requestAnimationFrame(frame);}}
  document.addEventListener("visibilitychange",function(){
    if(document.hidden){if(raf)cancelAnimationFrame(raf);raf=null;}
    else if(state==="processing"||state==="reveal")kick();});
  function enterDone(){
    state="done";progress=100;
    show(scan,false);show(tint,false);show(bar,false);
    if(compareMode==="auto"&&origSource){setCompare(true);}
    else if(compareMode==="toggle"&&origSource){
      compareOn=false;show(orig,false);show(range,false);
      show(handle,false);show(labelB,false);show(labelA,false);
      chip.textContent="⇔ Before / After";show(chip,true);
    }else{show(orig,false);}
  }
  function setCompare(on){
    compareOn=on;
    show(orig,on);show(range,on);show(handle,on);
    show(labelB,on);show(labelA,on);
    if(on){pos=50;range.value="50";applyCompareClip();
      chip.textContent="Done";}
    else chip.textContent="⇔ Before / After";
    if(compareMode==="toggle")show(chip,true);
  }
  chip.addEventListener("click",function(){setCompare(!compareOn);});
  range.addEventListener("input",function(){
    pos=+range.value;applyCompareClip();});
  function begin(text,showOrig){
    state="processing";progress=0;target=14;compareOn=false;
    origShown=showOrig;
    show(orig,showOrig);show(tint,!reduced);show(scan,!reduced);
    show(bar,true);show(chip,false);show(range,false);
    show(handle,false);show(labelB,false);show(labelA,false);
    if(showOrig)orig.style.clipPath="inset(0 0 0 0)";
    stageEl.textContent=text||"Reading photo";
    preview.style.display="block";cachedH=0;
    paint(0);kick();
    if(reduced){progress=target;paint(0);}
  }
  return{
    // Original photo shown immediately; scan sweeps while work happens.
    start:function(src,text,w,h){
      origSource=src;
      if(w&&h){preview.width=w;preview.height=h;}
      drawOrig();begin(text||"Reading photo",true);
    },
    // Scan over the current preview (no original overlay), e.g. while a
    // download file is being made from an already-converted photo.
    busy:function(text){begin(text||"Making your photo",false);
      target=80;if(reduced){progress=target;paint(0);}},
    stage:function(text,t){
      if(text)stageEl.textContent=text;
      if(typeof t==="number")target=Math.max(target,Math.min(96,t));
      if(reduced){progress=target;paint(0);}else kick();
    },
    // Real download progress: pct 0..100 mapped onto bar 14..55 so the
    // remaining stages still have room. Text carries the real number.
    download:function(pct,text){
      pct=Math.max(0,Math.min(100,pct));
      target=14+pct*0.41;
      if(text)stageEl.textContent=text;
      if(reduced){progress=target;paint(0);}else kick();
    },
    // Let the stage words paint before a heavy synchronous step blocks.
    paint:function(){return new Promise(function(res){
      requestAnimationFrame(function(){setTimeout(res,30);});});},
    finish:function(){
      stageEl.textContent="Ready ✓";
      if(reduced){enterDone();return;}
      state="reveal";target=100;revealP=0;
      show(scan,true);show(tint,true);show(bar,true);kick();
    },
    fail:function(){
      state="idle";if(raf)cancelAnimationFrame(raf);raf=null;hideAll();
    },
    // Result canvas changed size (e.g. date-stamp trim): redraw the
    // original overlay to the same shape so comparison stays aligned.
    sync:function(){
      if(!origSource)return;
      var cap=Math.min(1,1200/Math.max(1,preview.width));
      if(orig.width!==Math.round(preview.width*cap)||
         orig.height!==Math.round(preview.height*cap))drawOrig();
      if(compareOn)applyCompareClip();
    },
    // Exposed for tests/diagnostics.
    _state:function(){return{state:state,progress:progress,
      target:target,stage:stageEl.textContent,compareOn:compareOn};}
  };
}
