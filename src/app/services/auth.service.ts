import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable, of, tap } from 'rxjs';
import { jwtDecode } from 'jwt-decode';
import { catchError } from 'rxjs/operators';
import { environment } from 'src/environments/environment';
import { Router } from '@angular/router';
import { RealtimeService } from './realtime.service';

export interface UserProfile {
  name: string;
  avatarUrl: string;
}

export interface LoginResponse {
  token: string;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  /** Profilo utente corrente (ri-fetchato ad ogni login) */
  private _profile$ = new BehaviorSubject<UserProfile | null>(null);
  public profile$ = this._profile$.asObservable();

  //Ruolo corrente, inizialmente letto da localStorage
  private _role$ = new BehaviorSubject<string | null>(
    localStorage.getItem('role')
  );
  public role$ = this._role$.asObservable();

  constructor(private http: HttpClient, private router: Router, private realtime: RealtimeService) {
    // Carica il profilo solo se c'e' gia' un token valido (es. refresh pagina)
    if (this.isAuthenticated) {
      this.loadProfile();
    }
  }

  /** Ricarica il profilo utente dal backend */
  private loadProfile(): void {
    this.http
      .get<UserProfile>(`${environment.apiUrl}/auth/me`)
      .pipe(
        catchError(() => of(null))
      )
      .subscribe((profile) => this._profile$.next(profile));
  }

  /** Effettua il login, salva token e role */
  login(username: string, password: string): Observable<LoginResponse> {
    return this.http
      .post<LoginResponse>(`${environment.apiUrl}/auth/login`, {
        username,
        password,
      })
      .pipe(
        tap((res) => {
          // Salvo il token
          localStorage.setItem('token', res.token);

          // Decodifico il JWT per estrarre il campo 'role'
          const payload = (jwtDecode as any)(res.token) as {
            role: string;
          };
          const ruolo = payload.role;
          localStorage.setItem('role', ruolo);

          // Aggiorno il BehaviorSubject
          this._role$.next(ruolo);

          // Riconnetto il socket con il nuovo token (handshake autenticato)
          this.realtime.connect();

          // Ricarico il profilo con il nuovo token
          this.loadProfile();
        })
      );
  }

  /** Getter per sapere se esiste un token in localStorage */
  get isAuthenticated(): boolean {
    return !!localStorage.getItem('token');
  }

  /** Getter per ottenere sincronamente il ruolo corrente */
  get currentRole(): string | null {
    return this._role$.getValue();
  }

  /** Logout: cancella tutto */
  logout(): void {
    localStorage.removeItem('token');
    localStorage.removeItem('role');
    this.realtime.disconnect();
    this._role$.next(null);
    this._profile$.next(null);
    this.router.navigate(['/login']);
  }
}
