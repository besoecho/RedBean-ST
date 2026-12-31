import test from 'node:test';
import assert from 'node:assert/strict';
import {chatScope,preferences,checkConnection,seal,unseal} from './preferences.js';
import {activated,packet} from './core.js';

function memory() {
    const map=new Map();
    return {getItem:k=>map.get(k), setItem:(k,v)=>map.set(k,v), removeItem:k=>map.delete(k),map};
}

const c={chatId:'one',characterId:0,characters:[{avatar:'a.png'},{avatar:'b.png'}]};
test('按账号和存档区分，角色排序不影响恢复，群聊独立',()=>{
    const db=memory();
    const prefs=(chat,user='test')=>preferences(user,chatScope(chat),db);
    prefs(c).write(new Set(['memory']),'connection1');
    assert.deepEqual(prefs({...c,characterId:1,characters:c.characters.slice().reverse()}).read(),
        {ids:new Set(['memory']),quick:'connection1'});
    for (const other of [prefs(c,'user2'),prefs({...c,chatId:'two'}),prefs({...c,characterId:1}),prefs({...c,groupId:0})])
        assert.deepEqual(other.read(),{ids:new Set(),quick:''});
    assert.throws(()=>prefs({}).write(new Set(['memory'])));
});

test('已选条目只发送本轮正文，未匹配则跳过，取消勾选也会保留',()=>{
    const db=memory();
    const prefs=()=>preferences('test',chatScope(c),db);
    const note={world:'a',uid:0,comment:'A',content:'old-body'};
    const [old]=activated([note]);
    prefs().write(new Set([old.id]));
    assert.ok(!JSON.stringify([...db.map]).includes(note.content));
    const get=entries=>packet({history:[],notes:activated(entries)},prefs().read().ids,new Set()).notes.map(n=>n.text);
    assert.deepEqual(get([]),[]);
    const list=[{...note,uid:1},{...note,world:'b'},{...note,content:'updated-body'}];
    assert.deepEqual(get(list),['updated-body']);
    prefs().write(new Set());
    assert.deepEqual(get(list),[]);
    assert.equal(db.map.size,0);
});

test('连接可在结构化克隆后恢复，只供对应站点和账号使用',async()=>{
    const url='https://example.org', value='fixture-only';
    const record=structuredClone(await seal('test',url,value));
    assert.equal(record.key.extractable,false);
    assert.equal(record.token,undefined);
    assert.deepEqual(await unseal('test',record),{site:url,token:value,id:record.id});
    await assert.rejects(unseal('other',record));
    await assert.rejects(unseal('test',{...record,site:'https://example.com'}));
});
test('限制上传地址和密钥格式',()=>{
    for (const url of ['http://example.org','https://example.org/mcp','https://user@example.org'])
        assert.throws(()=>checkConnection(url,'test'));
    assert.throws(()=>checkConnection('https://example.org',''));
});
