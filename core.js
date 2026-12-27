// Only return source fields that were independently matched. Never serialize a prompt.
const str = v => typeof v === 'string' ? v.replace(/\r/g,'').trim() : '';
const norm = v => str(v).replace(/\s+/gu,' ');
export function clean(v) {
    return str(v).replace(/<(think|thinking|reasoning|cot|analysis)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,'')
        .replace(/<!--[\s\S]*?(?:-->|$)/g,'').trim();
}
export function chatKey(c) {
    const id = c.getCurrentChatId?.() ?? c.chatId;
    return id ? JSON.stringify([c.groupId ?? null,c.characterId ?? null,id]) : '';
}
function role(m) { return m.is_user ? 'user' : 'assistant'; }
function visible(m) {
    return m && !m.is_system && !m.extra?.isSmallSys && !m.extra?.tool_invocations?.length
        && m.extra?.type !== 'narrator' && !!str(m.mes);
}
function message(m, i, value) {
    return {index:i, role:role(m), name:str(m.name).slice(0,100), text:clean(value)};
}
// Only accept a regex-filtered variant when it removed text and added nothing.
function deletionOnly(a,b) {
    if (!b || b.length > a.length) return false;
    if (a === b) return true;
    let p = 0;
    for (const ch of b) {
        p = a.indexOf(ch,p);
        if (p < 0) return false;
        p += ch.length;
    }
    return true;
}
// Verify a date label against the original scene. Never accept arbitrary replacement text.
function dateOnlyVariant(raw,filtered) {
    if (!filtered.includes('[场景时间 ')) return false;
    const dated = str(raw).replace(/<scene>\s*(?:日期|时间|开始时间)[｜|：:]\s*([^<>\r\n]+)[\s\S]*?<\/scene>/gi,
        (_,date)=>'[场景时间 '+date.trim()+']');
    return dated!==str(raw) && deletionOnly(norm(dated),filtered);
}
export function candidates(chat, type, core = []) {
    const variants = new Map();
    for (const m of core) {
        if (!visible(m) || !str(m.original_mes)) continue;
        const orig = norm(m.original_mes), filtered = norm(m.mes);
        if (orig !== filtered && (deletionOnly(orig,filtered) || dateOnlyVariant(m.original_mes,filtered))) variants.set(role(m)+orig,str(m.mes));
    }
    const rows=[];
    for (let i=0;i<chat.length;i++) {
        const m=chat[i];
        if (!visible(m) || (i === chat.length-1 && ['swipe','continue'].includes(type))) continue;
        const raw=str(m.mes);
        const forms=[raw,variants.get(role(m)+norm(raw)),clean(raw)].filter(Boolean);
        rows.push({i,role:role(m),name:str(m.name),forms:[...new Set(forms)]});
    }
    return rows;
}
export function activated(entries) {
    if (!Array.isArray(entries)) return [];
    return entries.filter(e=>str(e?.content) && !e.disable).map(e=>({
        id:JSON.stringify([str(e.world),String(e.uid??''),str(e.comment)]),
        label:[str(e.world),str(e.comment)||'条目 '+String(e.uid??'')].filter(Boolean).join(' · '),
        text:str(e.content)
    }));
}
function textPart(msg) {
    return Array.isArray(msg?.content)
        ? msg.content.filter(x=>x?.type==='text').map(x=>str(x.text)).join('\n')
        : str(msg?.content);
}
export function match(c, rows, entries, request) {
    if (!Array.isArray(request)) return null;
    const parts=request.filter(m=>m && ['system','user','assistant'].includes(m.role) && !m.tool_calls)
        .map(m=>({role:m.role, text:norm(textPart(m))})).filter(m=>m.text);
    const lookup = new Map();
    parts.forEach(({role,text},i)=>{
        if (role==='system') return;
        const key=role+text;
        if (!lookup.has(key)) lookup.set(key,[]);
        lookup.get(key).push(i);
    });
    // Match backwards in prompt order, including repeated short replies only once per occurrence.
    const history=[];
    let before=parts.length;
    for (let j=rows.length-1;j>=0;j--) {
        const r=rows[j];
        let best=-1, value='';
        for (const form of r.forms) {
            for (const s of [form,r.name+': '+form]) {
                const hits=lookup.get(r.role+norm(s));
                if (!hits) continue;
                while (hits.length && hits.at(-1)>=before) hits.pop();
                if (hits.length && hits.at(-1)>best) { best=hits.at(-1); value=form; }
            }
        }
        if (best<0) continue;
        before=best;
        const m=message({is_user:r.role==='user',name:r.name},r.i,value);
        if (m.text) history.push(m);
    }
    const present = s => { const v=norm(s); return !!v && parts.some(m=>m.text.includes(v)); };
    const notes=[];
    for (const e of entries) {
        const text=clean(e.text);
        if (text && present(e.text) && !notes.some(n=>n.text===text)) notes.push({...e,text,kind:'world'});
    }
    // Use only the actual summary, never the extension's template or its generation instructions.
    const memory=c.extensionPrompts?.['1_memory']?.value;
    if (str(memory)) {
        const value=c.chat.slice().reverse().find(m=>str(m.extra?.memory) && norm(memory).includes(norm(m.extra.memory)))?.extra.memory;
        if (present(value) && clean(value) && !notes.some(n=>n.text===clean(value)))
            notes.push({kind:'summary',id:'memory',label:'酒馆内置总结',text:clean(value)});
    }
    return {history:history.reverse(),notes, unmatched:entries.filter(e=>!present(e.text)).length};
}
export function finish(c, pending, i) {
    const m=c.chat[i], data=pending?.matched;
    if (!data || pending.key!==chatKey(c) || i!==c.chat.length-1 || !visible(m) || m.is_user || !clean(m.mes) || str(m.mes)==='...') return null;
    const latest=message(m,i,m.mes);
    return {key:pending.key,time:new Date().toISOString(),notes:data.notes,unmatched:data.unmatched,
        history:data.history.filter(x=>x.index<i).concat(latest), swipe:m.swipe_id??0, lastRaw:m.mes};
}
export function valid(c, shot) {
    const last=c.chat.at(-1);
    return !!shot && shot.key===chatKey(c) && c.chat.length-1===shot.history.at(-1).index &&
        visible(last) && !last.is_user && (last.swipe_id??0)===shot.swipe && last.mes===shot.lastRaw;
}
export function packet(shot,allowed,omitted) {
    const notes=shot.notes.filter(n=>allowed.has(n.id)).map(n=>({kind:n.kind,text:n.text}));
    const messages=shot.history.filter(m=>!omitted.has(m.index)).map(m=>({
        role:m.role,name:m.name,text:m.text,latest:m===shot.history.at(-1)
    }));
    return {schema:'redbean.snapshot.v1',capturedAt:shot.time,notes,messages};
}
export function endpoint(input) {
    const url=new URL(input);
    if (url.protocol!=='https:' || url.username || url.password || url.search || url.hash || url.pathname!=='/')
        throw Error('请只填写 HTTPS 站点，例如 https://read.example.org');
    return url.origin+'/v1/snapshots';
}
