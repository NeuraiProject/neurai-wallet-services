// A public endpoint must not relay private Seldon addresses or exported
// credentials as arguments to otherwise public methods (including batches).
function containsPrivateIdentifier(value) {
  const pending = [value];
  while (pending.length) {
    const item = pending.pop();
    if (typeof item === 'string') {
      if (/^\s*(?:xsel534c4131|xsview1|xsaudit1)/i.test(item)) return true;
    } else if (item && typeof item === 'object') {
      for (const key of Object.keys(item)) pending.push(item[key]);
    }
  }
  return false;
}

// Deposit and private spend carriers cannot identify a payee. A withdrawal
// has a separate transparent output, also spendable as a later prevout.
function publicAddresses(spk) {
  if (!spk || spk.type === 'nulldata' || /^6a/i.test(spk.hex || '')) return [];
  const addresses = Array.isArray(spk.addresses) && spk.addresses.length ? spk.addresses : [spk.address];
  return addresses.filter(address => typeof address === 'string' && address && !containsPrivateIdentifier(address));
}
module.exports = { containsPrivateIdentifier, publicAddresses };
