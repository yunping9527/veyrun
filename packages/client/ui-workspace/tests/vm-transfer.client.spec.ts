/** File trees retain binary contents and UTF-8 paths in both transfer formats. */
import { expect, it } from 'vitest'
import { unzipSync } from 'fflate'
import { exportedTree, pickedTrees } from '../src/client/vm-transfer.ts'

it('imports nested folder selections and exports a ZIP plus a real native tree', async () => {
  const file = new File([new Uint8Array([0, 127, 255])], '报告.bin')
  Object.defineProperty(file, 'webkitRelativePath', { value: '中文文件夹/子目录/报告.bin' })
  const trees = await pickedTrees([file], new AbortController().signal, 1024, 10)
  expect(trees).toEqual([{ name: '中文文件夹', entries: [
    { path: '', data: null }, { path: '子目录', data: null }, { path: '子目录/报告.bin', data: 'AH//' },
  ] }])
  trees[0]!.entries.push({ path: '空目录', data: null })
  const result = exportedTree(trees[0]!)
  expect(result.source.kind).toBe('directory')
  const zip = unzipSync(new Uint8Array(await result.blob.arrayBuffer()))
  expect(zip['中文文件夹/子目录/报告.bin']).toEqual(new Uint8Array([0, 127, 255]))
  expect(zip['中文文件夹/空目录/']).toEqual(new Uint8Array())
})

it('keeps regular files unchanged and refuses oversized or cancelled imports', async () => {
  const file = new File(['hello'], 'example.txt')
  const signal = new AbortController().signal
  const trees = await pickedTrees([file], signal, 10, 2)
  const result = exportedTree(trees[0]!)
  expect(result.name).toBe('example.txt')
  expect(await result.blob.text()).toBe('hello')
  await expect(pickedTrees([file], signal, 1, 2)).rejects.toThrow('limits')
  await expect(pickedTrees([file], AbortSignal.abort(), 10, 2)).rejects.toThrow()
})
