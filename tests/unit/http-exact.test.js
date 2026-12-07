const http = require('http');
const { createDepinNodeRouter, getRPC, parseRpcJson } = require('@neuraiproject/neurai-rpc');
const { create } = require('../../http');
const { parse } = require('lossless-json');
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const close = server => new Promise(resolve => server.close(resolve));
const nodeDeps = { getNodes: () => [], getIdentity: async () => ({ service_id: 'test', network: 'regtest', genesis_hash: 'a'.repeat(64) }) };
test('raw HTTP parameters survive proxy and real RPC client; replies and cache stay exact', async () => {
  const captured = [];
  const upstream = http.createServer((req, res) => {
    let text = ''; req.on('data', chunk => text += chunk); req.on('end', () => {
      captured.push(text);
      res.setHeader('content-type', 'application/json');
      res.end('{"result":{"balance":10000000000000001,"value":100000000.00000001},"error":null}');
    });
  });
  await listen(upstream);
  const rpc = getRPC('test', 'test', `http://127.0.0.1:${upstream.address().port}`);
  const service = create({ enabled: true }, {}, { nodeDeps, rpc });
  const server = http.createServer(service.handleRequest); await listen(server);
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    const params = '[100000000.00000001,9007199254740993,1e-8,{"nested":[true,null,"1",1]}]';
    const body = '{"method":"getaddressbalance","params":' + params + '}';
    const send = async body => parseRpcJson(await (await fetch(url + '/rpc', { method: 'POST', body })).text());
    const first = await send(body);
    expect(first.result).toEqual({ balance: '10000000000000001', value: '100000000.00000001' });
    expect(await send(body)).toEqual(first);
    expect(captured).toHaveLength(1);
    expect(captured[0]).toContain('"params":' + params);
    await send('{"method":"getaddressbalance","params":[1]}');
    await send('{"method":"getaddressbalance","params":["1"]}');
    expect(captured).toHaveLength(3);
    service.onBlock('new'); await send(body); expect(captured).toHaveLength(4);
    const settings = await (await fetch(url + '/settings')).json();
    expect(settings).toMatchObject({ exact_amounts: true, amounts: 'rpc-native-units', network: 'regtest' });
    expect((await fetch(url + '/rpc')).status).toBe(405);
  } finally { await close(server); await close(upstream); }
});
// The descriptor fields the router reads to learn which pool a node serves
const classicDescriptor = {
  protocol: 6, network: 'aa'.repeat(32), pool_root: '&TEST', instance_id: 'bb'.repeat(32),
  pool_pubkey: '02' + 'cc'.repeat(32), body_kind: 0, body: '00',
};
const pqDescriptor = {
  protocol: 7, network: 'aa'.repeat(32), pool_root: '&TEST', instance_id: 'bb'.repeat(32),
  pool_address: 'tpq1zpooladdress', transport_key_id: 'dd'.repeat(32), body_kind: 0, body: '00',
};
function depinService(forward) {
  const route = createDepinNodeRouter(() => [{ rpc: forward }], () => 'a'.repeat(64));
  const rpc = async (method, params) => (await route(method, params)).rpc(method, params);
  return http.createServer(create({ enabled: true }, {}, { nodeDeps, rpc }).handleRequest);
}
// HTTP parses requests with lossless-json: the protocol reaches the node as a
// LosslessNumber, which String() turns into its exact text.
const protocolOf = params => String(params[0].protocol);
const bootstrap = (server, protocol) => fetch(`http://127.0.0.1:${server.address().port}/rpc`, {
  method: 'POST',
  body: JSON.stringify({ method: 'depingetmsginfo', params: [{ protocol, request_id: 'a'.repeat(64), timestamp_ms: 1 }] }),
});
test('HTTP forwards RPC 6 bootstrap and reports the supported versions to RPC 5 clients', async () => {
  const forward = jest.fn().mockResolvedValue(classicDescriptor);
  const server = depinService(forward);
  await listen(server);
  try {
    const current = await bootstrap(server, 6);
    expect(current.status).toBe(200);
    expect((await current.json()).result.protocol).toBe(6);
    const legacy = await bootstrap(server, 5);
    expect(legacy.status).toBe(500);
    expect((await legacy.json()).error).toMatchObject({
      code: -8, data: { depin_error: 'unsupported_protocol', expected_protocol: 6, accepted_protocols: [6, 7] },
    });
    // One discovery of the router and the client's own request; the RPC 5
    // request never reaches a node.
    expect(forward).toHaveBeenCalledTimes(2);
    expect(forward.mock.calls.map(([, params]) => protocolOf(params))).toEqual(['6', '6']);
  } finally {
    await close(server);
  }
});
test('HTTP forwards RPC 7 bootstrap to a PQ pool; RPC 6 gets its hint', async () => {
  // A PQ pool refuses protocol 6 with an unsigned hint that names protocol 7
  const unsupported = {
    error: { code: -8, message: 'DePIN unsupported_protocol: this pool serves protocol 7 (pq mode)',
      data: { depin_error: 'unsupported_protocol', expected_protocol: 7, mode: 'pq' } },
  };
  const forward = jest.fn(async (_method, params) => {
    if (protocolOf(params) === '7') return pqDescriptor;
    throw unsupported;
  });
  const server = depinService(forward);
  await listen(server);
  try {
    const pq = await bootstrap(server, 7);
    expect(pq.status).toBe(200);
    expect((await pq.json()).result).toMatchObject({ protocol: 7, pool_address: 'tpq1zpooladdress' });
    const classic = await bootstrap(server, 6);
    expect(classic.status).toBe(500);
    expect((await classic.json()).error).toMatchObject({
      code: -8, data: { depin_error: 'unsupported_protocol', expected_protocol: 7 },
    });
  } finally {
    await close(server);
  }
});

test('live coin/spend queries bypass cache and old rejected promise cannot remove replacement', () => {
  const cache = require('../../http/cache-service').create();
  expect(cache.shouldCache('gettxout')).toBe(false);
  expect(cache.shouldCache('getspentinfo')).toBe(false);
  const old = Promise.resolve(1), fresh = Promise.resolve(2);
  cache.put('getaddressbalance', parse('[1]'), old); cache.clear();
  cache.put('getaddressbalance', parse('[1]'), fresh);
  cache.remove('getaddressbalance', parse('[1]'), old);
  expect(cache.get('getaddressbalance', parse('[1]'))).toBe(fresh);
});

test('spent index observes replacement, confirmation and eviction without a block notification', async () => {
  let current = { txid: 'b'.repeat(64), index: 0, height: -1 }, calls = 0;
  const rpc = async () => {
    calls++;
    if (!current) throw Object.assign(new Error('Unable to get spent info'), { code: -5 });
    return structuredClone(current);
  };
  const service = create({ enabled: true }, {}, { nodeDeps, rpc });
  const server = http.createServer(service.handleRequest); await listen(server);
  const url = `http://127.0.0.1:${server.address().port}/rpc`;
  const request = async () => {
    const reply = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ method: 'getspentinfo', params: [{ txid: 'a'.repeat(64), index: 0 }] }) });
    return { status: reply.status, body: await reply.json() };
  };
  try {
    expect((await request()).body.result).toEqual(current);
    current = { txid: 'c'.repeat(64), index: 0, height: -1 };
    expect((await request()).body.result).toEqual(current);
    current.height = 120;
    expect((await request()).body.result).toEqual(current);
    current = null;
    expect(await request()).toEqual({ status: 500, body: { error: { message: 'Unable to get spent info', code: -5 } } });
    current = { txid: 'd'.repeat(64), index: 0, height: -1 };
    expect((await request()).body.result).toEqual(current);
    expect(calls).toBe(5);
  } finally { await close(server); }
});
