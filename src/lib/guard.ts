import "server-only";
import http from "node:http";
import https from "node:https";
import dns from "node:dns";
import net from "node:net";
import zlib from "node:zlib";

const block = new net.BlockList();
for (const [a, p] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3],
] as const) block.addSubnet(a, p, "ipv4");

function isPrivate(ip: string): boolean {
  if (net.isIPv4(ip)) return block.check(ip, "ipv4");
  // Only allow global unicast IPv6 (2000::/3), minus 6to4.
  return !/^[23]/.test(ip.toLowerCase()) || ip.startsWith("2002:");
}

export interface SafeResponse {
  status: number;
  url: string;
  headers: http.IncomingHttpHeaders;
  body: string;
}

interface Opts {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

function once(url: URL, o: Opts): Promise<SafeResponse> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!/^https?:$/.test(url.protocol)) throw new Error("Only http(s) URLs are allowed");
  if (net.isIP(host) && isPrivate(host)) throw new Error("Private network addresses are blocked");
  const lookup: net.LookupFunction = (hostname, options, cb) => {
    dns.lookup(hostname, { ...options, all: true }, (err, list) => {
      if (err) return cb(err, "", 4);
      if (!list.length || list.some((a) => isPrivate(a.address))) {
        return cb(new Error("Private network addresses are blocked"), "", 4);
      }
      if (options.all) return cb(null, list);
      cb(null, list[0].address, list[0].family);
    });
  };
  return new Promise((resolve, reject) => {
    const req = (url.protocol === "https:" ? https : http).request(
      url,
      {
        method: o.method ?? "GET",
        lookup,
        signal: AbortSignal.timeout(20000),
        headers: {
          "user-agent": "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126 Mobile Safari/537.36",
          "accept-language": "en-US,en;q=0.9",
          "accept-encoding": "gzip",
          ...o.headers,
        },
      },
      (res) => {
        const stream = res.headers["content-encoding"] === "gzip" ? res.pipe(zlib.createGunzip()) : res;
        const chunks: Buffer[] = [];
        let size = 0;
        const done = () =>
          resolve({
            status: res.statusCode ?? 0,
            url: url.href,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        stream.on("data", (c: Buffer) => {
          size += c.length;
          chunks.push(c);
          if (size > 3_000_000) {
            done();
            req.destroy();
          }
        });
        stream.on("end", done);
        stream.on("error", reject);
      },
    );
    req.on("error", reject);
    if (o.body) req.write(o.body);
    req.end();
  });
}

export async function safeFetch(input: string, o: Opts = {}): Promise<SafeResponse> {
  let url = new URL(input);
  for (let i = 0; i < 6; i++) {
    const res = await once(url, o);
    const loc = res.headers.location;
    if (res.status >= 300 && res.status < 400 && loc && !o.body) {
      url = new URL(loc, url);
      continue;
    }
    return res;
  }
  throw new Error("Too many redirects");
}
