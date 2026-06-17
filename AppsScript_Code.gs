// =============================================================
// Expense Tracker — Gmail-based, monthly tabs, HDFC + Canara
// Tracks transactions from 2026-06-01 onwards
// =============================================================

const SHEET_ID = 'PASTE_YOUR_SHEET_ID_HERE'; // From your Sheet URL between /d/ and /edit
const START_DATE = '2026/06/01';  // Track transactions from this date onwards

const SENDERS = '(from:alerts@hdfcbank.bank.in OR from:canarabank@canarabank.com OR from:onlinesbicard@sbicard.com)';
const SEARCH_QUERY_UNREAD = `${SENDERS} is:unread after:${START_DATE}`;
const SEARCH_QUERY_REBUILD = `${SENDERS} after:${START_DATE}`;

// ---------------- Parsing ----------------

function parseHdfc(body) {
  const amount = (body.match(/Rs\.?\s*([\d,]+\.?\d*)\s+is debited/i) || [])[1];
  const dateRaw = (body.match(/on\s+(\d{1,2})-(\d{1,2})-(\d{2,4})/i) || []);
  const ref = (body.match(/UPI transaction reference no\.?\s*:?\s*(\d+)/i) || [])[1];

  const merchant = (
    (body.match(/towards VPA\s+\S+\s*\(([^)]+)\)/i) || [])[1] ||
    (body.match(/towards\s+([A-Z][^\n.]+?)\s+on\s+\d/i) || [])[1] ||
    (body.match(/^To\s+([^\n\r]+)/im) || [])[1] ||
    (body.match(/paid to\s+([^,\n.]+)/i) || [])[1]
  )?.trim();

  if (!amount || !dateRaw[1]) return null;

  return {
    amount: parseFloat(amount.replace(/,/g, '')),
    merchant: prettifyMerchant(merchant) || '(unknown)',
    ...isoDateAndMonth(dateRaw[1], dateRaw[2], dateRaw[3]),
    ref,
  };
}

function parseSbi(body) {
  const amount = (body.match(/Rs\.?\s*([\d,]+\.?\d*)\s+spent/i) || [])[1];
  const merchant = (body.match(/\bat\s+(\S+)\s+on\s+\d/i) || [])[1];
  const dateRaw = (body.match(/on\s+(\d{1,2})-(\d{1,2})-(\d{2,4})/i) || []);
  const ref = (body.match(/Ref No\.?\s*(\d+)/i) || [])[1];

  if (!amount || !dateRaw[1]) return null;

  return {
    amount: parseFloat(amount.replace(/,/g, '')),
    merchant: cleanCardMerchant(merchant) || '(unknown)',
    ...isoDateAndMonth(dateRaw[1], dateRaw[2], dateRaw[3]),
    ref,
  };
}

// Card transactions have merchant strings like "CREDPAYSWIGGY1" or "RAZORPAYZOMATO".
// Strip processor prefixes + trailing index numbers, then prettify.
function cleanCardMerchant(s) {
  if (!s) return s;
  let cleaned = s.trim();
  cleaned = cleaned.replace(/\d+$/, '');                                          // trailing digits
  cleaned = cleaned.replace(
    /^(CREDPAY|RAZORPAY|RZP[_*]?|PAYU\*?|PAYTM\*?|BBPS\*?|MOBIKWIK\*?|PHONEPE\*?|GPAY\*?|BHARATPE\*?)/i,
    ''
  );
  cleaned = cleaned.trim();
  if (!cleaned) return prettifyMerchant(s); // fallback if cleaning emptied it
  return prettifyMerchant(cleaned);
}

function parseCanara(body) {
  const amount = (body.match(/amount of INR\s+([\d,]+\.?\d*)\s+has been DEBITED/i) || [])[1];
  const dateRaw = (body.match(/on\s+(\d{1,2})\/(\d{1,2})\/(\d{2,4})/i) || []);

  if (!amount || !dateRaw[1]) return null;

  return {
    amount: parseFloat(amount.replace(/,/g, '')),
    merchant: '(unknown)',
    ...isoDateAndMonth(dateRaw[1], dateRaw[2], dateRaw[3]),
    ref: null, // Canara emails have no UPI ref — fallback to msg.getId() at call site
  };
}

function isoDateAndMonth(d, m, y) {
  const dd = d.padStart(2, '0');
  const mm = m.padStart(2, '0');
  const yy = y.length === 2 ? '20' + y : y;
  return { date: `${yy}-${mm}-${dd}`, monthKey: `${yy}-${mm}` };
}

// Make merchant names readable: title-case long uppercase words, leave short acronyms and mixed-case alone
function prettifyMerchant(s) {
  if (!s) return s;
  return s.trim().split(/\s+/).map(word => {
    if (/^[A-Z]+$/.test(word) && word.length > 4) {
      // long ALL-CAPS → Title Case
      return word.charAt(0) + word.slice(1).toLowerCase();
    }
    if (/^[a-z]+$/.test(word)) {
      // all lowercase → Title Case
      return word.charAt(0).toUpperCase() + word.slice(1);
    }
    // short uppercase (likely acronym like BMTC, SBI) or mixed (like KA51AJ) → leave alone
    return word;
  }).join(' ');
}

function parseEmail(msg) {
  const from = msg.getFrom().toLowerCase();
  const body = msg.getPlainBody();
  let parsed = null;
  let bank = null;

  if (from.includes('hdfcbank')) {
    parsed = parseHdfc(body);
    bank = 'HDFC';
  } else if (from.includes('canarabank')) {
    parsed = parseCanara(body);
    bank = 'Canara';
  } else if (from.includes('sbicard')) {
    parsed = parseSbi(body);
    bank = 'SBI Card';
  }

  if (!parsed) return null;
  return { ...parsed, bank, ref: parsed.ref || msg.getId() };
}

// ---------------- Sheet helpers ----------------

function getOrCreateMonthlyTab(ss, monthKey) {
  let tab = ss.getSheetByName(monthKey);
  if (tab) return tab;

  tab = ss.insertSheet(monthKey);

  // Visible: Date | Amount | Merchant | Bank.   Hidden: Ref (col E, used for dedupe)
  const header = tab.getRange('A1:E1');
  header.setValues([['Date', 'Amount', 'Merchant', 'Bank', 'Ref']]);
  header.setFontWeight('bold')
        .setBackground('#1e3a5f')
        .setFontColor('#ffffff')
        .setHorizontalAlignment('center')
        .setVerticalAlignment('middle');

  tab.setFrozenRows(1);

  // Hide the Ref column from view
  tab.hideColumns(5);

  // Total label/value next to the visible data
  tab.getRange('F1').setValue('Total:')
        .setFontWeight('bold')
        .setBackground('#1e3a5f')
        .setFontColor('#ffffff')
        .setHorizontalAlignment('center')
        .setVerticalAlignment('middle');
  tab.getRange('G1').setFormula('=SUM(B2:B)')
        .setFontWeight('bold')
        .setBackground('#fff3b0')
        .setNumberFormat('₹#,##0.00')
        .setHorizontalAlignment('center')
        .setVerticalAlignment('middle');

  // Center-align all data cells (A:E rows 2-1000)
  tab.getRange('A2:E1000')
        .setHorizontalAlignment('center')
        .setVerticalAlignment('middle');

  tab.getRange('A2:A').setNumberFormat('yyyy-mm-dd');
  tab.getRange('B2:B').setNumberFormat('₹#,##0.00');

  try {
    tab.getRange('A1:D1000').applyRowBanding(
      SpreadsheetApp.BandingTheme.LIGHT_GREY, true, false
    );
  } catch (e) {}

  // Initial sensible widths (auto-resized after data is added)
  tab.setColumnWidth(1, 130);
  tab.setColumnWidth(2, 120);
  tab.setColumnWidth(3, 260);
  tab.setColumnWidth(4, 100);
  tab.setColumnWidth(6, 90);
  tab.setColumnWidth(7, 140);

  // Slightly taller rows for breathing room
  tab.setRowHeights(1, 1000, 32);

  return tab;
}

// Auto-resize the visible data columns based on content (call after appends)
function fitColumnsToContent(tab) {
  tab.autoResizeColumn(1); // Date
  tab.autoResizeColumn(2); // Amount
  tab.autoResizeColumn(3); // Merchant
  tab.autoResizeColumn(4); // Bank
  // Add a little padding so values don't touch borders
  for (let c = 1; c <= 4; c++) {
    const w = tab.getColumnWidth(c);
    tab.setColumnWidth(c, w + 24);
  }
}

function existingRefsAcrossTabs(ss) {
  const refs = new Set();
  for (const tab of ss.getSheets()) {
    if (!/^\d{4}-\d{2}$/.test(tab.getName())) continue;
    const lastRow = tab.getLastRow();
    if (lastRow < 2) continue;
    const colE = tab.getRange(2, 5, lastRow - 1, 1).getValues().flat().map(String);
    colE.forEach((r) => refs.add(r));
  }
  return refs;
}

function sortMonthlyTabDesc(tab) {
  const lastRow = tab.getLastRow();
  if (lastRow < 3) return;
  tab.getRange(2, 1, lastRow - 1, 5).sort({ column: 1, ascending: false });
}

function appendTxn(ss, parsed, existingRefs, touchedTabs) {
  if (!parsed.ref || existingRefs.has(String(parsed.ref))) return false;
  const tab = getOrCreateMonthlyTab(ss, parsed.monthKey);
  tab.appendRow([
    parsed.date, parsed.amount, parsed.merchant, parsed.bank, "'" + parsed.ref,
  ]);
  existingRefs.add(String(parsed.ref));
  touchedTabs.add(tab.getName());
  return true;
}

// ---------------- Main flows ----------------

function processEmails() {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  const existingRefs = existingRefsAcrossTabs(ss);
  const touchedTabs = new Set();
  const threads = GmailApp.search(SEARCH_QUERY_UNREAD, 0, 50);

  let added = 0;
  for (const thread of threads) {
    for (const msg of thread.getMessages()) {
      if (!msg.isUnread()) continue;
      const parsed = parseEmail(msg);
      if (parsed && appendTxn(ss, parsed, existingRefs, touchedTabs)) added++;
      msg.markRead();
    }
  }

  for (const name of touchedTabs) {
    const t = ss.getSheetByName(name);
    sortMonthlyTabDesc(t);
    fitColumnsToContent(t);
  }
  console.log(`Processed ${threads.length} threads, added ${added} rows, touched ${touchedTabs.size} tabs`);
}

function rebuildFromScratch() {
  const ss = SpreadsheetApp.openById(SHEET_ID);

  let placeholder = ss.getSheetByName('_temp');
  if (!placeholder) placeholder = ss.insertSheet('_temp');
  for (const tab of ss.getSheets()) {
    if (tab.getName() !== '_temp') ss.deleteSheet(tab);
  }

  const existingRefs = new Set();
  const touchedTabs = new Set();
  const threads = GmailApp.search(SEARCH_QUERY_REBUILD, 0, 500);

  let added = 0;
  for (const thread of threads) {
    for (const msg of thread.getMessages()) {
      const parsed = parseEmail(msg);
      if (parsed && appendTxn(ss, parsed, existingRefs, touchedTabs)) added++;
    }
  }

  for (const name of touchedTabs) {
    const t = ss.getSheetByName(name);
    sortMonthlyTabDesc(t);
    fitColumnsToContent(t);
  }

  if (ss.getSheets().length > 1) {
    ss.deleteSheet(ss.getSheetByName('_temp'));
  }

  console.log(`Rebuilt: ${threads.length} threads scanned, ${added} rows added, ${touchedTabs.size} tabs`);
}

// ---------------- Setup ----------------

function setup() {
  const triggers = ScriptApp.getProjectTriggers();
  for (const t of triggers) {
    if (t.getHandlerFunction() === 'processEmails') {
      ScriptApp.deleteTrigger(t);
    }
  }
  ScriptApp.newTrigger('processEmails').timeBased().everyMinutes(5).create();
  console.log('Trigger installed.');
}

function testRun() {
  processEmails();
}
