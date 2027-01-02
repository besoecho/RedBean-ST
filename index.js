import {chatKey,endpoint} from './core.js';
import {archive,archivePacket,sameSelection,checkUpload} from './archive.js?v=0.3.0';
import {isGenerating} from '/script.js';
import {world_info,selected_world_info} from '/scripts/world-info.js';
import {user_avatar} from '/scripts/personas.js';
import {makePanel} from './panel.js?v=0.3.0';
import {getCurrentUserHandle} from '/scripts/user.js';
import {chatScope,preferences,checkConnection,loadConnection,saveConnection,removeConnection} from './preferences.js';

const ctx=()=>globalThis.SillyTavern.getContext();
const {eventSource:bus,eventTypes:E}=ctx();
let epoch=0, reading=false, shot=null, allowed=new Set(), omitted=new Set(), quick=false;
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
for (const id of ['profileGroup','worldGroup','chatGroup']) {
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
        allowed=prefs.ids; quickId=prefs.quick.startsWith('archive:')?prefs.quick.slice(8):'';
    } catch { notify('无法读取本对话的勾选，请重新选择。','warning'); }
    quick=!!connectionId && quickId===connectionId;
}
function rememberChoices() {
    quickId=quick?connectionId:'';
    try { preferences(account,scope).write(allowed,quickId?'archive:'+quickId:''); return true; }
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
        b.onclick=()=>readCurrent(true);
        settings.prepend(b);
    }
}
function badge() {
    shortcut.title=quick?'一键分享给红豆':'分享给红豆 · 预览';
    shortcut.setAttribute('aria-label',shortcut.title);
    shortcut.style.opacity=reading?'0.55':'1';
    shortcut.style.boxShadow=quick?'inset 0 -2px #c76a6b':'none';
}
function clear(reset=false) {
    epoch++; shot=null; omitted.clear();
    if (reset) { allowed.clear(); quick=false; scope=quickId=''; }
    if (dialog.open) dialog.close();
    panel.purge(); badge();
}
if (E.APP_READY) bus.on(E.APP_READY,mount);
mount(); badge();
if (E.CHAT_CHANGED) bus.on(E.CHAT_CHANGED,()=>clear(true));
for (const event of ['MESSAGE_SENT','MESSAGE_SWIPED','MESSAGE_EDITED','MESSAGE_UPDATED','MESSAGE_DELETED',
    'MESSAGE_SWIPE_DELETED','MESSAGE_RECEIVED','PERSONA_CHANGED','GENERATION_STARTED']) {
    if (E[event]) bus.on(E[event],()=>{ if (shot || reading) clear(); });
}
const currentArchive=()=>archive(ctx(),{globals:selected_world_info,lore:world_info?.charLore,avatar:user_avatar});
function ready() {
    return !!shot && shot.key===chatKey(ctx()) && scope===chatScope(ctx()) && !isGenerating();
}
async function readCurrent(settings=false,trusted=false) {
    if (reading || sending || configuring || dialog.open) return;
    clear(); reading=true; badge();
    const ticket=epoch, key=chatKey(ctx());
    try {
        await connectionReady;
        if (ticket!==epoch || key!==chatKey(ctx())) return;
        restoreChoices();
        const next=!isGenerating() && key ? await currentArchive() : null;
        if (ticket!==epoch || key!==chatKey(ctx()) || scope!==chatScope(ctx())) return;
        shot=next;
        if (trusted && !settings && quick && ready() && token && shot.history.length && !shot.failed) {
            if (Array.from(allowed).every(id=>shot.notes.some(n=>n.id===id))) {
                await send(); return;
            }
        }
        openPanel(settings);
    } catch {
        notify('读取当前存档失败，请重新打开聊天后再试。','warning');
    } finally { reading=false; badge(); }
}
async function verify() {
    if (!ready()) return false;
    const snapshot=shot;
    let latest;
    try { latest=await currentArchive(); } catch {}
    if (snapshot===shot && ready() && sameSelection(snapshot,latest,allowed)) return true;
    if (snapshot===shot) clear();
    notify('聊天或勾选的资料有变动，已停止操作。请重新点 🫘 核对。','warning');
    return false;
}
function body() { return archivePacket(shot,allowed,omitted); }
function update() {
    if (!shot) return;
    const total=shot.history.length-omitted.size;
    const people=shot.notes.slice(0,shot.people).filter(n=>allowed.has(n.id)).length;
    const notes=shot.notes.slice(shot.people).filter(n=>allowed.has(n.id)).length;
    el('count').textContent=total+' 条剧情 · '+notes+' 条前情 · '+people+' 份人设';
    el('profileCount').textContent='已选 '+people+' / '+shot.people;
    el('noteCount').textContent='已选 '+notes+' / '+(shot.notes.length-shot.people);
    el('chatCount').textContent='已选 '+total+' / '+shot.history.length;
    el('share').disabled=el('save').disabled=sending || configuring || !total || !ready();
    el('quick').disabled=configuring || !!omitted.size || !total || !!shot.failed;
    if (omitted.size || !total) {
        if (quick) { quick=false; rememberChoices(); }
        el('quick').checked=false; badge();
    }
}
function renderGroup(id,more=false) {
    const group={profileGroup:'profiles',worldGroup:'notes',chatGroup:'history'}[id];
    const start=el(group).childElementCount;
    if (start && !more) return;
    const rows=group==='history'?shot.history:group==='profiles'?shot.notes.slice(0,shot.people):shot.notes.slice(shot.people);
    const end=Math.min(rows.length,start+50);
    for (let i=start;i<end;i++) {
        if (group==='history') {
            const m=rows[rows.length-i-1];
            panel.row(group,(i===0?'最新 · ':'')+(m.name||m.role)+'  #'+m.index,m.text,!omitted.has(m.index),on=>{
                if (on) omitted.delete(m.index); else omitted.add(m.index);
                update();
            });
        } else {
            const n=rows[i];
            panel.row(group,n.label,n.text,allowed.has(n.id),on=>{
                if (on) allowed.add(n.id); else allowed.delete(n.id);
                quick=false; el('quick').checked=false; rememberChoices(); badge(); update();
            });
        }
    }
    const button=el(group+'More');
    button.hidden=end>=rows.length;
    button.textContent='再看 '+Math.min(50,rows.length-end)+' 条 · 剩余 '+(rows.length-end);
    button.onclick=()=>{ if (ready()) renderGroup(id,true); };
}
function selectHistory(all) {
    if (!ready()) return;
    omitted=all?new Set():new Set(shot.history.map(m=>m.index));
    el('history').replaceChildren();
    renderGroup('chatGroup'); update();
}
el('all').onclick=()=>selectHistory(true);
el('none').onclick=()=>selectHistory(false);
function openPanel(settings=false) {
    if (dialog.open) return;

    const ok=ready();
    panel.purge();
    el('site').value=savedSite;
    el('token').value='';
    connectionLabel();
    if (loadWarning) message(loadWarning);
    el('quick').checked=quick;
    el('settings').open=settings;
    el('share').disabled=el('save').disabled=el('quick').disabled=true;
    el('count').textContent=isGenerating()?'正在生成，请等本次结束':'请先打开一份聊天存档';
    el('empty').hidden=ok;
    el('content').hidden=!ok;
    if (ok) {
        el('time').textContent=new Date(shot.time).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})+' · 当前存档';
        for (const id of ['profileGroup','worldGroup','chatGroup']) if (el(id).open) renderGroup(id);
        el('ninfo').textContent=shot.notes.length>shot.people?'仅分享勾选项，按本存档记住选择。':'未找到已启用的世界书条目或内置总结。';
        el('pinfo').textContent=shot.people?'C 为角色描述和性格，U 为当前用户人设。只发勾选项。':'当前没有可选的角色或用户人设。';
        el('hinfo').textContent=shot.history.length?'全存档未隐藏的文字楼层默认全选。最新在前，分享时按时间正序。':'当前存档没有可分享的文字楼层。';
        if (shot.failed) message(shot.failed+' 本世界书读取失败，未包含在分享中。');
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
    if (!ready()) el('quick').disabled=true;
}
async function configure(share) {
    if (configuring || sending || (share && !ready())) return;
    const snapshot=shot;
    const requestedQuick=el('quick').checked && !el('quick').disabled;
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
        if (share && !(await verify())) return;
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
    if (share && snapshot===shot && dialog.open) await send();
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
el('save').onclick=async()=>{
    if (!ready() || sending || configuring || !body().messages.length) return;
    busy(true);
    try { if (!(await verify())) return; } finally { busy(false); }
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
    const selection=body();
    const data=JSON.stringify(selection);
    const problem=checkUpload(selection,new TextEncoder().encode(data).length);
    if (problem) { openPanel(); message(problem); return; }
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
        notify('服务器已收到所选剧情。','success');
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
    const trusted=ev instanceof Event && ev.isTrusted && ev.type==='click' && !!ev.currentTarget;
    await readCurrent(false,trusted);
}
shortcut.onclick=activate;
dialog.addEventListener('close',()=>{if (!dialog.open) panel.purge();});
