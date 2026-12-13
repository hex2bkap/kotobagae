import React from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource/noto-sans-jp/400.css'
import '@fontsource/noto-sans-jp/500.css' // ボタン文字用（12px の 400 が細く・かすれて見えるため。PANE_BTN）
import '@fontsource/noto-sans-jp/700.css'
import './styles.css'
import { DictManagerApp } from './DictManagerApp'

// 辞書管理ウィンドウではファイルのドロップを受け止めて何もしない（窓の切り替わり事故の封じ）。
// 文字のドラッグ（Files を含まない）は既定どおり＝入力欄への文字ドロップは壊さない
const isFileDrag = (e: DragEvent): boolean => !!e.dataTransfer?.types.includes('Files')
document.addEventListener('dragover', (e) => { if (isFileDrag(e)) e.preventDefault() })
document.addEventListener('drop', (e) => { if (isFileDrag(e)) e.preventDefault() })

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <DictManagerApp />
  </React.StrictMode>
)
