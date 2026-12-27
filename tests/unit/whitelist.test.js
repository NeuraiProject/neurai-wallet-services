const { isWhitelisted, EXTRA_METHODS } = require('../../http/whitelist');
const cacheServiceMod = require('../../http/cache-service');

/*
DePIN RPC 6 is served on the node's RPC port, so depin* methods go through
/rpc and the whitelist like any other method. Pin down the decisions that are
easy to regress:
  1. which depin* methods are exposed (anything needing the node's wallet is out)
  2. nothing derived from the message pool is cached (the cache follows blocks,
     the pool does not, and every pool reply is signed with the live pool key)
*/

const exposed = [
  'depinchallenge',
  'depinclearmsg',
  'depingetmsginfo',
  'depinlistsections',
  'depinmcpstatus',
  'depinpoolstats',
  'depinreceivemsg',
  'depinreceiveseq',
  'depinsubmitmsg',
  'depingetancestorrecipients',
  'depingetkemkeys',
  'checkdepinvalidity',
  'listdepinholders',
  'listdepinaddresses',
  'getpubkey',
];
const rejected = [
  ['depingetmsg', "decrypts with the node's wallet keys"],
  ['depinsendmsg', 'signs with a wallet address'],
  ['depinsignrpc', 'signs an RPC 6 or RPC 7 request using the local wallet'],
  ['depinkeminfo', "derives a reception key from the node's wallet seed"],
  ['depinpublishkemkey', "spends from the node's wallet to publish a reception key"],
  ['depinsignrequest', "signs a challenge request with the node's wallet keys"],
  ['depinsignchallenge', "signs a challenge with the node's wallet keys"],
  ['depinopenmsg', "opens a message with the recipient key in the node wallet"],
  ['depindecrypt', "opens an encrypted reply with the node's wallet keys"],
  ['depinpoolpkey', 'operator bootstrap of the service wallet'],
  ['listpqaddresses', 'lists PQ addresses in the wallet'],
  ['depingetpoolcontent', 'removed from the node'],
  ['getibdstatus', 'diagnostics, absent from the mainnet node'],
  ['dumpextkeypq', 'post-quantum key material'],
  ['exportxpqpub', 'post-quantum key material'],
  ['signmessagewithprivkey', 'clients sign locally'],
  ['opendepin', 'DePIN transfer state: owner-only wallet write'],
  ['closedepin', 'DePIN transfer state: owner-only wallet write'],
  ['sealdepin', 'DePIN transfer state: owner-only wallet write'],
  ['walletpassphrase', 'unlocks the node wallet'],
  ['walletlock', 'node wallet control'],
  ['getblockdeltas', 'heavy per-block address deltas'],
];

test.each(exposed)('%s is whitelisted', (method) => {
  expect(isWhitelisted(method)).toBe(true);
});

test.each(rejected)('%s is NOT whitelisted (%s)', (method) => {
  expect(isWhitelisted(method)).toBe(false);
});

test('nothing from the message pool is cached; DePIN chain queries are', () => {
  const cache = cacheServiceMod.create();
  for (const method of exposed.filter((m) => m.startsWith('depin'))) {
    expect([method, cache.shouldCache(method)]).toEqual([method, false]);
  }
  for (const method of ['checkdepinvalidity', 'listdepinholders', 'listdepinaddresses', 'getpubkey']) {
    expect([method, cache.shouldCache(method)]).toEqual([method, true]);
  }
});

test('getnetworkinfo is public (reduced by rpcResults.js); slow or operator methods are opt-in only', () => {
  expect(isWhitelisted('getnetworkinfo')).toBe(true);
  expect(EXTRA_METHODS).toEqual(['gettxoutsetinfo', 'getmininginfo', 'getconnectioncount', 'getnettotals']);
  for (const method of EXTRA_METHODS) expect([method, isWhitelisted(method)]).toEqual([method, false]);
  const cache = cacheServiceMod.create();
  for (const method of ['getnetworkinfo', 'gettxoutsetinfo', 'getmininginfo']) {
    expect([method, cache.shouldCache(method)]).toEqual([method, true]);
  }
});

test.each(['getseldonstate', 'getseldonupdates', 'getblockchaininfo', 'getbestblockhash', 'getblockhash', 'getrawtransaction'])(
  '%s stays live for local wallet synchronization', method => {
    expect(isWhitelisted(method)).toBe(true);
    expect(cacheServiceMod.create().shouldCache(method)).toBe(false);
  },
);
test.each([
  'getnewprivateaddress', 'getprivatebalance', 'getprivatepayment', 'listprivatetransactions', 'privatedeposit',
  'privatesend', 'privatewithdraw', 'rescanprivatewallet', 'restoreprivateaccounts', 'retryprivatepayment',
  'prepareprivatedeposit', 'exportprivateviewkey', 'exportprivateauditkey', 'importprivateviewkey',
  'forgetprivateviewkey', 'scanprivateaudit', 'exportprivateauditreport', 'getprivatepaymentproof',
  'verifyprivatepaymentproof',
  'getprivacypoolinfo', 'getprivacypoolupdates', 'getprivacypoolchunks', 'getprivacypoolchunk',
])('%s stays out of the public interface', method => {
  expect(isWhitelisted(method)).toBe(false);
});

// neurai-rpc 0.9.0 / node c665ba3: light-client indexes are public, while the
// NIP-048 reward tooling and the silent-payment wallet calls stay out.
test.each(['getsilentpaymentindexinfo', 'getsilentpaymenttweaks', 'getsilentpaymenttweaksrange', 'getchannelmessages'])(
  '%s is whitelisted (light-client index)', method => {
    expect(isWhitelisted(method)).toBe(true);
  },
);

test.each([
  ['bumpfee', 'removed from the node with RBF'],
  ['createdistributionbatch', 'funds and signs from the node wallet'],
  ['getdistributionplan', 'reward plan tooling'],
  ['getdistributionbatches', 'reward plan tooling'],
  ['getdistributionproof', 'reward plan tooling'],
  ['verifydistribution', 'reward plan tooling'],
  ['getsnapshotannouncement', 'reward plan tooling'],
  ['getsnapshotrecipients', 'reward plan tooling'],
  ['replaysnapshot', 'reads every block since asset activation'],
  ['sendsilentpayments', 'spends from the node wallet'],
  ['getsilentpaymentcode', "the node wallet's payment code"],
  ['exportsilentpaymentviewkey', "the node wallet's scan key"],
  ['importsilentpaymentviewkey', 'node wallet write'],
  ['listsilentpayments', "the node wallet's payments"],
  ['rescansilentpayments', 'node wallet rescan'],
])('%s is NOT whitelisted (%s)', (method) => {
  expect(isWhitelisted(method)).toBe(false);
});

test('one block of silent-payment data and channel messages are cached; range and index state stay live', () => {
  const cache = cacheServiceMod.create();
  expect(cache.shouldCache('getsilentpaymenttweaks')).toBe(true);
  expect(cache.shouldCache('getchannelmessages')).toBe(true);
  expect(cache.shouldCache('getsilentpaymenttweaksrange')).toBe(false);
  expect(cache.shouldCache('getsilentpaymentindexinfo')).toBe(false);
});
