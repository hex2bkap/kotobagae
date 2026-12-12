// ファイルのドラッグ＆ドロップで「開くもの」と「断るもの」を分ける純粋関数。
// 開くのは .txt / .md だけ（大文字小文字は区別しない）。画像などを開いて保存すると元ファイルを壊しうるため。
// パスが空（ブラウザから運ばれた実体の無い File 等）は断る側へ。同じパスの重複は1つにまとめる（落とした順を保つ）。

export const DROP_OPEN_EXTENSIONS = ['.txt', '.md']

export function isOpenableDropPath(filePath: string): boolean {
  if (!filePath) return false
  const lower = filePath.toLowerCase()
  return DROP_OPEN_EXTENSIONS.some((ext) => lower.endsWith(ext))
}

export function splitDroppedPaths(paths: string[]): { open: string[]; rejected: string[] } {
  const open: string[] = []
  const rejected: string[] = []
  for (const p of paths) {
    if (isOpenableDropPath(p)) {
      if (!open.includes(p)) open.push(p)
    } else {
      rejected.push(p)
    }
  }
  return { open, rejected }
}
