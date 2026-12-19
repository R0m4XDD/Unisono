import net from 'net';
import { describe, it, expect } from 'vitest';
import {
	findTlsClientHelloSplitPoints,
	TlsFragmentingStream,
	writeFragmentedTlsHello,
} from './dpiBypass';
import { parseRemoteProxyPayload, sanitizeConfig } from './NetworkProxyService';

function buildSyntheticClientHello(hostname: string): Buffer {
	const hostBuf = Buffer.from(hostname, 'ascii');
	const sniEntry = Buffer.concat([
		Buffer.from([0x00]), // host_name
		Buffer.from([(hostBuf.length >> 8) & 0xff, hostBuf.length & 0xff]),
		hostBuf,
	]);
	const sniList = Buffer.concat([
		Buffer.from([(sniEntry.length >> 8) & 0xff, sniEntry.length & 0xff]),
		sniEntry,
	]);
	const sniExt = Buffer.concat([
		Buffer.from([0x00, 0x00]), // extension type SNI
		Buffer.from([(sniList.length >> 8) & 0xff, sniList.length & 0xff]),
		sniList,
	]);
	const extensions = Buffer.concat([
		Buffer.from([(sniExt.length >> 8) & 0xff, sniExt.length & 0xff]),
		sniExt,
	]);

	const body = Buffer.concat([
		Buffer.from([0x03, 0x03]), // TLS 1.2
		Buffer.alloc(32, 0xaa), // random
		Buffer.from([0x00]), // session id len = 0
		Buffer.from([0x00, 0x02, 0x13, 0x01]), // 1 cipher suite
		Buffer.from([0x01, 0x00]), // 1 compression method
		extensions,
	]);

	const handshake = Buffer.concat([
		Buffer.from([
			0x01, // ClientHello
			(body.length >> 16) & 0xff,
			(body.length >> 8) & 0xff,
			body.length & 0xff,
		]),
		body,
	]);

	return Buffer.concat([
		Buffer.from([
			0x16, // Handshake record
			0x03,
			0x01,
			(handshake.length >> 8) & 0xff,
			handshake.length & 0xff,
		]),
		handshake,
	]);
}

describe('DPI Bypass & Hybrid Network helpers', () => {
	it('splits TLS ClientHello at header and inside SNI hostname', () => {
		const hello = buildSyntheticClientHello('music.youtube.com');
		const splits = findTlsClientHelloSplitPoints(hello, 2);
		expect(splits.length).toBe(2);
		expect(splits[0]).toBe(2);

		const sniIndex = hello.indexOf(Buffer.from('music.youtube.com', 'ascii'));
		expect(splits[1]).toBeGreaterThan(sniIndex);
		expect(splits[1]).toBeLessThan(sniIndex + 'music.youtube.com'.length);
	});

	it('ignores plain non-TLS payloads', () => {
		const plain = Buffer.from('GET / HTTP/1.1\r\nHost: example.com\r\n\r\n', 'utf8');
		expect(findTlsClientHelloSplitPoints(plain, 2)).toEqual([]);
	});

	it('preserves full TLS payload intact through TlsFragmentingStream over loopback', async () => {
		const hello = buildSyntheticClientHello('soundcloud.com');
		const receivedChunks: Buffer[] = [];

		const server = net.createServer(sock => {
			sock.on('data', chunk => receivedChunks.push(chunk));
		});
		await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
		const addr = server.address() as net.AddressInfo;

		const rawClient = net.connect({ host: '127.0.0.1', port: addr.port });
		await new Promise<void>(resolve => rawClient.once('connect', () => resolve()));

		const fragStream = new TlsFragmentingStream(rawClient, 2);
		await new Promise<void>((resolve, reject) => {
			fragStream.write(hello, err => (err ? reject(err) : resolve()));
		});
		await new Promise<void>(resolve => fragStream.end(() => resolve()));
		await new Promise(resolve => setTimeout(resolve, 30));

		const reassembled = Buffer.concat(receivedChunks);
		expect(reassembled.equals(hello)).toBe(true);
		expect(receivedChunks.length).toBeGreaterThanOrEqual(2);

		server.close();
	});

	it('fragments raw socket writes cleanly with writeFragmentedTlsHello', async () => {
		const hello = buildSyntheticClientHello('deezer.com');
		const parts: Buffer[] = [];
		const fakeSocket = {
			destroyed: false,
			setNoDelay: () => fakeSocket,
			write: (chunk: Buffer, cb?: (err?: Error | null) => void) => {
				parts.push(Buffer.from(chunk));
				cb?.(null);
				return true;
			},
		} as unknown as net.Socket;

		const fragmented = await writeFragmentedTlsHello(fakeSocket, hello, 2, 0);
		expect(fragmented).toBe(true);
		expect(parts.length).toBe(3);
		expect(Buffer.concat(parts).equals(hello)).toBe(true);
	});

	it('parses remote proxy JSON payloads in URI, object, and array formats', () => {
		expect(
			parseRemoteProxyPayload({
				proxy: 'socks5://alice:secret@198.51.100.10:1080',
				note: 'EU-1',
			})
		).toEqual({
			protocol: 'socks5',
			host: '198.51.100.10',
			port: 1080,
			username: 'alice',
			password: 'secret',
			label: 'EU-1',
		});

		expect(
			parseRemoteProxyPayload({
				proxies: [{ protocol: 'http', host: '203.0.113.5', port: 8080 }],
			})
		).toMatchObject({
			protocol: 'http',
			host: '203.0.113.5',
			port: 8080,
		});

		expect(parseRemoteProxyPayload({ enabled: false, proxy: '1.2.3.4:8080' })).toBeNull();
	});

	it('migrates legacy enabled proxy config safely', () => {
		const migrated = sanitizeConfig({ enabled: true, host: '203.0.113.10', port: 3128 });
		expect(migrated.mode).toBe('proxy');
		expect(migrated.enabled).toBe(true);

		const direct = sanitizeConfig({ enabled: false });
		expect(direct.mode).toBe('direct');
		expect(direct.enabled).toBe(false);
	});
});
