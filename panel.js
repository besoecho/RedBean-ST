export function makePanel() {
    const host=document.createElement('div');
    host.id='redbean-reader';
    document.body.append(host);
    const root=host.attachShadow({mode:'open'});
    root.innerHTML=`
    <style>
    :host{all:initial}*{box-sizing:border-box} [hidden]{display:none!important}
    dialog{--ink:#283f48;--muted:#536e78;--line:#dae7e9;--accent:#216860;color:var(--ink);
        font:15px/1.55 system-ui,sans-serif;background:#fbfdfd;border:1px solid #fff;border-radius:22px;
        width:min(450px,95vw);max-width:96vw;max-height:92dvh;padding:0;box-shadow:0 15px 65px #10263235;color-scheme:light}
    dialog[open]{display:flex;flex-direction:column}dialog::backdrop{background:#10293766}
    header,footer{padding:15px 18px;flex:none}
    header{display:flex;align-items:center;justify-content:space-between;background:linear-gradient(120deg,#e2f2f2,#faf9f5);border-bottom:1px solid var(--line)}
    strong{font-size:19px;letter-spacing:1px}small{display:block;font-size:13px;color:var(--muted)}
    main{padding:0 17px 12px;overflow:auto;overscroll-behavior:contain;min-height:0}
    h3{font-size:16px;margin:17px 0 3px}p{margin:4px 0 10px;font-size:13px;color:var(--muted)}
    #time{padding-top:12px;font-size:12px}
    .section{margin-top:10px}
    .section>summary{display:flex;align-items:center;gap:9px;padding:13px;background:#eaf4f3;border-radius:13px;color:var(--accent);font-size:15px}
    .section>summary::-webkit-details-marker{display:none}
    .section>summary::before{content:"";width:7px;height:7px;border-right:2px solid;border-bottom:2px solid;transform:rotate(-45deg);margin-right:3px}
    .section[open]>summary::before{transform:translateY(-2px) rotate(45deg)}
    .section>summary small{margin-left:auto;color:var(--accent);font-weight:500}
    .section[open]>summary{position:sticky;top:0;z-index:1}
    .section>p{margin:8px 3px}
    .section>button{width:100%;font-size:14px;color:var(--accent)}
    .hint{margin-top:12px}
    .row details[open]>summary span{display:none}
    button,summary,label{cursor:pointer;touch-action:manipulation}
    button{background:#eef4f4;border:0;color:var(--ink);font:inherit;font-weight:600;border-radius:12px;min-height:42px;padding:8px 12px}
    button:disabled{opacity:.45;cursor:default}
    #close{font:24px/1 system-ui;border-radius:50%;width:42px;background:#fff9}
    footer{border-top:1px solid var(--line);padding-bottom:max(14px,env(safe-area-inset-bottom))}
    .actions{display:flex;gap:8px}.actions button{flex:1}#share{flex:1.6;background:var(--accent);color:white}
    .row{display:flex;align-items:flex-start;border:1px solid var(--line);background:white;border-radius:13px;margin:7px 0;overflow:hidden}
    .row:has(:checked){border-color:#b3d6d4}
    .row label{padding:13px 10px 14px 12px;display:flex}
    input[type=checkbox]{width:19px;height:19px;margin:0;accent-color:var(--accent);flex:none}
    .row details{flex:1;min-width:0;padding:0 10px 0 0}
    summary{font-weight:600;font-size:14px;padding:11px 0;overflow-wrap:anywhere}
    summary span{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-weight:400;color:var(--muted);font-size:13px;margin-top:4px}
    pre{font:14px/1.7 system-ui,sans-serif;white-space:pre-wrap;overflow-wrap:anywhere;margin:0 0 12px}
    #settings{border-bottom:1px solid var(--line);margin-top:3px}#settings>summary{color:var(--accent)}#connection{float:right;font-weight:400}
    #settings label{display:flex;gap:7px;align-items:center;flex-wrap:wrap;font-size:14px;margin:8px 0}
    input:not([type=checkbox]){background:#fff;color:var(--ink);padding:10px;display:block;width:100%;font-size:16px;border:1px solid #bfd3d5;border-radius:10px}
    #status{font-size:13px;color:#864f38;overflow-wrap:anywhere}#status:not(:empty){margin-bottom:10px}
    #empty{padding:5px 0}#empty p{font-size:14px}
    </style>
    <dialog aria-labelledby="brand">
      <header><div><strong id="brand">🫘 红豆追剧</strong><small id="count"></small></div><button id="close" aria-label="关闭" autofocus>×</button></header>
      <main id="main">
        <details id="settings"><summary>上传设置 <small id="connection"></small></summary>
          <label>服务器站点<input type="url" autocomplete="off" id="site" placeholder="https://read.example.org"></label>
          <label>上传密钥<input type="password" id="token" autocomplete="off" placeholder="仅用于发送剧情"></label>
          <label><input type="checkbox" id="quick">本对话开启一键分享（重启后保留）</label>
          <p>开启后，点 🫘 就分享当前存档全部未隐藏的文字楼层及勾选的人设、世界书和总结。可从扩展设置重新预览。</p>
          <div class="actions"><button id="forget">清除连接</button><button id="apply">保存设置</button></div>
          <p>站点和上传密钥保存在当前浏览器，重启酒馆仍有效。请只在自己的设备上保存。</p>
        </details>
        <section id="empty"><p>打开聊天存档后，点 🫘 就能分享，无需生成新回复。若正在生成，等结束后再打开即可。</p></section>
        <section id="content">
          <small id="time"></small>
          <details class="section" id="profileGroup">
            <summary>角色与用户人设<small id="profileCount"></small></summary>
            <p id="pinfo"></p><div id="profiles"></div><button id="profilesMore" hidden></button>
          </details>
          <details class="section" id="worldGroup">
            <summary>世界书与总结<small id="noteCount"></small></summary>
            <p id="ninfo"></p><div id="notes"></div><button id="notesMore" hidden></button>
          </details>
          <details class="section" id="chatGroup">
            <summary>聊天楼层<small id="chatCount"></small></summary>
            <p id="hinfo"></p><div class="actions"><button id="all">全选楼层</button><button id="none">全部取消</button></div>
            <div id="history"></div><button id="historyMore" hidden></button>
          </details>
          <p class="hint">分批显示不影响勾选。点开单条可看全文。分享不含预设。</p>
        </section>
      </main>
      <footer><div role="status" id="status"></div><div class="actions"><button id="save">存到本机</button><button id="share">分享给红豆</button></div></footer>
    </dialog>`;
    const el=id=>root.getElementById(id);
    const dialog=root.querySelector('dialog');
    el('close').onclick=()=>dialog.close();
    function purge() {
        for (const id of ['notes','history','profiles','status','time']) el(id).replaceChildren();
        for (const key of ['notesMore','historyMore','profilesMore']) el(key).hidden=true;
        el('token').value='';
    }
    function row(group,title,text,on,change) {
        const box=document.createElement('div'); box.className='row';
        const label=document.createElement('label');
        const input=document.createElement('input'); input.type='checkbox'; input.checked=on;
        input.setAttribute('aria-label',title); input.onchange=()=>change(input.checked); label.append(input);
        const detail=document.createElement('details'),summary=document.createElement('summary');
        const snippet=document.createElement('span'); snippet.textContent=text.slice(0,115);
        summary.textContent=title; summary.append(snippet); detail.append(summary);
        detail.ontoggle=()=>{
            if (detail.open && !detail.querySelector('pre')) {
                const pre=document.createElement('pre'); pre.textContent=text; detail.append(pre);
            }
        };
        box.append(label,detail);el(group).append(box);
    }
    return {dialog,el,purge,row};
}
