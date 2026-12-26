// Node access needed by local wallet builders. Never expose node wallet/admin
// commands: private keys and transaction construction stay on the client.
const { callRPC } = require('./rpc');
const { requireHello, requireSynced, MethodError } = require('./common');
const { ERROR_CODES } = require('./protocol');
const { toClientError, isThrottled } = require('../rpcError');
const { filterRpcResult } = require('../rpcResults');
const METHODS = Object.freeze([
  'getblockchaininfo', 'getblockcount', 'getblockhash', 'getblockheader',
  // Pool recovery reads the confirmed state chain and independently checks
  // the spent index. No proof generation or private wallet data is relayed.
  'getbestblockhash', 'getblock', 'getspentinfo', 'getrawmempool', 'decoderawtransaction',
  // Seldon v1 private pool: public totals at the tip (Neurai 0.9.0 Positronic).
  'getseldonstate',
  // Neurai 0.9.0 Positronic removes the four getprivacypool* reads below. They
  // stay for the nodes that still serve them; with a Positronic one the wallet
  // gets node_code -32601 and falls back to getspentinfo.
  // The confirmed state thread in pages (node -spentindex -txindex): one call
  // replaces several reads per pool operation. The wallet still checks every
  // transaction against its pinned instance.
  'getprivacypoolinfo', 'getprivacypoolupdates',
  // The sealed chunks of a pool's history (node -privacypoolindex): their list
  // with each part's SHA-256, and one part at a time (at most 1 MiB). Public
  // data; the wallet checks every part against the list and the live opening.
  'getprivacypoolchunks', 'getprivacypoolchunk',
  // NIP-047 light-client scanning (node -silentpaymentindex): public tweaks
  // only; the wallet applies its scan key locally. getblock verbosity 3 lets it
  // recompute a record to audit the service.
  'getsilentpaymentindexinfo', 'getsilentpaymenttweaks', 'getsilentpaymenttweaksrange',
  // NIP-048 asset channel messages from the chain-wide index (node -channelmessageindex).
  'getchannelmessages',
  'getaddressbalance', 'getaddressdeltas', 'getaddressutxos', 'getaddressmempool',
  'getrawtransaction', 'gettxout', 'estimatesmartfee', 'getassetdata',
  'listassets', 'listassetbalancesbyaddress', 'listaddressesbyasset',
  'checkaddresstag', 'listtagsforaddress', 'listaddressesfortag',
  'checkaddressrestriction', 'checkglobalrestriction', 'getverifierstring',
  'isvalidverifierstring', 'listdepinaddresses', 'listdepinholders', 'checkdepinvalidity',
  'validateaddress', 'getpubkey', 'testmempoolaccept',
  // Reduced like over HTTP (rpcResults.js): wallets read relayfee to price transactions.
  'getnetworkinfo',
]);
const capability = { methods: METHODS, amounts: 'rpc-native-units', numeric_encoding: 'safe-number-or-string' };
async function handle(session, params) {
  requireHello(session);
  if (session.protocol !== 'wss/2') throw new MethodError(ERROR_CODES.UNSUPPORTED_PROTOCOL, 'wallet RPC requires wss/2');
  requireSynced();
  if (!params || !METHODS.includes(params.method)) throw new MethodError(ERROR_CODES.METHOD_NOT_FOUND, 'Unsupported wallet RPC method');
  if (!Array.isArray(params.params)) throw new MethodError(ERROR_CODES.INVALID_PARAMS, 'RPC params must be an array');
  try { return filterRpcResult(params.method, await callRPC(params.method, params.params)); }
  catch (error) {
    // Refused by the service-wide limit on reads that flush the node's state.
    if (isThrottled(error)) throw new MethodError(ERROR_CODES.RATE_LIMITED, error.message, { retry_after_seconds: error.retryAfterSeconds });
    const detail = toClientError(error, 'wallet RPC failed');
    throw new MethodError(ERROR_CODES.INTERNAL_ERROR, detail.message, { node_code: detail.code });
  }
}
module.exports = { capability, handle };
