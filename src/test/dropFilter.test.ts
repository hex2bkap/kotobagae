import { describe, it, expect } from 'vitest'
import { isOpenableDropPath, splitDroppedPaths } from '../shared/dropFilter'

describe('isOpenableDropPath', () => {
  it('.txt と .md は開く', () => {
    expect(isOpenableDropPath('C:\\原稿\\第1章.txt')).toBe(true)
    expect(isOpenableDropPath('/Users/a/memo.md')).toBe(true)
  })
  it('大文字小文字は区別しない', () => {
    expect(isOpenableDropPath('C:\\A\\NOTE.TXT')).toBe(true)
    expect(isOpenableDropPath('C:\\A\\Readme.Md')).toBe(true)
  })
  it('それ以外の拡張子は断る', () => {
    expect(isOpenableDropPath('C:\\A\\photo.png')).toBe(false)
    expect(isOpenableDropPath('C:\\A\\doc.docx')).toBe(false)
    expect(isOpenableDropPath('C:\\A\\data.tsv')).toBe(false)
  })
  it('拡張子なし・名前の途中に txt があるだけのものは断る', () => {
    expect(isOpenableDropPath('C:\\A\\txt')).toBe(false)
    expect(isOpenableDropPath('C:\\A\\memo.txt.bak')).toBe(false)
    expect(isOpenableDropPath('C:\\A\\mdfile')).toBe(false)
  })
  it('空のパス（実体の無いドロップ）は断る', () => {
    expect(isOpenableDropPath('')).toBe(false)
  })
})

describe('splitDroppedPaths', () => {
  it('.txt 2つと画像1つ → 2つ開き、1つ断る（落とした順を保つ）', () => {
    const r = splitDroppedPaths(['C:\\b.txt', 'C:\\x.png', 'C:\\a.txt'])
    expect(r.open).toEqual(['C:\\b.txt', 'C:\\a.txt'])
    expect(r.rejected).toEqual(['C:\\x.png'])
  })
  it('全部断るとき open は空', () => {
    const r = splitDroppedPaths(['C:\\x.png', ''])
    expect(r.open).toEqual([])
    expect(r.rejected).toEqual(['C:\\x.png', ''])
  })
  it('同じパスの重複は1つにまとめる', () => {
    const r = splitDroppedPaths(['C:\\a.txt', 'C:\\a.txt'])
    expect(r.open).toEqual(['C:\\a.txt'])
    expect(r.rejected).toEqual([])
  })
  it('空配列', () => {
    expect(splitDroppedPaths([])).toEqual({ open: [], rejected: [] })
  })
})
