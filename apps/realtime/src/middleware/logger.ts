// ─── middleware/logger.ts ─────────────────────────────────────────────────────
// Record connection lifecycle without logging handshake addresses or client payloads.

import type { Socket } from "socket.io";

type NextFn = (err?: Error) => void;

export function loggerMiddleware(socket: Socket, next: NextFn): void {
  const write = (event: string) => console.info(JSON.stringify({
    service: 'realtime', event, connectionId: socket.id, timestamp: new Date().toISOString(),
  }));
  write('socket_connected');
  socket.on('disconnect', () => write('socket_disconnected'));

  next();
}
