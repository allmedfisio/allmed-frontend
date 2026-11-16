import { Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { io, Socket } from 'socket.io-client';
import { environment } from 'src/environments/environment';

/**
 * Unico punto di creazione della connessione Socket.IO.
 * Il token viene inviato nell'handshake e aggiornato a ogni login:
 * senza un JWT valido il backend rifiuta la connessione.
 */
@Injectable({ providedIn: 'root' })
export class RealtimeService {
  private socket: Socket | null = null;
  private token: string | null = null;

  constructor(private router: Router) {}

  get connection(): Socket {
    return this.connect();
  }

  connect(): Socket {
    const token = localStorage.getItem('token');

    if (!this.socket) {
      this.token = token;
      this.socket = io(environment.apiUrl, {
        transports: ['websocket'],
        auth: { token },
        reconnection: true,
        reconnectionAttempts: Infinity,
      });

      this.socket.on('connect_error', (err: Error) => {
        if (err?.message === 'unauthorized') {
          this.handleUnauthorized();
        }
      });

      return this.socket;
    }

    if (token !== this.token) {
      this.token = token;
      this.socket.auth = { token };

      if (this.socket.connected) {
        this.socket.disconnect();
      }
      if (token) {
        this.socket.connect();
      }
    } else if (!this.socket.connected && token) {
      this.socket.connect();
    }

    return this.socket;
  }

  disconnect(): void {
    this.socket?.disconnect();
  }

  private handleUnauthorized(): void {
    this.disconnect();
    localStorage.removeItem('token');
    localStorage.removeItem('role');

    if (!this.router.url.startsWith('/login')) {
      this.router.navigate(['/login'], { queryParams: { expired: '1' } });
    }
  }
}
