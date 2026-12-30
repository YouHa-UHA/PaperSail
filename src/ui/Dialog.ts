import { createApp, h } from 'vue'

type Action = () => void
interface DialogFrame {
  modal: HTMLDialogElement
  close: HTMLButtonElement
  heading: HTMLElement
  body: HTMLElement
  footer: HTMLElement
}

// One shared native dialog, one lifetime per view. Native close notifications
// are queued and can arrive *after* another view is already open.
export function createDialogHost({ modal, close, heading, body, footer }: DialogFrame) {
  let dispose: Action | undefined
  modal.addEventListener('close', () => {
    if (!modal.open) dispose?.()
  })
  close.addEventListener('click', () => modal.close())
  modal.addEventListener('click', event => {
    if (event.target !== modal || close.disabled) return
    const rect = modal.getBoundingClientRect()
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) modal.close()
  })
  // Markup comes exclusively from the local UI templates. Dynamic labels and
  // errors are passed as text. Article rendering remains in the editor.
  return function open(title:string, markup:string, actions='', className='') {
    dispose?.()
    const cleanups:Action[]=[]
    const end=()=>{
      if (dispose!==end) return
      dispose=undefined
      cleanups.forEach(cleanup=>cleanup())
      modal.oncancel=null
      body.replaceChildren()
      footer.replaceChildren()
    }
    dispose=end
    modal.className=className
    heading.textContent=title
    body.innerHTML=markup
    footer.innerHTML=actions
    body.scrollTop=0
    close.disabled=false
    if (!modal.open) modal.showModal()
    return {
      active:()=>modal.open && dispose===end,
      onDispose:(cleanup:Action)=>{if (dispose===end) cleanups.push(cleanup); else cleanup()}
    }
  }
}

interface NameField {
  id:string
  label:string
  value:string
  hint?:string
  placeholder:string
  maxLength:number
  required?:boolean
}

export function mountNameField(host:HTMLElement,field:NameField) {
  const { id,label,value,hint,placeholder,maxLength,required }=field
  const app=createApp({
    name:'PaperSailNameField',
    render:()=>[
      h('label',[label,h('input',{
        class:'input',type:'text',id,value,required,placeholder,maxlength:maxLength,
        autocomplete:'off','aria-describedby':hint?id+'-hint':undefined
      })]),
      hint ? h('p',{id:id+'-hint',class:'hint'},hint) : null
    ]
  })
  app.mount(host)
  return ()=>app.unmount()
}

interface DialogForm {
  form:HTMLFormElement
  submit:HTMLButtonElement
  error:HTMLElement
  active:()=>boolean
  apply:(value?:string)=>Promise<void> | void
  done:Action
}

// Only the form which submitted may display its error or close itself.
export function bindDialogForm({form,submit,error,active,apply,done}:DialogForm) {
  const field=form.querySelector<HTMLInputElement|HTMLSelectElement>('input,select')
  let composing=false
  form.addEventListener('compositionstart',()=>{composing=true})
  form.addEventListener('compositionend',()=>{composing=false})
  form.oninput=()=>{
    error.hidden=true
    field?.removeAttribute('aria-invalid')
    field?.removeAttribute('aria-errormessage')
  }
  field?.focus()
  if (field instanceof HTMLInputElement && field.type==='text') field.select()
  form.onsubmit=async event=>{
    event.preventDefault()
    if (!active() || composing || submit.disabled) return
    submit.disabled=true
    try {
      await apply(field?.value.trim())
      if (active()) done()
    } catch (failure) {
      if (!active()) return
      error.textContent=failure instanceof Error ? failure.message : '未能保存，请重试'
      error.hidden=false
      submit.disabled=false
      field?.setAttribute('aria-invalid','true')
      field?.setAttribute('aria-errormessage',error.id)
      field?.focus()
    }
  }
}
