import test from 'node:test';
import assert from 'node:assert/strict';
import {activated,candidates,chatKey,match,finish,valid,packet,endpoint,clean} from './core.js';
const raw=()=>({chatId:'A',characterId:0,chat:[
    {mes:'OUTSIDE',name:'char'},
    {mes:'HIDDEN',is_system:true},
    {is_user:true,name:'User',mes:'TEST_INPUT',extra:{memory:'TEST_OUTPUT',files:['SECRET']}},
    {name:'Assistant',mes:'TEST_OUTPUT。<think>SECRET</think>',swipe_id:0,extra:{reasoning:'SECRET'},swipes:['SECRET']}
],extensionPrompts:{'1_memory':{value:'SUMMARY TEMPLATE TEST_OUTPUT'}}});
const notes=activated([{world:'ABC',uid:0,content:'TEST_NOTE',comment:'SECRET'},{world:'ABC',uid:2,content:'REMOVED'},{world:'ABC',uid:3,content:'PRIVATE'}]);
const request=[{role:'system',content:'PRESET TEST_NOTE TEST_OUTPUT PRIVATE'},{role:'assistant',content:'HIDDEN'},
{role:'assistant',content:'INJECTED'},{role:'user',content:[{type:'text',text:'User: TEST_INPUT'},{type:'image_url',url:'SECRET'}]}];
function snap(c) {return finish(c,{key:chatKey(c),matched:match(c,candidates(c.chat,'normal'),notes,request)},3);}
test('预设、同角色注入、截断内容、隐藏楼层、推理和附件不进入请求',()=>{
    const s=snap(raw()); assert.equal(s.unmatched,1);
    const data=packet(s,new Set([notes[0].id,'memory']),new Set());
    assert.deepEqual(data.messages.map(m=>m.text),['TEST_INPUT','TEST_OUTPUT。']);
    assert.deepEqual(data.notes.map(n=>n.text),['TEST_NOTE','TEST_OUTPUT']);
    assert.doesNotMatch(JSON.stringify(data),/SECRET|PRESET|OUTSIDE|HIDDEN|PRIVATE|INJECTED|TEMPLATE|REMOVED/);
});
test('前情默认关闭，取消勾选的楼层不导出',()=>{
    const p=packet(snap(raw()),new Set(),new Set([2]));
    assert.equal(p.notes.length,0); assert.equal(p.messages.length,1); assert.equal(p.messages[0].latest,true);
});
test('换档、换回复、改写会让快照失效',()=>{
    for (const action of [c=>c.chatId='B',c=>c.chat.at(-1).swipe_id++,c=>c.chat.at(-1).mes='修改',c=>c.chat.pop()]){
        const c=raw(),s=snap(c); assert.ok(valid(c,s)); action(c); assert.ok(!valid(c,s));
    }
});
test('重复短句只匹配最后一条，续写和重抽不重复',()=>{
    const c=raw(); c.chat=[{mes:'嗯'},{mes:'嗯'}];
    const r=match(c,candidates(c.chat),[],[{role:'assistant',content:'嗯'}]);
    assert.deepEqual(r.history.map(x=>x.index),[1]);
    for (const type of ['swipe','continue']) assert.equal(candidates(c.chat,type).length,1);
});
test('正则只允许删减，拒绝新增提示词',()=>{
    const c=raw(); c.chat=[{mes:'正文[状态]'},{mes:'再见'}];
    const rows=candidates(c.chat,'normal',[{original_mes:'正文[状态]',mes:'正文'},{original_mes:'再见',mes:'再见INJECT'}]);
    assert.deepEqual(match(c,rows,[],['正文','再见INJECT'].map(content=>({role:'assistant',content}))).history.map(m=>m.text),['正文']);
});
test('拒绝单字符串提示与不安全站点',()=>{
    assert.equal(match(raw(),[],[],'full prompt'),null);
    for(const s of ['http://a.example','https://user@a.example','https://a.example/key','https://a.example/?key=1']) assert.throws(()=>endpoint(s));
    assert.equal(endpoint('https://a.example/'),'https://a.example/v1/snapshots');
    assert.equal(clean('A<!--hidden-->B<analysis>unfinished'),'AB');
});
test('非流式首个候选编号在渲染后才补 0',()=>{
    const c=raw();
    delete c.chat.at(-1).swipe_id;
    const s=snap(c);
    c.chat.at(-1).swipe_id=0;
    assert.equal(valid(c,s),true);
});
test('日期保留且仅恢复来自核对过的正文',()=>{
 const orig='<scene>\n日期｜2000年1月1日 · 00:00\n地点｜测试\n</scene>\nTEST_BODY\n<heart>HIDDEN</heart>';
 const text='[场景时间 2000年1月1日 · 00:00]\nTEST_BODY';
 const chat=[{mes:orig}];
 function go(t,req) {
  const rows=candidates(chat,'normal',[{original_mes:orig,mes:t}]);
  return match({chat},rows,[],req?[{role:'assistant',content:t}]:[]).history.map(m=>m.text);
 }
 assert.deepEqual(go(text,true),[text]);
 assert.deepEqual(go(text,false),[]);
 assert.deepEqual(go(text+'EXTRA_INJECTION',true),[]);
 assert.deepEqual(go(text.replace('2000','3099'),true),[]);
});
