# Gmail Expense Tracker

Auto-log Indian bank transactions into a Google Sheet by parsing bank emails. Runs entirely on Google Apps Script — no phone automation, no third-party services, no apps to install.

## What it does

- Reads transaction emails from your bank/card senders every 5 minutes
- Parses amount, merchant, date, ref number from the email body
- Drops each transaction into a monthly tab (`2026-06`, `2026-07`, ...)
- Sorted newest first, with a running total per month
- Marks emails as read so they aren't reprocessed
- Dedupes by UPI/transaction reference, so duplicate emails don't create duplicate rows

## Supported senders out-of-the-box

| Bank | Sender address | What gets extracted |
|---|---|---|
| HDFC | `alerts@hdfcbank.bank.in` | amount, merchant, date, UPI ref |
| Canara | `canarabank@canarabank.com` | amount, date (no merchant — Canara emails don't include it) |
| SBI Card | `onlinesbicard@sbicard.com` | amount, merchant (auto-cleaned), date, ref |

If your bank's sender or email format is different, see "Adding a new bank" below.

## Setup (one-time, ~10 minutes)

### 1. Create a Google Sheet

1. Go to <https://sheets.new> (logged into the Gmail that receives your bank emails)
2. Don't worry about column headers — the script creates them
3. Copy the Sheet ID from the URL: `https://docs.google.com/spreadsheets/d/SHEET_ID_HERE/edit`

### 2. Create the Apps Script project

1. Go to <https://script.google.com> → **New project**
2. Delete the default `function myFunction() {}`
3. Paste the contents of `AppsScript_Code.gs` from this repo
4. Replace `PASTE_YOUR_SHEET_ID_HERE` (line ~6) with your Sheet ID from step 1
5. Adjust `START_DATE` (line ~7) to the date you want tracking to begin (Gmail search format: `YYYY/MM/DD`)
6. **Save** (Cmd+S / Ctrl+S)

### 3. Run setup

1. In the function dropdown at the top, select **`setup`** → click **▶ Run**
2. OAuth prompt appears → **Review permissions** → pick your account
3. You'll see *"Google hasn't verified this app"* — this is normal (it's your own script). Click **Advanced → Go to project (unsafe) → Allow**
4. The script needs Gmail (read + modify) and Sheets access — grant both
5. The execution log at the bottom should say `Trigger installed.`

### 4. Backfill (optional)

To pull in emails from your `START_DATE` to today:

1. Select **`rebuildFromScratch`** in the dropdown → ▶ Run
2. The script wipes the sheet and re-imports everything from `START_DATE` onwards

From this point, the trigger runs every 5 minutes automatically. Nothing else to do.

## What to change for your own use

| Variable | Where | What to set |
|---|---|---|
| `SHEET_ID` | top of file | your sheet's ID |
| `START_DATE` | top of file | when you want tracking to start (`YYYY/MM/DD`) |
| `SENDERS` | top of file | add/remove bank sender addresses |

## Adding a new bank

If your bank isn't supported, you need to:

1. **Find the exact sender address.** Open one transaction email in Gmail → click the sender's name → note the `From:` address.

2. **Look at the email body** (the actual text, not HTML). You're looking for patterns like:
   - How the amount is phrased (`Rs.X is debited`, `INR X spent`, etc.)
   - How the date is formatted (`DD-MM-YY`, `DD/MM/YYYY`, ...)
   - Whether there's a unique transaction reference number
   - Where the merchant name appears

3. **Add a parser function** (e.g. `parseYesBank`) similar to `parseHdfc`. Use regex to extract amount, date parts, ref, merchant.

4. **Add the sender to `SENDERS`** at the top of the file.

5. **Add a routing branch in `parseEmail`**:
   ```js
   } else if (from.includes('yesbank')) {
     parsed = parseYesBank(body);
     bank = 'YES';
   }
   ```

6. **If your bank's emails don't have a unique ref number**, leave `ref: null` in the parser — the script falls back to using Gmail's message ID for dedupe.

## How dedupe works

The hidden `Ref` column (column E) stores the UPI reference (or Gmail message ID if no ref exists). Before appending, the script checks if that ref already exists in any monthly tab. Duplicates are silently skipped.

## Layout

Each monthly tab has:
- **Date** | **Amount** | **Merchant** | **Bank** (visible)
- **Ref** (hidden — used for dedupe)
- **Total** cell at top right showing the month's sum

Styling: center-aligned, banded rows, frozen header, currency-formatted amounts.

## Troubleshooting

**Nothing appears in the sheet:**
- Check Apps Script editor → execution log for errors
- Verify your `SHEET_ID` is correct (no extra characters, no quotes inside the string)
- Make sure there are actually unread bank emails in the date range. The 5-min trigger only processes unread emails — `rebuildFromScratch` processes all emails regardless of read status

**Wrong merchant for some transactions:**
- Bank email formats vary by transaction type (P2P vs P2M, UPI vs card, etc.)
- Paste the raw email body somewhere and look at what your current regex captures
- Add more regex patterns to that bank's parser

**Duplicate rows:**
- Should not happen with refs working correctly. If it does, the ref column might be empty for those rows — check that your parser is returning a `ref` value

**Privacy:**
- The script runs inside your own Google account. Your emails and sheet data never leave Google's servers
- You can revoke its access anytime: <https://myaccount.google.com/permissions>

## License

Do whatever you want with this. No warranty, no support promises.
