import React, { useEffect, useRef, useCallback, useState } from 'react'
import { EditorView, keymap, lineNumbers, highlightActiveLine } from '@codemirror/view'
import { EditorState, Extension, Prec, Compartment } from '@codemirror/state'
import { defaultKeymap, historyKeymap, history, indentWithTab, insertNewline } from '@codemirror/commands'
import { search } from '@codemirror/search'
import { CandidatePopup } from './components/CandidatePopup'
import { InputModal } from './components/InputModal'
import { ConfirmModal } from './components/ConfirmModal'
import { SettingsModal } from './components/SettingsModal'
import { AutosaveRestoreModal } from './components/AutosaveRestoreModal'
import { SearchPanel } from './components/SearchPanel'
import { StatusBar, type StatusInfo } from './components/StatusBar'
import { RegisterModal } from './components/RegisterModal'
import { MultiUnsavedModal, type UnsavedTabInfo, type MultiUnsavedResult } from './components/MultiUnsavedModal'
import { ShortcutModal } from './components/ShortcutModal'
import { AboutModal } from './components/AboutModal'
import { TbIcon, ICONS } from './components/TbIcon'
import { basename } from './utils/path'
import type { AppSettings } from '../../shared/settings-types'
import { DEFAULT_SETTINGS, MAX_ACTIVE_DICTS } from '../../shared/settings-types'
import { indentChar, isUntitledDocEmpty, emptyDocInit } from '../../shared/indent'
import { splitDroppedPaths } from '../../shared/dropFilter'

const APP_NAME = 'コトバガエ'

interface Tab {
  id: string
  filePath: string | null
  editorState: EditorState
  dirty: boolean
  missing: boolean
  dictNames: string[]  // per-tab 有効辞書（グローバル優先度順）
  sessionStartChars: number  // このタブを開いた時点の文字数（今回カウントの基点）
}

function computeStatusInfo(state: EditorState, sessionStartChars: number): StatusInfo {
  const pos = state.selection.main.head
  const line = state.doc.lineAt(pos)
  const { from, to } = state.selection.main
  const selText = from !== to ? state.doc.sliceString(from, to) : null
  const charCount = state.doc.toString().replace(/\s/g, '').length
  const sessionDelta = Math.max(0, charCount - sessionStartChars)
  return { line: line.number, col: pos - line.from + 1, charCount, selText, sessionDelta }
}

interface CandidateWithSource {
  word: string
  dictName: string
}

interface PopupState {
  candidates: CandidateWithSource[]
  reading: string
  selectedIndex: number
  position: { top: number; left: number }
}

let _tabIdCounter = 0
function newTabId(): string {
  return `t${++_tabIdCounter}`
}

// 辞書名リストをグローバル優先度順にソートする（優先度未登録は末尾に）
function sortByPriority(names: string[], order: string[]): string[] {
  return names.slice().sort((a, b) => {
    const ia = order.indexOf(a)
    const ib = order.indexOf(b)
    const ra = ia === -1 ? Infinity : ia
    const rb = ib === -1 ? Infinity : ib
    return ra - rb
  })
}

// ── 辞書セレクタ（複数選択チェックボックスドロップダウン） ─────────────────

function DictSelector({
  dictList,
  priorityOrder,
  activeDictNames,
  onToggle,
  onOpenManager
}: {
  dictList: string[]
  priorityOrder: string[]
  activeDictNames: string[]
  onToggle: (name: string, checked: boolean) => void
  onOpenManager: () => void
}): JSX.Element {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  // 外クリックで閉じる
  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  // ラベル表示：「辞書名 +N」or「（なし）」
  const label = activeDictNames.length === 0
    ? '（なし）'
    : activeDictNames.length === 1
    ? activeDictNames[0]
    : `${activeDictNames[0]} +${activeDictNames.length - 1}`

  // 全辞書を優先度順で並べて表示
  const orderedAll = sortByPriority(dictList, priorityOrder)

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        onClick={() => setOpen((v) => !v)}
        title={activeDictNames.length > 0 ? activeDictNames.join(', ') : '辞書なし'}
        style={{
          fontSize: '13px', padding: '2px 8px',
          background: 'var(--kg-bg-primary)', color: 'var(--kg-text-primary)',
          border: '1px solid var(--kg-border-strong)', borderRadius: 3, cursor: 'pointer',
          maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'
        }}
      >
        {label} ▾
      </button>

      {open && (
        <div style={{
          position: 'absolute', top: 'calc(100% + 2px)', left: 0, zIndex: 1000,
          background: 'var(--kg-bg-primary)', border: '1px solid var(--kg-border-strong)',
          borderRadius: 4, boxShadow: '0 2px 8px rgba(0,0,0,0.2)',
          minWidth: 180, maxWidth: 280
        }}>
          {orderedAll.length === 0 && (
            <div style={{ padding: '6px 10px', fontSize: 12, color: 'var(--kg-text-muted)' }}>辞書がありません</div>
          )}
          {orderedAll.map((name, i) => {
            const isActive = activeDictNames.includes(name)
            const isPrimary = activeDictNames[0] === name
            const disabled = !isActive && activeDictNames.length >= MAX_ACTIVE_DICTS
            return (
              <label
                key={name}
                style={{
                  display: 'flex', alignItems: 'center', gap: 6,
                  padding: '5px 10px', cursor: disabled ? 'not-allowed' : 'pointer',
                  fontSize: 13, opacity: disabled ? 0.5 : 1,
                  borderBottom: i < orderedAll.length - 1 ? '1px solid var(--kg-border)' : undefined
                }}
              >
                <input
                  type="checkbox"
                  checked={isActive}
                  disabled={disabled}
                  onChange={(e) => onToggle(name, e.target.checked)}
                  style={{ margin: 0 }}
                />
                {isPrimary && (
                  <span title="この辞書に登録されます" style={{ fontSize: 9, color: 'var(--kg-accent)', fontWeight: 'bold' }}>●</span>
                )}
                <span title={name} style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
              </label>
            )
          })}
          <div style={{ borderTop: '1px solid var(--kg-border-strong)', padding: '4px 8px' }}>
            <button
              onClick={() => { setOpen(false); onOpenManager() }}
              style={{
                background: 'none', border: 'none', cursor: 'pointer',
                fontSize: 12, color: 'var(--kg-text-secondary)', padding: '2px 0'
              }}
            >辞書を管理…</button>
          </div>
        </div>
      )}
    </div>
  )
}

// CodeMirror の動的再構成用 Compartment（グローバル。App と同ライフタイム）
const fontCompartment = new Compartment()
const wrapCompartment = new Compartment()

function buildFontTheme(s: AppSettings | null): Extension {
  const disp = s?.display
  const size = `${disp?.fontSize ?? 16}px`
  const family = disp?.fontFamily
    ? `"${disp.fontFamily}", "Hiragino Sans", "Yu Gothic UI", "Meiryo", "Noto Sans JP", sans-serif`
    : '"Hiragino Sans", "Yu Gothic UI", "Meiryo", "Noto Sans JP", sans-serif'
  const weight = disp?.boldText ? 'bold' : 'normal'
  return EditorView.theme({
    '&': { height: '100%', fontSize: size },
    '.cm-scroller': { overflow: 'auto', fontFamily: family, lineHeight: '1.8' },
    '.cm-content': {
      padding: '12px 16px', whiteSpace: 'pre-wrap', wordBreak: 'break-all',
      caretColor: 'var(--kg-caret)', fontWeight: weight
    },
    '.cm-gutters': { background: 'var(--kg-gutter-bg)', borderRight: '1px solid var(--kg-border)' },
    '.cm-activeLineGutter': { background: 'var(--kg-active-gutter)' },
    '.cm-activeLine': { background: 'var(--kg-active-line)' }
  })
}


function App(): JSX.Element {
  const editorRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const extensionsRef = useRef<Extension[] | null>(null)
  const isComposingRef = useRef(false)

  const [tabs, setTabs] = useState<Tab[]>([])
  const [activeTabId, setActiveTabId] = useState<string | null>(null)
  const [dictList, setDictList] = useState<string[]>([])
  const [priorityOrder, setPriorityOrder] = useState<string[]>([])
  const [popup, setPopup] = useState<PopupState | null>(null)
  const [modal, setModal] = useState<{
    message: string
    defaultValue?: string
    onOk: (v: string) => void
  } | null>(null)
  const [confirm, setConfirm] = useState<{
    message: string
    onOk: () => void
    onCancel: () => void
  } | null>(null)
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [showAutosaveRestore, setShowAutosaveRestore] = useState(false)
  const [registerState, setRegisterState] = useState<{
    selectedText: string
    activeDictNames: string[]
  } | null>(null)

  // 検索パネル
  const [showSearch, setShowSearch] = useState(false)
  const [showReplace, setShowReplace] = useState(false)

  // 集中モード（F11）
  const [focusMode, setFocusMode] = useState(false)

  // 保存ボタンのフラッシュ
  const [saveFlash, setSaveFlash] = useState(false)
  const saveFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // ショートカット一覧モーダル
  const [showShortcuts, setShowShortcuts] = useState(false)
  const [showAbout, setShowAbout] = useState(false)

  // ステータスバーの一時メッセージ
  const [statusMsg, setStatusMsg] = useState<string | null>(null)
  const statusMsgTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // 複数未保存ファイルモーダル（Promise-based）
  const [multiUnsaved, setMultiUnsaved] = useState<{
    tabs: UnsavedTabInfo[]
    autosaveEnabled: boolean
    onResult: (r: MultiUnsavedResult) => void
  } | null>(null)

  // ステータスバー
  const [statusInfo, setStatusInfo] = useState<StatusInfo>({
    line: 1, col: 1, charCount: 0, selText: null, sessionDelta: 0
  })

  // callbacks / state への参照を extensions や非同期コールバックから安全に使うための ref 群
  const tabsRef = useRef<Tab[]>(tabs)
  const activeTabIdRef = useRef<string | null>(activeTabId)
  const popupRef = useRef<PopupState | null>(popup)
  const focusModeRef = useRef(focusMode)
  const showSearchRef = useRef(showSearch)
  tabsRef.current = tabs
  activeTabIdRef.current = activeTabId
  popupRef.current = popup
  focusModeRef.current = focusMode
  showSearchRef.current = showSearch

  // 起動ファイルのオープンとセッション復元の競合対策（案A）：
  // 復元が完了するまで起動ファイル open を保留し、完了後に非破壊 append する。
  const sessionRestoredRef = useRef(false)
  const pendingOpenPathsRef = useRef<string[]>([])

  // Esc で集中モードを抜ける際、モーダル/検索が開いていたら誤発火させない安全ガード
  const overlayOpenRef = useRef(false)
  overlayOpenRef.current = !!(
    popup || modal || confirm || showSettings || showAutosaveRestore ||
    registerState || multiUnsaved || showShortcuts || showAbout
  )

  const activeTab = tabs.find((t) => t.id === activeTabId)
  const activeDictNames = activeTab?.dictNames ?? []
  const activeDictNamesRef = useRef<string[]>(activeDictNames)
  activeDictNamesRef.current = activeDictNames

  const priorityOrderRef = useRef<string[]>(priorityOrder)
  priorityOrderRef.current = priorityOrder

  // ── テーマ・文字色適用 ──────────────────────────────────────────────────

  useEffect(() => {
    if (!settings) return
    const theme = settings.display?.theme ?? 'washi'
    document.documentElement.dataset.theme = theme
    // エディタ本文色の上書き（空 = テーマ既定のまま。--kg-editor-text はエディタ内のみに作用）
    const isLightTheme = theme === 'light' || theme === 'washi'
    const customColor = isLightTheme
      ? (settings.display?.textColorLight ?? '')
      : (settings.display?.textColorDark ?? '')
    if (customColor) {
      document.documentElement.style.setProperty('--kg-editor-text', customColor)
    } else {
      document.documentElement.style.removeProperty('--kg-editor-text')
    }
  }, [settings])

  // ── フォント・折り返しを view へ即時反映するヘルパー ────────────────────
  // タブ切り替えで view.setState() を呼ぶと Compartment が初期値に戻るため、
  // setState の直後にもここを呼ぶ（settings 変化時の useEffect と同じ処理）

  const settingsRef = useRef<AppSettings | null>(settings)
  settingsRef.current = settings

  const applyDisplayToView = useCallback((view: EditorView, s: AppSettings) => {
    const wrapExt = s.display?.wordWrap !== false ? EditorView.lineWrapping : []
    view.dispatch({ effects: [
      fontCompartment.reconfigure(buildFontTheme(s)),
      wrapCompartment.reconfigure(wrapExt)
    ]})
  }, [])

  // タブを view に表示する一連操作（setState + 表示設定再適用 + ステータス更新）を不可分にまとめる
  const showTabInView = useCallback((view: EditorView, tab: Tab) => {
    view.setState(tab.editorState)
    const s = settingsRef.current
    if (s) applyDisplayToView(view, s)
    setStatusInfo(computeStatusInfo(tab.editorState, tab.sessionStartChars))
  }, [applyDisplayToView])

  // ── フォント・折り返し設定をエディタに反映 ──────────────────────────────

  useEffect(() => {
    const view = viewRef.current
    if (!view || !settings) return
    applyDisplayToView(view, settings)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings])  // settings 全体を監視（個別フィールドでは初回ロード時の view未生成を検出できない）

  // ── メニュー「表示」からのコマンドを受け取る ─────────────────────────────

  useEffect(() => {
    const off = window.api.onMenuDisplay((action, value) => {
      setSettings((prev) => {
        if (!prev) return prev
        const d = { ...prev.display }
        if (action === 'theme') d.theme = value as AppSettings['display']['theme']
        if (action === 'boldText') d.boldText = value as boolean
        if (action === 'wordWrap') d.wordWrap = value as boolean
        if (action === 'fontSizeUp') d.fontSize = Math.min(d.fontSize + 2, 40)
        if (action === 'fontSizeDown') d.fontSize = Math.max(d.fontSize - 2, 10)
        const next = { ...prev, display: d }
        window.api.settings.save(next)
        return next
      })
    })
    return off
  }, [])

  // ── タイトル（tabs / activeTabId の変化に追従）────────────────────────

  useEffect(() => {
    const activeTab = tabs.find((t) => t.id === activeTabId)
    if (!activeTab) { window.api.setTitle(APP_NAME); return }
    const name = activeTab.filePath ? basename(activeTab.filePath) : '無題'
    window.api.setTitle(`${APP_NAME} — ${name}${activeTab.dirty ? ' *' : ''}`)
  }, [tabs, activeTabId])

  // ── 設定の読み込み ────────────────────────────────────────────────────

  useEffect(() => {
    window.api.settings.load().then((s) =>
      setSettings({
        windowBounds: s.windowBounds,
        autosave: { ...s.autosave },
        dictSort: {
          byFrequency: s.dictSort?.byFrequency ?? DEFAULT_SETTINGS.dictSort.byFrequency,
          showCount: s.dictSort?.showCount ?? DEFAULT_SETTINGS.dictSort.showCount,
          maxSearchLen: s.dictSort?.maxSearchLen ?? DEFAULT_SETTINGS.dictSort.maxSearchLen
        },
        display: { ...DEFAULT_SETTINGS.display, ...s.display },
        dictPriorityOrder: s.dictPriorityOrder ?? [],
        defaultDictNames: s.defaultDictNames ?? []
      })
    )
  }, [])

  // ── 自動保存タイマー（settings が確定してから起動）─────────────────

  useEffect(() => {
    if (!settings?.autosave.enabled) return
    const ms = settings.autosave.intervalMinutes * 60 * 1000
    const timer = setInterval(async () => {
      const view = viewRef.current
      const activeId = activeTabIdRef.current
      for (const tab of tabsRef.current) {
        if (!tab.dirty || tab.missing) continue
        const content = tab.id === activeId && view
          ? view.state.doc.toString()
          : tab.editorState.doc.toString()
        if (!content.trim()) continue
        const baseName = tab.filePath ? basename(tab.filePath) : 'untitled'
        await window.api.autosave.save(content, baseName)
      }
    }, ms)
    return () => clearInterval(timer)
  }, [settings?.autosave.enabled, settings?.autosave.intervalMinutes])

  // ── 辞書一覧＋優先度（初回＋管理ウィンドウからの更新通知で再取得）────────

  useEffect(() => {
    Promise.all([
      window.api.dict.listDicts(),
      window.api.dict.getPriorityOrder()
    ]).then(([dicts, order]) => {
      setDictList(dicts)
      setPriorityOrder(order)
    })
    return window.api.dict.onListUpdated(() => {
      Promise.all([
        window.api.dict.listDicts(),
        window.api.dict.getPriorityOrder()
      ]).then(([dicts, order]) => {
        setDictList(dicts)
        setPriorityOrder(order)
        // 辞書削除に追随して各タブの有効辞書名を掃除（幽霊参照の除去＋新優先度で再ソート）。
        // dictNames 配列だけ差し替え、他フィールド（editorState/filePath/dirty 等）は触らない。
        setTabs((prev) =>
          prev.map((t) => ({
            ...t,
            dictNames: sortByPriority(t.dictNames.filter((n) => dicts.includes(n)), order)
          }))
        )
      })
    })
  }, [])

  // ── F11 集中モード / Ctrl++/- フォントサイズ ────────────────────────

  useEffect(() => {
    const handler = (e: KeyboardEvent): void => {
      if (e.key === 'F11') {
        e.preventDefault()
        setFocusMode((v) => !v)
        return
      }
      // Esc で集中モードを抜ける（Mac は F11 が Show Desktop と衝突し脱出不能になるための主救済）
      // モーダル/検索が開いている時は誤発火させない（それぞれの Esc 挙動を優先）
      if (e.key === 'Escape') {
        if (focusModeRef.current && !overlayOpenRef.current) {
          e.preventDefault()
          setFocusMode(false)
        }
        return
      }
      // Cmd/Ctrl++（= または +）/ Cmd/Ctrl+- でフォントサイズ変更
      // メニュー accelerator は Mac で '-' が発火しない既知の問題（F-2-7）があるため
      // renderer keydown に一本化し、メニュー項目からは accelerator を外している。
      if ((e.metaKey || e.ctrlKey) && !e.altKey) {
        if (e.key === '+' || e.key === '=') {
          e.preventDefault()
          setSettings((prev) => {
            if (!prev) return prev
            const next = { ...prev, display: { ...prev.display, fontSize: Math.min(prev.display.fontSize + 2, 40) } }
            window.api.settings.save(next)
            return next
          })
        } else if (e.key === '-') {
          e.preventDefault()
          setSettings((prev) => {
            if (!prev) return prev
            const next = { ...prev, display: { ...prev.display, fontSize: Math.max(prev.display.fontSize - 2, 10) } }
            window.api.settings.save(next)
            return next
          })
        }
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  // 集中モード解除時にエディタへフォーカスを戻す
  useEffect(() => {
    if (!focusMode) {
      setTimeout(() => viewRef.current?.focus(), 0)
    }
  }, [focusMode])

  // 集中モードの状態を main へ同期（「表示」メニューのチェック状態に反映）
  useEffect(() => {
    window.api.syncFocusMode(focusMode)
  }, [focusMode])

  // ── モーダルヘルパー ──────────────────────────────────────────────────

  const closePopup = useCallback(() => setPopup(null), [])

  const showInput = useCallback(
    (message: string, defaultValue?: string): Promise<string | null> =>
      new Promise((resolve) => {
        setModal({
          message,
          defaultValue,
          onOk: (val) => { setModal(null); resolve(val) }
        })
      }),
    []
  )

  const showConfirm = useCallback(
    (message: string): Promise<boolean> =>
      new Promise((resolve) => {
        setConfirm({
          message,
          onOk: () => { setConfirm(null); resolve(true) },
          onCancel: () => { setConfirm(null); resolve(false) }
        })
      }),
    []
  )

  const showFlash = useCallback((msg: string, durationMs = 2000) => {
    if (statusMsgTimerRef.current) clearTimeout(statusMsgTimerRef.current)
    setStatusMsg(msg)
    statusMsgTimerRef.current = setTimeout(() => setStatusMsg(null), durationMs)
  }, [])

  const showMultiUnsaved = useCallback(
    (tabs: UnsavedTabInfo[], autosaveEnabled: boolean): Promise<MultiUnsavedResult> =>
      new Promise((resolve) => {
        setMultiUnsaved({
          tabs,
          autosaveEnabled,
          onResult: (r) => { setMultiUnsaved(null); resolve(r) }
        })
      }),
    []
  )

  // ── 行番号ジャンプ ──────────────────────────────────────────────────────

  const handleLineJump = useCallback(async () => {
    const view = viewRef.current
    if (!view) return
    const input = await showInput('ジャンプ先の行番号を入力してください:')
    // Enter keydown がエディタに漏れないよう、次イベントループでフォーカス＋移動する
    setTimeout(() => {
      if (input) {
        const lineNum = parseInt(input, 10)
        if (!isNaN(lineNum)) {
          const doc = view.state.doc
          const clamped = Math.max(1, Math.min(lineNum, doc.lines))
          view.dispatch({
            selection: { anchor: doc.line(clamped).from },
            scrollIntoView: true
          })
        }
      }
      view.focus()
    }, 0)
  }, [showInput])

  const handleLineJumpRef = useRef(handleLineJump)
  handleLineJumpRef.current = handleLineJump

  // ── 変換候補ポップアップ ──────────────────────────────────────────────

  const calcPopupPos = useCallback((view: EditorView, candidatesCount: number): { top: number; left: number } => {
    const pos = view.state.selection.main.head
    const coords = view.coordsAtPos(pos)
    if (!coords) return { top: 0, left: 0 }
    // 実際の候補数から高さを計算（fontSize:15px + padding:4px×2 ≒ 28px/行）
    const ITEM_H = 28, POPUP_H_MAX = 320, POPUP_W = 180
    const actualH = Math.min(candidatesCount * ITEM_H + 2, POPUP_H_MAX)
    const viewRect = view.dom.getBoundingClientRect()
    let top = coords.bottom + 2
    let left = coords.left
    // 画面下端を超えるときだけ反転し、実高分だけ持ち上げる
    if (top + actualH > window.innerHeight - 8) top = coords.top - actualH - 2
    if (left + POPUP_W > viewRect.right - 4) left = Math.max(viewRect.left + 4, viewRect.right - POPUP_W - 4)
    return { top, left }
  }, [])

  const triggerSearch = useCallback(async (view: EditorView) => {
    if (isComposingRef.current) return
    const pos = view.state.selection.main.head
    const maxLen = settingsRef.current?.dictSort?.maxSearchLen ?? 10
    const textBefore = view.state.doc.sliceString(Math.max(0, pos - maxLen), pos)
    const result = await window.api.dict.getCandidates(textBefore)
    if (!result) { closePopup(); return }
    setPopup({
      candidates: result.candidates,
      reading: result.reading,
      selectedIndex: 0,
      position: calcPopupPos(view, result.candidates.length)
    })
  }, [closePopup, calcPopupPos])

  const confirmCandidate = useCallback((index: number) => {
    const view = viewRef.current
    const p = popupRef.current
    if (!view || !p) return
    const candidate = p.candidates[index]
    const { word, dictName } = candidate
    const pos = view.state.selection.main.head
    const from = pos - p.reading.length
    view.dispatch({
      changes: { from, to: pos, insert: word },
      selection: { anchor: from + word.length }
    })
    window.api.dict.recordUsage(dictName, p.reading, word)
    closePopup()
    view.focus()
  }, [closePopup])

  // extensions から参照するため ref 経由で最新コールバックを渡す
  const triggerSearchRef = useRef(triggerSearch)
  const confirmCandidateRef = useRef(confirmCandidate)
  const closePopupRef = useRef(closePopup)
  const handleQuickRegisterRef = useRef<() => void>(() => {})
  const openSearchRef = useRef<(withReplace: boolean) => void>(() => {})
  triggerSearchRef.current = triggerSearch
  confirmCandidateRef.current = confirmCandidate
  closePopupRef.current = closePopup

  openSearchRef.current = (withReplace: boolean) => {
    setShowSearch(true)
    setShowReplace(withReplace)
  }
  // 検索パネルを閉じる（×ボタン・入力欄の Esc・本文の Esc で共通）
  const closeSearchRef = useRef<() => void>(() => {})
  closeSearchRef.current = () => {
    setShowSearch(false)
    setShowReplace(false)
  }

  // ── 簡易登録（RegisterModal を使う） ────────────────────────────────

  const handleQuickRegister = useCallback(() => {
    const view = viewRef.current
    if (!view) return
    const { from, to } = view.state.selection.main
    if (from === to) return
    const selectedText = view.state.doc.sliceString(from, to)
    const currentDictNames = activeDictNamesRef.current
    setRegisterState({ selectedText, activeDictNames: currentDictNames })
  }, [])

  const handleRegisterOk = useCallback(async (targetDict: string, reading: string) => {
    const view = viewRef.current
    const registerInfo = registerState
    if (!registerInfo) return

    setRegisterState(null)

    // 辞書が存在しない場合は新規作成
    const allDicts = dictList
    let dictName = targetDict
    if (!allDicts.includes(targetDict)) {
      const ok = await window.api.dict.createDict(targetDict)
      if (!ok) { view?.focus(); return }
      setDictList((prev) => [...prev, targetDict].sort())
      dictName = targetDict
      // 新規作成した辞書をアクティブに追加
      const activeId = activeTabIdRef.current
      const tab = tabsRef.current.find((t) => t.id === activeId)
      if (tab && !tab.dictNames.includes(dictName)) {
        const newNames = sortByPriority([...tab.dictNames, dictName], priorityOrderRef.current)
        setTabs((prev) => prev.map((t) => t.id === activeId ? { ...t, dictNames: newNames } : t))
        await window.api.dict.setActiveDicts(newNames)
      }
    }

    await window.api.dict.addEntry(dictName, reading, [registerInfo.selectedText])
    view?.focus()
  }, [registerState, dictList])

  handleQuickRegisterRef.current = handleQuickRegister

  // ── 右クリックコンテキストメニュー ────────────────────────────────────────

  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    const view = viewRef.current
    const hasSelection = view ? !view.state.selection.main.empty : false
    window.api.contextMenu.show(hasSelection)
  }, [])

  useEffect(() => {
    return window.api.contextMenu.onDictRegister(() => {
      handleQuickRegisterRef.current()
    })
  }, [])

  // ── タブ操作 ─────────────────────────────────────────────────────────

  const makeNewTab = useCallback((overrideDictNames?: string[]): Tab => {
    const base = overrideDictNames ?? (settings?.defaultDictNames ?? [])
    return {
      id: newTabId(),
      filePath: null,
      editorState: EditorState.create({
        ...emptyDocInit(settingsRef.current?.display ?? DEFAULT_SETTINGS.display),
        extensions: extensionsRef.current!
      }),
      sessionStartChars: 0,
      dirty: false,
      missing: false,
      dictNames: sortByPriority(
        base.filter((n) => dictList.includes(n)),
        priorityOrderRef.current
      ).slice(0, MAX_ACTIVE_DICTS)
    }
  }, [settings, dictList])

  const makeMissingTab = useCallback((filePath: string, dictNames: string[]): Tab => ({
    id: newTabId(),
    filePath,
    editorState: EditorState.create({
      doc: '',
      extensions: [...extensionsRef.current!, EditorView.editable.of(false)]
    }),
    dirty: false,
    missing: true,
    dictNames,
    sessionStartChars: 0
  }), [])

  const switchTab = useCallback(async (newId: string) => {
    const view = viewRef.current
    const currentId = activeTabIdRef.current
    if (!view || newId === currentId) return

    const currentState = view.state
    if (currentId) {
      setTabs((prev) =>
        prev.map((t) => (t.id === currentId ? { ...t, editorState: currentState } : t))
      )
    }

    const newTab = tabsRef.current.find((t) => t.id === newId)
    if (!newTab) return

    setActiveTabId(newId)
    showTabInView(view, newTab)
    await window.api.dict.setActiveDicts(newTab.dictNames)
    closePopupRef.current()
    view.focus()
  }, [showTabInView])

  const closeTab = useCallback(async (id: string) => {
    const tab = tabsRef.current.find((t) => t.id === id)
    if (!tab) return

    if (tab.dirty) {
      const name = tab.filePath ? basename(tab.filePath) : '無題'
      const ok = await showConfirm(
        `「${name}」は保存されていません。\n閉じてよろしいですか？`
      )
      if (!ok) { viewRef.current?.focus(); return }
    }

    const currentTabs = tabsRef.current
    const idx = currentTabs.findIndex((t) => t.id === id)
    const remaining = currentTabs.filter((t) => t.id !== id)

    if (remaining.length === 0) {
      const freshSettings = await window.api.settings.load()
      const newTab = makeNewTab(freshSettings.defaultDictNames ?? [])
      setTabs([newTab])
      setActiveTabId(newTab.id)
      const v0 = viewRef.current
      if (v0) showTabInView(v0, newTab)
      await window.api.dict.setActiveDicts(newTab.dictNames)
      closePopupRef.current()
      viewRef.current?.focus()
      return
    }

    setTabs(remaining)
    if (id === activeTabIdRef.current) {
      const next = remaining[Math.min(idx, remaining.length - 1)]
      setActiveTabId(next.id)
      const v1 = viewRef.current
      if (v1) showTabInView(v1, next)
      await window.api.dict.setActiveDicts(next.dictNames)
      closePopupRef.current()
      viewRef.current?.focus()
    }
  }, [makeNewTab, showConfirm, showTabInView])

  // ── ファイル操作 ──────────────────────────────────────────────────────

  const openFileAsNewTab = useCallback(async (
    filePath: string,
    content: string,
    dictNames: string[] = []
  ) => {
    const state = EditorState.create({ doc: content, extensions: extensionsRef.current! })
    const sessionStartChars = content.replace(/\s/g, '').length
    const newTab: Tab = {
      id: newTabId(), filePath, editorState: state,
      dirty: false, missing: false, dictNames,
      sessionStartChars
    }
    const view = viewRef.current
    const currentId = activeTabIdRef.current
    const currentState = view?.state

    setTabs((prev) => {
      const updated = currentState && currentId
        ? prev.map((t) => (t.id === currentId ? { ...t, editorState: currentState } : t))
        : prev
      return [...updated, newTab]
    })
    setActiveTabId(newTab.id)
    if (view) showTabInView(view, newTab)
    await window.api.dict.setActiveDicts(dictNames)
    closePopupRef.current()
    view?.focus()
  }, [showTabInView])

  const handleNew = useCallback(async () => {
    const freshSettings = await window.api.settings.load()
    const newTab = makeNewTab(freshSettings.defaultDictNames ?? [])
    const view = viewRef.current
    const currentId = activeTabIdRef.current
    const currentState = view?.state

    setTabs((prev) => {
      const updated = currentState && currentId
        ? prev.map((t) => (t.id === currentId ? { ...t, editorState: currentState } : t))
        : prev
      return [...updated, newTab]
    })
    setActiveTabId(newTab.id)
    if (view) showTabInView(view, newTab)
    await window.api.dict.setActiveDicts(newTab.dictNames)
    closePopupRef.current()
    view?.focus()
  }, [makeNewTab, showTabInView])

  const handleOpen = useCallback(async () => {
    const result = await window.api.openFile()
    if (!result) return
    if ('error' in result) { showFlash('ファイルを開けませんでした。権限を確認してください'); return }

    const existing = tabsRef.current.find((t) => t.filePath === result.path)
    if (existing) { switchTab(existing.id); return }

    await openFileAsNewTab(result.path, result.content)
  }, [switchTab, openFileAsNewTab, showFlash])

  const handleSave = useCallback(async () => {
    const view = viewRef.current
    const activeId = activeTabIdRef.current
    const activeTab = tabsRef.current.find((t) => t.id === activeId)
    if (!view || !activeTab || activeTab.missing) return

    const content = view.state.doc.toString()
    if (!activeTab.filePath) {
      const result = await window.api.saveFileAs(content)
      if (!result || !result.success) {
        showFlash('保存に失敗しました。書き込み権限を確認してください')
        return
      }
      setTabs((prev) =>
        prev.map((t) => (t.id === activeId ? { ...t, filePath: result.path, dirty: false } : t))
      )
    } else {
      const result = await window.api.saveFile(activeTab.filePath, content)
      if (!result.success) {
        showFlash('保存に失敗しました。書き込み権限を確認してください')
        return
      }
      setTabs((prev) => prev.map((t) => (t.id === activeId ? { ...t, dirty: false } : t)))
      showFlash('保存しました')
      if (saveFlashTimerRef.current) clearTimeout(saveFlashTimerRef.current)
      setSaveFlash(true)
      saveFlashTimerRef.current = setTimeout(() => setSaveFlash(false), 1500)
    }
  }, [showFlash])

  const handleSaveAs = useCallback(async () => {
    const view = viewRef.current
    const activeId = activeTabIdRef.current
    const activeTab = tabsRef.current.find((t) => t.id === activeId)
    if (!view || !activeTab || activeTab.missing) return

    const result = await window.api.saveFileAs(view.state.doc.toString())
    if (!result || !result.success) {
      if (result && !result.success) showFlash('保存に失敗しました。書き込み権限を確認してください')
      return
    }
    setTabs((prev) =>
      prev.map((t) => (t.id === activeId ? { ...t, filePath: result.path, dirty: false } : t))
    )
  }, [])

  const handleOpenFromAutosave = useCallback(async (content: string) => {
    const state = EditorState.create({ doc: content, extensions: extensionsRef.current! })
    const newTab: Tab = {
      id: newTabId(), filePath: null, editorState: state,
      dirty: true, missing: false, dictNames: [],
      sessionStartChars: content.replace(/\s/g, '').length
    }
    const view = viewRef.current
    const currentId = activeTabIdRef.current
    const currentState = view?.state
    setTabs((prev) => {
      const updated = currentState && currentId
        ? prev.map((t) => (t.id === currentId ? { ...t, editorState: currentState } : t))
        : prev
      return [...updated, newTab]
    })
    setActiveTabId(newTab.id)
    if (view) showTabInView(view, newTab)
    await window.api.dict.setActiveDicts([])
    closePopupRef.current()
    view?.focus()
  }, [showTabInView])

  // ── 辞書トグル（チェックボックスドロップダウンから呼ばれる）───────────────

  const handleDictToggle = useCallback(async (name: string, checked: boolean) => {
    const activeId = activeTabIdRef.current
    const tab = tabsRef.current.find((t) => t.id === activeId)
    if (!tab) return

    let newNames: string[]
    if (checked) {
      if (tab.dictNames.length >= MAX_ACTIVE_DICTS) return
      newNames = sortByPriority([...tab.dictNames, name], priorityOrderRef.current)
    } else {
      newNames = tab.dictNames.filter((n) => n !== name)
    }

    setTabs((prev) => prev.map((t) => (t.id === activeId ? { ...t, dictNames: newNames } : t)))
    await window.api.dict.setActiveDicts(newNames)
    closePopupRef.current()
    viewRef.current?.focus()
  }, [])

  // ── メニューイベント ──────────────────────────────────────────────────

  useEffect(() => {
    const off1 = window.api.onMenuNew(handleNew)
    const off2 = window.api.onMenuOpen(handleOpen)
    const off3 = window.api.onMenuSave(handleSave)
    const off4 = window.api.onMenuSaveAs(handleSaveAs)
    const off5 = window.api.onMenuSettings(() => setShowSettings(true))
    const off6 = window.api.onMenuAutosaveRestore(() => setShowAutosaveRestore(true))
    const off7 = window.api.onMenuShortcuts(() => setShowShortcuts(true))
    const off8 = window.api.onMenuAbout(() => setShowAbout(true))
    const off9 = window.api.onMenuCloseTab(() => {
      const id = activeTabIdRef.current
      if (id) closeTab(id)
    })
    const off10 = window.api.onMenuToggleFocusMode(() => setFocusMode((v) => !v))
    return () => { off1(); off2(); off3(); off4(); off5(); off6(); off7(); off8(); off9(); off10() }
  }, [handleNew, handleOpen, handleSave, handleSaveAs, closeTab])

  // ── 起動ファイル／2重起動でファイルを1つタブとして開く ────────────────
  // 既存タブなら switch、無ければ open、読めなければ missing タブ。
  // knownTabs は「まだ tabsRef に反映されていない復元タブ」を重複判定に含めるための追加集合
  // （復元直後の flush では setTabs 直後で tabsRef が未更新なため）。
  const openIncomingFilePath = useCallback(async (filePath: string, knownTabs: Tab[] = []) => {
    const existing =
      tabsRef.current.find((t) => t.filePath === filePath) ??
      knownTabs.find((t) => t.filePath === filePath)
    if (existing) { switchTab(existing.id); return }

    const fileData = await window.api.openFilePath(filePath)
    if (fileData) {
      await openFileAsNewTab(filePath, fileData.content)
    } else {
      const missingTab = makeMissingTab(filePath, [])
      const view = viewRef.current
      const currentId = activeTabIdRef.current
      const currentState = view?.state
      setTabs((prev) => {
        const updated = currentState && currentId
          ? prev.map((t) => (t.id === currentId ? { ...t, editorState: currentState } : t))
          : prev
        return [...updated, missingTab]
      })
      setActiveTabId(missingTab.id)
      if (view) showTabInView(view, missingTab)
      await window.api.dict.setActiveDicts([])
      closePopupRef.current()
      view?.focus()
    }
  }, [switchTab, openFileAsNewTab, makeMissingTab, showTabInView])

  // 非同期（復元 effect）から最新参照するための ref
  const openIncomingFilePathRef = useRef(openIncomingFilePath)
  openIncomingFilePathRef.current = openIncomingFilePath

  // ── ファイルのドロップ：新しいタブで開く（今のタブの本文には触らない） ──────
  // openIncomingFilePath と同じ流れ（既存タブなら切替／無ければ「開く」と同じ読み込み＝文字コード自動判定）。
  // ただし読めなかったら missing タブを作らず 'failed' を返す（呼び元が flash でまとめて知らせる）。
  const openDroppedFilePath = useCallback(async (
    filePath: string
  ): Promise<'opened' | 'switched' | 'same' | 'failed'> => {
    const existing = tabsRef.current.find((t) => t.filePath === filePath)
    if (existing) {
      if (existing.id === activeTabIdRef.current) return 'same'
      await switchTab(existing.id)
      return 'switched'
    }
    const fileData = await window.api.openFilePath(filePath)
    if (!fileData) return 'failed'
    await openFileAsNewTab(filePath, fileData.content)
    return 'opened'
  }, [switchTab, openFileAsNewTab])

  const handleFileDrop = useCallback(async (paths: string[]) => {
    closePopupRef.current()
    const { open, rejected } = splitDroppedPaths(paths)
    const failed: string[] = []
    for (const p of open) {
      const prevId = activeTabIdRef.current
      const r = await openDroppedFilePath(p)
      if (r === 'failed') { failed.push(basename(p)); continue }
      // 次のファイルを開く前に、React が新しいタブを反映し終える（activeTabIdRef が進む）のを待つ。
      // 古い activeTabIdRef のまま次を開くと、表示中の本文を元のタブへ書き戻してしまうため（安全側の待ち）
      for (let i = 0; i < 50 && r !== 'same' && activeTabIdRef.current === prevId; i++) {
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    }
    const msgs: string[] = []
    if (failed.length > 0) msgs.push(`ファイルを開けませんでした：${failed.join('、')}`)
    if (rejected.length > 0) msgs.push('テキストファイル（.txt / .md）をドロップしてください')
    if (msgs.length > 0) showFlash(msgs.join('　'), 3000)
  }, [openDroppedFilePath, showFlash])

  const handleFileDropRef = useRef(handleFileDrop)
  handleFileDropRef.current = handleFileDrop

  // メイン窓のどこに落としても同じ（エディタ・タブ列・ツールバー・ステータスバー）。
  // 横取りするのは「ファイル」が運ばれてきたときだけ＝文字のドラッグは既定どおり。
  // エディタ上の drop は CodeMirror の domEventHandlers で既定（中身の貼り付け）だけ止め、ここへバブルさせて開く。
  useEffect(() => {
    const isFileDrag = (e: DragEvent): boolean => !!e.dataTransfer?.types.includes('Files')
    const onDragOver = (e: DragEvent): void => { if (isFileDrag(e)) e.preventDefault() }
    const onDrop = (e: DragEvent): void => {
      if (!isFileDrag(e)) return
      e.preventDefault()
      // files は drop イベント中にしか読めないので、ここで同期的にパスへ変換する
      const paths = Array.from(e.dataTransfer?.files ?? []).map((f) => window.api.getDroppedFilePath(f))
      handleFileDropRef.current(paths)
    }
    document.addEventListener('dragover', onDragOver)
    document.addEventListener('drop', onDrop)
    return () => {
      document.removeEventListener('dragover', onDragOver)
      document.removeEventListener('drop', onDrop)
    }
  }, [])

  // ── 起動ファイル／2重起動でファイルを受け取る ───────────────────────────

  useEffect(() => {
    return window.api.onAppOpenFile((filePath: string) => {
      // セッション復元が終わるまでは open せずキューへ退避（復元の全置換で潰されるのを防ぐ）。
      // 復元完了後は finishRestore が非破壊 append で開く。起動中(second-instance)は復元済み＝即 open。
      if (!sessionRestoredRef.current) {
        pendingOpenPathsRef.current.push(filePath)
        return
      }
      openIncomingFilePath(filePath)
    })
  }, [openIncomingFilePath])

  // ── ウィンドウを閉じる前にセッション保存 ─────────────────────────────

  useEffect(() => {
    return window.api.onBeforeClose(async () => {
      const view = viewRef.current
      const currentId = activeTabIdRef.current
      const allTabs = tabsRef.current
      const autosaveEnabled = settingsRef.current?.autosave.enabled ?? true

      // 閉じる前に全ダーティタブを autosave へ明示 flush
      for (const tab of allTabs) {
        if (!tab.dirty || tab.missing) continue
        const content = tab.id === currentId && view
          ? view.state.doc.toString()
          : tab.editorState.doc.toString()
        if (!content.trim()) continue
        const baseName = tab.filePath ? basename(tab.filePath) : '無題'
        await window.api.autosave.save(content, baseName)
      }

      // 未保存タブの確認
      const dirtyTabs = allTabs.filter((t) => t.dirty && !t.missing)
      if (dirtyTabs.length === 1) {
        const tab = dirtyTabs[0]
        const name = tab.filePath ? basename(tab.filePath) : '無題'
        const ok = await showConfirm(`「${name}」は保存されていません。\n閉じてよろしいですか？`)
        if (!ok) return   // キャンセル → 閉じない
      } else if (dirtyTabs.length >= 2) {
        const unsavedInfos: UnsavedTabInfo[] = dirtyTabs.map((t) => ({
          id: t.id,
          name: t.filePath ? basename(t.filePath) : '無題',
          filePath: t.filePath
        }))
        const result = await showMultiUnsaved(unsavedInfos, autosaveEnabled)

        if (result.action === 'cancel') return   // キャンセル → 閉じない

        if (result.action === 'saveSelected' && result.idsToSave.length > 0) {
          // チェックされたファイルパスありタブを保存
          for (const id of result.idsToSave) {
            const tab = allTabs.find((t) => t.id === id)
            if (!tab?.filePath) continue
            const content = tab.id === currentId && view
              ? view.state.doc.toString()
              : tab.editorState.doc.toString()
            await window.api.saveFile(tab.filePath, content)
          }
        }

        // autosave オフ＋無題ダーティタブがある場合の強い警告
        if (!autosaveEnabled && dirtyTabs.some((t) => !t.filePath)) {
          const ok = await showConfirm(
            '自動保存が無効のため、無題のタブの変更は失われます。\n本当に閉じてよろしいですか？'
          )
          if (!ok) return
        }
      }

      // セッション保存 → 閉じる
      const sessionTabs = allTabs.map((t) => {
        const state = t.id === currentId && view ? view.state : t.editorState
        return {
          filePath: t.filePath,
          cursorPos: state.selection.main.head,
          dictNames: t.dictNames
        }
      })
      const activeIdx = Math.max(0, allTabs.findIndex((t) => t.id === currentId))
      await window.api.saveSession({ tabs: sessionTabs, activeTabIndex: activeIdx })
      window.api.confirmClose()
    })
  }, [showConfirm, showMultiUnsaved])

  // ── CodeMirror 初期化 ＋ セッション復元 ──────────────────────────────

  useEffect(() => {
    if (!editorRef.current) return

    const onUpdate = EditorView.updateListener.of((update) => {
      // dirty フラグ
      if (update.docChanged) {
        const activeId = activeTabIdRef.current
        const activeTab = tabsRef.current.find((t) => t.id === activeId)
        const disp = settingsRef.current?.display
        if (activeTab && !activeTab.missing) {
          if (disp?.autoIndent && activeTab.filePath === null) {
            // 字下げ ON の無題タブは「空／字下げ1文字だけ」を空とみなし、dirty を内容に追従させる。
            // 大きな未保存原稿での toString を避けるため、長さ1以下のときだけ内容を見る。
            const empty = update.state.doc.length <= 1 &&
              isUntitledDocEmpty(update.state.doc.toString(), disp)
            const nextDirty = !empty
            if (nextDirty !== activeTab.dirty) {
              setTabs((prev) =>
                prev.map((t) => (t.id === activeId ? { ...t, dirty: nextDirty } : t))
              )
            }
          } else if (!activeTab.dirty) {
            // 従来どおり（OFF・名前付きタブ）：一度だけ dirty=true に立てる
            setTabs((prev) =>
              prev.map((t) => (t.id === activeId ? { ...t, dirty: true } : t))
            )
          }
        }
      }

      // ステータスバー更新
      if (update.docChanged || update.selectionSet) {
        const activeId = activeTabIdRef.current
        const activeTab = tabsRef.current.find((t) => t.id === activeId)
        setStatusInfo(computeStatusInfo(update.state, activeTab?.sessionStartChars ?? 0))
      }
    })

    const popupKeymap = keymap.of([
      {
        key: 'ArrowDown',
        run: () => {
          if (!popupRef.current) return false
          setPopup((p) =>
            p ? { ...p, selectedIndex: (p.selectedIndex + 1) % p.candidates.length } : null
          )
          return true
        }
      },
      {
        key: 'ArrowUp',
        run: () => {
          if (!popupRef.current) return false
          setPopup((p) =>
            p
              ? { ...p, selectedIndex: (p.selectedIndex - 1 + p.candidates.length) % p.candidates.length }
              : null
          )
          return true
        }
      },
      {
        key: 'Enter',
        run: () => {
          if (!popupRef.current) return false
          confirmCandidateRef.current(popupRef.current.selectedIndex)
          return true
        }
      },
      {
        key: 'Escape',
        run: () => {
          if (!popupRef.current) return false
          closePopupRef.current()
          return true
        }
      },
      // 本文フォーカス時の Esc で検索パネルを閉じる（上の候補ポップアップの Escape が先に評価される）。
      // 集中モード中・モーダル等が開いている間は false＝既存の Esc 挙動（集中モード脱出＝Bug3）に任せる
      {
        key: 'Escape',
        run: () => {
          if (popupRef.current || focusModeRef.current || overlayOpenRef.current) return false
          if (!showSearchRef.current) return false
          closeSearchRef.current()
          return true
        }
      },
      {
        key: 'Mod-d',
        run: () => { handleQuickRegisterRef.current(); return true }
      }
    ])

    // Ctrl+F / Ctrl+H / Ctrl+G を最高優先で奪う（search() の組み込みバインドより先）
    const searchKeymap = Prec.highest(keymap.of([
      {
        key: 'Mod-f',
        run: () => { openSearchRef.current(false); return true }
      },
      {
        key: 'Mod-h',
        run: () => { openSearchRef.current(true); return true }
      },
      {
        key: 'Mod-g',
        run: () => { handleLineJumpRef.current(); return true }
      }
    ]))

    const domHandlers = EditorView.domEventHandlers({
      compositionstart: () => { isComposingRef.current = true; return false },
      compositionend: (_e, view) => {
        isComposingRef.current = false
        setTimeout(() => triggerSearchRef.current(view), 0)
        return false
      },
      keyup: (e, view) => {
        const skip = ['ArrowUp', 'ArrowDown', 'Enter', 'Escape', 'Tab']
        if (!isComposingRef.current && !skip.includes(e.key)) {
          triggerSearchRef.current(view)
        }
        return false
      },
      // ファイルのドロップ：CodeMirror の既定（ファイル中身をカーソル位置へ貼り付け）を止める。true を返すと
      // CodeMirror が preventDefault し、イベントは document へバブルして新しいタブで開かれる（App の drop リスナー）。
      // 文字のドラッグ（Files を含まない）は false＝既定の移動・挿入のまま
      drop: (e) => !!e.dataTransfer?.types.includes('Files')
    })

    // Enter：字下げ設定 OFF なら素の改行（＝従来と完全一致）。ON なら改行後に字下げ1文字を挿入。
    // popupKeymap の Enter が precedence 上位のため、候補ポップアップ表示中はここに来ない（候補確定のまま）。
    const insertNewlineWithIndent = (view: EditorView): boolean => {
      const disp = settingsRef.current?.display
      if (!disp?.autoIndent) return insertNewline(view)
      const ch = indentChar(disp.autoIndentWidth)
      view.dispatch({ ...view.state.replaceSelection('\n' + ch), scrollIntoView: true })
      return true
    }

    const sharedExtensions: Extension[] = [
      history(),
      lineNumbers(),
      highlightActiveLine(),
      searchKeymap,
      popupKeymap,
      keymap.of([{ key: 'Enter', run: insertNewlineWithIndent }]),
      keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
      // @codemirror/search: ハイライト機構のみ使用。パネルUIはカスタムReactパネルで代替
      search({ createPanel: () => ({ dom: document.createElement('div') }) }),
      onUpdate,
      domHandlers,
      // フォント・太字は設定に応じて動的再構成
      fontCompartment.of(buildFontTheme(null)),
      // 折り返しは設定に応じて動的再構成（既定: on）
      wrapCompartment.of(EditorView.lineWrapping)
    ]
    extensionsRef.current = sharedExtensions

    const initialTab: Tab = {
      id: newTabId(),
      filePath: null,
      editorState: EditorState.create({ doc: '', extensions: sharedExtensions }),
      dirty: false,
      missing: false,
      dictNames: [],
      sessionStartChars: 0
    }

    const view = new EditorView({ state: initialTab.editorState, parent: editorRef.current })
    viewRef.current = view
    setTabs([initialTab])
    setActiveTabId(initialTab.id)

    // 復元の全終了経路で呼ぶ：復元完了フラグを立て、保留中の起動ファイルを非破壊 append で開く。
    // knownTabs（復元タブ）にも重複判定を掛ける（setTabs 直後は tabsRef が未更新のため）。
    const finishRestore = async (knownTabs: Tab[]): Promise<void> => {
      sessionRestoredRef.current = true
      const pending = pendingOpenPathsRef.current
      pendingOpenPathsRef.current = []
      for (const p of pending) {
        await openIncomingFilePathRef.current(p, knownTabs)
      }
    }

    // セッション復元（案A：完了まで起動ファイル open を保留 → 完了後に非破壊 append）。
    // try/finally で「全ての終了経路」（早期 return(a)(b)／正常(c)／loadSession reject(d)）を
    // 必ず finishRestore に通す。1経路でも漏らすと、そのケースで保留した起動ファイルが永久に開かれない。
    let restoredForFlush: Tab[] = []
    ;(async () => {
      try {
        // 起動時は settingsRef がまだ null のことがあるため、字下げ判定用に設定を直接読む。
        const [session, startupSettings] = await Promise.all([
          window.api.loadSession(),
          window.api.settings.load()
        ])
        const startupDisp = startupSettings.display

        if (!session || session.tabs.length === 0) {
          // セッション無し（初回起動 等）＝初期タブが残る。字下げ ON ならその初期タブを字下げ済みにする。
          // setState はトランザクションを発行しないため dirty は false のまま（＝空扱い）。
          if (startupDisp.autoIndent) {
            const st = EditorState.create({ ...emptyDocInit(startupDisp), extensions: sharedExtensions })
            view.setState(st)
            setTabs((prev) => prev.map((t) => (t.id === initialTab.id ? { ...t, editorState: st } : t)))
          }
          view.focus()
          return
        }

        // self-heal: session.json に焼き付いた幽霊辞書（実在しない辞書名）を復元時に落とす。
        // dictList(state) は別 effect で遅延ロードされ順序保証が無いため、権威ある一覧を直接取得する。
        const existingDicts = await window.api.dict.listDicts()

        const restoredTabs: Tab[] = []
        for (const st of session.tabs) {
          // M7移行: 旧セッション dictName(単一) → dictNames(配列) に変換
          const dictNames: string[] = (Array.isArray(st.dictNames)
            ? st.dictNames
            : st.dictName ? [st.dictName] : []
          ).filter((n) => existingDicts.includes(n)).slice(0, MAX_ACTIVE_DICTS)

          if (!st.filePath) {
            // 無題タブの内容はセッションに保存されない＝復元時は常に空。字下げ ON なら字下げ済みで始める。
            restoredTabs.push({
              id: newTabId(), filePath: null,
              editorState: EditorState.create({ ...emptyDocInit(startupDisp), extensions: sharedExtensions }),
              dirty: false, missing: false, dictNames,
              sessionStartChars: 0
            })
          } else {
            const fileData = await window.api.openFilePath(st.filePath)
            if (fileData) {
              restoredTabs.push({
                id: newTabId(), filePath: st.filePath,
                editorState: EditorState.create({
                  doc: fileData.content,
                  extensions: sharedExtensions,
                  selection: { anchor: Math.min(st.cursorPos, fileData.content.length) }
                }),
                dirty: false, missing: false, dictNames,
                sessionStartChars: fileData.content.replace(/\s/g, '').length
              })
            } else {
              restoredTabs.push({
                id: newTabId(), filePath: st.filePath,
                editorState: EditorState.create({
                  doc: '',
                  extensions: [...sharedExtensions, EditorView.editable.of(false)]
                }),
                dirty: false, missing: true, dictNames,
                sessionStartChars: 0
              })
            }
          }
        }

        if (restoredTabs.length === 0) { view.focus(); return }
        // 復元タブが確定したので、flush 時の重複判定に使えるよう控えておく
        restoredForFlush = restoredTabs

        const activeIdx = Math.min(session.activeTabIndex, restoredTabs.length - 1)
        const activeTab = restoredTabs[activeIdx]

        setTabs(restoredTabs)
        setActiveTabId(activeTab.id)
        showTabInView(view, activeTab)
        await window.api.dict.setActiveDicts(activeTab.dictNames)
        view.focus()
      } finally {
        // ★全終了経路で必ず通る。finishRestore は setTabs の後に走るため、
        // flush の append は復元タブの後ろに正しく積まれる。
        await finishRestore(restoredForFlush)
      }
    })()

    return () => view.destroy()
  }, [])

  // ── 描画 ──────────────────────────────────────────────────────────────

  const displaySettings = settings?.display ?? { theme: 'light', showWritingStats: false, wordGoal: 0 }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', margin: 0, background: 'var(--kg-bg-primary)', color: 'var(--kg-text-primary)' }}>

      {/* タブバー（集中モードでは非表示） */}
      {!focusMode && (
        <div style={{
          display: 'flex', alignItems: 'stretch',
          background: 'var(--kg-bg-tertiary)', borderBottom: '1px solid var(--kg-border-strong)',
          overflowX: 'auto', flexShrink: 0, minHeight: 34
        }}>
          {tabs.map((tab) => {
            const name = tab.filePath ? basename(tab.filePath) : '無題'
            const isActive = tab.id === activeTabId
            return (
              <div
                key={tab.id}
                onClick={() => switchTab(tab.id)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 5,
                  padding: '5px 10px 5px 12px',
                  background: isActive ? 'var(--kg-tab-active)' : 'transparent',
                  borderRight: '1px solid var(--kg-border-strong)',
                  cursor: 'pointer', fontSize: 13,
                  color: tab.missing ? 'var(--kg-missing-text)' : 'var(--kg-text-primary)',
                  whiteSpace: 'nowrap',
                  boxShadow: isActive ? 'inset 0 2px 0 var(--kg-accent)' : 'none',
                  userSelect: 'none'
                }}
              >
                {tab.missing && <span title="ファイルが見つかりません">⚠</span>}
                <span>{name}{tab.dirty ? ' *' : ''}</span>
                <span
                  onClick={(e) => { e.stopPropagation(); closeTab(tab.id) }}
                  title="閉じる"
                  style={{
                    marginLeft: 3, fontSize: 15, lineHeight: 1,
                    color: 'var(--kg-text-muted)', cursor: 'pointer', padding: '1px 3px',
                    borderRadius: 3
                  }}
                >×</span>
              </div>
            )
          })}
          <button
            onClick={handleNew}
            title="新しいタブ (Ctrl+N)"
            style={{
              background: 'none', border: 'none', cursor: 'pointer',
              padding: '4px 12px', fontSize: 20, color: 'var(--kg-text-secondary)',
              lineHeight: 1, alignSelf: 'center'
            }}
          >+</button>
        </div>
      )}

      {/* ツールバー（集中モードでは非表示）*/}
      {/* 構成: [新規][開く][保存] | [検索][集中][設定] | 辞書DD（最右端） */}
      {!focusMode && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 2,
          padding: '3px 8px', background: 'var(--kg-bg-secondary)', borderBottom: '1px solid var(--kg-border)',
          fontSize: '13px', flexShrink: 0
        }}>
          {/* 左グループ: ファイル操作 */}
          <button onClick={handleNew} title="新規 (Ctrl+N)" aria-label="新規" className="kg-tb-btn">
            <TbIcon paths={ICONS.fileNew} aria-hidden />
          </button>
          <button onClick={handleOpen} title="開く (Ctrl+O)" aria-label="開く" className="kg-tb-btn">
            <TbIcon paths={ICONS.folderOpen} aria-hidden />
          </button>
          <button
            onClick={handleSave}
            title="保存 (Ctrl+S)"
            aria-label="保存"
            className="kg-tb-btn"
            style={saveFlash ? { color: 'var(--kg-accent)' } : undefined}
          >
            <TbIcon paths={saveFlash ? ICONS.check : ICONS.save} aria-hidden />
          </button>

          {/* セパレータ */}
          <div style={{ width: 1, height: 18, background: 'var(--kg-border-strong)', margin: '0 6px', flexShrink: 0 }} />

          {/* 中グループ: 表示操作 */}
          <button
            onClick={() => openSearchRef.current(false)}
            title="検索 (Ctrl+F)"
            aria-label="検索"
            className="kg-tb-btn"
          ><TbIcon paths={ICONS.search} aria-hidden /></button>
          <button
            onClick={() => setFocusMode((v) => !v)}
            title="集中モード (F11)"
            aria-label="集中モード"
            className="kg-tb-btn"
          ><TbIcon paths={ICONS.maximize} aria-hidden /></button>
          <button
            onClick={() => setShowSettings(true)}
            title="設定 (Ctrl+,)"
            aria-label="設定"
            className="kg-tb-btn"
          ><TbIcon paths={ICONS.settings} aria-hidden /></button>

          {/* セパレータ */}
          <div style={{ width: 1, height: 18, background: 'var(--kg-border-strong)', margin: '0 6px', flexShrink: 0 }} />

          {/* 辞書ドロップダウン（固定ボタンの右隣・可変幅を端に隔離） */}
          <DictSelector
            dictList={dictList}
            priorityOrder={priorityOrder}
            activeDictNames={activeDictNames}
            onToggle={handleDictToggle}
            onOpenManager={() => window.api.dict.openManager()}
          />
        </div>
      )}

      {/* 検索・置換パネル（集中モードでは CSS で非表示。アンマウントしない=F11 でフォーカスが奪われない） */}
      <div style={{ display: focusMode ? 'none' : undefined }}>
        <SearchPanel
          viewRef={viewRef}
          show={showSearch}
          showReplace={showReplace}
          onToggleReplace={() => setShowReplace((v) => !v)}
          onClose={() => closeSearchRef.current()}
        />
      </div>

      {/* エディタ本体 */}
      <div style={{ flex: 1, overflow: 'hidden', position: 'relative' }}>
        <div ref={editorRef} style={{ width: '100%', height: '100%' }} onContextMenu={handleContextMenu} />

        {/* 集中モード中のヒント */}
        {focusMode && (
          <div style={{
            position: 'absolute', bottom: 8, right: 12,
            fontSize: 11, color: 'var(--kg-text-muted)', pointerEvents: 'none'
          }}>
            Esc で終了
          </div>
        )}

        {/* ファイルが見つからない場合のオーバーレイ */}
        {activeTab?.missing && (
          <div style={{
            position: 'absolute', inset: 0,
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
            background: 'var(--kg-bg-secondary)', color: 'var(--kg-text-secondary)'
          }}>
            <div style={{ fontSize: 40, marginBottom: 12 }}>⚠</div>
            <div style={{ fontWeight: 'bold', marginBottom: 8, color: 'var(--kg-missing-text)', fontSize: 15 }}>
              ファイルが見つかりませんでした
            </div>
            <div style={{ color: 'var(--kg-text-muted)', fontSize: 13, marginBottom: 6, maxWidth: 500, textAlign: 'center', wordBreak: 'break-all' }}>
              {activeTab.filePath}
            </div>
            <div style={{ color: 'var(--kg-text-muted)', fontSize: 12 }}>
              ファイルが移動または削除された可能性があります
            </div>
          </div>
        )}
      </div>

      {/* ステータスバー（集中モードでは非表示） */}
      {!focusMode && (
        <StatusBar
          info={statusInfo}
          showWritingStats={displaySettings.showWritingStats}
          wordGoal={displaySettings.wordGoal}
          onLineJump={handleLineJump}
          flashMessage={statusMsg}
        />
      )}

      {/* 変換候補ポップアップ */}
      {popup && (
        <CandidatePopup
          candidates={popup.candidates.map((c) => c.word)}
          selectedIndex={popup.selectedIndex}
          position={popup.position}
          onSelect={confirmCandidate}
        />
      )}

      {/* 辞書登録モーダル（Ctrl+D / 右クリック） */}
      {registerState && (
        <RegisterModal
          selectedText={registerState.selectedText}
          activeDictNames={registerState.activeDictNames}
          allDictNames={dictList}
          onOk={handleRegisterOk}
          onCancel={() => { setRegisterState(null); viewRef.current?.focus() }}
        />
      )}

      {/* 入力モーダル */}
      {modal && (
        <InputModal
          message={modal.message}
          defaultValue={modal.defaultValue}
          onOk={modal.onOk}
          onCancel={() => { setModal(null); viewRef.current?.focus() }}
        />
      )}

      {/* 確認モーダル */}
      {confirm && (
        <ConfirmModal
          message={confirm.message}
          onOk={confirm.onOk}
          onCancel={confirm.onCancel}
        />
      )}

      {/* 設定モーダル */}
      {showSettings && (
        <SettingsModal
          dictList={dictList}
          priorityOrder={priorityOrder}
          onClose={() => setShowSettings(false)}
          onSave={(newSettings) => setSettings(newSettings)}
        />
      )}

      {/* 自動保存から復元モーダル */}
      {showAutosaveRestore && (
        <AutosaveRestoreModal
          onClose={() => setShowAutosaveRestore(false)}
          onOpen={handleOpenFromAutosave}
        />
      )}

      {/* 複数未保存ファイル選択保存モーダル */}
      {multiUnsaved && (
        <MultiUnsavedModal
          tabs={multiUnsaved.tabs}
          autosaveEnabled={multiUnsaved.autosaveEnabled}
          onResult={multiUnsaved.onResult}
        />
      )}

      {/* ショートカット一覧 */}
      {showShortcuts && <ShortcutModal onClose={() => setShowShortcuts(false)} />}

      {/* このアプリについて */}
      {showAbout && <AboutModal onClose={() => setShowAbout(false)} />}
    </div>
  )
}

export default App
