import {chatKey, activated, candidates, match, finish, valid, packet, endpoint} from './core.js';
import {makePanel} from './panel.js';

const ctx=()=>globalThis.SillyTavern.getContext();
const {eventSource:bus,eventTypes:E}=ctx();
let pending=null, shot=null, allowed=new Set(), omitted=new Set(), quick=false;
let savedSite='', token='', sending=false;
const panel=makePanel();
const {dialog,el}=panel;
const notify=(msg,kind='info')=>globalThis.toastr?.[kind]?.(msg,'红豆追剧');
const shortcut=document.createElement('button');
shortcut.id='redbean-open';
shortcut.type='button';
shortcut.textContent='🫘';
shortcut.style.cssText='display:inline-flex;align-items:center;justify-content:center;align-self:center;padding:0;width:var(--bottomFormBlockSize,36px);height:var(--bottomFormBlockSize,36px);border:none;background:transparent;cursor:pointer;font-size:21px;line-height:1;touch-action:manipulation;';
function mount() {
    (document.querySelector('#leftSendForm')||document.querySelector('#rightSendForm'))?.append(shortcut);
    const settings=document.querySelector('#extensions_settings');
    if (settings && !document.querySelector('#redbean-settings')) {
        const b=document.createElement('button');
        b.id='redbean-settings'; b.type='button'; b.className='menu_button';
        b.style.cssText='width:100%;min-height:40px;';
        b.textContent='🫘 红豆追剧 · 预览与设置';
        b.onclick=()=>openPanel(true);
        settings.prepend(b);
    }
}
function badge() {
    shortcut.title=quick?'一键分享给红豆':'分享给红豆 · 预览';
    shortcut.setAttribute('aria-label',shortcut.title);
    shortcut.style.opacity=shot?'1':'0.65';
    shortcut.style.boxShadow=shot?'inset 0 -2px '+(quick?'#c76a6b':'#78b7ad'):'none';
}
function clear(reset=false) {
    shot=null; omitted.clear();
    if (reset) { pending=null; allowed.clear(); quick=false; }
    if (dialog.open) dialog.close();
    panel.purge(); badge();
}
function listen(name,fn) {
    if (!E[name]) return;
    (bus.makeLast||bus.on).call(bus,E[name],(...args)=>{
        try { fn(...args); } catch { clear(true); console.warn('[红豆追剧] 本轮无法核对，已停止采集。'); }
    });
}
listen('APP_READY',mount);
mount(); badge();
listen('CHAT_CHANGED',()=>clear(true));
listen('GENERATION_STARTED',(type,options,dry)=>{
    if (dry || type==='quiet' || type==='impersonate') return;
    clear(); pending=null;
    const key=chatKey(ctx());
    if (key) pending={key,type,entries:[],rows:null,matched:null};
});
const current=()=>pending && pending.key===chatKey(ctx());
globalThis.redbeanReadTurnV1=(chat,_size,_abort,type)=>{
    if (!current() || pending.type!==type) return;
    pending.rows=candidates(ctx().chat,type,chat);
};
listen('WORLD_INFO_ACTIVATED',entries=>{
    if (current() && !pending.matched) pending.entries=activated(entries);
});
function capture(messages) {
    if (!current() || !Array.isArray(messages)) return;
    const c=ctx();
    pending.rows??=candidates(c.chat,pending.type);
    pending.matched=match(c,pending.rows,pending.entries,messages);
}
listen('GENERATE_AFTER_DATA',(data,dry)=>{ if (!dry) capture(data?.prompt); });
listen('CHAT_COMPLETION_SETTINGS_READY',data=>{
    if (!current() || (data?.type && ['quiet','impersonate'].includes(data.type))) return;
    if (Array.isArray(data?.messages)) capture(data.messages);
});
listen('MESSAGE_RECEIVED',(id,type)=>{
    if (['quiet','impersonate','first_message'].includes(type) || !current()) return;
    const next=finish(ctx(),pending,Number(id));
    if (!next) return;
    pending=null; clear(); shot=next; badge();
});
listen('GENERATION_STOPPED',()=>{pending=null;clear();});
for (const event of ['MESSAGE_SENT','MESSAGE_SWIPED','MESSAGE_EDITED','MESSAGE_UPDATED','MESSAGE_DELETED','MESSAGE_SWIPE_DELETED']) {
    listen(event,()=>{ if (shot) clear(); });
}
function ready() {
    return valid(ctx(),shot) && !ctx().isGenerating?.();
}
function body() { return packet(shot,allowed,omitted); }
function update() {
    if (!shot) return;
    const data=body();
    el('count').textContent=data.messages.length+' 条剧情  ·  '+data.notes.length+' 条前情';
    el('share').disabled=el('save').disabled=sending || !data.messages.length;
    el('quick').disabled=omitted.size>0 || !data.messages.length;
    if (el('quick').disabled) { quick=false; el('quick').checked=false; badge(); }
}
function openPanel(settings=false) {
    if (dialog.open) return;
    if (!valid(ctx(),shot)) clear();
    const ok=ready();
    panel.purge();
    el('site').value=savedSite;
    el('token').value=token;
    el('quick').checked=quick;
    el('settings').open=settings;
    el('share').disabled=el('save').disabled=el('quick').disabled=true;
    el('count').textContent=ctx().isGenerating?.()?'等这一轮写完再来':'还没有可核对的剧情';
    el('empty').hidden=ok;
    el('content').hidden=!ok;
    if (ok) {
        el('time').textContent=new Date(shot.time).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})+' · 已收到回复';
        for (const n of shot.notes) {
            panel.row('notes',n.label,n.text,allowed.has(n.id),on=>{
                if (on) allowed.add(n.id); else allowed.delete(n.id);
                quick=false; el('quick').checked=false; badge(); update();
            });
        }
        el('ninfo').textContent=(shot.notes.length?'只带勾选的条目，选择在当前对话内有效。':'没有核对到世界书或内置总结。')+
            (shot.unmatched?' 另有 '+shot.unmatched+' 条无法核对，已跳过。':'');
        for (const m of [...shot.history].reverse()) {
            panel.row('history',(m===shot.history.at(-1)?'最新回复 · ':'')+(m.name||m.role)+'  #'+m.index,m.text,!omitted.has(m.index),on=>{
                if (on) omitted.delete(m.index); else omitted.add(m.index);
                update();
            });
        }
        el('hinfo').textContent=shot.history.length===1?'仅核对到最新回复，未匹配到之前的楼层。':'最新回复在前，分享时按故事发生顺序排列。';
        update();
    }
    dialog.showModal(); el('main').scrollTop=0;
}
function message(s) {el('status').textContent=s;}
function configure() {
    let url;
    try { url=endpoint(el('site').value.trim()); }
    catch { throw Error('请填写 HTTPS 站点，不带路径、参数或账号。'); }
    const value=el('token').value.trim();
    if (!/^[\x21-\x7e]{1,1024}$/.test(value)) throw Error('请填写有效的上传密钥。');
    const site=new URL(url).origin;
    if (savedSite && savedSite!==site && token && value===token) throw Error('更换了站点，请改用新站点的上传密钥。');
    savedSite=site; token=value;
    quick=!!(ready() && el('quick').checked && !omitted.size);
    badge();
}
function forget() {
    token=savedSite=el('token').value=el('site').value='';
    quick=el('quick').checked=false; badge(); message('连接信息已清除。');
}
el('forget').onclick=forget;
el('apply').onclick=()=>{
    try { configure(); message('已记在本页，刷新后失效。'); el('settings').open=false; }
    catch(e) { message(e.message); }
};
el('site').oninput=()=>{if (token && el('site').value.trim()!==savedSite) el('token').value='';};
for (const key of ['site','token','quick']) el(key).addEventListener('input',()=>{ quick=false; badge(); });
el('save').onclick=()=>{
    if (!ready() || !body().messages.length) return;
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([JSON.stringify(body(),null,2)],{type:'application/json'}));
    a.download='redbean-'+Date.now()+'.json'; a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    message('已请求保存到本机，没有上传。');
};
async function send() {
    if (!ready() || sending || !body().messages.length) return;
    const snapshot=shot;
    const url=endpoint(savedSite);
    const data=JSON.stringify(body());
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),20000);
    sending=true;
    if (dialog.open) { update(); message('正在发送到 '+new URL(url).host+'…'); }
    try {
        const res=await fetch(url,{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',
            headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:data,signal:controller.signal});
        if (!res.ok) throw Error('HTTP '+res.status);
        const receipt=await res.json();
        if (receipt?.ok!==true) throw Error('receipt');
        if (shot===snapshot && dialog.open) dialog.close();
        notify('服务器已收到这一轮剧情。','success');
    } catch (e) {
        const info=/^HTTP \d+$/.test(e.message)?e.message:'未取得有效回执，请检查网址、网络和跨域设置';
        quick=false; badge();
        if (shot===snapshot && ready()) {
            openPanel(true); el('quick').checked=false; el('settings').open=true;
            message('未确认上传成功。'+info+'。');
        } else notify('上传结果未确认。'+info,'warning');
    } finally {
        clearTimeout(timer); sending=false;
        if (dialog.open && ready()) update();
    }
}
el('share').onclick=()=>{
    try { configure(); }
    catch(e) { el('settings').open=true; el('settings').scrollIntoView({block:'start'}); message(e.message); return; }
    send();
};
shortcut.onclick=ev=>{
    if (!ev.isTrusted || sending) return;
    if (quick && ready() && token && !omitted.size && shot.history.length>1) send();
    else openPanel();
};
dialog.addEventListener('close',()=>{if (!dialog.open) panel.purge();});
