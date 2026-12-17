import { Socket } from 'socket.io-client';
import { RealtimeService } from '../services/realtime.service';

/** Socket finto per i test: nessuna connessione di rete. */
export const fakeSocket = {
  connected: false,
  auth: {},
  on: (..._args: any[]) => fakeSocket,
  once: (..._args: any[]) => fakeSocket,
  off: (..._args: any[]) => fakeSocket,
  emit: (..._args: any[]) => fakeSocket,
  disconnect: () => fakeSocket,
  connect: () => fakeSocket,
} as unknown as Socket;

export const realtimeStub = {
  connection: fakeSocket,
  connect: () => fakeSocket,
  disconnect: () => {},
};

export const realtimeStubProvider = {
  provide: RealtimeService,
  useValue: realtimeStub,
};
