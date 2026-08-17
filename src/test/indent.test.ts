import { describe, it, expect } from 'vitest'
import { indentChar, isUntitledDocEmpty, emptyDocInit } from '../shared/indent'

describe('indentChar', () => {
  it('full は全角スペース U+3000', () => {
    expect(indentChar('full')).toBe('　')
    expect(indentChar('full').charCodeAt(0)).toBe(0x3000)
  })
  it('half は半角スペース U+0020', () => {
    expect(indentChar('half')).toBe(' ')
    expect(indentChar('half').charCodeAt(0)).toBe(0x0020)
  })
})

describe('isUntitledDocEmpty', () => {
  const on = { autoIndent: true, autoIndentWidth: 'full' as const }
  const onHalf = { autoIndent: true, autoIndentWidth: 'half' as const }
  const off = { autoIndent: false, autoIndentWidth: 'full' as const }

  it('空文字は常に空', () => {
    expect(isUntitledDocEmpty('', on)).toBe(true)
    expect(isUntitledDocEmpty('', off)).toBe(true)
  })
  it('ON: 字下げ1文字（全角）は空', () => {
    expect(isUntitledDocEmpty('　', on)).toBe(true)
  })
  it('ON(half): 字下げ1文字（半角）は空・全角は空でない', () => {
    expect(isUntitledDocEmpty(' ', onHalf)).toBe(true)
    expect(isUntitledDocEmpty('　', onHalf)).toBe(false)
  })
  it('OFF: 字下げ1文字は空でない（従来どおり空文字のみ空）', () => {
    expect(isUntitledDocEmpty('　', off)).toBe(false)
    expect(isUntitledDocEmpty(' ', off)).toBe(false)
  })
  it('完全一致のみ：本物の原稿を空と誤認しない（前方一致・trim しない）', () => {
    expect(isUntitledDocEmpty('　あ', on)).toBe(false)
    expect(isUntitledDocEmpty('　　', on)).toBe(false)  // 字下げ2文字は空でない
    expect(isUntitledDocEmpty('あ', on)).toBe(false)
    expect(isUntitledDocEmpty('  ', onHalf)).toBe(false) // 半角2つ
  })
})

describe('emptyDocInit', () => {
  it('OFF は空文字・selection なし', () => {
    expect(emptyDocInit({ autoIndent: false, autoIndentWidth: 'full' })).toEqual({ doc: '' })
  })
  it('ON(full) は全角1文字・カーソルは字下げ直後', () => {
    expect(emptyDocInit({ autoIndent: true, autoIndentWidth: 'full' })).toEqual({
      doc: '　',
      selection: { anchor: 1 }
    })
  })
  it('ON(half) は半角1文字・カーソルは字下げ直後', () => {
    expect(emptyDocInit({ autoIndent: true, autoIndentWidth: 'half' })).toEqual({
      doc: ' ',
      selection: { anchor: 1 }
    })
  })
})
