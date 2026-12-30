// This self-contained function runs inside the current article's main world.
// No cookies, session parameters or arbitrary commands cross the page boundary.
async function papersailEditorAction(request) {
  if (window !== window.top || location.origin !== 'https://mp.weixin.qq.com') {
    return { ok: false, error: '请在微信公众平台的图文编辑页操作。' };
  }
  const editor = window.__MP_Editor_JSAPI__;
  const canEdit = typeof editor?.invoke === 'function';
  const wx = window.wx?.data;
  const common = window.wx?.commonData;
  if (request.op === 'support') {
    return {ok:true, canEdit, canUpload: Boolean(wx || common)};
  }
  if (request.op === 'upload') {
    const {dataUrl, name} = request;
    const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,([a-z0-9+/]+=*)$/i.exec(dataUrl || '');
    if (!match) return {ok:false, error:'原图数据无效，请重新选择图片。'};
    // Only the editor page uses its own current session, in the same origin.
    const ticket = wx?.ticket || common?.ticket;
    const token = wx?.t || common?.t || new URL(location.href).searchParams.get('token');
    if (!ticket || !token) return {ok:false, error:'微信编辑页尚未提供图片上传信息。请确认登录状态，重新打开图文。'};
    const endpoint = new URL('/cgi-bin/filetransfer', location.origin);
    const params = {
      action:'upload_material', f:'json', scene:'8', writetype:'doublewrite', groupid:'1',
      lang:'zh_CN', ticket, token, ticket_id:wx?.ticket_id || common?.ticket_id,
      svr_time:wx?.svr_time || common?.svr_time, seq:Date.now(), t:Math.random()
    };
    for (const [key,value] of Object.entries(params)) {
      if (value != null) endpoint.searchParams.set(key,value);
    }
    const abort = new AbortController();
    const timer = setTimeout(()=>abort.abort(), 30000);
    try {
      const bytes = Uint8Array.from(atob(match[2]), c=>c.charCodeAt(0));
      const file = new File([bytes], name || 'photo.'+match[1].slice(6), {type: match[1]});
      const form = new FormData();
      form.set('id','WU_FILE_'+request.index);
      form.set('name',file.name);
      form.set('type',file.type);
      form.set('lastModifiedDate',new Date(file.lastModified).toString());
      form.set('size',String(file.size));
      form.set('file',file);
      const response = await fetch(endpoint, {
        method:'POST', body:form, signal:abort.signal, mode:'same-origin', credentials:'same-origin',
        redirect:'error', cache:'no-store', referrerPolicy:'same-origin'
      });
      if (!response.ok) return {ok:false,error:'微信图片上传失败（HTTP '+response.status+'）。'};
      const result = await response.json();
      const code = Number(result?.base_resp?.ret ?? result?.ret);
      if (code !== 0) {
        return {ok:false,error:Number.isInteger(code) ? '微信拒绝了图片上传（错误码 '+code+'）。' : '未收到有效的微信图片上传结果。'};
      }
      const url = result.cdn_url;
      if (typeof url !== 'string' || !/^https?:\/\/(?:mmbiz[\w-]*\.qpic\.cn|mmbiz\.qlogo\.cn)\//i.test(url)) {
        return {ok:false,error:'微信未返回有效的图片地址。'};
      }
      return {ok:true,url:url.replace(/^http:/i,'https:')};
    } catch {
      return {ok:false,error:abort.signal.aborted?'微信图片上传超时。':'微信图片上传未完成，请检查网络和登录状态。'};
    } finally {
      clearTimeout(timer);
    }
  }
  if (!canEdit || !['get','set','cover'].includes(request.op)) return {ok:false,error:'微信编辑器接口不可用。'};
  const setting = request.op === 'set';
  const cover = request.op === 'cover';
  if (cover) {
    const valid = box => Array.isArray(box) && box.length === 4 &&
      box.every(v=>Number.isFinite(v) && v >= 0 && v <= 1) && box[0] < box[2] && box[1] < box[3];
    if (!/^https:\/\/(?:mmbiz[\w-]*\.qpic\.cn|mmbiz\.qlogo\.cn)\//i.test(request.url) ||
        !valid(request.wide) || !valid(request.square)) {
      return {ok:false,error:'封面地址或裁切范围无效。'};
    }
  }
  return new Promise(resolve=>{
    const finish = result=>{clearTimeout(timer);resolve(result);};
    const timer = setTimeout(()=>finish({ok:false,error:'微信编辑器响应超时，请核对当前图文。'}),6000);
    try {
      editor.invoke({
        apiName:cover ? 'mp_editor_change_cover' : setting ? 'mp_editor_set_content' : 'mp_editor_get_content',
        apiParam:cover ? {oriImgUrl:request.url,picCrop_235_1:request.wide,picCrop_1_1:request.square}
          : setting ? {content:request.html} : {},
        sucCb:payload=>{
          if (cover) {
            const code=payload?.base_resp?.ret ?? payload?.ret ?? payload?.errCode ?? payload?.err_code;
            if (payload === false || payload?.success === false || (code != null && Number(code)!==0)) {
              finish({ok:false,error:'微信未接受封面，请手动设置并核对两种裁切。'});
            } else finish({ok:true});
          } else if (setting) finish({ok:true});
          else if (typeof payload?.content === 'string') finish({ok:true,html:payload.content});
          else finish({ok:false,error:'未能从微信编辑器读回正文。'});
        },
        errCb:()=>finish({ok:false,error:cover?'微信未接受封面，请手动设置或重试。':
          setting?'微信编辑器未接受整篇正文。':'微信编辑器未能读回正文。'})
      });
    } catch {
      finish({ok:false,error:'微信编辑器调用失败，请核对当前图文。'});
    }
  });
}
