import test from 'node:test';
import assert from 'node:assert/strict';
import {archive,archivePacket,checkUpload,sameSelection,books} from './archive.js';
function fixture() {
    return {chatId:'1',characterId:0,name1:'U1',powerUserSettings:{persona_description:'USER DESC',persona_description_lorebook:'user'},
        chatMetadata:{world_info:'chat',system_prompt:'SECRET'},characters:[{name:'C1',avatar:'test.png',description:'DESC',personality:'TRAIT',data:{extensions:{world:'char',depth_prompt:{prompt:'SECRET'}},system_prompt:'SECRET',post_history_instructions:'SECRET'}}],
        chat:[{mes:'a',swipes:['a','SECRET'],extra:{memory:'MEM',reasoning:'SECRET'}},{is_system:true,mes:'SECRET'},
            {mes:'<think>SECRET</think>b',extra:{type:'narrator'}},{is_user:true,mes:'c',name:'U1'}],
        loadWorldInfo:async world=>({entries:{0:{uid:0,content:world+'-body'},1:{uid:1,disable:true,content:'SECRET'}}})};
}
test('打开存档即可取全量可见楼层，最后一条可以是用户，允许旁白',async()=>{
    const s=await archive(fixture());
    const p=archivePacket(s,new Set(),new Set());
    assert.deepEqual(p.messages.map(m=>m.text),['a','b','c']);
    assert.deepEqual(p.notes,[]);
    assert.equal(p.messages.some(m=>m.latest),false);
    assert.doesNotMatch(JSON.stringify(p),/SECRET/);
});
test('关联世界书去重，C U 分开选择，不取预设、指令和其他候选',async()=>{
    const c=fixture();
    assert.deepEqual(books(c,['global','chat'],[{name:'test',extraBooks:['aux']}]),['chat','char','aux','user','global']);
    const s=await archive(c,{avatar:'U.png'});
    const allowed=new Set([s.notes[0].id,'memory',JSON.stringify(['chat','0',''])]);
    const p=archivePacket(s,allowed,new Set([0]));
    assert.deepEqual(p.notes.map(n=>n.text),['【C 人设 · C1】\nDESC\n\nTRAIT','MEM','chat-body']);
    assert.doesNotMatch(JSON.stringify(p),/SECRET|USER DESC/);
    assert.equal(archivePacket(s,new Set([s.notes[1].id]),new Set()).notes[0].text,'【U 人设 · U1】\nUSER DESC');
    assert.doesNotMatch(JSON.stringify(s.notes),/SECRET/);
});
test('切换存档、编辑、隐藏和更换人设会让旧预览失效',async()=>{
    for (const change of [c=>c.chatId='B',c=>c.chat[0].mes='edited',c=>c.chat[0].is_system=true,c=>c.name1='U2']) {
        const c=fixture(),a=await archive(c);
        change(c);
        assert.equal(sameSelection(a,await archive(c),new Set(a.notes.map(n=>n.id))),false);
    }
});
test('5000 层不截断，超限拒绝上传，本地导出保留全部',async()=>{
    const c=fixture(); c.chat=Array.from({length:5000},(_,i)=>({mes:String(i),is_user:i%2===0}));
    const s=await archive(c),p=archivePacket(s,new Set(),new Set());
    assert.equal(p.messages.length,5000);assert.equal(p.messages[4999].latest,true);
    assert.equal(checkUpload(p,4194304),'');assert.match(checkUpload(p,4194305),/上限/);
});
test('群聊只显示群成员的角色资料，世界书加载失败不丢剧情',async()=>{
    const c=fixture(); c.groupId=1;c.groups=[{id:'1',members:['b.png']}];
    c.characters.push({avatar:'b.png',name:'B',description:'B-body'});
    c.loadWorldInfo=async()=>{throw Error()};
    const s=await archive(c);
    assert.equal(s.people,2);assert.equal(s.notes[0].label,'C 人设 · B');
    assert.equal(s.failed,2);assert.equal(s.history.length,3);
});
