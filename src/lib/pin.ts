// A PIN is never saved as it is. We save a "hash": a scrambled version made
// with SHA-256 that can't be turned back into the PIN. To check a PIN, we
// scramble what was typed the same way and compare the two.
// The staff member's id is mixed in, so two people with the same PIN
// still get different hashes.
export async function hashPin(pin: string, staffId: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${staffId}:${pin}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function pinMatches(pin: string, staffId: string, savedHash: string | null): Promise<boolean> {
  if (!savedHash) return true; // No PIN set: anyone can switch to this person.
  return (await hashPin(pin, staffId)) === savedHash;
}
