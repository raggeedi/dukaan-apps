import { useState } from 'react';
import { addCustomer } from '../customers/customerActions';
import { t } from '../i18n/i18n';

// A small form to add a client from the Credit tab.
export function NewClientSheet({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (name.trim() === '') return;
    await addCustomer(name.trim(), phone.trim());
    onClose();
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <form className="sheet form" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <div className="sheet-header">
          <h2>{t('New client')}</h2>
          <button type="button" className="link-button" onClick={onClose}>{t('Cancel')}</button>
        </div>
        <label>
          {t('Name')} *
          <input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </label>
        <label>
          {t('Phone')}
          <input value={phone} inputMode="tel" onChange={(e) => setPhone(e.target.value)} placeholder={t('optional')} />
        </label>
        <button className="primary-button" type="submit" disabled={name.trim() === ''}>
          {t('Save client')}
        </button>
      </form>
    </div>
  );
}
