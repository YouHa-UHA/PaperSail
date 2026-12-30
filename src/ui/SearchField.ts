import { createApp, defineComponent, h } from 'vue'

export const SearchField = defineComponent({
  name: 'PaperSailSearchField',
  props: { id: { type: String, required: true }, label: { type: String, required: true } },
  emits: { search: (query: string) => typeof query === 'string' },
  setup(props, { emit }) {
    let composing = false
    function submit(event: Event) {
      if (!composing && !(event as InputEvent).isComposing) {
        emit('search', (event.currentTarget as HTMLInputElement).value)
      }
    }
    return () => h('input', {
      id: props.id, type: 'search', 'aria-label': props.label,
      placeholder: props.label, autocomplete: 'off',
      onCompositionstart: () => { composing = true },
      onCompositionend: (event: Event) => { composing = false; submit(event) },
      onInput: submit
    })
  }
})

// Each host owns the field lifetime. The component chooser unmounts it on
// every frame change. The library keeps its field across editing sessions.
export function mountSearch(host: HTMLElement, id: string, label: string, onSearch: (query: string) => void) {
  const app = createApp(SearchField, { id, label, onSearch })
  app.mount(host)
  return () => app.unmount()
}
