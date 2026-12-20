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

/* Najum Labs live counter — privacy-safe, real counts only.
   Photo NEVER uploads. A download sends only a +1 count ping.
   Backend: Firebase Realtime Database (free Spark plan).
   ACTIVATION (owner, one time): create Firebase project, enable Realtime
   Database, paste its web config below, publish COUNTER-SETUP.md rules.
   Until then badge honestly shows setup pending and NOTHING is sent. */
(function(){
"use strict";
var FIREBASE_CONFIG={apiKey:"",authDomain:"",databaseURL:"",projectId:"",appId:""};
var queue=[],api=null;
window.NajumCounter={convert:function(){ if(api)api.convert(); else if(queue.length<20)queue.push(1); }};
function setText(sel,txt){document.querySelectorAll(sel).forEach(function(el){el.textContent=txt})}
if(!FIREBASE_CONFIG.databaseURL||!FIREBASE_CONFIG.apiKey){return} // setup pending, no ping
function sessionId(){try{var id=sessionStorage.getItem("nl-sid");
  if(!id){id=Math.random().toString(36).slice(2)+Date.now().toString(36);sessionStorage.setItem("nl-sid",id)}return id}
  catch(e){return "s"+Math.random().toString(36).slice(2)}}
function country(){try{var c=sessionStorage.getItem("nl-country");if(c)return Promise.resolve(c)}catch(e){}
  return fetch("https://www.cloudflare.com/cdn-cgi/trace").then(function(r){return r.text()})
   .then(function(t){var m=t.match(/loc=([A-Z]{2})/);var c=m?m[1]:"ZZ";
     try{sessionStorage.setItem("nl-country",c)}catch(e){} return c})
   .catch(function(){return "ZZ"})}
var NAMES={PK:"Pakistan",IN:"India",US:"USA",GB:"UK",BD:"Bangladesh",AE:"UAE",SA:"Saudi Arabia",CA:"Canada",AU:"Australia",ZZ:"Unknown"};
Promise.all([
 import("https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js"),
 import("https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js"),
 country()
]).then(function(m){
 var app=m[0].initializeApp(FIREBASE_CONFIG),db=m[1].getDatabase(app),cc=m[2];
 var ref=m[1].ref,onValue=m[1].onValue,runTransaction=m[1].runTransaction;
 var me=ref(db,"presence/"+sessionId());
 m[1].onDisconnect(me).remove();
 m[1].set(me,{c:cc,t:Date.now(),p:location.pathname.split("/").pop()||"index.html"});
 setText("[data-counter-status]","Real counts since activation — started from 0.");
 onValue(ref(db,"presence"),function(s){setText("[data-live-count]",String(s.size||0))});
 onValue(ref(db,"stats/visits"),function(s){setText("[data-visit-count]",String(s.val()||0))});
 onValue(ref(db,"stats/converts"),function(s){setText("[data-convert-count]",String(s.val()||0))});
 onValue(ref(db,"stats/countries"),function(s){var v=s.val()||{};
   var top=Object.keys(v).sort(function(a,b){return v[b]-v[a]}).slice(0,5)
     .map(function(k){return (NAMES[k]||k)+" "+v[k]});
   setText("[data-country-list]",top.length?("Top countries: "+top.join(" · ")):"Countries will appear here.")});
 try{if(!sessionStorage.getItem("nl-visit-counted")){
   sessionStorage.setItem("nl-visit-counted","1");
   runTransaction(ref(db,"stats/visits"),function(v){return (v||0)+1});
   runTransaction(ref(db,"stats/countries/"+cc),function(v){return (v||0)+1});
 }}catch(e){}
 api={convert:function(){runTransaction(ref(db,"stats/converts"),function(v){return (v||0)+1})}};
 queue.forEach(function(){api.convert()});queue=[];
}).catch(function(){setText("[data-counter-status]","Counter temporarily unavailable — tools still work, photo stays private.")});
})();
