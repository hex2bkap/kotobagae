import type { AppSettings } from './settings-types'

// 段落頭の字下げ設定に関する純粋関数群（renderer / test から共有）。
// 物理挿入方式：実際の全角/半角スペースを doc に書き込むための文字を決める。

type IndentDisplay = Pick<AppSettings['display'], 'autoIndent' | 'autoIndentWidth'>

// 字下げに使う1文字（全角 U+3000 / 半角 U+0020）。どちらも UTF-16 長さ1。
export function indentChar(width: AppSettings['display']['autoIndentWidth']): string {
  return width === 'half' ? ' ' : '　'
}

// 無題タブの内容を「空とみなせる」か。
// 空文字は常に空。autoIndent が ON のときだけ字下げ1文字も空に含める。
// 必ず完全一致で判定する（trim・前方一致・空白圧縮はしない＝本物の原稿を空と誤認しない）。
export function isUntitledDocEmpty(doc: string, display: IndentDisplay): boolean {
  if (doc === '') return true
  if (display.autoIndent && doc === indentChar(display.autoIndentWidth)) return true
  return false
}

// 空の無題タブを materialize するときの初期 doc / カーソル位置。
// autoIndent ON なら字下げ1文字で始め、カーソルを字下げ直後に置く。
export function emptyDocInit(display: IndentDisplay): { doc: string; selection?: { anchor: number } } {
  if (display.autoIndent) {
    const ch = indentChar(display.autoIndentWidth)
    return { doc: ch, selection: { anchor: ch.length } }
  }
  return { doc: '' }
}
