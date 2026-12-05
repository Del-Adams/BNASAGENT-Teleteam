/* BUENAS portal: sign-in and data layer for the Railway server.
   The app talks to this through window.claude.use('user' | 'db' | 'downloads'). */
(function(){
  'use strict';
  window.BUENAS_WEB=true;window.BUENAS_RAIL=true;
  var resolveApi;var ready=new Promise(function(r){resolveApi=r});
  window.claude={use:function(n){return ready.then(function(api){return api[n]||null})}};
  try{sessionStorage.setItem('buenas-in','1')}catch(e){}
  var TK='buenas-token';
  var esc=function(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})};

  /* ---------- sign-in screen ---------- */
  var st=document.createElement('style');
  st.textContent='#auth{position:fixed;inset:0;overflow:auto;z-index:60;background:radial-gradient(120% 70% at 0% 0%,color-mix(in srgb,#ff6a1f 14%,transparent),transparent 60%),var(--bg)}#auth form{display:flex;flex-direction:column;gap:12px}#auth label{display:flex;flex-direction:column;gap:6px;font-weight:600;font-size:13.5px}#auth input,#auth select{height:48px;border:1px solid var(--line);border-radius:12px;padding:0 14px;background:var(--field);font-size:16px;color:var(--ink)}#auth .pin{letter-spacing:.5em;font-size:22px;text-align:center}#auth .lnk{border:0;background:none;color:var(--redd);font-weight:600;padding:6px 0;cursor:pointer}#auth .err{color:#ff6b5a;font-weight:600;font-size:14px;min-height:1em;margin:0}';
  document.head.appendChild(st);
  var box=document.createElement('div');box.id='auth';box.hidden=true;document.body.appendChild(box);
  var hero='<div><div class="lgb"><svg aria-hidden="true"><use href="#logo"/></svg><div class="wm"><b>BUENAS</b><small>CSR PORTAL</small></div></div><div class="pill">SYSTEM ONLINE</div><h1>Your numbers,<br><span>ready to call</span></h1><p class="lead">Sign in to see the numbers allotted to you, call them from your phone and save every result in one place.</p><div class="stps"><div class="stp"><i>1</i><div><small>SIGN IN</small><b>Pick your name and PIN</b></div></div><div class="stp"><i>2</i><div><small>CALL</small><b>Tap a number to dial</b></div></div><div class="stp"><i>3</i><div><small>SAVE</small><b>Log the call result</b></div></div></div></div>';
  function show(card){box.hidden=false;box.innerHTML='<div class="lg">'+hero+'<div class="lgc">'+card+'</div></div>'}
  function head(t){return '<h2>'+esc(t)+'</h2><div class="bar"></div>'}
  function setErr(m){var e=box.querySelector('.err');if(e)e.textContent=m||''}
  function post(url,data,tok){return fetch(url,{method:'POST',headers:Object.assign({'content-type':'application/json'},tok?{authorization:'Bearer '+tok}:{}),body:JSON.stringify(data)}).then(function(r){return r.json().catch(function(){return {}}).then(function(j){if(!r.ok){var e=new Error(j.error||('Error '+r.status));e.status=r.status;throw e}return j})})}
  function login(data){setErr('');var b=box.querySelector('form .btn.pri');if(b){b.disabled=true;b.textContent='Signing in…'}
    post('/api/login',data).then(function(j){localStorage.setItem(TK,j.token);if(data.role!=='admin'&&!location.hash)location.hash='dialer';location.reload()})
    .catch(function(e){setErr(e.message==='Failed to fetch'?'No internet connection.':e.message);if(b){b.disabled=false;b.textContent='Sign in'}})}
  function agentView(){
    show(head('Sign in')+'<p class="hint">Loading names…</p>');
    fetch('/api/staff').then(function(r){return r.json()}).then(function(j){
      var opts=(j.staff||[]).map(function(x){return '<option value="'+esc(x.id)+'">'+esc(x.name)+(x.ready?'':' (no PIN yet)')+'</option>'}).join('');
      var last=localStorage.getItem('buenas-last')||'';
      show(head('Sign in')+(opts?'<form id="fIn"><label>Your name<select name="staff">'+opts+'</select></label><label>PIN <span class="hint">From your admin</span><input class="pin" name="pin" type="tel" inputmode="numeric" pattern="[0-9]*" autocomplete="off" autocorrect="off" spellcheck="false" maxlength="8" placeholder="••••" required></label><p class="err"></p><button class="btn pri" style="margin-top:0">Sign in</button></form>':'<p class="warn">No staff yet. The admin signs in first and sets up the staff list.</p>')+'<div style="margin-top:12px"><button class="lnk" id="toAdm">I am the admin</button></div>');
      var f=box.querySelector('#fIn');if(f){if(last)f.staff.value=last;f.onsubmit=function(e){e.preventDefault();localStorage.setItem('buenas-last',f.staff.value);login({role:'agent',staff:f.staff.value,pin:f.pin.value.replace(/\D/g,'')})}}
      box.querySelector('#toAdm').onclick=adminView;
    }).catch(function(){show(head('Sign in')+'<p class="warn">Cannot reach the server. Check your internet and reload.</p>')});
  }
  function adminView(){
    show(head('Admin sign in')+'<form id="fAd"><label>Admin password<input type="password" name="pw" autocomplete="current-password" required></label><p class="err"></p><button class="btn pri" style="margin-top:0">Sign in</button></form><div style="margin-top:12px"><button class="lnk" id="toAg">Back to staff sign in</button></div>');
    box.querySelector('#fAd').onsubmit=function(e){e.preventDefault();login({role:'admin',password:e.target.pw.value})};
    box.querySelector('#toAg').onclick=agentView;
  }
  function signOut(){localStorage.removeItem(TK);try{sessionStorage.removeItem('buenas-in')}catch(e){}location.hash='';location.reload()}

  var token=localStorage.getItem(TK);
  if(!token){agentView();return}
  var body=token.slice(0,token.lastIndexOf('.'));
  var role=body==='admin'?{admin:true,staff:'',id:'admin'}:{admin:false,staff:body.split(':')[1]||'',id:'a_'+(body.split(':')[1]||'')};

  /* ---------- data: local copy kept in step with the server ---------- */
  var cache={};var lastU=0;var listeners=[];var syncing=null;var dead=false;
  function col(c){return cache[c]||(cache[c]={})}
  function clone(v){return v==null?v:JSON.parse(JSON.stringify(v))}
  var nT=null;function notify(){if(nT)return;nT=setTimeout(function(){nT=null;listeners.slice().forEach(function(l){try{l()}catch(e){console.error(e)}})},60)}
  function req(url,opt){opt=opt||{};opt.headers=Object.assign({'content-type':'application/json',authorization:'Bearer '+token},opt.headers||{});
    return fetch(url,opt).then(function(r){if(r.status===401){if(!dead){dead=true;signOut()}throw {code:'unauthenticated'}}return r.json().then(function(j){if(!r.ok)throw {code:r.status===413?'quota_exceeded':'unavailable',message:j.error};return j})})}
  function sync(){if(syncing)return syncing;syncing=(function loop(){return req('/api/sync?since='+lastU).then(function(j){var ch=false;j.rows.forEach(function(r){var m=col(r.col);if(r.data==null)delete m[r.id];else m[r.id]=r.data;if(r.u>lastU)lastU=r.u;ch=true});if(ch)notify();if(j.more)return loop()})})().catch(function(e){if(e&&e.code!=='unauthenticated')console.warn('sync',e)}).then(function(){syncing=null});return syncing}
  var timer=null;function tick(){clearTimeout(timer);timer=setTimeout(function(){sync().then(tick)},document.hidden?15000:4000)}
  document.addEventListener('visibilitychange',function(){if(!document.hidden){sync().then(tick)}});

  var q=[],qt=null;
  function flush(){qt=null;var b=q.splice(0,400);if(!b.length)return;
    req('/api/write',{method:'POST',body:JSON.stringify({ops:b.map(function(x){return x.op})})}).then(function(j){var bad=false;b.forEach(function(x,i){var c=j.results[i];if(c===0)x.ok();else{bad=true;x.no({code:c===403?'permission-denied':c===404?'not-found':'unavailable'})}});if(bad){lastU=0;cache={}}sync()})
    .catch(function(e){b.forEach(function(x){x.no(e&&e.code?e:{code:'unavailable'})})});if(q.length)qt=setTimeout(flush,0)}
  function write(op){return new Promise(function(ok,no){
    var m=col(op.col);if(op.op==='delete')delete m[op.id];else if(op.op==='set')m[op.id]=clone(op.data);else if(m[op.id])Object.assign(m[op.id],clone(op.data));notify();
    q.push({op:op,ok:ok,no:no});if(!qt)qt=setTimeout(flush,30)})}

  function docSnap(c,id){var d=col(c)[id];return {id:id,exists:d!=null,data:function(){return clone(d)},metadata:{fromCache:false}}}
  function docRef(path){var p=path.split('/');var c=p[0],id=p[1];return {id:id,path:path,
    get:function(){return Promise.resolve(docSnap(c,id))},
    set:function(d){return write({op:'set',col:c,id:id,data:d})},
    update:function(d){return write({op:'update',col:c,id:id,data:d})},
    delete:function(){return write({op:'delete',col:c,id:id})},
    onSnapshot:function(next){var last='\u0000';var l=function(){var s=JSON.stringify(col(c)[id])||'';if(s!==last){last=s;next(docSnap(c,id))}};listeners.push(l);setTimeout(l,0);return function(){listeners=listeners.filter(function(x){return x!==l})}}}}
  function query(c,f,ord,lim){var self={
    where:function(a,op,v){return query(c,f.concat([[a,v]]),ord,lim)},
    orderBy:function(a,d){return query(c,f,[a,d],lim)},
    limit:function(n){return query(c,f,ord,n)},
    doc:function(id){return docRef(c+'/'+(id||('r'+Date.now().toString(36)+Math.random().toString(36).slice(2,8))))},
    add:function(d){var r=self.doc();return r.set(d).then(function(){return r})},
    _docs:function(){var m=col(c);var ids=Object.keys(m).filter(function(id){return f.every(function(x){return m[id][x[0]]===x[1]})});
      if(ord)ids.sort(function(a,b){var x=m[a][ord[0]],y=m[b][ord[0]];return (x>y?1:x<y?-1:0)*(ord[1]==='desc'?-1:1)});if(lim)ids=ids.slice(0,lim);
      return ids.map(function(id){return docSnap(c,id)})},
    get:function(){return Promise.resolve({docs:self._docs(),metadata:{fromCache:false}})},
    onSnapshot:function(next){var l=function(){next({docs:self._docs(),metadata:{fromCache:false}})};listeners.push(l);setTimeout(l,0);return function(){listeners=listeners.filter(function(x){return x!==l})}}};return self}
  var db={collection:function(c){return query(c,[],null,null)},doc:docRef};

  function staffName(sid){var c=col('config').main;var s=c&&(c.staff||[]).find(function(x){return x.id===sid});return s?s.name:sid}
  var user={
    id:function(){return Promise.resolve(role.id)},
    me:function(){return Promise.resolve({id:role.id,name:role.admin?'Admin':staffName(role.staff)})},
    isOwner:function(){return Promise.resolve(role.admin)},
    canEdit:function(){return Promise.resolve(role.admin)},
    can:function(){return Promise.resolve(true)},
    webRole:function(){return {admin:role.admin,staff:role.staff,email:role.admin?'Admin':'Staff'}},
    profiles:function(ids){var o={};ids.forEach(function(id){o[id]={id:id,name:id==='admin'?'Admin':id.indexOf('a_')===0?staffName(id.slice(2)):''}});return Promise.resolve(o)},
    search:function(){return Promise.resolve([])},
    assignStaff:function(){return Promise.resolve()},approve:function(){return Promise.resolve()},reject:function(){return Promise.resolve()},
    nextNum:function(){return req('/api/nextnum',{method:'POST',body:'{}'}).then(function(j){return j.n})},
    hasPin:function(sid){return !!col('pins')[sid]},
    pinOf:function(sid){var p=col('pins')[sid];return p?p.pin:''},
    setPin:function(sid,pin){return pin?write({op:'set',col:'pins',id:sid,data:{pin:pin}}):write({op:'delete',col:'pins',id:sid})},
    signOut:signOut
  };
  var downloads={save:function(o){var b=new Blob([o.data],{type:'text/csv;charset=utf-8'});var a=document.createElement('a');a.href=URL.createObjectURL(b);a.download=o.filename||'export.csv';document.body.appendChild(a);a.click();setTimeout(function(){URL.revokeObjectURL(a.href);a.remove()},1000);return Promise.resolve()}};

  /* first full load, then start */
  sync().then(function(){
    if(dead)return;
    if(role.admin&&!col('config').main){/* first run: the app writes the default staff list */}
    if(!role.admin&&!location.hash)location.hash='dialer';
    resolveApi({user:user,db:db,downloads:downloads});tick();
  });
})();
