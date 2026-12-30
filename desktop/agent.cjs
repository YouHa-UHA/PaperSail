'use strict';
// A private, local socket. No network listener, remote webview access or
// generic evaluation. All draft operations run in the sole editor context.
const {app,ipcMain,BrowserWindow,session,nativeImage}=require('electron');
const {join,dirname}=require('node:path');
const {executable,endpoint,winAI}=require('./product.cjs');
const {randomUUID,createHash}=require('node:crypto');
const {pathToFileURL}=require('node:url');
const net=require('node:net');
const fs=require('node:fs');
const {tools,describeRuntime,maxMessage:limit,workBuddyPngBytes,previewUnavailable}=require('./papersail.cjs');
const methods=new Set(tools.map(t=>t.name));
// Different clients serialize the same design with different object key order.
// Preserve array order and the existing receipt fingerprints for older tools.
function sampleKeys(_key,value) {
  if(!value || typeof value!=='object' || Array.isArray(value))return value;
  return Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]]));
}
const socket=()=>winAI?endpoint:process.env.PAPERSAIL_SOCKET || join(app.getPath('userData'),'agent','papersail.sock');
const previewURL=pathToFileURL(join(__dirname,'../extension/print.html')).href;
let previewSession;
// Resize the captured frame only. Keep layout, offsets and source pixels
// unchanged. Each attempt starts from the original compositor frame.
function encodePreview(frame,client) {
  let bytes=frame.toPNG();
  if(client!=='workbuddy'||bytes.length<=workBuddyPngBytes)return {png:bytes.toString('base64')};
  const minWidth=240;
  let width=frame.getSize().width;
  for(let attempt=0;attempt<5 && width>minWidth;attempt++){
    const scale=Math.min(.9,Math.sqrt(workBuddyPngBytes/bytes.length)*.97);
    width=attempt===4?minWidth:Math.max(minWidth,Math.floor(width*scale));
    const smaller=frame.resize({width,quality:'best'});
    if(smaller.isEmpty())break;
    bytes=smaller.toPNG();
    if(bytes.length<=workBuddyPngBytes)return {
      png:bytes.toString('base64'),previewImage:smaller.getSize(),
      previewNotice:'已缩小 WorkBuddy 预览图，排版宽度和分页不变。请在纸帆中查看原尺寸。'
    };
  }
  return {previewUnavailable:true,previewNotice:previewUnavailable};
}
async function picture({html,width,offset,view},client) {
  if (!previewSession) {
    previewSession=session.fromPartition('papersail-print');
    previewSession.setPermissionRequestHandler((_w,_p,done)=>done(false));
    previewSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_r,done)=>done({cancel:true}));
  }
  const height=view==='body'?900:Math.ceil(width/(view==='square'?1:2.35));
  // Windows rounds native windows to device pixels, including offscreen ones.
  // Give the compositor headroom and use a fixed CSS canvas inside it.
  const pad=winAI?2:0;
  const preview=new BrowserWindow({show:false,frame:false,width:width+pad,height:height+2+pad,useContentSize:true,
    webPreferences:{offscreen:true,session:previewSession,sandbox:true,contextIsolation:true,nodeIntegration:false,
      backgroundThrottling:false,preload:join(__dirname,'print.cjs')}});
  const wc=preview.webContents;
  wc.setWindowOpenHandler(()=>({action:'deny'}));
  wc.on('will-navigate',event=>event.preventDefault());
  let timer, listener;
  try {
    await wc.loadURL(previewURL);
    if(winAI){
      // Windows can clamp even an offscreen BrowserWindow to the display's
      // work area at creation. Restore the full page and its readiness stripe
      // before rendering. Do not change the visible editor or display scale.
      const [w,h]=preview.getContentSize();
      if(w<width || h<height+2)preview.setContentSize(width+pad,height+2+pad);
    }
    // Wait for the actual compositor frame, not just a renderer callback.
    // The last two CSS pixels are reserved for a readiness stripe. They never
    // appear in the output. Decode only frames painted after image/scroll layout.
    const [sizes,encoded]=await Promise.race([Promise.all([new Promise((resolve,reject)=>{
      listener=(event,value)=>{
        if (event.sender!==wc || event.senderFrame!==wc.mainFrame) return;
        if (value.error) reject(Error(value.error));
        else resolve(value);
      };
      ipcMain.on('print:ready',listener);
      wc.send('print:render',{html,offset,view,canvas:winAI?{width,height}:undefined});
    }),new Promise((resolve,reject)=>{
      const paint=(_event,_rect,image)=>{
        try {
          if(winAI){
            const size=image.getSize();
            if(size.width<width || size.height<height+2)return;
            const marker=image.crop({x:0,y:height,width:1,height:2}).toBitmap();
            if(marker.length<4 || marker[1]<140 || marker[0]>120 || marker[2]>120)return;
            const frame=image.crop({x:0,y:0,width,height});
            if(frame.isEmpty())throw Error('预览为空。');
            wc.removeListener('paint',paint);
            resolve(encodePreview(frame,client));
            return;
          }
          const pixels=image.toBitmap({scaleFactor:image.getScaleFactors().at(-1)});
          const ratio=Math.sqrt(pixels.length/(4*width*(height+2)));
          if (!Number.isInteger(ratio) || !ratio) return;
          const end=pixels.length;
          if (pixels[end-3]<140 || pixels[end-4]>120 || pixels[end-2]>120) return;
          wc.removeListener('paint',paint);
          const w=width*ratio,h=height*ratio;
          const frame=nativeImage.createFromBitmap(pixels.subarray(0,w*h*4),{width:w,height:h});
          if (frame.isEmpty()) throw Error('预览为空。');
          resolve(encodePreview(frame,client));
        } catch (error) {reject(error);}
      };
      wc.on('paint',paint);
    })]),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('预览加载超时。')),20000);})]);
    return {...sizes,width,height,view,...encoded};
  } finally {
    clearTimeout(timer);
    if (listener) ipcMain.removeListener('print:ready',listener);
    if (!preview.isDestroyed()) preview.destroy();
  }
}

function registerAgent(isEditor,closing=()=>false) {
  let server,owner,ready=false,status='正在启动',queue=Promise.resolve(),count=0;
  const pending=new Map();
  const access=require('./access.cjs').registry(socket());
  async function call(payload) {
    if (!ready || owner.isDestroyed()) throw Error('编辑器尚未就绪，请稍后重试。');
    const request=JSON.parse(payload);
    const {tool,arguments:params={}}=request;
    if (!methods.has(tool) || !params || typeof params!=='object' || Array.isArray(params)) {
      throw Error('不支持这项操作或参数。');
    }
    const spec=tools.find(t=>t.name===tool).inputSchema;
    if(Object.keys(params).some(k=>!Object.hasOwn(spec.properties,k)) || spec.required.some(k=>params[k]==null))
      throw Error('请检查工具名称和参数。');
    const publicTool=['get_capabilities','list_templates','list_components'].includes(tool);
    const {link}=request;
    if ((!publicTool || link) && !access.valid(link))
      throw Error('此连接尚未启用或已断开。请在纸帆「AI 连接」中连接对应工具，再重开会话。');
    const id=randomUUID();
    const result=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{pending.delete(id);reject(Error('操作超时，请用相同 requestId 核对结果。'));},45000);
      pending.set(id,response=>{clearTimeout(timer);resolve(response);});
      try {
        const fingerprint=createHash('sha256').update(JSON.stringify([tool,params],
          ['save_sample','save_component','propose_layouts'].includes(tool)?sampleKeys:undefined)).digest('hex');
        owner.send('agent:request',id,{tool,params,fingerprint,connected:!!link});
      } catch {
        pending.delete(id);
        clearTimeout(timer);
        reject(Error('编辑器连接已关闭。'));
      }
    });
    if (tool==='get_capabilities' && result.ok) {
      result.data=describeRuntime(result.data,app.getVersion());
      // An unscoped local diagnostic never verifies a client.
      if (access.verify(link)) owner.send('connections:verified',link.id);
    }
    if (['preview_article','preview_sample'].includes(tool) && result.ok) {
      const {markup,...meta}=result.data;
      result.data={...meta,...await picture(markup,link?.id)};
    }
    return result;
  }

  function connect(stream) {
    let bytes=0,parts=[],done=false;
    const reply=value=>{if (!stream.destroyed) stream.end(JSON.stringify(value)+'\n');};
    stream.setTimeout(90000,()=>stream.destroy());
    stream.on('error',()=>stream.destroy());
    stream.on('data',part=>{
      if (done) return;
      bytes+=part.length;
      if (bytes>limit) {done=true;reply({ok:false,error:'请求内容过大，请分批添加素材。'});return;}
      const end=part.indexOf(10);
      parts.push(end<0?part:part.subarray(0,end));
      if (end<0) return;
      done=true;
      dispatch(Buffer.concat(parts).toString('utf8'),reply);
      parts=[];
    });
  }

  function dispatch(payload,reply) {
    if (closing()) {reply({ok:false,error:'纸帆正在退出，请稍后重试。'});return;}
    if (count>=8) { reply({ok:false,error:'等待处理的请求较多，请稍后重试。'});return; }
    count++;
    queue=queue.then(()=>call(payload)).then(reply,error=>reply({
      ok:false,error:error instanceof SyntaxError?'请求必须是 JSON 对象。':error.message
    })).finally(()=>count--);

  }

  function listen() {
    const path=socket(),dir=dirname(path);
    const fail=()=>{status='连接未启动，请检查本机目录权限并重启纸帆。';};
    try {
      if(winAI){
        server=winAI.listen(join(__dirname,executable),path,dispatch,ok=>{
          if(ok)status='已就绪';else fail();
        });
        return;
      }
      fs.mkdirSync(dir,{recursive:true,mode:0o700});
      const parent=fs.lstatSync(dir);
      if (!parent.isDirectory() || parent.uid!==process.getuid() || parent.mode&0o077) return fail();
      if (fs.existsSync(path)) {
        const item=fs.lstatSync(path);
        if (!item.isSocket() || item.uid!==process.getuid()) return fail();
        // Electron already holds the single-instance lock for this profile.
        fs.unlinkSync(path);
      }
      server=net.createServer({allowHalfOpen:true},connect);
      server.maxConnections=12;
      server.on('error',fail);
      server.listen(path,()=>{
        try {fs.chmodSync(path,0o600);status='已就绪';}
        catch {server.close();fail();}
      });
    } catch {fail();}
  }
  ipcMain.handle('agent:ready',event=>{
    if (!isEditor(event)) return;
    owner=event.sender;
    ready=true;
    if (!server) listen();
    owner.once('did-start-loading',()=>{ready=false;});
    return {status,command:join(__dirname,executable)};
  });
  ipcMain.handle('agent:status',event=>isEditor(event)?{status,command:join(__dirname,executable)}:null);
  ipcMain.on('agent:result',(event,id,result)=>{
    if (!isEditor(event)) return;
    pending.get(id)?.(result);
    pending.delete(id);
  });
  app.on('before-quit',()=>{if (owner?.isDestroyed()) server?.close();});
  app.on('will-quit',()=>server?.close());
  return {access,drain:()=>queue,canEnable:()=>status==='已就绪'};
}
module.exports={registerAgent};
