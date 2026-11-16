// src/app/services/token.interceptor.ts
import { Injectable } from '@angular/core';
import {
  HttpErrorResponse,
  HttpInterceptor,
  HttpRequest,
  HttpHandler,
  HttpEvent,
} from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { RealtimeService } from './realtime.service';

@Injectable()
export class TokenInterceptor implements HttpInterceptor {
  constructor(
    private router: Router,
    private realtime: RealtimeService,
  ) {}

  intercept(
    req: HttpRequest<any>,
    next: HttpHandler,
  ): Observable<HttpEvent<any>> {
    const token = localStorage.getItem('token');

    const authReq = token
      ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } })
      : req;

    return next.handle(authReq).pipe(
      catchError((err: HttpErrorResponse) => {
        // Token scaduto/revocato: pulisci la sessione e torna al login.
        // Il 403 (ruolo non autorizzato) NON deve sloggare l'utente.
        if (
          token &&
          err?.status === 401 &&
          !req.url.includes('/auth/login')
        ) {
          localStorage.removeItem('token');
          localStorage.removeItem('role');
          this.realtime.disconnect();
          this.router.navigate(['/login'], {
            queryParams: { expired: '1' },
          });
        }
        return throwError(() => err);
      }),
    );
  }
}
