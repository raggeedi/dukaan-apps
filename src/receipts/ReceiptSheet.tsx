import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@powersync/react';
import type { Shop } from '../db/schema';
import { shopId } from '../db/database';
import { t } from '../i18n/i18n';
import { whatsAppNumber } from '../customers/creditReminder';
import { loadBill, loadReceipt, receiptMessage, receiptRows, whatsAppLink, type Receipt, type Row } from './receipt';
import { receiptSettings } from './receiptSettings';
import { escPos } from './escpos';
import { choosePrinter, NoPrinterError, NotAPrinterError, printBytes } from './bluetoothPrinter';
import { printerKind } from './printer';

// The receipt on screen, drawn like the paper one (and printed as it is
// when the print page is used).
export function ReceiptPaper({ rows, paper }: { rows: Row[]; paper: 58 | 80 }) {
  return (
    <div className={`receipt-paper p${paper}`}>
      {rows.map((row, i) =>
        row.kind === 'rule' ? (
          <hr key={i} />
        ) : row.kind === 'pair' ? (
          <div key={i} className={`r-pair${row.bold ? ' bold' : ''}`}>
            <span>{row.left}</span>
            <span>{row.right}</span>
          </div>
        ) : (
          <div key={i} className={`r-${row.kind}${row.kind === 'text' && row.bold ? ' bold' : ''}`}>
            {row.text}
          </div>
        ),
      )}
    </div>
  );
}

type Mode = 'preview' | 'print' | 'whatsapp';
type Props = {
  saleId?: string;
  orderId?: string; // a restaurant order not paid yet: shows its bill instead of a receipt
  // preview: from the Report (choose WhatsApp or Print); print / whatsapp:
  // right after a sale, as picked at Checkout.
  start: Mode;
  onClose: () => void;
  onMessage?: (text: string) => void;
  sample?: Receipt; // a made-up receipt (More → Print a test receipt), no sale behind it
};

// Sends or prints one sale's receipt.
export function ReceiptSheet({ saleId = '', orderId, start, onClose, onMessage, sample }: Props) {
  const settings = receiptSettings();
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [mode, setMode] = useState<Mode | 'connect' | 'page'>(start === 'print' ? 'preview' : start);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    let live = true;
    void (sample ? Promise.resolve(sample) : orderId ? loadBill(orderId) : loadReceipt(saleId)).then((r) => {
      if (!live) return;
      setReceipt(r);
      if (r && start === 'print') void print(r);
    });
    return () => {
      live = false;
    };
  }, [saleId, orderId]);

  // Print: to the Bluetooth printer if this phone uses one, otherwise the
  // browser's print page (any printer, a USB one on a computer, or PDF).
  async function print(r = receipt) {
    if (!r) return;
    if (printerKind() === 'page') {
      setMode('page');
      return;
    }
    setBusy(true);
    setProblem('');
    try {
      await printBytes(escPos(receiptRows(r), settings.paper));
      onMessage?.(r.bill ? t('Bill printed') : t('Receipt printed'));
      onClose();
    } catch (error) {
      setMode('connect');
      if (!(error instanceof NoPrinterError)) setProblem(printerProblem(error));
    } finally {
      setBusy(false);
    }
  }

  // Connect: Chrome's list of Bluetooth devices, then print at once.
  async function connectAndPrint() {
    setBusy(true);
    setProblem('');
    try {
      await choosePrinter();
    } catch (error) {
      setBusy(false);
      // Closing Chrome's list without picking is not a problem.
      if ((error as Error)?.name !== 'NotFoundError') setProblem(printerProblem(error));
      return;
    }
    setBusy(false);
    await print();
  }

  if (!receipt) return null;
  const rows = receiptRows(receipt);

  if (mode === 'page') return <PrintPage rows={rows} paper={settings.paper} onClose={onClose} />;
  if (mode === 'whatsapp') return <WhatsAppSheet receipt={receipt} rows={start === 'whatsapp' ? rows : null} paper={settings.paper} onBack={start === 'preview' ? () => setMode('preview') : onClose} onSent={onClose} />;

  return createPortal(
    <div className="sheet-backdrop top" onClick={onClose}>
      <div className="sheet receipt-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>{mode === 'connect' ? t('Connect receipt printer') : receipt.bill ? `🧾 ${t('Bill')} · ${receipt.table}` : `🧾 ${t('Receipt')} ${receipt.code}`}</h2>
          <button className="link-button" onClick={onClose}>
            {t('Close')}
          </button>
        </div>
        {mode === 'connect' ? (
          <>
            <p className="sheet-note">{t('Switch the printer on and keep it near. Then tap Find printer and choose it.')}</p>
            {problem && <p className="form-warning receipt-problem">{problem}</p>}
            <button className="primary-button" disabled={busy} onClick={connectAndPrint}>
              {busy ? t('Printing…') : `🔍 ${t('Find printer')}`}
            </button>
            <button className="secondary-button" onClick={() => setMode('page')}>
              📄 {t('Use the print page instead')}
            </button>
          </>
        ) : (
          <>
            <ReceiptPaper rows={rows} paper={settings.paper} />
            {busy && <p className="sheet-note center">{t('Printing…')}</p>}
            <div className="row-buttons receipt-buttons">
              <button className="whatsapp-button" onClick={() => setMode('whatsapp')}>
                💬 {t('WhatsApp')}
              </button>
              {settings.printer && (
                <button className="primary-button dark" disabled={busy} onClick={() => print()}>
                  🖨️ {t('Print')}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

function printerProblem(error: unknown) {
  if (error instanceof NotAPrinterError) return t('That device is not a receipt printer the app can use. Choose another, or use the print page.');
  return t('The printer did not print. Is it switched on, with paper, and near the phone?');
}

// The browser's print page with only the receipt on it. Works on phones and
// computers, with any printer they know: a USB receipt printer on the till
// computer, a normal printer, or "Save as PDF".
function PrintPage({ rows, paper, onClose }: { rows: Row[]; paper: 58 | 80; onClose: () => void }) {
  useEffect(() => {
    // Wait one frame so the receipt is on the page before printing starts.
    const id = requestAnimationFrame(() => window.print());
    return () => cancelAnimationFrame(id);
  }, []);
  return createPortal(
    <div className="sheet-backdrop top receipt-portal" onClick={onClose}>
      <div className="sheet receipt-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header no-print">
          <h2>🖨️ {t('Print')}</h2>
          <button className="link-button" onClick={onClose}>
            {t('Close')}
          </button>
        </div>
        <ReceiptPaper rows={rows} paper={paper} />
        <div className="row-buttons receipt-buttons no-print">
          <button className="secondary-button" onClick={() => window.print()}>
            🖨️ {t('Print again')}
          </button>
          <button className="primary-button" onClick={onClose}>
            {t('Done')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// Who gets the receipt on WhatsApp: the sale's client is filled in; anyone
// else, pick a client or type the number. Empty: pick the person in WhatsApp.
// Straight after a sale the receipt itself shows below, so a shop without a
// printer can show it to the customer on the phone.
function WhatsAppSheet({ receipt, rows, paper, onBack, onSent }: { receipt: Receipt; rows: Row[] | null; paper: 58 | 80; onBack: () => void; onSent: () => void }) {
  const [number, setNumber] = useState(receipt.customerPhone ?? '');
  const { data: shops } = useQuery<Shop>('SELECT * FROM shops ORDER BY id = ? DESC LIMIT 1', [shopId()]);
  const search = number.replace(/\D/g, '');
  const { data: clients } = useQuery<{ id: string; name: string; phone: string }>(
    `SELECT id, name, phone FROM customers WHERE joined_to IS NULL AND phone IS NOT NULL AND phone != ''
       AND (? = '' OR replace(replace(phone, ' ', ''), '-', '') LIKE ?)
     ORDER BY name LIMIT 4`,
    [search, `%${search}%`],
  );
  const shown = clients.filter((c) => c.phone !== number);

  function send() {
    const to = number.trim() ? whatsAppNumber(number, shops[0]) : '';
    window.open(whatsAppLink(receiptMessage(receipt), to), '_blank');
    onSent();
  }

  return createPortal(
    <div className="sheet-backdrop top" onClick={onBack}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>{receipt.bill ? t('Send bill on WhatsApp') : t('Send receipt on WhatsApp')}</h2>
          <button className="link-button" onClick={onBack}>
            {t('Back')}
          </button>
        </div>
        <p className="sheet-note">{t('Pick the client or type a number.')}</p>
        {shown.length > 0 && (
          <div className="client-picker">
            {shown.map((c) => (
              <button key={c.id} className="client-row" onClick={() => setNumber(c.phone)}>
                <strong>{c.name}</strong>
                <span>{c.phone}</span>
              </button>
            ))}
          </div>
        )}
        <h3>{t("Customer's WhatsApp number")}</h3>
        <input
          className="wide-input"
          type="tel"
          inputMode="tel"
          placeholder="063 418 5520"
          value={number}
          onChange={(e) => setNumber(e.target.value)}
        />
        <button className="whatsapp-button" onClick={send}>
          💬 {t('Open WhatsApp')}
        </button>
        <p className="sheet-note center">{t('Leave it empty to pick the person inside WhatsApp.')}</p>
        {rows && <ReceiptPaper rows={rows} paper={paper} />}
      </div>
    </div>,
    document.body,
  );
}
