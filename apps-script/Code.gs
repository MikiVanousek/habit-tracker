/**
 * Habit tracker sync: keeps a copy of every entry in this spreadsheet.
 *
 * Set up once:
 *   1. In this spreadsheet: Extensions > Apps Script. Replace everything there with this file. Save.
 *   2. Deploy > New deployment > type "Web app". Execute as: Me. Who has access: Anyone. Deploy.
 *   3. Allow access when Google asks, then copy the Web app URL into the app (Settings > Sync).
 *
 * The sheet "Entries" fills up by itself. Don't edit, sort or delete its rows: the app reads it
 * by position. The first device to connect sets a secret key; only devices with it get in.
 */

var PAGE = 2000 // entries sent back per request at most; the app asks again for more

/** Everything the app asks for. Plain JavaScript, so the app's tests run this exact code. */
function handle(sheet, props, req) {
  if (!req || typeof req.key !== 'string' || req.key.length < 16) return { ok: false, error: 'missing key' }
  var key = props.getProperty('key')
  if (!key) props.setProperty('key', req.key)
  else if (key !== req.key) return { ok: false, error: 'wrong key' }

  var sent = {}
  var incoming = Array.isArray(req.entries) ? req.entries : []
  if (incoming.length) {
    var known = {}
    sheet.ids().forEach(function (id) { known[id] = true })
    var rows = []
    incoming.forEach(function (e) {
      if (!e || typeof e.id !== 'string' || typeof e.at !== 'string') return
      sent[e.id] = true
      if (known[e.id]) return // already here: sending twice changes nothing
      known[e.id] = true
      rows.push([e.id, e.at, String(e.kind), JSON.stringify(e)])
    })
    if (rows.length) sheet.append(rows)
  }

  var total = sheet.count()
  var after = Math.max(0, Math.min(Math.floor(Number(req.after) || 0), total))
  var n = Math.min(PAGE, total - after)
  var entries = []
  if (n > 0) {
    sheet.read(after, n).forEach(function (row) {
      if (sent[row[0]]) return // the app just sent it
      try { entries.push(JSON.parse(row[3])) } catch (err) { /* a broken row: skipped, left in place */ }
    })
  }
  return { ok: true, entries: entries, next: after + n, more: after + n < total }
}

function doPost(e) {
  var lock = LockService.getScriptLock()
  try {
    lock.waitLock(30000) // one device at a time, so nothing is written twice
    return reply(handle(entriesSheet(), PropertiesService.getScriptProperties(), JSON.parse(e.postData.contents)))
  } catch (err) {
    return reply({ ok: false, error: String(err) })
  } finally {
    lock.releaseLock()
  }
}

/** Lets the app check that an address really is this script. */
function doGet() {
  return reply({ ok: true, app: 'habit-tracker' })
}

function reply(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON)
}

function entriesSheet() {
  var book = SpreadsheetApp.getActiveSpreadsheet()
  var s = book.getSheetByName('Entries')
  if (!s) {
    s = book.insertSheet('Entries')
    s.getRange('A:D').setNumberFormat('@') // text as it is: no dates or numbers made of it
    s.appendRow(['id', 'at', 'kind', 'entry'])
    s.setFrozenRows(1)
  }
  return {
    count: function () { return s.getLastRow() - 1 },
    ids: function () {
      var n = s.getLastRow() - 1
      return n > 0 ? s.getRange(2, 1, n, 1).getValues().map(function (r) { return String(r[0]) }) : []
    },
    append: function (rows) { s.getRange(s.getLastRow() + 1, 1, rows.length, 4).setValues(rows) },
    read: function (from, n) {
      return s.getRange(2 + from, 1, n, 4).getValues().map(function (r) { return r.map(String) })
    },
  }
}
