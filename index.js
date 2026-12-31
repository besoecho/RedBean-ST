import {chatKey, activated, candidates, match, finish, valid, packet, endpoint} from './core.js';
import {makePanel} from './panel.js?v=0.2.0';
import {getCurrentUserHandle} from '/scripts/user.js';
import {chatScope,preferences,checkConnection,loadConnection,saveConnection,removeConnection} from './preferences.js';

const ctx=()=>globalThis.SillyTavern.getContext();
const {eventSource:bus,eventTypes:E}=ctx();
let pending=null, shot=null, allowed=new Set(), omitted=new Set(), quick=false;
const account=getCurrentUserHandle();
let savedSite='', token='', connectionId='', sending=false, configuring=false;
let scope='', quickId='', loadWarning='';
const connectionReady=loadConnection(account).then(value=>{
    if (value) {
        ({site:savedSite,token,id:connectionId}=value);
        quick=quickId===connectionId; badge();
    }
}).catch(()=>{ loadWarning='无法读取已存连接，请检查浏览器存储权限或重新保存。'; });
const panel=makePanel();
const {dialog,el}=panel;
const notify=(msg,kind='info')=>globalThis.toastr?.[kind]?.(msg,'红豆追剧');
const shortcut=document.createElement('button');
shortcut.id='redbean-open';
shortcut.type='button';
shortcut.textContent='🫘';
shortcut.style.cssText='display:inline-flex;align-items:center;justify-content:center;align-self:center;padding:0;width:var(--bottomFormBlockSize,36px);height:var(--bottomFormBlockSize,36px);border:none;background:transparent;cursor:pointer;font-size:21px;line-height:1;touch-action:manipulation;';
const foldKey='redbean.folds.v1:'+account;
for (const id of ['worldGroup','chatGroup']) {
    const group=el(id);
    try { group.open=localStorage.getItem(foldKey+':'+id)==='open'; } catch {}
    group.ontoggle=()=>{
        if (group.open && dialog.open && ready()) renderGroup(id);
        try { localStorage.setItem(foldKey+':'+id,group.open?'open':'closed'); } catch {}
    };
}
function restoreChoices() {
    const next=chatScope(ctx());
    if (next===scope) return;
    scope=next; allowed=new Set(); quickId=''; quick=false;
    try {
        const prefs=preferences(account,scope).read();
        allowed=prefs.ids; quickId=prefs.quick;
    } catch { notify('无法读取本对话的勾选，请重新选择。','warning'); }
    quick=!!connectionId && quickId===connectionId;
}
function rememberChoices() {
    quickId=quick?connectionId:'';
    try { preferences(account,scope).write(allowed,quickId); return true; }
    catch {
        notify('未能保存本对话偏好，请检查浏览器存储空间。','warning');
        return false;
    }
}
function connectionLabel() {
    el('connection').textContent=connectionId?'已保存':token?'仅本页':'未设置';
    el('token').placeholder=token?'已配置 · 留空沿用':'仅用于发送剧情';
}
function mountWand() {
    const menu=document.querySelector('#extensionsMenu');
    if (!menu || menu.querySelector('#redbean-wand')) return;
    const button=document.createElement('div');
    button.id='redbean-wand';
    button.className='list-group-item flex-container flexGap5 interactable';
    button.setAttribute('role','button');
    button.tabIndex=0;
    const icon=document.createElement('i');
    icon.className='fa-solid fa-clapperboard extensionsMenuExtensionButton';
    icon.setAttribute('aria-hidden','true');
    const label=document.createElement('span');
    label.textContent='红豆追剧';
    button.append(icon,label);
    button.onclick=activate;
    button.jellyfishActivate=activate;
    button.onkeydown=ev=>{
        if (ev.key!=='Enter' && ev.key!==' ') return;
        ev.preventDefault();
        if (!ev.repeat) button.click();
    };
    menu.append(button);
}
function mount() {
    mountWand();
    (document.querySelector('#leftSendForm')||document.querySelector('#rightSendForm'))?.append(shortcut);
    const settings=document.querySelector('#extensions_settings');
    if (settings && !document.querySelector('#redbean-settings')) {
        const b=document.createElement('button');
        b.id='redbean-settings'; b.type='button'; b.className='menu_button';
        b.style.cssText='width:100%;min-height:40px;';
        b.textContent='🫘 红豆追剧 · 预览与设置';
        b.onclick=async()=>{ await connectionReady; if (!configuring) openPanel(true); };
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
    if (reset) { pending=null; allowed.clear(); quick=false; scope=quickId=''; }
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
    pending=null; clear(); shot=next; restoreChoices(); badge();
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
    el('noteCount').textContent='已选 '+data.notes.length+' / '+shot.notes.length;
    el('chatCount').textContent='已选 '+data.messages.length+' / '+shot.history.length;
    el('share').disabled=el('save').disabled=sending || configuring || !data.messages.length;
    el('quick').disabled=omitted.size>0 || !data.messages.length;
    if (el('quick').disabled) {
        if (quick) { quick=false; rememberChoices(); }
        el('quick').checked=false; badge();
    }
}
function renderGroup(id) {
    if (id==='worldGroup' && !el('notes').childElementCount) {
        for (const n of shot.notes) {
            panel.row('notes',n.label,n.text,allowed.has(n.id),on=>{
                if (on) allowed.add(n.id); else allowed.delete(n.id);
                quick=false; el('quick').checked=false; rememberChoices(); badge(); update();
            });
        }
    }
    if (id==='chatGroup' && !el('history').childElementCount) {
        for (const m of [...shot.history].reverse()) {
            panel.row('history',(m===shot.history.at(-1)?'最新回复 · ':'')+(m.name||m.role)+'  #'+m.index,m.text,!omitted.has(m.index),on=>{
                if (on) omitted.delete(m.index); else omitted.add(m.index);
                update();
            });
        }
    }
}
function openPanel(settings=false) {
    if (dialog.open) return;
    if (!valid(ctx(),shot)) clear();
    const ok=ready();
    panel.purge();
    el('site').value=savedSite;
    el('token').value='';
    connectionLabel();
    if (loadWarning) message(loadWarning);
    el('quick').checked=quick;
    el('settings').open=settings;
    el('share').disabled=el('save').disabled=el('quick').disabled=true;
    el('count').textContent=ctx().isGenerating?.()?'等这一轮写完再来':'还没有可核对的剧情';
    el('empty').hidden=ok;
    el('content').hidden=!ok;
    if (ok) {
        el('time').textContent=new Date(shot.time).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})+' · 已收到回复';
        for (const id of ['worldGroup','chatGroup']) if (el(id).open) renderGroup(id);
        el('ninfo').textContent=(shot.notes.length?'自动记住本对话的勾选。只分享本轮匹配到的条目。':'没有核对到世界书或内置总结。')+
            (shot.unmatched?' 另有 '+shot.unmatched+' 条无法核对，已跳过。':'');
        el('hinfo').textContent=shot.history.length===1?'仅核对到最新回复，未匹配到之前的楼层。':'最新回复在前，分享时按故事发生顺序排列。';
        update();
    }
    dialog.showModal(); el('main').scrollTop=0;
}
function message(s) {el('status').textContent=s;}
function busy(on) {
    configuring=on;
    for (const id of ['apply','forget','site','token']) el(id).disabled=on;
    el('content').inert=on;
    if (dialog.open) update();
    el('quick').disabled=on || !ready() || !!omitted.size;
}
async function configure(share) {
    if (configuring || sending) return;
    const snapshot=shot;
    const requestedQuick=el('quick').checked;
    const input=el('site').value.trim();
    const value=el('token').value.trim() || (input===savedSite?token:'');
    let site;
    try {
        site=checkConnection(input,value).site;
        if (savedSite && savedSite!==site && token && value===token) throw Error('更换站点时，请使用该站点的上传密钥。');
    } catch(e) {
        el('settings').open=true; el('main').scrollTop=0; message(e.message); return;
    }
    busy(true);
    try {
        if (!connectionId || site!==savedSite || token!==value) {
            try {
                connectionId=await saveConnection(account,site,value);
                loadWarning='';
            } catch {
                if (!share) {
                    message('保存失败。请用 localhost 或 HTTPS 访问酒馆，并允许浏览器使用本机存储。');
                    return;
                }
                connectionId='';
                loadWarning='本次连接未保存。请用 localhost 或 HTTPS 访问酒馆，并允许本机存储。';
                notify(loadWarning,'warning');
            }
        }
        savedSite=site; token=value;
        el('token').value=''; el('site').value=site;
        connectionLabel();
        if (snapshot!==shot || !dialog.open) { quick=false; badge(); return; }
        quick=!!(connectionId && ready() && requestedQuick && !omitted.size);
        el('quick').checked=quick;
        const ok=!ready() || rememberChoices();
        badge();
        message(!connectionId?loadWarning:ok?'设置已保存，重启酒馆后仍有效。':'连接已保存，本对话偏好未保存。');
        el('settings').open=false;
    } finally { busy(false); }
    if (share && snapshot===shot && dialog.open) send();
}
async function forget() {
    if (configuring || sending) return;
    busy(true);
    try {
        await removeConnection(account);
        token=savedSite=connectionId=loadWarning=el('token').value=el('site').value='';
        quick=el('quick').checked=false;
        if (scope) rememberChoices();
        connectionLabel(); badge(); message('本机连接信息已清除。');
    } catch { message('清除失败，请检查浏览器的存储权限。'); }
    finally { busy(false); }
}
el('forget').onclick=forget;
el('apply').onclick=()=>configure(false);
el('site').oninput=()=>{
    const changed=el('site').value.trim()!==savedSite;
    if (changed && token) el('quick').checked=false;
    el('token').placeholder=token && !changed?'已配置 · 留空沿用':'请填写上传密钥';
};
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
        if (shot===snapshot && ready()) {
            quick=false; rememberChoices(); badge();
            openPanel(true); el('quick').checked=false; el('settings').open=true;
            message('未确认上传成功。'+info+'。');
        } else notify('上传结果未确认。'+info,'warning');
    } finally {
        clearTimeout(timer); sending=false;
        if (dialog.open && ready()) update();
    }
}
el('share').onclick=()=>configure(true);
async function activate(ev) {
    if (sending || configuring || dialog.open) return;
    const trusted=ev instanceof Event && ev.isTrusted && ev.type==='click' && !!ev.currentTarget;
    await connectionReady;
    if (sending || configuring || dialog.open) return;
    // Older shortcut bars synthesize clicks. Only a real user click may quick-share.
    if (trusted && quick && ready() && token && !omitted.size && shot.history.length>1) send();
    else openPanel();
}
shortcut.onclick=activate;
dialog.addEventListener('close',()=>{if (!dialog.open) panel.purge();});
