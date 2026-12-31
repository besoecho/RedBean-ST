import {endpoint} from './core.js';

// Character indexes can change when the list is reordered. Prefer the saved avatar filename.
export function chatScope(c) {
    const chat=c.getCurrentChatId?.() ?? c.chatId;
    if (!chat) return '';
    if (c.groupId!=null && c.groupId!=='') return JSON.stringify(['group',c.groupId,chat]);
    const avatar=c.characters?.[c.characterId]?.avatar;
    return JSON.stringify(['character',avatar || c.characterId,chat]);
}

export function preferences(account, scope, storage=globalThis.localStorage) {
    const key='redbean.st.v1:'+JSON.stringify([account,scope]);
    return {
        read() {
            const data=JSON.parse(storage.getItem(key) || '{}');
            return {
                ids:new Set(Array.isArray(data?.ids)?data.ids.filter(v=>typeof v==='string'):[]),
                quick:typeof data?.quick==='string'?data.quick:'',
            };
        },
        write(ids,quick='') {
            if (!scope) throw Error('没有可用的对话');
            if (!ids.size && !quick) storage.removeItem(key);
            else storage.setItem(key,JSON.stringify({ids:[...ids],quick}));
        },
    };
}

export function checkConnection(site,token) {
    let origin;
    try { origin=new URL(endpoint(site.trim())).origin; }
    catch { throw Error('请填写 HTTPS 站点，不带路径、参数或账号。'); }
    if (typeof token!=='string' || !/^[\x21-\x7e]{1,1024}$/.test(token)) throw Error('请填写有效的上传密钥。');
    return {site:origin,token};
}

// Keep the connection out of chat files, exported settings and localStorage.
// A non-extractable browser key prevents plaintext storage, not access by same-origin scripts.
const encode=s=>new TextEncoder().encode(s);
export async function seal(account,site,token) {
    const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const id=Array.from(iv,x=>x.toString(16).padStart(2,'0')).join('');
    const additionalData=encode(JSON.stringify([account,site,id]));
    const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData},key,encode(token));
    return {site,id,key,iv,data};
}

export async function unseal(account,{site,id,key,iv,data}) {
    const additionalData=encode(JSON.stringify([account,site,id]));
    const decoded=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData},key,data);
    return {...checkConnection(site,new TextDecoder().decode(decoded)),id};
}

function record(account,action,value) {
    return new Promise((resolve,reject)=>{
        const open=indexedDB.open('redbean.st.connections',1);
        open.onupgradeneeded=()=>open.result.createObjectStore('connections');
        open.onerror=()=>reject(open.error);
        open.onsuccess=()=>{
            const db=open.result;
            try {
                const tx=db.transaction('connections',action==='get'?'readonly':'readwrite');
                const table=tx.objectStore('connections');
                const req=action==='put'?table.put(value,account):table[action](account);
                tx.oncomplete=()=>resolve(req.result);
                tx.onabort=()=>reject(tx.error);
            } catch(e) { reject(e); }
            finally { db.close(); }
        };
    });
}

export async function loadConnection(account) {
    const value=await record(account,'get');
    return value ? unseal(account,value) : null;
}
export async function saveConnection(account,site,token) {
    const value=await seal(account,site,token);
    await record(account,'put',value);
    return value.id;
}
export const removeConnection=account=>record(account,'delete');
