import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable } from 'rxjs';
import { Socket } from 'socket.io-client';
import { tap } from 'rxjs/operators';
import { environment } from 'src/environments/environment';
import { RealtimeService } from './realtime.service';

export interface Doctor {
  id: string;
  name: string;
  study: number | string;
  last_patient?: string;
}

@Injectable({ providedIn: 'root' })
export class DoctorService {
  private _doctors$ = new BehaviorSubject<Doctor[]>([]);
  public doctors$ = this._doctors$.asObservable();
  private socket: Socket;

  constructor(
    private http: HttpClient,
    private realtime: RealtimeService,
  ) {
    this.socket = this.realtime.connection;

    // Il backend invia la lista a ogni connessione autenticata e a ogni
    // modifica: niente più join alla stanza segreteria da parte di tutti.
    this.socket.on('doctorsSnapshot', (list: Doctor[]) => {
      this._doctors$.next(Array.isArray(list) ? list : []);
    });

    this.loadDoctors();
  }

  /** Ricarica la lista di medici da backend e la spinge nel BehaviorSubject */
  private loadDoctors(): void {
    this.http
      .get<Doctor[]>(`${environment.apiUrl}/doctors/active-doctors`)
      .subscribe({
        next: (list) => this._doctors$.next(list),
        error: () => console.error('DoctorService ▶︎ caricamento medici fallito'),
      });
  }

  /** Ottiene tutti i medici (inclusi quelli non attivi) dalla master list */
  getAllDoctors(): Observable<Doctor[]> {
    return this.http.get<Doctor[]>(`${environment.apiUrl}/doctors/all-doctors`);
  }

  /** Ottiene la lista di tutti i nomi dei medici disponibili dalla collection doctor-list */
  getDoctorList(): Observable<string[]> {
    return this.http.get<string[]>(`${environment.apiUrl}/doctors/doctor-list`);
  }

  /** Aggiunge un nuovo nome alla lista dei medici disponibili */
  addDoctorName(name: string): Observable<{ message: string; name: string }> {
    return this.http.post<{ message: string; name: string }>(
      `${environment.apiUrl}/doctors/doctor-list`,
      { name },
    );
  }

  //Aggiunge un nuovo medico
  addDoctor(name: string, study: number | string): Observable<Doctor> {
    return this.http
      .post<Doctor>(`${environment.apiUrl}/doctors`, {
        name,
        study,
      })
      .pipe(tap(() => this.loadDoctors()));
  }

  //Rimuove un medico
  removeDoctor(doctorId: string): Observable<void> {
    return this.http
      .delete<void>(`${environment.apiUrl}/doctors/${doctorId}`)
      .pipe(tap(() => this.loadDoctors()));
  }

  //Aggiorna l'ultimo paziente chiamato per un medico
  updateLastPatient(doctorId: string, lastPatient: string): Observable<void> {
    return this.http
      .put<void>(`${environment.apiUrl}/doctors/${doctorId}/call`, {
        last_patient: lastPatient,
      })
      .pipe(
        tap(() => {
          this.loadDoctors();
        }),
      );
  }
}
