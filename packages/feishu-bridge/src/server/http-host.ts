import { createServer, type IncomingMessage } from "node:http";

export type NodeHttpHostConfig = {
  host?: string;
  port?: number;
  path?: string;
};

export type NodeHttpHostDependencies = {
  handler: (request: Request) => Promise<Response>;
  config?: NodeHttpHostConfig;
};

export type NodeHttpHost = {
  start: () => Promise<void>;
  stop: () => Promise<void>;
  address: () => { host: string; port: number; path: string };
};

const readIncomingBody = async (request: IncomingMessage): Promise<Buffer> => {
  const chunks: Buffer[] = [];

  for await (const chunk of request) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }

  return Buffer.concat(chunks);
};

const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_PORT = 4319;
const DEFAULT_PATH = "/plugin-ingress";

export const createNodeHttpHost = (deps: NodeHttpHostDependencies): NodeHttpHost => {
  const host = deps.config?.host ?? DEFAULT_HOST;
  const configuredPort = deps.config?.port ?? DEFAULT_PORT;
  const path = deps.config?.path ?? DEFAULT_PATH;
  let listeningPort = configuredPort;

  const server = createServer((req, res) => {
    void (async () => {
      const requestUrl = new URL(req.url ?? "/", `http://${host}:${listeningPort}`);
      if (requestUrl.pathname !== path) {
        res.writeHead(404);
        res.end();
        return;
      }

      const body = await readIncomingBody(req);
      const headers = new Headers();
      for (const [headerName, headerValue] of Object.entries(req.headers)) {
        if (Array.isArray(headerValue)) {
          headers.set(headerName, headerValue.join(","));
          continue;
        }
        if (typeof headerValue === "string") {
          headers.set(headerName, headerValue);
        }
      }

      const request = new Request(requestUrl, {
        method: req.method,
        headers,
        body: body.length > 0 ? body : undefined
      });

      const response = await deps.handler(request);
      for (const [headerName, headerValue] of response.headers.entries()) {
        res.setHeader(headerName, headerValue);
      }

      res.statusCode = response.status;
      const responseBody = Buffer.from(await response.arrayBuffer());
      res.end(responseBody);
    })().catch(() => {
      res.writeHead(500);
      res.end();
    });
  });

  return {
    start: async () => {
      if (server.listening) {
        return;
      }

      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(configuredPort, host, () => {
          server.off("error", reject);
          const address = server.address();
          if (address && typeof address === "object") {
            listeningPort = address.port;
          }
          resolve();
        });
      });
    },
    stop: async () => {
      if (!server.listening) {
        return;
      }

      await new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
            return;
          }
          resolve();
        });
      });
    },
    address: () => ({ host, port: listeningPort, path })
  };
};
