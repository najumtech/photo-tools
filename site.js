// Najum Labs — professional animations: scroll reveal, before/after auto-demo + drag, honest counters.
(function(){
"use strict";
var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
// Scroll reveal
var els = document.querySelectorAll(".card,.tool,details,.stats,.ba-wrap,.hero-visual,.country-chips,.curiosity-head,.curiosity-card");
els.forEach(function(el,i){ if(!el.classList.contains("reveal")) el.classList.add("reveal");
  el.style.transitionDelay = Math.min(i%4,3)*70 + "ms"; });
if(reduced || !("IntersectionObserver" in window)){
  document.querySelectorAll(".reveal").forEach(function(el){el.classList.add("in")});
}else{
  var io = new IntersectionObserver(function(entries){
    entries.forEach(function(e){ if(e.isIntersecting){ e.target.classList.add("in"); io.unobserve(e.target);} });
  },{threshold:.12,rootMargin:"0px 0px -6% 0px"});
  document.querySelectorAll(".reveal").forEach(function(el){io.observe(el)});
}
// Animated counters (honest numbers only, from data-count)
function animateCount(el){
  var target = parseInt(el.getAttribute("data-count"),10)||0;
  if(reduced || target===0){ el.textContent = target; return; }
  var start = null, dur = 1200;
  function step(t){ if(!start) start=t; var p=Math.min((t-start)/dur,1);
    el.textContent = Math.round(target*(1-Math.pow(1-p,3)));
    if(p<1) requestAnimationFrame(step); }
  requestAnimationFrame(step);
}
var counters = document.querySelectorAll("[data-count]");
if("IntersectionObserver" in window && !reduced){
  var cio = new IntersectionObserver(function(es){es.forEach(function(e){
    if(e.isIntersecting){animateCount(e.target);cio.unobserve(e.target);}});},{threshold:.5});
  counters.forEach(function(el){cio.observe(el)});
}else{ counters.forEach(animateCount); }
// Before/after slider: auto demo until user interacts, then drag control
document.querySelectorAll(".ba").forEach(function(ba){
  var range = ba.querySelector(".ba-range"); if(!range) return;
  function setPos(v){ ba.style.setProperty("--pos", v+"%"); range.value = v; }
  setPos(50);
  var userTouched = false, raf = null, t0 = null;
  range.addEventListener("input", function(){ userTouched = true; if(raf) cancelAnimationFrame(raf); setPos(+range.value); });
  range.addEventListener("pointerdown", function(){ userTouched = true; if(raf) cancelAnimationFrame(raf); });
  if(!reduced){
    function demo(t){ if(userTouched) return; if(!t0) t0=t;
      var s = (t-t0)/1000; var v = 50 + 34*Math.sin(s*1.15); setPos(v.toFixed(1));
      if(s < 14) raf = requestAnimationFrame(demo); else setPos(50); }
    if("IntersectionObserver" in window){
      var bio = new IntersectionObserver(function(es){es.forEach(function(e){
        if(e.isIntersecting){ raf = requestAnimationFrame(demo); bio.disconnect(); }});},{threshold:.35});
      bio.observe(ba);
    }else{ raf = requestAnimationFrame(demo); }
  }
});
// Button ripple micro-interaction (transform/opacity only)
document.addEventListener("click", function(e){
  var btn = e.target.closest && e.target.closest(".btn,.preset,.store-cta");
  if(!btn || reduced) return;
  btn.animate([{transform:"scale(.97)"},{transform:"scale(1)"}],{duration:220,easing:"cubic-bezier(.2,.8,.2,1)"});
});
})();
