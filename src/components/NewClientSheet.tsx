import { useState } from 'react';
import { addCustomer, sameClient } from '../customers/customerActions';
import { t } from '../i18n/i18n';
import { useBusy } from '../lib/useBusy';

// A small form to add a client from the Credit tab.
export function NewClientSheet({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');

  const [same, setSame] = useState(''); // someone in the app already: asked once
  const saving = useBusy(); // a double tap must not add the client twice
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (name.trim() === '') return;
    await saving.run(async () => {
      const found = same ? '' : await sameClient(name, phone);
      setSame(found);
      // Busy for a moment: a double tap must not go past the question.
      if (found) return void (await new Promise((done) => setTimeout(done, 600)));
      await addCustomer(name.trim(), phone.trim());
      onClose();
    });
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
          <input value={name} onChange={(e) => { setName(e.target.value); setSame(''); }} autoFocus />
        </label>
        <label>
          {t('Phone')}
          <input value={phone} inputMode="tel" onChange={(e) => { setPhone(e.target.value); setSame(''); }} placeholder={t('optional')} />
        </label>
        {same && <p className="form-warning">{t('You already have this client: {who}. Save again only if this is someone else.', { who: same })}</p>}
        <button className="primary-button" type="submit" disabled={name.trim() === '' || saving.busy}>
          {t('Save client')}
        </button>
      </form>
    </div>
  );
}
