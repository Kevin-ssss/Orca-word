import { createRoot } from 'react-dom/client'
import '@docx-editor.dev/core/styles/editor.css'
import './theme.css'
import { App } from './App'

const container = document.getElementById('root')
if (!container) {
  throw new Error('index.html 缺少 #root 容器')
}

createRoot(container).render(<App />)
