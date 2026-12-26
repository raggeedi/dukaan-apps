import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n/i18n';
import { receiptSettings, saveReceiptSettings, type ReceiptSettings } from './receiptSettings';
import { bluetoothSupported, choosePrinter, forgetPrinter, NoPrinterError, printBytes, savedPrinter } from './bluetoothPrinter';
import { printerKind, setPrinterKind, type PrinterKind } from './printer';
import { ReceiptPaper, ReceiptSheet } from './ReceiptSheet';
import { receiptRows, type Receipt } from './receipt';
import { escPos } from './escpos';

// "Off · switch on to give receipts" / "On · WhatsApp and printer"
export function ReceiptSummary() {
  const s = receiptSettings();
  if (!s.on) return <>{t('Off · switch on to give receipts')}</>;
  return <>{s.printer ? t('On · WhatsApp and printer') : t('On · WhatsApp')}</>;
}

// More → Receipts. New shops start with WhatsApp receipts on.
// Each change is saved at once (the words when the box is left).
export function ReceiptSettingsPanel() {
  const [s, setS] = useState<ReceiptSettings>(receiptSettings());
  const [kind, setKind] = useState<PrinterKind>(printerKind());
  const [printer, setPrinter] = useState(savedPrinter()?.name ?? '');
  const [note, setNote] = useState('');
  const [testing, setTesting] = useState(false);

  function change(next: Partial<ReceiptSettings>, saveNow = true) {
    const all = { ...s, ...next };
    if (!all.printer) all.startOn = 'none';
    setS(all);
    unsaved.current = saveNow ? null : all;
    if (saveNow) void saveReceiptSettings(all);
  }
  // The words are saved when the box is left. On an iPhone a tap on another tab
  // closes this page without leaving the box first: then they are saved here.
  const unsaved = useRef<ReceiptSettings | null>(null);
  const saveWords = () => {
    if (unsaved.current) void saveReceiptSettings(unsaved.current);
    unsaved.current = null;
  };
  useEffect(() => saveWords, []);

  function pickKind(k: PrinterKind) {
    setKind(k);
    setPrinterKind(k);
  }

  async function connect() {
    setNote('');
    try {
      setPrinter(await choosePrinter());
    } catch (error) {
      if ((error as Error)?.name !== 'NotFoundError') setNote(t('That device is not a receipt printer the app can use. Choose another, or use the print page.'));
    }
  }

  // A test receipt with made-up items, to check the paper and the printer.
  async function test() {
    const sample = sampleReceipt(s);
    setNote('');
    if (kind === 'page') {
      setTesting(true);
      return;
    }
    try {
      await printBytes(escPos(receiptRows(sample), s.paper));
    } catch (error) {
      if (error instanceof NoPrinterError) return setNote(t('Tap Find printer first.'));
      setNote(t('The printer did not print. Is it switched on, with paper, and near the phone?'));
    }
  }

  return (
    <div className="card settings-card receipt-settings">
      <div className="receipt-toggle">
        <span>
          <strong>{t('Give receipts')}</strong>
          <small>{t('When on, Checkout asks: No receipt, Print or WhatsApp. For cashiers too.')}</small>
        </span>
        <button className={`switch${s.on ? ' on' : ''}`} role="switch" aria-checked={s.on} aria-label={t('Give receipts')} onClick={() => change({ on: !s.on })} />
      </div>

      {s.on && (
        <>
          <div className="receipt-toggle">
            <span>
              <strong>{t('We have a printer')}</strong>
              <small>{t('Off: only WhatsApp receipts. No printer needed.')}</small>
            </span>
            <button
              className={`switch${s.printer ? ' on' : ''}`}
              role="switch"
              aria-checked={s.printer}
              aria-label={t('We have a printer')}
              onClick={() => change({ printer: !s.printer })}
            />
          </div>

          {s.printer && (
            <>
              <h4>{t('At checkout, start on')}</h4>
              <div className="segmented">
                <button className={s.startOn === 'none' ? 'active' : ''} onClick={() => change({ startOn: 'none' })}>
                  {t('No receipt')}
                </button>
                <button className={s.startOn === 'print' ? 'active' : ''} onClick={() => change({ startOn: 'print' })}>
                  🖨️ {t('Print')}
                </button>
              </div>

              <h4>{t('Printer on this phone')}</h4>
              <div className="check-list">
                <label className={kind === 'page' ? 'on' : ''}>
                  <input type="radio" name="printer-kind" checked={kind === 'page'} onChange={() => pickKind('page')} />
                  <span>
                    <strong>📄 {t('Print page / PDF')}</strong>
                    <small>{t('Any printer this phone or computer knows, a USB receipt printer too, or save as PDF.')}</small>
                  </span>
                </label>
                <label className={kind === 'bluetooth' ? 'on' : ''}>
                  <input
                    type="radio"
                    name="printer-kind"
                    checked={kind === 'bluetooth'}
                    disabled={!bluetoothSupported()}
                    onChange={() => pickKind('bluetooth')}
                  />
                  <span>
                    <strong>📶 {t('Bluetooth receipt printer')}</strong>
                    <small>
                      {!bluetoothSupported()
                        ? t('Not on this phone. Bluetooth printing needs Chrome on Android or a computer.')
                        : printer
                          ? t('Connected: {name}', { name: printer })
                          : t('Small 58 mm printer, straight from the app.')}
                    </small>
                  </span>
                </label>
              </div>
              {kind === 'bluetooth' && (
                <div className="row-buttons">
                  <button className="secondary-button" onClick={connect}>
                    🔍 {printer ? t('Change printer') : t('Find printer')}
                  </button>
                  {printer && (
                    <button
                      className="link-button danger"
                      onClick={() => {
                        forgetPrinter();
                        setPrinter('');
                      }}
                    >
                      {t('Forget')}
                    </button>
                  )}
                </div>
              )}

              <h4>{t('Paper')}</h4>
              <div className="segmented">
                <button className={s.paper === 58 ? 'active' : ''} onClick={() => change({ paper: 58 })}>
                  58 mm
                </button>
                <button className={s.paper === 80 ? 'active' : ''} onClick={() => change({ paper: 80 })}>
                  80 mm
                </button>
              </div>
            </>
          )}

          <label className="receipt-label">
            {t('Phone number on receipt')}
            <input
              type="tel"
              inputMode="tel"
              maxLength={40}
              value={s.phone}
              placeholder="063 444 1234"
              onChange={(e) => change({ phone: e.target.value }, false)}
              onBlur={saveWords}
            />
          </label>
          <label className="receipt-label">
            {t('Words at the bottom')}
            <input
              maxLength={120}
              value={s.footer}
              placeholder={t('Thank you! Come again 🙏')}
              onChange={(e) => change({ footer: e.target.value }, false)}
              onBlur={saveWords}
            />
          </label>

          {s.printer && (
            <button className="secondary-button" onClick={test}>
              🧾 {t('Print a test receipt')}
            </button>
          )}
          {note && <p className="form-warning receipt-problem">{note}</p>}
          {s.printer && <ReceiptPaper rows={receiptRows(sampleReceipt(s))} paper={s.paper} />}
        </>
      )}
      {testing && <TestPrint settings={s} onClose={() => setTesting(false)} />}
    </div>
  );
}

// The print page for the test receipt (no sale behind it).
function TestPrint({ settings, onClose }: { settings: ReceiptSettings; onClose: () => void }) {
  return <ReceiptSheet saleId="" start="print" onClose={onClose} sample={sampleReceipt(settings)} />;
}

function sampleReceipt(s: ReceiptSettings): Receipt {
  return {
    code: 'TEST',
    shopName: t('Test receipt'),
    phone: s.phone,
    footer: s.footer,
    time: new Date(),
    staff: t('Owner'),
    customerName: null,
    customerPhone: null,
    lines: [{ name: t('Test receipt'), qty: '1', measured: false, unitPrice: 100, total: 100 }],
    total: 100,
    method: t('Cash'),
    paidCurrency: null,
    paidAmount: null,
    cashGiven: 100,
    change: 0,
    bookChange: 0,
  };
}
