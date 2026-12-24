// The real Google Apps Script (apps-script/Code.gs), run in Node against a pretend spreadsheet.
import { readFileSync } from 'node:fs'

type Row = string[]
type Props = { getProperty(k: string): string | null; setProperty(k: string, v: string): void }
type Handle = (sheet: unknown, props: Props, req: unknown) => unknown

const source = readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8')
const handle = new Function(`${source}; return handle`)() as Handle

/** A pretend spreadsheet with the script on it. `request` takes and returns JSON text, like the web. */
export function fakeSheet() {
  const rows: Row[] = []
  const store = new Map<string, string>()
  const props: Props = { getProperty: (k) => store.get(k) ?? null, setProperty: (k, v) => void store.set(k, v) }
  const sheet = {
    count: () => rows.length,
    ids: () => rows.map((r) => r[0]!),
    append: (more: Row[]) => void rows.push(...more.map((r) => r.map(String))),
    read: (from: number, n: number) => rows.slice(from, from + n),
  }
  return {
    rows,
    request: (body: string) => JSON.stringify(handle(sheet, props, JSON.parse(body))),
  }
}
export type FakeSheet = ReturnType<typeof fakeSheet>
