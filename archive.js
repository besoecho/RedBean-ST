import {activated,chatKey,clean,packet} from './core.js';

const text=value=>typeof value==='string'?value.trim():'';
const prose=value=>clean(text(value).replace(/<outline\b[^>]*>[\s\S]*?(?:<\/outline\s*>|$)/gi,''));
function members(c) {
    if (c.groupId==null || c.groupId==='') return [c.characters?.[c.characterId]].filter(Boolean);
    const group=c.groups?.find(g=>String(g.id)===String(c.groupId));
    return (group?.members||[]).map(avatar=>c.characters?.find(ch=>ch.avatar===avatar)).filter(Boolean);
}

// Only use books linked to this chat, character, persona or global selection.
// Avoid running a prompt build, macro engine or generation interceptors.
export function books(c,globals=[],lore=[]) {
    const names=new Set([c.chatMetadata?.world_info]);
    for (const ch of members(c)) {
        names.add(ch.data?.extensions?.world);
        const filename=ch.avatar?.replace(/\.[^/.]+$/,'');
        const extra=lore?.find(item=>item.name===filename)?.extraBooks;
        if (Array.isArray(extra)) for (const name of extra) names.add(name);
    }
    names.add(c.powerUserSettings?.persona_description_lorebook);
    for (const name of globals||[]) names.add(name);
    return [...names].filter(name=>text(name));
}

function profiles(c,avatar) {
    const result=[];
    function add(role,name,key,body) {
        if (!body) return;
        const label=role+' 人设'+(name?' · '+name:'');
        result.push({id:JSON.stringify(['profile',role,key||name,name]),kind:'world',label,text:'【'+label+'】\n'+body});
    }
    for (const ch of members(c)) {
        const desc=prose(ch.description||ch.data?.description);
        const personality=prose(ch.personality||ch.data?.personality);
        add('C',text(ch.name),ch.avatar,[...new Set([desc,personality].filter(Boolean))].join('\n\n'));
    }
    add('U',text(c.name1),avatar,prose(c.powerUserSettings?.persona_description));
    return result;
}

export function visibleHistory(chat) {
    const history=[];
    for (const [index,m] of chat.entries()) {
        if (!m || m.is_system || m.is_hidden || m.hidden) continue;
        const body=prose(m.mes);
        if (!body) continue;
        history.push({index,role:m.is_user?'user':'assistant',name:text(m.name).slice(0,100),text:body});
    }
    return history;
}

export async function archive(c,{globals,lore,avatar}={}) {
    const key=chatKey(c);
    if (!key) return null;
    const people=profiles(c,avatar);
    const names=books(c,globals,lore);
    const sets=await Promise.all(names.map(async world=>{
        try {
            const book=await c.loadWorldInfo(world);
            if (!book?.entries) return null;
            const entries=Object.entries(book.entries).filter(([,e])=>e && !e.disable)
                .map(([uid,e])=>({uid:e.uid??uid,world,comment:e.comment,content:prose(e.content)}));
            return activated(entries).map(n=>({...n,kind:'world'}));
        } catch { return null; }
    }));
    const notes=sets.flatMap(items=>items||[]);
    for (let i=c.chat.length-1;i>=0;i--) {
        const m=c.chat[i];
        if (!m || m.is_system || m.is_hidden || m.hidden) continue;
        const summary=prose(m.extra?.memory);
        if (summary) {
            notes.unshift({id:'memory',label:'酒馆内置总结',kind:'summary',text:summary});
            break;
        }
    }
    return {key,time:new Date().toISOString(),notes:[...people,...notes],people:people.length,
        failed:sets.filter(items=>!items).length,history:visibleHistory(c.chat)};
}

export function sameSelection(a,b,allowed) {
    if (!a || !b || a.key!==b.key || a.failed!==b.failed || a.history.length!==b.history.length) return false;
    if (!a.history.every((m,i)=>{
        const n=b.history[i];
        return m.index===n.index && m.role===n.role && m.name===n.name && m.text===n.text;
    })) return false;
    const selected=s=>s.notes.filter(n=>allowed.has(n.id)).map(n=>[n.id,n.text]);
    return JSON.stringify(selected(a))===JSON.stringify(selected(b));
}
export function archivePacket(shot,allowed,omitted) {
    const data=packet(shot,allowed,omitted);
    const last=data.messages.at(-1);
    if (last?.role==='user') last.latest=false;
    return data;
}

export function checkUpload(data,bytes) {
    if (!data.messages.length) return '请至少选择一条聊天楼层。';
    if (data.messages.length>10000 || data.notes.length>4096 || bytes>4194304)
        return '超出接收上限（4 MiB、10000 条消息或 4096 条资料）。未上传，可减少勾选或存到本机。';
    return '';
}
