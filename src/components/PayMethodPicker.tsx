import { payMethods, type PaymentMethod } from '../lib/payments';
import { tWord } from '../i18n/i18n';

// The buttons to pick how money is paid: Cash, MTN MoMo, EVC Plus, Salaam Bank...
// Only the ways this shop switched on (More → Money and payments) show.
// noCash leaves out cash: which mobile money, when the rest is paid in cash.
export function PayMethodPicker({ value, onPick, style, noCash = false }: { value: string; onPick: (m: PaymentMethod) => void; style?: React.CSSProperties; noCash?: boolean }) {
  return (
    <div className="pay-methods" style={style}>
      {payMethods().filter((m) => !(noCash && m.id === 'cash')).map((m) => (
        <button
          type="button"
          key={m.id}
          className={`pay-method ${value === m.id ? 'active' : ''}`}
          style={value === m.id ? { borderColor: m.color } : undefined}
          onClick={() => onPick(m.id)}
        >
          <span>{m.icon}</span>
          {tWord(m.label)}
        </button>
      ))}
    </div>
  );
}
