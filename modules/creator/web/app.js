const $ = id => document.getElementById(id);
const storage = "creator.picks.v1";
const time = at => state.times[at] || "历史记录";
const duration = min => min >= 60 ? Math.floor(min / 60) + "小时" + (min % 60 ? min % 60 + "分" : "") : min + "分钟";
let state, mode = "heat", selected = "", savedOnly = false;
let picks = {};
try {
  const stored = Object.entries(JSON.parse(localStorage.getItem(storage) || "{}") || {});
  picks = Object.fromEntries(stored.filter(([key,x])=>key === "douyin:"+x?.id && /^\d+$/.test(x?.id) && x.heat));
  if (Object.keys(picks).length !== stored.length) localStorage.setItem(storage,JSON.stringify(picks));
} catch {}
function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}
function button(parent, text, active, action) {
  const b = el("button", "", text);
  b.setAttribute("aria-pressed", active);
  b.onclick = action;
  parent.append(b);
  return b;
}
function line(parent, ...items) {
  const l = el("div", "line");
  l.append(...items);
  parent.append(l);
}
function color(x) { return x.delta > 0 ? "up" : x.delta < 0 ? "down" : "flat"; }
function change(x) {
  if (x.delta == null) return "暂无对比";
  return x.delta > 0 ? "↑ " + x.delta + " 位" : x.delta < 0 ? "↓ " + -x.delta + " 位" : "持平";
}
function graph(x, small) {
  const h = x.history;
  const w = small ? 90 : 460, height = small ? 32 : 116;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 " + w + " " + height);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  if (small) svg.classList.add("spark");
  function draw(tag, attrs) {
    const elem = document.createElementNS(svg.namespaceURI, tag);
    for (const [k,v] of Object.entries(attrs)) elem.setAttribute(k,v);
    svg.append(elem);
    return elem;
  }
  const low = Math.max(1,Math.min(...h.map(p=>p.rank))-2);
  const high = Math.max(...h.map(p=>p.rank))+2;
  const pts = h.map(p => [5 + (w-10)*(p.at-h[0].at)/(h.at(-1).at-h[0].at), 5+(height-10)*(p.rank-low)/(high-low)]);
  const stroke = x.delta < 0 ? "#c56325" : "#3058ee";
  if (!small) for (const y of [6,58,110]) draw("path",{d:"M5 "+y+"H455",stroke:"#dce2f2","stroke-dasharray":"4 4"});
  draw("polyline",{points:pts.join(" "),fill:"none",stroke,"stroke-width":small?1.8:2.6,"stroke-linejoin":"round"});
  if (!small) pts.forEach(([cx,cy],i)=>{
    const circle = draw("circle",{cx,cy,r:4,fill:stroke,stroke:"white"});
    const tip = document.createElementNS(svg.namespaceURI,"title");
    tip.textContent = time(h[i].at) + " · 第 " + h[i].rank + " 位";
    circle.append(tip);
  });
  return svg;
}
function pickKey(x) { return "douyin:" + x.id; }
function detail(x, board) {
  const d = $("detail");
  d.replaceChildren();
  if (!x) {
    d.append(el("h2","","暂无可展示的抖音话题"),el("p","hint",$("note").textContent));
    return;
  }
  const h = x.history;
  const old = x.archived || board.stale || board.failure;
  line(d,el("span","label","抖音 AI 搜索"),el("small","",old?"历史样本":time(board.at)+" 采样"));
  d.append(el("h2","",x.title));
  const metrics = el("div","metrics");
  const pairs = [["代表视频",x.heat],["互动/小时",x.speed ?? "未知"],["作者数",x.creators || "未知"]];
  for (const [key,val] of pairs) {
    const box=el("div");
    box.append(el("small","",key),el("b","",val));
    metrics.append(box);
  }
  d.append(metrics);
  const plot=el("div","plot");
  line(plot,el("small","","视频样本排名"),el("b",color(x),(x.delta!=null?duration(x.minutes)+"  ":"")+change(x)));
  if (h.length>1) {
    plot.append(graph(x,false));
    line(plot,el("small","",time(h[0].at)+"  #"+h[0].rank),el("small","",time(h.at(-1).at)+"  #"+x.rank));
  } else plot.append(el("p","hint","本段只有一个采样点，暂无连续走势。"));
  d.append(plot);
  for (const video of x.sources || []) {
    const link=el("a","hint",(video.author ? "@"+video.author+" · " : "") + video.title + " ↗");
    link.href="https://www.douyin.com/video/"+encodeURIComponent(video.id);
    link.target="_blank";link.rel="noopener noreferrer";
    const p=el("p","hint");p.append(link);d.append(p);
  }
  if (!old && x.heatDelta != null) {
    const diff = Math.abs(x.heatDelta);
    const amount = diff>=10000 ? diff/10000+"万" : diff.toLocaleString("zh-CN");
    const movement = x.heatDelta===0?"持平":(x.heatDelta>0?"增加约 ":"减少约 ")+amount;
    d.append(el("p","hint","近 "+duration(x.minutes)+" · 视频点赞"+movement));
  }
  const pitch=el("div","pitch");
  const span=h.at(-1).at-h[0].at;
  const title=old?"只作历史参考":x.delta<0 && x.heatDelta<0?"点赞和排名都在回落，开拍前再看一轮":
    x.heatDelta<0?"点赞回落，发片前再看一轮":x.delta<0?"名次回落，发片前再看一轮":
    span<6*3600000?"还在观察，先验证拍摄成本":x.delta>0?"仍在上升，检查最新进展":"名次持平，检查新增讨论";
  pitch.append(el("h3","",title),el("p","",old?"当前没有可核实的新榜位，请先查看抖音原话题。":
    x.delta<0?"看同题材的新作是否也在起量。如果点赞也在回落，谨慎投入半天制作。":
    "你的制作周期约为半天到一天。先核对来源、发布日期和可复现性，再结合后续排名决定是否开拍。"));
  if (x.suggestion && !old) {
    const hint = x.suggestion;
    pitch.replaceChildren(el("small","","Astra · 高推理　/　拍摄建议　"+hint.date),el("h3","",hint.angle),
      el("p","",hint.demo),el("p","","先核实 · "+hint.check));
    d.append(pitch,el("p","hint",title));
  } else d.append(pitch);
  const actions=el("div","actions");
  const link=el("a","primary","查看抖音原作 ↗");
  link.href=x.video?"https://www.douyin.com/video/"+encodeURIComponent(x.id):"https://www.douyin.com/hot/"+encodeURIComponent(x.id)+"/"+encodeURIComponent(x.title);
  link.target="_blank";link.rel="noopener noreferrer"; actions.append(link);
  const key=pickKey(x);
  button(actions,picks[key]?"取消收藏":"收藏选题",!!picks[key],()=>{
    const next={...picks};
    if (next[key]) delete next[key];
    else next[key]={...x,archived:true,delta:null,heatDelta:null};
    try {localStorage.setItem(storage,JSON.stringify(next));picks=next;render();}
    catch {$("message").textContent="浏览器无法保存收藏，请检查本地存储权限。";}
  });
  d.append(actions);
}
function render() {
  if (!state) return;
  const board=state.board;
  $("all").setAttribute("aria-pressed",!savedOnly);
  $("saved").setAttribute("aria-pressed",savedOnly);
  $("clock").textContent="北京时间 "+time(state.now);
  const issue=board.failure || (board.stale?"点击「立即采集」搜索 AI 视频，并在专用 Edge 中完成登录或验证。":"");
  $("message").className=issue?"warn":"";
  $("message").textContent=issue || "已搜索 "+board.total+" 条视频 · "+board.rows.length+" 个选题 · "+time(board.at)+" · "+board.review;
  $("message").title=issue || board.review || "";
  $("collect").disabled=collecting || board.busy;
  if (board.busy) $("message").textContent=board.review;
  $("sort").replaceChildren();
  for (const [key,label] of [["heat","互动速度"],["rise","点赞最多"],["stay","最新发布"]]) {
    button($("sort"),label,key===mode,()=>{mode=key;selected="";render();});
  }
  let rows=board.rows.filter(x=>!savedOnly || picks[pickKey(x)]);
  if (savedOnly) rows.push(...Object.values(picks).filter(x=>!rows.some(r=>r.id===x.id)));
  if (mode==="rise") rows.sort((a,b)=>(b.likes ?? -1)-(a.likes ?? -1));
  if (mode==="stay") rows.sort((a,b)=>(b.publishedAt ?? 0)-(a.publishedAt ?? 0));
  $("count").textContent=rows.length+" 条";
  $("note").textContent=({
    heat:"按同题作者每小时可见互动合计排序，只反映本次搜索样本。",
    rise:"按入选话题代表视频的点赞数排序。",
    stay:"按代表视频的发布时间排序，未知时间排在后面。"
  })[mode];
  const pinned=rows.find(x=>x.id===selected);
  if (!pinned) selected="";
  const choice=pinned || rows[0];
  $("rows").replaceChildren();
  if (!rows.length) $("rows").append(el("div","empty",issue || (savedOnly?"暂无符合条件的抖音收藏。"
    : mode==="heat"?"暂未匹配 AI 话题。"+(board.review || ""):"暂无符合条件的抖音话题。")));
  for (const x of rows) {
    const b=button($("rows"),"",x===choice,()=>{
      selected=x.id;
      for(const node of $("rows").children) node.setAttribute("aria-pressed",node===b);
      detail(x,board);
      if(innerWidth<=950) $("detail").scrollIntoView();
    });
    b.className="row";
    const info=el("span"),tags=el("span","tags");
    const labels=[x.heat, x.speed==null?"速度未知":x.speed+" 次/时",x.archived?"收藏快照":picks[pickKey(x)]?"已收藏":"",
      x.publishedDay || "发布时间未知"];
    for(const text of labels.filter(Boolean)) tags.append(el("span","",text));
    info.append(el("span","topic",x.title),tags);
    const trend=el("span","movement "+color(x));
    if(x.history.length>1) trend.append(graph(x,true));
    trend.append(change(x));
    b.append(el("span","rank","#"+x.rank),info,trend);
  }
  detail(choice,board);
}
async function load() {
  if ($("refresh").disabled) return;
  $("refresh").disabled=true;
  try {
    const res=await fetch("/api/site/creator",{cache:"no-store"});
    if (!res.ok) throw new Error("HTTP "+res.status);
    state=await res.json();render();
  } catch {
    $("message").className="warn";
    $("message").textContent="无法读取最新榜单，请检查本机服务。";
  } finally { $("refresh").disabled=false; scheduleProgress(); }
}
$("all").onclick=()=>{savedOnly=false;mode="heat";selected="";render();};
$("saved").onclick=()=>{savedOnly=true;mode="heat";selected="";render();};
let collecting=false, progress;
function scheduleProgress() {
  clearTimeout(progress);
  if (collecting || state?.board.busy) progress=setTimeout(load,2000);
}
$("collect").onclick=async()=>{
  if (collecting || state?.board.busy) return;
  collecting=true;
  $("collect").disabled=true;
  $("message").textContent="正在搜索 AI 视频…";
  scheduleProgress();
  let notice;
  try {
    const res=await fetch("/api/site/creator/collect",{method:"POST",headers:{"X-Creator-Action":"collect"}});
    const result=await res.json();
    notice=result.ok ? result.review : result.message;
  } catch { notice="无法连接本机采集接口。"; }
  finally {
    clearTimeout(progress);
    collecting=false;
    await load();
    $("collect").disabled=Boolean(state?.board.busy);
    if (notice && !$("message").textContent.includes(notice)) $("message").textContent=notice+" "+$("message").textContent;
  }
};
$("refresh").onclick=load;
load();
