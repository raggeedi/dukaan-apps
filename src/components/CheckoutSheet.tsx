import { useState } from "react";
import { useQuery } from "@powersync/react";
import type { Customer } from "../db/schema";
import { formatMoney } from "../lib/money";
import { PAYMENT_METHODS, type PaymentMethod } from "../lib/payments";
import { addCustomer } from "../customers/customerActions";

export type CheckoutChoice = {
  customerId: string | null; // null = walk-in
  paidBy: PaymentMethod;
  cashGiven: number | null;
  clientCredit: number; // money we hold for this client, used up on this sale
  keepExtra: boolean; // client overpaid: keep the extra in the book
};

type Props = {
  total: number;
  onConfirm: (choice: CheckoutChoice) => void;
  onBack: () => void;
};

// The second step of selling, after the cart:
// 1) who is buying (walk-in or a saved client), 2) how they pay,
// 3) cash given: change, or for a client the difference goes in the book.
export function CheckoutSheet({ total, onConfirm, onBack }: Props) {
  const [buyer, setBuyer] = useState<"walkin" | "client">("walkin");
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [addingClient, setAddingClient] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [paidBy, setPaidBy] = useState<PaymentMethod>("cash");
  const [cashGiven, setCashGiven] = useState("");
  // When a client pays extra: keep it in the book (true) or give change (false).
  const [keepExtra, setKeepExtra] = useState(true);

  // Clients whose name or phone matches the search box.
  const { data: clients } = useQuery<Customer>(
    `SELECT * FROM customers WHERE name LIKE ? OR phone LIKE ? ORDER BY name LIMIT 20`,
    [`%${search}%`, `%${search}%`],
  );

  const isClient = buyer === "client" && customerId !== null;

  // The selected client's balance in the book (+ you demand, − client demands).
  const { data: balanceRows } = useQuery<{ balance: number }>(
    "SELECT COALESCE(SUM(amount), 0) AS balance FROM credit_entries WHERE customer_id = ?",
    [customerId ?? ""],
  );
  const balance = isClient ? (balanceRows[0]?.balance ?? 0) : 0;
  // If the client demands money from us, it is used up first on this sale.
  const clientCredit = Math.min(Math.max(0, -balance), total);
  const toPay = total - clientCredit;

  // Difference = cash handed over minus what they must pay now.
  const given = Number(cashGiven) || 0;
  const difference = given - toPay;
  // Handy buttons under the keypad: the exact amount and common notes.
  const quickAmounts = [toPay, 5000, 10000, 20000];

  // The big keypad: each key adds digits to the cash given, ⌫ removes one.
  function pressKey(key: string) {
    if (key === "⌫") setCashGiven((v) => v.slice(0, -1));
    else setCashGiven((v) => (v + key).replace(/^0+/, "").slice(0, 9));
  }

  const buyerReady = buyer === "walkin" || customerId !== null;
  // A client may pay less (you demand the rest). A walk-in must pay in full.
  const paymentReady =
    paidBy !== "cash" || (cashGiven !== "" && (difference >= 0 || isClient));
  const cashEntered = paidBy === "cash" && cashGiven !== "";

  // Words on the Confirm button.
  let confirmLabel = `Confirm payment · ${formatMoney(toPay)}`;
  if (cashEntered && isClient && difference < 0)
    confirmLabel = `Confirm · You demand ${formatMoney(-difference)}`;
  if (cashEntered && isClient && difference > 0 && keepExtra)
    confirmLabel = `Confirm · Client demands ${formatMoney(difference)}`;

  async function saveNewClient() {
    if (newName.trim() === "") return;
    const id = await addCustomer(newName.trim(), newPhone.trim());
    setCustomerId(id); // Select the new client straight away.
    setAddingClient(false);
    setNewName("");
    setNewPhone("");
    setSearch("");
  }

  function confirm() {
    onConfirm({
      customerId: buyer === "client" ? customerId : null,
      paidBy,
      cashGiven: paidBy === "cash" ? given : null,
      clientCredit,
      keepExtra,
    });
  }

  return (
    <div className="sheet-backdrop" onClick={onBack}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>Checkout</h2>
          <button className="link-button" onClick={onBack}>
            Back to cart
          </button>
        </div>
        <div className="checkout-total">{formatMoney(total)}</div>

        {/* ---- 1. Who is buying ---- */}
        <h3>Who is buying?</h3>
        <div className="segmented">
          <button
            className={buyer === "walkin" ? "active" : ""}
            onClick={() => setBuyer("walkin")}
          >
            🚶 Walk-in
          </button>
          <button
            className={buyer === "client" ? "active" : ""}
            onClick={() => setBuyer("client")}
          >
            👤 Client
          </button>
        </div>

        {buyer === "client" && !addingClient && (
          <div className="client-picker">
            <input
              type="search"
              placeholder="Search name or phone"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {clients.map((c) => (
              <button
                key={c.id}
                className={
                  c.id === customerId ? "client-row selected" : "client-row"
                }
                onClick={() => setCustomerId(c.id)}
              >
                <strong>{c.name}</strong>
                <span>{c.phone}</span>
              </button>
            ))}
            <button
              className="link-button"
              onClick={() => setAddingClient(true)}
            >
              + Add new client
            </button>
          </div>
        )}

        {buyer === "client" && addingClient && (
          <div className="client-picker">
            <input
              placeholder="Client name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              autoFocus
            />
            <input
              placeholder="Phone (optional)"
              inputMode="tel"
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
            />
            <div className="count-row">
              <button
                className="link-button"
                onClick={() => setAddingClient(false)}
              >
                Cancel
              </button>
              <button
                className="secondary-button"
                disabled={newName.trim() === ""}
                onClick={saveNewClient}
              >
                Save client
              </button>
            </div>
          </div>
        )}

        {isClient && balance > 0 && (
          <p className="sheet-note">
            You already demand {formatMoney(balance)} from this client.
          </p>
        )}
        {isClient && clientCredit > 0 && (
          <div className="change-box demand">
            <span>Client's money used</span>
            <strong>−{formatMoney(clientCredit)}</strong>
          </div>
        )}
        {clientCredit > 0 && (
          <p className="sheet-note">Left to pay now: {formatMoney(toPay)}</p>
        )}

        {/* ---- 2. How are they paying ---- */}
        <h3>How are they paying?</h3>
        <div className="pay-methods">
          {PAYMENT_METHODS.map((m) => (
            <button
              key={m.id}
              className={`pay-method ${m.id} ${paidBy === m.id ? "active" : ""}`}
              onClick={() => setPaidBy(m.id)}
            >
              <span>{m.icon}</span>
              {m.label}
            </button>
          ))}
        </div>

        {/* ---- 3. Cash given and change (cash only) ---- */}
        {paidBy === "cash" && (
          <>
            <h3>Cash given</h3>
            <div className="cash-display" aria-live="polite">
              <small>Tap the amount the buyer handed you</small>
              <strong>{formatMoney(given)}</strong>
            </div>
            <div className="quick-cash">
              {quickAmounts.map((n, i) => (
                <button key={i} onClick={() => setCashGiven(String(n))}>
                  {i === 0 ? "Exact" : n.toLocaleString("en-US")}
                </button>
              ))}
            </div>
            <div className="keypad">
              {[
                "1",
                "2",
                "3",
                "4",
                "5",
                "6",
                "7",
                "8",
                "9",
                "000",
                "0",
                "⌫",
              ].map((k) => (
                <button
                  key={k}
                  onClick={() => pressKey(k)}
                  aria-label={k === "⌫" ? "Delete last number" : k}
                >
                  {k}
                </button>
              ))}
            </div>

            {/* Paid extra. Walk-in: give change. Client: keep it in the book, or give change. */}
            {cashEntered && difference > 0 && isClient && (
              <div className="segmented extra-choice">
                <button
                  className={keepExtra ? "active" : ""}
                  onClick={() => setKeepExtra(true)}
                >
                  Keep in book
                </button>
                <button
                  className={!keepExtra ? "active" : ""}
                  onClick={() => setKeepExtra(false)}
                >
                  Give change
                </button>
              </div>
            )}
            {cashEntered && difference > 0 && isClient && keepExtra ? (
              <div className="change-box demand">
                <span>Client demands</span>
                <strong>{formatMoney(difference)}</strong>
              </div>
            ) : (
              cashEntered &&
              difference >= 0 && (
                <div className="change-box">
                  <span>Change to give</span>
                  <strong>{formatMoney(difference)}</strong>
                </div>
              )
            )}

            {/* Paid less. Client: you demand the rest. Walk-in: not allowed. */}
            {cashEntered && difference < 0 && (
              <div
                className={isClient ? "change-box credit" : "change-box short"}
              >
                <span>{isClient ? "You demand" : "Still short"}</span>
                <strong>{formatMoney(-difference)}</strong>
              </div>
            )}
            {cashEntered && difference < 0 && !isClient && (
              <p className="sheet-note">
                Choose a client to demand the rest later.
              </p>
            )}
          </>
        )}

        <button
          className="primary-button"
          disabled={!buyerReady || !paymentReady}
          onClick={confirm}
        >
          {confirmLabel}
        </button>
      </div>
    </div>
  );
}
